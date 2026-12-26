// Offline synthesis kit behind audioSounds.js: noise, filters, envelopes and small physical models that write into plain arrays.
// No imports and no DOM, so it runs in a worker. Times in seconds, levels in dB (0 dB = full scale), frequencies in Hz.
// Point lists [[time, value], ...] are joined by straight lines in dB, or in log frequency.
export const SR = 48000;
const TAU = Math.PI * 2, CB = 32; // parameters move every 32 samples (0.7 ms)
const ST = new Float32Array(4098); for (let i = 0; i < ST.length; i++) ST[i] = Math.sin((TAU * i) / 4096);
const sin1 = (p) => { p = (p - Math.floor(p)) * 4096; const i = p | 0; return ST[i] + (ST[i + 1] - ST[i]) * (p - i); }; // sine of a phase in turns, from a table

export function rng(seed = 1) {
  let a = (seed * 0x9e3779b1) >>> 0;
  const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  r.range = (a, b) => a + (b - a) * r(); r.log = (a, b) => a * (b / a) ** r(); r.sign = () => (r() < 0.5 ? -1 : 1);
  r.gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r()); return r;
}
export const amp = (d) => Math.max(0, 10 ** (d / 20) - 0.001); // -60 dB counts as silence, so envelopes really end at zero

/** Control-rate curve through a point list. kind: 'f' log interpolation, 'g' dB to amplitude, '' linear. A plain number is a constant. */
export function curve(p, n, kind = '') {
  const m = Math.ceil(n / CB) + 2, o = new Float32Array(m); if (typeof p === 'number') return o.fill(kind === 'g' ? amp(p) : p);
  for (let i = 0, k = 0; i < m; i++) {
    const t = (i * CB) / SR; while (k < p.length - 2 && t > p[k + 1][0]) k++;
    const a = p[k], b = p[k + 1] || a, u = b === a ? 0 : Math.min(1, Math.max(0, (t - a[0]) / (b[0] - a[0] || 1e-9)));
    o[i] = kind === 'g' ? (t < p[0][0] || t > p[p.length - 1][0] ? 0 : amp(a[1] + (b[1] - a[1]) * u)) : kind === 'f' ? a[1] * (b[1] / a[1]) ** u : a[1] + (b[1] - a[1]) * u;
  }
  return o;
}

// --- sources. Noise is scaled to an RMS of 0.25, tones have a peak of 1.
export function noise(kind, n, r) {
  const o = new Float32Array(n); let s = (r() * 4294967295) | 1; let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, l = 0;
  const w = () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return s / 2147483648; };
  if (kind === 'white') for (let i = 0; i < n; i++) o[i] = w() * 0.433;
  else if (kind === 'pink') { for (let i = -4000; i < n; i++) { const v = w(); b0 = 0.99886 * b0 + v * 0.0555179; b1 = 0.99332 * b1 + v * 0.0750759; b2 = 0.969 * b2 + v * 0.153852; b3 = 0.8665 * b3 + v * 0.3104856; b4 = 0.55 * b4 + v * 0.5329522; b5 = -0.7616 * b5 - v * 0.016898; const y = b0 + b1 + b2 + b3 + b4 + b5 + b6 + v * 0.5362; b6 = v * 0.115926; if (i >= 0) o[i] = y * 0.1435; } }
  else for (let i = -4000; i < n; i++) { l = (l + 0.02 * w()) / 1.02; if (i >= 0) o[i] = l * 4.36; }
  return o;
}
/** Slow random curve between -1 and 1 that wanders at about `rate` Hz. */
export function wander(n, rate, r) {
  const o = new Float32Array(n), st = (CB * rate) / SR; let a = r() * 2 - 1, b = r() * 2 - 1, p = r(), v = a + (b - a) * p * p * (3 - 2 * p);
  for (let i = 0; i < n;) { p += st; if (p >= 1) { p -= Math.floor(p); a = b; b = r() * 2 - 1; } const w = a + (b - a) * p * p * (3 - 2 * p), d = (w - v) / CB; for (const e = Math.min(n, i + CB); i < e; i++) o[i] = v += d; v = w; } return o;
}
export function sine(f, n, ph = 0) { const o = new Float32Array(n), c = curve(f, n, 'f'); let p = ph; for (let i = 0; i < n; i++) { const k = i >> 5; p += (c[k] + (c[k + 1] - c[k]) * (i & 31) / CB) / SR; o[i] = sin1(p); } return o; }
/** Band-limited sawtooth (polyBLEP) with optional pitch wobble. */
export function saw(f, n, r, wob = 0, rate = 9) {
  const o = new Float32Array(n), c = curve(f, n, 'f'), w = wob ? wander(n, rate, r) : null; let p = r();
  for (let i = 0; i < n; i++) { const d = (c[i >> 5] * (w ? 1 + wob * w[i] : 1)) / SR; p += d; if (p >= 1) p -= 1; let y = 2 * p - 1; if (p < d) { const t = p / d; y -= t + t - t * t - 1; } else if (p > 1 - d) { const t = (p - 1) / d; y -= t * t + t + t + 1; } o[i] = y; }
  return o;
}

