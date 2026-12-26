// Sound of the game. audioSounds.js renders every sound once in a worker; this file places them in the world, runs the loops, the
// ambience and the score (audioMusic.js), and mixes it all like the reference clip: loud, dark hits with a short hush in front of them.
//   voice:  buffer > low-pass (distance, behind the listener) > gain > pan > bus,  plus a send to the room reverb
//   buses:  fx, bed (ambience), music, ui  > 30 Hz high-pass > compressor > limiter > soft clip > mute > speakers
import { LAYOUT } from './world/layout.js';
import { clamp, damp, lerp, sat, smooth } from './lib/util.js';
import { SOUNDS, render } from './audioSounds.js';
import { Score } from './audioMusic.js';

const lin = (d) => 10 ** (d / 20), VOICES = 26, LEVEL = { swell: -21, tick: -24, open: 0 };

// g: level in dB. ref: distance in metres up to which it is played at full level. far: metres beyond ref that halve it. wet: reverb send in dB.
// pr: priority when voices run out. gap: shortest time between two of them. vary: random pitch spread. on: follows a point of the beast.
// duck: [level the ambience drops to, hold, recovery].
const HERO = { ref: 5, far: 14 }, BEAST = { ref: 9, far: 24 };
const PLAY = {
  step: { g: 7, ...HERO, wet: -15, pr: 1, gap: 0.06, vary: 0.07 }, slide: { g: 6, ...HERO, wet: -13, pr: 1, vary: 0.05 }, dash: { g: 0, ...HERO, wet: -11, pr: 3, vary: 0.04, duck: [0.5, 0.15, 0.25] },
  bolt: { g: 0, ...HERO, wet: -10, pr: 3, vary: 0.03, duck: [0.55, 0.1, 0.25] }, fizz: { g: 0, ref: 8, far: 18, wet: -10, pr: 1, vary: 0.06 }, hit: { g: 0, ...BEAST, wet: -9, pr: 3, vary: 0.05, duck: [0.5, 0.12, 0.25] }, hitCore: { g: 0, ...BEAST, wet: -8, pr: 4, vary: 0.05, duck: [0.35, 0.2, 0.35] },
  heroLand: { g: 0, ...HERO, wet: -10, pr: 2, vary: 0.05 }, hurt: { g: -2, ...HERO, wet: -10, pr: 5, vary: 0.04, duck: [0.3, 0.35, 0.6] }, burn: { g: 6, ...HERO, wet: -14, pr: 2, gap: 0.24, vary: 0.12 }, death: { g: -6.5, ref: 8, far: 20, wet: -6, pr: 9, duck: [0.15, 2, 1.5] }, heroKnees: { g: 0, ...HERO, wet: -11, pr: 6, vary: 0.04 }, heroFall: { g: 0, ...HERO, wet: -10, pr: 6, vary: 0.04 },
  shieldUp: { g: 0, ref: 9, far: 9, wet: -10, pr: 4, duck: [0.6, 0.12, 0.3] }, shieldDown: { g: 1.5, ref: 9, far: 9, wet: -10, pr: 2 }, shieldBreak: { g: -3, ref: 9, far: 9, wet: -8, pr: 6, duck: [0.35, 0.3, 0.6] },
  vortexCast: { g: 2, ...HERO, wet: -10, pr: 5, duck: [0.4, 0.3, 0.5] }, vortex: { g: -1, ref: 12, far: 26, wet: -8, pr: 7, duck: [0.25, 0.7, 0.8] }, vortexEnd: { g: 0, ref: 12, far: 26, wet: -8, pr: 3 },
  paw: { g: 4.5, ref: 6, far: 17, wet: -9, pr: 3, gap: 0.05, vary: 0.05, duck: [0.65, 0.08, 0.25] }, land: { g: -1, ref: 9, far: 24, wet: -10, pr: 8, vary: 0.04, duck: [0.2, 0.6, 0.8] },
  growl: { g: -2.5, ...BEAST, wet: -8, pr: 6, vary: 0.05, on: 'mouth', duck: [0.5, 0.5, 0.5] }, roar: { g: -1, ref: 14, far: 30, wet: -7, pr: 7, vary: 0.04, on: 'mouth', duck: [0.25, 0.6, 0.7] }, charge: { g: -1, ref: 11, far: 26, wet: -8, pr: 7, vary: 0.03, on: 'mouth', duck: [0.4, 0.8, 0.4] },
  fire: { g: 0, ref: 12, far: 30, wet: -9, pr: 7, duck: [0.25, 0.5, 0.8] }, fireEnd: { g: 0, ref: 12, far: 30, wet: -13, pr: 4 }, stagger: { g: -5, ...BEAST, wet: -8, pr: 7, vary: 0.04, on: 'mouth', duck: [0.35, 0.6, 0.6] }, bossDead: { g: -1, ref: 12, far: 30, wet: -6, pr: 9, on: 'core', duck: [0.12, 1.6, 1.5] }, bossFall: { g: -1, ref: 12, far: 30, wet: -6, pr: 9, duck: [0.12, 1.4, 2] },
  grunt: { g: -6, ...BEAST, wet: -9, pr: 4, vary: 0.06, on: 'mouth' }, breathIn: { g: -21, ref: 6, far: 9, wet: -12, pr: 0, vary: 0.06, on: 'mouth' }, breathOut: { g: -17, ref: 6, far: 9, wet: -12, pr: 0, vary: 0.06, on: 'mouth' }, pant: { g: -15, ref: 6, far: 10, wet: -12, pr: 0, vary: 0.07, on: 'mouth' },
  heart: { g: -17, bus: 'ui', pr: 2 }, deny: { g: -8, bus: 'ui', pr: 2, gap: 0.12 }, win: { g: -3.5, bus: 'music', pr: 9 }, lose: { g: -5, bus: 'music', pr: 9 },
  drop: { g: -27, ref: 8, far: 14, wet: -7, pr: 0, vary: 0.2, bus: 'bed' }, bird: { g: -28, ref: 20, far: 30, wet: -5, pr: 0, vary: 0.08, bus: 'bed' },
};
const FALLS_OF_HERO = [['down', 0.23, 'heroFall', 0.9], ['dead', 0.47, 'heroKnees', 1], ['dead', 1.2, 'heroFall', 1]]; // state, time in it, sound, gain: when the animation puts him on the floor
// Rendering order: what the first seconds of play need comes first. Three workers share the work.
const JOBS = [
  ['step', 'dash', 'slide', 'bolt', 'fizz', 'hit', 'hitCore', 'paw', 'roar', 'growl', 'land', 'heroLand', 'charge', 'fire', 'fireEnd', 'shieldUp', 'shieldDown', 'shieldBreak', 'vortexCast', 'vortex', 'vortexEnd', 'hurt', 'heroFall', 'burn', 'stagger', 'grunt', 'breathIn', 'breathOut', 'pant', 'deny', 'heart', 'drop', 'bird', 'heroKnees', 'death', 'bossDead', 'bossFall'],
  ['room', 'fireLoop', 'jungle', 'falls', 'shieldHum', 'shieldSizzle', 'vortexLoop', 'wind'], ['open', 'droneLow', 'drum', 'tick', 'droneTense', 'swell', 'win', 'lose'],
].map((l) => l.flatMap((n) => Array.from({ length: SOUNDS[n].v }, (_, i) => [n, i])));

