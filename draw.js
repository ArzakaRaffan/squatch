// Ngundi soal. Dipake browser buat main sendiri dan server buat room, jadi di room ga ada yang tau soalnya duluan
const Draw = (() => {
  const ROUNDS = 7, OWN = 2, SAME_KIND = 2, HARD = 3;

  function shuffle(list) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
  }

  // Yang belum pernah keluar didahuluin. Kalo udah abis, tujuh yang terakhir diistirahatin dan sisanya diacak.
  function freshFirst(pool, seen) {
    const unseen = shuffle(pool.filter(q => !seen.includes(q.id)));
    const old = pool.filter(q => seen.includes(q.id)).sort((a, b) => seen.lastIndexOf(a.id) - seen.lastIndexOf(b.id));
    const resting = old.splice(Math.max(0, old.length - ROUNDS));
    return [...unseen, ...shuffle(old), ...resting];
  }

  // Everything sama kayak Daily: cuma soal yang bisa dijawab siapa aja, satu slot giliran sejarah atau olahraga.
  const MIX = ['general', 'general', 'words', 'culture', 'geography', 'music'], TURNS = ['history', 'history', 'football', 'basketball'];
  // Kategori lain dicampur, biar ga tujuh kali "pemain klub X" terus.
  // Soal santai (fd-, bd-, hi-, dan temennya) beda topik semua, jadi masing-masing jenis sendiri
  const kindOf = q => /^(fd|bd|hi|do|th|fo|pl|mu|pc|ob|jb|cu)-|^an-..|^fc-(detective|robot|cat|app)/.test(q.id) ? q.id : q.id.split('-')[0];
  // Jenisnya diundi dulu, biar "film yang diawali X" ga nenggelemin yang lain
  function drawOne(pool, seen) {
    const fresh = freshFirst(pool, seen), unseen = fresh.filter(q => !seen.includes(q.id));
    const kind = unseen.length && kindOf(shuffle([...new Map(unseen.map(q => [kindOf(q), q])).values()])[0]);
    return unseen.find(q => kindOf(q) === kind) ?? fresh[0];
  }
  const mixOfCats = () => shuffle([...MIX, shuffle([...TURNS])[0]]);
  function drawMix(pool, seen) {
    const picked = [];
    for (const cat of mixOfCats()) picked.push(drawOne(pool.filter(q => q.cat === cat && !picked.includes(q)), seen));
    return picked.map(q => q.id);
  }
  // Blitz cuma satu soal, yang jawabannya bisa disebut banyak
  function blitz(cat, pool, seen) {
    const from = cat === 'all' ? mixOfCats()[0] : cat;
    return drawOne(pool.filter(q => q.blitz && q.cat === from && (cat !== 'all' || q.easy)), seen).id;
  }
  // Mode giliran butuh soal yang jawabannya banyak juga. Kategori yang soalnya dikit ngasih semua yang dia punya
  function wide(cat, pool, seen, count) {
    const left = pool.filter(q => q.blitz && (cat === 'all' ? q.easy : q.cat === cat)), picked = [];
    while (picked.length < count && left.length) {
      const id = blitz(cat, left, seen);
      picked.push(id);
      left.splice(left.findIndex(q => q.id === id), 1);
    }
    return picked;
  }
  function questions(cat, pool, seen) {
    if (cat === 'all') return drawMix(pool.filter(q => q.easy), seen);
    const fresh = freshFirst(pool.filter(q => q.cat === cat), seen);
    const unseen = fresh.filter(q => !seen.includes(q.id));
    // Paling banyak HARD soal buat fans per game, kecuali sisa soalnya emang kebanyakan itu. Jadi yang gampang ga abis duluan terus keulang
    const share = unseen.filter(q => !q.easy).length / (unseen.length || 1), hardest = Math.max(HARD, Math.ceil(ROUNDS * share));
    const notTooHard = (q, picked) => q.easy || picked.filter(other => !other.easy).length < hardest;
    const picked = unseen.filter(q => !q.pack).slice(0, OWN);
    for (const q of unseen) {
      if (picked.length < ROUNDS && q.pack && notTooHard(q, picked) && picked.filter(other => kindOf(other) === kindOf(q)).length < SAME_KIND) picked.push(q);
    }
    for (const q of fresh) {
      if (picked.length < ROUNDS && !picked.includes(q) && (notTooHard(q, picked) || unseen.includes(q))) picked.push(q);
    }
    // Soal pembukanya yang gampang
    const order = shuffle(picked), opener = order.findIndex(q => q.easy);
    if (opener > 0) order.unshift(...order.splice(opener, 1));
    return order.map(q => q.id);
  }

  return { ROUNDS, shuffle, questions, blitz, wide };
})();
