// Daily: soal, waktu, dan jawabannya dicatet per browser, jadi ngapus localStorage ga bikin bisa ngulang.
// Browsernya dikenalin dari cookie yang ga bisa dibaca JavaScript
import { randomUUID } from 'node:crypto';
import { pickOf, readTyped, receive, redis, referee, reply, spend } from './_shared.mjs';
import { makeJudge } from './_judge.mjs';
import { roastAfter } from './_roast.mjs';

const { ROUNDS } = referee;
// Satu hari Daily kebuka 50 jam kalo dihitung dari negara paling timur sampe paling barat
const KEEP_SECONDS = 3 * 24 * 60 * 60;
const COOKIE_SECONDS = 400 * 24 * 60 * 60;
// Satu Daily makan sekitar 30 perintah. Kalo jatahnya abis, Daily tetep bisa dimainin tapi ga dicatet di sini
const LIMITS = { all: 180, each: 40 };
// 25 detik main, 10 detik waktu yang dibalikin pas ngecek, 10 detik buat sinyal lemot
const LATE_MS = 45000;

const playerOf = request => /(?:^|;\s*)pemain=([0-9a-f-]{36})(?:;|$)/.exec(request.headers.get('cookie') ?? '')?.[1];
const spotOf = (day, player, round, kind) => `harian:${day}:${player}:${round}:${kind}`;
const streakOf = player => `runtun:${player}`;
const NO_STREAK = { count: 0, day: 0 };
const readStreak = kept => kept ? JSON.parse(kept) : NO_STREAK;
// NX: yang pertama yang dipake, jadi soal yang udah dibuka atau dijawab ga bisa ditimpa
const keepFirst = (spot, value) => ['SET', spot, value, 'NX', 'EX', KEEP_SECONDS];

// Kalo Redis-nya mati atau jatahnya abis, Daily tetep bisa dimainin, cuma ga kecatet
const remember = commands => redis(commands).catch(failed => {
  console.warn('Daily not kept', failed.message);
  return null;
});

async function readGame(day, player) {
  const empty = { sales: [], opened: 0, streak: NO_STREAK };
  if (!player) return empty;
  const rounds = Array.from({ length: ROUNDS }, (_, round) => round);
  const replies = await remember([['MGET', streakOf(player), ...rounds.map(round => spotOf(day, player, round, 'jual')), ...rounds.map(round => spotOf(day, player, round, 'buka'))]]);
  if (!replies) return empty;
  const [kept] = replies;
  const sold = kept.slice(1, 1 + ROUNDS), opened = kept.slice(1 + ROUNDS), gap = sold.indexOf(null);
  const played = gap < 0 ? ROUNDS : gap;
  return { sales: sold.slice(0, played).map(sale => JSON.parse(sale)), opened: Number(opened[played] ?? 0), streak: readStreak(kept[0]) };
}

async function extendStreak(day, player) {
  const replies = await remember([['GET', streakOf(player)]]);
  if (!replies) return;
  const streak = readStreak(replies[0]), count = streak.day === day - 1 ? streak.count + 1 : 1;
  // best nentuin karakter yang udah kebuka, jadi disimpen seumur cookie-nya
  await remember([['SET', streakOf(player), JSON.stringify({ count, day, best: Math.max(streak.best ?? 0, count) }), 'EX', COOKIE_SECONDS]]);
}

async function openRound(day, round, known, caller) {
  await referee.load(referee.dailyIds(day)[round]);
  if (round > 0 && !known) return Response.json({});
  const quota = round === 0 ? await spend('harian', caller, LIMITS).catch(() => ({ over: true })) : { over: false };
  if (quota.over) return Response.json({});
  const player = known ?? randomUUID();
  await remember([keepFirst(spotOf(day, player, round, 'buka'), String(Date.now()))]);
  return Response.json({}, { headers: { 'Set-Cookie': `pemain=${player}; Max-Age=${COOKIE_SECONDS}; Path=/api/daily; HttpOnly; Secure; SameSite=Strict` } });
}

async function guess(day, round, typed, last, player, caller) {
  const id = referee.dailyIds(day)[round], judge = makeJudge(caller), spot = player && spotOf(day, player, round, 'jual');
  const answer = (verdict, sale) => reply(verdict, roastAfter(judge, referee.byId[id], sale), judge.chores);
  // Ngecek catetan sama nilai jawabannya barengan, jadi ga nunggu dua kali
  const [replies, inTime] = await Promise.all([
    player && remember([['MGET', spot, spotOf(day, player, round, 'buka')]]),
    referee.settle(id, typed, last, judge.appeal),
  ]);
  const [sold, opened] = replies?.[0] ?? [];
  if (sold) return new Response(null, { status: 409 });
  if (!opened) return answer(inTime, inTime.sale);
  const verdict = Date.now() - Number(opened) > LATE_MS ? await referee.settle(id, '', true) : inTime;
  if (!verdict.sale) return answer(verdict);
  const noted = await remember([keepFirst(spot, JSON.stringify(verdict.sale)), ...pickOf(id, verdict.sale)]);
  // Keduluan tab lain
  if (noted && noted[0] !== 'OK') return new Response(null, { status: 409 });
  if (round === ROUNDS - 1) judge.chores.push(extendStreak(day, player));
  return answer(verdict, verdict.sale);
}

export async function POST(request) {
  const { refusal, caller, sent } = await receive(request);
  if (refusal) return refusal;
  const { day, round, last } = sent ?? {}, player = playerOf(request), isOpen = referee.isOpen(day);
  // Jam server selalu dikirim, biar browser yang jamnya salah atau dimajuin bisa nanya lagi pake tanggal yang bener
  if (round === undefined) {
    if (!isOpen) return Response.json({ now: Date.now() });
    return Response.json({ now: Date.now(), ids: referee.dailyIds(day), soon: referee.soonIds(), ...await readGame(day, player) });
  }
  if (!isOpen || !Number.isInteger(round) || round < 0 || round >= ROUNDS) return new Response(null, { status: 400 });
  if (sent.typed === undefined) return openRound(day, round, player, caller);
  const typed = readTyped(sent.typed);
  if (typed === null) return new Response(null, { status: 400 });
  return guess(day, round, typed, last === true, player, caller);
}