// --- processing in place
/** type: 'lp' | 'hp' (12 dB per octave, no resonance) | 'bp' (peak gain 1). f is a number or point list. */
export function filt(x, type, f, q = 0.707) {
  const n = x.length, c = typeof f === 'number' ? null : curve(f, n, 'f'); let z1 = 0, z2 = 0;
  for (let i = 0, k = 0; i < n; k++) {
    const w = (TAU * Math.min(c ? c[k] : f, SR * 0.45)) / SR, cs = Math.cos(w), al = Math.sin(w) / (2 * q), a0 = 1 / (1 + al), a1 = -2 * cs * a0, a2 = (1 - al) * a0;
    const b0 = (type === 'bp' ? al : type === 'lp' ? (1 - cs) / 2 : (1 + cs) / 2) * a0, b1 = type === 'bp' ? 0 : type === 'lp' ? 2 * b0 : -2 * b0, b2 = type === 'bp' ? -b0 : b0, e = c ? Math.min(n, i + CB) : n;
    for (; i < e; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - a1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; }
  }
  return x;
}
export function drive(x, k) { const g = 1 / Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) * g; return x; }
export function times(x, y, depth = 1) { for (let i = 0; i < x.length; i++) x[i] *= 1 - depth + depth * y[i]; return x; }

/** A sound being built: one or two channels that layers are added to. */
export class Clip {
  constructor(sec, seed = 1, channels = 1) { this.n = Math.ceil(sec * SR); this.ch = Array.from({ length: channels }, () => new Float32Array(this.n)); this.r = rng(seed); }

  /** Add x with a gain envelope. o: at (start), pan (-1..1), side (adds x as stereo difference signal instead), gain in dB. */
  add(x, env = 0, o = {}) {
    const at = Math.round((o.at || 0) * SR), m = Math.min(x.length, this.n - at), g = curve(env, x.length, 'g'), k = 10 ** ((o.gain || 0) / 20), st = this.ch.length === 2, p = ((o.pan || 0) + 1) * Math.PI / 4;
    const l = st ? (o.side ? k : Math.SQRT2 * Math.cos(p) * k) : o.side ? 0 : k, rr = st ? (o.side ? -k : Math.SQRT2 * Math.sin(p) * k) : 0, L = this.ch[0], R = this.ch[1];
    for (let i = Math.max(0, -at); i < m; i++) { const c = i >> 5, u = (i & 31) / CB, v = x[i] * (g[c] + (g[c + 1] - g[c]) * u); L[at + i] += v * l; if (st) R[at + i] += v * rr; }
    return this;
  }
  /** Filtered noise. flt: [[type, f, q], ...]. o.wide adds a second, independent noise as side signal (0..1); o.mod multiplies by an array. */
  noise(kind, flt, env, o = {}) {
    const n = Math.min(this.n, Math.ceil((env.length ? env[env.length - 1][0] : this.n / SR) * SR) + CB), run = () => { const x = noise(kind, n, this.r); for (const [t, f, q] of flt) filt(x, t, f, q); if (o.drive) drive(x, o.drive); if (o.mod) times(x, o.mod, o.depth ?? 1); return x; };
    this.add(run(), env, o); if (o.wide && this.ch.length === 2) this.add(run(), env, { ...o, side: true, gain: (o.gain || 0) + 20 * Math.log10(o.wide) }); return this;
  }
  /** Turbulence: noise broken into drifting patches, the way flames, wind and breath really sound. `count` narrow bands between lo and hi, each with its own wandering level and pitch. Same loudness as plain noise. */
  turb(lo, hi, env, { count = 12, q = 5, rate = 8, depth = 0.9, slope = -3, gain = 0, wide = 0.3, at = 0, mod = null, move = 0.09 } = {}) {
    const r = this.r, n = Math.min(this.n, Math.ceil((env.length ? env[env.length - 1][0] : this.n / SR) * SR) + CB), oct = Math.log2(hi / lo), k0 = Math.sqrt(1 / count), ks = Array.from({ length: count }, (_, j) => (oct * (j + 0.5)) / count), nrm = Math.sqrt(ks.reduce((a, o) => a + 10 ** ((slope * o) / 10), 0) / count);
    for (let j = 0; j < count; j++) {
      const f = lo * 2 ** (ks[j] + (r() - 0.5) * (oct / count)), x = noise('white', n, r), w = wander(n, rate * r.range(0.7, 1.4), r), pts = []; const m = Math.max(2, Math.ceil((n / SR) * rate * 0.7)); for (let i = 0; i <= m; i++) pts.push([(i / m) * (n / SR), f * (1 + move * r.gauss())]);
      filt(x, 'bp', pts, q); const g = (k0 * 10 ** ((slope * ks[j]) / 20)) / nrm / Math.sqrt((1.571 * f) / (q * SR * 0.5)); for (let i = 0; i < n; i++) x[i] *= g * (1 - depth + depth * 2.1 * w[i] * w[i]); if (mod) times(x, mod); this.add(x, env, { at, gain, pan: r.range(-wide, wide) });
    }
    return this;
  }
  tone(f, env, o = {}) { const n = Math.min(this.n, Math.ceil(env[env.length - 1][0] * SR) + CB), x = o.saw ? saw(f, n, this.r, o.wob, o.rate) : sine(f, n, o.phase || 0); if (o.tri) for (let i = 0; i < n; i++) x[i] = Math.asin(x[i]) * 0.6366; if (o.flt) for (const [t, fr, q] of o.flt) filt(x, t, fr, q); if (o.drive) drive(x, o.drive); if (o.mod) times(x, o.mod, o.depth ?? 1); return this.add(x, env, o); }

