const { ROUNDS, shuffle } = Draw;
const SECONDS = 25, BLITZ_SECONDS = 60;
const TASTER = 'c-hotdrink';
const DAY_MS = 86400000, FIRST_DAY = Date.UTC(2026, 11, 23);
const PRICES = [10, 20, 40, 60, 80, 100];
const BEASTS = [
  { name: 'Pigeon', img: 'pigeon', quip: 'Everyone says that one.', roasts: ['Can you name anything else?', 'My grandma said that before you did.', 'You and eight billion others.', 'Did you even read the question twice?'] },
  { name: 'Fox', img: 'fox', quip: 'Seen a few of those by the bins.', roasts: ['So close to having your own idea.', 'Second thing that came to mind, right?', 'Safe. Very safe. Seatbelt on the sofa safe.', 'You almost scared the pigeons there.'] },
  { name: 'Owl', img: 'owl', quip: 'You stayed up late for that.', roasts: ['Not bad. Not something to tell your friends, but not bad.', 'You read one book and it shows.', 'Look who paid attention in class once.', 'Your quiz team would nod. Slowly.'] },
  { name: 'Narwhal', img: 'narwhal', quip: 'Wait, those are real?', roasts: ['Who asked you to know that?', 'You must be great fun at parties.', 'That was sitting in your head the whole time?', 'Please go outside this weekend.'] },
  { name: 'Snow Leopard', img: 'leopard', quip: 'Most people never see one.', roasts: ['Nice typing. Which tab was Google in?', 'You googled that. We can hear the keyboard.', 'Show me your search history right now.', 'Say thank you to Google for me.'] },
  { name: 'Squatch', img: 'squatch', quip: 'Nobody will believe you.', roasts: ['Hands where I can see them. Close Google.', 'Nobody knows that. Google knows that.', 'So how is the Wikipedia page, good read?', 'Plenty of time to google, I see.'] },
];
// Waktunya abis duluan sebelum ada jawaban yang bener
const TAKEN = { name: 'Taken', img: 'taken', roasts: ['You just stood there.', 'It did not even have to run.', 'We will tell your family you were brave.', 'All that time and not one word.'] };
// Karakter yang dikejar. days: rekor Daily berturut-turut yang dibutuhin
const HUNTERS = [
  { id: 'hiker', name: 'Hiker', days: 0 }, { id: 'photographer', name: 'Photographer', days: 3 }, { id: 'ranger', name: 'Ranger', days: 7 },
  { id: 'lumberjack', name: 'Lumberjack', days: 14 }, { id: 'astronaut', name: 'Astronaut', days: 30 }, { id: 'alien', name: 'Alien', days: 50 }, { id: 'suit', name: 'Guy in a Suit', days: 100 },
];
const NOTHING = { name: 'Just trees', img: 'trees', quip: 'Something was in there, though.', roasts: ['All that time and not one word.', 'Even pigeon was free, you know.', 'The trees had more to say than you.', 'Bold move, saying nothing at all.'] };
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
const saved = { name: '', hunter: HUNTERS[0].id, seen: [], best: {}, blitz: {}, daily: null, streak: { count: 0, day: 0, best: 0 }, still: false, quiet: false, spotted: PRICES.map(() => 0) };
const longestOf = ({ count, best = 0 }) => Math.max(count, best);
function readSaved() {
  const stored = JSON.parse(localStorage.getItem('odd-lot'));
  if (Array.isArray(stored?.seen)) saved.seen = stored.seen.map(id => String(id).split(':')[0]).filter(id => byId[id]);
  for (const list of ['best', 'blitz']) for (const cat in CATS) if (stored?.[list]?.[cat] > 0) saved[list][cat] = stored[list][cat];
  if (stored?.spotted?.length === PRICES.length && stored.spotted.every(times => times >= 0)) saved.spotted = stored.spotted;
  if (validDaily(stored?.daily)) saved.daily = stored.daily;
  saved.still = stored?.still === true;
  saved.quiet = stored?.quiet === true;
  if (typeof stored?.name === 'string') saved.name = stored.name;
  if (HUNTERS.some(({ id }) => id === stored?.hunter)) saved.hunter = stored.hunter;
  if (stored?.streak?.count > 0 && stored.streak.day > 0) saved.streak = stored.streak;
  // Daily yang udah tamat sebelum ada streak tetep keitung hari pertama
  else if (saved.daily?.sales.length === ROUNDS) saved.streak = { count: 1, day: saved.daily.day };
  // Sebelum ada karakter, rekornya belum dicatet
  saved.streak.best = longestOf(saved.streak);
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
let deadline = 0, refund = 0, ticker = 0, counter = 0, tallying = 0, parade = 0, leaving = 0, starting = false, checking = false, ground = 'all', place = 'stage';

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
const outcomeOf = sale => sale.taken ? TAKEN : beastOf(sale.price);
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
  if (!$('scene').hidden) paintSet(under);
}

// Latar panggung room. Nyetaknya lumayan berat, jadi cuma kalo warna atau ukurannya ganti
let setLook = '';
function paintSet(under) {
  const look = `${under} ${$('scene').clientWidth} ${$('scene').clientHeight}`;
  if (look === setLook) return;
  setLook = look;
  for (const name of ['fullmoon', 'forest', 'flame1', 'flame2', 'flame3']) Dots.stamp($(name), name);
  Dots.stamp($('monster'), 'squatch', under);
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
  const isStaged = isRoom() && (screen !== 'lobby' || door === 'inside');
  game.screen = screen;
  closeDial();
  cancelAnimationFrame(counter);
  clearTimeout(tallying);
  for (const id of ['start', 'lobby', 'play', 'result', 'end']) $(id).hidden = id !== screen;
  $('stage').className = `${screen}${table ? ' party' : ''}${isStaged ? ' room' : ''}${game.blitz ? ' blitz' : ''}`;
  $('scene').hidden = !isStaged;
  if ($('scene').hidden) calmDown();
  $('talk').hidden = !isStaged;
  if (!isStaged) openChat(false);
  $('title').hidden = $('ladder').hidden = $('tour').hidden = screen !== 'start';
  moveArt('stage');
  $('brand').parentElement.hidden = screen === 'start';
  resetBrand();
  $('frames').hidden = game.blitz || isRoom() || screen !== 'play' && screen !== 'result';
  clearInterval(parade);
  scrollTo(0, 0);
  paintScore();
}

const isRoom = () => table?.kind === 'room';
const wholeNow = () => game.blitz ? BLITZ_SECONDS : SECONDS;
const titleNow = () => game.blitz ? 'Blitz' : game.day ? `Daily ${game.day}` : !table ? CATS[game.cat].name : 'Challenge';
function paintScore() {
  const { screen } = game;
  $('status').className = game.blitz ? 'tally' : '';
  $('status').innerHTML = screen === 'lobby' || isRoom() ? '' : `${titleNow()}, <b>${totalOf(game.sales)}</b> points`;
  $('frames').style.setProperty('--all', ROUNDS);
  $('frames').innerHTML = Array.from({ length: ROUNDS }, (_, i) => {
    const sale = game.sales[i];
    if (!sale) return `<div class="wait"><span>${i + 1}</span></div>`;
    return `<div class="${screen === 'result' && i === game.sales.length - 1 ? 'new' : ''}">${shape(outcomeOf(sale))}<span>${sale.price}</span></div>`;
  }).join('');
}

// Nyamain isi daftar tanpa bikin ulang barisnya: yang lama geser ke tempatnya, yang baru kebuka, yang ga berubah ga disentuh.
// Yang ada di bawah daftarnya ikut geser, jadi ga ada yang loncat. Daftar yang tadinya kosong langsung di tempat, biar ga numpuk.
// rows: { key, look, html }. --turn: giliran kebuka, mulai dari baris paling bawah
const SLIDE = { duration: 320, easing: 'cubic-bezier(.2,.7,.2,1)' };
function cornerOf(item) {
  const { left, top, height } = item.getBoundingClientRect();
  return height ? { left, top } : null;
}
function setRows(list, rows) {
  const keys = new Set(rows.map(({ key }) => String(key))), old = new Map([...list.children].map(row => [row.dataset.key, row]));
  const siblings = [...list.parentElement.children], below = siblings.slice(siblings.indexOf(list) + 1);
  const corners = new Map([...old.values(), ...old.size ? below : []].map(item => [item, cornerOf(item)]));
  for (const [key, row] of old) if (!keys.has(key)) row.remove();
  rows.forEach(({ key, look, html }, i) => {
    const row = old.get(String(key)) ?? document.createElement('li');
    if (!row.dataset.key || row.className !== look) row.style.setProperty('--turn', rows.length - 1 - i);
    row.dataset.key = key;
    row.className = look;
    if (row.markup !== html) row.innerHTML = row.markup = html;
    if (list.children[i] !== row) list.insertBefore(row, list.children[i] ?? null);
  });
  list.style.setProperty('--all', rows.length);
  if (Calm.matches) return;
  for (const [item, was] of corners) {
    item.slide?.cancel();
    const now = cornerOf(item);
    if (was && now && (was.top !== now.top || was.left !== now.left)) item.slide = item.animate([{ transform: `translate(${was.left - now.left}px, ${was.top - now.top}px)` }, { transform: 'none' }], SLIDE);
  }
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
  paintModes();
  $('ladder').innerHTML = BEASTS.map((beast, i) => `<li>${shape(beast)}<b>${beast.name}</b><span>${PRICES[i]} points</span></li>`).join('');
  paintTour();
  paintSquads();
  startParade();
}

