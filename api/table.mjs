// Main bareng temen. room: semua ngerjain soal yang sama barengan. dare: temen ngerjain 7 soal yang sama belakangan, lewat link.
// Satu meja disimpen jadi satu hash di Redis, jadi ngeliat isinya cukup satu perintah
import { randomInt, randomUUID } from 'node:crypto';
import { drawFor, pickOf, readTyped, receive, redis, referee, reply, sealOf, spend } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { roastAfter } from './_roast.mjs';

const { ROUNDS } = referee;
// Tanpa huruf hidup biar ga jadi kata aneh, tanpa Y biar ga ketuker sama V
const LETTERS = 'BCDFGHJKLMNPQRSTVWXZ', CODE_LENGTH = 5, CODE = new RegExp(`^[${LETTERS}]{${CODE_LENGTH}}$`);
// Umur tantangan ngikutin soal Daily yang disimpen 6 hari ke depan, jadi soalnya ga mungkin lagi kepake di Daily
const KEEP_SECONDS = { room: 3 * 60 * 60, dare: 6 * 24 * 60 * 60 }, COOKIE_SECONDS = KEEP_SECONDS.dare;
const MOST_SEATS = { room: 8, dare: 30 }, LONGEST_NAME = 16, MOST_SEEN = 200;
// Meja baru per hari, buat semua orang dan buat satu alamat
const LIMITS = { all: 100, each: 20 };
// Satu rumah bisa main bareng dari satu alamat, jadi batas per menitnya lebih longgar
const PER_MINUTE = 600;
// Sama kayak Daily: 25 detik main, 10 detik waktu yang dibalikin pas ngecek, 10 detik buat sinyal lemot
const LATE_MS = 45000, PLAY_MS = 25000, FIRST_MS = 5000, REVEAL_MS = 10000;
// Tebakan salah yang diliatin ke temen, yang paling baru aja
const MOST_WRONG = 3;
const NO_SALE = { name: 'No answer', said: 'No answer', price: 0, typed: '' };

const spotOf = code => `meja:${code}`;
const playerOf = request => /(?:^|;\s*)kursi=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];
const seatCookie = player => ({ headers: { 'Set-Cookie': `kursi=${player}; Max-Age=${COOKIE_SECONDS}; Path=/api/table; HttpOnly; Secure; SameSite=Strict` } });
const readName = name => typeof name === 'string' ? name.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, LONGEST_NAME) : '';

// Karakter yang dipake. Browser yang kenal daftarnya, di sini cukup mastiin bentuknya nama file
const readHunter = hunter => /^[a-z]{1,16}$/.test(hunter) ? hunter : '';

// Yang lagi nunggu nanya tiap dua detik. Pertanyaan yang barengan cukup sekali baca Redis
const FRESH_MS = 1000, recent = new Map();
async function readTable(code, reuse = false) {
  for (const [other, { at }] of recent) if (Date.now() - at > FRESH_MS) recent.delete(other);
  if (!reuse || !recent.has(code)) recent.set(code, { at: Date.now(), reading: redis([['HGETALL', spotOf(code)]]) });
  const [flat] = await recent.get(code).reading;
  return flat.length ? layOut(code, flat) : null;
}

function layOut(code, flat) {
  const kept = new Map();
  for (let i = 0; i < flat.length; i += 2) kept.set(flat[i], flat[i + 1]);
  const named = start => [...kept.keys()].filter(key => key.startsWith(start)).map(key => key.slice(start.length));
  const games = named('soal:').map(Number), game = Math.max(0, ...games);
  const sale = (round, player) => kept.has(`jual:${game}:${round}:${player}`) ? JSON.parse(kept.get(`jual:${game}:${round}:${player}`)) : null;
  // Catatan yang cuma berlaku buat satu soal, jadi yang dari soal lama diabaikan
  const noteOf = (kind, round, player) => {
    const note = kept.has(`${kind}:${player}`) ? JSON.parse(kept.get(`${kind}:${player}`)) : null;
    return note?.at === `${game}:${round}` ? note : null;
  };
  const table = {
    code, game, sale, typing: (round, player) => noteOf('ketik', round, player)?.typed ?? '', wrong: (round, player) => noteOf('salah', round, player)?.said ?? [], kind: kept.get('jenis'), cat: kept.get('kategori') ?? 'all',
    ids: game ? JSON.parse(kept.get(`soal:${game}`)) : [],
    used: games.flatMap(number => JSON.parse(kept.get(`soal:${number}`))),
    oldSales: named(`jual:${game}:`).map(key => `jual:${game}:${key}`),
    openedAt: (round, player) => Number(kept.get(`buka:${round}:${player}`) ?? 0),
    startsAt: round => Number(kept.get(`mulai:${game}:${round}`) ?? 0),
    seats: named('nama:').map(player => ({ player, ...JSON.parse(kept.get(`nama:${player}`)) })).sort((a, b) => a.at - b.at || (a.player < b.player ? -1 : 1)),
  };
  // Yang udah keluar tetep keliatan kalo sempet ngejawab
  table.seats = table.seats.filter(seat => !seat.gone || table.ids.some((_, round) => sale(round, seat.player)));
  table.round = table.ids.findLastIndex((_, round) => table.startsAt(round));
  return table;
}

