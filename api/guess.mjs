// Tebakan di mode bebas. Jawaban dan poinnya diputusin di sini, browser cuma dikasih tau hasilnya
import { pickOf, readTyped, receive, redis, referee, reply, sealOf } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { roastAfter } from './_roast.mjs';
import { ideaFor, ideaOf } from './_twin.mjs';

// Di Blitz orang bisa ngirim puluhan jawaban semenit
const PER_MINUTE = 240, MOST_SAID = 30;

export async function POST(request) {
  const { refusal, caller, sent } = await receive(request, PER_MINUTE);
  if (refusal) return refusal;
  const { id, last, blitz, said = [] } = sent ?? {};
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
  const picks = pickOf(id, verdict.sale);
  if (picks.length) judge.chores.push(redis(picks).catch(failed => console.warn('Answer not counted', failed.message)));
  if (blitz === true) {
    // Soalnya masih jalan, jadi contoh jawabannya ditahan sampe permintaan terakhir. Ledekannya ga sempet kebaca, ga usah dibikin
    if (verdict.sale && last !== true) {
      const { name, said: words, price } = verdict.sale, before = Array.isArray(said) ? said.slice(0, MOST_SAID).flatMap(one => readTyped(one) || []) : [];
      verdict.sale = { name, said: words, price, idea: await ideaFor(await referee.load(id), name, before.map(one => ({ name: one, idea: ideaOf(id, one) }))) };
    }
    return reply(verdict, null, judge.chores);
  }
  if (verdict.sale) verdict.sale.seal = sealOf(id, verdict.sale);
  return reply(verdict, roastAfter(judge, referee.byId[id], verdict.sale), judge.chores);
}
