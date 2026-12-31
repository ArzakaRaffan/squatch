// Yang boleh diliat satu pemain dari satu meja
import { referee } from './_shared.mjs';
import { hostOf, seatOf } from './_table.mjs';
import { viewTurns } from './_turns.mjs';

const { ROUNDS } = referee;
// Jawaban semua orang di satu soal
const rowsOf = (table, round) => table.seats.flatMap(({ player }, seat) => {
  const sale = table.sale(round, player);
  return sale ? [{ seat, name: sale.name, said: sale.said, price: sale.price, taken: sale.taken === true }] : [];
});
export const playedBy = (table, player) => table.ids.filter((_, round) => table.sale(round, player)).length;

function viewDare(table, player) {
  const { kind, code, game, ids, seats } = table, me = seatOf(table, player), now = Date.now();
  const done = me ? playedBy(table, player) : 0, over = done === ROUNDS;
  const rounds = ids.map((_, at) => rowsOf(table, at)), totals = seats.map((_, seat) => rounds.flat().reduce((sum, row) => row.seat === seat ? sum + row.price : sum, 0));
  return {
    kind, code, cat: 'all', game, over, ids: me ? ids : [], mine: ids.slice(0, done).map((_, at) => table.sale(at, player)),
    openFor: me && !over && table.openedAt(done, player) ? now - table.openedAt(done, player) : 0,
    rounds: over ? rounds : [],
    seats: seats.map((seat, at) => ({ name: seat.name, hunter: seat.hunter, you: seat === me, played: playedBy(table, seat.player), total: playedBy(table, seat.player) === ROUNDS ? totals[at] : null })),
  };
}
function viewLobby(table, player) {
  const { kind, code, game, plan, chat, seats } = table, me = seatOf(table, player);
  return { kind, code, cat: plan.cat, game, plan, chat: me ? chat : [], over: false, ids: [], mine: [], startsIn: 0, seats: seats.map(seat => ({ name: seat.name, hunter: seat.hunter, you: seat === me, host: seat === hostOf(table), gone: false })) };
}

export function viewOf(table, player) {
  if (table.turn) return viewTurns(table, player);
  return table.kind === 'dare' ? viewDare(table, player) : viewLobby(table, player);
}