  /** One damped sine starting at time t. rise: pitch change over one decay time, noiseless start. */
  ping(t, f, tau, a, o = {}) {
    const s = Math.round(t * SR), n = Math.min(this.n - s, Math.ceil(tau * 7 * SR)); if (n <= 0 || f > 20000) return; const L = this.ch[0], R = this.ch[1], p = ((o.pan || 0) + 1) * Math.PI / 4, l = R ? Math.SQRT2 * Math.cos(p) * a : a, rr = R ? Math.SQRT2 * Math.sin(p) * a : 0, dec = Math.exp(-1 / (tau * SR)), att = Math.max(1, Math.round((o.att ?? 0.0006) * SR)), df = (f * (o.rise || 0)) / (tau * SR);
    let e = 1, ph = 0, fr = f; for (let i = 0; i < n; i++) { ph += fr / SR; fr += df; e *= dec; const v = sin1(ph) * e * (i < att ? i / att : 1) * (i > n - 64 ? (n - i) / 64 : 1); L[s + i] += v * l; if (R) R[s + i] += v * rr; }
  }
  /** Random event times that get rarer: `count` events from t0, about 63 percent of them within `spread` seconds. */
  scatter(count, t0, spread, fn) { for (let i = 0; i < count; i++) { const u = -Math.log(1 - this.r() * 0.985) * spread; fn(t0 + u, Math.exp(-u / (spread * 1.6)), i); } return this; }
  /** Water drops falling into water: air bubbles ring at 3/radius Hz and rise in pitch (van den Doel's model). */
  drops(count, t0, spread, lo, hi, gain, o = {}) { const g = 10 ** (gain / 20), r = this.r; return this.scatter(count, t0, spread, (t, e) => { const f = r.log(lo, hi), d = 0.13 * (f / 3) + 0.0072 * (f / 3) ** 1.5; this.ping(t, f, 1 / d, g * e * r.range(0.15, 1) ** 2 * Math.min(1.6, 1500 / f) ** 0.35, { rise: r() ** 2 * (o.rise ?? 0.14), pan: r.range(-1, 1) * (o.pan ?? 0.6), att: 0.0008 }); }); }
  /** Stones knocking: a hard click with three short, inharmonic modes. */
  rocks(count, t0, spread, lo, hi, gain, o = {}) { const g = 10 ** (gain / 20), r = this.r; return this.scatter(count, t0, spread, (t, e) => { const f = r.log(lo, hi), a = g * e * r.range(0.2, 1) ** 1.6, pan = r.range(-1, 1) * (o.pan ?? 0.5), tau = r.range(0.006, 0.016) * (900 / f) ** 0.35; this.ping(t, f, tau, a, { pan }); this.ping(t, f * r.range(1.42, 1.62), tau * 0.7, a * 0.7, { pan }); this.ping(t, f * r.range(2.2, 2.9), tau * 0.45, a * 0.55, { pan }); this.click(t, r.range(1500, 5000), r.range(0.0012, 0.004), a * 1.3, pan); }); }
  /** Very short noise burst round frequency f. */
  click(t, f, tau, a, pan = 0) { const n = Math.ceil(tau * 7 * SR), x = noise('white', n, this.r); filt(x, 'bp', f, 0.8); const d = Math.exp(-1 / (tau * SR)); let e = 3.2 * a; for (let i = 0; i < n; i++) { x[i] *= e * Math.min(1, i / 14) * (i > n - 48 ? (n - i) / 48 : 1); e *= d; } return this.add(x, 0, { at: t, pan }); }
  /** Glowing-wood style crackle: many clicks with a heavy-tailed size distribution. */
  crackle(rate, t0, t1, gain, o = {}) { const g = 10 ** (gain / 20), r = this.r; for (let t = t0; (t += -Math.log(1 - r()) / rate) < t1;) { const a = g * Math.min(5, (1 - r()) ** -0.45 - 0.75) * (o.env ? o.env(t) : 1); if (a > 0) this.click(t, r.log(o.lo ?? 900, o.hi ?? 6500), r.range(0.0006, 0.0032), a, r.range(-1, 1) * (o.pan ?? 0.7)); } return this; }
  /** Struck glass, metal or stone: modes = [[ratio, decay s, level], ...]. */
  strike(t, f, modes, gain, o = {}) { const g = 10 ** (gain / 20); for (const [k, tau, a] of modes) this.ping(t, f * k * (1 + (o.det || 0) * (this.r() - 0.5)), tau, g * a, o); return this; }

