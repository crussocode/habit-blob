'use strict';
/* Small on-device settings: { mute, x, y } where x and y are the creature's resting spot. */
const PREFS = 'habitblob.prefs';
let prefs = {};
try { prefs = JSON.parse(localStorage.getItem(PREFS)) || {}; } catch { /* defaults */ }
const savePrefs = () => { try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* not vital */ } };

/* Every sound is synthesized here, so there are no audio files to load. */
const sfx = (() => {
  let ctx, out, noise;
  function unlock() {
    if (prefs.mute) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      // "ambient" mixes with your music and follows the iPhone's silent switch
      try { if (navigator.audioSession) navigator.audioSession.type = 'ambient'; } catch { /* older iOS */ }
      ctx = new AC();
      out = ctx.createGain(); out.gain.value = .8;
      const soft = ctx.createBiquadFilter(); soft.type = 'lowpass'; soft.frequency.value = 3800;
      const echo = ctx.createDelay(.5), back = ctx.createGain(), wet = ctx.createGain();
      echo.delayTime.value = .17; back.gain.value = .32; wet.gain.value = .24;
      out.connect(soft); soft.connect(ctx.destination);
      soft.connect(echo); echo.connect(back); back.connect(echo); echo.connect(wet); wet.connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * .2, ctx.sampleRate);
      const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
  }
  for (const n of ['pointerdown', 'touchend', 'click', 'keydown']) addEventListener(n, unlock, true);

  // A note that slides from f0 to f1
  function note(f0, f1, len, vol = .5, wait = 0, type = 'sine') {
    const t = ctx.currentTime + wait, o = ctx.createOscillator(), v = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + len * .7);
    v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(vol, t + .012); v.gain.exponentialRampToValueAtTime(.0001, t + len);
    o.connect(v); v.connect(out); o.start(t); o.stop(t + len + .02);
  }
  function hiss(freq, len, vol) {
    const t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), v = ctx.createGain();
    s.buffer = noise; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = .8;
    v.gain.setValueAtTime(vol, t); v.gain.exponentialRampToValueAtTime(.0001, t + len);
    s.connect(f); f.connect(v); v.connect(out); s.start(t); s.stop(t + len);
  }
  const SCALE = [392, 440, 523.25, 587.33, 659.25, 783.99, 880, 1046.5];
  const play = {
    tap: () => note(420, 560, .12, .25),
    add: () => note(210, 640, .26, .4),
    keep: () => { note(523, 523, .3, .3); note(784, 784, .4, .28, .08); },
    fizzle: () => { note(480, 190, .2, .22); hiss(2400, .12, .12); },
    rate: v => note(SCALE[v - 1] * .99, SCALE[v - 1], .45, .42, 0, 'triangle'),
    eat: v => { note(300, 110, .16, .55); for (let i = 0; i < v; i++) note(SCALE[i + 2] || 1174, SCALE[i + 2] || 1174, .3, .2, .1 + i * .06); },
    pop: () => { hiss(1700, .07, .9); note(720, 170, .13, .5); note(1250, 1500, .08, .12, .07); note(1500, 1850, .08, .08, .13); },
    undo: () => note(180, 720, .2, .4),
    poke: () => { note(520, 820, .12, .35); note(700, 1050, .14, .3, .1); },
    grab: () => note(330, 520, .16, .32),
    drop: () => { note(440, 210, .2, .4); note(260, 340, .14, .2, .12); }
  };
  const api = Object.fromEntries(Object.entries(play).map(([k, fn]) => [k, v => {
    if (prefs.mute || !ctx || document.hidden) return;
    if (ctx.state === 'running') fn(v);
    else ctx.resume().then(() => fn(v)).catch(() => {});
  }]));
  return { ...api, unlock };
})();

{
  const b = document.getElementById('mute');
  const show = () => { b.setAttribute('aria-pressed', !!prefs.mute); b.setAttribute('aria-label', prefs.mute ? 'Sounds are off' : 'Mute sounds'); };
  b.addEventListener('click', () => {
    prefs.mute = !prefs.mute; savePrefs(); show();
    if (!prefs.mute) { sfx.unlock(); sfx.poke(); }
  });
  show();
}
