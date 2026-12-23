// Pencocok jawaban: ejaan persis, lalu typo, lalu potongan kata, lalu kemiripan vector trigram.
const Match = (() => {
  const VAGUE = new Set(['the', 'of', 'and', 'de', 'la', 'el', 'da', 'del', 'di', 'republic', 'united', 'city', 'saint', 'san', 'new', 'north', 'south', 'east', 'west', 'battle', 'operation', 'club', 'king', 'soup', 'bread', 'rice', 'dance', 'noodles', 'noodle', 'tea', 'coffee', 'hat', 'cap', 'knife', 'dagger', 'black', 'white', 'red', 'great', 'democratic', 'islands', 'island']);
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\+/g, 'plus').replace(/#/g, 'sharp').replace(/&/g, ' and ');
  // 'The' di depan ga ngaruh, jadi Eagles dan The Eagles dianggap sama
  const bare = text => plain(text.trim()).replace(/^the\s+(?=\S)/, '');
  const squash = text => bare(text).replace(/[^a-z0-9]/g, '');
  const wordsOf = text => bare(text).replace(/['.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  let known = new Set();

  function keyFor(q, text) {
    const key = squash(text);
    const short = q.strip && key.endsWith(q.strip) ? key.slice(0, -q.strip.length) : key;
    return short || key;
  }

  function trigrams(key) {
    const counts = new Map(), padded = `  ${key} `;
    for (let i = 0; i < padded.length - 2; i++) {
      const gram = padded.slice(i, i + 3);
      counts.set(gram, (counts.get(gram) || 0) + 1);
    }
    return counts;
  }

  function cosine(a, b) {
    let dot = 0, sizeA = 0, sizeB = 0;
    for (const [gram, count] of a) { dot += count * (b.get(gram) || 0); sizeA += count * count; }
    for (const count of b.values()) sizeB += count * count;
    return dot / Math.sqrt(sizeA * sizeB);
  }

  function editDistance(a, b) {
    let before = [], row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
      }
      before = row; row = next;
    }
    return row[b.length];
  }

  // Nama kembar dimenangin yang jauh lebih terkenal, kayak Zidane bapaknya
  function claim(owners, word, answer) {
    const other = owners.get(word);
    const clear = other && other !== 'unclear' && (answer.tier - other.tier >= 2 || answer.place >= 5 * (other.place + 1));
    if (!clear) owners.set(word, other ? 'unclear' : answer);
  }

  function index(q) {
    q.keys = new Map();
    q.names = [];
    q.firsts = new Map();
    const lastWords = new Map();
    let place = 0;
    q.a.split('|').forEach((group, tier) => {
      q.names.push(group.split(',').map(entry => entry.split('=')[0]));
      for (const entry of group.split(',')) {
        const spellings = entry.split('=');
        const answer = { name: spellings[0], tier, place: place++, spellings: spellings.map(s => ({ key: keyFor(q, s), words: wordsOf(s) })) };
        for (const s of answer.spellings) if (!q.keys.has(s.key)) q.keys.set(s.key, answer);
        if (q.last) {
          const words = spellings[0].replace(/ (Jr|III|II|IV)\.?$/, '').split(' ').map(squash);
          claim(lastWords, words[words.length - 1], answer);
          // van Dijk sama De Bruyne ditulis utuh
          if (words.length > 2) claim(lastWords, words.slice(1).join(''), answer);
          if (words.length > 1 && !VAGUE.has(words[0])) claim(q.firsts, words[0], answer);
        }
      }
    });
    // Nama depan ngalah sama nama belakang, kecuali orangnya jauh lebih terkenal
    q.firsts.forEach((answer, word) => {
      const other = lastWords.get(word);
      if (q.keys.has(word) || (other && !(other.tier - answer.tier >= 2))) q.firsts.delete(word);
    });
    lastWords.forEach((answer, word) => {
      if (q.keys.has(word)) return;
      q.keys.set(word, answer);
      if (answer !== 'unclear') answer.spellings.push({ key: word, words: [word] });
    });
    q.answers = [...new Set(q.keys.values())].filter(answer => answer !== 'unclear');
  }

  function prepare(questions, otherNames) {
    questions.forEach(index);
    known = new Set([...questions.flatMap(q => [...q.keys.keys()]), ...otherNames.split(',').map(squash)]);
  }

  // africa ~ african, tapi mali bukan malicious
  const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 5
    && ((Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a))) || (a.length >= 6 && editDistance(a, b) <= 1)));

  // Yang menang harus jelas; kalo dua jawaban sama kuat, menang yang jauh lebih terkenal. Kalo masih imbang, pemain diminta lebih spesifik
  function pick(scored, least, margin) {
    scored.sort((a, b) => b.score - a.score);
    if (!scored.length || scored[0].score < least) return null;
    const close = scored.filter(one => scored[0].score - one.score < margin && one.score >= least).sort((a, b) => a.answer.tier - b.answer.tier);
    return close[1] && close[1].answer.tier - close[0].answer.tier < 2 ? 'unclear' : close[0].answer;
  }

  // Soal huruf: moose jangan sampe dikoreksi jadi goose. Kalo nama belakang yang dihitung, kata mana aja boleh cocok.
  function fits(q, text) {
    if (q.end) return squash(text).endsWith(q.end);
    if (!q.start) return true;
    return q.last ? wordsOf(text).some(word => word[0] === q.start) : squash(text).startsWith(q.start);
  }

  function find(q, text) {
    const key = keyFor(q, text);
    if (!key) return null;
    if (q.firsts.has(key)) return q.firsts.get(key);
    if (q.keys.has(key)) return q.keys.get(key);
    // Kata harus persis, soalnya typo dari satu kata sering jadi kata lain
    if (!fits(q, text) || q.cat === 'words') return null;
    const digits = key.replace(/\D/g, '');
    // Nama yang bener tapi bukan jawaban soal ini jangan dikoreksi jadi jawaban lain
    const elsewhere = known.has(key);
    if (elsewhere && q.cat === 'geography') return null;
    const best = (answer, rate) => ({ answer, score: Math.max(...answer.spellings.map(rate)) });

    if (key.length >= 4 && !elsewhere) {
      const allowed = key.length < 6 ? 1 : key.length < 10 ? 2 : 3;
      const typo = pick(q.answers.map(answer => best(answer, s => {
        if (s.key.length < 4 || s.key.replace(/\D/g, '') !== digits || Math.abs(s.key.length - key.length) > allowed) return -9;
        const gap = editDistance(key, s.key);
        return gap <= allowed && gap / s.key.length <= 0.26 ? -gap : -9;
      })), -3, 1);
      if (typo) return typo;
    }

    const typed = wordsOf(text);
    if (typed.some(word => word.length >= 4 && !VAGUE.has(word))) {
      const partial = pick(q.answers.map(answer => best(answer, s => {
        if (!typed.every(word => s.words.some(other => sameWord(word, other)))) return 0;
        return 0.5 + 0.5 * typed.join('').length / s.words.join('').length;
      })), 0.6, 0.03);
      if (partial) return partial;
    }

    if (key.length < 6 || elsewhere) return null;
    const vector = trigrams(key);
    return pick(q.answers.map(answer => best(answer, s =>
      s.key.replace(/\D/g, '') === digits ? cosine(vector, trigrams(s.key)) : 0)), 0.66, 0.08);
  }

  return { prepare, index, find, fits };
})();