// Kategorinya sama buat dua mode, yang ganti cuma rekornya sama game yang dibuka
let mode = 'seven';
const FREE = { seven: 'Or as many as you like', blitz: '60 seconds, all you can' };
function paintModes() {
  const best = mode === 'blitz' ? saved.blitz : saved.best;
  $('free').textContent = FREE[mode];
  for (const button of $('modes').querySelectorAll('button')) button.setAttribute('aria-pressed', button.dataset.mode === mode);
  $('cats').innerHTML = Object.entries(CATS).map(([id, cat]) =>
    `<button id="cat-${id}" data-cat="${id}"><b>${cat.name}</b>${best[id] ? `<small>Best ${best[id]}</small>` : ''}</button>`).join('');
}

// Streak masih idup kalo Daily terakhir yang tamat itu hari ini atau kemarin
const streakNow = () => saved.streak.day >= dayNumber() - 1 ? saved.streak.count : 0;
const inARow = days => days > 1 ? `${days} days in a row.` : '';
function extendStreak(day) {
  if (saved.streak.day === day) return;
  const count = saved.streak.day === day - 1 ? saved.streak.count + 1 : 1;
  saved.streak = { count, day, best: Math.max(count, saved.streak.best) };
}

// Rekor streak ngebuka karakter baru. Yang udah kebuka ga ilang walau streak-nya putus
const isUnlocked = ({ days }) => saved.streak.best >= days;
const hunterNow = () => HUNTERS.find(one => one.id === saved.hunter && isUnlocked(one)) ?? HUNTERS[0];
const personOf = id => ({ img: (HUNTERS.find(one => one.id === id) ?? HUNTERS[0]).id });
const newHunter = () => {
  const met = HUNTERS.find(({ days }) => days && days === streakNow());
  return met ? `The ${met.name} is yours now. ` : '';
};
function perkLine() {
  const next = HUNTERS.find(one => !isUnlocked(one)), left = next?.days - streakNow();
  return next ? `${left} more ${left === 1 ? 'day' : 'days'} in a row for the ${next.name}.` : 'You have met every hunter.';
}
function paintSquads() {
  const now = hunterNow();
  $('dress').textContent = 'Change hunter';
  for (const squad of document.querySelectorAll('.squad'))
    squad.innerHTML = `<p>Your hunter is the <b>${now.name}</b>. ${perkLine()}</p><div role="group" aria-label="Pick a hunter">${HUNTERS.map(one =>
      `<button type="button" data-hunter="${one.id}" aria-label="${one.name}${isUnlocked(one) ? '' : `, ${one.days} days in a row`}" aria-pressed="${one === now}"${isUnlocked(one) ? '' : ' disabled'}>${shape(personOf(one.id))}<small>${isUnlocked(one) ? '' : `${one.days}<span> days</span>`}</small></button>`).join('')}</div>`;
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
  leaveTable();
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
  if (streak.day > saved.streak.day || (streak.day === saved.streak.day && streak.count > saved.streak.count)) saved.streak = { ...streak, best: saved.streak.best };
  saved.streak.best = Math.max(saved.streak.best, longestOf(streak));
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
  leaveTable();
  markHistory();
  const { sales, opened } = dailyToday() ?? { sales: [], opened: 0 };
  // Waktunya jalan terus walau halamannya ditutup, biar soalnya ga bisa diintip dulu. Jam yang dimundurin dianggep kelewat juga
  const left = opened ? Math.max(0, SECONDS - Math.abs(realNow() - opened) / 1000) : SECONDS;
  game = { screen: 'play', cat: 'all', day: today.day, ids: today.ids, sales, left };
  if (sales.length === ROUNDS) finish();
  else openRound();
}

async function startGame(cat, isBlitz = false) {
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
  leaveTable();
  markHistory();
  // Soal Daily seminggu ke depan disimpen dulu, biar ga bocor di sini
  const pool = QUESTIONS.filter(q => !today.soon.has(q.id) && q.id !== TASTER);
  game = isBlitz ? { screen: 'play', cat, blitz: true, ids: [Draw.blitz(cat, pool, saved.seen)], sales: [], shouts: [], left: BLITZ_SECONDS }
    : { screen: 'play', cat, ids: Draw.questions(cat, pool, saved.seen), sales: [], left: SECONDS };
  openRound();
}

const bigLine = text => { $('question').innerHTML = text.split(' ').map((word, i) => `<span style="animation-delay:${i * 45}ms">${safe(word)}</span>`).join(' '); };
function writeQuestion(q) {
  paintGround(q.cat);
  bigLine(q.q);
  $('note').textContent = q.note || '';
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
  $('time').hidden = false;
  writeQuestion(q);
  $('guess').value = '';
  $('hint').textContent = '';
  $('burn').textContent = '';
  $('skip').hidden = false;
  $('skip').textContent = game.blitz ? 'Give me another question' : 'Skip this one';
  $('haul').innerHTML = '';
  $('bid').classList.remove('shut');
  guesses++;
  $('lone').textContent = '';
  $('hunter').style.setProperty('--shape', `url(img/${hunterNow().id}.svg)`);
  picture = '';
  $('guess').focus({ preventScroll: true });
  // Servernya nyiapin jawaban soal ini dari sekarang, sekalian nyatet kapan soal Daily-nya dibuka
  opening = ask(...askedNow());
  opening.catch(failed => console.warn('Question not opened', failed));
  deadline = performance.now() + game.left * 1000;
  refund = REFUND_MS;
  clearInterval(ticker);
  ticker = setInterval(tick, 100);
  tick();
  runChase();
}

// Menjelang abis, gambar soalnya jadi hutan, terus squatch-nya sendiri yang nongol
const NEAR = 10, CLOSE = 5;
const pictureNow = () => game.blitz ? pictureOf(byId[game.ids[0]]) : game.left > NEAR ? pictureOf(byId[game.ids[game.sales.length]]) : game.left > CLOSE ? NOTHING.img : 'squatch';
let picture = '';
function stalk() {
  const shown = picture;
  picture = pictureNow();
  if (picture !== shown) Dots.show(picture);
}
// Squatch-nya jalan di atas lampu jam ke arah pemain, makin deket makin gede. Geraknya diserahin ke browser sekali jalan
// buat sisa waktunya, jadi tetep mulus walau HP-nya lagi sibuk
let chase = [];
const shareNow = () => game.left / wholeNow();
const lampsAt = share => ({ clipPath: `inset(0 ${100 - share * 100}% 0 0)` });
const chaserAt = share => ({ translate: `${share * 100}cqw`, scale: `${share * 0.68 - 1.4} ${1.4 - share * 0.68}` });
function placeChase() {
  Object.assign($('clock').firstElementChild.style, lampsAt(shareNow()));
  Object.assign($('chaser').style, chaserAt(shareNow()));
}
function runChase() {
  const share = shareNow(), rest = { duration: game.left * 1000, fill: 'forwards' };
  chase.forEach(move => move.cancel());
  placeChase();
  chase = Calm.matches ? [] : [$('clock').firstElementChild.animate([lampsAt(share), lampsAt(0)], rest), $('chaser').animate([chaserAt(share), chaserAt(0)], rest)];
}
// Kegendong: squatch-nya balik badan sambil orangnya naik ke pundak, terus dua-duanya jalan keluar
const CARRY_MS = 1700, LIFTED = 0.28, STROLL = 'cubic-bezier(.45,0,.75,1)';
async function carryOff() {
  if (Calm.matches || game.blitz) return;
  const away = $('time').offsetWidth, once = { duration: CARRY_MS, fill: 'forwards' };
  $('time').classList.add('caught');
  const moves = [
    $('chaser').animate([{ translate: '0', scale: '-1.4 1.4', easing: 'ease-in-out' }, { translate: '0', scale: '1.4 1.4', offset: LIFTED, easing: STROLL }, { translate: `${away}px`, scale: '1.4 1.4' }], once),
    $('hunter').animate([{ translate: '0 0', rotate: '0deg', easing: 'ease-in-out' }, { translate: '16px -24px', rotate: '-72deg', offset: LIFTED, easing: STROLL }, { translate: `${away + 16}px -24px`, rotate: '-72deg' }], once),
    $('time').animate([{ opacity: 1 }, { opacity: 1, offset: 0.7 }, { opacity: 0 }], once),
  ];
  await pause(CARRY_MS);
  moves.forEach(move => move.cancel());
  $('time').classList.remove('caught');
}

const markLate = isLate => { for (const id of ['time', 'scene']) $(id).classList.toggle('late', isLate); };
function tick() {
  game.left = Math.max(0, (deadline - performance.now()) / 1000);
  if (Calm.matches) placeChase();
  markLate(game.left <= CLOSE);
  $('seconds').textContent = Math.ceil(game.left);
  stalk();
  const warning = game.left > NEAR ? '' : `${game.left > CLOSE ? NEAR : CLOSE} seconds left`;
  if ($('warn').textContent !== warning) $('warn').textContent = warning;
  if (game.left > 0) return;
  if (game.blitz) return closeBlitz();
  settle($('guess').value.trim(), true);
}

