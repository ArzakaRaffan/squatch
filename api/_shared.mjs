// Dipake judge.mjs sama count.mjs. Nama yang diawali garis bawah ga dijadiin alamat sama Vercel
import { readFileSync } from 'node:fs';

const SITE = /(^|\.)huntsquatch\.lol$/;
export const TWO_DAYS = 2 * 24 * 60 * 60;

const questions = new Function(`${readFileSync(new URL('../questions.js', import.meta.url), 'utf8')};return QUESTIONS`)();
export const byId = Object.fromEntries(questions.map(q => [q.id, q]));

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

export function fromSite(request) {
  const origin = request.headers.get('origin');
  return URL.canParse(origin) && SITE.test(new URL(origin).hostname);
}

export const today = () => new Date().toISOString().slice(0, 10);
