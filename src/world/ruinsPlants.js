// Green on the ruins: the layered crown of the cliff tree with its twigs, a second smaller umbrella tree, ivy and ferns on the rock.
import * as THREE from 'three';
import { Builder, leafDepth, leafMaterial, scatter } from './foliage.js';
import { FALLS, LIMBS, cliffX, cliffTop } from './ruinsSdf.js';
import { LAYOUT } from './layout.js';
import { frame, stumpTops, tops } from './ruinsShapes.js';
import { rng, lerp } from '../lib/util.js';

/** Bent tubes with a taper, sharing the attributes of the sculpted trunk (position, normal, ao). pts: [x, y, z, radius]. */
export function tubes(list) {
  const P = [], N = [], A = [], I = [], a = new THREE.Vector3(), t = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  for (const { pts, seg = 4, sides = 5 } of list) {
    const c = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2]))), n = (pts.length - 1) * seg, base = P.length / 3; u.set(1, 0, 0);
    for (let i = 0; i <= n; i++) { const k = i / n, q = k * (pts.length - 1), j = Math.min(pts.length - 2, Math.floor(q)), r = lerp(pts[j][3], pts[j + 1][3], q - j); c.getPoint(k, a); c.getTangent(k, t); u.addScaledVector(t, -u.dot(t)).normalize(); v.crossVectors(t, u); for (let s = 0; s < sides; s++) { const w = (s / sides) * Math.PI * 2, x = Math.cos(w), y = Math.sin(w), nx = u.x * x + v.x * y, ny = u.y * x + v.y * y, nz = u.z * x + v.z * y; P.push(a.x + nx * r, a.y + ny * r, a.z + nz * r); N.push(nx, ny, nz); A.push(0.85 + 0.15 * ny); } }
    for (let i = 0; i < n; i++) for (let s = 0; s < sides; s++) { const p = base + i * sides + s, q = base + i * sides + ((s + 1) % sides); I.push(p, q, p + sides, q, q + sides, p + sides); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('ao', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I); return g;
}

// Flat leaf pads of the big tree: [x, y, z, radius]. Open sky is left where the sun stands in the opening shot.
const PADS = [
  [16.6, 18.9, -23.6, 1.4], [18.3, 17.6, -23.2, 1.4], [20.4, 16.7, -22.9, 1.3], [22.6, 16.2, -22.8, 1.2], [24.4, 16.8, -23.0, 0.9], [17.6, 20.7, -23.0, 1.7], [19.8, 19.2, -23.4, 1.6], [21.6, 19.6, -22.4, 1.4], [19.0, 22.6, -22.8, 2.0], [21.6, 22.6, -23.4, 1.8], [23.8, 21.6, -21.6, 1.7], [24.4, 23.0, -20.2, 2.1], [23.2, 18.4, -24.2, 1.0],
  [24.9, 24.3, -28.2, 2.6], [27.2, 24.6, -25.6, 2.2], [21.9, 23.8, -26.2, 2.0], [25.4, 21.2, -25.2, 1.2], [27.6, 22.4, -22.4, 1.6],
  [30.9, 24.8, -21.0, 2.6], [33.2, 25.2, -24.0, 2.4], [36.4, 24.9, -24.0, 2.5], [38.2, 22.4, -29.8, 2.4], [35.6, 22.9, -28.0, 2.3], [29.4, 25.0, -31.4, 2.6], [30.6, 25.9, -27.4, 2.7], [33.0, 25.0, -30.4, 2.3], [34.4, 20.8, -22.6, 1.8], [36.2, 19.8, -26.2, 1.9], [34.0, 18.2, -24.2, 1.5], [33.2, 16.5, -24.6, 1.4], [35.2, 17.2, -25.0, 1.6], [33.8, 19.4, -25.2, 1.3],
];
// the smaller tree further left on the edge, and one that grows out of the wall half way up beside the falls
const T2 = { limbs: [[[25.4, 9.6, -37.4, 0.4], [25.1, 12.4, -37.4, 0.3], [24.8, 14.4, -37.3, 0.24], [23.9, 16.2, -37.2, 0.17], [22.6, 17.2, -37.0, 0.1]], [[24.8, 14.2, -37.3, 0.21], [25.8, 16.6, -37.6, 0.16], [27.0, 18.8, -37.8, 0.09]], [[24.3, 15.6, -37.2, 0.15], [24.6, 17.8, -36.4, 0.11], [24.9, 19.8, -36.0, 0.07]]], pads: [[21.2, 16.7, -36.6, 1.2], [22.3, 17.8, -37.2, 1.5], [23.3, 19.4, -37.0, 1.7], [24.7, 20.7, -36.7, 1.9], [26.4, 21.1, -37.2, 1.9], [27.9, 20.0, -37.6, 1.7], [29.1, 18.5, -37.4, 1.3], [25.2, 18.9, -35.8, 1.3], [23.4, 16.6, -36.2, 0.9], [27.2, 18.1, -36.8, 1.2]] };
const T3 = { limbs: [[[23.6, 4.4, -27.3, 0.3], [22.8, 5.9, -27.1, 0.22], [21.9, 7.0, -27.0, 0.15], [21.0, 7.5, -27.0, 0.08]], [[22.4, 6.4, -27.0, 0.15], [22.0, 7.4, -26.0, 0.08]], [[22.5, 6.3, -27.1, 0.15], [21.9, 7.6, -28.4, 0.08]]], pads: [[21.3, 8.4, -27.0, 1.5], [20.3, 7.8, -27.8, 1.1], [21.9, 7.9, -25.7, 1.1], [21.7, 8.3, -28.6, 1.2], [20.6, 7.6, -26.3, 1.0], [22.4, 9.0, -27.3, 1.2]] };