// Waktunya berenti selama jawabannya dicek, jadi sinyal lemot ga rugi. Jatahnya segini per soal, biar nebak ngasal ga dipake buat ngulur waktu
const REFUND_MS = 10000, SLOW_MS = 1500;
const NO_SALE = { name: 'No answer', said: 'No answer', price: 0, typed: '', samples: [], more: 0 };
const askedNow = more => table ? ['table', { do: more ? 'guess' : 'round', code: table.code, game: game.number, round: game.sales.length, ...more }] : game.day ? ['daily', { day: game.day, round: game.sales.length, ...more }] : ['guess', { id: game.ids[game.sales.length], ...more }];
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
  for (const move of [...chase, ...looming]) move.pause();
  $('burn').textContent = '';
  if (typed) {
    busyLine('Checking');
    openDial();
  }
  const slow = setTimeout(() => busyLine('Taking a closer look'), SLOW_MS);
  await painted();
  let verdict;
  try {
    // Jawaban Daily sama tantangan cuma kecatet kalo soalnya udah kebuka di server, jadi ditungguin dulu
    if (round.day || table?.kind === 'dare') await opening.catch(() => ask(...opener));
    verdict = await ask(...guess);
  } catch (failed) {
    console.warn('Guess not checked', failed);
    verdict = last ? { sale: NO_SALE } : { hint: 'Could not check that. Look at your connection and submit again.' };
  }
  clearTimeout(slow);
  if (game === round) await landDial(verdict.sale?.price);
  // Keburu balik ke home
  if (game !== round) return;
  if (verdict.sale && !verdict.sale.price && !game.left) {
    verdict.sale.taken = true;
    await carryOff();
    if (game !== round) return;
  }
  checking = false;
  if (verdict.taken) return table ? look() : leaveTaken();
  if (verdict.sale) return sell(verdict.sale, verdict.roast);
  if (!$('dial').hidden) {
    closeDial();
    Dots.show(pictureNow());
  }
  const back = Math.min(refund, performance.now() - started);
  refund -= back;
  deadline += back;
  ticker = setInterval(tick, 100);
  tick();
  runChase();
  $('hint').textContent = verdict.hint;
  // Ledekan buat tebakan yang ditolak. Kalo pemainnya udah nebak lagi, ga usah ditampilin
  const turn = guesses;
  verdict.roast?.then(line => { if (line && turn === guesses && game === round) $('burn').textContent = line; });
  $('guess').select();
  $('bid').classList.remove('shake');
  requestAnimationFrame(() => $('bid').classList.add('shake'));
}

// Blitz: satu soal, semenit, sebanyak-banyaknya. Tiap jawaban dicek di belakang, jadi pemainnya bisa ngetik terus.
// Isi shouts: { key, typed, checked, sale, hint, gone }. Yang belum punya sale atau hint berarti masih dicek
const MOST_SAID = 30, DROP_AFTER_MS = 650, TALLY_AFTER_MS = 120, TIME_UP_MS = 800;
function shout(typed) {
  const round = game, same = text => text.toLowerCase() === typed.toLowerCase(), before = round.shouts.find(one => same(one.typed));
  $('guess').value = '';
  $('hint').textContent = !before ? '' : before.hint ?? `You already said "${typed}".`;
  if (before) return nudge(before);
  const one = { key: ++guesses, typed };
  round.shouts.unshift(one);
  one.checked = ask('guess', { id: round.ids[0], typed, blitz: true, said: round.shouts.flatMap(({ sale }) => sale ? [sale.name] : []).slice(0, MOST_SAID) }).catch(failed => {
    console.warn('Guess not checked', failed);
    // Dilupain, biar bisa dicoba lagi
    Object.assign(one, { name: typed, typed: '' });
    return { hint: `Could not check "${typed}". Look at your connection.` };
  }).then(verdict => { if (game === round) land(one, verdict); });
  paintHaul();
}
function land(one, { sale, hint }) {
  // Ejaannya beda atau katanya beda, tapi maksudnya sama
  const ideaOf = ({ name, idea = name }) => idea.toLowerCase(), twin = sale && game.shouts.find(other => other.sale && ideaOf(other.sale) === ideaOf(sale));
  if (!sale || twin) {
    one.hint = twin ? `You already said ${twin.sale.said}.` : hint;
    if (!checking) $('hint').textContent = one.hint;
    if (twin) nudge(twin);
    // Dicoret dulu biar keliatan mana yang ditolak, baru ilang
    setTimeout(() => { one.gone = true; if (game.shouts?.includes(one)) paintHaul(); }, DROP_AFTER_MS);
    return paintHaul();
  }
  const before = totalOf(game.sales);
  one.sale = sale;
  game.sales.push({ id: game.ids[0], ...sale });
  saved.spotted[PRICES.indexOf(sale.price)]++;
  save();
  $('skip').hidden = true;
  paintScore();
  paintHaul();
  const total = before + sale.price;
  roll(before, total, 450, points => { $('status').querySelector('b').textContent = points; });
  // Jawaban yang masuk beruntun digambar sekali aja, soalnya ngitung titiknya berat
  clearTimeout(tallying);
  tallying = setTimeout(() => Dots.write(String(total)), TALLY_AFTER_MS);
}
function paintHaul() {
  setRows($('haul'), game.shouts.filter(one => !one.gone).map(({ key, typed, name = typed, sale, hint }) => sale
    ? { key, look: sale.price === 100 ? 'sold rare' : 'sold', html: `${shape(beastOf(sale.price))}<b>${safe(sale.said)}</b><em>${sale.price}</em>` }
    : { key, look: hint ? 'no' : 'wait', html: `<b>${safe(name)}</b><em class="busy">${hint ? '' : BUSY_DOTS}</em>` }));
}
// Nunjuk baris yang udah pernah disebut
function nudge({ key }) {
  if (!Calm.matches) $('haul').querySelector(`[data-key="${key}"]`)?.animate({ opacity: [1, 0.25, 1] }, 400);
}
// Waktunya abis. Yang udah kekirim tetep ditunggu, baru contoh jawabannya diminta
async function closeBlitz() {
  const round = game, typed = $('guess').value.trim();
  clearInterval(ticker);
  if (typed) shout(typed);
  checking = true;
  $('skip').hidden = true;
  $('bid').classList.add('shut');
  busyLine('Time. Counting the last ones');
  await Promise.all([pause(TIME_UP_MS), ...round.shouts.map(one => one.checked)]);
  const { sale: { samples, more } } = await ask('guess', { id: round.ids[0], typed: '', last: true, blitz: true }).catch(failed => {
    console.warn('No sample answers', failed);
    return { sale: NO_SALE };
  });
  if (game !== round) return;
  checking = false;
  const isSaid = name => round.sales.some(sale => sale.name === name), missed = samples.filter(one => !isSaid(one.name));
  Object.assign(round, { shouts: [], missed, more: Math.max(0, more - (round.sales.length - (samples.length - missed.length))) });
  finish();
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
  game.left = wholeNow();
  showResult();
  tease(game.sales[game.sales.length - 1], roast);
}

// Ledekannya ditulis barengan sama penilaian. Kalo AI-nya kelamaan atau ga mau, pake yang udah disiapin
const ROAST_MS = 2500;
const orSpare = (roast, { roasts }) => Promise.race([roast, pause(ROAST_MS)]).then(line => line || shuffle([...roasts])[0]);
async function tease(sale, roast) {
  $('quip').innerHTML = `<span class="busy">${BUSY_DOTS}</span>`;
  sale.roast = await orSpare(roast, outcomeOf(sale));
  save();
  if (game.screen === 'result' && game.sales[game.sales.length - 1] === sale) $('quip').innerHTML = `<span class="burn">${safe(sale.roast)}</span>`;
}

// Angka yang jalan dari satu nilai ke nilai lain
function roll(from, to, ms, paint) {
  const start = performance.now(), length = Calm.matches ? 0 : ms;
  cancelAnimationFrame(counter);
  const step = time => {
    const part = length ? Math.min(1, Math.max(0, time - start) / length) : 1;
    paint(Math.round(from + (to - from) * (1 - (1 - part) ** 3)));
    if (part < 1) counter = requestAnimationFrame(step);
  };
  step(start);
}
const countUp = price => roll(0, price, 350 + price * 7, points => { $('price').textContent = `+${points}`; });

const plainText = text => text.toLowerCase().replace(/[^a-z0-9]/g, '');

function showResult() {
  const sale = game.sales[game.sales.length - 1], beast = outcomeOf(sale), rare = sale.price === 100;
  show('result');
  paintGround(byId[sale.id].cat, rare);
  $('answer').textContent = sale.said;
  $('fixed').textContent = [sale.said !== sale.name && !byId[sale.id].loose && `Also known as ${sale.name}.`, sale.price && plainText(sale.typed) !== plainText(sale.said) && `You typed "${sale.typed}".`].filter(Boolean).join(' ');
  $('beast').textContent = beast.name;
  $('price').className = 'show';
  $('next').textContent = game.sales.length === ROUNDS ? 'See the total' : 'Next question';
  countUp(sale.price);
  Dots.show(beast.img);
  $('art').classList.toggle('rays', rare);
  wake($('next'));
}

function finish() {
  if (table) return look();
  if (game.day) {
    game.record = `Daily ${game.day}. ${inARow(streakNow())} ${newHunter()}New one at midnight.`;
    return showEnd();
  }
  const best = game.blitz ? saved.blitz : saved.best, total = totalOf(game.sales), old = best[game.cat] || 0;
  best[game.cat] = Math.max(total, old);
  save();
  game.record = total > old ? 'That is your best in this category.' : `Your best in this category is ${old}.`;
  showEnd();
}

