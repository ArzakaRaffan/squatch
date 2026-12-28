// Pencocok jawaban: ejaan persis, lalu typo, lalu potongan kata, lalu kemiripan vector trigram.
const Match = (() => {
  const VAGUE = new Set(['the', 'of', 'and', 'de', 'la', 'el', 'da', 'del', 'di', 'republic', 'united', 'city', 'saint', 'san', 'new', 'north', 'south', 'east', 'west', 'battle', 'operation', 'club', 'king', 'soup', 'bread', 'rice', 'dance', 'noodles', 'noodle', 'tea', 'coffee', 'hat', 'cap', 'knife', 'dagger', 'black', 'white', 'red', 'great', 'democratic', 'islands', 'island', 'mount', 'mountain', 'lake', 'river']);
  const plain = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\+/g, 'plus').replace(/#/g, 'sharp').replace(/&/g, ' and ');
  // 'The' di depan ga ngaruh, jadi Eagles dan The Eagles dianggap sama
  const bare = text => plain(text.trim()).replace(/^the\s+(?=\S)/, '');
  const squash = text => bare(text).replace(/[^a-z0-9]/g, '');
  const wordsOf = text => bare(text).replace(/['.]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  const SERIES = 40;
  // Soal bebas: kata sambung dan kata kerja serbaguna ga dihitung, jadi "get a haircut" sama aja kayak "haircut"
  const FILLER = new Set('a an the my your his her their our its some someone something somebody people very really too so lots lot of in on at for to with from and or get gets getting go goes going have has having make makes making do does doing be being is are was take takes taking use using give giving i we you they he she it when will'.split(' '));
  const REFUSING = new Set(['no', 'not', 'never', 'dont', 'without', 'cant', 'cannot', 'bad']);
  const SPARE_WORDS = 2;
  // Tingkat 4 ke atas, yaitu jawaban 80 dan 100 poin
  const PRICEY_TIER = 4, PRICEY_GAP = 0.24;
  const TITLE = /^\s*(?:general|jenderal|jendral|king|queen|prince|princess|pangeran|raja|ratu|sultan|emperor|empress|president|presiden|sir|lady|lord|saint|dr|mr|mrs|bung|pak|bapak|ibu|coach|prophet|pope|raden|kapten|captain)\.?\s+(?=\S)/i;
  const ARTICLE = /^\s*(?:an?|some)\s+(?=\S{3})/i;
  const SHORT_MOUNT = /^\s*mt\.?\s+(?=\S)/i;
  const CLUB = /^\s*(?:fc|afc|sc|cf)\s+(?=\S)|(?<=\S)\s+(?:fc|afc|sc|cf)\s*$/i;
  let known = new Set(), dictionary = new Set();

  // cries, crying, cried jadi satu bentuk
  function stem(word) {
    if (word.length < 4) return word;
    const root = word.replace(/ies$|ied$/, 'y').replace(/(?:ing|ed|es|s)$/, '');
    return root.length < 3 ? word : root.replace(/([bdgklmnprt])\1$/, '$1').replace(/e$/, '');
  }
  // introduce myself sama aja kayak introduce themselves
  const REFLEXIVE = /^(?:my|your|her|him|them|our|one)sel(?:f|ves)$/;
  const coreOf = text => wordsOf(text).filter(word => !FILLER.has(word)).map(word => REFLEXIVE.test(word) ? 'self' : stem(word));
  // Kata yang cuma nggambarin, jadi "cute dog" tetep dog
  const DESCRIBING = new Set('big small little tiny huge old new good nice great cute pretty beautiful favourite favorite own other more many cheap expensive real buy bring see show serve play number wear name'.split(' ').map(stem));
  const lastOf = words => words[words.length - 1];

  // Kata yang nyisa setelah jawabannya diambil, atau null kalo jawabannya ga kebawa semua
  function sparesOf(typed, core) {
    const spares = [...typed];
    for (const word of core) {
      if (!spares.includes(word)) return null;
      spares.splice(spares.indexOf(word), 1);
    }
    return spares;
  }

  // Kalo soalnya ngebedain red card sama yellow card, black card ga boleh dianggep card doang
  function isOtherKind(q, typed, core) {
    const head = lastOf(core), spares = sparesOf(typed, core);
    if (lastOf(typed) !== head || spares.every(word => DESCRIBING.has(word))) return false;
    return q.answers.some(answer => answer.spellings.some(s => s.core.length > core.length && lastOf(s.core) === head && sparesOf(s.core, core)));
  }

  // "a really cute dog" berisi "dog". Yang ketemu harus jawaban paling panjang, dan kata yang nyisa ga boleh banyak
  function findLoose(q, text) {
    const typed = coreOf(text), refuses = core => core.some(word => REFUSING.has(word));
    if (!typed.length) return null;
    let found = null, longest = [];
    for (const answer of q.answers) {
      for (const { core } of answer.spellings) {
        if (core.length <= longest.length || typed.length - core.length > SPARE_WORDS || refuses(core) !== refuses(typed)) continue;
        if (sparesOf(typed, core)) { found = answer; longest = core; }
      }
    }
    // Apple juice bukan apple, play chess with me bukan play. Kalo yang kena cuma kata depannya, biar juri yang nentuin
    if (longest.length === 1 && typed[0] === longest[0] && typed.some(word => word !== typed[0])) return null;
    return found && !isOtherKind(q, typed, longest) ? found : null;
  }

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

  // Itungan kasar yang murah: kalo potongan yang sama aja kurang, kemiripannya pasti di bawah least
  function canReach(vector, most, key, least) {
    const padded = `  ${key} `, grams = padded.length - 2, needed = least * Math.sqrt(vector.size * grams);
    let shared = 0;
    for (let i = 0; i < grams; i++) {
      if (vector.has(padded.slice(i, i + 3))) shared++;
      // Sisanya cocok semua juga udah ga bakal nyampe
      else if ((shared + grams - i - 1) * most < needed) return false;
    }
    return shared * most >= needed;
  }

  // Berhenti duluan kalo dua baris berturut-turut udah lewat batas, soalnya hasilnya ga mungkin turun lagi
  function editDistance(a, b, limit = Infinity) {
    let before = [], least = 0, row = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const next = [i], above = least;
      least = i;
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) next[j] = Math.min(next[j], before[j - 2] + 1);
        if (next[j] < least) least = next[j];
      }
      if (least > limit && above > limit) return limit + 1;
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

  const answerOf = (q, spellings, tier, place) => ({ name: spellings[0], tier, place, spellings: spellings.map(s => ({ text: s, key: keyFor(q, s), words: wordsOf(s), core: q.loose && coreOf(s) })) });

  function index(q) {
    q.keys = new Map();
    q.names = [];
    q.firsts = new Map();
    q.asked = new Set(coreOf(q.q));
    const lastWords = new Map(), asked = wordsOf(q.q);
    let place = 0;
    q.a.split('|').forEach((group, tier) => {
      q.names.push(group.split(',').map(entry => entry.split('=')[0]));
      for (const entry of group.split(',')) {
        const spellings = entry.split('='), answer = answerOf(q, spellings, tier, place++);
        for (const s of answer.spellings) if (!q.keys.has(s.key)) q.keys.set(s.key, answer);
        if (q.last) {
          const words = spellings[0].replace(/ (Jr|III|II|IV)\.?$/, '').split(' ').map(squash);
          // Soal bajak laut: kata pirate bukan nama belakangnya Patchy the Pirate
          if (!asked.includes(words[words.length - 1])) claim(lastWords, words[words.length - 1], answer);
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

  function prepare(questions, otherNames, words) {
    dictionary = new Set(words.split('\n'));
    questions.forEach(index);
    known = new Set([...questions.flatMap(q => [...q.keys.keys()]), ...otherNames.split(',').map(squash)]);
  }

  // africa ~ african, tapi mali bukan malicious
  const sameWord = (a, b) => a === b || (Math.min(a.length, b.length) >= 5
    && ((Math.abs(a.length - b.length) <= 2 && (a.startsWith(b) || b.startsWith(a))) || (a.length >= 6 && Math.abs(a.length - b.length) <= 1 && editDistance(a, b, 1) <= 1)));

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
    // judul kayak A Star Is Born sah di huruf A walau kata sandangnya dibuang
    if (!q.start || (q.title && /^\s*an? /i.test(text))) return true;
    return q.last ? wordsOf(text).some(word => word[0] === q.start) : squash(text).startsWith(q.start);
  }

  function findClose(q, text) {
    const key = keyFor(q, text);
    if (!key) return null;
    // Soal famous Henry ga bisa dijawab henry doang
    if (q.last && wordsOf(q.q).includes(key)) return 'unclear';
    if (q.firsts.has(key)) return q.firsts.get(key);
    if (q.keys.has(key)) return q.keys.get(key);
    // Kata harus persis, soalnya typo dari satu kata sering jadi kata lain
    if (!fits(q, text) || q.cat === 'words') return null;
    const digits = key.replace(/\D/g, '');
    // Nama yang bener tapi bukan jawaban soal ini jangan dikoreksi jadi jawaban lain
    const elsewhere = known.has(key);
    if (elsewhere && q.cat === 'geography') return null;
    const best = (answer, rate) => ({ answer, score: answer.spellings.reduce((top, s) => Math.max(top, rate(s)), -Infinity) });

    const typed = wordsOf(text);
    // Mexican revolution ejaannya udah bener, jadi jangan dikoreksi jadi American Revolution. Yang boleh beda cuma akhiran, kayak chalks sama chalk.
    // Nama orang ga ikut, soalnya Micheal juga nama beneran
    const isSpelled = !q.last && typed.every(word => dictionary.has(word));
    const roots = typed.map(stem).join(' '), isSameRoot = s => s.words.map(stem).join(' ') === roots;
    // Columbia sama hungry juga kata beneran, tapi kalo cuma selisih satu huruf dari jawaban populer ya pasti maksudnya itu.
    // Tiga kata ke atas boleh selisih dua, soalnya hampir ga mungkin kebetulan mirip
    const isSlip = (s, tier) => key.length >= 6 && key[0] === s.key[0] && (typed.length > 2 ? editDistance(key, s.key, 2) < 3 : tier < 2 && editDistance(key, s.key, 1) < 2);
    // Central Africa itu Central African Republic
    const isSameStem = (word, other) => stem(word) === stem(other) || typed.length > 1 && word.length >= 5 && sameWord(word, other) && other.startsWith(word);
    // Tiap kata harus mirip, biar Klepon cake ga jadi Lemon cake dan pemberontakan PKI ga jadi pemberontakan Taiping
    const everyWord = (s, tier) => {
      // Poin gede jangan dari tebak-tebakan, biar kirigami ga jadi Kiribati terus dapet 100. Leichenstein masih boleh, ejaannya deket banget
      if (tier >= PRICEY_TIER && (key[0] !== s.key[0] || editDistance(key, s.key) > s.key.length * PRICEY_GAP)) return false;
      if (!s.text) return s.key.length >= key.length - 2;
      const near = (word, other) => {
        // Orang jarang typo di huruf depan, jadi kalo itu juga beda ngitungnya dari kata yang lebih pendek
        const isSameStart = word[0] === other[0], length = isSameStart ? word.length : Math.min(word.length, other.length);
        // Billy Eilish pasti maksudnya Billie Eilish, tapi Steve Parrot bukan Steve Barron yang jarang dikenal
        const share = !isSameStart ? 4 : !q.last ? 3 : tier < 2 ? 2 : 4;
        const allowed = Math.max(1, Math.floor(length / share));
        // Beda panjangnya aja udah kelewat, jadi ga usah dihitung
        return (allowed > 4 || Math.abs(word.length - other.length) <= allowed) && editDistance(word, other, 4) <= allowed;
      };
      // Letterboxd bukan Letter, jadi satu kata juga harus mirip panjangnya
      if (typed.length < 2) return near(key, s.key) || s.words.some(other => near(key, other));
      // spider man ditulis Spiderman
      return typed.every(word => q.loose && (FILLER.has(word) || DESCRIBING.has(stem(word))) || !q.last && word.length > 2 && s.key.includes(word) || s.words.some(other => near(word, other)));
    };

    if (key.length >= 4 && !elsewhere && !VAGUE.has(key)) {
      const allowed = key.length < 6 ? 1 : key.length < 10 ? 2 : 3;
      const typo = pick(q.answers.map(answer => best(answer, s => {
        if (isSpelled && !isSameRoot(s) && !isSlip(s, answer.tier)) return -9;
        if (s.key.length < 4 || Math.abs(s.key.length - key.length) > allowed || s.key.replace(/\D/g, '') !== digits) return -9;
        const gap = editDistance(key, s.key, allowed);
        return gap <= allowed && gap / s.key.length <= 0.29 && (gap < 2 || everyWord(s, answer.tier)) ? -gap : -9;
      })), -3, 1);
      // Kata pendek yang cuma mirip nama belakang harus orang yang emang dikenal, biar kili ga jadi Aleksis Kivi
      if (typo && (key.length >= 6 || typo.tier < 2 || typo === 'unclear' || typo.spellings.some(s => s.text && editDistance(key, s.key) <= allowed))) return typo;
    }

    if (typed.some(word => word.length >= 4 && !VAGUE.has(word))) {
      const partial = pick(q.answers.map(answer => best(answer, s => {
        if (!typed.every(word => s.words.some(other => isSpelled ? isSameStem(word, other) : sameWord(word, other)))) return 0;
        return 0.5 + 0.5 * typed.join('').length / s.words.join('').length;
      })), 0.6, 0.03);
      // Yang diminta dua nama, jadi Taylor Swift doang belum cukup. El Clasico boleh ditulis clasico
      if (partial && q.pair) {
        const named = s => {
          const sides = s.text.split(/ and | & /i);
          return sides.length < 2 ? key.length > 0.7 * s.key.length : sides.every(side => wordsOf(side).some(word => typed.some(said => sameWord(said, word))));
        };
        return q.answers.find(answer => answer.spellings.some(s => typed.every(word => s.words.some(other => sameWord(word, other))) && named(s))) ?? 'unclear';
      }
      // Baahubali = film Baahubali yang paling dikenal, asal yang depannya sama ga kebanyakan kayak Mount atau Lake
      if (partial === 'unclear' && !q.last) {
        const series = q.answers.filter(answer => answer.spellings.some(s => typed.every((word, i) => s.words[i] === word)));
        if (series.length && series.length <= SERIES) return series.reduce((first, answer) => answer.place < first.place ? answer : first);
      }
      // Satu kata kayak poland ga cukup buat nunjuk Slovak invasion of Poland
      if (partial && partial !== 'unclear' && typed.length === 1 && partial.tier > 1
        && !partial.spellings.some(s => s.words[0] === typed[0] || (s.words.includes(typed[0]) && s.key.length <= 2 * key.length))) return 'unclear';
      // Yang ditanya bentuk namanya, jadi pizza doang ga boleh dilengkapin jadi White pizza
      if (partial && q.whole && typed.length === 1) return 'unclear';
      if (partial) return partial;
    }

    if (key.length < 6 || elsewhere || isSpelled) return null;
    const vector = trigrams(key), most = Math.max(...vector.values());
    const alike = (s, tier) => canReach(vector, most, s.key, 0.66) && s.key.replace(/\D/g, '') === digits && everyWord(s, tier);
    return pick(q.answers.map(answer => best(answer, s => alike(s, answer.tier) ? cosine(vector, trigrams(s.key)) : 0)), 0.66, 0.08);
  }

  // Ngetik ulang kata dari soalnya, kayak time capsule di soal time capsule, cuma sah kalo emang ada di daftar, boleh beda tunggal jamak
  const isEcho = (q, text) => q.cat !== 'words' && !q.keys.has(keyFor(q, text)) && coreOf(text).every(word => q.asked.has(word));

  function find(q, text) {
    if (isEcho(q, text)) { const same = coreOf(text).join(' '); return q.keys.get(keyFor(q, same)) ?? q.keys.get(keyFor(q, same + 's')) ?? null; }
    const answer = findClose(q, text);
    // Gelar di depan nama boleh ikut diketik, kayak jendral Sudirman. Soal huruf engga, soalnya gelarnya bisa ikut kehitung
    if (!answer && q.last && !q.start && TITLE.test(text) && !/\s[ivx]+\s*$/i.test(text)) return findClose(q, text.replace(TITLE, ''));
    // a dog sama aja kayak dog
    if (!answer && !q.loose && ARTICLE.test(text)) return findClose(q, text.replace(ARTICLE, ''));
    if (!answer && SHORT_MOUNT.test(text)) return findClose(q, text.replace(SHORT_MOUNT, 'mount '));
    // FC di depan atau belakang nama klub sering ikut diketik
    if (!answer && q.cat === 'football' && !q.start && CLUB.test(text)) return findClose(q, text.replace(CLUB, ''));
    return q.loose && (!answer || answer === 'unclear') ? findLoose(q, text) ?? answer : answer;
  }

  // Ngetik Empress Elizabeth ya tampilnya Empress Elisabeth, bukan julukannya
  function saidAs(q, answer, text) {
    const key = keyFor(q, text), named = answer.spellings.filter(s => s.text);
    const whole = named.find(s => s.key === key);
    if (whole) return whole.text;
    const typed = wordsOf(text), rate = s => (typed.every(word => s.words.some(other => sameWord(word, other))) ? 1 : 0) + cosine(trigrams(key), trigrams(s.key));
    return named.reduce((best, s) => rate(s) > rate(best) + 0.01 ? s : best).text;
  }

  // Yang dilolosin juri. Kalo nama rapinya ternyata udah ada di daftar, poinnya ikut yang di daftar. Yang cuma ngulang kata soal selalu paling murah
  function accept(q, text, name, tier) {
    const known = q.keys.get(keyFor(q, name)), echo = isEcho(q, text);
    const answer = !echo && known && known !== 'unclear' ? known : answerOf(q, [name], echo ? 0 : tier, q.answers.length);
    q.keys.set(keyFor(q, text), answer);
    return answer;
  }

  return { prepare, index, find, fits, saidAs, accept };
})();
