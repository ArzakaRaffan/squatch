// Tebakan di mode bebas. Jawaban dan poinnya diputusin di sini, browser cuma dikasih tau hasilnya
import { pickOf, readTyped, receive, redis, referee } from './_shared.mjs';
import { appealFor } from './_judge.mjs';

export async function POST(request) {
  const { refusal, caller, sent } = await receive(request);
  if (refusal) return refusal;
  const { id, last } = sent ?? {};
  if (!Object.hasOwn(referee.byId, id)) return new Response(null, { status: 400 });
  // Jangan sampe soal Daily bisa dicoba dulu di sini
  if (referee.isSoon(id)) return new Response(null, { status: 403 });
  // Belum nebak, cuma minta soalnya disiapin
  if (sent.typed === undefined) {
    await referee.load(id);
    return Response.json({});
  }
  const typed = readTyped(sent.typed);
  if (typed === null) return new Response(null, { status: 400 });
  const verdict = await referee.settle(id, typed, last === true, appealFor(caller));
  const picks = pickOf(id, verdict.sale);
  if (picks.length) await redis(picks).catch(failed => console.warn('Answer not counted', failed.message));
  return Response.json(verdict);
}
