// Wasitnya: nyocokin jawaban, ngasih poin, milih contoh jawaban, megang kalender Daily.
// Di situsnya jalan di server, jadi daftar jawabannya ga pernah dikirim ke browser
const ROUNDS = 7;
export const PRICES = [10, 20, 40, 60, 80, 100];
// Contoh jawaban paling banyak sepuluh. Tiap tingkat ngambil yang paling dikenal
const SAMPLES = [1, 1, 1, 2, 2, 2];
const HOUR_MS = 3600000, DAY_MS = 24 * HOUR_MS, FIRST_DAY = Date.UTC(2026, 11, 23);
// Browser disuruh ngindarin dua hari lebih banyak, biar halaman yang kebuka semaleman ga nabrak larangannya
const DAYS_AHEAD = 4, SPARE_DAYS = 2;
// Soal dari packs/ yang disimpen di memori. Kalo lebih, yang paling lama ga kepake dibuang
const WARM = 40;

export function makeReferee({ QUESTIONS, COUNTRY_NAMES, DAILY, Match, words, readPack }) {
  const byId = Object.fromEntries(QUESTIONS.map(q => [q.id, q])), warm = new Map();
  Match.prepare(QUESTIONS.filter(q => q.a), COUNTRY_NAMES, words);

  async function load(id) {
    const q = byId[id];
    if (!q.pack) return q;
    if (!warm.has(id)) {
      const answers = await readPack(q.pack);
      const ready = { ...q, a: answers[id] };
      Match.index(ready);
      warm.set(id, ready);
    }
    const ready = warm.get(id);
    warm.delete(id);
    warm.set(id, ready);
    if (warm.size > WARM) warm.delete(warm.keys().next().value);
    return ready;
  }

  function rule(q, typed) {
    const answer = Match.find(q, typed);
    if (!answer && !Match.fits(q, typed)) return { hint: q.end ? `It has to end with ${q.end.toUpperCase()}.` : `The ${q.last ? 'first or last name' : 'answer'} has to start with ${q.start.toUpperCase()}.` };
    if (!answer && q.cat === 'words') return { hint: `"${typed}" does not count here. Check the rule and the spelling.`, missed: true };
    if (!answer) return { hint: `"${typed}" does not count here. Look again.`, missed: true };
    if (answer === 'unclear' && q.pair) return { hint: `"${typed}" is only half of it. Name both.` };
    if (answer === 'unclear') return { hint: `"${typed}" could be more than one. Be more specific.` };
    return { answer };
  }

  // Yang langka duluan. Jawaban pemain selalu ikut, yang dilolosin juri juga
  function samplesFor(q, name, price) {
    const samples = q.names.flatMap((names, tier) => names.filter((one, i) => i < SAMPLES[tier] || one === name).map(one => ({ name: one, price: PRICES[tier] })));
    if (price && !samples.some(one => one.name === name)) samples.push({ name, price });
    samples.sort((a, b) => a.price - b.price).reverse();
    return { samples, more: Math.max(0, q.names.flat().length - samples.length) };
  }
  const saleOf = (q, answer, typed) => ({
    name: answer ? answer.name : 'No answer', said: answer ? Match.saidAs(q, answer, typed) : 'No answer', price: answer ? PRICES[answer.tier] : 0, typed,
    ...samplesFor(q, answer?.name, answer ? PRICES[answer.tier] : 0),
  });

  // appeal: juri AI, ditanya kalo jawabannya ga ada di daftar. last: ga ada kesempatan lagi, entah waktunya abis atau dilewatin
  async function settle(id, typed, last, appeal) {
    let q = await load(id), verdict = typed ? rule(q, typed) : {};
    if (verdict.missed) {
      const passed = await appeal(q, typed);
      q = await load(id);
      if (passed?.unchecked) verdict = { hint: `Could not check "${typed}" right now. Try again or name something else.` };
      else if (passed) verdict = { answer: Match.accept(q, typed, passed.name, passed.tier) };
    }
    if (verdict.answer || last) return { sale: saleOf(q, verdict.answer, typed) };
    return { hint: verdict.hint };
  }

  // Contoh jawaban buat jawaban yang udah dinilai sebelumnya
  const review = async (id, { name, price }) => samplesFor(await load(id), name, price);

  // Tanggal tiap negara beda, dari UTC-12 sampe UTC+14
  const dayAt = hours => Math.floor((Date.now() + hours * HOUR_MS - FIRST_DAY) / DAY_MS) + 1;
  const isOpen = day => Number.isInteger(day) && day >= Math.max(1, dayAt(-12)) && day <= Math.max(1, dayAt(14));
  // Kalo kalendernya abis, balik ke baris pertama
  const dailyIds = day => DAILY[(day - 1) % DAILY.length];
  // Soal Daily yang lagi kebuka dan beberapa hari ke depan, urut abjad biar ga ketauan yang mana buat hari apa
  function idsUntil(ahead) {
    const days = [];
    for (let day = Math.max(1, dayAt(-12)); day <= Math.max(1, dayAt(14)) + ahead; day++) days.push(day);
    return days.flatMap(dailyIds).sort();
  }
  const soonIds = () => idsUntil(DAYS_AHEAD + SPARE_DAYS), isSoon = id => idsUntil(DAYS_AHEAD).includes(id);

  return { byId, load, settle, review, isOpen, dailyIds, soonIds, isSoon, ROUNDS };
}
