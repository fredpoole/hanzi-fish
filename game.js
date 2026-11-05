(() => {
'use strict';
const $ = id => document.getElementById(id);
const canvas = $('c');
const ctx = canvas.getContext('2d');

// ---------- helpers ----------
const rand = (a, b) => a + Math.random() * (b - a);
const pick = a => a[Math.floor(Math.random() * a.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function fmtTime(sec) { sec = Math.round(sec); return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }
const CJK_FONT = '"KaiTi","STKaiti","PingFang SC","Microsoft YaHei","Noto Sans SC",serif';

// ---------- canvas sizing ----------
let W = 0, H = 0, TOP = 160;
const SAND = 50;
let weeds = [];
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  W = innerWidth; H = innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  weeds = [];
  for (let x = 20; x < W; x += rand(60, 140)) weeds.push({ x, h: rand(50, 140), ph: rand(0, 6), c: pick(['#1f8a5b', '#2aa36b', '#17734b']) });
  measureTop();
}
function measureTop() {
  const hud = $('hud');
  if (!hud.classList.contains('hidden')) TOP = hud.getBoundingClientRect().bottom + 6;
}
addEventListener('resize', resize);

// ---------- settings ----------
const settings = { set: 'Animals', mode: 'read', name: '', pinyin: true, speak: true, sfx: true, custom: '' };
try { Object.assign(settings, JSON.parse(localStorage.getItem('hanziFishSettings') || '{}')); } catch (e) {}
function saveSettings() { try { localStorage.setItem('hanziFishSettings', JSON.stringify(settings)); } catch (e) {} }

const sel = $('wordSet');
Object.keys(VOCAB).forEach(k => sel.add(new Option(`${k} (${VOCAB[k].length} words)`, k)));
sel.add(new Option('All lists mixed', '__all'));
sel.add(new Option('My own list…', '__custom'));
if (![...sel.options].some(o => o.value === settings.set)) settings.set = Object.keys(VOCAB)[0];
sel.value = settings.set;
$('customText').value = settings.custom;
$('playerName').value = settings.name;
$('optPinyin').checked = settings.pinyin;
$('optSpeak').checked = settings.speak;
$('optSfx').checked = settings.sfx;
const modeInputs = [...document.querySelectorAll('input[name=mode]')];
(modeInputs.find(i => i.value === settings.mode) || modeInputs[0]).checked = true;
const selectedMode = () => (modeInputs.find(i => i.checked) || modeInputs[0]).value;

function syncStartForm() {
  $('customBox').classList.toggle('hidden', sel.value !== '__custom');
  const listen = selectedMode() === 'listen';
  $('speakRow').classList.toggle('hidden', listen); // listen mode always speaks
  $('voiceWarn').classList.toggle('hidden', !(listen && voicesLoaded && !zhVoice));
}
sel.addEventListener('change', syncStartForm);
modeInputs.forEach(i => i.addEventListener('change', syncStartForm));

function parseCustom(text) {
  return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const parts = l.split(/\t|,|，/).map(s => s.trim()).filter(Boolean);
    if (parts.length >= 3) return { h: parts[0], p: parts[1], e: parts.slice(2).join(', ') };
    if (parts.length === 2) return { h: parts[0], p: '', e: parts[1] };
    return null;
  }).filter(Boolean);
}
function getWords() {
  let list;
  if (sel.value === '__custom') list = parseCustom($('customText').value);
  else if (sel.value === '__all') list = Object.values(VOCAB).flat().map(([h, p, e]) => ({ h, p, e }));
  else list = VOCAB[sel.value].map(([h, p, e]) => ({ h, p, e }));
  // every fish label must be unique in both directions
  const seenE = new Set(), seenH = new Set();
  return list.filter(w => {
    const e = w.e.toLowerCase();
    if (seenE.has(e) || seenH.has(w.h)) return false;
    seenE.add(e); seenH.add(w.h); return true;
  });
}

// ---------- audio ----------
let actx = null;
function tone(freqs, dur = 0.1, type = 'sine', vol = 0.12) {
  if (!settings.sfx) return;
  try {
    actx = actx || new (window.AudioContext || window.webkitAudioContext)();
    const t0 = actx.currentTime;
    freqs.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.type = type; o.frequency.value = f;
      const s = t0 + i * dur;
      g.gain.setValueAtTime(0.0001, s);
      g.gain.exponentialRampToValueAtTime(vol, s + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
      o.connect(g).connect(actx.destination);
      o.start(s); o.stop(s + dur + 0.02);
    });
  } catch (e) {}
}
const sfx = {
  good: () => tone([660, 880, 1320], 0.08, 'triangle'),
  bad: () => tone([220, 160], 0.14, 'square', 0.06),
  hurt: () => tone([300, 200, 120], 0.12, 'sawtooth', 0.06),
  level: () => tone([523, 659, 784, 1047, 1319], 0.12, 'triangle'),
};

