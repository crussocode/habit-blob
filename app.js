'use strict';
const $ = id => document.getElementById(id);
const COLORS = ['#7df2c4', '#ff8fc7', '#b9a2ff', '#7cc9ff', '#f3e88a', '#ffa48f'];
const NAMES = ['Mint', 'Pink', 'Lilac', 'Sky', 'Lemon', 'Coral'];
const RESET_HOUR = 4;
const KEY = 'habitblob.v1';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- Days ----------
   Uses the phone's own clock, which follows its location, so the 4am reset
   is always 4am wherever you are. */
const keyOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function dayKey(now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (now.getHours() < RESET_HOUR) d.setDate(d.getDate() - 1);
  return keyOf(d);
}
const dateOf = key => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (key, n) => { const d = dateOf(key); d.setDate(d.getDate() + n); return keyOf(d); };

/* ---------- Saved data ----------
   habits: the live bubbles. days[key]: { h: habits as they were that day, r: { habitId: 1-5 } }.
   Days keep their own copy of names and colors, so removing a habit never changes earlier days. */
function clean(raw) {
  const out = { habits: [], days: {} };
  const habit = h => h && typeof h.id === 'string' && typeof h.name === 'string'
    ? { id: h.id, name: h.name.slice(0, 28), color: COLORS[h.color] ? h.color : 0 } : null;
  for (const h of raw.habits) {
    const c = habit(h);
    if (c) out.habits.push({ ...c, created: /^\d{4}-\d\d-\d\d$/.test(h.created) ? h.created : dayKey() });
  }
  for (const [k, d] of Object.entries(raw.days)) {
    if (!/^\d{4}-\d\d-\d\d$/.test(k) || !d || !Array.isArray(d.h)) continue;
    const day = { h: d.h.map(habit).filter(Boolean), r: {} };
    for (const h of day.h) { const v = d.r?.[h.id]; if (Number.isInteger(v) && v >= 1 && v <= 5) day.r[h.id] = v; }
    out.days[k] = day;
  }
  return out;
}
let state = { habits: [], days: {} };
try { const s = localStorage.getItem(KEY); if (s) state = clean(JSON.parse(s)); } catch (e) { console.warn('Could not read saved habits', e); }
let today = dayKey();

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { toast("Couldn't save. Your phone's storage may be full."); }
}
const snap = ({ id, name, color }) => ({ id, name, color });
/* Today lists only the live bubbles, so a popped habit leaves today's log, rated or not.
   Earlier days are never touched. */
function syncToday() {
  const old = state.days[today];
  const h = state.habits.map(snap);
  if (h.length) state.days[today] = { h, r: Object.fromEntries(Object.entries(old?.r || {}).filter(([id]) => h.some(x => x.id === id))) };
  else delete state.days[today];
}
/* A day the app was never opened still shows the habits you had by then. */
const getDay = key => state.days[key] || { h: state.habits.filter(h => h.created <= key).map(snap), r: {} };
function average(key) {
  const d = getDay(key);
  return d.h.length ? d.h.reduce((s, h) => s + (d.r[h.id] || 0), 0) / (d.h.length * 5) : null;
}
const valueToday = id => state.days[today]?.r[id] || 0;
function rate(key, id, v) {
  const d = state.days[key] || (state.days[key] = getDay(key));
  if (v) d.r[id] = v; else delete d.r[id];
  save(); readCreature(); drawMonths();
}

/* ---------- Toast ---------- */
let toastTimer;
function toast(text, undo) {
  const t = $('toast'), b = t.querySelector('button');
  t.querySelector('span').textContent = text;
  b.hidden = !undo;
  b.onclick = () => { t.hidden = true; undo(); };
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 5000);
}

/* ---------- Aquarium ---------- */
const canvas = $('water'), g = canvas.getContext('2d');
let W = 0, H = 0, bubbles = [], orbs = [], sparks = [], motes = [];
let mode = null;            // null | {type:'rate'|'edit', b, isNew}
let look = null;            // where the creature is looking
const spot = v => Number.isFinite(v) ? clamp(v, .05, .95) : null;
const home = { x: spot(prefs.x) ?? .5, y: spot(prefs.y) ?? .4 };   // the creature's resting spot, as a share of the screen
let drag = null;            // {dx, dy, x, y, moved} while the creature is held
const blob = { tilt: 0, x: 0, y: 0, s: 40, mood: .5, points: 0, rgb: [150, 200, 255], chomp: 0, joy: 0, blink: 3, open: 0 };

