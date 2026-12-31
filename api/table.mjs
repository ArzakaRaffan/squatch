// Main bareng temen. room: gantian ngejawab, aturannya dipilih host. dare: temen ngerjain 7 soal yang sama belakangan, lewat link.
import { randomInt, randomUUID } from 'node:crypto';
import { pickOf, readTyped, receive, redis, referee, reply, sealOf, spend } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { roastAfter } from './_roast.mjs';
import { forget, isCode, LETTERS, CODE_LENGTH, playerOf, present, readRules, readTable, seatOf, spotOf, stir } from './_table.mjs';
import { answerTurn, dealTurns, moveTurn } from './_turns.mjs';
import { playedBy, viewOf } from './_view.mjs';

const { ROUNDS } = referee;
// Umur tantangan ngikutin soal Daily yang disimpen 6 hari ke depan, jadi soalnya ga mungkin lagi kepake di Daily
const KEEP_SECONDS = { room: 3 * 60 * 60, dare: 6 * 24 * 60 * 60 }, COOKIE_SECONDS = KEEP_SECONDS.dare;
const MOST_SEATS = { room: 8, dare: 30 }, LONGEST_NAME = 16, MOST_SEEN = 200;
const LONGEST_LINE = 80, MOST_LINES = 20;
// Meja baru per hari, buat semua orang dan buat satu alamat
const LIMITS = { all: 100, each: 20 };
// Satu rumah bisa main bareng dari satu alamat, jadi batas per menitnya lebih longgar
const PER_MINUTE = 600;
// Di atas waktu mainnya: 10 detik waktu yang dibalikin pas ngecek, 10 detik buat sinyal lemot
const PLAY_MS = 25000, LATE_MS = PLAY_MS + 20000, FIRST_MS = 3500;
const NO_SALE = { name: 'No answer', said: 'No answer', price: 0, typed: '' };

const seatCookie = player => ({ headers: { 'Set-Cookie': `kursi=${player}; Max-Age=${COOKIE_SECONDS}; Path=/api; HttpOnly; Secure; SameSite=Strict` } });
const readName = name => typeof name === 'string' ? name.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, LONGEST_NAME) : '';

// Karakter yang dipake. Browser yang kenal daftarnya, di sini cukup mastiin bentuknya nama file
const readHunter = hunter => /^[a-z]{1,16}$/.test(hunter) ? hunter : '';

async function show(code, player, reuse) {
  const table = await readTable(code, reuse);
  return table ? viewOf(table.turn ? await moveTurn(table) : table, player) : { lost: true };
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
    await redis([['HSET', spotOf(table.code), ...nameSpot(player, twins ? `${name} ${twins + 1}` : name, sent.hunter)], stir(table.code)]);
  }
  return show(table.code, player);
}

async function leave({ table, player }) {
  const seat = seatOf(table, player);
  if (table.kind === 'room' && seat) await redis([['HSET', spotOf(table.code), `nama:${player}`, JSON.stringify({ name: seat.name, hunter: seat.hunter, at: seat.at, gone: true })], stir(table.code)]);
  return {};
}

// Aturan yang lagi dipilih host, biar keliatan sama yang nunggu. Yang berlaku nanti yang dikirim pas mulai
async function plan({ table, player, sent }) {
  const rules = readRules(sent.rules);
  if (table.kind !== 'room' || !rules || !seatOf(table, player)) return null;
  await redis([['HSET', spotOf(table.code), 'aturan', JSON.stringify(rules)], stir(table.code)]);
  return {};
}

// Obrolan disimpen bareng isi room-nya, jadi yang baru masuk atau sambungannya putus tetep kebagian. Yang lama dibuang
async function chat({ table, player, sent }) {
  const seat = seatOf(table, player), text = typeof sent.text === 'string' ? sent.text.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, LONGEST_LINE) : '';
  if (table.kind !== 'room' || !seat || !text) return null;
  const old = table.lines.slice(0, Math.max(0, table.lines.length + 1 - MOST_LINES)).map(({ key }) => `obrol:${key}`);
  await redis([['HSET', spotOf(table.code), `obrol:${Date.now()}-${randomInt(1000)}`, JSON.stringify({ by: player, name: seat.name, text })], ...old.length ? [['HDEL', spotOf(table.code), ...old]] : [], stir(table.code)]);
  return {};
}

