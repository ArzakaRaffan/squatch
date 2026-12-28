const ROUNDS = 7, SECONDS = 25, OWN = 2, SAME_KIND = 2, HARD = 3;
const TASTER = 'c-hotdrink';
const DAY_MS = 86400000, FIRST_DAY = Date.UTC(2026, 11, 23);
const PRICES = [10, 20, 40, 60, 80, 100];
const BEASTS = [
  { name: 'Pigeon', img: 'pigeon', quip: 'Everyone says that one.', roasts: ['Can you name anything else?', 'My grandma said that before you did.', 'You and eight billion others.', 'Did you even read the question twice?'] },
  { name: 'Fox', img: 'fox', quip: 'Seen a few of those by the bins.', roasts: ['So close to having your own idea.', 'Second thing that came to mind, right?', 'Safe. Very safe. Seatbelt on the sofa safe.', 'You almost scared the pigeons there.'] },
  { name: 'Owl', img: 'owl', quip: 'You stayed up late for that.', roasts: ['Not bad. Not something to tell your friends, but not bad.', 'You read one book and it shows.', 'Look who paid attention in class once.', 'Your quiz team would nod. Slowly.'] },
  { name: 'Narwhal', img: 'narwhal', quip: 'Wait, those are real?', roasts: ['Who asked you to know that?', 'You must be great fun at parties.', 'That was sitting in your head the whole time?', 'Please go outside this weekend.'] },
  { name: 'Snow Leopard', img: 'leopard', quip: 'Most people never see one.', roasts: ['Nice typing. Which tab was Google in?', 'You googled that. We can hear the keyboard.', 'Show me your search history right now.', 'Say thank you to Google for me.'] },
  { name: 'Squatch', img: 'squatch', quip: 'Nobody will believe you.', roasts: ['Hands where I can see them. Close Google.', 'Nobody knows that. Google knows that.', 'So how is the Wikipedia page, good read?', 'Twenty-five seconds is plenty of time to google, I see.'] },
];
const NOTHING = { name: 'Just trees', img: 'trees', quip: 'Something was in there, though.', roasts: ['Twenty-five seconds and not one word.', 'Even pigeon was free, you know.', 'The trees had more to say than you.', 'Bold move, saying nothing at all.'] };
// Tiap kategori punya kain gelap sama tinta foil yang serumpun
const CATS = {
  all: { name: 'Everything', cloth: '#560f24', foil: '#ffc9b6', img: 'squatch' },
  football: { name: 'Football', cloth: '#0c402c', foil: '#cdf2b8', img: 'football' },
  basketball: { name: 'Basketball', cloth: '#66290d', foil: '#ffd2a6', img: 'hoop' },
  music: { name: 'Music', cloth: '#3b3f0c', foil: '#eef09c', img: 'vinyl' },
  geography: { name: 'Geography', cloth: '#0e3a63', foil: '#c2e3ff', img: 'globe' },
  history: { name: 'History', cloth: '#523606', foil: '#ffdf94', img: 'ship' },
  culture: { name: 'World culture', cloth: '#7a1149', foil: '#ffc6df', img: 'dragon' },
  general: { name: 'General knowledge', cloth: '#04474a', foil: '#aef0e6', img: 'atom' },
  words: { name: 'Words', cloth: '#3a3833', foil: '#f2e7d2', img: 'letters' },
};
const EMBER = '#ff7a45', WINE = '#b3122b';
const $ = id => document.getElementById(id);
const byId = Object.fromEntries(QUESTIONS.map(q => [q.id, q]));

// Jawaban, poin, dan kalender Daily ada di server, jadi ga bisa diintip dari sini. Di luar situs aslinya, local.js yang gantiin
const ON_SITE = /(^|\.)(huntsquatch\.lol|vercel\.app)$/.test(location.hostname);
const LOCAL = ON_SITE ? null : import('./local.js');
const PATIENCE_MS = 12000;
async function ask(route, asked) {
  if (LOCAL) return { ...await (await LOCAL).answer(route, asked), roast: Promise.resolve(null) };
  const reply = await fetch(`/api/${route}`, { method: 'POST', body: JSON.stringify(asked), keepalive: true, signal: AbortSignal.timeout(PATIENCE_MS) });
  if (reply.status === 409) return { taken: true };
  if (!reply.ok) throw new Error(`${route} ${reply.status}`);
  // Baris pertama putusannya, langsung dipake. Ledekannya baris kedua, nyusul kalo udah jadi
  const lines = linesOf(reply.body), verdict = JSON.parse((await lines.next()).value);
  const roast = lines.next().then(({ value }) => value ? JSON.parse(value).roast : null).catch(() => null);
  return { ...verdict, roast };
}
async function* linesOf(body) {
  const reader = body.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = '';
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (waiting + part.value).split('\n');
    waiting = lines.pop();
    yield* lines;
  }
  if (waiting) yield waiting;
}

// Daily ganti tengah malem ikut jam pemain
let clock = null;
// Jam server yang dipake, jadi ngemajuin jam HP ga ngebuka Daily besok
const realNow = () => clock ? clock.server + performance.now() - clock.at : Date.now();
function dayNumber() {
  const now = new Date(realNow());
  return Math.max(1, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - FIRST_DAY) / DAY_MS) + 1);
}