// loose growth on the edge behind the falls: the sun shines through it, just under its disc in the opening shot
const RIM = [[23.4, 12.9, -30.2, 1.3], [24.6, 14.0, -31.4, 1.5], [26.3, 13.6, -30.4, 1.4], [27.6, 14.6, -31.8, 1.5], [29.0, 13.9, -30.8, 1.3], [26.0, 15.3, -33.4, 1.5], [28.7, 13.4, -28.2, 1.1], [23.0, 14.6, -33.4, 1.5], [21.6, 12.6, -32.6, 1.4], [30.4, 14.6, -32.6, 1.4], [33.9, 14.6, -27.4, 1.4], [34.8, 16.0, -26.2, 1.6], [35.4, 14.4, -23.8, 1.6], [24.9, 16.1, -32.5, 1.5], [26.8, 16.6, -33.0, 1.6], [28.4, 16.0, -32.4, 1.5], [29.9, 16.4, -33.0, 1.4], [31.3, 16.2, -32.6, 1.2], [23.2, 15.6, -34.4, 1.4],
  // leaves close round the disc, so that only a small bright gap is left under the big branch
  [28.5, 19.4, -31.3, 1.25], [30.1, 18.3, -32.6, 1.3], [30.2, 17.2, -29.1, 1.3], [33.9, 18.9, -31.3, 1.4], [33.1, 20.3, -29.5, 1.3], [28.7, 19.5, -34.6, 1.4], [28.0, 20.8, -32.8, 1.3], [26.9, 20.2, -34.7, 1.4], [28.2, 18.9, -36.1, 1.4], [30.8, 21.8, -33.3, 1.1], [33.8, 22.3, -32.5, 1.2], [35.9, 20.2, -31.2, 1.4], [26.1, 19.4, -36.3, 1.4], [25.3, 20.7, -34.5, 1.2], [35.2, 21.9, -30.5, 1.3]];