let zhVoice = null, voicesLoaded = false;
function loadVoices() {
  const vs = speechSynthesis.getVoices();
  if (vs.length) voicesLoaded = true;
  zhVoice = vs.find(v => /zh[-_]CN/i.test(v.lang)) || vs.find(v => /^zh/i.test(v.lang)) || vs.find(v => /chinese|mandarin/i.test(v.name)) || null;
  syncStartForm();
}
function say(text, delay = 0) {
  if (!('speechSynthesis' in window)) return;
  setTimeout(() => {
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-CN'; if (zhVoice) u.voice = zhVoice; u.rate = 0.75;
      speechSynthesis.speak(u);
    } catch (e) {}
  }, delay);
}
if ('speechSynthesis' in window) { speechSynthesis.onvoiceschanged = loadVoices; loadVoices(); }
syncStartForm();

// ---------- game state ----------
const MAX_LIVES = 5;
let state = 'menu'; // menu | play | pause | level | report
let G = null;
const pointer = { x: 0, y: 0, active: false };
const keys = new Set();
const bubbles = Array.from({ length: 40 }, () => ({ x: Math.random() * 2000, y: Math.random() * 1200, r: rand(1.5, 5), s: rand(15, 45) }));

const FISH_COLORS = [['#ffd23f', '#f4a300'], ['#7bdff2', '#3fb5d6'], ['#b2f7ef', '#6cc9bd'], ['#f7aef8', '#d77fd8'],
                     ['#a0e426', '#6fae0e'], ['#ffadad', '#ef7b7b'], ['#c3b1e1', '#9a84c4'], ['#fdffb6', '#e2e27a']];

function newGame() {
  const words = getWords();
  G = {
    words, mode: settings.mode, listName: sel.options[sel.selectedIndex].text.replace(/ \(\d+ words\)$/, ''),
    stats: new Map(words.map(w => [w, { c: 0, w: 0, confused: [] }])),
    target: null, remaining: null,
    fish: [], parts: [], texts: [],
    score: 0, level: 1, levelsDone: 0, streak: 0, bestStreak: 0,
    correct: 0, wrong: 0, eaten: 0, predHits: 0, lives: MAX_LIVES,
    speedMul: 1, spawnT: 0.5, predT: 4, time: 0, flash: 0, flashColor: '',
    lvl: null, startedAt: new Date(),
    player: null,
  };
  startLevel();
}

function startLevel() {
  G.remaining = new Set(G.words);
  G.lvl = { correct: 0, wrong: 0, time: 0 };
  G.fish = []; G.parts = []; G.texts = [];
  G.spawnT = 0.5; G.predT = 4;
  G.player = { x: W / 2, y: (TOP + H) / 2, vx: 0, vy: 0, r: 20, targetR: 20, dir: 1, inv: 1.5, phase: 0 };
  pointer.active = false;
  updateSpeed();
  G.target = null;
  nextTarget();
  updateHud();
}

// label shown on a fish for a given word
const labelFor = w => G.mode === 'listen' ? w.h : w.e;
const labelFont = () => G.mode === 'listen' ? `700 24px ${CJK_FONT}` : '600 16px system-ui, sans-serif';

function nextTarget() {
  let pool = [...G.remaining];
  if (pool.length > 1 && G.target) pool = pool.filter(w => w !== G.target);
  G.target = pick(pool);
  for (const f of G.fish) if (f.kind !== 'predator') f.kind = f.word === G.target ? 'correct' : 'wrong';
  showTarget();
}