  /**
   * Throat of a big animal. An irregular pulse train (period and strength follow a chaotic map, so it breaks into rattles instead of buzzing) and breath noise
   * gated by it go through a long tube, whose close resonances tell the ear how big the animal is, then through moving mouth formants.
   * f0, tube (metres), rough and each formant frequency are point lists or numbers; form = [[freq, q, dB], ...]; breath 0..1 is the share of noise.
   * rough: 0 = clear tone, 0.3 = every second pulse differs (growly), above 0.5 = chaotic. A good roar moves through all of these.
   */
  voice({ f0, form, env, breath = 0.6, rough = 0.5, push = 2.2, at = 0, gain = 0, pan = 0, wide = 0, rattle = 0.5, tube = 0, ring = 0.5, dull = 1300 }) {
    const r = this.r, n = Math.min(this.n - Math.round(at * SR), Math.ceil(env[env.length - 1][0] * SR) + CB), c = curve(f0, n, 'f'), wob = wander(n, 13, r), slow = wander(n, 3.1, r), x = new Float32Array(n), nz = noise('pink', n, r); let p = 0, y = 0.3 + 0.4 * r(), a = 1, a0 = 1, per = 1; const rc = curve(rough, n);
    for (let i = 0; i < n; i++) {
      const q = rc[i >> 5]; p += (c[i >> 5] * per * (1 + (0.02 + 0.07 * q) * wob[i] + 0.06 * slow[i])) / SR; if (p >= 1) { p -= 1; y = Math.min(0.999, Math.max(0.001, (3.35 + 0.6 * q) * y * (1 - y) + 0.012 * (r() - 0.5))); a0 = a; a = 1 + q * 1.5 * (y - 0.62); per = 1 + q * 0.42 * (0.62 - y) + 0.02 * (r() - 0.5); }
      const e = Math.exp(-p * 5.2) * Math.min(1, p * 22), am = p < 0.05 ? a0 + (a - a0) * p * 20 : a, gate = 1 - rattle + rattle * 1.9 * Math.exp(-p * 2.6) * Math.min(1, p * 12); x[i] = (1 - breath) * am * (e * 1.5 - 0.27) + breath * nz[i] * 3.2 * gate * (0.5 + 0.5 * am);
    }
    drive(x, push);
    if (tube) { const L = curve(tube, n, 'f'), N = 1024, d = new Float32Array(N), al = 1 - Math.exp((-TAU * dull) / SR); let lp = 0; for (let i = 0; i < n; i++) { const D = Math.min(N - 3, (2 * L[i >> 5] * SR) / 343) * (1 + 0.02 * slow[i]), q = i - D, j = Math.floor(q), u = q - j, v = d[(j + N * 4) & (N - 1)] * (1 - u) + d[(j + 1 + N * 4) & (N - 1)] * u; lp += al * (v - lp); x[i] = d[i & (N - 1)] = x[i] - ring * lp; } const g = 1 - 0.45 * ring; for (let i = 0; i < n; i++) x[i] *= g; }
    const out = new Float32Array(n); for (const [f, q, d] of form) { const v = filt(x.slice(), 'bp', f, q), k = 10 ** (d / 20); for (let i = 0; i < n; i++) out[i] += v[i] * k; }
    this.add(out, env, { at, gain, pan }); if (wide && this.ch.length === 2) { const s = new Float32Array(n), dl = 331; for (let i = dl; i < n; i++) s[i] = out[i - dl]; this.add(s, env, { at, gain: gain + 20 * Math.log10(wide), side: true }); } return this;
  }

