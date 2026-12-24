// Nyatet tebakan yang ditolak game, yang paling sering muncul jumlahnya paling gede
const SITE = /(^|\.)huntsquatch\.lol$/;
const LONGEST = 60;
// Daftarnya per bulan dan umurnya dihitung dari tebakan terakhir, jadi paling lama kesimpen 3 bulan
const KEEP_SECONDS = 60 * 24 * 60 * 60;
// Tiap tebakan makan 4 perintah, jadi segini masih muat di jatah gratis Upstash 500 ribu perintah sebulan
const DAILY_LIMIT = 4000;

async function redis(commands) {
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

function readMiss(body) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (typeof parsed?.id !== 'string' || typeof parsed.typed !== 'string') return null;
  const typed = parsed.typed.normalize('NFKC').toLowerCase().replace(/[\p{C}\s]+/gu, ' ').trim();
  if (!/^[a-z0-9-]{2,40}$/.test(parsed.id) || !typed || typed.length > LONGEST) return null;
  // Yang keliatan kayak email atau nomor telepon ga usah disimpen
  if (typed.includes('@') || typed.replace(/\D/g, '').length > 6) return null;
  return `${parsed.id} | ${typed}`;
}

export async function POST(request) {
  const origin = request.headers.get('origin');
  if (!URL.canParse(origin) || !SITE.test(new URL(origin).hostname)) return new Response(null, { status: 403 });
  if (!process.env.KV_REST_API_URL) return new Response('Database not connected', { status: 503 });
  const miss = readMiss(await request.text());
  if (!miss) return new Response(null, { status: 400 });

  const day = new Date().toISOString().slice(0, 10), counter = `jumlah:${day}`, list = `ditolak:${day.slice(0, 7)}`;
  const [today] = await redis([['INCR', counter]]);
  if (today > DAILY_LIMIT) return new Response(null, { status: 429 });
  await redis([['EXPIRE', counter, 2 * 24 * 60 * 60], ['ZINCRBY', list, 1, miss], ['EXPIRE', list, KEEP_SECONDS]]);
  return new Response(null, { status: 204 });
}