function showTarget() {
  const listen = G.mode === 'listen';
  $('prompt').textContent = listen ? 'Listen! Eat the fish with these characters…' : 'Eat the fish that means…';
  const hz = $('hanzi');
  hz.textContent = listen ? '🔊' : G.target.h;
  hz.classList.toggle('listen', listen);
  hz.title = listen ? 'Click to hear it again' : '';
  $('pinyin').textContent = settings.pinyin ? G.target.p : '';
  const card = $('card'); card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
  if (listen || settings.speak) say(G.target.h, 150);
}

function updateSpeed() {
  // fish get faster with every fish you eat, and a little more each level
  G.speedMul = Math.min(3, 1 + 0.04 * G.eaten + 0.1 * (G.level - 1));
}

function updateHud() {
  $('score').textContent = G.score;
  $('level').textContent = G.level;
  $('streak').textContent = G.streak;
  $('speed').textContent = '×' + G.speedMul.toFixed(1);
  $('lives').textContent = '❤️'.repeat(Math.max(0, G.lives)) + '🤍'.repeat(Math.max(0, MAX_LIVES - G.lives));
  const done = G.words.length - G.remaining.size;
  $('progressBar').style.width = (done / G.words.length * 100) + '%';
  $('progressText').textContent = `${done} / ${G.words.length} words`;
}

// ---------- spawning ----------
function pickY(r) {
  let best = rand(TOP + r + 30, H - SAND - r), bestD = -1;
  for (let i = 0; i < 8; i++) {
    const y = rand(TOP + r + 30, H - SAND - r);
    let d = Infinity;
    for (const f of G.fish) d = Math.min(d, Math.abs(f.y - y));
    if (d > bestD) { bestD = d; best = y; }
  }
  return best;
}

function spawnFish(kind, word) {
  const p = G.player;
  const fromLeft = Math.random() < 0.5;
  const r = kind === 'predator' ? Math.min(p.r * rand(1.7, 2.3), 120) : Math.max(12, p.r * rand(0.55, 0.85));
  const label = word ? labelFor(word) : null;
  ctx.font = labelFont();
  const lw = label ? ctx.measureText(label).width + 22 : 0;
  const margin = Math.max(r * 1.8, lw / 2) + 20;
  const [color, fin] = kind === 'predator' ? ['#4a5568', '#2d3748'] : pick(FISH_COLORS);
  G.fish.push({
    kind, word, label, r, lw, margin, color, fin,
    x: fromLeft ? -margin : W + margin,
    y: pickY(r),
    dir: fromLeft ? 1 : -1,
    speed: rand(45, 85) * (kind === 'predator' ? 1.15 : 1),
    phase: rand(0, 6), bob: rand(0.5, 1.5),
  });
}

function maintainFish(dt) {
  const labeled = G.fish.filter(f => f.kind !== 'predator');
  const wantLabeled = 4 + Math.min(G.level - 1, 4);
  G.spawnT -= dt;
  if (!labeled.some(f => f.kind === 'correct')) {
    if (G.spawnT <= 0) { spawnFish('correct', G.target); G.spawnT = 0.7; }
  } else if (labeled.length < wantLabeled && G.spawnT <= 0) {
    const onScreen = new Set(labeled.map(f => f.word));
    let pool = G.words.filter(w => w !== G.target && !onScreen.has(w));
    if (!pool.length) pool = G.words.filter(w => w !== G.target);
    if (pool.length) spawnFish('wrong', pick(pool));
    G.spawnT = rand(0.5, 1.2) / Math.sqrt(G.speedMul);
  }
  const wantPred = Math.min(1 + Math.floor(G.level / 2), 4);
  if (G.fish.filter(f => f.kind === 'predator').length < wantPred) {
    G.predT -= dt;
    if (G.predT <= 0) { spawnFish('predator'); G.predT = rand(3, 6); }
  }
}

// ---------- effects ----------
function burst(x, y, color, n = 14) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2), s = rand(40, 180);
    G.parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, r: rand(2, 5), life: rand(0.5, 0.9), color });
  }
}
function floatText(x, y, text, color, size = 22) { G.texts.push({ x, y, text, color, size, life: 1.8 }); }
function flash(color) { G.flash = 0.35; G.flashColor = color; }
function shakeCard() { const c = $('card'); c.classList.remove('shake'); void c.offsetWidth; c.classList.add('shake'); }

