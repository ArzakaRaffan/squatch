// Ngitung tiap jawaban dipilih berapa pemain, buat nentuin poinnya nanti. Dikirim sekali per game
import { byId, fromSite, redis, today, TWO_DAYS } from './_shared.mjs';

const ROUNDS = 7;
// Judul lagu terpanjang di daftar 207 huruf
const LONGEST = 210;
// Satu game makan paling banyak 9 perintah
const DAILY_GAMES = 600;

function readPicks(body) {
  let picks;
  try {
    picks = JSON.parse(body);
  } catch {
    return null;
  }
  if (!Array.isArray(picks) || !picks.length || picks.length > ROUNDS) return null;
  const fine = picks.every(pick => Object.hasOwn(byId, pick?.id) && typeof pick.name === 'string' && pick.name.trim() && pick.name.length <= LONGEST && !/\p{C}/u.test(pick.name));
  return fine && new Set(picks.map(pick => pick.id)).size === picks.length ? picks : null;
}

export async function POST(request) {
  if (!fromSite(request)) return new Response(null, { status: 403 });
  if (!process.env.KV_REST_API_URL) return new Response('Database not connected', { status: 503 });
  const picks = readPicks(await request.text());
  if (!picks) return new Response(null, { status: 400 });

  const counter = `game:${today()}`;
  const [games] = await redis([['INCR', counter], ['EXPIRE', counter, TWO_DAYS]]);
  if (games > DAILY_GAMES) return new Response(null, { status: 429 });
  await redis(picks.map(pick => ['HINCRBY', `dipilih:${pick.id}`, pick.name, 1]));
  return new Response(null, { status: 204 });
}