// Contoh jawabannya dipilihin wasit, baru dikirim abis soalnya kejawab
const samplesOf = (samples, name) => `<ol class="samples">${samples.map((one, i) => `<li style="--i:${i}"${one.name === name ? ' class="yours"' : ''}>${shape(beastOf(one.price))}<b>${safe(one.name)}</b><em>${one.price}</em></li>`).join('')}</ol>`;
const moreOf = more => more ? `<p>And ${more.toLocaleString('en')} more out there.</p>` : '';
function listAnswers({ name, samples = [], more, roast }, rows) {
  return `${roast ? `<p class="burn">${safe(roast)}</p>` : ''}${!rows ? '' : `<ol class="board">${rows.map(({ look, html }) => `<li class="${look}">${html}</li>`).join('')}</ol>`}${samplesOf(samples, name)}${moreOf(more)}`;
}
const byPrice = (a, b) => b.price - a.price;
function blitzList({ ids, sales, missed, more }) {
  const best = Math.max(0, ...sales.map(sale => sale.price));
  return `<li><details open><summary>${shape(beastOf(best))}<b>${safe(byId[ids[0]].q)}</b><b>${totalOf(sales)}</b></summary><div>${samplesOf([...sales].sort(byPrice))}${missed.length ? `<p>You left these out there</p>${samplesOf(missed)}` : ''}${moreOf(more)}</div></details></li>`;
}
const blitzHeadline = ({ sales }) => sales.length ? `${sales.length} ${sales.length === 1 ? 'answer' : 'answers'}, ${totalOf(sales)} points.` : 'Not one answer. Just trees.';

function showEnd() {
  const total = totalOf(game.sales), average = total / (game.blitz ? game.sales.length : ROUNDS);
  const rung = PRICES.reduce((near, price, i) => Math.abs(price - average) < Math.abs(PRICES[near] - average) ? i : near, 0);
  const beast = total ? BEASTS[rung] : NOTHING;
  show('end');
  paintGround(game.cat);
  $('total').textContent = game.blitz ? blitzHeadline(game) : total ? `${total} points. You are ${/^[AO]/.test(beast.name) ? 'an' : 'a'} ${beast.name}.` : 'No points. Just trees.';
  $('best').textContent = game.blitz ? game.record : `${game.record} Open a question to see what else counted.`;
  $('again').textContent = !game.day ? 'Play again' : canShare() ? 'Share result' : 'Copy result';
  $('change').textContent = game.day ? 'Play unlimited' : 'Change category';
  // Tantangan butuh tujuh jawaban yang udah disegel server
  $('dare').textContent = 'Challenge a friend';
  $('dare').hidden = Boolean(table) || game.blitz || !game.sales.every(sale => sale.seal);
  $('ranks').innerHTML = '';
  if (table) paintRanks(table.view);
  $('copied').textContent = '';
  $('catalogue').innerHTML = game.blitz ? blitzList(game) : isRoom() ? turnsList(game.bouts) : game.sales.map((sale, i) =>
    `<li style="animation-delay:${i * 70}ms"><details><summary>${shape(outcomeOf(sale))}<b>${safe(sale.said || sale.name)}</b><b>${sale.price}</b><span>${safe(byId[sale.id].q)}</span></summary><div>${listAnswers(sale, table ? rowsFor(table.view, i) : null)}</div></details></li>`).join('');
  $('total').focus({ preventScroll: true });
  document.fonts.load('100px Limelight').then(() => {
    if (game.screen !== 'end') return;
    Dots.write(String(total));
    parade = setTimeout(() => Dots.show(beast.img), 2600);
  });
}

// Main bareng. Server yang megang keadaan mejanya, browser cuma nanya terus nampilin.
// table: null kalo lagi main sendiri. wire: sambungan yang lagi kebuka, live: udah ada kabar lewat situ
const TURN_MS = 1000, POLL_MS = 2000, SLEEPY_POLL_MS = 6000, LULL_MS = 120000, SEEN_SENT = 100, HOST_MS = 60000;
let table = null, door = 'room', poll = 0, pacer = 0, looks = 0;

const invited = () => new URLSearchParams(location.search).get('join')?.toUpperCase();
const linkNow = () => `${location.origin}/?join=${table.code}`;
const setAddress = address => history.replaceState(history.state, '', address);
const askTable = move => ask('table', { code: table.code, ...move });
const listed = names => names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
const me = view => view.seats.find(seat => seat.you);
const nameOf = seat => seat.you ? 'you' : seat.name;
const capital = text => text[0].toUpperCase() + text.slice(1);

function leaveTable() {
  if (invited()) setAddress(location.pathname);
  if (!table) return;
  clearTimeout(poll);
  clearTimeout(table.arrival);
  clearInterval(pacer);
  table.wire?.abort();
  if (table.kind === 'room' && me(table.view)) askTable({ do: 'leave' }).catch(failed => console.warn('Still in the room', failed));
  table = null;
}

// Hitung mundur ke soal berikutnya. Detik-detik terakhirnya ditulis gede di adegannya
const BIG_FROM = 3;
function pace(ms, spot, text, bigFrom = BIG_FROM) {
  const at = performance.now() + ms;
  let shown = 0;
  clearInterval(pacer);
  const beat = () => {
    const left = Math.max(1, Math.ceil((at - performance.now()) / 1000));
    if (left === shown) return;
    shown = left;
    $(spot).textContent = `${text} ${left}`;
    $('count').textContent = left <= bigFrom ? left : '';
    if (left <= bigFrom && !Calm.matches) $('count').animate([{ opacity: 0, scale: 1.5 }, { opacity: 1, scale: 1, offset: 0.25 }, { opacity: 0, scale: 0.92 }], { duration: 1000, easing: 'ease-out', fill: 'forwards' });
  };
  beat();
  pacer = setInterval(beat, 250);
}

// Satu layar buat empat keadaan sebelum main: bikin room, diajak, bikin tantangan, dan udah di dalem
const DOORS = {
  room: { label: 'Open a room', enter: () => takeSeat({ do: 'room' }), title: () => 'Play with friends', terms: () => `Two to eight of you, each on your own phone. ${HOW}`, art: () => Dots.show('squatch') },
  guest: {
    label: 'Count me in', enter: () => takeSeat({ do: 'sit', code: table.code }), art: () => Dots.write(table.kind === 'dare' ? String(table.view.seats[0].total) : table.code),
    title: () => table.kind === 'dare' ? `${table.view.seats[0].name} got ${table.view.seats[0].total}. Beat that.` : `${hostOf(table.view)?.name ?? 'Nobody'} is in room ${table.code}`,
    terms: () => table.kind === 'dare' ? 'The same seven questions, 25 seconds each. You only get one go.' : HOW,
  },
  dare: { label: 'Get the link', enter: () => makeDare(), title: () => 'Who is asking?', terms: () => 'Your friend gets the same seven questions and sees your name and your score.', art: () => Dots.write(String(totalOf(game.sales))) },
  inside: { title: () => table.code, terms: () => HOW },
  sent: { title: () => 'Now send it to a friend', terms: () => 'They get the same seven questions and one go at them. Open the link yourself to see who beat you. It works for six days.', art: () => Dots.write(String(totalOf(game.sales))) },
};
const hostOf = view => view.seats.find(seat => seat.host);
function showDoor(next = 'room', notice = '') {
  door = next;
  clearInterval(ticker);
  clearInterval(pacer);
  show('lobby');
  paintGround('all');
  const { label, title, terms, art } = DOORS[door], isInside = !label;
  // Kode room-nya dipasang kayak ubin, satu huruf satu
  $('welcome').innerHTML = door === 'inside' ? [...title()].map(letter => `<i>${letter}</i>`).join('') : `<span>${safe(title())}</span>`;
  $('welcome').className = door === 'inside' ? 'tiles' : '';
  $('terms').textContent = terms();
  $('sign').hidden = isInside;
  $('knock').hidden = door !== 'room';
  $('picks').hidden = $('begin').hidden = true;
  $('invite').hidden = !isInside;
  $('invite').className = door === 'sent' ? '' : 'plain';
  $('invite').textContent = shareWord();
  $('notice').textContent = notice;
  $('enter').textContent = label ?? '';
  $('nick').value = saved.name;
  paintSquads();
  art?.();
  if (isInside) $('welcome').focus({ preventScroll: true });
  else $('nick').focus({ preventScroll: true });
}
const shareWord = () => canShare() ? 'Share link' : 'Copy link';

function readNick() {
  saved.name = $('nick').value.trim();
  save();
  if (!saved.name) $('notice').textContent = 'Your friends need a name for you.';
  return saved.name;
}

