// A sparse score that is made up as it goes: two slow drones and a big drum that speaks in short, uneven phrases with long rests.
// There is no bar line and no loop: phrase lengths, rests, accents and tempo are drawn at random and lean on the tension of the fight.
import { clamp, damp, lerp } from './lib/util.js';

export class Score {
  /** out: node to play into. loop(name, out) and shot(name, out, when, gain, rate) come from the engine. */
  constructor(ctx, out, loop, shot) { this.ctx = ctx; this.out = out; this.loop = loop; this.shot = shot; this.k = 0; this.t = 0; this.low = this.tense = null; this.reset(); }
  reset() { this.k = 0; this.tn = 0; this.wait = 7; this.left = 0; this.cell = []; this.i = 0; this.next = 0; this.swell = 24 + Math.random() * 16; this.quiet = 0; }
  /** Hold the drums back for a while, for example under a sting. */
  hush(sec) { this.quiet = Math.max(this.quiet, sec); this.left = 0; }
  /** A rising metal swell and a stroke: the fight has turned. */
  turn() { const t = this.ctx.currentTime; this.shot('swell', this.out, t, 1.15, 1); this.shot('drum', this.out, t + 3.35, 1.1, 0.9); this.swell = 30; }

  /** k: tension 0..1. dread: 0..1 brings in the dissonant layer. Both are smoothed here over several seconds. */
  update(dt, k, dread) {
    const now = this.ctx.currentTime; this.k = damp(this.k, k, k > this.k ? 0.5 : 0.22, dt); this.tn = damp(this.tn, dread, 0.4, dt); this.t += dt; this.quiet = Math.max(0, this.quiet - dt);
    this.low ??= this.loop('droneLow', this.out, 0); this.tense ??= this.loop('droneTense', this.out, 0); const sway = 0.8 + 0.2 * Math.sin(this.t * 0.31) * Math.sin(this.t * 0.173 + 1); // never two minutes alike
    this.low?.level(lerp(0.028, 0.1, this.k) * sway); this.tense?.level(0.09 * this.tn * lerp(0.55, 1, this.k) * (1.6 - sway));
    if ((this.swell -= dt * (0.5 + this.k)) < 0) { this.swell = 26 + Math.random() * 30; if (!this.quiet) this.shot('swell', this.out, now + 0.05, lerp(0.35, 0.9, Math.random() * this.k), lerp(0.9, 1.08, Math.random())); }
    if (this.quiet) return;
    if (this.left <= 0) { if ((this.wait -= dt) > 0) return; this._phrase(); this.next = Math.max(now + 0.06, this.next); }
    while (this.left > 0 && this.next < now + 0.2) this._stroke();
  }
  /** Draw a new phrase: an odd-sized cell of strokes that is altered each time it comes round. */
  _phrase() {
    const k = this.k, n = 3 + Math.floor(Math.random() * 5) + (k > 0.5 ? 2 : 0); this.cell = Array.from({ length: n }, (_, i) => (i === 0 ? 1 : Math.random() < 0.2 + 0.34 * k ? 0.45 + 0.4 * Math.random() : 0)); this.i = 0;
    this.left = Math.round(lerp(3, 17, k * k) + Math.random() * lerp(3, 9, k)); this.beat = lerp(0.78, 0.43, k) * lerp(0.92, 1.1, Math.random()); this.wait = lerp(8.5, 2.2, k) * lerp(0.6, 1.5, Math.random());
  }
  _stroke() {
    const c = this.cell, v = c[this.i], k = this.k, t = this.next + (Math.random() - 0.5) * 0.022; if (v) this.shot('drum', this.out, t, clamp(v * lerp(0.42, 0.95, k) * lerp(0.85, 1.1, Math.random()), 0, 1.1), v > 0.9 ? 1 : lerp(1.05, 1.3, Math.random())); else if (Math.random() < 0.12 + 0.55 * k) this.shot('tick', this.out, t, lerp(0.12, 0.4, k * Math.random()), lerp(0.85, 1.2, Math.random()));
    if (++this.i >= c.length) { this.i = 0; const j = 1 + Math.floor(Math.random() * (c.length - 1)); c[j] = c[j] ? 0 : 0.4 + 0.4 * Math.random(); if (Math.random() < 0.3) { if (c.length > 4 && Math.random() < 0.5) c.pop(); else c.push(0); } }
    this.next += this.beat * (1 + (Math.random() - 0.5) * 0.03); this.left--;
  }
}