/** Sprigs scattered through flat pads: dense enough for a shade, loose enough for the sun to come through. */
function sprigs(b, pads, k, lum) {
  const r = b.r, { sin, cos, sqrt, hypot, PI } = Math; for (const [x, y, z, R] of pads) { const n = Math.round(R * R * k + 4), soft = (X, Y, Z) => { const a = ((X - x) / R) * 0.9, c = 0.75 + (Y - y) * 0.8, d = ((Z - z) / R) * 0.9, l = hypot(a, c, d) || 1; return [a / l, c / l, d / l]; };
    for (let i = 0; i < n; i++) { const a = i * 2.39996 + r() * 0.9, q = sqrt((i + 0.5) / n), d = R * q * (0.9 + 0.2 * r()), h = (r() - 0.45) * 0.7, u = [cos(a) * (0.25 + 0.7 * q) + (r() - 0.5) * 1.1, 0.75 + (r() - 0.5) * 0.7, sin(a) * (0.25 + 0.7 * q) + (r() - 0.5) * 1.1], l = hypot(...u), t = lum * (0.82 + 0.36 * r()), w = r();
      b.card(0, [x + cos(a) * d, y + 0.22 * R * (1 - q * q) + h - 0.3 * q * q, z + sin(a) * d], [u[0] / l, u[1] / l, u[2] / l], 0.44 + 0.34 * r(), r() * PI * 2, { bulge: 0.18, soft, tint: [t * (1.12 + 0.5 * w), t * (1.06 + 0.2 * w), t * (0.8 - 0.1 * w)], sway: 0.05, gloss: 0.5, seg: 1, ao: Math.min(1, 0.55 + 0.5 * (h + 0.35) + 0.25 * q) }); } }
}
function twigs(R, limbs, pads, k = 1) {
  const out = []; for (const L of limbs) out.push({ pts: k < 1 ? L : L.filter((p, i) => p[3] < 0.25 || (L[i + 1] && L[i + 1][3] < 0.25)), sides: 7 }); // the sculpted part stops where limbs get thin
  for (const [x, y, z, r] of pads) { // from the closest limb below into the pad, then a fan under the leaves
    let best = null, bd = 1e9; for (const L of limbs) for (let i = 1; i < L.length; i++) { const p = L[i], d = Math.hypot(p[0] - x, (p[1] - y) * 0.8, p[2] - z) + (p[1] > y - 0.3 ? 3 : 0); if (d < bd) { bd = d; best = p; } }
    const b = best, w = Math.min(0.13 * k + 0.02, b[3] * 0.7), m = [lerp(b[0], x, 0.55) + R.range(-0.3, 0.3), lerp(b[1], y, 0.4) - 0.1, lerp(b[2], z, 0.5) + R.range(-0.3, 0.3)], c = [lerp(b[0], x, 0.85), y - 0.35 - r * 0.12, lerp(b[2], z, 0.85)]; if (bd > 0.9) out.push({ pts: [[b[0], b[1], b[2], w], [...m, w * 0.8], [...c, w * 0.55]], seg: 3 }); const n = Math.round(3 + r * 1.6);
    for (let i = 0; i < n; i++) { const a = (i / n) * 6.28 + R() * 0.8, l = r * R.range(0.6, 0.95); out.push({ pts: [[...c, w * 0.42], [c[0] + Math.cos(a) * l * 0.5 + (x - c[0]) * 0.5, y - 0.28 + R.range(-0.1, 0.1), c[2] + Math.sin(a) * l * 0.5 + (z - c[2]) * 0.5, w * 0.3], [x + Math.cos(a) * l, y - 0.05, z + Math.sin(a) * l, 0.012]], seg: 2, sides: 3 }); }
  }
  return out;
}
export function crowns(ctx) {
  const R = rng(31), b = new Builder(77); sprigs(b, PADS, 27, 1.2); sprigs(b, RIM, 18, 1.35); sprigs(b, T2.pads, 40, 0.75); sprigs(b, T3.pads, 34, 0.95); const leaves = new THREE.Mesh(b.geometry(), leafMaterial(ctx, { cut: true, wind: 1.2, thin: 2.8 })); leaves.customDepthMaterial = leafDepth(ctx); leaves.name = 'cliff tree leaves';
  return { wood: tubes([...twigs(R, LIMBS, PADS), ...twigs(R, T2.limbs, T2.pads, 0.45), ...twigs(R, T3.limbs, T3.pads, 0.45)]), leaves };
}