// Storage bisa diblok browser; game tetep jalan, cuma rekornya ga kesimpen
const saved = { seen: [], best: {}, daily: null, streak: { count: 0, day: 0 }, still: false, spotted: PRICES.map(() => 0) };
function readSaved() {
  const stored = JSON.parse(localStorage.getItem('odd-lot'));
  if (Array.isArray(stored?.seen)) saved.seen = stored.seen.map(id => String(id).split(':')[0]).filter(id => byId[id]);
  for (const cat in CATS) if (stored?.best?.[cat] > 0) saved.best[cat] = stored.best[cat];
  if (stored?.spotted?.length === PRICES.length && stored.spotted.every(times => times >= 0)) saved.spotted = stored.spotted;
  if (validDaily(stored?.daily)) saved.daily = stored.daily;
  saved.still = stored?.still === true;
  if (stored?.streak?.count > 0 && stored.streak.day > 0) saved.streak = stored.streak;
  // Daily yang udah tamat sebelum ada streak tetep keitung hari pertama
  else if (saved.daily?.sales.length === ROUNDS) saved.streak = { count: 1, day: saved.daily.day };
}
try { readSaved(); } catch (e) { console.warn('Storage blocked', e); }
function validDaily(daily) {
  return daily?.day > 0 && Number.isFinite(daily.opened) && Array.isArray(daily.sales) && daily.sales.length <= ROUNDS
    && daily.sales.every(sale => byId[sale?.id] && typeof sale.name === 'string' && [0, ...PRICES].includes(sale.price));
}
function save() {
  try { localStorage.setItem('odd-lot', JSON.stringify(saved)); } catch (e) { console.warn('Storage blocked', e); }
}

let game = { screen: 'start', cat: 'all', ids: [], sales: [], left: SECONDS };
let deadline = 0, refund = 0, ticker = 0, counter = 0, parade = 0, leaving = 0, starting = false, checking = false, ground = 'all', place = 'stage';

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// Yang belum pernah keluar didahuluin. Kalo udah abis, tujuh yang terakhir diistirahatin dan sisanya diacak.
function freshFirst(pool) {
  const unseen = shuffle(pool.filter(q => !saved.seen.includes(q.id)));
  const old = pool.filter(q => saved.seen.includes(q.id)).sort((a, b) => saved.seen.lastIndexOf(a.id) - saved.seen.lastIndexOf(b.id));
  const resting = old.splice(Math.max(0, old.length - ROUNDS));
  return [...unseen, ...shuffle(old), ...resting];
}

