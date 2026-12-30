// Gerakan mati kalo HP-nya minta, atau pemain mencet tombol Stop motion
const Calm = { query: matchMedia('(prefers-reduced-motion: reduce)'), still: false, get matches() { return this.still || this.query.matches; } };

// Gambar dipecah jadi titik cetak (halftone) kayak papan lampu: tiap titik diem di tempatnya, yang berubah cuma ukuran sama warnanya.
// Abis gambarnya jadi, satu kilau lewat kayak foil kena lampu, terus semuanya diem biar pemain ga pusing.
const Dots = (() => {
  const canvas = document.getElementById('dots'), art = document.getElementById('art');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: false });
  if (!gl) {
    const still = () => {};
    return { show: still, write: still, load: still, clear: still, colors: still, stamp: target => target.classList.add('flat'), flood: color => { document.body.style.backgroundColor = color; } };
  }

  // Gambarnya jadi dari kiri atas ke kanan bawah: SPREAD jarak titik pertama sama terakhir, GROW lama satu titik berubah
  const FIELDS = 6, SPREAD = 260, GROW = 260, FLOOD = 700;
  // Kilaunya jalan miring dari kiri atas, mulai pas gambarnya udah hampir jadi
  const GLINT_AT = 420, GLINT = 900, FULL = GLINT_AT + GLINT;
  const MOST_DOTS = 15000;
  const images = {}, click = { x: 0, y: 0 };
  let dots = [], points = new Float32Array(0), wave = 1;
  let width = 0, height = 0, spare = 0, tall = 0, ratio = 1, now = 0, ticket = 0, redraw = null, wipe = null, started = 0, drawnAt = '';
  let palette = { ink: '#ffc9b6', accent: '#ff7a45', dark: true, backing: null };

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
      'attribute vec2 spot; attribute float size; attribute vec3 color; uniform vec3 view; uniform vec4 under; uniform vec3 glint; varying vec3 ink; varying float wide;' +
      'void main() { gl_Position = vec4(spot / view.xy * vec2(2, -2) + vec2(-1, 1), 0, 1); wide = (size + under.a) * view.z + 1.0; gl_PointSize = wide; float shine = glint.z * (1.0 - smoothstep(0.0, glint.y, abs(spot.x + spot.y * 0.5 - glint.x)));' +
      'ink = under.a > 0.0 ? under.rgb : mix(color, vec3(1.0, 0.98, 0.94), shine * 0.85); }',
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

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const limit = value => Math.min(1, Math.max(0, value));

  function resize() {
    ratio = Math.min(devicePixelRatio, 2);
    width = innerWidth; height = innerHeight;
    // Kanvasnya dilebihin atas bawah, jadi pas scroll kenceng pinggirnya ga keliatan kepotong
    spare = Math.round(height * 0.25); tall = height + spare * 2;
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(tall * ratio);
    drawnAt = '';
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

  // Sisi yang kena cahaya lebih putih, sisi gelapnya lebih pekat
  const foil = (ink, white, lit) => ink.map((part, c) => lit > 0.6 ? part + (white[c] - part) * (lit - 0.6) * 1.1 : part * (0.72 + lit * 0.466));

  function sample(box, paint, realColor, glow) {
    const step = Math.max(3.6, Math.sqrt(box.width * box.height / MOST_DOTS));
    const w = Math.floor(box.width / step * 2), h = Math.floor(box.height / step * 2);
    // Tempat gambarnya lagi disembunyiin
    if (!w || !h) return [];
    const small = document.createElement('canvas');
    small.width = w; small.height = h;
    const brush = small.getContext('2d', { willReadFrequently: true });
    brush.imageSmoothingQuality = 'high';
    paint(brush, w, h);
    const pixels = brush.getImageData(0, 0, w, h).data;
    const relief = Float32Array.from({ length: w * h }, (_, i) => pixels[i * 4 + 3] / 255);
    const radius = Math.max(2, Math.round(Math.min(w, h) * 0.035));
    for (let pass = 0; pass < 3; pass++) blur(relief, w, h, radius);

    const ink = rgb(palette.ink), accent = rgb(palette.accent), white = [1, 0.98, 0.94], found = [];
    for (let row = 0; row * 0.866 * 2 < h - 2; row++) for (let col = 0; col * 2 < w - 2; col++) {
      const px = Math.floor(col * 2 + (row % 2) + 1), py = Math.floor(row * 0.866 * 2 + 1), at = py * w + px;
      if (px > w - 2) continue;
      // Titik di pinggir gambar dikecilin sesuai bagian yang ketutup, jadi garisnya ga gerigi
      const inside = (pixels[at * 4 + 3] + pixels[at * 4 - 1] + pixels[(at - w) * 4 + 3] + pixels[(at - w) * 4 - 1]) / 1020;
      if (inside < 0.2 || pixels[at * 4 + 3] < 40) continue;
      const [r, g, b] = pixels.subarray(at * 4, at * 4 + 3);
      const light = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
      const slopeX = (relief[at - 1] - relief[at + 1]) * radius * 2.6, slopeY = (relief[at - w] - relief[at + w]) * radius * 2.6;
      const lit = limit(0.5 + ((slopeX * -0.5 + slopeY * -0.65 + 0.57) / Math.hypot(slopeX, slopeY, 1) - 0.57) * 0.85);
      const red = r > 150 && r - Math.max(g, b) > 90, bright = light > (palette.dark ? 0.62 : 0.72) && !red;
      let cover = red ? 0.9 : bright ? 0.35 + lit * 0.75 : palette.dark ? (1 - light) ** 1.7 * (0.2 + lit * 1.2) : (1 - light) * (1.3 - lit * 0.95);
      if (realColor) cover = 0.55 + lit * 0.5;
      if (cover < 0.05) continue;
      cover = Math.min(1, cover) * inside;
      found.push({
        x: box.left + (col + (row % 2) / 2 + 0.5) * step, y: box.top + (row * 0.866 + 0.5) * step,
        size: step * 1.12 * Math.sqrt(cover),
        color: realColor ? [r / 255, g / 255, b / 255] : red ? accent : bright ? glow ?? white : palette.dark ? foil(ink, white, lit) : ink,
      });
    }
    return found;
  }

  // Titik yang tempatnya sama tinggal ganti ukuran dan warna, yang ga kepake lagi ngecil sampe ilang
  function send(found) {
    const box = art.getBoundingClientRect(), slide = box.top - anchorY, places = new Map();
    for (const dot of dots) {
      settleDot(dot, now - started);
      if (dot.size < 0.3) continue;
      dot.y += slide;
      places.set(`${Math.round(dot.x)} ${Math.round(dot.y)}`, dot);
    }
    const next = found.map(spot => {
      const place = `${Math.round(spot.x)} ${Math.round(spot.y)}`, old = places.get(place);
      places.delete(place);
      return { x: spot.x, y: spot.y, before: old ? old.size : 0, size: 0, goal: spot.size, from: old ? old.color : spot.color, color: [...spot.color], to: spot.color };
    });
    for (const old of places.values()) next.push({ x: old.x, y: old.y, before: old.size, size: old.size, goal: 0, from: old.color, color: [...old.color], to: old.color });
    for (const dot of next) dot.wait = limit(((dot.x - box.left) / box.width + (dot.y - box.top) / box.height) / 2) * SPREAD;
    dots = next; points = new Float32Array(dots.length * FIELDS);
    anchorY = box.top; started = now; wave = 0;
    if (Calm.matches) draw();
  }

  // Gambarnya pindah ke bagian lain, jadi titik di tempat lama dibuang
  function clear() { dots = []; anchorY = art.getBoundingClientRect().top; drawnAt = ''; }

  function settleDot(dot, age) {
    const part = Calm.matches ? 1 : limit((age - dot.wait) / GROW), done = part * part * (3 - 2 * part);
    dot.size = dot.before + (dot.goal - dot.before) * done;
    for (let c = 0; c < 3; c++) dot.color[c] = dot.from[c] + (dot.to[c] - dot.from[c]) * done;
  }

  async function show(name) {
    const mine = ++ticket;
    redraw = () => show(name);
    const image = await load(name).catch(e => console.warn(e.message));
    if (!image) return;
    if (mine !== ticket) return;
    send(sample(art.getBoundingClientRect(), (brush, w, h) => {
      const fit = Math.min(w / image.width, h / image.height) * 0.96;
      brush.drawImage(image, (w - image.width * fit) / 2, (h - image.height * fit) / 2, image.width * fit, image.height * fit);
    }, name.startsWith('flag-'), name === 'squatch' ? rgb(palette.accent) : null));
  }

  function write(text) {
    ticket++;
    redraw = () => write(text);
    send(sample(art.getBoundingClientRect(), (brush, w, h) => {
      brush.font = '100px Limelight, Georgia, serif';
      brush.font = `${100 * Math.min(w * 0.94 / brush.measureText(text).width, h / 110)}px Limelight, Georgia, serif`;
      brush.textAlign = 'center'; brush.textBaseline = 'middle';
      brush.fillStyle = '#111';
      brush.fillText(text, w / 2, h / 2);
    }));
  }

  // Dicetak sekali ke kanvas lain. Buat gambar yang digerakin CSS, jadi titiknya ga usah diitung ulang tiap gerak.
  // under: warna alas di balik titiknya, biar yang di belakang ga tembus
  async function stamp(target, name, under) {
    const wide = target.clientWidth, high = target.clientHeight, image = await load(name).catch(e => console.warn(e.message));
    if (!image || !wide || !high) return;
    target.width = Math.round(wide * ratio); target.height = Math.round(high * ratio);
    const pen = target.getContext('2d'), fit = Math.max(wide / image.width, high / image.height), w = image.width * fit / wide, h = image.height * fit / high;
    // Gambarnya menuhin tempatnya, kelebihannya kepotong di atas dan samping
    const fill = (brush, across, down) => brush.drawImage(image, across * (1 - w) / 2, down * (1 - h), across * w, down * h);
    pen.scale(ratio, ratio);
    if (under) {
      fill(pen, wide, high);
      pen.globalCompositeOperation = 'source-in';
      pen.fillStyle = under;
      pen.fillRect(0, 0, wide, high);
      pen.globalCompositeOperation = 'source-over';
    }
    for (const { x, y, size, color } of sample({ left: 0, top: 0, width: wide, height: high }, fill, false, name === 'squatch' ? rgb(palette.accent) : null)) {
      pen.fillStyle = `rgb(${color.map(part => Math.round(part * 255)).join(' ')})`;
      pen.beginPath();
      pen.arc(x, y, size / 2, 0, 2 * Math.PI);
      pen.fill();
    }
  }

  // Warna latar baru nyebar sebagai titik dari tempat yang diklik
  function flood(color) {
    if (wipe) document.body.style.backgroundColor = wipe.color;
    wipe = null;
    if (Calm.matches || document.hidden || !now) { document.body.style.backgroundColor = color; return; }
    wipe = { color, start: now, x: click.x || width / 2, y: click.y || height / 2 };
  }

  function draw() {
    if (gl.isContextLost()) return;
    // Kanvas ikut kegeser bareng halaman, terus dibalikin pas digambar ulang. Jadi titiknya ga pernah telat dari teksnya.
    canvas.style.transform = `translateY(${scrollY - spare}px)`;
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (wipe) {
      const reach = Math.hypot(width, tall) + 280, age = (now - wipe.start) / FLOOD;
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
    const box = art.getBoundingClientRect(), slide = box.top - anchorY, age = now - started;
    let used = 0;
    for (const dot of dots) {
      if (wave < 1) settleDot(dot, age);
      if (dot.size < 0.3) continue;
      points[used++] = dot.x; points[used++] = dot.y + slide + spare; points[used++] = dot.size;
      for (let c = 0; c < 3; c++) points[used++] = dot.color[c];
    }
    wave = Calm.matches ? 1 : limit(age / FULL);
    gl.useProgram(dotProgram);
    gl.bindBuffer(gl.ARRAY_BUFFER, pointBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, points.subarray(0, used), gl.DYNAMIC_DRAW);
    [['spot', 2, 0], ['size', 1, 8], ['color', 3, 12]].forEach(([name, parts, offset]) => {
      const slot = gl.getAttribLocation(dotProgram, name);
      gl.enableVertexAttribArray(slot);
      gl.vertexAttribPointer(slot, parts, gl.FLOAT, false, FIELDS * 4, offset);
    });
    gl.uniform3f(gl.getUniformLocation(dotProgram, 'view'), width, tall, ratio);
    const band = box.width * 0.16, from = box.left + (box.top + spare) * 0.5 - band;
    const reach = box.width + box.height * 0.5 + band * 2, shine = Calm.matches || age < GLINT_AT || wave === 1 ? 0 : 1;
    gl.uniform3f(gl.getUniformLocation(dotProgram, 'glint'), from + reach * (age - GLINT_AT) / GLINT, band, shine);
    const under = gl.getUniformLocation(dotProgram, 'under');
    // Alas sewarna latar, biar judul di belakang ga tembus lewat sela titik
    if (palette.backing) {
      gl.uniform4f(under, ...rgb(palette.backing), 7);
      gl.drawArrays(gl.POINTS, 0, used / FIELDS);
    }
    gl.uniform4f(under, 0, 0, 0, 0);
    gl.drawArrays(gl.POINTS, 0, used / FIELDS);
  }

  // Kalo ga ada yang berubah ya ga usah digambar ulang, jadi baterainya irit
  function frame(time) {
    now = time;
    const place = `${scrollY} ${art.getBoundingClientRect().top}`;
    if (wave < 1 || wipe || place !== drawnAt) { const last = wipe; draw(); drawnAt = last ? '' : place; }
    requestAnimationFrame(frame);
  }

  resize();
  let settle = 0;
  const refit = () => { clearTimeout(settle); settle = setTimeout(() => { resize(); redraw?.(); }, 120); };
  new ResizeObserver(refit).observe(art);
  addEventListener('resize', refit);
  // HP suka matiin WebGL pas aplikasinya di belakang, jadi dinyalain lagi begitu balik
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); });
  canvas.addEventListener('webglcontextrestored', () => { setup(); refit(); });
  addEventListener('pointerdown', e => { click.x = e.clientX; click.y = e.clientY; }, true);
  requestAnimationFrame(frame);
  return { show, write, stamp, load, clear, flood, colors: next => { palette = next; } };
})();
