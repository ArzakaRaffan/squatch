// Dipake semua file di api/. Nama yang diawali garis bawah ga dijadiin alamat sama Vercel
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { makeReferee } from '../referee.mjs';

const SITE = /(^|\.)(huntsquatch\.lol|vercel\.app)$/;
const TASTER = 'c-hotdrink';
const TWO_DAYS = 2 * 24 * 60 * 60;
const LONGEST_BODY = 4000;
// Satu alamat paling banyak segini permintaan per menit, kecuali filenya minta batas lain. Diitung di memori doang, jadi ga makan jatah Redis
const PER_MINUTE = 90;

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const bank = new Function(`${['questions.js', 'draw.js', 'daily.js', 'match.js', 'rules.js'].map(read).join(';')};return { QUESTIONS, COUNTRY_NAMES, DAILY, Match, Draw, RULES }`)();
export const rules = bank.RULES;
export const referee = makeReferee({ ...bank, words: read('dictionary.txt'), readPack: async pack => JSON.parse(read(`packs/${pack}.json`)) });

// Soal Daily yang belum lewat ga boleh keluar di sini
function openPool() {
  const soon = new Set(referee.soonIds());
  return bank.QUESTIONS.filter(q => !soon.has(q.id) && q.id !== TASTER);
}
export const drawWide = (cat, seen, count) => bank.Draw.wide(cat, openPool(), seen, count);

export async function redis(commands) {
  const reply = await fetch(`${process.env.KV_REST_API_URL}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}` },
    body: JSON.stringify(commands),
  });
  if (!reply.ok) throw new Error(`Redis ${reply.status}`);
  const answers = await reply.json(), failed = answers.find(answer => answer.error);
  if (failed) throw new Error(failed.error);
  return answers.map(answer => answer.result);
}

// Dengerin satu saluran Redis sampe signal-nya dibatalin. onOpen dipanggil begitu nyambung
export async function hear(channel, signal, onOpen, onNote) {
  const reply = await fetch(`${process.env.KV_REST_API_URL}/subscribe/${channel}`, {
    method: 'POST', headers: { Authorization: `Bearer ${process.env.KV_REST_API_TOKEN}`, Accept: 'text/event-stream' }, signal,
  });
  if (!reply.ok) throw new Error(`Redis ${reply.status}`);
  let waiting = '';
  for await (const part of reply.body.pipeThrough(new TextDecoderStream())) {
    const lines = (waiting + part).split('\n');
    waiting = lines.pop();
    for (const line of lines) {
      const [, kind, note] = /^data: ?(\w+),[^,]*,(.*)$/.exec(line.trimEnd()) ?? [];
      if (kind === 'subscribe') onOpen();
      if (kind === 'message') onNote(note);
    }
  }
}

function fromSite(request) {
  const origin = request.headers.get('origin');
  return URL.canParse(origin) && SITE.test(new URL(origin).hostname);
}

// IP-nya diacak dulu dan gantian tiap hari, jadi yang kesimpen ga bisa dibalikin ke orangnya. IPv6 dilihat depannya aja, soalnya belakangnya gampang diganti
function callerOf(request) {
  const ip = request.headers.get('x-real-ip') ?? '';
  const home = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip;
  return createHmac('sha256', process.env.KV_REST_API_TOKEN).update(`${today()} ${home}`).digest('hex').slice(0, 16);
}

let minute = 0;
const recent = new Map();
function isFlooding(caller, most) {
  const thisMinute = Math.floor(Date.now() / 60000);
  if (thisMinute !== minute) recent.clear();
  minute = thisMinute;
  recent.set(caller, (recent.get(caller) ?? 0) + 1);
  return recent.get(caller) > most;
}

// Isi kirimannya kalo lolos semua pemeriksaan, atau jawaban penolakannya
export async function receive(request, most = PER_MINUTE) {
  if (!fromSite(request)) return { refusal: new Response(null, { status: 403 }) };
  if (!process.env.KV_REST_API_URL) return { refusal: new Response('Database not connected', { status: 503 }) };
  const caller = callerOf(request);
  if (isFlooding(caller, most)) return { refusal: new Response(null, { status: 429 }) };
  const body = await request.text();
  if (body.length > LONGEST_BODY) return { refusal: new Response(null, { status: 413 }) };
  try {
    return { caller, sent: JSON.parse(body) };
  } catch {
    return { refusal: new Response(null, { status: 400 }) };
  }
}

// Jatah harian buat semua orang dan buat satu alamat. Perintah extra numpang di kiriman yang sama
export async function spend(kind, caller, limits, extra = []) {
  const quota = `jatah:${today()}`;
  const [all, own, ...rest] = await redis([['HINCRBY', quota, kind, 1], ['HINCRBY', quota, `${kind} ${caller}`, 1], ...extra]);
  if (all === 1) await redis([['EXPIRE', quota, TWO_DAYS]]);
  return { over: all > limits.all || own > limits.each, rest };
}

export const today = () => new Date().toISOString().slice(0, 10);

// Ketikan pemain yang udah rapi, atau null kalo bentuknya ngaco
const LONGEST = 60;
export function readTyped(typed) {
  if (typeof typed !== 'string' || typed.length > LONGEST) return null;
  return typed.normalize('NFKC').replace(/[\p{C}\s]+/gu, ' ').trim();
}

// Segel jawaban yang udah dinilai, jadi skor di link tantangan ga bisa dikarang
export const sealOf = (id, { name, said, price }) => createHmac('sha256', process.env.KV_REST_API_TOKEN).update(JSON.stringify(['segel', id, name, said, price])).digest('hex').slice(0, 24);

// Tiap jawaban dipilih berapa pemain, buat nentuin poinnya nanti. Soal coba-coba di halaman depan ga diitung
const PICKS_PER_DAY = 3000;
let picked = { day: '', count: 0 };
export function pickOf(id, sale) {
  if (picked.day !== today()) picked = { day: today(), count: 0 };
  if (!sale?.price || id === TASTER || ++picked.count > PICKS_PER_DAY) return [];
  return [['HINCRBY', `dipilih:${id}`, sale.name, 1]];
}

// Putusannya dikirim begitu ada, ledekannya nyusul di sambungan yang sama. Jadi dua-duanya jalan barengan dan ga saling nunggu
export function reply(verdict, roast, chores) {
  const letters = new TextEncoder();
  const body = new ReadableStream({
    async start(out) {
      const send = line => out.enqueue(letters.encode(`${JSON.stringify(line)}\n`));
      send(verdict);
      const line = await roast;
      if (line) send({ roast: line });
      await Promise.all(chores);
      out.close();
    },
  });
  return new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } });
}