// Everything sama kayak Daily: cuma soal yang bisa dijawab siapa aja, satu slot giliran sejarah atau olahraga.
const MIX = ['general', 'general', 'words', 'culture', 'geography', 'music'], TURNS = ['history', 'history', 'football', 'basketball'];
// Kategori lain dicampur, biar ga tujuh kali "pemain klub X" terus.
// Soal santai (fd-, bd-, hi-, dan temennya) beda topik semua, jadi masing-masing jenis sendiri
const kindOf = q => /^(fd|bd|hi|do|th|fo|pl|mu|pc|ob|jb|cu)-|^an-..|^fc-(detective|robot|cat|app)/.test(q.id) ? q.id : q.id.split('-')[0];
function drawMix(pool) {
  const picked = [];
  for (const cat of shuffle([...MIX, shuffle([...TURNS])[0]])) {
    const fresh = freshFirst(pool.filter(q => q.cat === cat && !picked.includes(q)));
    // Jenisnya diundi dulu, biar "film yang diawali X" ga nenggelemin yang lain.
    const unseen = fresh.filter(q => !saved.seen.includes(q.id));
    const kind = unseen.length && kindOf(shuffle([...new Map(unseen.map(q => [kindOf(q), q])).values()])[0]);
    picked.push(unseen.find(q => kindOf(q) === kind) ?? fresh[0]);
  }
  return picked.map(q => q.id);
}
function drawQuestions(cat, pool) {
  if (cat === 'all') return drawMix(pool.filter(q => q.easy));
  const fresh = freshFirst(pool.filter(q => q.cat === cat));
  const unseen = fresh.filter(q => !saved.seen.includes(q.id));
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

// Titiknya digerakin CSS doang, jadi tetep jalan walau HP-nya lagi sibuk nyari jawaban
const BUSY_DOTS = '<i></i><i></i><i></i>';
// Nunggu loadingnya kegambar dulu, baru lanjut ke kerjaan yang berat
const painted = () => new Promise(done => requestAnimationFrame(() => setTimeout(done)));
function showLoading(on) {
  $('loading').innerHTML = on ? `Getting your questions${BUSY_DOTS}` : '';
  $('loading').hidden = !on;
}

const totalOf = sales => sales.reduce((sum, sale) => sum + sale.price, 0);
const beastOf = price => price ? BEASTS[PRICES.indexOf(price)] : NOTHING;
const shape = beast => `<i class="beast" style="--shape:url(img/${beast.img}.svg)"></i>`;
const safe = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Squatch ngebalik kain sama foilnya, biar momennya beda sendiri
function paintGround(cat, flip = false) {
  ground = cat;
  const { cloth, foil } = CATS[cat], under = flip ? foil : cloth, ink = flip ? cloth : foil, root = document.documentElement;
  root.style.colorScheme = flip ? 'light' : 'dark';
  root.style.setProperty('--ink', ink);
  root.style.setProperty('--on', under);
  root.style.setProperty('--late', flip ? WINE : EMBER);
  Dots.colors({ ink, accent: flip ? WINE : EMBER, dark: !flip, backing: game.screen === 'start' && place === 'stage' ? under : null });
  Dots.flood(under);
  document.querySelector('meta[name="theme-color"]').content = under;
}

function resetBrand() {
  clearTimeout(leaving);
  $('brand').textContent = 'Squatch';
  $('brand').className = '';
}

// Tombol yang baru muncul dikunci sebentar, biar ketukan dobel ga ngelewatin layar
function wake(button) {
  button.disabled = true;
  setTimeout(() => { button.disabled = false; button.focus({ preventScroll: true }); }, 350);
}

function show(screen) {
  game.screen = screen;
  closeDial();
  for (const id of ['start', 'play', 'result', 'end']) $(id).hidden = id !== screen;
  $('stage').className = screen;
  $('title').hidden = $('ladder').hidden = $('tour').hidden = screen !== 'start';
  moveArt('stage');
  $('brand').parentElement.hidden = screen === 'start';
  resetBrand();
  $('frames').hidden = screen === 'start' || screen === 'end';
  $('status').textContent = `${game.day ? `Daily ${game.day}` : CATS[game.cat].name}, ${totalOf(game.sales)} points`;
  clearInterval(parade);
  scrollTo(0, 0);
  $('frames').innerHTML = game.ids.map((_, i) => {
    const sale = game.sales[i];
    if (!sale) return `<div class="wait"><span>${i + 1}</span></div>`;
    return `<div class="${screen === 'result' && i === game.sales.length - 1 ? 'new' : ''}">${shape(beastOf(sale.price))}<span>${sale.price}</span></div>`;
  }).join('');
}

const pictureOf = q => q.img || CATS[q.cat].img;
function spot(rung) {
  [...$('ladder').children].forEach((item, i) => { item.className = i === rung ? 'now' : ''; });
  Dots.show(BEASTS[rung].img);
}

// Di halaman depan makhluknya gantian dari yang umum ke yang langka
function startParade() {
  if (game.screen !== 'start' || place !== 'stage') return;
  let rung = BEASTS.length - 1;
  spot(rung);
  clearInterval(parade);
  if (!Calm.matches) parade = setInterval(() => { rung = (rung + 1) % BEASTS.length; spot(rung); }, 5000);
}

function showStart() {
  game.cat = 'all';
  show('start');
  paintGround('all');
  paintDaily();
  $('cats').innerHTML = Object.entries(CATS).map(([id, cat]) =>
    `<button id="cat-${id}" data-cat="${id}"><b>${cat.name}</b>${saved.best[id] ? `<small>Best ${saved.best[id]}</small>` : ''}</button>`).join('');
  $('ladder').innerHTML = BEASTS.map((beast, i) => `<li>${shape(beast)}<b>${beast.name}</b><span>${PRICES[i]} points</span></li>`).join('');
  paintTour();
  startParade();
}

// Streak masih idup kalo Daily terakhir yang tamat itu hari ini atau kemarin
const streakNow = () => saved.streak.day >= dayNumber() - 1 ? saved.streak.count : 0;
const inARow = days => days > 1 ? `${days} days in a row.` : '';
function extendStreak(day) {
  if (saved.streak.day === day) return;
  saved.streak = { count: saved.streak.day === day - 1 ? saved.streak.count + 1 : 1, day };
}

const dailyToday = () => saved.daily?.day === dayNumber() ? saved.daily : null;

function paintDaily() {
  const played = dailyToday(), left = ROUNDS - (played?.sales.length ?? 0), streak = streakNow();
  const chain = !streak ? '' : left ? ` Play today to make it ${streak + 1} days in a row.` : ` ${inARow(streak)}`;
  $('daily').textContent = !played ? "Play today's seven" : left ? 'Carry on' : 'See your result';
  $('later').textContent = $('daily').textContent;
  $('number').textContent = !played ? `Daily ${dayNumber()} is open` : left ? `Daily ${played.day} is waiting` : `You got ${totalOf(played.sales)} today`;
  $('chain').textContent = chain;
  $('deal').textContent = !played ? `The Daily. Same questions for everyone, one go a day.${chain}`
    : left ? `Daily ${played.day}, ${left} to go.${played.opened ? ' The clock is still running.' : ''}`
    : `Daily ${played.day}, ${totalOf(played.sales)} points. New one at midnight.${chain}`;
}

// Tombol back di HP balik ke halaman depan, bukan keluar dari situsnya
function markHistory() {
  if (!history.state?.playing) history.pushState({ playing: true }, '');
}
// Tab lain udah lebih jauh main Daily-nya, jadi tab ini ga boleh ngulang
const isBehind = () => Boolean(game.day) && saved.daily?.day === game.day && saved.daily.sales.length > game.sales.length;
function goHome() {
  clearInterval(ticker);
  game = { screen: 'start', cat: 'all', ids: [], sales: [], left: SECONDS };
  checking = false;
  showStart();
  $('daily').focus({ preventScroll: true });
}

// Catatan main Daily yang dipegang server. Tab lain atau localStorage yang diapus ga bikin bisa ngulang
let today = null;
async function syncDaily(serverWins = false) {
  let day, kept;
  do {
    day = dayNumber();
    kept = await ask('daily', { day });
    clock = { server: kept.now, at: performance.now() };
  } while (day !== dayNumber());
  if (!kept.ids) throw new Error('Clock is off');
  today = { day, ids: kept.ids, soon: new Set(kept.soon) };
  const { sales, opened, streak } = kept, mine = dailyToday()?.sales ?? [];
  if (serverWins || sales.length > mine.length) saved.daily = { day, opened, sales: sales.map((sale, i) => ({ id: today.ids[i], ...sale })) };
  else if (opened && sales.length === mine.length) saved.daily = { day, opened, sales: mine };
  if (streak.day > saved.streak.day || (streak.day === saved.streak.day && streak.count > saved.streak.count)) saved.streak = streak;
  save();
}
const refreshDaily = () => syncDaily().then(() => { if (game.screen === 'start') paintDaily(); }, failed => console.warn('Daily not synced', failed));

async function startDaily() {
  if (starting) return;
  starting = true;
  showLoading(true);
  try {
    await syncDaily();
  } catch (failed) {
    console.warn('Daily not synced', failed);
    $('deal').textContent = "Could not load today's questions. Check your connection and tap again.";
    return;
  } finally {
    showLoading(false);
    starting = false;
  }
  markHistory();
  const { sales, opened } = dailyToday() ?? { sales: [], opened: 0 };
  // Waktunya jalan terus walau halamannya ditutup, biar soalnya ga bisa diintip dulu. Jam yang dimundurin dianggep kelewat juga
  const left = opened ? Math.max(0, SECONDS - Math.abs(realNow() - opened) / 1000) : SECONDS;
  game = { screen: 'play', cat: 'all', day: today.day, ids: today.ids, sales, left };
  if (sales.length === ROUNDS) finish();
  else openRound();
}

async function startGame(cat) {
  if (starting) return;
  starting = true;
  showLoading(true);
  try {
    if (today?.day !== dayNumber()) await syncDaily();
  } catch (failed) {
    console.warn('Daily not synced', failed);
    $(game.screen === 'end' ? 'copied' : 'free').textContent = 'Could not load that category. Check your connection and try again.';
    return;
  } finally {
    showLoading(false);
    starting = false;
  }
  $('free').textContent = 'Or play as many as you like';
  markHistory();
  // Soal Daily seminggu ke depan disimpen dulu, biar ga bocor di sini
  const pool = QUESTIONS.filter(q => !today.soon.has(q.id) && q.id !== TASTER);
  game = { screen: 'play', cat, ids: drawQuestions(cat, pool), sales: [], left: SECONDS };
  openRound();
}

let opening;
function openRound() {
  if (isBehind()) return goHome();
  const q = byId[game.ids[game.sales.length]];
  saved.seen = [...saved.seen.filter(id => id !== q.id), q.id];
  if (game.day) {
    const before = saved.daily?.day === game.day ? saved.daily.opened : 0;
    saved.daily = { day: game.day, opened: before || realNow(), sales: game.sales };
  }
  save();
  show('play');
  paintGround(q.cat);
  $('question').innerHTML = q.q.split(' ').map((word, i) => `<span style="animation-delay:${i * 45}ms">${safe(word)}</span>`).join(' ');
  $('note').textContent = q.note || '';
  $('guess').value = '';
  $('hint').textContent = '';
  $('burn').textContent = '';
  guesses++;
  Dots.show(pictureOf(q));
  $('guess').focus({ preventScroll: true });
  // Servernya nyiapin jawaban soal ini dari sekarang, sekalian nyatet kapan soal Daily-nya dibuka
  opening = ask(...askedNow());
  opening.catch(failed => console.warn('Question not opened', failed));
  deadline = performance.now() + game.left * 1000;
  refund = REFUND_MS;
  clearInterval(ticker);
  ticker = setInterval(tick, 100);
  tick();
}

function tick() {
  game.left = Math.max(0, (deadline - performance.now()) / 1000);
  $('clock').firstElementChild.style.clipPath = `inset(0 ${100 - game.left / SECONDS * 100}% 0 0)`;
  $('clock').className = game.left < 6 ? 'late' : '';
  $('seconds').textContent = Math.ceil(game.left);
  const warning = game.left > 10 ? '' : game.left > 5 ? '10 seconds left' : '5 seconds left';
  if ($('warn').textContent !== warning) $('warn').textContent = warning;
  if (game.left > 0) return;
  settle($('guess').value.trim(), true);
}

// Waktunya berenti selama jawabannya dicek, jadi sinyal lemot ga rugi. Jatahnya segini per soal, biar nebak ngasal ga dipake buat ngulur waktu
const REFUND_MS = 10000, SLOW_MS = 1500;
const NO_SALE = { name: 'No answer', said: 'No answer', price: 0, typed: '', samples: [], more: 0 };
const askedNow = more => game.day ? ['daily', { day: game.day, round: game.sales.length, ...more }] : ['guess', { id: game.ids[game.sales.length], ...more }];
const busyLine = text => { $('hint').innerHTML = `<span class="busy">${text}${BUSY_DOTS}</span>`; };

// Selama jawabannya dicek ada jarum lift yang ngayun, jadi nunggunya sekalian nonton. Begitu ada putusan,
// jarumnya turun dulu, terus naik ngelewatin makhluk satu-satu sampe berenti di punya pemain
const REST = -90, FLOORS = [-75, -45, -15, 15, 45, 75], SWING_MS = 1000, DROP_MS = 220, HOLD_MS = 350;
// Makin tinggi makin pelan, biar deg-degan
const CLIMB_MS = [170, 170, 190, 220, 270, 360];
$('dial').querySelector('ol').innerHTML = BEASTS.map((beast, i) => `<li style="--x:${Math.sin(FLOORS[i] * Math.PI / 180)};--y:${Math.cos(FLOORS[i] * Math.PI / 180)}">${shape(beast)}</li>`).join('');
const pause = ms => new Promise(done => setTimeout(done, ms));
let swing = null;
const angleNow = () => parseFloat(getComputedStyle($('needle')).rotate);
function openDial() {
  if (Calm.matches) return;
  Dots.clear();
  $('dial').hidden = false;
  swing = $('needle').animate([{ rotate: `${REST}deg`, easing: 'ease-in-out' }, { rotate: `${-REST}deg`, easing: 'ease-in-out' }], { duration: SWING_MS, iterations: Infinity, direction: 'alternate' });
  lightFloor();
}
function lightFloor() {
  if ($('dial').hidden) return;
  const angle = angleNow(), floor = FLOORS.findIndex(at => Math.abs(at - angle) < 15);
  [...$('dial').querySelectorAll('li')].forEach((item, i) => { item.className = i === floor ? 'now' : ''; });
  $('dial').querySelector('b').textContent = floor < 0 ? '' : BEASTS[floor].name;
  requestAnimationFrame(lightFloor);
}
async function landDial(price) {
  if ($('dial').hidden) return;
  const from = angleNow(), rung = PRICES.indexOf(price), fall = DROP_MS * (from - REST) / (2 * -REST);
  const stops = [{ angle: from, at: 0 }, { angle: REST, at: fall }];
  for (let i = 0; i <= rung; i++) stops.push({ angle: FLOORS[i], at: stops[stops.length - 1].at + CLIMB_MS[i] });
  const length = Math.max(1, stops[stops.length - 1].at);
  swing.cancel();
  swing = $('needle').animate(stops.map(({ angle, at }) => ({ rotate: `${angle}deg`, offset: at / length, easing: 'cubic-bezier(.5,0,.2,1)' })), { duration: length, fill: 'forwards' });
  await pause(length + (rung < 0 ? 0 : HOLD_MS));
}
function closeDial() {
  swing?.cancel();
  $('dial').hidden = true;
}

// last: waktunya abis atau soalnya dilewatin, jadi hasilnya langsung final
let guesses = 0;
async function settle(typed, last = false) {
  const round = game, started = performance.now(), opener = askedNow(), guess = askedNow({ typed, last });
  checking = true;
  guesses++;
  clearInterval(ticker);
  $('burn').textContent = '';
  if (typed) {
    busyLine('Checking');
    openDial();
  }
  const slow = setTimeout(() => busyLine('Taking a closer look'), SLOW_MS);
  await painted();
  let verdict;
  try {
    // Jawaban Daily cuma kecatet kalo soalnya udah kebuka di server, jadi ditungguin dulu
    if (round.day) await opening.catch(() => ask(...opener));
    verdict = await ask(...guess);
  } catch (failed) {
    console.warn('Guess not checked', failed);
    verdict = last ? { sale: NO_SALE } : { hint: 'Could not check that. Look at your connection and submit again.' };
  }
  clearTimeout(slow);
  if (game === round) await landDial(verdict.sale?.price);
  // Keburu balik ke home
  if (game !== round) return;
  checking = false;
  if (verdict.taken) return leaveTaken();
  if (verdict.sale) return sell(verdict.sale, verdict.roast);
  if (!$('dial').hidden) {
    closeDial();
    Dots.show(pictureOf(byId[round.ids[round.sales.length]]));
  }
  const back = Math.min(refund, performance.now() - started);
  refund -= back;
  deadline += back;
  ticker = setInterval(tick, 100);
  $('hint').textContent = verdict.hint;
  // Ledekan buat tebakan yang ditolak. Kalo pemainnya udah nebak lagi, ga usah ditampilin
  const turn = guesses;
  verdict.roast?.then(line => { if (line && turn === guesses && game === round) $('burn').textContent = line; });
  $('guess').select();
  $('bid').classList.remove('shake');
  requestAnimationFrame(() => $('bid').classList.add('shake'));
}

// Soal ini udah dijawab dari tab lain, jadi catatan servernya yang dipake
async function leaveTaken() {
  await syncDaily(true).catch(failed => console.warn('Daily not synced', failed));
  goHome();
}

function sell(sale, roast) {
  if (sale.price) saved.spotted[PRICES.indexOf(sale.price)]++;
  game.sales.push({ id: game.ids[game.sales.length], ...sale });
  if (game.day) {
    saved.daily = { day: game.day, opened: 0, sales: game.sales };
    if (game.sales.length === ROUNDS) extendStreak(game.day);
  }
  save();
  game.left = SECONDS;
  showResult();
  tease(game.sales[game.sales.length - 1], roast);
}

// Ledekannya ditulis barengan sama penilaian. Kalo AI-nya kelamaan atau ga mau, pake yang udah disiapin
const ROAST_MS = 2500;
const orSpare = (roast, price) => Promise.race([roast, pause(ROAST_MS)]).then(line => line || shuffle([...beastOf(price).roasts])[0]);
async function tease(sale, roast) {
  $('quip').innerHTML = `<span class="busy">${BUSY_DOTS}</span>`;
  sale.roast = await orSpare(roast, sale.price);
  save();
  if (game.screen === 'result' && game.sales[game.sales.length - 1] === sale) $('quip').innerHTML = `<span class="burn">${safe(sale.roast)}</span>`;
}

function countUp(price) {
  const start = performance.now(), length = Calm.matches ? 0 : 350 + price * 7;
  cancelAnimationFrame(counter);
  const step = time => {
    const part = length ? Math.min(1, Math.max(0, time - start) / length) : 1;
    $('price').textContent = '+' + Math.round(price * (1 - (1 - part) ** 3));
    if (part < 1) counter = requestAnimationFrame(step);
  };
  step(start);
}

const plainText = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function showResult() {
  const sale = game.sales[game.sales.length - 1], beast = beastOf(sale.price), rare = sale.price === 100;
  show('result');
  paintGround(byId[sale.id].cat, rare);
  $('answer').textContent = sale.said;
  $('fixed').textContent = [sale.said !== sale.name && !byId[sale.id].loose && `Also known as ${sale.name}.`, sale.price && plainText(sale.typed) !== plainText(sale.said) && `You typed "${sale.typed}".`].filter(Boolean).join(' ');
  $('beast').textContent = beast.name;
  $('next').textContent = game.sales.length === ROUNDS ? 'See the total' : 'Next question';
  countUp(sale.price);
  Dots.show(beast.img);
  $('art').classList.toggle('rays', rare);
  wake($('next'));
}

function finish() {
  if (game.day) {
    game.record = `Daily ${game.day}. ${inARow(streakNow())} New one at midnight.`;
    return showEnd();
  }
  const total = totalOf(game.sales), old = saved.best[game.cat] || 0;
  saved.best[game.cat] = Math.max(total, old);
  save();
  game.record = total > old ? 'That is your best in this category.' : `Your best in this category is ${old}.`;
  showEnd();
}

// Contoh jawabannya dipilihin wasit, baru dikirim abis soalnya kejawab
function listAnswers({ name, samples = [], more, roast }) {
  const rows = samples.map(one => `<li${one.name === name ? ' class="yours"' : ''}>${shape(beastOf(one.price))}<b>${safe(one.name)}</b><em>${one.price}</em></li>`);
  return `${roast ? `<p class="burn">${safe(roast)}</p>` : ''}<ol>${rows.join('')}</ol>${more ? `<p>And ${more.toLocaleString('en')} more out there.</p>` : ''}`;
}

function showEnd() {
  const total = totalOf(game.sales), average = total / ROUNDS;
  const rung = PRICES.reduce((near, price, i) => Math.abs(price - average) < Math.abs(PRICES[near] - average) ? i : near, 0);
  const beast = total ? BEASTS[rung] : NOTHING;
  show('end');
  paintGround(game.cat);
  $('total').textContent = total ? `${total} points. You are ${/^[AO]/.test(beast.name) ? 'an' : 'a'} ${beast.name}.` : 'No points. Just trees.';
  $('best').textContent = `${game.record} Open a question to see what else counted.`;
  $('again').textContent = !game.day ? 'Play again' : canShare() ? 'Share result' : 'Copy result';
  $('change').textContent = game.day ? 'Play unlimited' : 'Change category';
  $('copied').textContent = '';
  $('catalogue').innerHTML = game.sales.map((sale, i) =>
    `<li style="animation-delay:${i * 70}ms"><details><summary>${shape(beastOf(sale.price))}<b>${safe(sale.said || sale.name)}</b><b>${sale.price}</b><span>${safe(byId[sale.id].q)}</span></summary><div>${listAnswers(sale)}</div></details></li>`).join('');
  $('total').focus({ preventScroll: true });
  document.fonts.load('100px Limelight').then(() => {
    if (game.screen !== 'end') return;
    Dots.write(String(total));
    parade = setTimeout(() => Dots.show(beast.img), 2600);
  });
}

// Bagian bawah halaman depan. Gambarnya cuma satu, dipindah ke bagian yang lagi di tengah layar.
function moveArt(next) {
  place = next;
  $('art').className = next === 'stage' && game.screen === 'start' ? 'rays' : '';
  if (next === 'stage') $('title').after($('art'));
  else $(next).querySelector('.slot').append($('art'));
  Dots.clear();
}

function cycle(rows, light, first = 0) {
  let at = first;
  clearInterval(parade);
  light(at);
  if (!Calm.matches) parade = setInterval(() => { at = (at + 1) % rows; light(at); }, 5000);
}
const mark = (list, at) => [...$(list).children].forEach((row, i) => { row.className = i === at ? 'now' : ''; });
const lightBeast = at => { mark('beasts', at); Dots.show(BEASTS[at].img); };
const lightField = at => { mark('fields', at); Dots.show(CATS[Object.keys(CATS)[at]].img); };

const ENTER = {
  stage() { paintGround('all'); startParade(); },
  try() { paintGround('general'); Dots.show('cup'); },
  guide() { paintGround('history'); cycle(BEASTS.length, lightBeast); },
  patches() { paintGround('culture'); cycle(Object.keys(CATS).length, lightField, 1); },
  tomorrow() { paintGround('all'); Dots.write(String(dayNumber())); },
};
// Bagian yang aktif: yang paling bawah di antara yang atasnya udah lewat 60% tinggi layar
function followScroll() {
  if (game.screen !== 'start') return;
  const here = Object.keys(ENTER).filter(id => $(id).getBoundingClientRect().top < innerHeight * 0.6).pop();
  if (!here || here === place) return;
  clearInterval(parade);
  moveArt(here);
  for (const stop of document.querySelectorAll('.stop')) stop.classList.toggle('on', stop.id === here);
  ENTER[here]();
}
addEventListener('scroll', followScroll, { passive: true });
addEventListener('resize', followScroll);

function paintTour() {
  const sample = cat => shuffle(QUESTIONS.filter(q => q.cat === cat && q.easy))[0].q;
  const names = Object.keys(CATS).slice(1);
  for (const line of $('ticker').querySelectorAll('p')) {
    const run = names.flatMap(cat => [sample(cat), sample(cat)]).map(q => `<span>${safe(q)}</span>`).join('');
    line.innerHTML = run + run;
  }
  $('size').textContent = `${QUESTIONS.length.toLocaleString('en')} questions`;
  $('beasts').innerHTML = BEASTS.map((beast, i) =>
    `<button data-at="${i}">${shape(beast)}<b>${beast.name}</b><em>${PRICES[i]} points</em><span>${beast.quip} ${saved.spotted[i] ? `Spotted ${saved.spotted[i]} ${saved.spotted[i] === 1 ? 'time' : 'times'}.` : 'Not spotted yet.'}</span></button>`).join('');
  $('fields').innerHTML = Object.entries(CATS).map(([id, cat], i) =>
    `<button data-at="${i}" data-cat="${id}"><b>${cat.name}</b><em>${id === 'all' ? 'A mix' : QUESTIONS.filter(q => q.cat === id).length}</em><span>${id === 'all' ? 'A bit of everything, nothing you need to study for' : safe(sample(id))}</span></button>`).join('');
}

function tickDown() {
  const now = new Date(realNow()), left = Math.ceil((new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1) - now) / 1000);
  $('countdown').textContent = [left / 3600, left / 60 % 60, left % 60].map(part => String(Math.floor(part)).padStart(2, '0')).join(':');
}
setInterval(tickDown, 1000);