async function start({ table, player, sent }) {
  const { code, game, used, old } = table, seen = Array.isArray(sent.seen) ? sent.seen.slice(-MOST_SEEN) : [], rules = readRules(sent.rules), here = present(table);
  // Siapa aja boleh mulai, jadi room-nya ga mati kalo host-nya nutup tab. Di layar, tombolnya muncul di host duluan
  if (table.kind !== 'room' || !rules || !seatOf(table, player) || here.length < 2) return null;
  if (sent.game === game && (!table.turn || table.turn.over)) {
    const next = game + 1, spot = spotOf(code), startsAt = Date.now() + FIRST_MS, past = [...used, ...seen];
    const { ids, turn } = dealTurns(rules, here, past, startsAt);
    await redis([
      ['HSETNX', spot, `main:${next}`, JSON.stringify(rules)], ['HSETNX', spot, `giliran:${next}:0`, JSON.stringify(turn)],
      ['HSETNX', spot, `soal:${next}`, JSON.stringify(ids)], ['HSET', spot, 'aturan', JSON.stringify(rules)], ['EXPIRE', spot, KEEP_SECONDS.room], ['HDEL', spot, ...old], stir(code),
    ]);
  }
  return show(code, player);
}

// Ketikan yang belum dikirim, langsung diterusin ke yang nonton tanpa disimpen. Yang nerima yang mastiin emang lagi gilirannya
async function murmur({ code, game, round, typed }, player) {
  const line = readTyped(typed);
  if (!player || line === null || !Number.isInteger(game) || !Number.isInteger(round)) return new Response(null, { status: 400 });
  await redis([['PUBLISH', spotOf(code), JSON.stringify({ player, at: `${game}:${round}`, typed: line })]]);
  return Response.json({});
}

// Tantangan dimainin sendiri-sendiri, jadi waktunya dicatet per orang
async function openRound({ table, player, sent }) {
  if (table.kind !== 'dare' || !seatOf(table, player) || sent.round !== playedBy(table, player) || sent.round >= ROUNDS) return null;
  await redis([['HSETNX', spotOf(table.code), `buka:${sent.round}:${player}`, Date.now()]]);
  await referee.load(table.ids[sent.round]);
  return {};
}

async function guess({ table, player, sent, caller }) {
  const { code, game, ids } = table, { round, last } = sent, typed = readTyped(sent.typed);
  if (table.turn) return answerTurn({ table, player, sent, typed, caller });
  if (typed === null || !seatOf(table, player) || !Number.isInteger(round) || !ids[round]) return new Response(null, { status: 400 });
  const openedAt = table.openedAt(round, player);
  if (sent.game !== game || round !== playedBy(table, player) || !openedAt) return new Response(null, { status: 409 });
  const isLate = Date.now() > openedAt + LATE_MS, judge = makeJudge(caller), id = ids[round];
  const { sale: full, hint } = isLate ? await referee.settle(id, '', true) : await referee.settle(id, typed, last === true, judge.appeal);
  if (!full) return reply({ hint }, roastAfter(judge, referee.byId[id]), judge.chores);
  // Contoh jawabannya ditahan dulu, soalnya temennya mungkin masih mikir
  const isTaken = !full.price && Date.now() >= openedAt + PLAY_MS;
  const sale = { name: full.name, said: full.said, price: full.price, typed: full.typed, ...isTaken && { taken: true } };
  const [noted] = await redis([['HSETNX', spotOf(code), `jual:${game}:${round}:${player}`, JSON.stringify(sale)], ...pickOf(id, sale)]);
  if (!noted) return new Response(null, { status: 409 });
  return reply({ sale }, roastAfter(judge, referee.byId[id], sale), judge.chores);
}

async function review({ table, player }) {
  const over = table.kind === 'dare' ? playedBy(table, player) === ROUNDS : table.turn?.over;
  if (!seatOf(table, player) || !over) return null;
  const ids = table.turn ? table.ids.slice(0, table.turn.bout + 1) : table.ids;
  return { reviews: await Promise.all(ids.map((id, round) => referee.review(id, table.sale(round, player) ?? NO_SALE))) };
}

const OPENERS = { room: openRoom, dare: openDare }, MOVES = { sit, leave, plan, chat, start, round: openRound, guess, review };

export async function POST(request) {
  const { refusal, caller, sent } = await receive(request, PER_MINUTE);
  if (refusal) return refusal;
  const move = sent?.do, known = playerOf(request);
  let answer;
  if (Object.hasOwn(OPENERS, move)) {
    const player = known ?? randomUUID();
    answer = await OPENERS[move]({ player, sent, caller });
    if (answer) return Response.json(answer, seatCookie(player));
  } else if (isCode(sent?.code)) {
    if (move === 'type') return murmur(sent, known);
    if (move === 'look') return Response.json(await show(sent.code, known, true));
    if (!Object.hasOwn(MOVES, move)) return new Response(null, { status: 400 });
    const table = await readTable(sent.code), player = known ?? randomUUID();
    if (!table) return Response.json({ lost: true });
    answer = await MOVES[move]({ table, player, sent, caller });
    forget(sent.code);
    if (answer instanceof Response) return answer;
    if (answer) return Response.json(answer, move === 'sit' ? seatCookie(player) : undefined);
  }
  return new Response(null, { status: 400 });
}