const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const RGB = COLORS.map(rgbOf);
const rgba = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const glowCache = new Map();
function glow(c, x, y, r, a) {
  const k = c.map(v => Math.round(v / 8) * 8).join();
  let s = glowCache.get(k);
  if (!s) {
    if (glowCache.size > 40) glowCache.clear();
    s = document.createElement('canvas'); s.width = s.height = 128;
    const q = s.getContext('2d'), f = q.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, rgba(c, .9)); f.addColorStop(.35, rgba(c, .32)); f.addColorStop(1, rgba(c, 0));
    q.fillStyle = f; q.fillRect(0, 0, 128, 128);
    glowCache.set(k, s);
  }
  g.globalAlpha = clamp(a, 0, 1); g.drawImage(s, x - r, y - r, r * 2, r * 2); g.globalAlpha = 1;
}

function resize() {
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  const old = [W, H], dpr = Math.min(devicePixelRatio || 1, 2.5);
  W = w; H = h;
  canvas.width = W * dpr; canvas.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (old[0]) for (const b of bubbles) { b.x *= W / old[0]; b.y *= H / old[1]; }
  else { blob.x = W * home.x; blob.y = H * home.y; }
  motes = Array.from({ length: 26 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: .6 + Math.random() * 1.4, v: 3 + Math.random() * 7, p: Math.random() * 6 }));
}
const baseR = () => clamp(Math.sqrt(W * H * .15 / (Math.max(bubbles.length, 1) * Math.PI)), 34, 54);

function addBubble(h, x, y) {
  let best = null;
  if (x === undefined) for (let i = 0; i < 30; i++) {
    const p = { x: 60 + Math.random() * (W - 120), y: 80 + Math.random() * (H - 200) };
    p.d = Math.min(Math.hypot(p.x - blob.x, p.y - blob.y) - 50, ...bubbles.map(b => Math.hypot(p.x - b.x, p.y - b.y)));
    if (!best || p.d > best.d) best = p;
  }
  const b = { h, x: best ? best.x : x, y: best ? best.y : y, vx: 0, vy: 0, r: 4, squish: 0, level: valueToday(h.id), p: Math.random() * 100 };
  bubbles.push(b);
  return b;
}
function syncBubbles() {
  const have = new Map(bubbles.map(b => [b.h.id, b]));
  bubbles = bubbles.filter(b => state.habits.some(h => h.id === b.h.id));
  for (const h of state.habits) { const b = have.get(h.id); if (b) b.h = h; else addBubble(h); }
  hint();
}
function hint() {
  $('hint').textContent = mode ? '' : !state.habits.length ? 'Tap the water to add your first habit'
    : !Object.values(state.days).some(d => Object.keys(d.r).length) ? 'Tap a bubble to rate today. Double-tap to pop it.' : '';
}

/* The creature is worked out from the log: size from everything it has ever eaten,
   mood from the last three days, color from the last week. */
function readCreature() {
  let points = 0;
  for (const d of Object.values(state.days)) for (const v of Object.values(d.r)) points += v;
  blob.points = points;
  const recent = [];
  for (let i = 0; i < 3; i++) {
    const a = average(shift(today, -i));
    if (a !== null && (i || a > 0)) recent.push(a);
  }
  blob.mood = recent.length ? recent.reduce((s, v) => s + v, 0) / recent.length : .55;
  const fed = COLORS.map(() => 0);
  for (let i = 0; i < 7; i++) {
    const d = getDay(shift(today, -i));
    for (const h of d.h) fed[h.color] += d.r[h.id] || 0;
  }
  blob.want = blend(fed) || [150, 205, 255];
}

/* Favors the most-fed colors and keeps the mix vivid, since a plain average goes gray. */
function blend(fed) {
  const top = Math.max(...fed);
  if (!top) return null;
  const w = fed.map(v => (v / top) ** 4), n = w.reduce((s, v) => s + v, 0);
  const c = [0, 1, 2].map(j => w.reduce((s, v, i) => s + v * RGB[i][j], 0) / n);
  const hi = Math.max(...c), k = Math.min(5, Math.max(1, 115 / (hi - Math.min(...c) || 1)));
  return c.map(v => clamp(242 - (hi - v) * k, 90, 255));
}