const REFUSED = { busy: 'Too many rooms were opened today. Try again tomorrow.', full: 'That one is full.', lost: 'Nothing there. Check the code, or open a new room.' };
// Minta sesuatu soal meja, null kalo ditolak. Alesannya ditulis di layar
async function request(move) {
  if (starting) return null;
  starting = true;
  const { screen } = game, spot = screen === 'end' ? 'copied' : 'notice';
  $(spot).innerHTML = `<span class="busy">One moment${BUSY_DOTS}</span>`;
  let view;
  try {
    view = await ask('table', move);
  } catch (failed) {
    console.warn('Table not reached', failed);
  }
  starting = false;
  // Kabar yang ditanya sebelum ini udah basi
  looks++;
  if (game.screen !== screen) return null;
  const refusal = view ? Object.keys(REFUSED).find(reason => view[reason]) : null;
  $(spot).textContent = !view ? 'Could not get through. Check your connection and try again.' : refusal ? REFUSED[refusal] : '';
  return view && !refusal ? view : null;
}
function setTable(view) {
  table?.wire?.abort();
  table = { code: view.code, kind: view.kind, view, movedAt: performance.now(), asleep: false, back: 0, wire: null, live: false, retryAt: 0, arrival: 0, told: '', heard: null, read: '' };
  setAddress(`?join=${view.code}`);
}
async function takeSeat(move) {
  const view = await request({ ...move, name: saved.name, hunter: hunterNow().id });
  if (!view) return;
  setTable(view);
  follow(view);
}
async function openInvite(code) {
  markHistory();
  if (game.screen !== 'lobby') showDoor();
  const view = await request({ do: 'look', code });
  if (!view) return;
  setTable(view);
  follow(view);
}
async function makeDare() {
  const view = await request({ do: 'dare', name: saved.name, hunter: hunterNow().id, sales: game.sales.map(({ id, name, said, price, seal }) => ({ id, name, said, price, seal })) });
  if (!view) return;
  setTable(view);
  showDoor('sent', linkNow());
}
async function begin() {
  const rules = planNow(), { cat } = rules, seen = saved.seen.filter(id => cat === 'all' || byId[id].cat === cat).slice(-SEEN_SENT);
  const view = await request({ do: 'start', code: table.code, game: table.view.game, rules, seen });
  if (view) follow(view);
}
function invite() {
  const score = table.kind === 'dare' ? `I got ${table.view.seats[0].total} on Squatch. Same seven questions, one go. Beat that.` : `Play Squatch with me. The room is ${table.code}.`;
  return handOver(`${score}\n${linkNow()}`, game.screen === 'end' ? 'copied' : 'notice');
}
function afterTable() {
  if (table.kind === 'dare') return invite();
  table.back = table.view.game;
  follow(table.view);
}

// Pas sambungannya nyala, kabarnya dateng sendiri jadi ga usah nanya
const lookIn = ms => {
  clearTimeout(poll);
  if (!table.live) poll = setTimeout(look, ms);
};
async function look() {
  const here = table, turn = ++looks;
  clearTimeout(poll);
  // Tab yang ga diliat berenti nanya, lanjut lagi pas dibuka
  table.asleep = document.hidden;
  if (table.asleep) return;
  let view;
  try {
    view = await askTable({ do: 'look' });
  } catch (failed) {
    console.warn('Table not reached', failed);
  }
  if (table !== here || turn !== looks) return;
  if (!view) return lookIn(POLL_MS);
  receive(view);
}
function receive(view) {
  if (!view.lost) return follow(view);
  table = null;
  setAddress(location.pathname);
  showDoor('room', 'That room has closed. Open a new one.');
}

// Selama di room sambungannya dibiarin kebuka, server ngirim keadaan baru begitu ada yang berubah.
// Kalo putus, layarnya balik nanya sendiri sambil nyoba nyambung lagi
const QUIET_MS = 20000, RETRY_MS = 10000;
const isLull = () => game.screen !== 'play' && performance.now() - table.movedAt > LULL_MS;
async function tune() {
  const here = table;
  if (here.wire || performance.now() < here.retryAt) return;
  const wire = here.wire = new AbortController();
  let alarm = setTimeout(() => wire.abort(), QUIET_MS);
  try {
    const reply = await fetch('/api/watch', { method: 'POST', body: JSON.stringify({ code: here.code }), signal: wire.signal });
    if (!reply.ok) throw new Error(`watch ${reply.status}`);
    for await (const news of linesOf(reply.body)) {
      if (table !== here || wire.signal.aborted) break;
      clearTimeout(alarm);
      alarm = setTimeout(() => wire.abort(), QUIET_MS);
      if (!here.live) clearTimeout(poll);
      here.live = true;
      // Pertanyaan yang masih di jalan udah basi
      looks++;
      receive(JSON.parse(news));
    }
  } catch (failed) {
    if (!wire.signal.aborted) {
      console.warn('Line dropped', failed);
      here.retryAt = performance.now() + RETRY_MS;
    }
  }
  clearTimeout(alarm);
  wire.abort();
  here.wire = null;
  here.live = false;
  if (table === here) look();
}

// Ketikan dikirim satu-satu: yang berikutnya nunggu yang sebelumnya nyampe, jadi ga numpuk dan ga kebalik urutannya
const TELL_MS = 120;
let telling = false;
const isTyping = () => isRoom() && game.screen === 'play' && !checking && isMine(table.view);
async function tellTyping() {
  if (telling) return;
  telling = true;
  for (let typed = $('guess').value.trim(); isTyping() && table.told !== `${game.round} ${typed}`; typed = $('guess').value.trim()) {
    table.told = `${game.round} ${typed}`;
    await askTable({ do: 'type', typed, game: game.number, round: game.round }).catch(failed => console.warn('Typing not sent', failed));
    await pause(TELL_MS);
  }
  telling = false;
}

// Nyamain layar sama keadaan di server. Aman dipanggil berkali-kali buat keadaan yang sama
function follow(view) {
  // Kabar yang telat dateng jangan ngebalikin giliran
  if (table.view.game === view.game && view.round < table.view.round) return lookIn(TURN_MS);
  hearChat(view);
  const scene = ({ game, over, plan, seats }) => JSON.stringify([game, over, plan, seats.map(seat => [seat.name, seat.gone])]);
  if (scene(view) !== scene(table.view)) table.movedAt = performance.now();
  table.view = view;
  if (!me(view)) return showDoor('guest');
  if (game.table !== view.code || game.number !== view.game) game = { screen: game.screen, cat: view.cat, table: view.code, number: view.game, ids: [], sales: [], left: SECONDS };
  // Servernya belum ngeliat jawaban yang barusan
  if (view.kind === 'dare' && view.mine.length < game.sales.length) return lookIn(POLL_MS);
  game.ids = view.ids;
  view.mine.forEach((sale, i) => { game.sales[i] = Object.assign(game.sales[i] ?? {}, { id: view.ids[i] }, sale); });
  if (isRoom()) return followRoom(view);
  if (view.over) return arrive();
  game.left = Math.max(0, wholeNow() - view.openFor / 1000);
  openRound();
}
function followRoom(view) {
  const rest = isLull() ? SLEEPY_POLL_MS : POLL_MS;
  if (isLull()) table.wire?.abort();
  else tune();
  if (!view.game || view.over && table.back === view.game || view.round === 0 && view.startsIn) {
    paintLobby(view);
    return lookIn(view.startsIn || rest);
  }
  if (game.screen === 'end') {
    paintRanks(view);
    return lookIn(rest);
  }
  if (game.screen !== 'play') openTurns(view);
  paintTurn(view);
  if (!view.over) return lookIn(view.startsIn || TURN_MS);
  table.arrival ||= setTimeout(arrive, FINALE_MS);
}

function castLobby(view) {
  const here = view.seats.filter(seat => !seat.gone);
  const cast = here.map(seat => actor(seat, view.seats.indexOf(seat), { say: chatOf(view, view.seats.indexOf(seat)), foot: seat.host ? 'Host' : '' }));
  // Tempat kosong buat yang belum dateng
  setCast(here.length > 1 ? cast : [...cast, { key: 'empty', look: 'empty', html: `${shape(personOf(''))}<b>Your friend</b><span class="foot"></span>` }]);
}
function paintLobby(view) {
  // Host yang kelamaan mungkin udah nutup tab, jadi yang lain dikasih tombol mulai juga
  const host = hostOf(view), isLate = performance.now() - table.movedAt > HOST_MS, canStart = (host.you || isLate) && !view.startsIn, here = view.seats.filter(seat => !seat.gone);
  if (game.screen !== 'lobby' || door !== 'inside') {
    calmDown();
    showDoor('inside');
    table.line = '';
    table.plan = null;
  }
  castLobby(view);
  $('picks').hidden = false;
  paintRules(canStart);
  $('begin').hidden = !canStart;
  $('begin').disabled = here.length < 2;
  if (view.startsIn) return pace(view.startsIn, 'notice', 'It wakes up in', Infinity);
  const line = here.length < 2 ? 'You need at least one friend in here to start.' : host.you ? '' : isLate ? `${host.name} is taking a while. You can start too.` : `Waiting for ${host.name} to start.`;
  // Tulisan "Copied" jangan langsung ketimpa
  if (table.line !== line) $('notice').textContent = line;
  table.line = line;
}

// Obrolan. heard: kapan tiap pesan nyampe di sini, buat balon di atas orangnya. read: pesan terakhir yang udah diliat
const BUBBLE_MS = 5000;
let hushing = 0;
function hearChat(view) {
  const { kind, chat, seats } = view;
  if (kind !== 'room' || !me(view)) return;
  if (!table.heard) {
    table.heard = new Map(chat.map(({ key }) => [key, -Infinity]));
    table.read = chat.at(-1)?.key ?? '';
  }
  for (const { key } of chat) {
    if (table.heard.has(key)) continue;
    table.heard.set(key, performance.now());
    clearTimeout(hushing);
    hushing = setTimeout(recast, BUBBLE_MS);
  }
  if (!$('chat').hidden) table.read = chat.at(-1)?.key ?? '';
  const isYours = ({ seat }) => Boolean(seats[seat]?.you), unread = chat.filter(line => line.key > table.read && !isYours(line)).length;
  $('talk').innerHTML = `Chat${unread ? `<b aria-label="${unread} new">${unread}</b>` : ''}`;
  setRows($('lines'), [...chat].reverse().map(line => ({ key: line.key, look: isYours(line) ? 'you' : '', html: `<b>${safe(line.name)}</b><span>${safe(line.text)}</span>` })));
  $('quiet').hidden = chat.length > 0;
}
const chatOf = ({ chat }, key) => saved.quiet ? '' : safe(chat.findLast(({ key: line, seat }) => seat === key && performance.now() - table.heard.get(line) < BUBBLE_MS)?.text ?? '');
function recast() {
  if (!table || isSnatching) return;
  if (game.screen === 'lobby') castLobby(table.view);
  if (game.screen === 'play') castTurn(table.view);
}
function openChat(isOpen) {
  $('chat').hidden = !isOpen;
  $('talk').setAttribute('aria-expanded', isOpen);
  if (!isOpen) return;
  hearChat(table.view);
  $('line').focus({ preventScroll: true });
}
function paintQuiet() { $('mute').textContent = saved.quiet ? 'Turn bubbles on' : 'Turn bubbles off'; }
async function sendLine() {
  const here = table, text = $('line').value.trim();
  if (!text) return;
  $('line').value = '';
  await askTable({ do: 'chat', text }).catch(failed => {
    console.warn('Line not sent', failed);
    if (table === here && !$('line').value) $('line').value = text;
  });
  if (table === here && !here.live) look();
}

