// Isi satu meja: satu hash di Redis, jadi ngeliat semuanya cukup satu perintah
import { redis, rules as RULES } from './_shared.mjs';

const USUAL = Object.fromEntries(Object.entries(RULES).map(([name, { usual }]) => [name, usual]));
// Aturan kiriman host yang udah lengkap, atau null kalo ada pilihan yang ga ada di daftar
export function readRules(sent) {
  const rules = Object.fromEntries(Object.keys(RULES).map(name => [name, sent?.[name] ?? USUAL[name]]));
  return Object.entries(rules).every(([name, pick]) => RULES[name].picks.includes(pick)) ? rules : null;
}

export const spotOf = code => `meja:${code}`;

// Yang lagi nunggu nanya tiap dua detik. Pertanyaan yang barengan cukup sekali baca Redis
const FRESH_MS = 1000, recent = new Map();
export const forget = code => recent.delete(code);
export async function readTable(code, reuse = false) {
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
  // Mode giliran nyatet keadaan utuh tiap gilirannya ganti, jadi yang nomornya paling gede yang berlaku
  const turns = named(`giliran:${game}:`).map(Number), turn = turns.length ? JSON.parse(kept.get(`giliran:${game}:${Math.max(...turns)}`)) : null;
  const sale = (round, player) => kept.has(`jual:${game}:${round}:${player}`) ? JSON.parse(kept.get(`jual:${game}:${round}:${player}`)) : null;
  // Catatan yang cuma berlaku buat satu soal, jadi yang dari soal lama diabaikan
  const noteOf = (kind, round, player) => {
    const note = kept.has(`${kind}:${player}`) ? JSON.parse(kept.get(`${kind}:${player}`)) : null;
    return note?.at === `${game}:${round}` ? note : null;
  };
  const rulesIn = spot => ({ ...USUAL, ...JSON.parse(kept.get(spot) ?? '{}') });
  const table = {
    code, game, sale, turn, kind: kept.get('jenis'),
    typing: (round, player) => noteOf('ketik', round, player)?.typed ?? '', wrong: (round, player) => noteOf('salah', round, player)?.said ?? [],
    // plan: aturan buat game berikutnya. rules: aturan game yang lagi jalan, ga ikut berubah
    plan: rulesIn('aturan'), rules: rulesIn(`main:${game}`),
    held: turn ? noteOf('tahan', turn.at, turn.holder) : null, bout: number => JSON.parse(kept.get(`babak:${game}:${number}`) ?? '{"said":[],"caught":[]}'),
    ids: game ? JSON.parse(kept.get(`soal:${game}`)) : [],
    used: games.flatMap(number => JSON.parse(kept.get(`soal:${number}`))),
    old: [`main:${game}`, ...['jual', 'giliran', 'babak'].flatMap(kind => named(`${kind}:${game}:`).map(key => `${kind}:${game}:${key}`))],
    openedAt: (round, player) => Number(kept.get(`buka:${round}:${player}`) ?? 0),
    startsAt: round => Number(kept.get(`mulai:${game}:${round}`) ?? 0),
    seats: named('nama:').map(player => ({ player, ...JSON.parse(kept.get(`nama:${player}`)) })).sort((a, b) => a.at - b.at || (a.player < b.player ? -1 : 1)),
  };
  // Yang udah keluar tetep keliatan kalo sempet ikut main
  table.seats = table.seats.filter(seat => !seat.gone || turn && Object.hasOwn(turn.lives, seat.player) || table.ids.some((_, round) => sale(round, seat.player)));
  table.round = turn ? turn.at : table.ids.findLastIndex((_, round) => table.startsAt(round));
  return table;
}

export const present = table => table.seats.filter(seat => !seat.gone);
export const seatOf = (table, player) => present(table).find(seat => seat.player === player);
export const hostOf = table => present(table)[0];