/** Random points of the sculpted cliff that pass a test, never closer together than gap metres. */
function pick(R, geos, count, gap, test, tries = count * 14) { const out = [], cells = new Map(), key = (x, y, z) => `${Math.floor(x / gap)},${Math.floor(y / gap)},${Math.floor(z / gap)}`; for (let i = 0; i < tries && out.length < count; i++) { const g = geos[Math.floor(R() * geos.length)], P = g.attributes.position.array, N = g.attributes.normal.array, k = Math.floor(R() * (P.length / 3)) * 3, o = { x: P[k], y: P[k + 1], z: P[k + 2], nx: N[k], ny: N[k + 1], nz: N[k + 2] }; if (!test(o)) continue; const c = key(o.x, o.y, o.z); if (cells.has(c)) continue; cells.set(c, 1); out.push(o); } return out; }
const noise = (x, y, z) => 0.5 + 0.25 * (Math.sin(x * 0.71 + y * 0.93 + 1.3) + Math.sin(z * 0.57 - y * 0.41 + Math.sin(z * 0.23) * 2)); // cheap patches
/** Metres sideways from the middle of the falls. */
const side = (o) => (o.x - FALLS.foot[0]) * FALLS.R[0] + (o.z - FALLS.foot[2]) * FALLS.R[1];

