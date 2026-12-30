// Aturan room yang dipilih host. Browser pake ini buat nampilin pilihannya, server buat ngecek kirimannya
const RULES = {
  cat: { usual: 'all', picks: ['all', ...new Set(QUESTIONS.map(q => q.cat))] },
  // Detik per giliran, 0 berarti waktunya disembunyiin
  fuse: { usual: 0, picks: [0, 5, 10, 15, 20, 25, 30, 45, 60] },
  lives: { usual: 3, picks: [1, 2, 3, 4, 5] },
  // Soalnya diwarisin ke orang berikutnya sampe segini orang yang ketangkep, baru ganti
  misses: { usual: 2, picks: [1, 2, 3] },
  // life: jawaban paling langka balikin satu nyawa
  rare: { usual: 'life', picks: ['life', 'none'] },
};