function step(dt, t) {
  const slow = calm ? .15 : 1, R = baseR();
  const size = Math.min(W, H) * .1 * (1 + Math.min(.55, Math.log1p(blob.points / 40) * .2));
  blob.s += (size - blob.s) * dt * 3;
  const wasX = blob.x, roam = Math.min(W * .1, blob.s);
  if (drag?.moved) { const k = Math.min(1, dt * 16); blob.x += (drag.x - blob.x) * k; blob.y += (drag.y - blob.y) * k; }
  else { blob.x += (W * home.x + Math.sin(t * .23) * roam * slow - blob.x) * dt; blob.y += (H * home.y + Math.sin(t * .37) * roam * .75 * slow - blob.y) * dt; }
  blob.tilt += (clamp((blob.x - wasX) / dt / 900, -.5, .5) - blob.tilt) * Math.min(1, dt * 9);
  blob.rgb = mix(blob.rgb, blob.want || blob.rgb, Math.min(1, dt * 1.5));
  blob.chomp = Math.max(0, blob.chomp - dt * 2.2);
  blob.joy = Math.max(0, blob.joy - dt * .5);
  blob.blink -= dt; if (blob.blink < -.14) blob.blink = 2 + Math.random() * 4;

  for (const b of bubbles) {
    const held = mode?.b === b, target = held && mode.type === 'edit' ? 74 : R;
    b.r += (target - b.r) * Math.min(1, dt * 7);
    b.squish = Math.max(0, b.squish - dt * 4);
    b.level += (valueToday(b.h.id) - b.level) * Math.min(1, dt * 5);
    if (held) { b.x += (mode.x - b.x) * Math.min(1, dt * 12); b.y += (mode.y - b.y) * Math.min(1, dt * 12); b.vx = b.vy = 0; continue; }
    b.vx += (Math.sin(t * .31 + b.p) + Math.sin(t * .17 + b.p * 2.3)) * 5 * dt * slow;
    b.vy += (Math.cos(t * .27 + b.p * 1.7) + Math.sin(t * .21 + b.p)) * 5 * dt * slow;
    if (b.home && t < b.home.until) { b.vx += (b.home.x - b.x) * 5 * dt; b.vy += (b.home.y - b.y) * 5 * dt; }   // float back after rating or naming
    const push = (x, y, min, k) => {
      const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) || 1;
      if (d < min) { b.vx += dx / d * (min - d) * k * dt; b.vy += dy / d * (min - d) * k * dt; }
    };
    for (const o of bubbles) if (o !== b) push(o.x, o.y, b.r + o.r + 8, 9);
    push(blob.x, blob.y + blob.s * .4, b.r + blob.s * 1.55, 9);
    const top = 30 + b.r, bot = H - 34 - b.r, L = 8 + b.r;
    if (b.x < L) b.vx += (L - b.x) * 9 * dt; if (b.x > W - L) b.vx -= (b.x - W + L) * 9 * dt;
    if (b.y < top) b.vy += (top - b.y) * 9 * dt; if (b.y > bot) b.vy -= (b.y - bot) * 9 * dt;
    const f = Math.exp(-dt * .9); b.vx *= f; b.vy *= f;
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  blob.open += ((orbs.some(o => Math.hypot(o.x - blob.x, o.y - blob.y) < blob.s * 3) ? 1 : 0) - blob.open) * Math.min(1, dt * 9);
  for (const o of orbs) {
    o.t += dt / 1.25;
    const e = o.t * o.t * (3 - 2 * o.t), my = blob.y + blob.s * .2;
    o.x = o.x0 + (blob.x - o.x0) * e + Math.sin(o.t * Math.PI) * o.bend;
    o.y = o.y0 + (my - o.y0) * e;
    if (o.t >= 1) { blob.chomp = 1; blob.joy = o.v / 5; sfx.eat(o.v); burst(blob.x, my, o.c, 4 + o.v * 3, 70); }
  }
  orbs = orbs.filter(o => o.t < 1);
  for (const s of sparks) { s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.exp(-dt * 2); s.vy = s.vy * Math.exp(-dt * 2) + 22 * dt; }
  sparks = sparks.filter(s => s.life > 0);
  for (const m of motes) { m.y -= m.v * dt * slow; if (m.y < -4) { m.y = H + 4; m.x = Math.random() * W; } }
}
function burst(x, y, c, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, v = speed * (.4 + Math.random());
    sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, c, r: 1.5 + Math.random() * 3, life: .6 + Math.random() * .6 });
  }
}

