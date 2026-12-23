// Gerakan mati kalo HP-nya minta, atau pemain mencet tombol Stop motion
const Calm = { query: matchMedia('(prefers-reduced-motion: reduce)'), still: false, get matches() { return this.still || this.query.matches; } };

// Gambar dipecah jadi titik cetak (halftone), dikasih cahaya biar timbul, terus titiknya terbang ke gambar berikutnya.
// Posisi dihitung di sini, WebGL cuma ngegambar titiknya biar tetep mulus.
const Dots = (() => {
  const canvas = document.getElementById('dots'), art = document.getElementById('art');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false });
  if (!gl) {
    const still = () => {};
    return { show: still, write: still, load: still, rebase: still, burst: still, tense: still, colors: still, flood: color => { document.body.style.backgroundColor = color; } };
  }

  const COUNT = 10000, FIELDS = 6;
  const x = new Float32Array(COUNT), y = new Float32Array(COUNT), vx = new Float32Array(COUNT), vy = new Float32Array(COUNT);
  const tx = new Float32Array(COUNT), ty = new Float32Array(COUNT), size = new Float32Array(COUNT), goal = new Float32Array(COUNT);
  const depth = new Float32Array(COUNT), pull = new Float32Array(COUNT), wait = new Float32Array(COUNT);
  const tint = new Float32Array(COUNT * 3), aim = new Float32Array(COUNT * 3), points = new Float32Array(COUNT * FIELDS);
  const swayX = new Float32Array(COUNT), swayY = new Float32Array(COUNT);
  const mouse = { x: -999, y: -999, tiltX: 0, tiltY: 0, clickX: 0, clickY: 0 };
  const images = {};
  let width = 0, height = 0, spare = 0, tall = 0, ratio = 1, now = 0, tension = 0, ticket = 0, redraw = null, wipe = null;
  let gait = null, arrived = 0, slide = 0, frameBox = { left: 0, top: 0, width: 1, height: 1 };
  let palette = { ink: '#14110f', accent: '#ff2a1a', dark: false, backing: null };

  function build(vertex, fragment) {
    const program = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(kind);
      gl.shaderSource(shader, 'precision highp float;' + source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    return program;
  }
  let dotProgram, wipeProgram, pointBuffer, screenBuffer, anchorY = 0;
  function setup() {
    dotProgram = build(
      'attribute vec2 spot; attribute float size; attribute vec3 color; uniform vec3 view; uniform vec4 under; varying vec3 ink; varying float wide;' +
      'void main() { gl_Position = vec4(spot / view.xy * vec2(2, -2) + vec2(-1, 1), 0, 1); wide = (size + under.a) * view.z + 1.0; gl_PointSize = wide; ink = under.a > 0.0 ? under.rgb : color; }',
      'varying vec3 ink; varying float wide;' +
      'void main() { float far = length(gl_PointCoord - 0.5) * wide; float a = clamp((wide - 1.0) * 0.5 - far + 0.5, 0.0, 1.0); gl_FragColor = vec4(ink * a, a); }');
    wipeProgram = build(
      'attribute vec2 spot; void main() { gl_Position = vec4(spot, 0, 1); }',
      'uniform vec3 view; uniform vec3 color; uniform vec3 wave;' +
      'void main() { vec2 p = vec2(gl_FragCoord.x, view.y * view.z - gl_FragCoord.y) / view.z; vec2 cell = floor(p / 22.0) + 0.5;' +
      'float r = clamp((wave.z - distance(cell * 22.0, wave.xy)) / 260.0, 0.0, 1.0) * 16.5;' +
      'float a = clamp(r - distance(p, cell * 22.0) + 0.5, 0.0, 1.0) * step(0.1, r); gl_FragColor = vec4(color * a, a); }');
    pointBuffer = gl.createBuffer(); screenBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, screenBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  setup();

  // Cara gerak tiap gambar. u dan v posisi titik di gambar (0 sampai 1), t waktu, hasilnya geseran dalam ukuran gambar.
  const GAITS = {
    squatch: (u, v, t) => [v > 0.55 ? Math.sin(t * 3) * (v - 0.55) * (u < 0.5 ? 0.16 : -0.16) : Math.sin(t * 3) * (0.55 - v) * 0.05, -Math.abs(Math.cos(t * 3)) * 0.014],
    narwhal: (u, v, t) => [Math.sin(t * 0.8) * 0.02, Math.sin(t * 2.4 + u * 4.5) * 0.034],
    pigeon: (u, v, t) => [v < 0.42 ? Math.max(0, Math.sin(t * 5)) * (0.42 - v) * 0.16 : 0, v < 0.42 ? Math.sin(t * 5) * (0.42 - v) * 0.05 : 0],
    owl: (u, v, t) => [v < 0.5 ? Math.sin(t * 1.3) * (0.5 - v) * 0.2 : 0, v < 0.5 ? (u - 0.5) * (0.5 - v) * Math.sin(t * 1.3) * 0.4 : 0],
    fox: (u, v, t) => [Math.sin(t * 1.7) * (1 - v) * 0.045, v < 0.35 ? Math.max(0, Math.sin(t * 4)) * (u - 0.5) * (0.35 - v) * 0.3 : 0],
    leopard: (u, v, t) => [(u - 0.5) * Math.sin(t * 1.5) * 0.035, (v - 0.5) * Math.sin(t * 1.5) * 0.045],
    trees: (u, v, t) => [Math.sin(t * 1.4 + u * 5) * (1 - v) * (1 - v) * 0.07, 0],
    football: (u, v, t) => [0, 0.05 - Math.abs(Math.sin(t * 2.6)) * 0.1],
    vinyl: (u, v, t) => { const c = Math.cos(t) - 1, s = Math.sin(t); return [(u - 0.5) * c - (v - 0.5) * s, (u - 0.5) * s + (v - 0.5) * c]; },
    ship: (u, v, t) => [(0.6 - v) * Math.sin(t * 1.5) * 0.09, (u - 0.5) * Math.sin(t * 1.5) * 0.09],
    dragon: (u, v, t) => [0, Math.sin(t * 2 + u * 6) * 0.025],
  };

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const limit = value => Math.min(1, Math.max(0, value));

  function resize() {
    ratio = Math.min(devicePixelRatio, 2);
    width = innerWidth; height = innerHeight;
    // Kanvasnya dilebihin atas bawah, jadi pas scroll kenceng pinggirnya ga keliatan kepotong
    spare = Math.round(height * 0.25); tall = height + spare * 2;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(tall * ratio);
    canvas.style.width = width + 'px'; canvas.style.height = tall + 'px';
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function load(name) {
    images[name] ??= new Promise((done, fail) => {
      const image = new Image();
      image.onload = () => done(image);
      image.onerror = () => { delete images[name]; fail(new Error('Missing image ' + name)); };
      image.src = `img/${name}.svg`;
    });
    return images[name];
  }

  // Blur kotak dua arah, dipake buat bikin peta tinggi dari siluet
  function blur(field, w, h, radius) {
    for (const [lines, length, along, across] of [[h, w, 1, w], [w, h, w, 1]]) {
      const line = new Float32Array(length);
      for (let row = 0; row < lines; row++) {
        const at = i => (i < 0 || i >= length ? 0 : line[i]);
        for (let i = 0; i < length; i++) line[i] = field[row * across + i * along];
        let sum = 0;
        for (let i = -radius; i < radius; i++) sum += at(i);
        for (let i = 0; i < length; i++) {
          sum += at(i + radius);
          field[row * across + i * along] = sum / (radius * 2 + 1);
          sum -= at(i - radius);
        }
      }
    }
  }

  function sample(box, paint, realColor) {
    const step = Math.max(3.6, Math.sqrt(box.width * box.height / 9200));
    const w = Math.floor(box.width / step * 2), h = Math.floor(box.height / step * 2);
    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    const brush = small.getContext('2d', { willReadFrequently: true });
    brush.imageSmoothingQuality = 'high';
    paint(brush, w, h);
    const pixels = brush.getImageData(0, 0, w, h).data;
    const relief = Float32Array.from({ length: w * h }, (_, i) => pixels[i * 4 + 3] / 255);
    const radius = Math.max(2, Math.round(Math.min(w, h) * 0.035));
    for (let pass = 0; pass < 3; pass++) blur(relief, w, h, radius);

    const ink = rgb(palette.ink), accent = rgb(palette.accent), found = [];
    for (let row = 0; row * 0.866 * 2 < h - 2; row++) for (let col = 0; col * 2 < w - 2; col++) {
      const px = Math.floor(col * 2 + (row % 2) + 1), py = Math.floor(row * 0.866 * 2 + 1), at = py * w + px;
      if (px > w - 2 || pixels[at * 4 + 3] < 110) continue;
      const [r, g, b] = pixels.subarray(at * 4, at * 4 + 3);
      const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      const slopeX = (relief[at - 1] - relief[at + 1]) * radius * 2.6, slopeY = (relief[at - w] - relief[at + w]) * radius * 2.6;
      const lit = limit(0.5 + ((slopeX * -0.5 + slopeY * -0.65 + 0.57) / Math.hypot(slopeX, slopeY, 1) - 0.57) * 0.85);
      const red = r > 150 && r - Math.max(g, b) > 90, white = light > 0.72 && !red;
      let cover = red ? 0.9 : white ? 0.35 + lit * 0.75 : (1 - light) * (palette.dark ? 0.25 + lit * 1.1 : 1.3 - lit * 0.95);
      if (realColor) cover = 0.55 + lit * 0.5;
      if (cover < 0.05) continue;
      found.push({
        x: box.left + (col + (row % 2) / 2 + 0.5) * step, y: box.top + (row * 0.866 + 0.5) * step,
        size: step * 1.12 * Math.sqrt(Math.min(1, cover)), depth: relief[at],
        color: realColor ? [r / 255, g / 255, b / 255] : red ? accent : white ? [1, 0.98, 0.94] : ink,
      });
    }
    return found;
  }

  // Geseran yang lagi keliatan dimasukin ke posisi asli, biar titiknya ga loncat pas tempat gambarnya pindah
  function rebase() {
    for (let i = 0; i < COUNT; i++) { x[i] += swayX[i]; y[i] += swayY[i] + slide; ty[i] += slide; }
    swayX.fill(0); swayY.fill(0);
    slide = 0; gait = null; anchorY = art.getBoundingClientRect().top;
  }

  // Titik kiri ngisi kiri, kanan ngisi kanan (plus acak dikit), jadi gambarnya ngalir bukan semrawut
  function send(found, power, step = null) {
    const from = Array.from({ length: COUNT }, (_, i) => [i, x[i] + Math.random() * width * 0.22]).sort((a, b) => a[1] - b[1]);
    const to = found.map(spot => [spot, spot.x + Math.random() * width * 0.1]).sort((a, b) => a[1] - b[1]);
    rebase();
    const box = art.getBoundingClientRect(), midX = box.left + box.width / 2, midY = box.top + box.height / 2;
    let used = -1;
    frameBox = box; gait = step; arrived = now + 700;
    from.forEach(([i], place) => {
      const slot = Math.floor(place * to.length / COUNT), spot = to[slot][0];
      tx[i] = spot.x; ty[i] = spot.y; depth[i] = spot.depth;
      goal[i] = slot === used ? 0 : spot.size;
      used = slot;
      aim.set(spot.color, i * 3);
      pull[i] = 0.02 + Math.random() * 0.045;
      const angle = Math.atan2(y[i] - midY, x[i] - midX), kick = power * (0.25 + Math.random());
      vx[i] += (Math.cos(angle) - Math.sin(angle)) * kick;
      vy[i] += (Math.sin(angle) + Math.cos(angle)) * kick;
      wait[i] = now + Math.random() * 180 + power * 6;
      if (Calm.matches) { x[i] = tx[i]; y[i] = ty[i]; size[i] = goal[i]; vx[i] = vy[i] = 0; tint.set(spot.color, i * 3); }
    });
    if (Calm.matches) draw();
  }

  async function show(name, power = 8) {
    const mine = ++ticket;
    redraw = () => show(name, 0);
    const image = await load(name).catch(e => console.warn(e.message));
    if (!image) return;
    if (mine !== ticket) return;
    send(sample(art.getBoundingClientRect(), (brush, w, h) => {
      const fit = Math.min(w / image.width, h / image.height) * 0.96;
      brush.drawImage(image, (w - image.width * fit) / 2, (h - image.height * fit) / 2, image.width * fit, image.height * fit);
    }, name.startsWith('flag-')), power, GAITS[name]);
  }

  function write(text, power = 12) {
    ticket++;
    redraw = () => write(text, 0);
    send(sample(art.getBoundingClientRect(), (brush, w, h) => {
      brush.font = '100px "Dela Gothic One", Impact, sans-serif';
      brush.font = `${100 * Math.min(w * 0.94 / brush.measureText(text).width, h / 110)}px "Dela Gothic One", Impact, sans-serif`;
      brush.textAlign = 'center'; brush.textBaseline = 'middle';
      brush.fillStyle = '#111';
      brush.fillText(text, w / 2, h / 2);
    }), power);
  }

  function burst(power) {
    if (Calm.matches) return;
    const box = art.getBoundingClientRect(), midX = box.left + box.width / 2, midY = box.top + box.height / 2;
    for (let i = 0; i < COUNT; i++) {
      const angle = Math.atan2(y[i] - midY, x[i] - midX) + Math.random() - 0.5, kick = power * Math.random();
      vx[i] += Math.cos(angle) * kick; vy[i] += Math.sin(angle) * kick;
    }
  }

  // Warna latar baru nyebar sebagai titik dari tempat yang diklik
  function flood(color) {
    if (wipe) document.body.style.backgroundColor = wipe.color;
    wipe = null;
    if (Calm.matches || document.hidden || !now) { document.body.style.backgroundColor = color; return; }
    wipe = { color, start: now, x: mouse.clickX || width / 2, y: mouse.clickY || height / 2 };
  }

  function draw() {
    if (gl.isContextLost()) return;
    // Kanvas ikut kegeser bareng halaman, terus dibalikin pas digambar ulang. Jadi titiknya ga pernah telat dari teksnya.
    canvas.style.transform = `translateY(${scrollY - spare}px)`;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (wipe) {
      const reach = Math.hypot(width, tall) + 280, age = (now - wipe.start) / 900;
      gl.useProgram(wipeProgram);
      gl.bindBuffer(gl.ARRAY_BUFFER, screenBuffer);
      const corner = gl.getAttribLocation(wipeProgram, 'spot');
      gl.enableVertexAttribArray(corner);
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
      gl.uniform3f(gl.getUniformLocation(wipeProgram, 'view'), width, tall, ratio);
      gl.uniform3f(gl.getUniformLocation(wipeProgram, 'color'), ...rgb(wipe.color));
      gl.uniform3f(gl.getUniformLocation(wipeProgram, 'wave'), wipe.x, wipe.y + spare, age * reach);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (age >= 1) { document.body.style.backgroundColor = wipe.color; wipe = null; }
    }
    // Pas halaman discroll, titiknya ikut geser bareng tempat gambarnya
    slide = art.getBoundingClientRect().top - anchorY;
    let used = 0;
    for (let i = 0; i < COUNT; i++) {
      if (size[i] < 0.3) continue;
      points[used++] = x[i] + swayX[i] + depth[i] * mouse.tiltX;
      points[used++] = y[i] + swayY[i] + slide + spare + depth[i] * mouse.tiltY;
      points[used++] = size[i];
      for (let c = 0; c < 3; c++) points[used++] = tint[i * 3 + c];
    }
    gl.useProgram(dotProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, points.subarray(0, used), gl.DYNAMIC_DRAW);
    [['spot', 2, 0], ['size', 1, 8], ['color', 3, 12]].forEach(([name, parts, offset]) => {
      const slot = gl.getAttribLocation(dotProgram, name);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, parts, gl.FLOAT, false, FIELDS * 4, offset);
    });
    gl.uniform3f(gl.getUniformLocation(dotProgram, 'view'), width, tall, ratio);
    const under = gl.getUniformLocation(dotProgram, 'under');
    // Alas sewarna latar, biar judul di belakang ga tembus lewat sela titik
    if (palette.backing) {
      gl.uniform4f(under, ...rgb(palette.backing), 7);
      gl.drawArrays(gl.POINTS, 0, used / FIELDS);
    }
    gl.uniform4f(under, 0, 0, 0, 0);
    gl.drawArrays(gl.POINTS, 0, used / FIELDS);
  }

  function walk() {
    const strength = limit((now - arrived) / 900), side = Math.min(frameBox.width, frameBox.height);
    if (!gait || !strength) return;
    const midX = frameBox.left + frameBox.width / 2, midY = frameBox.top + frameBox.height / 2;
    for (let i = 0; i < COUNT; i++) {
      const [dx, dy] = gait((tx[i] - midX) / side + 0.5, (ty[i] - midY) / side + 0.5, (now - arrived) / 1000);
      swayX[i] = dx * side * strength; swayY[i] = dy * side * strength;
    }
  }

  function move(pace) {
    const drag = Math.pow(0.85, pace), ease = Math.min(1, 0.13 * pace);
    for (let i = 0; i < COUNT; i++) {
      if (now > wait[i]) { vx[i] += (tx[i] - x[i]) * pull[i] * pace; vy[i] += (ty[i] - y[i]) * pull[i] * pace; }
      const dx = x[i] - mouse.x, dy = y[i] + slide - mouse.y, near = dx * dx + dy * dy;
      if (near < 6400) { const push = (1 - near / 6400) * 2.4 * pace / (Math.sqrt(near) + 1); vx[i] += dx * push; vy[i] += dy * push; }
      if (tension) { vx[i] += (Math.random() - 0.5) * tension; vy[i] += (Math.random() - 0.5) * tension; }
      vx[i] *= drag; vy[i] *= drag;
      x[i] += vx[i] * pace; y[i] += vy[i] * pace;
      size[i] += (goal[i] * (1 + 0.07 * Math.sin(tx[i] * 0.016 + ty[i] * 0.012 - now * 0.0022)) - size[i]) * ease;
      for (let c = i * 3; c < i * 3 + 3; c++) tint[c] += (aim[c] - tint[c]) * ease;
    }
  }

  function frame(time) {
    const pace = Math.min(3, (time - now) / 16.7);
    now = time;
    if (!Calm.matches) {
      const box = art.getBoundingClientRect(), idle = mouse.x < 0;
      const aimX = idle ? Math.sin(now * 0.0009) * 14 : (mouse.x - box.left - box.width / 2) * -0.04;
      const aimY = idle ? Math.cos(now * 0.0007) * 8 : (mouse.y - box.top - box.height / 2) * -0.04;
      mouse.tiltX += (aimX - mouse.tiltX) * 0.06; mouse.tiltY += (aimY - mouse.tiltY) * 0.06;
      move(pace);
      walk();
      draw();
    }
    requestAnimationFrame(frame);
  }

  resize();
  for (let i = 0; i < COUNT; i++) { x[i] = Math.random() * width; y[i] = Math.random() * height; }
  let settle = 0;
  const refit = () => { clearTimeout(settle); settle = setTimeout(() => { resize(); redraw?.(); }, 120); };
  new ResizeObserver(refit).observe(art);
  addEventListener('resize', refit);
  addEventListener('scroll', () => { if (Calm.matches) draw(); }, { passive: true });
  // HP suka matiin WebGL pas aplikasinya di belakang, jadi dinyalain lagi begitu balik
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); });
  canvas.addEventListener('webglcontextrestored', () => { setup(); refit(); });
  addEventListener('pointerdown', e => { mouse.clickX = e.clientX; mouse.clickY = e.clientY; }, true);
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { mouse.x = e.clientX; mouse.y = e.clientY; } });
  document.documentElement.addEventListener('pointerleave', () => { mouse.x = mouse.y = -999; });
  requestAnimationFrame(frame);
  return { show, write, load, rebase, burst, flood, tense: amount => { tension = amount; }, colors: next => { palette = next; } };
})();