// ---------- eating / getting hurt ----------
function eat(f) {
  const p = G.player;
  const t = G.target, st = G.stats.get(t);
  G.fish.splice(G.fish.indexOf(f), 1);
  G.eaten++;
  updateSpeed();
  if (f.kind === 'correct') {
    G.correct++; G.lvl.correct++; G.streak++; st.c++;
    G.bestStreak = Math.max(G.bestStreak, G.streak);
    const pts = 10 + Math.min(G.streak - 1, 10) * 2;
    G.score += pts;
    p.targetR = Math.min(p.targetR + 2.5, maxR());
    burst(f.x, f.y, '#7CFC9A', 18);
    floatText(f.x, f.y - 20, `✓ ${t.h} ${t.p ? t.p + ' ' : ''}= ${t.e}  +${pts}`, '#7CFC9A');
    flash('rgba(47,191,113,.25)');
    sfx.good();
    G.remaining.delete(t);
    updateHud();
    if (G.remaining.size === 0) return levelComplete();
    nextTarget();
  } else {
    G.wrong++; G.lvl.wrong++; G.streak = 0; G.lives--; st.w++;
    st.confused.push(f.word);
    p.targetR = Math.max(14, p.targetR - 3);
    burst(f.x, f.y, '#ff6b6b', 14);
    const what = G.mode === 'listen' ? `${f.word.h} (${f.word.e})` : `“${f.word.e}”`;
    floatText(f.x, f.y - 20, `✗ That was ${what}`, '#ffb3b3');
    flash('rgba(229,72,77,.3)');
    shakeCard();
    sfx.bad();
    updateHud();
    if (G.lives <= 0) return gameOver();
    if (G.mode === 'listen') say(t.h, 500); // play the word again
  }
}

function hurt(pred) {
  const p = G.player;
  G.lives--; G.streak = 0; G.predHits++; p.inv = 2.2;
  burst(p.x, p.y, '#ff6b6b', 20);
  floatText(p.x, p.y - 30, 'Ouch! Avoid the big fish!', '#ffb3b3');
  flash('rgba(229,72,77,.35)');
  sfx.hurt();
  const dx = p.x - pred.x, dy = p.y - pred.y, d = Math.hypot(dx, dy) || 1;
  p.vx = dx / d * 500; p.vy = dy / d * 500;
  updateHud();
  if (G.lives <= 0) gameOver();
}

const maxR = () => Math.min(56, Math.min(W, H) * 0.085);

// ---------- update ----------
function update(dt) {
  G.time += dt; G.lvl.time += dt;
  const p = G.player;

  let kx = 0, ky = 0;
  if (keys.has('ArrowLeft') || keys.has('a')) kx--;
  if (keys.has('ArrowRight') || keys.has('d')) kx++;
  if (keys.has('ArrowUp') || keys.has('w')) ky--;
  if (keys.has('ArrowDown') || keys.has('s')) ky++;
  // the player gets a bit quicker too, so faster fish stay catchable
  const maxSpeed = (280 + p.r * 2) * (1 + (G.speedMul - 1) * 0.5);
  let dvx = 0, dvy = 0;
  if (kx || ky) {
    const m = Math.hypot(kx, ky); dvx = kx / m * maxSpeed; dvy = ky / m * maxSpeed;
  } else if (pointer.active) {
    const dx = pointer.x - p.x, dy = pointer.y - p.y, d = Math.hypot(dx, dy);
    if (d > 4) { const s = Math.min(maxSpeed, d * 4); dvx = dx / d * s; dvy = dy / d * s; }
  }
  const k = Math.min(1, dt * 6);
  p.vx += (dvx - p.vx) * k; p.vy += (dvy - p.vy) * k;
  p.x = clamp(p.x + p.vx * dt, p.r, W - p.r);
  p.y = clamp(p.y + p.vy * dt, TOP + p.r * 0.7, H - SAND * 0.5 - p.r * 0.7);
  if (Math.abs(p.vx) > 15) p.dir = Math.sign(p.vx);
  p.r += (p.targetR - p.r) * Math.min(1, dt * 5);
  p.inv = Math.max(0, p.inv - dt);
  p.phase += dt * (4 + Math.hypot(p.vx, p.vy) / 40);

  maintainFish(dt);
  for (let i = G.fish.length - 1; i >= 0; i--) {
    const f = G.fish[i];
    f.x += f.dir * f.speed * G.speedMul * dt;
    f.phase += dt * 6 * Math.sqrt(G.speedMul);
    f.y += Math.sin(G.time * f.bob + f.phase * 0.1) * 12 * dt;
    if (f.kind === 'predator' && G.level >= 3) f.y += clamp(p.y - f.y, -40, 40) * 0.25 * dt * (G.level / 3);
    f.y = clamp(f.y, TOP + f.r, H - SAND * 0.5 - f.r * 0.7);
    if ((f.dir > 0 && f.x > W + f.margin + 10) || (f.dir < 0 && f.x < -f.margin - 10)) { G.fish.splice(i, 1); continue; }

    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (f.kind === 'predator') {
      if (p.inv <= 0 && d < f.r * 0.8 + p.r * 0.6) { hurt(f); if (state !== 'play') return; }
    } else if (d < p.r * 0.95 + f.r * 0.6) {
      eat(f); if (state !== 'play') return;
    }
  }
  updateEffects(dt);
}

