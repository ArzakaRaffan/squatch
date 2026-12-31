// Aturan room yang dipilih host. Browser pake ini buat nampilin pilihannya, server buat ngecek kirimannya
const RULES = {
  cat: { usual: 'all', picks: ['all', ...new Set(QUESTIONS.map(q => q.cat))] },
  lives: { usual: 3, picks: [1, 2, 3, 4, 5] },
  // life: jawaban paling langka balikin satu nyawa
  rare: { usual: 'life', picks: ['life', 'none'] },
};