const present = table => table.seats.filter(seat => !seat.gone);
const seatOf = (table, player) => present(table).find(seat => seat.player === player);
const hostOf = table => present(table)[0];
// Yang soal sebelumnya ga ngejawab sama sekali berarti udah pergi, jadi ga ditungguin
const awaited = (table, round) => present(table).filter(({ player, at }) => round ? table.sale(round - 1, player) : at <= table.startsAt(0));
function isDone(table, round) {
  const startsAt = table.startsAt(round), waiting = awaited(table, round);
  if (!startsAt || Date.now() < startsAt) return false;
  return Date.now() > startsAt + LATE_MS || waiting.length > 0 && waiting.every(({ player }) => table.sale(round, player));
}
const isOver = table => table.game > 0 && isDone(table, ROUNDS - 1);

// Soal berikutnya dijadwalin sama siapa aja yang pertama ngeliat semuanya udah ngejawab. HSETNX: jadwalnya cuma bisa ditulis sekali
async function moveOn(table) {
  const { code, game, round } = table;
  if (!game || round === ROUNDS - 1 || !isDone(table, round)) return table;
  await redis([['HSETNX', spotOf(code), `mulai:${game}:${round + 1}`, Date.now() + REVEAL_MS]]);
  return readTable(code);
}

// Jawaban semua orang di satu soal. Di room, yang jawabannya kembar poinnya angus
function rowsOf(table, round) {
  const rows = table.seats.flatMap(({ player }, seat) => {
    const sale = table.sale(round, player);
    return sale ? [{ seat, name: sale.name, said: sale.said, price: sale.price, taken: sale.taken === true, clash: false }] : [];
  });
  const twins = one => rows.filter(other => other.price && other.name.toLowerCase() === one.name.toLowerCase()).length;
  return table.kind === 'dare' ? rows : rows.map(row => row.price && twins(row) > 1 ? { ...row, price: 0, clash: true } : row);
}

// Yang keliatan temen selama soalnya jalan. Hurufnya baru kebaca sama yang udah ngejawab, yang masih main cuma tau panjangnya
function liveOf(table, player, canRead) {
  const { round } = table, sale = table.sale(round, player), wrong = table.wrong(round, player), typing = table.typing(round, player);
  if (sale) return { done: true, taken: sale.taken === true };
  const typed = typing === wrong.at(-1) ? '' : typing;
  return { done: false, wrong, length: typed.length, typed: canRead ? typed : '' };
}

const playedBy = (table, player) => table.ids.filter((_, round) => table.sale(round, player)).length;

function viewFor(table, player) {
  const { kind, code, cat, game, ids, seats, round } = table, me = seatOf(table, player), now = Date.now();
  const mine = seats.findIndex(seat => seat.player === player), view = { kind, code, cat, game };
  if (kind === 'dare') {
    const done = me ? playedBy(table, player) : 0, over = done === ROUNDS;
    const rounds = ids.map((_, at) => rowsOf(table, at)), totals = seats.map((_, seat) => rounds.flat().reduce((sum, row) => row.seat === seat ? sum + row.price : sum, 0));
    return {
      ...view, over, ids: me ? ids : [], mine: ids.slice(0, done).map((_, at) => table.sale(at, player)),
      openFor: me && !over && table.openedAt(done, player) ? now - table.openedAt(done, player) : 0,
      rounds: over ? rounds : [],
      seats: seats.map((seat, at) => ({ name: seat.name, hunter: seat.hunter, you: seat === me, played: playedBy(table, seat.player), total: playedBy(table, seat.player) === ROUNDS ? totals[at] : null })),
    };
  }
  const over = isOver(table), started = game > 0 && now >= table.startsAt(round), closed = over ? ROUNDS : Math.max(0, round);
  const rounds = ids.slice(0, closed).map((_, at) => rowsOf(table, at)), current = started && !over && mine >= 0 ? table.sale(round, player) : null;
  const fair = rounds.map((rows, at) => {
    const row = rows.find(({ seat }) => seat === mine);
    return row ? { ...table.sale(at, player), price: row.price, clash: row.clash } : NO_SALE;
  });
  return {
    ...view, over, rounds, round: over ? ROUNDS : round,
    ids: me ? ids.slice(0, started ? round + 1 : closed) : [], mine: me ? [...fair, ...current ? [current] : []] : [],
    startsIn: game && !started ? table.startsAt(round) - now : 0, openFor: started && !over ? now - table.startsAt(round) : 0,
    seats: seats.map((seat, at) => ({
      name: seat.name, hunter: seat.hunter, you: seat === me, host: seat === hostOf(table), gone: seat.gone === true, ...started && !over ? liveOf(table, seat.player, current !== null) : { done: false },
      total: rounds.flat().reduce((sum, row) => row.seat === at ? sum + row.price : sum, 0),
    })),
  };
}