function applyMotion() {
  Calm.still = saved.still;
  document.documentElement.classList.toggle('still', Calm.matches);
  $('freeze').hidden = Calm.query.matches;
  $('freeze').textContent = saved.still ? 'Start motion' : 'Stop motion';
}
applyMotion();
function changeMotion() {
  applyMotion();
  dispatchEvent(new Event('resize'));
  if (game.screen === 'start') ENTER[place]();
}
Calm.query.addEventListener('change', changeMotion);
$('freeze').addEventListener('click', () => { saved.still = !saved.still; save(); changeMotion(); });
tickDown();

$('title').innerHTML = [...'Squatch'].map((letter, i) => `<span class="letter drop" aria-hidden="true" style="animation-delay:${i * 70}ms">${letter}</span>`).join('');
$('title').addEventListener('pointerover', e => e.target.classList.contains('letter') && e.target.classList.add('hop'));
$('title').addEventListener('animationend', e => { e.target.className = 'letter'; e.target.style.animationDelay = ''; });

let tasting = false, sips = 0;
$('taste').addEventListener('submit', async e => {
  e.preventDefault();
  const typed = $('sip').value.trim();
  if (!typed || tasting) return;
  tasting = true;
  const sip = ++sips, burnDrink = line => { if (line && sip === sips) $('verdict').lastElementChild.textContent = line; };
  $('verdict').innerHTML = `<p class="busy">Checking${BUSY_DOTS}</p>`;
  let verdict;
  try {
    verdict = await ask('guess', { id: TASTER, typed });
  } catch (failed) {
    console.warn('Drink not checked', failed);
    verdict = { hint: 'Could not check that. Look at your connection and submit again.' };
  }
  tasting = false;
  if (!verdict.sale) {
    $('verdict').innerHTML = `<p>${safe(verdict.hint)}</p><p class="burn"></p>`;
    verdict.roast?.then(burnDrink);
    return;
  }
  const { name, price } = verdict.sale, beast = beastOf(price), rare = price === 100;
  if (place === 'try') {
    paintGround('general', rare);
    $('art').classList.toggle('rays', rare);
    Dots.show(beast.img);
  }
  $('verdict').innerHTML = `<p>${safe(name)}</p><p class="show">${beast.name}, ${price}</p><p class="burn"></p>`;
  orSpare(verdict.roast, price).then(burnDrink);
  $('sip').select();
});
for (const [list, light] of [['beasts', lightBeast], ['fields', lightField]])
  for (const kind of ['pointerover', 'focusin', 'click'])
    $(list).addEventListener(kind, e => {
      const row = e.target.closest('button');
      if (!row || row.className === 'now' && kind !== 'click') return;
      if (kind === 'click' && row.dataset.cat) return startGame(row.dataset.cat);
      if (kind === 'pointerover' && e.pointerType === 'touch') return;
      clearInterval(parade);
      if (row.dataset.cat) paintGround(row.dataset.cat);
      light(Number(row.dataset.at));
    });

