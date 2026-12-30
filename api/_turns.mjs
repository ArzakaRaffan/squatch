// Room: satu soal dijawab gantian, squatch-nya berdiri di belakang yang lagi giliran.
// Keadaannya disimpen utuh tiap giliran ganti (giliran:<game>:<nomor>) pake HSETNX, jadi kalo dua orang barengan, cuma satu yang jadi
import { randomInt } from 'node:crypto';
import { drawWide, pickOf, redis, referee, reply } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { hostOf, present, readTable, seatOf, spotOf, stir } from './_table.mjs';

// Waktu yang disembunyiin: disambernya di antara dua angka ini. Yang baru dapet giliran minimal kebagian LEAST_MS
const SOONEST_MS = 12000, LATEST_MS = 30000, LEAST_MS = 5000;
// Jeda abis ada yang ketangkep, lebih pendek kalo soalnya diwarisin. Terus kelonggaran biar kabarnya sampe dulu dan buat jawaban yang masih di jalan
const SAME_MS = 4500, FRESH_MS = 6500, PASS_MS = 1500, LAG_MS = 1000;
// Waktunya berenti selama jawabannya dinilai juri AI, paling banyak segini per giliran
const MOST_HELD_MS = 10000, MOST_WRONG = 3, TOP_PRICE = 100;

const lengthOf = rules => rules.fuse ? rules.fuse * 1000 : randomInt(SOONEST_MS, LATEST_MS + 1);
const sum = lives => Object.values(lives).reduce((all, left) => all + left, 0);

// Soalnya diundi dua kali lipat jumlah nyawa, sisanya buat ngeganti nyawa yang balik
export function dealTurns(rules, seats, seen, startsAt) {
  const lives = Object.fromEntries(seats.map(({ player }) => [player, rules.lives]));
  const turn = { at: 0, bout: 0, lives, out: [], said: [], caught: [], holder: seats[randomInt(seats.length)].player, boutAt: startsAt, startsAt, endsAt: startsAt + LAG_MS + lengthOf(rules), last: { kind: 'start' }, over: false };
  return { ids: drawWide(rules.cat, seen, 2 * sum(lives)), turn };
}

const standing = (table, lives) => present(table).filter(({ player }) => lives[player]);
function nextAfter(table, player, lives) {
  const from = table.seats.findIndex(seat => seat.player === player), order = [...table.seats.slice(from + 1), ...table.seats.slice(0, from + 1)];
  return order.find(seat => !seat.gone && lives[seat.player])?.player ?? player;
}

function heldMs({ held }) {
  return held ? Math.min(MOST_HELD_MS, held.spent + (held.since ? Date.now() - held.since : 0)) : 0;
}
const endOf = table => table.turn.endsAt + heldMs(table);
const isDue = table => Date.now() > endOf(table) + LAG_MS;

async function write(table, changes) {
  const { code, game, turn } = table, spot = spotOf(code), next = { ...turn, ...changes, at: turn.at + 1 };
  next.over = standing(table, next.lives).length < 2;
  const isClosed = next.over || next.bout > turn.bout;
  if (next.over) next.bout = turn.bout;
  const ended = { said: turn.said, caught: next.last.kind === 'caught' ? [...turn.caught, next.last.by] : turn.caught };
  const [won] = await redis([
    ['HSETNX', spot, `giliran:${game}:${next.at}`, JSON.stringify(next)], ['HDEL', spot, `giliran:${game}:${turn.at - 1}`],
    ...isClosed ? [['HSET', spot, `babak:${game}:${turn.bout}`, JSON.stringify(ended)]] : [], stir(code),
  ]);
  return won === 1;
}

// Pindah ke orang berikutnya di soal yang sama. Waktu yang disembunyiin ga diulang, jadi makin lama makin bahaya
function handOver(table, lives) {
  const { rules, turn } = table, now = Date.now(), held = heldMs(table);
  return {
    lives, holder: nextAfter(table, turn.holder, lives), startsAt: now, boutAt: turn.boutAt + held,
    endsAt: rules.fuse ? now + PASS_MS + lengthOf(rules) : Math.max(turn.endsAt + held, now + PASS_MS + LEAST_MS),
  };
}
const outAfter = (turn, lives) => [...turn.out, ...Object.keys(lives).filter(player => !lives[player] && !turn.out.includes(player))];

async function snatch(table) {
  const { rules, turn } = table, by = turn.holder, lives = { ...turn.lives, [by]: turn.lives[by] - 1 }, caught = [...turn.caught, by];
  // Kayak bom: yang kena ninggalin soalnya buat orang berikutnya, sampe jatah korbannya abis
  const isFresh = caught.length >= rules.misses, startsAt = Date.now() + (isFresh ? FRESH_MS : SAME_MS), { names } = await referee.load(table.ids[turn.bout]);
  return write(table, {
    lives, out: outAfter(turn, lives), ...isFresh ? { bout: turn.bout + 1, said: [], caught: [] } : { caught },
    holder: nextAfter(table, by, lives), startsAt, boutAt: startsAt, endsAt: startsAt + LAG_MS + lengthOf(rules),
    // Jawaban yang kelewat cuma dibocorin kalo soalnya ga dipake lagi
    last: { kind: 'caught', by, left: lives[by], isFresh, ...isFresh && { forgot: names.flat().find(name => !turn.said.some(one => one.name === name)) } },
  });
}