/** Renders all sounds in the background and hands them out as AudioBuffers. */
class Bank {
  constructor() {
    this.b = new Map(); this.left = 0; this.ms = performance.now(); this.ready = new Promise((r) => { this._done = r; });
    for (const jobs of JOBS) { this.left++; try { const w = new Worker(new URL('./audioWorker.js', import.meta.url), { type: 'module' }); let got = 0; w.onmessage = ({ data: d }) => { if (d.done) { w.terminate(); this._finish(); } else { got++; this._put(d); } }; w.onerror = (e) => { e.preventDefault?.(); w.terminate(); this._here(jobs.slice(got)); }; w.postMessage({ jobs }); } catch { this._here(jobs); } }
  }
  _put({ name, i, ch, sr }) { if (typeof AudioBuffer === 'undefined') return; const b = new AudioBuffer({ length: ch[0].length, numberOfChannels: ch.length, sampleRate: sr }); ch.forEach((c, k) => b.copyToChannel(c, k)); let l = this.b.get(name); if (!l) this.b.set(name, (l = [])); l[i] = b; }
  _here(jobs) { if (!jobs.length) return this._finish(); const [name, i] = jobs[0]; setTimeout(() => { try { this._put({ name, i, ...render(name, i) }); } catch { /* one sound less */ } this._here(jobs.slice(1)); }, 12); } // no module workers: do it here, one sound at a time
  _finish() { if (--this.left === 0) { this.ms = performance.now() - this.ms; this._done(this); } }
  /** A random variation, never the same twice in a row. */
  pick(name) { const l = this.b.get(name); if (!l) return null; const n = l.length; if (n < 2) return l[0]; let i = Math.floor(Math.random() * n); if (i === l.last) i = (i + 1) % n; l.last = i; return l[i] || l.find(Boolean); }
}