const catUnder = e => e.target.closest('button')?.dataset.cat;
$('cats').addEventListener('click', e => { if (catUnder(e)) startGame(catUnder(e)); });
for (const kind of ['pointerover', 'focusin'])
  $('cats').addEventListener(kind, e => {
    if (!catUnder(e) || e.pointerType === 'touch') return;
    clearInterval(parade);
    Dots.show(CATS[catUnder(e)].img);
  });
$('cats').addEventListener('pointerleave', startParade);
$('bid').addEventListener('submit', e => {
  e.preventDefault();
  const typed = $('guess').value.trim();
  if (typed && !checking) settle(typed);
});
$('skip').addEventListener('click', () => { if (!checking) settle('', true); });
$('next').addEventListener('click', () => game.sales.length === ROUNDS ? finish() : openRound());
// Yang dibagiin cuma skornya, jawabannya ga ikut biar ga jadi spoiler. Di HP pake lembar share bawaan
const canShare = () => Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches;
async function copyResult() {
  const text = `Squatch Daily ${game.day}: ${totalOf(game.sales)} points\n${game.sales.map(sale => sale.price ? beastOf(sale.price).name : 'Nothing').join(', ')}${streakNow() > 1 ? `\n${inARow(streakNow())}` : ''}`;
  if (canShare()) {
    try { return await navigator.share({ text }); } catch (e) {
      if (e.name === 'AbortError') return;
      console.warn('Share blocked', e);
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    $('copied').textContent = 'Copied. Paste it to a friend.';
  } catch (e) {
    console.warn('Clipboard blocked', e);
    $('copied').textContent = text;
  }
}
$('daily').addEventListener('click', startDaily);
$('later').addEventListener('click', startDaily);
$('again').addEventListener('click', () => game.day ? copyResult() : startGame(game.cat));
$('change').addEventListener('click', goHome);
addEventListener('popstate', () => { if (game.screen !== 'start') goHome(); });
// Keluar di tengah game butuh dua ketukan, biar ga kepencet
$('brand').addEventListener('click', () => {
  if (game.screen === 'end' || $('brand').className) {
    return goHome();
  }
  $('brand').textContent = game.day ? 'Quit? The clock keeps going' : 'Tap again to quit';
  $('brand').className = 'sure';
  leaving = setTimeout(resetBrand, 3000);
});
// Halaman yang dibiarin kebuka semaleman harus nunjukin Daily yang baru
addEventListener('visibilitychange', () => { if (!document.hidden && game.screen === 'start') refreshDaily(); });
addEventListener('storage', e => {
  if (e.key !== 'odd-lot' || !e.newValue) return;
  readSaved();
  if (game.screen === 'play' && isBehind()) goHome();
  else if (game.screen === 'start') paintDaily();
});
// Enter yang ditahan jangan mencet tombol berkali-kali
addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
// Halaman bisa ke-reload pas ada versi baru, jadi game yang lagi jalan dilanjutin
window.claude?.hot?.snapshot(() => game);
function boot(previous) {
  if (previous?.ids?.every(id => byId[id])) game = previous;
  if (game.screen === 'start') return showStart();
  if (game.screen === 'play') openRound();
  else if (game.screen === 'result') showResult();
  else showEnd();
}
if (window.claude?.hot?.ready) window.claude.hot.ready(boot);
else boot(window.claude?.hot?.data);
refreshDaily();
