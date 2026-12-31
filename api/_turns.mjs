// Room: satu soal dijawab gantian, squatch-nya berdiri di belakang yang lagi giliran.
// Keadaannya disimpen utuh tiap giliran ganti (giliran:<game>:<nomor>) pake HSETNX, jadi kalo dua orang barengan, cuma satu yang jadi
import { randomInt } from 'node:crypto';
import { drawWide, pickOf, redis, referee, reply } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { hostOf, present, readTable, seatOf, spotOf, stir } from './_table.mjs';
import { PATIENCE_MS, ideaFor, ideaOf } from './_twin.mjs';

// Satu sumbu buat satu soal, panjangnya diacak di antara dua angka ini. Sisanya nyambung ke orang berikutnya, ga diulang
const SHORTEST_MS = 10000, LONGEST_MS = 30000;
// Tiap giliran dijamin aman dulu segini. Makin banyak jawaban, makin pendek amannya, tapi ga pernah di bawah LEAST_MS
const SAFE_MS = 8000, HASTE_MS = 400, LEAST_MS = 5000;
// Jawaban langka ngebakar sumbunya lebih cepet, paling banyak segini buat yang harganya TOP_PRICE
const BURN_MS = 4000, TOP_PRICE = 100;
// Soal baru butuh dibaca dulu. Terus jeda abis ada yang ketangkep, dan kelonggaran buat jawaban yang masih di jalan
const READ_MS = 2500, CARRY_MS = 2200, LAG_MS = 500;
// Abis segini sekali ketangkep langsung keluar, jadi satu game ga pernah lewat dari sepuluh menitan
const STARVING_MS = 6 * 60 * 1000;
// Soal yang sama paling banyak makan segini orang
const MOST_CAUGHT = 2;
const MOST_BOUTS = 40, MOST_WRONG = 3;

// Sumbu baru, dari jam startsAt. readMs: tambahan buat baca soal yang baru muncul
function light(startsAt, readMs) {
  const safeAt = startsAt + readMs + SAFE_MS, fuseAt = startsAt + randomInt(SHORTEST_MS, LONGEST_MS + 1);
  return { startsAt, safeAt, fuseAt, endsAt: Math.max(safeAt, fuseAt) };
}

export function dealTurns(rules, seats, seen, startsAt) {
  const lives = Object.fromEntries(seats.map(({ player }) => [player, rules.lives]));
  const turn = { at: 0, bout: 0, lives, out: [], said: [], caught: [], holder: seats[randomInt(seats.length)].player, beganAt: startsAt, ...light(startsAt, READ_MS), last: { kind: 'start' }, over: false };
  return { ids: drawWide(rules.cat, seen, MOST_BOUTS), turn };
}

// Kategori yang soalnya dikit bisa abis kalo game-nya panjang, jadi muter lagi dari awal
const idAt = (table, bout) => table.ids[bout % table.ids.length];
const standing = (table, lives) => present(table).filter(({ player }) => lives[player]);
function nextAfter(table, player, lives) {
  const from = table.seats.findIndex(seat => seat.player === player), order = [...table.seats.slice(from + 1), ...table.seats.slice(0, from + 1)];
  return order.find(seat => !seat.gone && lives[seat.player])?.player ?? player;
}
const isStarving = turn => Date.now() > turn.beganAt + STARVING_MS;
const isDue = table => Date.now() > table.turn.endsAt + LAG_MS;

async function write(table, changes) {
  const { code, game, turn } = table, spot = spotOf(code), next = { ...turn, ...changes, at: turn.at + 1 };
  next.over = standing(table, next.lives).length < 2;
  const isClosed = next.over || next.bout > turn.bout;
  if (next.over) next.bout = turn.bout;
  const { last } = next, ended = { said: last.kind === 'passed' ? [...turn.said, last.answer] : turn.said, caught: last.kind === 'caught' ? [...turn.caught, last.by] : turn.caught };
  const [won] = await redis([
    ['HSETNX', spot, `giliran:${game}:${next.at}`, JSON.stringify(next)], ['HDEL', spot, `giliran:${game}:${turn.at - 1}`],
    ...isClosed ? [['HSET', spot, `babak:${game}:${turn.bout}`, JSON.stringify(ended)]] : [], stir(code),
  ]);
  return won === 1;
}