export function dressCliff(ctx, geos) {
  const R = rng(58), R2 = rng(77), group = new THREE.Group(), add = (kind, list, o) => group.add(scatter(ctx, kind, list, { sectors: 1, cast: false, lod: 1, ...o })), away = (o, d) => Math.abs(side(o) - 0.2) > d, facing = (o) => -o.nx * 0.9 + o.nz * 0.2 > 0.15;
  const ivy = pick(R, geos, 330, 0.8, (o) => o.y > 0.8 && away(o, 4.7) && facing(o) && Math.abs(o.ny) < 0.62 && noise(o.x, o.y, o.z) + 0.25 * (o.y / 13) > 0.42).map((o) => { const s = R.range(1.3, 2.5); return { ...o, x: o.x + o.nx * 0.04, z: o.z + o.nz * 0.04, s: [s, s * R.range(1.0, 1.5), s], yaw: R.range(-0.3, 0.3), hue: R.range(-0.5, 0.4), lum: R.range(0.7, 1.05) }; });
  // green on the dark wall between and beside the streams
  for (const o of pick(R, geos.slice(1, 4), 34, 0.5, (o) => { const s = side(o); return (Math.abs(s + 0.1) < 0.8 ? o.y > 6.8 && o.y < 11.9 : s > 4.0 && s < 5.6 && o.y > 3) && facing(o) && Math.abs(o.ny) < 0.7; }, 40000)) { const s = R.range(0.8, 1.5); ivy.push({ ...o, x: o.x + o.nx * 0.03, z: o.z + o.nz * 0.03, s: [s, s * R.range(1.0, 1.5), s], yaw: R.range(-0.3, 0.3), hue: R.range(-0.4, 0.3), lum: R.range(0.6, 0.95) }); }
  const ledges = pick(R, geos, 150, 0.85, (o) => o.ny > 0.72 && o.y > 0.7 && o.y < cliffTop(o.z) - 0.6 && away(o, 4.5) && cliffX(o.z) - o.x > -0.8), up = (o) => ({ x: o.x, y: o.y - 0.12, z: o.z });
  const bush = [], fern = [], leaf = [], palm = []; ledges.forEach((o, i) => { const q = up(o), h = R(); if (h < 0.48) { const s = R.range(0.55, 1.15); bush.push({ ...q, s: [s, s * R.range(0.8, 1.1), s], yaw: R() * 6, hue: R.range(-0.4, 0.6), lum: R.range(0.75, 1.05) }); } else if (h < 0.85) fern.push({ ...q, s: R.range(0.8, 1.5), yaw: R() * 6, hue: R.range(-0.2, 0.6) }); else if (i % 2) leaf.push({ ...q, s: R.range(0.9, 1.5), yaw: R() * 6 }); else palm.push({ ...q, s: R.range(0.6, 0.9), yaw: R() * 6 }); });
  // the jungle on the top edge: low cushions along the rim, higher growth to the south of the falls and at the far end
  const top = [], vines = [], crown = []; for (let z = -40.5; z < 15.5; z += R.range(0.55, 1.0)) { const s0 = side({ x: cliffX(z), z }) - 0.2, near = Math.abs(s0) < 4.3, X = cliffX(z), T = cliffTop(z); if (!near) { const s = R.range(0.7, 1.5); top.push({ x: X + R.range(-0.4, 0.5), y: T - 0.1, z, s: [s, s * R.range(0.7, 1.1), s], yaw: R() * 6, hue: R.range(-0.2, 0.8), lum: R.range(0.8, 1.1) }); if (R() < 0.75) vines.push({ x: X - R.range(0.5, 1.0), y: T + 0.1, z: z + R.range(-0.4, 0.4), s: [1.5, R.range(1.2, 4.2), 1.5], yaw: R() * 6, hue: R.range(-0.4, 0.3) }); }
    const tall = z > -16.4 ? 1 : z < -30 ? 0.45 : near ? 0 : 0.35; if (tall) for (let i = 0; i < 1 + tall * 3.2; i++) { const s = R.range(1.1, 1.9) * (0.7 + 0.4 * tall); crown.push({ x: X + 1.2 + R() * 3.4, y: T + 0.6 + R() * 4.8 * tall, z: z + R.range(-0.8, 0.8), s: [s, s * R.range(0.6, 0.85), s], yaw: R() * 6, hue: R.range(-0.5, 0.7), lum: R.range(0.65, 1.05) }); } }
  for (let z = -39; z < 14; z += R.range(0.8, 1.6)) { if (Math.abs(side({ x: cliffX(z), z }) - 0.2) < 5.2) continue; const x = cliffX(z) - R.range(2.3, 4.2), h = R(), s = R.range(0.8, 1.5), o = { x, y: -0.15, z, yaw: R() * 6, hue: R.range(-0.4, 0.4), lum: R.range(0.7, 1) }; if (h < 0.5) bush.push({ ...o, s: [s * 1.2, s, s * 1.2] }); else if (h < 0.85) fern.push({ ...o, s: s * 1.4 }); else leaf.push({ ...o, s: s * 1.2 }); }
  // trees that hold on to the wall left of the falls, in steps, as in the clip. The cliff's own shadow would hide them: in the clip their tops catch the sun
  const hold = []; for (const [z, y, w, n] of [[-28.0, 7.5, 2.3, 10], [-32.6, 6.6, 2.0, 8], [-36.4, 5.6, 2.2, 8], [-31.0, 4.0, 1.8, 7]]) for (let i = 0; i < n; i++) { const u = (i + 0.5) / n * 2 - 1, zz = z + u * w, s = R2.range(0.9, 1.5) * 1.50 * (1 - 0.3 * u * u), v = i % 2 ? R2.range(0.2, 1) : R2.range(-1, -0.2); hold.push({ x: cliffX(zz) - R2.range(0.6, 2.0), y: y + v * 0.75 - 1.0 * u * u, z: zz, s: [s, s * R2.range(0.55, 0.8), s], yaw: R2() * 6, hue: R2.range(-0.2, 0.3) + 0.4 * v, lum: v > 0 ? 1.80 : 0.35 }); }
  for (const [s0, n, y] of [[-2.8, -6.4, 12.7], [-1.6, -7.2, 12.9], [-0.6, -6.3, 12.7], [0.6, -7.0, 12.9], [-3.9, -5.6, 12.6], [1.8, -6.2, 12.8]]) { const s = R.range(1.0, 1.6), F = FALLS; top.push({ x: F.foot[0] + F.R[0] * s0 + F.N[0] * n, y, z: F.foot[2] + F.R[1] * s0 + F.N[1] * n, s: [s, s * R.range(0.8, 1.2), s], yaw: R() * 6, hue: R.range(-0.2, 0.5), lum: R.range(0.7, 1.0) }); } // round the foot of the tree
  for (const p of LAYOUT.pillars) if (p.id === 'P3' || p.id === 'P4') for (const t of tops(p)) { const y = frame(p).yaw; for (let i = 0; i < 5; i++) { const a = R.range(-0.9, 0.9) * t.w, b = (i % 2 ? 0.8 : R.range(-0.9, 0.6)) * t.d, s = R.range(0.26, 0.46); top.push({ x: t.x + a * Math.cos(y) + b * Math.sin(y), y: t.y - 0.1, z: t.z - a * Math.sin(y) + b * Math.cos(y), s: [s, s * 0.8, s], yaw: R() * 6, hue: R.range(0.2, 0.9), lum: R.range(0.9, 1.15) }); } } // tufts on the tall pillars
  add('ivy', ivy); add('bush', bush.filter((o) => o.y < 4)); add('bush', [...top, ...bush.filter((o) => o.y >= 4)], { lod: 2 }); add('fern', fern); add('broadleaf', leaf); add('palm', palm); add('vine', vines); add('canopy', crown, { lod: 2, cast: true }); add('canopy', hold, { lod: 1 }); group.children[group.children.length - 1].traverse((m) => { m.receiveShadow = false; }); return group;
}