const FONT = 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif';
function label(b) {
  const r = Math.round(b.r), k = b.h.name + r;
  if (b.lk === k) return b.lines;
  let out;
  for (let px = 16; px >= 11; px--) {
    g.font = `600 ${px}px ${FONT}`;
    const max = r * 1.62, lines = [''];
    for (const w of b.h.name.split(/\s+/)) {
      const n = lines.length - 1, joined = lines[n] ? lines[n] + ' ' + w : w;
      if (g.measureText(joined).width <= max || !lines[n]) lines[n] = joined; else lines.push(w);
    }
    out = { px, lines };
    if (lines.length <= 3 && lines.length * px * 1.15 < r * 1.15 && lines.every(l => g.measureText(l).width <= max)) break;
  }
  const max = r * 1.62;
  out.lines = out.lines.slice(0, 3).map(l => { if (g.measureText(l).width <= max) return l; while (l && g.measureText(l + '…').width > max) l = l.slice(0, -1); return l + '…'; });
  b.lk = k; b.lines = out;
  return out;
}
function drawBubble(b, t) {
  const c = RGB[b.h.color], v = b.level / 5, r = b.r, held = mode?.b === b;
  const wob = calm ? 0 : Math.sin(t * 1.3 + b.p) * .018, sq = b.squish * .16;
  glow(c, b.x, b.y, r * (1.6 + v * .5), .16 + v * .42);
  g.save(); g.translate(b.x, b.y); g.scale(1 + wob + sq, 1 - wob - sq);
  const f = g.createRadialGradient(-r * .25, -r * .3, r * .1, 0, 0, r);
  f.addColorStop(0, rgba(c, .05 + v * .22)); f.addColorStop(.72, rgba(c, .09 + v * .26)); f.addColorStop(1, rgba(c, .34 + v * .36));
  g.fillStyle = f; g.beginPath(); g.arc(0, 0, r, 0, 6.283); g.fill();
  g.strokeStyle = rgba(c, .55 + v * .4); g.lineWidth = 1.3; g.stroke();
  g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = Math.max(1.5, r * .05); g.lineCap = 'round';
  g.beginPath(); g.arc(0, 0, r * .84, 3.6, 4.3); g.stroke();
  if (!(held && mode.type === 'edit') && r > 20) {
    const { px, lines } = label(b);
    g.font = `600 ${px}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#f2f5fc';
    lines.forEach((l, i) => g.fillText(l, 0, (i - (lines.length - 1) / 2) * px * 1.15 - r * .05));
    const val = valueToday(b.h.id);
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + (2 - i) * .27;
      g.fillStyle = i < val ? rgba(mix(c, [255, 255, 255], .35), 1) : 'rgba(255,255,255,.2)';
      g.beginPath(); g.arc(Math.cos(a) * r * .8, Math.sin(a) * r * .8, i < val ? 2.7 : 1.8, 0, 6.283); g.fill();
    }
  }
  g.restore();
}

function drawBlob(t) {
  const s = blob.s, m = blob.mood, c = blob.rgb, pale = mix(c, [255, 255, 255], .45), deep = mix(c, [30, 34, 80], .45);
  const breathe = calm ? 0 : Math.sin(t * 1.5) * .035, sq = Math.sin(blob.chomp * Math.PI) * .13;
  const sleepy = m < .22 && !blob.joy && !orbs.length;
  glow(c, blob.x, blob.y, s * (3 + m), .22 + m * .32 + blob.joy * .2);
  g.save(); g.translate(blob.x, blob.y); g.rotate((calm ? 0 : Math.sin(t * .6) * .06) + blob.tilt); g.scale(1 + breathe + sq, 1 - breathe - sq);
  // Tentacles get longer as it grows
  const len = s * (.75 + Math.min(1, blob.points / 500) * .75);
  g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const x0 = (i - 2.5) * s * .28, w = calm ? 0 : t * 1.6 + i * .9;
    const L = len * (i % 2 ? 1 : .78);
    const f = g.createLinearGradient(0, s * .5, 0, s * .5 + L);
    f.addColorStop(0, rgba(c, .75)); f.addColorStop(1, rgba(pale, .05));
    g.strokeStyle = f; g.lineWidth = s * .13;
    g.beginPath(); g.moveTo(x0, s * .45);
    g.bezierCurveTo(x0 + Math.sin(w) * s * .16, s * .5 + L * .35, x0 - Math.sin(w + .8) * s * .22, s * .5 + L * .7, x0 + Math.sin(w + 1.6) * s * .2, s * .5 + L);
    g.stroke();
  }
  // Bell
  const f = g.createRadialGradient(-s * .3, -s * .5, s * .1, 0, 0, s * 1.25);
  f.addColorStop(0, rgba(pale, .98)); f.addColorStop(.55, rgba(c, .92)); f.addColorStop(1, rgba(deep, .9));
  g.fillStyle = f; g.beginPath(); g.moveTo(-s, s * .3);
  g.bezierCurveTo(-s * 1.08, -s * 1.12, s * 1.08, -s * 1.12, s, s * .3);
  for (let i = 0; i < 4; i++) { const x = s - i * s * .5; g.quadraticCurveTo(x - s * .25, s * .72, x - s * .5, s * .42 - (i === 3 ? s * .12 : 0)); }
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(255,255,255,.4)'; g.beginPath(); g.ellipse(-s * .42, -s * .46, s * .2, s * .1, -.6, 0, 6.283); g.fill();
  if (blob.points >= 100) {
    g.fillStyle = 'rgba(255,255,255,.42)';
    for (const [x, y, r] of [[.38, -.52, .05], [.55, -.36, .035], [.2, -.62, .035], [.6, -.18, .028]]) { g.beginPath(); g.arc(x * s, y * s, r * s, 0, 6.283); g.fill(); }
  }
  if (blob.points >= 400) for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i - 2) * .36, d = s * (1.14 + Math.sin(t * 2 + i) * .03);
    glow([255, 246, 200], Math.cos(a) * d, Math.sin(a) * d + s * .08, s * .26, 1);
    g.fillStyle = '#fffbe6'; g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d + s * .08, s * .045, 0, 6.283); g.fill();
  }
  // Face
  const p = orbs[0] || (mode ? mode.b : look), dx = p ? clamp((p.x - blob.x) / 120, -1, 1) : Math.sin(t * .4) * .5, dy = p ? clamp((p.y - blob.y) / 120, -1, 1) : 0;
  const shut = blob.blink < 0 ? .08 : sleepy ? .28 : 1;
  for (const e of [-1, 1]) {
    const ex = e * s * .36 + dx * s * .07, ey = s * .0 + dy * s * .06;
    if (blob.joy > .55 && !orbs.length) {
      g.strokeStyle = '#121528'; g.lineWidth = s * .075; g.beginPath(); g.arc(ex, ey + s * .06, s * .13, Math.PI * 1.12, Math.PI * 1.88); g.stroke();
    } else {
      g.fillStyle = '#121528'; g.beginPath(); g.ellipse(ex, ey, s * .15, s * .19 * shut, 0, 0, 6.283); g.fill();
      if (shut > .5) { g.fillStyle = '#fff'; g.beginPath(); g.arc(ex + s * .05, ey - s * .07, s * .055, 0, 6.283); g.arc(ex - s * .05, ey + s * .06, s * .025, 0, 6.283); g.fill(); }
    }
    g.fillStyle = `rgba(255,130,165,${.12 + m * .28})`; g.beginPath(); g.ellipse(e * s * .62, s * .2, s * .12, s * .07, 0, 0, 6.283); g.fill();
  }
  const mx = dx * s * .05, my = s * .2;
  if (blob.open > .15) { g.fillStyle = '#3a1836'; g.beginPath(); g.ellipse(mx, my + s * .05, s * .13, s * .17 * blob.open, 0, 0, 6.283); g.fill(); }
  else {
    const curve = s * (.02 + m * .13 + blob.joy * .05);
    g.strokeStyle = '#121528'; g.lineWidth = s * .055; g.beginPath(); g.moveTo(mx - s * .11, my); g.quadraticCurveTo(mx, my + curve * 1.6, mx + s * .11, my); g.stroke();
  }
  g.restore();
}

function draw(t) {
  const sky = g.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#0c1120'); sky.addColorStop(.55, '#080a12'); sky.addColorStop(1, '#0a0d1a');
  g.fillStyle = sky; g.fillRect(0, 0, W, H);
  for (const m of motes) { g.fillStyle = `rgba(190,215,255,${.12 + .1 * Math.sin(t + m.p)})`; g.beginPath(); g.arc(m.x + Math.sin(t * .3 + m.p) * 6, m.y, m.r, 0, 6.283); g.fill(); }
  drawBlob(t);
  for (const b of bubbles) if (mode?.b !== b) drawBubble(b, t);
  for (const o of orbs) { const r = 6 + o.v * 2.2; glow(o.c, o.x, o.y, r * 3.2, .9); g.fillStyle = rgba(mix(o.c, [255, 255, 255], .55), 1); g.beginPath(); g.arc(o.x, o.y, r * .6, 0, 6.283); g.fill(); }
  for (const s of sparks) { g.fillStyle = rgba(s.c, clamp(s.life * 1.6, 0, 1)); g.beginPath(); g.arc(s.x, s.y, s.r, 0, 6.283); g.fill(); }
  if (mode) { g.fillStyle = mode.type === 'edit' ? 'rgba(8,10,18,.84)' : 'rgba(8,10,18,.62)'; g.fillRect(0, 0, W, H); drawBubble(mode.b, t); }
}
let last = 0;
function frame(ms) {
  requestAnimationFrame(frame);
  if (document.hidden || $('pager').scrollLeft > W * .97) { last = 0; return; }
  const dt = last ? Math.min(.05, (ms - last) / 1000) : .016; last = ms;
  step(dt, ms / 1000); draw(ms / 1000);
}

/* ---------- Touch ---------- */
function openRating(b) {
  const R = baseR(), d = R + 42;
  b.home = { x: b.x, y: b.y, until: 0 };
  mode = { type: 'rate', b, x: clamp(b.x, d + 30, W - d - 30), y: clamp(b.y, d + 60, H - R - 34) };
  const fan = $('fan');
  fan.setAttribute('aria-label', `Rate ${b.h.name} for today`);
  fan.replaceChildren(...[1, 2, 3, 4, 5].map(v => {
    const el = document.createElement('button'), a = Math.PI * (1 + (v - .5) / 5 * 1.1 - .05);
    const dx = Math.cos(a) * d, dy = Math.sin(a) * d, cur = valueToday(b.h.id);
    el.textContent = v; el.style.cssText = `left:${mode.x + dx}px;top:${mode.y + dy}px;--dx:${-dx}px;--dy:${-dy}px;--c:${COLORS[b.h.color]};animation-delay:${v * 22}ms`;
    el.setAttribute('aria-pressed', cur === v);
    el.onclick = () => {
      const next = cur === v ? 0 : v;       // tapping the current value clears it
      rate(today, b.h.id, next);
      if (next) sfx.rate(v); else sfx.fizzle();
      if (next) orbs.push({ x: b.x, y: b.y, x0: b.x, y0: b.y, t: 0, v, c: RGB[b.h.color], bend: (Math.random() < .5 ? -1 : 1) * 40 });
      b.squish = 1; closeMode();
    };
    return el;
  }));
  fan.hidden = false; sfx.tap(); hint();
}
function openEditor(b, isNew) {
  b.home = { x: b.x, y: b.y, until: 0 };
  mode = { type: 'edit', b, isNew, color: b.h.color, x: clamp(b.x, 146, W - 146), y: clamp(b.y, 130, Math.max(140, H * .32)) };
  const ed = $('editor'), input = $('habit-name');
  ed.style.left = mode.x + 'px'; ed.style.top = mode.y + 'px';
  input.value = b.h.name; ed.hidden = false;
  $('swatches').replaceChildren(...COLORS.map((c, i) => {
    const el = document.createElement('button');
    el.type = 'button'; el.style.setProperty('--c', c); el.setAttribute('aria-label', NAMES[i]); el.setAttribute('aria-pressed', i === b.h.color);
    el.onclick = () => { b.h.color = i; [...$('swatches').children].forEach((x, j) => x.setAttribute('aria-pressed', i === j)); };
    return el;
  }));
  input.focus({ preventScroll: true }); if (isNew) sfx.add(); else sfx.tap(); hint();
}
function closeMode() {
  if (!mode) return;
  const { type, b, isNew } = mode;
  mode = null; $('fan').hidden = true; b.home.until = performance.now() / 1000 + 2.5;
  if (type === 'edit') {
    const name = $('habit-name').value.trim();
    $('habit-name').blur(); $('editor').hidden = true;
    if (isNew && !name) { bubbles = bubbles.filter(x => x !== b); burst(b.x, b.y, RGB[b.h.color], 8, 40); sfx.fizzle(); }
    else {
      if (name) b.h.name = name;
      b.lk = null;
      if (isNew) state.habits.push(b.h);
      sfx.keep();
      syncToday(); save(); readCreature(); drawMonths();
    }
  }
  hint();
}
let popped = 0;
function pop(b) {
  popped = performance.now();
  const at = state.habits.indexOf(b.h), before = state.days[today] && structuredClone(state.days[today]), day = today;
  // Write down any earlier days the app was never opened, so this habit still shows there
  for (let k = b.h.created; k < today; k = shift(k, 1)) if (!state.days[k]) state.days[k] = getDay(k);
  state.habits.splice(at, 1); bubbles = bubbles.filter(x => x !== b);
  burst(b.x, b.y, RGB[b.h.color], 34, 170); sfx.pop(); navigator.vibrate?.(12);
  syncToday(); save(); readCreature(); drawMonths(); hint();
  toast(`Popped ${b.h.name}`, () => {
    sfx.undo(); state.habits.splice(at, 0, b.h);
    if (before && day === today) { const v = before.r[b.h.id]; syncToday(); if (v) state.days[today].r[b.h.id] = v; }
    b.r = 4; bubbles.push(b); syncToday(); save(); readCreature(); drawMonths(); hint();
  });
}
const hit = (x, y) => bubbles.filter(b => Math.hypot(b.x - x, b.y - y) < b.r + 5).sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0];
const at = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
/* Holding the creature: a drag moves its resting spot, a tap makes it giggle. */
const onBlob = (x, y) => !mode && !hit(x, y) && Math.abs(x - blob.x) < blob.s * 1.2 && y > blob.y - blob.s * 1.2 && y < blob.y + blob.s * 1.5;
let blobTouch = false;      // this press belongs to the creature, so its click is ignored
// Stops the sideways swipe between views only when the finger lands on the creature
canvas.addEventListener('touchstart', e => {
  const p = at(e.touches[0]);
  if (e.touches.length === 1 && onBlob(p.x, p.y)) e.preventDefault();
}, { passive: false });
function grab(e, p) {
  drag = { id: e.pointerId, dx: blob.x - p.x, dy: blob.y - p.y, x: blob.x, y: blob.y, from: p, moved: false };
  try { canvas.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ }
}
function dragTo(e) {
  const p = at(e);
  if (!drag.moved && Math.hypot(p.x - drag.from.x, p.y - drag.from.y) > 6) { drag.moved = true; sfx.grab(); }
  const s = blob.s;
  drag.x = clamp(p.x + drag.dx, s * 1.1, W - s * 1.1); drag.y = clamp(p.y + drag.dy, s * 1.5, H - s * 2);
}
function letGo(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (drag.moved) {
    home.x = prefs.x = drag.x / W; home.y = prefs.y = drag.y / H; savePrefs();
    blob.chomp = .6; blob.joy = .7; sfx.drop();
  } else if (e.type === 'pointerup') { blob.joy = 1; blob.chomp = .6; burst(blob.x, blob.y - blob.s * .6, blob.rgb, 8, 60); sfx.poke(); }
  drag = null;
}
let pending = null, holdTimer, held = false, start = null;
canvas.addEventListener('pointerdown', e => {
  held = false; start = [e.clientX, e.clientY]; look = at(e);
  clearTimeout(holdTimer);
  if (drag) return;
  blobTouch = e.isPrimary && onBlob(look.x, look.y);
  if (blobTouch) return grab(e, look);
  const b = !mode && hit(look.x, look.y);
  if (b) { b.squish = 1; holdTimer = setTimeout(() => { held = true; if (!mode && !pending) openEditor(b, false); }, 520); }
});
const stopHold = () => clearTimeout(holdTimer);
canvas.addEventListener('pointermove', e => { if (drag) { if (e.pointerId === drag.id) dragTo(e); return; } if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 10) stopHold(); });
for (const n of ['pointerup', 'pointercancel', 'pointerleave']) canvas.addEventListener(n, stopHold);
for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, letGo);
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('click', e => {
  if (blobTouch) { blobTouch = false; return; }
  if (held) { held = false; return; }
  if (start && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 12) return;   // a drag, not a tap
  if (mode) return closeMode();
  const { x, y } = at(e);
  if (pending) {
    const b = pending.b; clearTimeout(pending.timer); pending = null;
    if (Math.hypot(b.x - x, b.y - y) < b.r + 16) return pop(b);
  }
  const b = hit(x, y);
  if (b) { pending = { b, timer: setTimeout(() => { pending = null; if (!mode && bubbles.includes(b)) openRating(b); }, 270) }; return; }
  if (performance.now() - popped < 500) return;
  const used = COLORS.map((_, i) => state.habits.filter(h => h.color === i).length);
  const h = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), name: '', color: used.indexOf(Math.min(...used)), created: today };
  openEditor(addBubble(h, x, y), true);
});
$('editor').addEventListener('submit', e => { e.preventDefault(); closeMode(); });

/* ---------- Month view ---------- */
let monthsKey = '';
function drawMonths() {
  const now = dateOf(today), keys = Object.keys(state.days).sort();
  const first = keys.length ? dateOf(keys[0]) : now;
  const from = new Date(Math.min(new Date(first.getFullYear(), first.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() - 11, 1)));
  const key = keyOf(from) + today;
  if (key !== monthsKey) {
    monthsKey = key;
    const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'], out = [];
    for (let m = from; m <= now; m = new Date(m.getFullYear(), m.getMonth() + 1, 1)) {
      const box = document.createElement('section'), head = document.createElement('h2'), grid = document.createElement('div');
      box.className = 'm'; grid.className = 'grid';
      head.textContent = m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
      for (const l of letters) { const s = document.createElement('span'); s.textContent = l; s.ariaHidden = 'true'; grid.append(s); }
      const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
      for (let d = 1; d <= count; d++) {
        const b = document.createElement('button');
        b.dataset.day = keyOf(new Date(m.getFullYear(), m.getMonth(), d)); b.textContent = d;
        if (d === 1) b.style.gridColumnStart = m.getDay() + 1;
        b.disabled = b.dataset.day > today;
        grid.append(b);
      }
      box.append(head, grid); out.push(box);
    }
    $('months').replaceChildren(...out);
    $('month').scrollTop = $('month').scrollHeight;
  }
  for (const b of $('months').querySelectorAll('button')) {
    const k = b.dataset.day, d = state.days[k], a = d && Object.keys(d.r).length ? average(k) : 0;
    b.className = (a ? 'logged ' : '') + (a >= .55 ? 'bright ' : '') + (k === today ? 'today' : '');
    b.style.setProperty('--a', a ? (.1 + a * .85).toFixed(2) : 0);
    b.setAttribute('aria-label', dateOf(k).toLocaleDateString(undefined, { month: 'long', day: 'numeric' }) + (a ? `, average ${(a * 5).toFixed(1)} of 5` : ''));
  }
}
$('months').addEventListener('click', e => { const b = e.target.closest('button'); if (b) openDay(b.dataset.day); });
function openDay(key) {
  const d = getDay(key), a = average(key);
  $('day-title').textContent = dateOf(key).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' });
  $('day-note').textContent = !d.h.length ? 'No habits on this day.' : a ? `Average ${(a * 5).toFixed(1)} out of 5` : 'Nothing rated. Tap a dot to fill it in.';
  $('day-list').replaceChildren(...d.h.map(h => {
    const li = document.createElement('li'), name = document.createElement('b'), dots = document.createElement('div');
    name.textContent = h.name; li.style.setProperty('--c', COLORS[h.color]);
    for (let v = 1; v <= 5; v++) {
      const el = document.createElement('button');
      el.className = v <= (d.r[h.id] || 0) ? 'on' : ''; el.setAttribute('aria-label', `${h.name}: ${v} of 5`); el.setAttribute('aria-pressed', d.r[h.id] === v);
      el.onclick = () => { rate(key, h.id, d.r[h.id] === v ? 0 : v); openDay(key); $('day-list').querySelector(`[aria-label="${CSS.escape(h.name)}: ${v} of 5"]`)?.focus({ preventScroll: true }); };
      dots.append(el);
    }
    li.append(name, dots); return li;
  }));
  if (!$('day-sheet').open) $('day-sheet').showModal();
}
for (const s of document.querySelectorAll('dialog')) {
  s.querySelector('.close').onclick = () => s.close();
  s.addEventListener('click', e => { if (e.target === s && e.clientY < s.getBoundingClientRect().top) s.close(); });
}

/* ---------- Switching views ---------- */
const pager = $('pager');
const go = i => pager.scrollTo({ left: i * pager.clientWidth, behavior: calm ? 'auto' : 'smooth' });
let page = -1;
function onPage() {
  const i = Math.round(pager.scrollLeft / pager.clientWidth);
  if (i === page) return;
  page = i; if (i) closeMode();
}
pager.addEventListener('scroll', onPage, { passive: true });
addEventListener('keydown', e => {
  if (e.key === 'Escape') closeMode();
  if (e.target.tagName === 'INPUT' || document.querySelector('dialog[open]')) return;
  if (e.key === 'ArrowRight') go(1); if (e.key === 'ArrowLeft') go(0);
});

/* ---------- Backup ---------- */
$('backup').onclick = async () => {
  const file = new File([JSON.stringify(state, null, 1)], `habit-blob-${today}.json`, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};
$('restore').onclick = () => $('restore-file').click();
$('restore-file').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const next = clean(JSON.parse(await f.text())), old = state;
    const apply = s => { state = s; bubbles = []; refresh(); save(); };
    apply(next); toast('Backup restored', () => apply(old));
  } catch { toast("That file isn't a Habit Blob backup."); }
};

/* ---------- Start, and the 4am reset ---------- */
function refresh() { syncToday(); readCreature(); syncBubbles(); drawMonths(); }
function checkDay() {
  const k = dayKey();
  if (k === today) return;
  closeMode(); if ($('day-sheet').open) $('day-sheet').close();
  today = k; refresh(); save();
}
setInterval(checkDay, 15000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkDay(); });
const sizer = new ResizeObserver(() => { const p = Math.max(page, 0); resize(); pager.scrollLeft = p * pager.clientWidth; });
resize(); sizer.observe(canvas);
refresh(); onPage();
requestAnimationFrame(frame);
navigator.storage?.persist?.().catch(() => {});
