// Tebakan di mode bebas. Jawaban dan poinnya diputusin di sini, browser cuma dikasih tau hasilnya
import { pickOf, readTyped, receive, redis, referee, reply, sealOf } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { roastAfter } from './_roast.mjs';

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
  const judge = makeJudge(caller), verdict = await referee.settle(id, typed, last === true, judge.appeal);
  if (verdict.sale) verdict.sale.seal = sealOf(id, verdict.sale);
  const picks = pickOf(id, verdict.sale);
  if (picks.length) judge.chores.push(redis(picks).catch(failed => console.warn('Answer not counted', failed.message)));
  return reply(verdict, roastAfter(judge, referee.byId[id], verdict.sale), judge.chores);
}