/** Moss cushions on every open top, ivy and vines in the recess of P1 beside its carved front. The flowers up there belong to the jungle module. */
export function dressPillars(ctx) {
  const R = rng(91), group = new THREE.Group(), moss = [], vine = [], ivy = [], o = [0, 0, 0], put = (t, yaw, n, tall = 1, k = 1) => { for (let i = 0; i < n; i++) { const e = i % 3, a = e === 1 ? t.w * R.range(0.75, 0.98) * k * (i % 2 ? 1 : -1) : R.range(-0.9, 0.9) * t.w, b = e === 2 ? t.d * R.range(0.75, 0.98) * k : R.range(-0.9, 0.9) * t.d, s = R.range(0.6, 1.3) * k; moss.push({ x: t.x + a * Math.cos(yaw) + b * Math.sin(yaw), y: t.y - 0.06, z: t.z - a * Math.sin(yaw) + b * Math.cos(yaw), s: [s, s * R.range(0.6, 1.1) * tall, s], yaw: R() * 6, hue: R.range(-0.7, 0.0), lum: R.range(0.55, 0.95) }); } };
  for (const p of LAYOUT.pillars) for (const t of tops(p)) put(t, frame(p).yaw, Math.round(3 + 8 * t.w * t.d), p.id === 'P3' || p.id === 'P4' ? 2.6 : 1); for (const t of stumpTops(LAYOUT.rubble)) put(t, t.yaw, Math.round(4 + 12 * t.w * t.d), 1.8, 0.8);
  const p1 = LAYOUT.pillars[0], f = frame(p1), H = p1.size[1], nx = Math.sin(f.yaw), nz = Math.cos(f.yaw);
  for (const [x, y, z, l] of [[-1.5, H - 0.5, 0.58, 3.6], [-1.85, H - 0.55, 0.56, 2.6], [-1.4, H - 0.4, 0.84, 1.9], [-2.1, H - 0.5, 0.62, 4.2], [-2.7, H - 0.3, 0.86, 1.6], [-1.6, H - 2.4, 0.56, 2.4]]) { f.map(x, y, z, o); vine.push({ x: o[0], y: o[1], z: o[2], s: [1.1, l * 0.5, 1.1], yaw: f.yaw + R.range(-0.4, 0.4), hue: R.range(-0.2, 0.3), lum: 0.9 }); }
  for (let i = 0; i < 26; i++) { const y = H - 0.7 - 5.6 * R() ** 1.4; f.map(i % 7 ? R.range(-2.05, -1.35) : R.range(-3.0, -2.3), y, i % 7 ? 0.54 : 0.84, o); const s = R.range(0.55, 1.05); ivy.push({ x: o[0], y: o[1], z: o[2], nx, ny: 0, nz, s: [s, s * R.range(0.9, 1.4), s], yaw: R.range(-0.4, 0.4), hue: R.range(-0.1, 0.8), lum: R.range(0.85, 1.2) }); }
  for (let i = 0; i < 7; i++) { f.map(-1.3 + 0.17 * i, 4.86, 1.1, o); const s = R.range(0.5, 0.9); moss.push({ x: o[0], y: o[1] - 0.04, z: o[2], s: [s, s * 1.3, s], yaw: R() * 6, hue: R.range(-0.5, 0.2), lum: 1.0 }); }
  group.add(scatter(ctx, 'moss', moss, { sectors: 1, cast: false, lod: 1 }), scatter(ctx, 'vine', vine, { sectors: 1, cast: false, lod: 1 }), scatter(ctx, 'ivy', ivy, { sectors: 1, cast: false, lod: 1 })); for (const g of group.children.slice(1)) g.traverse((m) => { m.receiveShadow = false; }); return group;
}