const freshBout = turn => ({ bout: turn.bout + 1, said: [], caught: [] });
// Pindah ke orang berikutnya. Yang udah ketangkep di soal ini ga dikasih soal yang sama lagi, jadi pas balik ke dia soalnya ganti
function handOver(table, lives, said, price = 0) {
  const { turn } = table, now = Date.now(), holder = nextAfter(table, turn.holder, lives);
  if (turn.caught.includes(holder)) return { lives, holder, ...freshBout(turn), ...light(now, READ_MS) };
  const safeAt = now + Math.max(LEAST_MS, SAFE_MS - HASTE_MS * said.length), fuseAt = turn.fuseAt - BURN_MS * price / TOP_PRICE;
  return { lives, holder, said, startsAt: now, safeAt, fuseAt, endsAt: Math.max(safeAt, fuseAt) };
}
const outAfter = (turn, lives) => [...turn.out, ...Object.keys(lives).filter(player => !lives[player] && !turn.out.includes(player))];

async function snatch(table) {
  const { turn } = table, by = turn.holder, lives = { ...turn.lives, [by]: isStarving(turn) ? 0 : turn.lives[by] - 1 }, caught = [...turn.caught, by];
  // Kayak bom: yang kena ninggalin soalnya buat orang berikutnya. Kalo tinggal berdua dan dua-duanya masih main, langsung ganti
  const isFresh = caught.length >= MOST_CAUGHT || lives[by] > 0 && standing(table, lives).length === 2;
  const { names } = await referee.load(idAt(table, turn.bout));
  return write(table, {
    lives, out: outAfter(turn, lives), ...isFresh ? freshBout(turn) : { caught }, holder: nextAfter(table, by, lives), ...light(Date.now() + CARRY_MS, isFresh ? READ_MS : 0),
    // Jawaban yang kelewat cuma dibocorin kalo soalnya ga dipake lagi
    last: { kind: 'caught', by, left: lives[by], ...isFresh && { forgot: names.flat().find(name => !turn.said.some(one => one.name === name)) } },
  });
}

// Siapa aja yang ngeliat waktunya abis atau orangnya pergi, dia yang nyatet
export async function moveTurn(table) {
  const { turn } = table, holder = seatOf(table, turn.holder);
  if (turn.over || standing(table, turn.lives).length > 1 && holder && !isDue(table)) return table;
  if (holder && isDue(table)) await snatch(table);
  else {
    const lives = holder ? turn.lives : { ...turn.lives, [turn.holder]: 0 };
    await write(table, { ...handOver(table, lives, turn.said), out: outAfter(turn, lives), last: { kind: 'left' } });
  }
  return readTable(table.code);
}

const isOpen = ({ turn }) => !turn.over && Date.now() >= turn.startsAt;
// Kapan keadaannya berubah sendiri tanpa ada yang ngapa-ngapain: soalnya kebuka, atau waktunya abis
export const isStale = table => !table.turn.over && isDue(table);
export const nextChange = ({ turn }) => turn.over ? null : Date.now() < turn.startsAt ? turn.startsAt : turn.endsAt + LAG_MS + 1;

export function viewTurns(table, player) {
  const { kind, code, game, rules, plan, turn, seats, chat } = table, me = seatOf(table, player), now = Date.now(), seatAt = who => seats.findIndex(seat => seat.player === who);
  const sayings = said => said.map(({ name, said: words, price, by }) => ({ name, said: words, price, seat: seatAt(by) }));
  // Soal pertama ditahan sampe hitung mundurnya kelar, sisanya langsung keliatan
  const isShown = me && (turn.at > 0 || now >= turn.startsAt), { by, answer, ...last } = turn.last;
  return {
    kind, code, cat: rules.cat, game, rules, plan, chat: me ? chat : [], over: turn.over, round: turn.at, bout: turn.bout, ids: isShown ? [idAt(table, turn.bout)] : [], mine: [],
    startsIn: Math.max(0, turn.startsAt - now), starving: isStarving(turn),
    // Yang dikasih tau cuma sampe kapan amannya. Kapan disambernya rahasia
    safe: turn.safeAt - turn.startsAt, left: Math.max(0, turn.safeAt - Math.max(now, turn.startsAt)),
    holder: seatAt(turn.holder), said: sayings(turn.said), last: { ...last, by: seatAt(by), ...answer && { said: answer.said } },
    bouts: turn.over ? Array.from({ length: turn.bout + 1 }, (_, number) => { const { said, caught } = table.bout(number); return { id: idAt(table, number), said: sayings(said), caught: caught.map(seatAt) }; }) : [],
    seats: seats.map(seat => {
      const isHolder = seat.player === turn.holder, wrong = isHolder ? table.wrong(turn.at, seat.player) : [];
      const typed = isHolder && isOpen(table) && table.typed?.player === seat.player && table.typed.at === `${game}:${turn.at}` ? table.typed.typed : '';
      return {
        name: seat.name, hunter: seat.hunter, you: seat === me, host: seat === hostOf(table), gone: seat.gone === true,
        lives: turn.lives[seat.player] ?? null, out: turn.out.indexOf(seat.player), wrong, typed: typed === wrong.at(-1) ? '' : typed,
      };
    }),
  };
}

