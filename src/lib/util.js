// Small maths helpers shared by every module. No dependencies on game state.
import * as THREE from 'three';

export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const remap = (v, a, b, c, d) => c + (d - c) * sat((v - a) / (b - a));
export const smooth = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
// Frame-rate independent approach: rate is in 1/s (bigger = snappier).
export const damp = (a, b, rate, dt) => lerp(a, b, 1 - Math.exp(-rate * dt));
export const wrapAngle = (a) => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const dampAngle = (a, b, rate, dt) => a + wrapAngle(b - a) * (1 - Math.exp(-rate * dt));
export const approach = (a, b, step) => (a < b ? Math.min(a + step, b) : Math.max(a - step, b));

export const ease = {
  inQuad: (t) => t * t,
  outQuad: (t) => 1 - (1 - t) * (1 - t),
  inOut: (t) => t * t * (3 - 2 * t),
  outCubic: (t) => 1 - (1 - t) ** 3,
  inCubic: (t) => t * t * t,
  outExpo: (t) => (t >= 1 ? 1 : 1 - 2 ** (-10 * t)),
  outBack: (t, s = 1.70158) => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2,
};

// Deterministic random numbers, so the world looks the same on every run.
export function rng(seed = 1) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.range = (lo, hi) => lo + (hi - lo) * r();
  r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * r());
  r.sign = () => (r() < 0.5 ? -1 : 1);
  r.pick = (arr) => arr[Math.floor(r() * arr.length)];
  r.gauss = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(TAU * r());
  return r;
}

// Yaw convention for the whole game: yaw 0 faces -Z, positive yaw turns left (counter-clockwise from above).
export const forwardOf = (yaw, out = new THREE.Vector3()) => out.set(-Math.sin(yaw), 0, -Math.cos(yaw));
export const rightOf = (yaw, out = new THREE.Vector3()) => out.set(Math.cos(yaw), 0, -Math.sin(yaw));
export const yawTo = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));

// Critically damped spring. s = {x, v}
export function spring(s, target, freq, dt, zeta = 1) {
  const w = freq * TAU, f = 1 + 2 * dt * zeta * w, ww = w * w, h = dt * ww, hh = dt * h;
  const det = 1 / (f + hh);
  const x = (f * s.x + dt * s.v + hh * target) * det;
  s.v = (s.v + h * (target - s.x)) * det;
  s.x = x;
  return x;
}

// Merge plain (non-interleaved) geometries that share the same attributes. Handles indexed and non-indexed input.
export function mergeGeometries(geos) {
  const names = Object.keys(geos[0].attributes);
  let vCount = 0, iCount = 0;
  for (const g of geos) { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; }
  const out = new THREE.BufferGeometry();
  for (const n of names) {
    const a0 = geos[0].attributes[n];
    const arr = new a0.array.constructor(vCount * a0.itemSize);
    let o = 0;
    for (const g of geos) {
      const a = g.attributes[n];
      if (!a) throw new Error('mergeGeometries: missing attribute ' + n);
      arr.set(a.array, o); o += a.array.length;
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, a0.itemSize, a0.normalized));
  }
  const idx = vCount > 65535 ? new Uint32Array(iCount) : new Uint16Array(iCount);
  let io = 0, vo = 0;
  for (const g of geos) {
    const n = g.attributes.position.count;
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.array[i] + vo;
    else for (let i = 0; i < n; i++) idx[io++] = i + vo;
    vo += n;
  }
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