const rowsFor = (view, round) => [...view.rounds[round] ?? []].sort(byPrice).map(({ seat, said, price, taken }) => (
  { look: view.seats[seat].you ? 'you' : '', html: `${shape(taken ? TAKEN : personOf(view.seats[seat].hunter))}<b>${safe(view.seats[seat].name)}</b><em>${price}</em><span>${safe(taken ? 'Taken by the Squatch' : said)}</span>` }));
// Kabarnya dateng tiap LIVE_MS, jadi hurufnya dikeluarin satu-satu biar keliatan lagi diketik
const LETTER_MS = 90, HIDDEN_LETTER = '\u2022', MOST_HIDDEN = 12, ghosts = new Map();
let haunting = 0;
function hearGhosts(view) {
  ghosts.clear();
  view.seats.forEach((seat, key) => { if (!seat.done && !seat.you) ghosts.set(String(key), seat.typed || HIDDEN_LETTER.repeat(Math.min(seat.length ?? 0, MOST_HIDDEN))); });
  clearInterval(haunting);
  haunting = setInterval(writeGhosts, LETTER_MS);
  writeGhosts();
}
function writeGhosts() {
  let isSettled = true;
  for (const spot of document.querySelectorAll('[data-ghost]')) {
    const goal = ghosts.get(spot.dataset.ghost) ?? '', shown = spot.textContent;
    if (shown === goal) continue;
    isSettled = false;
    spot.textContent = Calm.matches ? goal : goal.startsWith(shown) ? goal.slice(0, shown.length + 1) : shown.slice(0, -1);
  }
  if (isSettled) clearInterval(haunting);
}
// Adegan di room: semua orang ngelilingin api unggun, squatch-nya di belakang yang lagi dikejar dan makin lama makin gede
const actor = (seat, key, { look = '', say = '', foot = '' } = {}) => ({
  key, look: `${seat.you ? 'you ' : ''}${look}`.trim(), html: `${say && `<span class="say"><span>${say}</span></span>`}${shape(personOf(seat.hunter))}<b>${seat.you ? 'You' : safe(seat.name)}</b><span class="foot">${foot}</span>`,
});
// Tempat duduk di lingkaran, mulai dari kiri depan terus searah jarum jam. x dan y dari -1 sampe 1, y 1 berarti paling depan.
// Depan persis dikosongin biar apinya keliatan
function ringOf(count) {
  if (count < 3) return [{ x: -0.72, y: 0.55 }, { x: 0.72, y: 0.55 }];
  const angles = Array.from({ length: count }, (_, i) => 2 * Math.PI * (0.25 + (i + 0.5) / count));
  // Yang di belakang lebih rapet, biar keliatan jauh dan ga ketutup yang di depannya
  const down = angles.map(Math.sin), across = angles.map((angle, i) => Math.cos(angle) * (1 + 0.3 * down[i])), widest = Math.max(...across), top = Math.min(...down), low = Math.max(...down);
  return angles.map((_, i) => ({ x: across[i] / widest, y: (down[i] - top) / (low - top) * 2 - 1 }));
}
// Lebih dari segini orangnya dikecilin biar ga dempetan
const CROWD = 5;
// Yang liat selalu duduk paling depan, urutan gilirannya tetep sama
function setCast(actors, first = Math.max(0, actors.findIndex(({ look }) => look.startsWith('you'))), spots = ringOf(actors.length)) {
  setRows($('cast'), actors);
  $('scene').classList.toggle('crowd', actors.length >= CROWD);
  [...$('cast').children].forEach((row, i) => {
    const { x, y } = spots[(i - first + spots.length) % spots.length];
    row.style.setProperty('--x', x);
    row.style.setProperty('--y', y);
    row.style.zIndex = depthOf(y);
  });
}
const depthOf = y => Math.round(y * 50) + 100;
const thinking = ({ wrong = [] }, key) => `${wrong.length ? `<s>${safe(wrong.at(-1))}</s> ` : ''}<u data-ghost="${key}"></u><span class="busy">${BUSY_DOTS}</span>`;

// Mulai dari posisi yang lagi keliatan, jadi ga pernah loncat
function glide(item, goal, timing) {
  const now = getComputedStyle(item), from = Object.fromEntries(Object.keys(goal).map(part => [part, now[part]]));
  Object.assign(item.style, goal);
  return Calm.matches ? [] : [item.animate([from, goal], timing)];
}
const SMALLEST = 0.5, BIGGEST = 1.1, SETTLE = { duration: 600, easing: 'cubic-bezier(.3,0,.2,1)' };
let looming = [], prey = null;
// Yang berubah selama nunggu jawaban. calm: 1 berarti baru mulai, 0 berarti bisa disamber kapan aja
const MOOD = [
  ['looming', 'scale', calm => BIGGEST - (BIGGEST - SMALLEST) * calm], ['dusk', 'opacity', calm => 0.8 * (1 - calm)],
  ['fire', 'scale', calm => 0.5 + 0.5 * calm], ['glow', 'opacity', calm => 0.25 + 0.75 * calm],
];
function loom(share, ms) {
  const before = looming;
  looming = MOOD.flatMap(([id, part, at]) => {
    const from = getComputedStyle($(id))[part];
    $(id).style[part] = at(share);
    if (Calm.matches || !ms) return [];
    return [$(id).animate([{ [part]: from, easing: SETTLE.easing }, { [part]: at(share), offset: Math.min(0.5, SETTLE.duration / ms) }, { [part]: at(0) }], { duration: ms, fill: 'forwards' })];
  });
  before.forEach(move => move.cancel());
}
function calmDown() {
  const before = looming;
  looming = MOOD.flatMap(([id, part, at]) => glide($(id), { [part]: String(at(1)) }, SETTLE));
  before.forEach(move => move.cancel());
  $('prowler').className = 'off';
  markLate(false);
  prey = null;
}
// Pindah ke belakang orang itu. Kalo lagi ngumpet, munculnya langsung dari gelap di belakangnya
function prowl(key) {
  const spot = $('cast').querySelector(`[data-key="${key}"]`)?.style, prowler = $('prowler');
  if (!spot) return;
  const [x, y] = ['--x', '--y'].map(part => spot.getPropertyValue(part));
  if (prey === `${key} ${x} ${y}`) return;
  const isHidden = prey === null;
  prey = `${key} ${x} ${y}`;
  prowler.style.setProperty('--x', x);
  prowler.style.setProperty('--y', y);
  prowler.style.zIndex = depthOf(y) - 1;
  // Dibaca dulu biar tempatnya kepasang sebelum gerakannya nyala
  if (isHidden) getComputedStyle(prowler).translate;
  prowler.className = '';
  if (!Calm.matches && !isHidden) $('monster').animate({ translate: ['0 0', '0 -14%', '0 0'] }, SETTLE);
}
// Nerkam, naikin orangnya ke pundak, terus jalan keluar layar. Jadi satu gerakan yang nyambung
const POUNCE = 0.14;
async function snatch(key) {
  const row = $('cast').querySelector(`[data-key="${key}"]`), body = row?.querySelector('.beast');
  prowl(key);
  if (!body || Calm.matches) return;
  const near = Number(getComputedStyle($('prowler')).scale), away = innerWidth, lift = $('monster').clientHeight * 0.5 * near, side = $('monster').clientWidth * 0.06 * near, once = { duration: CARRY_MS, fill: 'forwards' };
  const { scale } = getComputedStyle($('looming')), dash = 'cubic-bezier(.5,0,.9,.6)';
  row.classList.add('caught');
  const moves = [
    $('looming').animate([{ scale, easing: dash }, { scale: '1.35', offset: POUNCE, easing: 'ease-out' }, { scale: '1', offset: LIFTED }, { scale: '1' }], once),
    $('prowler').animate([{ transform: 'none' }, { transform: 'none', offset: LIFTED, easing: STROLL }, { transform: `translateX(${away / near}px)` }], once),
    body.animate([{ translate: '0 0', rotate: '0deg' }, { translate: '0 0', rotate: '0deg', offset: POUNCE, easing: 'ease-out' }, { translate: `${side}px ${-lift}px`, rotate: '-78deg', offset: LIFTED, easing: STROLL }, { translate: `${away + side}px ${-lift}px`, rotate: '-78deg' }], once),
    $('scene').animate({ transform: ['none', 'translate(-7px,3px)', 'translate(6px,-2px)', 'translate(-3px,1px)', 'none'] }, { duration: 320, delay: CARRY_MS * POUNCE }),
  ];
  await pause(CARRY_MS);
  row.classList.add('away');
  calmDown();
  moves.forEach(move => move.cancel());
}