function updateEffects(dt) {
  for (let i = G.parts.length - 1; i >= 0; i--) {
    const q = G.parts[i]; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy *= 0.94; q.vy -= 20 * dt; q.life -= dt;
    if (q.life <= 0) G.parts.splice(i, 1);
  }
  for (let i = G.texts.length - 1; i >= 0; i--) {
    const t = G.texts[i]; t.y -= 30 * dt; t.life -= dt;
    if (t.life <= 0) G.texts.splice(i, 1);
  }
  G.flash = Math.max(0, G.flash - dt);
}

// ---------- drawing ----------
function drawBackground(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2b9fd1'); g.addColorStop(0.5, '#126a9c'); g.addColorStop(1, '#073452');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.globalAlpha = 0.07; ctx.fillStyle = '#fff';
  for (let i = 0; i < 5; i++) {
    const x = (i * W / 4 + Math.sin(t * 0.2 + i) * 60);
    ctx.beginPath(); ctx.moveTo(x - 30, 0); ctx.lineTo(x + 40, 0); ctx.lineTo(x + 160, H); ctx.lineTo(x + 40, H); ctx.fill();
  }
  ctx.restore();
  for (const w of weeds) {
    ctx.strokeStyle = w.c; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(w.x, H - 10);
    for (let s = 1; s <= 6; s++) ctx.lineTo(w.x + Math.sin(t * 1.2 + w.ph + s * 0.7) * s * 2.5, H - 10 - w.h * s / 6);
    ctx.stroke();
  }
  ctx.fillStyle = '#e0c48a';
  ctx.beginPath(); ctx.moveTo(0, H);
  for (let x = 0; x <= W; x += 40) ctx.lineTo(x, H - SAND * 0.6 + Math.sin(x * 0.02) * 8);
  ctx.lineTo(W, H); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 1.2;
  for (const b of bubbles) {
    const y = ((b.y - t * b.s) % (H + 40) + H + 40) % (H + 40) - 20;
    const x = (b.x % W) + Math.sin(t + b.y) * 6;
    ctx.beginPath(); ctx.arc(x, y, b.r, 0, Math.PI * 2); ctx.stroke();
  }
}