let shared = null; const theBank = () => (shared ??= new Bank());
if (typeof Worker !== 'undefined') theBank(); // rendering starts as soon as this module is imported, so an early import hides it behind the rest of the loading

/** context: only for tests, an OfflineAudioContext to play into. */
export function createAudio({ context = null } = {}) {
  const bank = theBank(), KEY = 'emberfang.muted'; let ctx = null, m = null, score = null, muted = false, paused = false, hidden = false, timer = 0, voices = [], loops = {}, last = {};
  try { muted = localStorage.getItem(KEY) === '1'; } catch { /* private mode */ }
  const ear = { x: 0, y: 1.5, z: 21, rx: 1, rz: 0, fx: 0, fz: -1 }, P = { d: 0, pan: 0, gain: 1, cut: 20000 }, T = {}; // T: running timers and smoothed levels
  const clear = () => Object.assign(T, { breath: 2.5, inhale: true, heart: 0, bird: 4 + Math.random() * 5, drop: 1.5, wind: 0.5, windTo: 0.5, windT: 0, heat: 0, hum: 0, hush: 1, hushed: 1, sizzle: 0, down: false, over: false, k: 0, turned: false, duckTo: 0, duckV: 1, bed: 1, pose: '', poseT: 0, fell: false, state: '', grunt: 0 }); clear();

  // --- the mixing desk
  function build() {
    const G = (v, ...to) => { const g = ctx.createGain(); g.gain.value = v; for (const t of to) g.connect(t); return g; }, F = (type, f, to) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = -1; b.connect(to); return b; };
    const out = G(1, ctx.destination), shape = ctx.createWaveShaper(), n = 2049, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 4 - 2, a = Math.abs(x); c[i] = a < 0.62 ? x : Math.sign(x) * (0.62 + 0.25 * Math.tanh((a - 0.62) / 0.25)); } shape.curve = c; shape.oversample = '2x'; shape.connect(out);
    const C = (th, knee, ratio, at, rel, to) => { const d = ctx.createDynamicsCompressor(); d.threshold.value = th; d.knee.value = knee; d.ratio.value = ratio; d.attack.value = at; d.release.value = rel; d.connect(to); return d; };
    const lim = C(-5, 3, 20, 0.001, 0.09, G(0.5 * MAKEUP.lim, shape)), comp = C(-15, 12, 2.2, 0.012, 0.2, G(MAKEUP.comp, lim)), sum = F('highpass', 30, F('highpass', 30, G(lin(-1), comp))), wet = G(1);
    const room = ctx.createConvolver(); room.normalize = false; const tail = G(1, sum), pre = ctx.createDelay(0.1); pre.delayTime.value = 0.014; wet.connect(pre).connect(room).connect(tail); const ir = bank.pick('room'); if (ir) room.buffer = ir;
    const bedDuck = G(1, sum), musDuck = G(1, sum), tailDuck = tail.gain; m = { out, sum, wet, room, tailDuck, bedDuck: bedDuck.gain, musDuck: musDuck.gain, fx: G(1, sum), bed: G(1, bedDuck), music: G(1, musDuck), ui: G(1, sum) }; m.out.gain.value = muted ? 0 : 1;
    score = new Score(ctx, m.music, loop, (name, dest, when, gain, rate) => { const b = bank.pick(name); if (!b) return; const s = ctx.createBufferSource(), g = G(gain * lin(LEVEL[name] ?? -19), dest); s.buffer = b; s.playbackRate.value = rate; s.connect(g); if (name !== 'tick') { const w = G(0.2, m.wet); g.connect(w); } s.start(Math.max(when, ctx.currentTime)); });
  }
  const fade = (p, v, tc, t = ctx.currentTime) => p.setTargetAtTime(v, t, tc);
  /** Pull the ambience, the score and the reverb tail down, hold, and let them come back. */
  function duck([v, hold, rel]) { if (!m) return; const t = ctx.currentTime; if (t < T.duckTo && v > T.duckV) return; T.duckTo = t + hold; T.duckV = v; for (const [p, k] of [[m.bedDuck, v], [m.musDuck, lerp(v, 1, 0.3)]]) { p.cancelScheduledValues(t); fade(p, k, 0.02, t); fade(p, 1, rel, t + hold); } }

  // --- places
  /** Where a world position sits in the stereo picture: pan like the clip (half way out at the edge of the screen), softer and duller far away or behind. */
  function place(p, d) { const x = p.x - ear.x, y = p.y - ear.y, z = p.z - ear.z, r = Math.hypot(x, y, z) || 1e-3, side = (x * ear.rx + z * ear.rz) / r, front = (x * ear.fx + z * ear.fz) / r, back = sat(-front); P.d = r; P.pan = clamp(0.78 * side * sat((r - 2.4) / 5), -0.85, 0.85); P.gain = (1 / (1 + Math.max(0, r - d.ref) / d.far)) * (1 - 0.18 * back); P.cut = 20000 * Math.exp(-Math.max(0, r - 7) / 26) * (1 - 0.6 * back); return P; }

  function play(name, { pos = null, gain = 1, rate = 1 } = {}) {
    const d = PLAY[name]; if (!m || !d || paused) return null; const t = ctx.currentTime; if (d.gap && t - (last[name] ?? -9) < d.gap) return null; const b = bank.pick(name); if (!b) return null; last[name] = t; if (name === 'paw' && T.state === 'stagger') gain *= 1.8; // stumbling, not walking
    if (voices.length >= VOICES) { let q = voices[0]; for (const v of voices) if (v.pr < q.pr || (v.pr === q.pr && v.t < q.t)) q = v; if (q.pr > d.pr) return null; drop(q, 0.012); }
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner(), v = { name, src, lp, g, pan, d, pr: d.pr, t, on: d.on, x: 0, y: 0, z: 0, at: !!(pos || d.on), k: lin(d.g) * gain, end: 0, gone: false };
    src.buffer = b; src.playbackRate.value = rate * (1 + (d.vary || 0) * (Math.random() * 2 - 1)); v.end = t + b.duration / src.playbackRate.value; lp.type = 'lowpass'; lp.Q.value = -3;
    if (pos) { v.x = pos.x; v.y = pos.y; v.z = pos.z; } let q = 1; if (pos) { place(v, d); pan.pan.value = P.pan; lp.frequency.value = P.cut; q = P.gain; } else lp.frequency.value = 20000; v.q = q; v.p = pan.pan.value; g.gain.value = v.k * q;
    src.connect(lp).connect(g).connect(pan).connect(m[d.bus || 'fx']); if (d.wet) { v.send = ctx.createGain(); v.send.gain.value = lin(d.wet) * WET; pan.connect(v.send).connect(m.wet); }
    src.onended = () => { v.gone = true; free(v); }; src.start(t); voices.push(v); if (d.duck) duck(d.duck); return v;
  }
  const free = (v) => { const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); try { v.pan.disconnect(); v.send?.disconnect(); } catch { /* already gone */ } };
  function drop(v, tc = 0.02) { const t = ctx.currentTime; v.pr = -1; v.g.gain.cancelScheduledValues(t); v.g.gain.setTargetAtTime(0, t, tc); try { v.src.stop(t + tc * 7); } catch { /* not started */ } const i = voices.indexOf(v); if (i >= 0) voices.splice(i, 1); }

  /** A looping sound with a level and a place; starts silent at a random point so that restarts differ. */
  function loop(name, dest, wet = 0) {
    const b = bank.pick(name); if (!b) return null; const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain(), pan = ctx.createStereoPanner(); src.buffer = b; src.loop = true; lp.type = 'lowpass'; lp.Q.value = -3; lp.frequency.value = 20000; g.gain.value = 0; src.connect(lp).connect(g).connect(pan).connect(dest); if (wet) { const s = ctx.createGain(); s.gain.value = wet * WET; pan.connect(s).connect(m.wet); } src.start(ctx.currentTime, Math.random() * b.duration * 0.9);
    let cur = 0, cp = 0, cf = 20000; return { name, src, level(v, tc = 0.05) { if (Math.abs(v - cur) > 0.012 * Math.max(cur, 0.02) || (v === 0 && cur)) { cur = v; fade(g.gain, v, tc); } }, place(p, f, tc = 0.06) { if (Math.abs(p - cp) > 0.012) { cp = p; fade(pan.pan, p, tc); } if (Math.abs(f - cf) > cf * 0.04) { cf = f; fade(lp.frequency, clamp(f, 80, 20000), tc); } }, rate(v, tc = 0.1) { fade(src.playbackRate, v, tc); }, stop(tc = 0.05) { const t = ctx.currentTime; g.gain.cancelScheduledValues(t); fade(g.gain, 0, tc, t); try { src.stop(t + tc * 8); } catch { /* not running */ } src.onended = () => pan.disconnect(); } };
  }
  const on = (k, name, bus, wet) => (loops[k] ??= loop(name, m[bus], wet)), off = (k, tc) => { loops[k]?.stop(tc); loops[k] = null; };

  // --- life cycle
  function unlock() {
    if (!ctx) { try { const A = context ? null : globalThis.AudioContext || globalThis.webkitAudioContext; if (context) ctx = context; else if (A) { try { ctx = new A({ latencyHint: 'interactive', sampleRate: 48000 }); } catch { ctx = new A(); } } if (!ctx) return; build(); } catch { ctx = null; m = null; return; } }
    wake();
  }
  const live = () => ctx && !context && ctx.state !== 'closed';
  function wake() { if (!m) return; const t = ctx.currentTime, o = m.out.gain; o.cancelScheduledValues(t); fade(o, muted ? 0 : 1, 0.03, t); clearTimeout(timer); if (live() && ctx.state !== 'running' && !hidden) ctx.resume().catch(() => {}); }
  function rest() { if (!m) return; const t = ctx.currentTime, o = m.out.gain; o.cancelScheduledValues(t); fade(o, 0, 0.012, t); clearTimeout(timer); if (live()) timer = setTimeout(() => { if ((paused || hidden) && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 90); }
  if (!context && typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { hidden = document.hidden; if (hidden) rest(); else if (!paused) wake(); });
  // some browsers only let sound start inside a click or key press, so every one of them is a second chance
  if (!context && typeof addEventListener === 'function') for (const e of ['pointerdown', 'keydown', 'touchend']) addEventListener(e, () => { if (m && !paused && !hidden && ctx.state === 'suspended') wake(); }, { capture: true, passive: true });
  function toggleMute() { muted = !muted; try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* private mode */ } if (m && !paused) { const t = ctx.currentTime; m.out.gain.cancelScheduledValues(t); fade(m.out.gain, muted ? 0 : 1, 0.02, t); } return muted; }
  function reset() { clear(); last = {}; if (!m) return; for (const v of voices.slice()) drop(v, 0.03); for (const k of ['fire', 'sizzle', 'hum', 'vortex']) off(k, 0.03); score.reset(); const t = ctx.currentTime; for (const p of [m.bedDuck, m.musDuck, m.tailDuck, m.bed.gain, m.music.gain]) { p.cancelScheduledValues(t); fade(p, 1, 0.1, t); } }

  function event(name, d, frame, game) {
    switch (name) {
      case 'pause': paused = true; rest(); return;
      case 'resume': case 'start': paused = false; if (m) wake(); if (name === 'start' && m) score.shot('open', m.music, ctx.currentTime + 0.02, 1, 1); return;
    }
    if (!m) return; void game;
    switch (name) {
      case 'boltFloor': if (d?.pos) play('fizz', { pos: d.pos }); break;
      case 'boltHit': if (d?.core && d.open && frame && ctx.currentTime > T.grunt) { T.grunt = ctx.currentTime + 1 + 1.6 * Math.random(); play('grunt', { pos: frame.boss.mouth, gain: 0.7 + 0.5 * Math.random() }); } break;
      case 'lock': play('deny', { gain: 0.6, rate: d?.on ? 1.9 : 1.6 }); break;
      case 'fireStart': on('fire', 'fireLoop', 'fx', 0.14); break;
      case 'fireStop': off('fire', 0.07); break;
      case 'shieldUp': on('hum', 'shieldHum', 'fx', 0.3); break;
      case 'shieldDown': off('hum', d?.broken ? 0.02 : 0.08); off('sizzle', 0.04); break;
      case 'vortexOpen': on('vortex', 'vortexLoop', 'fx', 0.2); break;
      case 'vortexEnd': off('vortex', 0.08); break;
      case 'playerDead': T.down = true; off('hum', 0.05); score.hush(6); break;
      case 'bossDead': T.over = true; off('fire', 0.12); off('vortex', 0.15); score.hush(9); for (const v of voices.slice()) if (v.on) drop(v, 0.05); break;
      case 'win': case 'lose': score.hush(9); break;
    }
  }

  function update(real, frame, game) {
    if (!m || paused || !frame?.camera) return; const b = frame.boss, h = frame.hero, e = frame.camera.matrixWorld.elements, dt = Math.min(real, 0.1), phase = game?.phase ?? 'play', p = game?.player, B = game?.boss;
    ear.x = e[12]; ear.y = e[13]; ear.z = e[14]; const rl = Math.hypot(e[0], e[2]) || 1; ear.rx = e[0] / rl; ear.rz = e[2] / rl; ear.fx = ear.rz; ear.fz = -ear.rx;
    if (!m.room.buffer) { const ir = bank.pick('room'); if (ir) m.room.buffer = ir; }
    // voices that move, and the listener turning
    for (const v of voices) { if (!v.at) continue; if (v.on && b?.[v.on]) { const q = b[v.on]; v.x = q.x; v.y = q.y; v.z = q.z; } place(v, v.d); if (Math.abs(P.pan - v.p) > 0.015) { v.p = P.pan; fade(v.pan.pan, P.pan, 0.03); } if (Math.abs(P.gain - v.q) > 0.03 * v.q) { v.q = P.gain; fade(v.g.gain, v.k * P.gain, 0.03); fade(v.lp.frequency, P.cut, 0.05); } }
    const dist = Math.hypot(h.pos.x - b.pos.x, h.pos.z - b.pos.z), state = b.state, alive = p?.alive ?? true, foe = B?.alive ?? true, hp = p ? p.hp / 100 : 1;
    // a short hush right before the beast strikes makes the blow feel twice as big (the clip does this before every attack)
    const left = b.dur - b.t, soon = (state === 'fireWind' && left < 0.13) || (state === 'leapWind' && left < 0.12) || (state === 'leapAir' && left < 0.11); T.hush = damp(T.hush, soon ? 0.3 : 1, soon ? 40 : 7, dt); if (Math.abs(T.hush - T.hushed) > 0.02) { T.hushed = T.hush; fade(m.music.gain, T.hush, 0.012); }
    const calm = T.hush * lerp(1.55, 1, sat(T.k / 0.42)); if (Math.abs(calm - T.bed) > 0.02) { T.bed = calm; fade(m.bed.gain, calm, 0.012); } // away from the fight the place itself comes forward
    // falls follow the animation clock, so they stay in step with the picture in slow motion
    for (let i = 0; i < FALLS_OF_HERO.length; i++) { const c = FALLS_OF_HERO[i]; if (T.pose && h.state === c[0] && h.t >= c[1] && (T.pose !== c[0] || T.poseT < c[1])) play(c[2], { pos: h.pos, gain: c[3] }); } T.pose = h.state; T.poseT = h.t;
    if (state === 'dead' && !T.fell && b.t > 0.66 && b.pos.y < 0.2) { T.fell = true; play('bossFall', { pos: b.pos }); }
    if (state !== T.state) { // knocked out of its attack: the bellow breaks off; caught by the vortex it cries out
      if (state === 'stagger' || state === 'vortex' || state === 'dead') for (const v of voices.slice()) if (v.name === 'charge' || v.name === 'growl') drop(v, 0.04);
      if (state === 'vortex') play('stagger', { pos: b.mouth, gain: 0.55, rate: 0.9 }); T.state = state;
    }
    // fire: a wide loop from the throat; it swells where it breaks on the dome
    if (loops.fire) { place(b.mouth, PLAY.fire); T.heat += dt; loops.fire.level(P.gain * (frame.fire?.touch ? 1 : 0.7) * lin(lerp(0.5, -4.5, smooth(0.35, 0.8, T.heat))), 0.07); loops.fire.place(P.pan * 0.55, Math.max(P.cut, 9000)); if (state !== 'fire') off('fire', 0.07); } else T.heat = 0;
    const sz = loops.hum && frame.fire?.touch === 'shield' ? 1 : 0; T.sizzle = damp(T.sizzle, sz, sz ? 14 : 6, dt); if (T.sizzle > 0.02) on('sizzle', 'shieldSizzle', 'fx', 0.2)?.level(T.sizzle * lin(1)); else if (loops.sizzle) off('sizzle', 0.05);
    if (loops.hum) { T.hum += dt; loops.hum.level(lin(lerp(2, -2, smooth(0.7, 2.5, T.hum))) * sat(T.hum / 0.2)); if (h.state !== 'shield' && T.hum > 0.25) off('hum', 0.06); } else T.hum = 0;
    if (loops.vortex) { place(b.pos, PLAY.vortex); loops.vortex.level(P.gain * lin(-2), 0.09); loops.vortex.place(P.pan * 0.7, Math.max(P.cut, 7000)); if (state !== 'vortex') off('vortex', 0.08); }
    // the place: waterfall by distance and direction, insects, wind that comes and goes, single drops and birds
    const W = LAYOUT.waterfall.pos; place(WF.set(W[0], 3, W[2]), FALLS); on('falls', 'falls', 'bed')?.level(lin(-21) * P.gain * P.gain, 0.2); loops.falls?.place(P.pan, lerp(1800, 9000, sat((44 - P.d) / 30)), 0.15);
    const tense = sat(T.k ?? 0); on('jungle', 'jungle', 'bed')?.level(lin(-27) * lerp(1, 0.55, tense), 0.3); if ((T.windT -= dt) < 0) { T.windT = 3 + Math.random() * 6; T.windTo = 0.25 + Math.random() * 0.9; } T.wind = damp(T.wind, T.windTo, 0.4, dt); on('wind', 'wind', 'bed')?.level(lin(-27) * T.wind, 0.3);
    if ((T.drop -= dt) < 0) { T.drop = 1.2 + Math.random() * 5; const a = Math.random() * 6.28, r = 6 + Math.random() * 13; play('drop', { pos: WF.set(ear.x * 0.5 + Math.cos(a) * r, 0, ear.z * 0.5 + Math.sin(a) * r), gain: 0.4 + 0.6 * Math.random() }); }
    if ((T.bird -= dt) < 0) { T.bird = 7 + Math.random() * 14; if (tense < 0.75) { const a = Math.random() * 6.28, r = 26 + Math.random() * 26; play('bird', { pos: WF.set(Math.cos(a) * r, 9, Math.sin(a) * r), gain: (0.35 + 0.65 * Math.random()) * lerp(1, 0.5, tense) }); } }
    // the beast breathes: slow at rest, panting when it is spent
    if (foe && phase !== 'menu') { const spent = b.exposed > 0.5, quiet = state === 'idle' || state === 'stalk' || spent; if ((T.breath -= dt * (B?.rage ? 1.35 : 1)) < 0) { if (!quiet) T.breath = 0.3; else if (spent) { play('pant', { pos: b.mouth }); T.breath = 0.62 + 0.12 * Math.random(); T.inhale = true; } else if (T.inhale) { play('breathIn', { pos: b.mouth, gain: 0.7 + 0.4 * Math.random() }); T.breath = 1.0; T.inhale = false; } else { play('breathOut', { pos: b.mouth, gain: 0.8 + 0.5 * Math.random() }); T.breath = 2.0 + 1.1 * Math.random(); T.inhale = true; } } }
    // heartbeat when life runs low
    if (alive && foe && phase === 'play' && hp < 0.3) { if ((T.heart -= dt) < 0) { T.heart = lerp(0.62, 1.02, hp / 0.3); play('heart', { gain: lerp(1, 0.45, hp / 0.3) }); } } else T.heart = 0.1;
    // score: closer, angrier, weaker = more tension
    const fight = phase === 'play' && alive && foe, near = 1 - smooth(6, 24, dist), k = fight ? sat(0.16 + 0.34 * near + (B && B.hp < 100 ? 0.1 : 0) + (B?.rage ? 0.26 : 0) + (hp < 0.3 ? 0.18 : 0) + (state === 'fire' || state === 'leapAir' || state === 'vortex' ? 0.12 : 0)) : 0.05; T.k = damp(T.k ?? 0, k, 0.7, dt);
    if (B?.rage && !T.turned && fight) { T.turned = true; score.turn(); if (state !== 'leapAir' && state !== 'fire' && state !== 'vortex') play('growl', { pos: b.mouth, gain: 1.35, rate: 0.84 }); } else if (B && !B.rage) T.turned = false; score.update(dt, k, fight && B?.rage ? 1 : hp < 0.3 && fight ? 0.6 : 0);
  }
  const WF = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } }, FALLS = { ref: 12, far: 16 };
  return { unlock, play, event, update, toggleMute, reset, get muted() { return muted; }, get context() { return ctx; }, ready: bank.ready, bank, get stats() { return { voices: voices.length, loops: Object.keys(loops).filter((k) => loops[k]), renderMs: Math.round(bank.ms), state: ctx?.state ?? 'none', duck: m ? m.bedDuck.value : 1 }; }, get mix() { return m; } };
}
// Browsers add automatic make-up gain to a DynamicsCompressor; these factors take it out again (measured with a quiet tone).
const MAKEUP = { comp: 0.7187, lim: 0.7643 }, WET = 1;
export const SOUND_NAMES = Object.keys(PLAY);