async function show(code, player, reuse) {
  const table = await readTable(code, reuse);
  if (!table) return { lost: true };
  const view = viewFor(table.kind === 'room' ? await moveOn(table) : table, player);
  // Jawaban soal yang lagi jalan disiapin dari sekarang, jadi pas nebak ga nunggu
  if (table.kind === 'room' && view.openFor) await referee.load(view.ids.at(-1) ?? table.ids[table.round]);
  return view;
}

async function claim(kind) {
  for (;;) {
    const code = Array.from({ length: CODE_LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join('');
    const [free] = await redis([['HSETNX', spotOf(code), 'jenis', kind], ['EXPIRE', spotOf(code), KEEP_SECONDS[kind], 'NX']]);
    if (free) return code;
  }
}
const nameSpot = (player, name, hunter) => [`nama:${player}`, JSON.stringify({ name, hunter: readHunter(hunter), at: Date.now() })];

async function openRoom({ player, sent, caller }) {
  const name = readName(sent.name);
  if (!name) return null;
  if ((await spend('meja', caller, LIMITS)).over) return { busy: true };
  const code = await claim('room');
  await redis([['HSET', spotOf(code), ...nameSpot(player, name, sent.hunter)]]);
  return show(code, player);
}

// Skor yang nantang diambil dari game yang baru dia tamatin. Segelnya dicek, jadi angkanya pasti dari sini
const isSealed = one => one && Object.hasOwn(referee.byId, one.id) && one.seal === sealOf(one.id, one);
async function openDare({ player, sent, caller }) {
  const name = readName(sent.name), sales = Array.isArray(sent.sales) ? sent.sales : [], ids = sales.map(one => one?.id);
  if (!name || sales.length !== ROUNDS || new Set(ids).size !== ROUNDS || !sales.every(isSealed) || ids.some(referee.isSoon)) return null;
  if ((await spend('meja', caller, LIMITS)).over) return { busy: true };
  const code = await claim('dare');
  const sold = sales.flatMap(({ name: answer, said, price }, round) => [`jual:1:${round}:${player}`, JSON.stringify({ ...NO_SALE, name: answer, said, price })]);
  await redis([['HSET', spotOf(code), 'soal:1', JSON.stringify(ids), ...nameSpot(player, name, sent.hunter), ...sold]]);
  return show(code, player);
}

async function sit({ table, player, sent }) {
  const name = readName(sent.name);
  if (!name) return null;
  if (!seatOf(table, player)) {
    if (present(table).length >= MOST_SEATS[table.kind]) return { full: true };
    // Nama kembar dikasih nomor biar ga ketuker
    const twins = present(table).filter(seat => seat.name.replace(/ \d+$/, '').toLowerCase() === name.toLowerCase()).length;
    await redis([['HSET', spotOf(table.code), ...nameSpot(player, twins ? `${name} ${twins + 1}` : name, sent.hunter)]]);
  }
  return show(table.code, player);
}

async function leave({ table, player }) {
  const seat = seatOf(table, player);
  if (table.kind === 'room' && seat) await redis([['HSET', spotOf(table.code), `nama:${player}`, JSON.stringify({ name: seat.name, hunter: seat.hunter, at: seat.at, gone: true })]]);
  return {};
}

async function start({ table, player, sent }) {
  const { code, game, used, oldSales } = table, seen = Array.isArray(sent.seen) ? sent.seen.slice(-MOST_SEEN) : [];
  const isCat = sent.cat === 'all' || Object.values(referee.byId).some(q => q.cat === sent.cat);
  // Siapa aja boleh mulai, jadi room-nya ga mati kalo host-nya nutup tab. Di layar, tombolnya muncul di host duluan
  if (table.kind !== 'room' || !isCat || !seatOf(table, player) || present(table).length < 2) return null;
  if (sent.game === game && (!game || isOver(table))) {
    const next = game + 1, ids = drawFor(sent.cat, [...used, ...seen]), spot = spotOf(code);
    await redis([
      ['HSETNX', spot, `mulai:${next}:0`, Date.now() + FIRST_MS], ['HSETNX', spot, `soal:${next}`, JSON.stringify(ids)],
      ['HSET', spot, 'kategori', sent.cat], ['EXPIRE', spot, KEEP_SECONDS.room], ...oldSales.length ? [['HDEL', spot, ...oldSales]] : [],
    ]);
  }
  return show(code, player);
}

// Ketikan yang belum dikirim, buat diliat temen. Dicatet cuma kalo soalnya masih jalan
async function murmur({ code, game, round, typed }, player) {
  const table = await readTable(code, true), line = readTyped(typed);
  if (!table || line === null || !seatOf(table, player) || game !== table.game || round !== table.round || table.sale(round, player) || isDone(table, round)) return;
  await redis([['HSET', spotOf(code), `ketik:${player}`, JSON.stringify({ at: `${game}:${round}`, typed: line })]]);
}

// Tantangan dimainin sendiri-sendiri, jadi waktunya dicatet per orang
async function openRound({ table, player, sent }) {
  if (table.kind !== 'dare' || !seatOf(table, player) || sent.round !== playedBy(table, player) || sent.round >= ROUNDS) return null;
  await redis([['HSETNX', spotOf(table.code), `buka:${sent.round}:${player}`, Date.now()]]);
  await referee.load(table.ids[sent.round]);
  return {};
}

async function guess({ table, player, sent, caller }) {
  const { code, game, ids, kind } = table, { round, last } = sent, typed = readTyped(sent.typed);
  if (typed === null || !seatOf(table, player) || !Number.isInteger(round) || !ids[round]) return new Response(null, { status: 400 });
  const openedAt = kind === 'dare' ? table.openedAt(round, player) : table.startsAt(round);
  const isTurn = kind === 'dare' ? round === playedBy(table, player) : round === table.round && !table.sale(round, player) && !isDone(table, round);
  if (sent.game !== game || !isTurn || !openedAt || Date.now() < openedAt) return new Response(null, { status: 409 });
  const isLate = Date.now() > openedAt + LATE_MS, judge = makeJudge(caller), id = ids[round];
  const { sale: full, hint } = isLate ? await referee.settle(id, '', true) : await referee.settle(id, typed, last === true, judge.appeal);
  if (!full) {
    const said = [...table.wrong(round, player), typed].slice(-MOST_WRONG);
    if (kind === 'room') judge.chores.push(redis([['HSET', spotOf(code), `salah:${player}`, JSON.stringify({ at: `${game}:${round}`, said })]]));
    return reply({ hint }, roastAfter(judge, referee.byId[id]), judge.chores);
  }
  // Contoh jawabannya ditahan dulu, soalnya temennya mungkin masih mikir
  const isTaken = !full.price && Date.now() >= openedAt + PLAY_MS;
  const sale = { name: full.name, said: full.said, price: full.price, typed: full.typed, ...isTaken && { taken: true } };
  const [noted] = await redis([['HSETNX', spotOf(code), `jual:${game}:${round}:${player}`, JSON.stringify(sale)], ...pickOf(id, sale)]);
  if (!noted) return new Response(null, { status: 409 });
  return reply({ sale }, roastAfter(judge, referee.byId[id], sale), judge.chores);
}

async function review({ table, player }) {
  const over = table.kind === 'dare' ? playedBy(table, player) === ROUNDS : isOver(table);
  if (!seatOf(table, player) || !over) return null;
  return { reviews: await Promise.all(table.ids.map((id, round) => referee.review(id, table.sale(round, player) ?? NO_SALE))) };
}

const OPENERS = { room: openRoom, dare: openDare }, MOVES = { sit, leave, start, round: openRound, guess, review };

export async function POST(request) {
  const { refusal, caller, sent } = await receive(request, PER_MINUTE);
  if (refusal) return refusal;
  const move = sent?.do, known = playerOf(request);
  let answer;
  if (Object.hasOwn(OPENERS, move)) {
    const player = known ?? randomUUID();
    answer = await OPENERS[move]({ player, sent, caller });
    if (answer) return Response.json(answer, seatCookie(player));
  } else if (typeof sent?.code === 'string' && CODE.test(sent.code)) {
    if (move === 'type') await murmur(sent, known);
    if (move === 'look' || move === 'type') return Response.json(await show(sent.code, known, true));
    if (!Object.hasOwn(MOVES, move)) return new Response(null, { status: 400 });
    const table = await readTable(sent.code), player = known ?? randomUUID();
    if (!table) return Response.json({ lost: true });
    answer = await MOVES[move]({ table, player, sent, caller });
    recent.delete(sent.code);
    if (answer instanceof Response) return answer;
    if (answer) return Response.json(answer, move === 'sit' ? seatCookie(player) : undefined);
  }
  return new Response(null, { status: 400 });
}
