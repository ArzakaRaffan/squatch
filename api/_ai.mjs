// Nanya AI sambil streaming: tiap ada potongan baru, seluruh tulisan yang udah ada dikasih
const AI_URL = 'https://routster.trackster.dev/v1/chat/completions';
export const FAST_MODEL = 'routster/gemini-3.1-flash-lite';

export async function* listen(model, content, patience, options) {
  const reply = await fetch(AI_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.ROUTSTER_KEY}`, 'Content-Type': 'application/json' },
    // Routster ga nerusin pesan system, jadi aturannya ikut di pesan biasa
    body: JSON.stringify({ model, stream: true, messages: [{ role: 'user', content }], ...options }),
    signal: AbortSignal.timeout(patience),
  });
  if (!reply.ok) throw new Error(`${model} ${reply.status}`);
  let waiting = '', said = '';
  for await (const chunk of reply.body.pipeThrough(new TextDecoderStream())) {
    const lines = (waiting + chunk).split('\n');
    waiting = lines.pop();
    for (const line of lines) {
      if (!line.startsWith('data: {')) continue;
      said += JSON.parse(line.slice(6)).choices?.[0]?.delta?.content ?? '';
      yield said;
    }
  }
}