// Permainannya di room. Semuanya di layar main yang sama, yang ganti cuma siapa yang dapet giliran
const isMine = view => !view.over && !view.startsIn && Boolean(view.seats[view.holder]?.you);
const caughtNow = ({ last, startsIn, over }) => last.kind === 'caught' && (startsIn > 0 || over);
function nextUp({ seats, holder }) {
  const order = [...seats.slice(holder + 1), ...seats.slice(0, holder)];
  return order.find(seat => seat.lives && !seat.gone);
}
let isSnatching = false;
const FINALE_MS = 4500;
function openTurns(view) {
  show('play');
  checking = isSnatching = false;
  for (const id of ['question', 'note', 'hint', 'burn', 'lone', 'haul', 'warn']) $(id).textContent = '';
  $('guess').value = '';
  $('skip').hidden = true;
  game.round = view.round;
  game.moment = game.asked = '';
  table.arrival = 0;
  clearInterval(ticker);
  ticker = setInterval(tickTurn, 100);
}
function paintTurn(view) {
  if (isSnatching) return;
  const moment = [view.round, view.startsIn > 0, view.over].join(' '), isFresh = view.round !== game.round;
  if (moment !== game.moment) {
    game.moment = moment;
    game.round = view.round;
    if (isFresh) $('hint').textContent = '';
    if (isFresh && caughtNow(view)) return showCatch(view);
    playMoment(view);
  }
  castTurn(view);
}
async function showCatch(view) {
  const round = game, { last, seats } = view, one = seats[last.by];
  isSnatching = true;
  if (one.you) $('guess').value = '';
  shutBid(false);
  $('note').textContent = last.left ? `${last.left} ${last.left === 1 ? 'life' : 'lives'} left.` : one.you ? 'You are out. You can still heckle in the chat.' : `${one.name} is out.`;
  // Tingginya dikunci, biar panggungnya ga geser pas tulisannya jadi lebih pendek
  $('question').style.minHeight = `${$('question').offsetHeight}px`;
  bigLine(`The Squatch took ${nameOf(one)}`);
  $('lone').textContent = last.forgot ? `Nobody even said ${last.forgot}.` : '';
  game.asked = '';
  await snatch(last.by);
  if (game !== round || game.screen !== 'play') return;
  isSnatching = false;
  paintTurn(table.view);
}
function playMoment(view) {
  const { startsIn, last, seats, holder, over, starving } = view, mine = isMine(view), upNext = nextUp(view), [id] = view.ids;
  if (over || !id) {
    calmDown();
    return shutBid(false);
  }
  const isNew = id !== game.asked;
  if (isNew) {
    game.asked = id;
    $('question').style.minHeight = '';
    writeQuestion(byId[id]);
    saved.seen = [...saved.seen.filter(one => one !== id), id];
    save();
  }
  game.safeAt = performance.now() + startsIn + view.left;
  const isIn = seats.some(seat => seat.you && seat.lives), whose = seats[holder].you ? 'It is right behind you.' : `It is behind ${seats[holder].name}.${isIn && upNext?.you ? ' You are next.' : ''}`;
  $('lone').textContent = `${isNew && last.kind === 'passed' ? 'New question. ' : ''}${whose}${starving ? ' One catch and you are out now.' : ''}`;
  $('guess').placeholder = mine ? 'Your answer' : 'Get one ready';
  shutBid(mine);
  castTurn(view);
  prowl(holder);
  loom(view.left / view.safe, startsIn + view.left);
  if (!mine || checking) return;
  openChat(false);
  $('guess').focus({ preventScroll: true });
  if ($('guess').value) tellTyping();
}
// Kotaknya selalu kebuka, jadi bisa siap-siap ngetik kapan aja dan keyboard HP-nya ga naik turun. Yang ganti cuma boleh ngirim atau belum
function shutBid(isMineNow) {
  $('stage').classList.toggle('mine', isMineNow);
  $('bid').hidden = !me(table.view)?.lives;
}
const livesOf = ({ lives }, { rules }) => lives ? `<span class="lives" role="img" aria-label="${lives} ${lives === 1 ? 'life' : 'lives'}">${Array.from({ length: rules.lives }, (_, i) => `<i${i < lives ? ' class="on"' : ''}></i>`).join('')}</span>` : 'Out';
function castTurn(view) {
  const { seats, holder, last, said, startsIn, over, bout } = view, isOpen = !startsIn && !over, players = seats.filter(seat => seat.lives !== null);
  setCast(seats.map((seat, key) => ({ seat, key })).filter(({ seat }) => seat.lives !== null).map(({ seat, key }) => {
    const isHolder = isOpen && key === holder, isLatest = isOpen && last.kind === 'passed' && key === last.by, chat = chatOf(view, key);
    return actor(seat, key, {
      look: !seat.lives || seat.gone ? 'away' : caughtNow(view) && key === last.by ? 'away' : isHolder ? 'prey' : isLatest ? 'safe' : '', foot: seat.gone ? 'Left' : livesOf(seat, view),
      say: isHolder && !seat.you ? thinking(seat, key) : chat || (!isLatest ? '' : last.healed ? 'One life back' : `${shape(beastOf(last.price))}${safe(last.said)}`),
    });
  }));
  hearGhosts(view);
  $('status').innerHTML = `Question ${bout + 1}, ${players.filter(seat => seat.lives && !seat.gone).length} left`;
  setRows($('haul'), said.map((one, i) => ({ key: `${bout} ${i}`, look: one.price === 100 ? 'sold rare' : 'sold', html: `${shape(beastOf(one.price))}<b>${safe(one.said)}</b>` })).reverse());
}
const tickTurn = () => { if (!table.view.over && !isSnatching && prey !== null) markLate(performance.now() >= game.safeAt); };
async function sayTurn(typed) {
  if (!isMine(table.view)) {
    $('hint').textContent = 'Not yet. Keep it in there until it is behind you.';
    return;
  }
  const round = game, spot = game.round;
  checking = true;
  $('bid').classList.add('sent');
  const verdict = await askTable({ do: 'guess', game: game.number, round: spot, typed }).catch(failed => {
    console.warn('Guess not checked', failed);
    return { hint: 'Could not send that. Try again.', isLost: true };
  });
  $('bid').classList.remove('sent');
  if (game !== round) return;
  checking = false;
  const isUntouched = $('guess').value.trim() === typed;
  if (verdict.sale) {
    // Yang diketik sambil nunggu itu buat giliran berikutnya
    if (isUntouched) $('guess').value = '';
    saved.spotted[PRICES.indexOf(verdict.sale.price)]++;
    save();
  } else if (verdict.hint && table.view.round === spot) {
    $('hint').textContent = verdict.hint;
    // Langsung dikosongin, biar bisa langsung nyoba yang lain
    if (isUntouched && !verdict.isLost) $('guess').value = '';
    $('bid').classList.remove('shake');
    requestAnimationFrame(() => $('bid').classList.add('shake'));
  }
  if (!table.live) look();
}