function drawFish(x, y, r, dir, color, fin, phase, opts = {}) {
  ctx.save(); ctx.translate(x, y); ctx.scale(dir, 1);
  const wag = Math.sin(phase) * 0.25;
  ctx.fillStyle = fin;
  ctx.beginPath(); ctx.moveTo(-r * 0.8, 0);
  ctx.lineTo(-r * 1.65, -r * 0.75 + wag * r); ctx.lineTo(-r * 1.45, wag * r * 0.5); ctx.lineTo(-r * 1.65, r * 0.75 + wag * r);
  ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(-r * 0.5, -r * 0.55); ctx.quadraticCurveTo(-r * 0.1, -r * 1.25, r * 0.45, -r * 0.62); ctx.closePath(); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.ellipse(0, 0, r * 1.1, r * 0.75, 0, 0, Math.PI * 2); ctx.fill();
  if (opts.outline) { ctx.lineWidth = 3; ctx.strokeStyle = opts.outline; ctx.stroke(); }
  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.beginPath(); ctx.ellipse(r * 0.05, r * 0.3, r * 0.7, r * 0.25, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = fin;
  ctx.beginPath(); ctx.ellipse(-r * 0.05, r * 0.1, r * 0.3, r * 0.15, 0.5 + wag, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(r * 0.55, -r * 0.18, r * 0.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(r * 0.6, -r * 0.18, r * 0.1, 0, Math.PI * 2); ctx.fill();
  if (opts.predator) {
    ctx.strokeStyle = '#111'; ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.beginPath(); ctx.moveTo(r * 0.35, -r * 0.45); ctx.lineTo(r * 0.8, -r * 0.3); ctx.stroke();
    ctx.fillStyle = '#7a1f1f';
    ctx.beginPath(); ctx.moveTo(r * 1.1, r * 0.05); ctx.lineTo(r * 0.55, r * 0.22); ctx.lineTo(r * 1.0, r * 0.38); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    for (let i = 0; i < 3; i++) {
      const tx = r * (0.62 + i * 0.14);
      ctx.beginPath(); ctx.moveTo(tx, r * 0.18); ctx.lineTo(tx + r * 0.06, r * 0.3); ctx.lineTo(tx + r * 0.12, r * 0.15); ctx.closePath(); ctx.fill();
    }
  } else {
    ctx.strokeStyle = 'rgba(0,0,0,.45)'; ctx.lineWidth = Math.max(1.5, r * 0.06);
    ctx.beginPath(); ctx.arc(r * 0.82, r * 0.12, r * 0.14, 0.2, 1.6); ctx.stroke();
  }
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function drawLabel(f) {
  ctx.font = labelFont();
  const h = G.mode === 'listen' ? 34 : 26;
  const w = f.lw, x = f.x - w / 2, y = f.y - f.r * 0.9 - h - 4;
  ctx.fillStyle = 'rgba(255,253,247,.95)';
  roundRect(x, y, w, h, h / 2); ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = f.fin; ctx.stroke();
  ctx.fillStyle = '#0d2b40'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(f.label, f.x, y + h / 2 + 1);
}

function drawGame() {
  for (const f of G.fish) drawFish(f.x, f.y, f.r, f.dir, f.color, f.fin, f.phase, { predator: f.kind === 'predator' });
  for (const f of G.fish) if (f.label) drawLabel(f);

  const p = G.player;
  if (!(p.inv > 0 && Math.floor(p.inv * 10) % 2 === 0)) {
    drawFish(p.x, p.y, p.r, p.dir, '#ff8a3d', '#d9581a', p.phase, { outline: '#fff' });
  }
  for (const q of G.parts) {
    ctx.globalAlpha = Math.max(0, q.life);
    ctx.fillStyle = q.color; ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const t of G.texts) {
    ctx.globalAlpha = Math.min(1, t.life);
    ctx.font = `800 ${t.size}px system-ui, "Microsoft YaHei", sans-serif`;
    ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,.55)';
    const half = Math.min(ctx.measureText(t.text).width / 2 + 10, W / 2);
    const x = clamp(t.x, half, W - half);
    ctx.strokeText(t.text, x, t.y); ctx.fillStyle = t.color; ctx.fillText(t.text, x, t.y);
  }
  ctx.globalAlpha = 1;
  if (G.flash > 0) { ctx.globalAlpha = G.flash / 0.35; ctx.fillStyle = G.flashColor; ctx.fillRect(0, 0, W, H); ctx.globalAlpha = 1; }
}

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (state === 'play') update(dt);
  else if (G && state !== 'pause') updateEffects(dt);
  drawBackground(now / 1000);
  if (G) drawGame();
  requestAnimationFrame(frame);
}

// ---------- screens ----------
const SCREENS = ['startScreen', 'pauseScreen', 'levelScreen', 'reportScreen'];
function show(id) {
  for (const s of SCREENS) $(s).classList.toggle('hidden', s !== id);
  $('hud').classList.toggle('hidden', id === 'startScreen' || id === 'reportScreen');
}

function startGame() {
  const words = getWords();
  if (words.length < 4) { $('startErr').textContent = 'Please give at least 4 different words.'; return; }
  $('startErr').textContent = '';
  settings.set = sel.value; settings.custom = $('customText').value;
  settings.name = $('playerName').value.trim();
  settings.mode = selectedMode();
  settings.pinyin = $('optPinyin').checked; settings.speak = $('optSpeak').checked; settings.sfx = $('optSfx').checked;
  saveSettings();
  show(null);
  measureTop();
  newGame();
  state = 'play';
}

function pause() { if (state === 'play') { state = 'pause'; show('pauseScreen'); } }
function resume() { if (state === 'pause') { state = 'play'; show(null); last = performance.now(); } }

function levelComplete() {
  state = 'level';
  G.levelsDone++;
  sfx.level();
  floatText(W / 2, H / 2, `Level ${G.level} complete!`, '#ffe066', 40);
  const total = G.lvl.correct + G.lvl.wrong;
  $('lvlTitle').textContent = `Level ${G.level} complete! 🎉`;
  $('lvlSub').textContent = `You ate all ${G.words.length} words at least once.`;
  $('lvlWords').textContent = G.words.length;
  $('lvlMistakes').textContent = G.lvl.wrong;
  $('lvlAcc').textContent = total ? Math.round(G.lvl.correct / total * 100) + '%' : '—';
  $('lvlTime').textContent = fmtTime(G.lvl.time);
  setTimeout(() => { if (state === 'level') show('levelScreen'); }, 900);
}

function nextLevel() {
  G.level++;
  if (G.lives < MAX_LIVES) G.lives++;
  show(null);
  startLevel();
  floatText(W / 2, H / 2, `Level ${G.level}`, '#ffe066', 40);
  state = 'play';
  last = performance.now();
}

function gameOver() {
  state = 'report';
  setTimeout(() => showReport('Out of hearts!'), 900);
}

function showReport(reason) {
  state = 'report';
  try { speechSynthesis.cancel(); } catch (e) {}
  const name = settings.name || 'Student';
  const total = G.correct + G.wrong;
  const acc = total ? G.correct / total : 0;
  const learned = [...G.stats.values()].filter(s => s.c > 0).length;
  const n = G.words.length;

  $('rTitle').textContent = `${name}'s report`;
  $('rMeta').innerHTML = `${esc(reason)} · <b>${esc(G.listName)}</b> · ${G.mode === 'listen' ? '👂 Listen mode' : '👀 Read mode'} · ` +
    esc(G.startedAt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })) + ' ' +
    esc(G.startedAt.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }));

  // stars: based on accuracy, and on how many words were reached
  const coverage = learned / n;
  let stars = 0;
  if (total) stars = acc >= 0.9 ? 3 : acc >= 0.75 ? 2 : acc >= 0.5 ? 1 : 0;
  if (coverage < 0.5) stars = Math.min(stars, 1);
  else if (coverage < 1) stars = Math.min(stars, 2);
  $('rStars').textContent = '⭐'.repeat(stars) + '☆'.repeat(3 - stars);
  $('rVerdict').textContent = !total ? 'Play a round to see how you did!' :
    stars === 3 ? '太棒了! Amazing work — you really know these words!' :
    stars === 2 ? '很好! Great job — just a few words to polish.' :
    stars === 1 ? '加油! Good start — practice the words below and try again.' :
    'Keep going! Review the words below, then have another try.';

  $('rScore').textContent = G.score;
  $('rAcc').textContent = total ? Math.round(acc * 100) + '%' : '—';
  $('rLevels').textContent = G.levelsDone;
  $('rLearned').textContent = `${learned}/${n}`;
  $('rStreak').textContent = G.bestStreak;
  $('rTime').textContent = fmtTime(G.time);

  // per-word table
  const rows = G.words.map(w => {
    const s = G.stats.get(w);
    let status, cls, rank;
    if (s.c === 0 && s.w === 0) { status = 'Not reached'; cls = 'none'; rank = 2; }
    else if (s.w === 0) { status = 'Mastered ⭐'; cls = 'great'; rank = 3; }
    else if (s.c > 0 && s.c >= s.w) { status = 'Getting there'; cls = 'ok'; rank = 1; }
    else { status = 'Needs practice'; cls = 'bad'; rank = 0; }
    const conf = [...new Set(s.confused)].map(c => G.mode === 'listen' ? `${c.h} (${c.e})` : c.e);
    return { w, s, status, cls, rank, conf };
  }).sort((a, b) => a.rank - b.rank);

  const practice = rows.filter(r => r.rank <= 1);
  $('rPractice').innerHTML = practice.length ?
    `<h3>Words to practice</h3><div class="tableWrap"><table>${practice.map(r =>
      `<tr><td class="h cjk">${esc(r.w.h)}</td><td class="p">${esc(r.w.p)}</td><td>${esc(r.w.e)}</td></tr>`).join('')}</table></div>` : '';

  $('rTable').innerHTML = `<tr><th>Chinese</th><th>Pinyin</th><th>English</th><th class="center">✓</th><th class="center">✗</th><th>Result</th><th class="conf">Mixed up with</th></tr>` +
    rows.map(r => `<tr><td class="h cjk">${esc(r.w.h)}</td><td class="p">${esc(r.w.p)}</td><td>${esc(r.w.e)}</td>` +
      `<td class="n" style="color:#1a7a45">${r.s.c}</td><td class="n" style="color:#b4262b">${r.s.w}</td>` +
      `<td><span class="chip ${r.cls}">${r.status}</span></td><td class="conf">${esc(r.conf.join(', '))}</td></tr>`).join('');

  $('rFoot').textContent = `✓ = times eaten correctly · ✗ = times a wrong fish was eaten while looking for this word · ` +
    `Eaten by big fish: ${G.predHits} time${G.predHits === 1 ? '' : 's'}.`;

  show('reportScreen');
  $('reportScreen').scrollTop = 0;
}