  /**
   * Stir everything added so far: slow, separate swells in neighbouring octaves, so that it moves like fire, wind or falling water instead of steady hiss.
   * rate in Hz, depth in dB, common = share of the movement all octaves have together. The first moments stay as they are.
   */
  stir(rate, depth, { common = 0.3, lo = 350, count = 5, from = 0.06 } = {}) {
    const r = this.r, n = this.n, fade = (i) => Math.min(1, Math.max(0, (i / SR - from) / 0.12)), all = wander(n, rate * 0.8, r);
    for (let j = 0; j < count; j++) {
      const w = wander(n, rate * r.range(0.75, 1.35), r), om = (TAU * lo * 2 ** j) / SR, c1 = -2 * Math.cos(om), al = Math.sin(om) / 2.2;
      for (const x of this.ch) { let z1 = 0, z2 = 0; for (let i = 0; i < n;) { const A = 10 ** ((depth * w[i] * fade(i)) / 40), k = 1 / (1 + al / A), b0 = (1 + al * A) * k, b1 = c1 * k, b2 = (1 - al * A) * k, a2 = (1 - al / A) * k; for (const e = Math.min(n, i + CB); i < e; i++) { const v = x[i], y = b0 * v + z1; z1 = b1 * v - b1 * y + z2; z2 = b2 * v - a2 * y; x[i] = y; } } }
    }
    for (const x of this.ch) for (let i = 0; i < n; i++) if (!(i & 31)) { const g = 10 ** ((depth * common * all[i] * fade(i)) / 20); for (let m = i; m < Math.min(n, i + CB); m++) x[m] *= g; } return this;
  }

  /** Last touches: remove DC and rumble below 28 Hz, soft-limit peaks, fade both ends. */
  done({ hp = 28, limit = 0.95, fadeIn = 0.0015, fadeOut = 0.012 } = {}) {
    const a = Math.round(fadeIn * SR), b = Math.round(fadeOut * SR), k = limit * 0.7;
    for (const x of this.ch) { if (hp) filt(filt(x, 'hp', hp), 'hp', hp * 0.7); for (let i = 0; i < x.length; i++) { const m = Math.abs(x[i]); if (m > k) x[i] = Math.sign(x[i]) * (k + (limit - k) * Math.tanh((m - k) / (limit - k))); if (i < a) x[i] *= i / a; const e = x.length - 1 - i; if (e < b) x[i] *= e / b; } } return this.ch;
  }
  /** Turn a rendered stretch into a seamless loop: the last xf seconds are folded over the start, with equal power for noise or equal gain for periodic tones. */
  loop(xf, tonal = false, hp = 28) { const m = Math.round(xf * SR), n = this.n - m; return this.ch.map((c) => { if (hp) filt(c, 'hp', hp); const o = c.slice(0, n); for (let i = 0; i < m; i++) { const u = i / m, a = tonal ? u : Math.sin((u * Math.PI) / 2), b = tonal ? 1 - u : Math.cos((u * Math.PI) / 2); o[i] = c[i] * a + c[n + i] * b; } return o; }); }
}