// Siapa aja yang ngeliat waktunya abis atau orangnya pergi, dia yang nyatet
export async function moveTurn(table) {
  const { turn } = table, holder = seatOf(table, turn.holder);
  if (turn.over || standing(table, turn.lives).length > 1 && holder && !isDue(table)) return table;
  if (holder && isDue(table)) await snatch(table);
  else {
    const lives = holder ? turn.lives : { ...turn.lives, [turn.holder]: 0 };
    await write(table, { ...handOver(table, lives), out: outAfter(turn, lives), last: { kind: 'left' } });
  }
  return readTable(table.code);
}

const isOpen = ({ turn }) => !turn.over && Date.now() >= turn.startsAt;
// Kapan keadaannya berubah sendiri tanpa ada yang ngapa-ngapain: soalnya kebuka, atau waktunya abis
export const isStale = table => !table.turn.over && isDue(table);
export const nextChange = table => table.turn.over ? null : Date.now() < table.turn.startsAt ? table.turn.startsAt : endOf(table) + LAG_MS + 1;

export function viewTurns(table, player) {
  const { kind, code, game, rules, plan, turn, ids, seats } = table, me = seatOf(table, player), now = Date.now(), seatAt = who => seats.findIndex(seat => seat.player === who);
  const sayings = said => said.map(({ name, said: words, price, by }) => ({ name, said: words, price, seat: seatAt(by) }));
  const whole = rules.fuse ? rules.fuse * 1000 : LATEST_MS, spent = now - turn.boutAt - heldMs(table);
  return {
    kind, code, cat: rules.cat, game, rules, plan, over: turn.over, round: turn.at, bout: turn.bout, ids: me && now >= turn.startsAt ? [ids[turn.bout]] : [], mine: [],
    startsIn: Math.max(0, turn.startsAt - now),
    // Kalo waktunya disembunyiin, yang dikasih tau cuma udah berapa lama, bukan kapan disambernya
    whole, left: Math.max(0, Math.min(whole, rules.fuse ? endOf(table) - now : whole - spent)), risky: rules.fuse ? null : SOONEST_MS, held: Boolean(table.held?.since) && heldMs(table) < MOST_HELD_MS,
    holder: seatAt(turn.holder), said: sayings(turn.said), last: { ...turn.last, by: seatAt(turn.last.by) },
    bouts: turn.over ? ids.slice(0, turn.bout + 1).map((id, number) => { const { said, caught } = table.bout(number); return { id, said: sayings(said), caught: caught.map(seatAt) }; }) : [],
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

export async function answerTurn({ table, player, sent, typed, caller }) {
  const { code, game, turn, rules, ids } = table, id = ids[turn.bout], spot = spotOf(code);
  if (!typed || !seatOf(table, player)) return new Response(null, { status: 400 });
  if (sent.game !== game || sent.round !== turn.at || turn.holder !== player || !isOpen(table) || isDue(table)) return new Response(null, { status: 409 });
  const judge = makeJudge(caller), noteDown = (kind, note) => ['HSET', spot, `${kind}:${player}`, JSON.stringify({ at: `${game}:${turn.at}`, ...note })];
  const spent = table.held?.spent ?? 0, since = Date.now();
  let isHeld = false;
  // Cuma yang ditanyain ke AI yang lama, jadi cuma itu yang ngeberentiin waktu
  const { sale, hint } = await referee.settle(id, typed, false, async (q, guess) => {
    isHeld = true;
    const [verdict] = await Promise.all([judge.appeal(q, guess), redis([noteDown('tahan', { spent, since }), stir(code)])]);
    return verdict;
  });
  if (isHeld) table.held = { spent: Math.min(MOST_HELD_MS, spent + Date.now() - since) };
  const twin = sale && turn.said.find(one => one.name.toLowerCase() === sale.name.toLowerCase());
  if (!sale || twin) {
    await redis([noteDown('salah', { said: [...table.wrong(turn.at, player), typed].slice(-MOST_WRONG) }), ...isHeld ? [noteDown('tahan', table.held)] : [], stir(code)]);
    const { name } = twin ? table.seats.find(seat => seat.player === twin.by) : {};
    return reply({ hint: twin ? `${twin.by === player ? 'You' : name} already said ${twin.name}.` : hint }, judge.roast, judge.chores);
  }
  const { name, said, price } = sale, lives = { ...turn.lives };
  // Ga boleh lebih dari nyawa awal, dan soalnya harus tetep cukup sampe game-nya abis
  const isHealed = price === TOP_PRICE && rules.rare === 'life' && lives[player] < rules.lives && turn.bout + sum(lives) + 1 < ids.length;
  if (isHealed) lives[player]++;
  const passed = await write(table, { ...handOver(table, lives), said: [...turn.said, { name, said, price, by: player }], last: { kind: 'passed', by: player, price, healed: isHealed } });
  if (!passed) return new Response(null, { status: 409 });
  return reply({ sale: { name, said, price }, healed: isHealed }, null, [...judge.chores, redis(pickOf(id, sale))]);
}