$('startBtn').onclick = startGame;
$('resumeBtn').onclick = resume;
$('pauseBtn').onclick = pause;
$('pauseReportBtn').onclick = () => showReport('Finished early');
$('nextLvlBtn').onclick = nextLevel;
$('lvlReportBtn').onclick = () => showReport(`Finished after level ${G.level}`);
$('printBtn').onclick = () => window.print();
$('menuBtn').onclick = () => { state = 'menu'; G = null; show('startScreen'); syncStartForm(); };
$('againBtn').onclick = () => { show(null); measureTop(); newGame(); state = 'play'; last = performance.now(); };
$('speakBtn').onclick = () => G && say(G.target.h);
$('hanzi').onclick = () => G && G.mode === 'listen' && say(G.target.h);
$('pyBtn').onclick = togglePinyin;
function togglePinyin() {
  settings.pinyin = !settings.pinyin; $('optPinyin').checked = settings.pinyin; saveSettings();
  if (G) $('pinyin').textContent = settings.pinyin ? G.target.p : '';
}

// ---------- input ----------
function setPointer(e) {
  const rect = canvas.getBoundingClientRect();
  pointer.x = e.clientX - rect.left; pointer.y = e.clientY - rect.top; pointer.active = true;
}
canvas.addEventListener('pointermove', setPointer);
canvas.addEventListener('pointerdown', setPointer);

addEventListener('keydown', e => {
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const tag = document.activeElement && document.activeElement.tagName;
  if (tag === 'TEXTAREA' || tag === 'INPUT') { if (state === 'menu' && k === 'Enter' && tag === 'INPUT') startGame(); return; }
  if (state === 'play' || state === 'pause') {
    if (k === 'Escape' || k === ' ') { e.preventDefault(); state === 'play' ? pause() : resume(); return; }
    if (k === 'p') { togglePinyin(); return; }
    if (k === 'l' && G) { say(G.target.h); return; }
  }
  if (state === 'level' && k === 'Enter') { nextLevel(); return; }
  if (state === 'menu' && k === 'Enter') { startGame(); return; }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) {
    keys.add(k); pointer.active = false;
    if (state === 'play') e.preventDefault();
  }
});
addEventListener('keyup', e => keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key));
addEventListener('blur', () => { keys.clear(); pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

// handy for checking state / testing from the browser console
window.hanziFishDebug = () => G;
window.hanziFishStep = (dt = 1 / 60) => { if (state === 'play') update(dt); return state; };

resize();
requestAnimationFrame(frame);
})();