const isTurnOf = (table, player, at) => table?.turn?.at === at && table.turn.holder === player && isOpen(table) && !isDue(table);

// Yang ada di daftar langsung diputusin. Yang ga ada langsung dicoret, terus juri ngecek di belakang selama gilirannya belum abis
export async function answerTurn({ table, player, sent, typed, caller }) {
  const { code, game, turn, ids } = table;
  if (!typed || !seatOf(table, player)) return new Response(null, { status: 400 });
  if (sent.game !== game || sent.round !== turn.at || !isTurnOf(table, player, turn.at)) return new Response(null, { status: 409 });
  const id = ids[turn.bout % ids.length], judge = makeJudge(caller);
  let isUnsure = false;
  const { sale, hint } = await referee.settle(id, typed, false, async () => { isUnsure = true; return null; });
  if (sale) return take(table, player, id, sale);
  await noteWrong(table, player, typed);
  if (isUnsure) judge.chores.push(secondLook({ code, game, player, at: turn.at, id, typed, judge }));
  return reply({ hint: isUnsure ? `"${typed}" is not on the list. Checking it, keep going.` : hint }, null, judge.chores);
}

const noteWrong = (table, player, typed) => redis([
  ['HSET', spotOf(table.code), `salah:${player}`, JSON.stringify({ at: `${table.game}:${table.turn.at}`, said: [...table.wrong(table.turn.at, player), typed].slice(-MOST_WRONG) })], stir(table.code),
]);

async function secondLook({ code, game, player, at, id, typed, judge }) {
  const verdict = await judge.appeal(await referee.load(id), typed);
  if (!verdict || verdict.unchecked) return;
  const { sale } = await referee.settle(id, typed, false, async () => verdict), table = await readTable(code);
  if (sale && table?.game === game && isTurnOf(table, player, at)) await take(table, player, id, sale);
}

// Jawabannya bener. Kalo belum ada yang nyebut, squatch-nya pindah
async function take(table, player, id, { name, said, price }) {
  // Kalo waktunya mepet jangan nunggu AI, nanti yang udah bener malah keburu ketangkep
  const { turn, rules } = table, isRushed = turn.endsAt - Date.now() < PATIENCE_MS;
  const idea = isRushed ? ideaOf(id, name) : await ideaFor(await referee.load(id), name, turn.said), twin = turn.said.find(one => one.idea === idea);
  if (twin) {
    await noteWrong(table, player, said);
    return reply({ hint: `${twin.by === player ? 'You' : table.seats.find(seat => seat.player === twin.by).name} already said ${twin.said}.` }, null, []);
  }
  const lives = { ...turn.lives }, answer = { name, said, price, idea, by: player };
  const healed = price === TOP_PRICE && rules.rare === 'life' && lives[player] < rules.lives && !isStarving(turn);
  if (healed) lives[player]++;
  const passed = await write(table, { ...handOver(table, lives, [...turn.said, answer], price), last: { kind: 'passed', by: player, price, healed, answer } });
  if (!passed) return new Response(null, { status: 409 });
  const picks = pickOf(id, { name, price });
  return reply({ sale: { name, said, price }, healed }, null, picks.length ? [redis(picks)] : []);
}