// Aturan yang bisa dipilih host
const CHOICES = {
  cat: { label: 'Questions', say: id => CATS[id].name },
  lives: { label: 'Lives each', say: String },
  rare: { label: 'A Squatch answer', say: pick => pick === 'life' ? 'Wins a life' : 'Wins nothing' },
};
const HOW = 'Name something and the Squatch moves on to the next one. The rarer the answers, the sooner it grabs somebody.';
// Yang ngatur liat pilihannya sendiri langsung, yang lain nunggu kabar dari server
const planNow = () => table.plan ?? table.view.plan;
function setRule(name, step) {
  const { picks } = RULES[name], pick = picks[(picks.indexOf(planNow()[name]) + step + picks.length) % picks.length];
  table.plan = { ...planNow(), [name]: pick };
  paintRules(true);
  askTable({ do: 'plan', rules: table.plan }).catch(failed => console.warn('Rules not shown to the others', failed));
}
// Buat yang ga bisa ngatur, panahnya ga ada
function paintRules(canSet) {
  const plan = planNow();
  if (!$('picks').children.length) $('picks').innerHTML = Object.entries(CHOICES).map(([name, { label }]) =>
    `<div data-rule="${name}" role="group" aria-label="${label}"><small>${label}</small><button type="button" data-step="-1" aria-label="Previous"></button><b aria-live="polite"></b><button type="button" data-step="1" aria-label="Next"></button></div>`).join('');
  for (const tile of $('picks').children) {
    const { rule } = tile.dataset;
    tile.querySelector('b').textContent = CHOICES[rule].say(plan[rule]);
    for (const button of tile.querySelectorAll('button')) button.hidden = !canSet;
  }
}
async function arrive() {
  const round = game;
  clearInterval(pacer);
  const { reviews = [] } = await askTable({ do: 'review' }).catch(failed => {
    console.warn('No sample answers', failed);
    return {};
  });
  if (game !== round || !table) return;
  if (isRoom()) game.bouts = table.view.bouts.map((bout, i) => ({ ...bout, ...reviews[i] }));
  else reviews.forEach((review, i) => Object.assign(game.sales[i], review));
  game.record = '';
  showEnd();
  if (table.kind === 'room') lookIn(POLL_MS);
}
const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
// Yang bertahan paling atas, terus yang keluarnya paling belakangan
const byStanding = (a, b) => (a.seat.out < 0 ? -1 : b.seat.out < 0 ? 1 : b.seat.out - a.seat.out);
function turnsList(bouts) {
  const { seats } = table.view;
  return bouts.map(({ id, said, caught, samples = [], more }, i) => `<li style="animation-delay:${i * 70}ms"><details><summary>${shape(TAKEN)}<b>${safe(byId[id].q)}</b><b>${said.length}</b><span>${caught.length ? `Took ${safe(listed(caught.map(seat => nameOf(seats[seat]))))}` : 'Nobody was taken'}</span></summary><div>${
    said.length ? `<ol class="board">${said.map(one => `<li>${shape(beastOf(one.price))}<b>${safe(one.said)}</b><em>${one.price}</em><span>${safe(capital(nameOf(seats[one.seat])))}</span></li>`).join('')}</ol>` : ''}${samplesOf(samples)}${moreOf(more)}</div></details></li>`).join('');
}
function roomHeadline({ seats }) {
  const winner = seats.find(seat => seat.lives && seat.out < 0 && !seat.gone);
  return !winner ? 'It took everyone.' : winner.you ? 'You are the last one standing.' : `${winner.name} is the last one standing.`;
}
function dareHeadline({ seats }) {
  const [maker] = seats, mine = me({ seats });
  if (maker.you) return `You set the bar at ${maker.total}.`;
  if (mine.total === maker.total) return `A tie with ${maker.name} on ${mine.total}.`;
  return mine.total > maker.total ? `You beat ${maker.name}, ${mine.total} to ${maker.total}.` : `${maker.name} wins, ${maker.total} to ${mine.total}.`;
}
function paintRanks(view) {
  const isDare = view.kind === 'dare', tried = view.seats.length - 1;
  $('total').textContent = isDare ? dareHeadline(view) : roomHeadline(view);
  $('best').textContent = `${isDare && me(view) === view.seats[0] ? tried ? `${tried} ${tried === 1 ? 'friend' : 'friends'} took it on. ` : 'Nobody has tried it yet. ' : ''}Open a question to see what everyone said.`;
  const canRepeat = !isDare && view.seats.filter(seat => !seat.gone).length > 1;
  $('again').textContent = isDare ? shareWord() : canRepeat ? 'Play again' : 'Back to the room';
  $('dare').hidden = !canRepeat;
  $('dare').textContent = 'Back to the room';
  $('change').textContent = isDare ? 'Play unlimited' : 'Leave';
  if (!isDare) return paintPodium(view);
  const most = Math.max(...view.seats.map(seat => seat.total)), isFirst = seat => Boolean(most) && seat.total === most;
  setRows($('ranks'), view.seats.map((seat, key) => ({ seat, key })).sort((a, b) => b.seat.total - a.seat.total).map(({ seat, key }) => ({
    key, look: `${seat.you ? 'you' : ''}${isFirst(seat) ? ' first' : ''}`.trim(), html: `${shape(personOf(seat.hunter))}<b>${safe(seat.name)}</b><em>${seat.total ?? `On question ${seat.played + 1}`}</em>`,
  })));
  $('end').style.setProperty('--all', view.seats.length);
}
// Juaranya paling depan deket api, sisanya di belakang
function paintPodium(view) {
  const [first, ...rest] = view.seats.map((seat, key) => ({ seat, key })).filter(({ seat }) => seat.lives !== null).sort(byStanding);
  const spots = [{ x: 0, y: 1 }, ...rest.map((_, i) => rest.length === 1 ? { x: 0.75, y: -0.3 } : { x: 2 * i / (rest.length - 1) - 1, y: -0.6 })];
  calmDown();
  setCast([first, ...rest].map(({ seat, key }) => actor(seat, key, { say: chatOf(view, key), look: seat.out < 0 ? 'first' : 'lost', foot: seat.out < 0 ? 'Still here' : `Out ${ORDINALS[seat.out]}` })), 0, spots);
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
// Di iPhone keyboard ga ngecilin halaman, jadi tinggi yang beneran keliatan diukur sendiri
const TIGHT_BELOW = 520;
// --above: seberapa jauh iPhone ngegeser halamannya biar kotak ketiknya keliatan
function measureSeen() {
  document.documentElement.style.setProperty('--seen', `${visualViewport.height}px`);
  document.documentElement.style.setProperty('--above', `${visualViewport.offsetTop}px`);
  document.documentElement.classList.toggle('tight', visualViewport.height < TIGHT_BELOW);
}
for (const change of ['resize', 'scroll']) visualViewport.addEventListener(change, measureSeen);
measureSeen();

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
  orSpare(verdict.roast, beast).then(burnDrink);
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
$('cats').addEventListener('click', e => { if (catUnder(e)) startGame(catUnder(e), mode === 'blitz'); });
$('modes').addEventListener('click', e => {
  if (!e.target.dataset.mode) return;
  ({ mode } = e.target.dataset);
  paintModes();
});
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
  if (!typed || checking) return;
  if (isRoom()) sayTurn(typed);
  else if (game.blitz) shout(typed);
  else settle(typed);
});
// Mencet Submit di HP jangan sampe nutup keyboard kalo masih bakal ngetik lagi
$('guess').addEventListener('input', tellTyping);
$('bid').addEventListener('mousedown', e => { if ((game.blitz || isRoom()) && e.target !== $('guess')) e.preventDefault(); });
$('skip').addEventListener('click', () => {
  if (checking) return;
  if (game.blitz) startGame(game.cat, true);
  else settle('', true);
});
$('next').addEventListener('click', () => game.sales.length === ROUNDS ? finish() : openRound());
// Yang dibagiin cuma skornya, jawabannya ga ikut biar ga jadi spoiler. Di HP pake lembar share bawaan
const canShare = () => Boolean(navigator.share) && matchMedia('(pointer: coarse)').matches;
function copyResult() {
  return handOver(`Squatch Daily ${game.day}: ${totalOf(game.sales)} points\n${game.sales.map(sale => sale.price ? beastOf(sale.price).name : 'Nothing').join(', ')}${streakNow() > 1 ? `\n${inARow(streakNow())}` : ''}`, 'copied');
}
async function handOver(text, spot) {
  if (canShare()) {
    try { return await navigator.share({ text }); } catch (e) {
      if (e.name === 'AbortError') return;
      console.warn('Share blocked', e);
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    $(spot).textContent = 'Copied. Paste it to a friend.';
  } catch (e) {
    console.warn('Clipboard blocked', e);
    $(spot).textContent = text;
  }
}
for (const squad of document.querySelectorAll('.squad'))
  squad.addEventListener('click', e => {
    const picked = e.target.closest('button')?.dataset.hunter;
    if (!picked) return;
    saved.hunter = picked;
    save();
    paintSquads();
    squad.querySelector('[aria-pressed=true]').focus({ preventScroll: true });
  });
$('dress').addEventListener('click', () => $('closet').scrollIntoView({ block: 'center', behavior: Calm.matches ? 'auto' : 'smooth' }));
$('friends').addEventListener('click', () => { markHistory(); showDoor(); });
$('sign').addEventListener('submit', e => { e.preventDefault(); if (readNick()) DOORS[door].enter(); });
$('knock').addEventListener('submit', e => {
  e.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  if (code) openInvite(code);
});
$('begin').addEventListener('click', begin);
$('picks').addEventListener('click', e => { if (e.target.dataset.step) setRule(e.target.closest('[data-rule]').dataset.rule, Number(e.target.dataset.step)); });
$('talk').addEventListener('click', () => openChat($('chat').hidden));
$('hush').addEventListener('click', () => { openChat(false); $('talk').focus({ preventScroll: true }); });
$('shout').addEventListener('submit', e => { e.preventDefault(); sendLine(); });
$('mute').addEventListener('click', () => { saved.quiet = !saved.quiet; save(); paintQuiet(); recast(); });
paintQuiet();
$('invite').addEventListener('click', invite);
$('dare').addEventListener('click', () => table ? afterTable() : showDoor('dare'));
$('daily').addEventListener('click', startDaily);
$('later').addEventListener('click', startDaily);
$('again').addEventListener('click', () => isRoom() && !$('dare').hidden ? begin() : table ? afterTable() : game.day ? copyResult() : startGame(game.cat, game.blitz));
$('change').addEventListener('click', goHome);
addEventListener('popstate', () => { if (game.screen !== 'start') goHome(); });
// Keluar di tengah game butuh dua ketukan, biar ga kepencet
$('brand').addEventListener('click', () => {
  if (game.screen === 'end' || game.screen === 'lobby' || $('brand').className) {
    return goHome();
  }
  $('brand').textContent = table?.kind === 'room' ? 'Quit? They play on without you' : game.day || table ? 'Quit? The clock keeps going' : 'Tap again to quit';
  $('brand').className = 'sure';
  leaving = setTimeout(resetBrand, 3000);
});
// Halaman yang dibiarin kebuka semaleman harus nunjukin Daily yang baru
addEventListener('visibilitychange', () => {
  if (document.hidden) return table?.wire?.abort();
  if (game.screen === 'start') refreshDaily();
  else if (table?.asleep) look();
});
addEventListener('storage', e => {
  if (e.key !== 'odd-lot' || !e.newValue) return;
  readSaved();
  if (game.screen === 'play' && isBehind()) goHome();
  else if (game.screen === 'start') paintDaily();
});
// Enter yang ditahan jangan mencet tombol berkali-kali
addEventListener('keydown', e => { if (e.repeat && e.key === 'Enter') e.preventDefault(); });
// Halaman bisa ke-reload pas ada versi baru, jadi game yang lagi jalan dilanjutin
// Blitz yang belum abis masih nungguin jawaban, jadi ga bisa disimpen
window.claude?.hot?.snapshot(() => game.blitz && game.screen === 'play' ? null : game);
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
$('friends').hidden = !ON_SITE;
if (ON_SITE && invited()) openInvite(invited());
