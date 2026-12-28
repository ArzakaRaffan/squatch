// Nanya AI sambil streaming: tiap ada potongan baru, seluruh tulisan yang udah ada dikasih
const AI_URL = 'https://routster.trackster.dev/v1/chat/completions';
export const FAST_MODEL = { model: 'routster/gemini-3.1-flash-lite' };
// Kalo DeepSeek dibiarin mikir dulu, jatah tulisannya abis sebelum ngasih putusan
export const DEEPSEEK = { model: 'routster/deepseek-v4.1-flash', reasoning_effort: 'none' };

export async function* listen(ai, content, patience, options) {
  const reply = await fetch(AI_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.ROUTSTER_KEY}`, 'Content-Type': 'application/json' },
    // Routster ga nerusin pesan system, jadi aturannya ikut di pesan biasa
    body: JSON.stringify({ ...ai, stream: true, messages: [{ role: 'user', content }], ...options }),
    signal: AbortSignal.timeout(patience),
  });
  if (!reply.ok) throw new Error(`${ai.model} ${reply.status}`);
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
