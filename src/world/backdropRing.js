// The landmark: a gigantic broken ring of carved blocks floating over the valley, and the rock shards that hang round it.
// Block layout was read from the clip by unwrapping the ring into angle and radius. Angles in degrees, counter-clockwise from the right.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { worldMaterial } from './materials.js';
import { AIR, airUniforms } from './backdropAir.js';
import { SUN_VISIBLE } from './backdropSky.js';
import { rng, clamp, smooth, TAU } from '../lib/util.js';
import { noise3, fbm3 } from '../lib/sdf.js';

const RAD = Math.PI / 180, V = THREE.Vector3;
// Pose fitted to the inlay in frame 0 of the clip (0.6 px error): it leans back, is turned a little and hangs lower than LAYOUT says. SIZE scales the block tables
const LEAN = 21.9, TURN = -5.5, SIZE = 0.976, CENTER = new V(LAYOUT.portal.pos[0] - 0.2, LAYOUT.portal.pos[1] - 3.6, LAYOUT.portal.pos[2]), GOLD = 12.95;   // GOLD: radius of the glowing inlay
const POSE = new THREE.Matrix4().makeRotationY(TURN * RAD).multiply(new THREE.Matrix4().makeRotationX(-LEAN * RAD)).setPosition(CENTER).scale(new V(SIZE, SIZE, SIZE)), FACE = new V(0, 0, 1).transformDirection(POSE);

// outer band: a0, a1, r0, r1, front height z
const OUTER = [
  [-72, -62, 13.5, 16.6, 2.2], [-62, -47, 13.5, 15.3, 2.3], [-62, -48, 15.3, 17.1, 2.0], [-47, -31, 13.5, 15.2, 2.4], [-47, -33.5, 15.2, 17.3, 2.1], [-31, -16.5, 13.5, 15.2, 2.3], [-33.5, -21, 15.2, 17.0, 2.6], [-21, -13.5, 14.9, 16.2, 1.7],
  [-14.5, -8, 13.5, 15.1, 2.0], [-8, 0.6, 13.5, 15.2, 2.5], [-8.6, 0.2, 15.2, 16.9, 2.2], [3, 14.3, 13.6, 15.7, 3.1], [3.2, 14.3, 15.7, 17.75, 2.8], [14.6, 24.6, 13.6, 15.7, 2.9], [14.6, 23.4, 15.7, 17.6, 3.2],
  [24.8, 37.6, 13.4, 14.25, 1.9], [38, 59.6, 13.4, 15.05, 2.6], [39, 54.6, 15.05, 16.3, 3.0], [54.8, 59.6, 15.05, 15.9, 2.2], [60.2, 82, 13.4, 14.9, 2.3], [60.2, 82.4, 14.9, 16.5, 2.8],
  [87, 98, 13.6, 15.1, 2.5], [87.2, 98, 15.1, 16.35, 2.2], [98.2, 118.4, 15.0, 16.75, 2.9], [98.2, 109, 13.3, 15.0, 2.4], [109.2, 117.6, 13.1, 15.0, 1.8],
  [118.6, 130.8, 13.4, 15.2, 2.0], [125, 135, 15.2, 17.05, 2.5], [131, 142, 13.5, 15.3, 2.4], [135.2, 146.4, 15.3, 17.4, 2.9], [142.2, 151.8, 13.5, 15.35, 2.2], [146.6, 151.8, 15.35, 17.0, 2.4],
  [152.2, 168, 13.5, 15.6, 3.0], [152.4, 168, 15.6, 17.75, 2.7], [169.6, 180, 13.5, 15.6, 2.5], [169.6, 178.4, 15.6, 17.5, 2.9], [180.2, 190, 13.5, 15.4, 2.7], [178.6, 190.4, 15.4, 18.6, 3.3], [190.6, 196, 15.0, 17.1, 1.8],
  [190.6, 208, 13.4, 15.9, 2.2], [208.4, 226, 13.4, 16.1, 2.4], [226.4, 243, 13.4, 16.5, 2.1],
];
// inner band: a0, a1, innermost radius. Every entry becomes two or three steps that sink away from the viewer.
const INNER = [[-72, -62, 9.8], [-62, -45, 9.6], [-45, -27, 9.3], [-27, 0.4, 9.2], [1.6, 17, 9.6], [17.2, 38, 9.8], [38.4, 55.6, 9.8], [56, 68, 10.2], [68.2, 80.8, 11.6], [95, 107.6, 11.3], [107.8, 114.4, 12.0], [118.6, 130, 11.5], [130.2, 142.6, 11.0], [143, 156, 11.1], [156.4, 168, 10.9], [170, 186.4, 10.2], [187, 205, 10.6], [205.4, 222, 10.3], [222.4, 242, 10.1]];
const CORE = [[-74, -16, 10.9], [-15.4, 0.8, 10.9], [1.8, 37.8, 11], [38.2, 60, 11], [60.4, 81.4, 11.9], [87.6, 117, 12.1], [118.2, 142, 11.7], [142.4, 168.4, 11.4], [169.4, 208, 10.9], [208.4, 245, 10.9]];
// lit arcs of the inlay: from, to, brightness
const ARCS = [[-70, -17.5, 1], [-11.5, -2, 0.9], [3.4, 37.5, 1], [45, 56, 0.35], [60.5, 81, 1], [118.8, 167.5, 1], [169.8, 188, 1], [190, 199, 0.4], [202, 236, 0.8]];

/** One carved block as a closed (backless) box with worn bevels, bent round the ring. Returns plain arrays. */
function block(out, a0, a1, r0, r1, z0, z1, R, { tint = 1, seg = 1.5, bevel = 0.16, panel = 0, joint = 0.06 } = {}) {
  const rm = (r0 + r1) / 2, am = ((a0 + a1) / 2) * RAD, H = [((a1 - a0) / 2) * RAD * rm - joint, (r1 - r0) / 2 - joint * 0.7, (z1 - z0) / 2], zm = (z0 + z1) / 2, seed = R() * 97;
  const lines = (h, s, last) => { const l = [-h, -h + bevel], n = Math.max(1, Math.round((2 * h - 2 * bevel) / s)); for (let i = 1; i < n; i++) l.push(-h + bevel + ((2 * h - 2 * bevel) * i) / n); l.push(h - bevel, h); return last ? last(l) : l; };
  const L = [lines(H[0], seg), lines(H[1], seg), [-H[2], H[2] - Math.min(2.2, H[2]), H[2] - 0.75, H[2] - bevel, H[2]]], N = L.map((l) => l.length), id = new Map(), base = out.p.length / 3;
  // a few broken corners and edges: anything beyond a cutting plane is pushed back onto it
  const cuts = []; for (let c = 0, n = Math.floor(R() * 3.6); c < n; c++) { const s = [R.sign(), R.sign(), 1], k = [R.range(0.35, 1), R.range(0.35, 1), R.range(0.3, 1)], l = Math.hypot(...k), nrm = k.map((v, i) => (v * s[i]) / l), d = Math.abs(nrm[0]) * H[0] + Math.abs(nrm[1]) * H[1] + Math.abs(nrm[2]) * H[2]; cuts.push([...nrm, d - R.range(0.12, 0.55)]); }
  const vert = (i, j, k) => {
    const key = i + 64 * (j + 64 * k); let v = id.get(key); if (v !== undefined) return v; v = out.p.length / 3; id.set(key, v);
    const p = [L[0][i], L[1][j], L[2][k]], q = p.map((x, a) => clamp(x, -H[a] + bevel, H[a] - bevel)); let d = p.map((x, a) => x - q[a]), l = Math.hypot(...d); const e = (d[0] ? 1 : 0) + (d[1] ? 1 : 0) + (d[2] ? 1 : 0);
    if (e > 1) d = d.map((x) => (x / l) * bevel); const o = q.map((x, a) => x + d[a]); let chip = 0;
    for (const c of cuts) { const t = o[0] * c[0] + o[1] * c[1] + o[2] * c[2] - c[3]; if (t > 0) { o[0] -= c[0] * t; o[1] -= c[1] * t; o[2] -= c[2] * t; chip = 1; } }
    // weathering: gentle waves on faces, deeper bites along the edges
    const n1 = fbm3(o[0] * 0.55 + seed, o[1] * 0.55, o[2] * 0.55, 3), n2 = noise3(o[0] * 1.9 + seed, o[1] * 1.9, o[2] * 1.9), w = 0.035 * n1 + (e > 1 ? -0.13 * Math.max(0, n2 + 0.1) : 0.012 * n2), f = l > 1e-6 ? d.map((x) => x / (Math.hypot(...d) || 1)) : [0, 0, 1];
    for (let a = 0; a < 3; a++) o[a] += f[a] * w;
    const ang = am + o[0] / rm, rad = rm + o[1]; out.p.push(Math.cos(ang) * rad, Math.sin(ang) * rad, zm + o[2]);
    const depth = smooth(-0.2, 1, (o[2] + H[2]) / (2 * H[2])), front = k >= 3; out.ao.push(front ? (e > 1 ? 0.95 : 1) : 0.30 + 0.6 * depth * depth);
    const wear = (e > 1 ? 1.14 : 1) * (chip ? 1.12 : 1) * tint * (0.94 + 0.2 * n1); out.c.push(wear, wear * 0.99, wear * 0.97); out.b.push(front ? p[0] : 0, front ? p[1] : 0, front ? (panel ? -H[0] : H[0]) : 0, front ? H[1] : 0); return v;
  };
  const quad = (a, b, c, d) => out.i.push(a, c, b, a, d, c);   // (along, radial, depth) is a left-handed frame, hence the order
  for (let i = 0; i < N[0] - 1; i++) for (let j = 0; j < N[1] - 1; j++) quad(vert(i, j, 4), vert(i + 1, j, 4), vert(i + 1, j + 1, 4), vert(i, j + 1, 4));
  for (let k = 0; k < 4; k++) { for (let i = 0; i < N[0] - 1; i++) { quad(vert(i, 0, k), vert(i + 1, 0, k), vert(i + 1, 0, k + 1), vert(i, 0, k + 1)); const t = N[1] - 1; quad(vert(i + 1, t, k), vert(i, t, k), vert(i, t, k + 1), vert(i + 1, t, k + 1)); } for (let j = 0; j < N[1] - 1; j++) { quad(vert(0, j + 1, k), vert(0, j, k), vert(0, j, k + 1), vert(0, j + 1, k + 1)); const t = N[0] - 1; quad(vert(t, j, k), vert(t, j + 1, k), vert(t, j + 1, k + 1), vert(t, j, k + 1)); } }
  return base;
}

/** A faceted rock lozenge (half sizes w, h, d): the exact solid inside a dozen planes, steep flanks and pointed ends. Every face keeps its own flat normal. */
function shardLobe(R, w, h, d, { sides = 6, waist = 0.12, tip = 1 } = {}) {
  const P = [], a0 = R() * TAU, add = (a, e, dist) => P.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), dist]);
  // flanks lean in towards both ends, so the widest place sits a little above the middle; the ends are cut by three planes each, steeper below
  for (let i = 0; i < sides; i++) { const a = a0 + ((i + R.range(-0.22, 0.22)) / sides) * TAU, r = Math.hypot(Math.cos(a) * w, Math.sin(a) * d) * R.range(0.84, 1), lo = Math.atan2(w * R.range(0.15, 0.55), h), hi = Math.atan2(w * R.range(0.1, 0.5), h), y = h * waist * R.range(0.2, 1.6); add(a, hi, r * Math.cos(hi) + y * Math.sin(hi)); add(a, -lo, r * Math.cos(lo) - y * Math.sin(lo)); }
  for (const s of [1, -1]) { const b0 = R() * TAU; for (let i = 0; i < 3; i++) { const a = b0 + ((i + R.range(-0.3, 0.3)) / 3) * TAU, e = Math.atan2(w, h * R.range(0.3, 0.75) * (s < 0 ? 2 : 1)), off = tip * R.range(-0.1, 0.28) * w; add(a, s * e, h * Math.sin(e) + off * Math.cos(e)); } }
  // corners: points where three planes meet and no other plane cuts them away
  const n = P.length, face = P.map(() => []), pos = [], nor = [], idx = [], tone = [], rim = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const [a, b, c] = [P[i], P[j], P[k]], bc = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]], det = a[0] * bc[0] + a[1] * bc[1] + a[2] * bc[2]; if (Math.abs(det) < 1e-5) continue;
    const ca = [c[1] * a[2] - c[2] * a[1], c[2] * a[0] - c[0] * a[2], c[0] * a[1] - c[1] * a[0]], ab = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], p = [0, 1, 2].map((q) => (a[3] * bc[q] + b[3] * ca[q] + c[3] * ab[q]) / det);
    if (P.every((q) => q[0] * p[0] + q[1] * p[1] + q[2] * p[2] <= q[3] + 1e-4 * h)) for (const f of [i, j, k]) if (!face[f].some((o) => Math.hypot(o[0] - p[0], o[1] - p[1], o[2] - p[2]) < 1e-3 * h)) face[f].push(p); }
  face.forEach((L, f) => { if (L.length < 3) return; const N = P[f], c = [0, 1, 2].map((q) => L.reduce((s, p) => s + p[q], 0) / L.length), u = [L[0][0] - c[0], L[0][1] - c[1], L[0][2] - c[2]], v = [N[1] * u[2] - N[2] * u[1], N[2] * u[0] - N[0] * u[2], N[0] * u[1] - N[1] * u[0]], ang = (p) => Math.atan2((p[0] - c[0]) * v[0] + (p[1] - c[1]) * v[1] + (p[2] - c[2]) * v[2], (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1] + (p[2] - c[2]) * u[2]);
    L.sort((p, q) => ang(p) - ang(q)); const b0 = pos.length / 3, t = R.range(0.80, 1.20), m = L.length; for (const p of [c, ...L]) { pos.push(...p); nor.push(N[0], N[1], N[2]); tone.push(t); rim.push(p === c ? 1 : 0); } for (let i = 0; i < m; i++) idx.push(b0, b0 + 1 + i, b0 + 1 + ((i + 1) % m)); });
  return { pos, nor, idx, tone, rim };
}

// Shards as they hang in the clip: pixel position in the opening frame, height in pixels, width/height, distance from the camera, roll
const SHARDS = [[611.7, 22, 27, 0.5, 90, 0.12], [626, 39, 17, 0.55, 97, 0.2], [590, 79, 55, 0.6, 84, 0.18], [609, 98, 12, 0.42, 88, 0.1], [597, 135, 33, 0.38, 80, -0.05], [607, 146, 12, 0.5, 86, 0], [626, 146, 28, 0.5, 82, -0.3], [774, 36, 30, 0.42, 86, 0], [807, 72, 28, 0.44, 90, 0.05], [826, 60, 25, 0.75, 95, -0.5], [843, 107, 17, 0.6, 93, 0.1], [830, 123, 13, 0.55, 88, 0], [749, 158, 27, 0.5, 74, 0.06], [802, 156, 9, 0.9, 85, 0.4], [818, 148, 11, 0.75, 87, -0.4], [924, 33, 50, 0.44, 88, 0.22], [900, 45, 13, 0.7, 92, 0], [882.7, 4, 13, 0.7, 84, 0], [883, 14, 4, 0.8, 84, 0.4], [936.7, 97, 9, 0.6, 82, 0], [937, 110, 17, 0.36, 82, 0.03], [703.7, 140, 7, 0.6, 90, 0.2],
  [690, -34, 22, 0.5, 92, 0.3], [842, -28, 30, 0.45, 96, -0.2], [560, -20, 16, 0.55, 88, 0.1], [965, 70, 9, 0.6, 96, 0.3], [652, 176, 9, 0.7, 84, 0.5], [724, 118, 5, 0.7, 100, 0], [980, -30, 26, 0.5, 90, -0.15], [780, -70, 34, 0.5, 90, 0.1], [630, -60, 20, 0.5, 100, 0.4], [893, -52, 18, 0.6, 86, 0.3]];

/** World position that shows at pixel (x, y) of the opening frame when it is D metres in front of the camera (measured on the ground). */
export function fromOpening(x, y, D, out = new V()) {
  const C = LAYOUT.camera, f = 360 / Math.tan((C.fov / 2) * RAD), a = (x - 640) / f, b = (360 - y) / f, c = Math.cos(C.pitch), s = Math.sin(C.pitch); const wy = b * c + s, wz = b * s - c, k = D / Math.hypot(a, wz); return out.set(C.pos[0] + a * k, C.pos[1] + wy * k, C.pos[2] + wz * k);
}

export function createRing(ctx) {
  const R = rng(77), out = { p: [], n: [], i: [], ao: [], c: [], b: [], m: [] };
  for (const [a0, a1, r0] of CORE) block(out, a0, a1, r0, 15.3, -2.6, 1.15, R, { tint: 0.55, seg: 2.2, bevel: 0.2 });
  for (const [a0, a1, r0, r1, z] of OUTER) block(out, a0 + R.range(-0.2, 0.2), a1 + R.range(-0.2, 0.2), r0, r1 + R.range(-0.12, 0.22), -2.4 + R.range(-0.5, 0.3), z + R.range(-0.2, 0.2), R, { tint: R.range(0.74, 1.26), panel: (r1 - r0) > 1.5 && R() < 0.3 ? 1 : 0, bevel: R.range(0.05, 0.09) });
  for (const [a0, a1, rIn] of INNER) {
    const steps = [[11.75, 12.62, 1.62], [10.75, 11.75, 0.75], [Math.min(rIn, 10.4), 10.75, -0.25]];
    for (const [r0, r1, z] of steps) { if (r1 - Math.max(r0, rIn) < 0.25) continue; const cut = R() < 0.55 && a1 - a0 > 9 ? a0 + (a1 - a0) * R.range(0.35, 0.65) : null; for (const [b0, b1] of cut ? [[a0, cut - 0.15], [cut + 0.15, a1]] : [[a0, a1]]) block(out, b0, b1, Math.max(r0, rIn + R.range(0, 0.25)), r1, -2.3 + R.range(-0.2, 0.3), z + R.range(-0.14, 0.14), R, { tint: R.range(0.76, 1.2), bevel: 0.06, seg: 1.8 }); }
  }
  block(out, 25, 34, 7.9, 9.4, -1.6, 0.3, R, { tint: 0.8, bevel: 0.2 }); block(out, 34, 47, 8.0, 9.0, -1.9, -0.2, R, { tint: 0.75, bevel: 0.2 }); block(out, -20, -5, 8.6, 9.4, -2, 0, R, { tint: 0.85 }); block(out, 152, 160, 9.9, 10.5, -1.6, 0.4, R, { tint: 0.9 }); block(out, 22.5, 27, 16.2, 17.4, -0.6, 1.6, R, { tint: 0.95, bevel: 0.3 });
  // smooth, area weighted normals: big faces stay flat, bevels catch the light
  const nv = out.p.length / 3, nor = new Float32Array(nv * 3), P = out.p; for (let t = 0; t < out.i.length; t += 3) { const [a, b, c] = [out.i[t] * 3, out.i[t + 1] * 3, out.i[t + 2] * 3], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, b, c]) { nor[v] += x; nor[v + 1] += y; nor[v + 2] += z; } }
  const M = POSE, v = new V(), n = new V(), pos = [], nrm = [], pivot = [], ao = out.ao, col = out.c, blk = out.b, idx = out.i;
  for (let i = 0; i < nv; i++) { v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(M); n.set(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]).normalize().transformDirection(M); pos.push(v.x, v.y, v.z); nrm.push(n.x, n.y, n.z); pivot.push(0, 0, 0, -1); }
  // shards: one to three lozenges fused together, all in the same mesh; the vertex shader lets each one drift about its pivot
  const f = 360 / Math.tan(25 * RAD), q = new THREE.Quaternion(), at = new V(), e = new THREE.Euler();
  const shard = (at, h, k, roll) => {
    const big = h > 3.2, tint = R.range(0.75, 1.05), seed = R() * 10; q.setFromEuler(e.set(R.range(-0.1, 0.1), R.range(-0.5, 0.5), roll)); const lobes = big ? 3 : k > 0.5 && h > 1.4 ? 2 : 1, wide = lobes > 1 ? 0.86 : 1;
    for (let l = 0; l < lobes; l++) { const s = l ? R.range(0.42, 0.58) : 1, g = shardLobe(R, h * k * 0.5 * wide * (l ? 0.55 : 1), h * 0.5 * s, h * k * 0.42 * (l ? 0.62 : 1)), side = l === 1 ? -1 : 1, ox = l ? side * h * k * 0.32 : 0, oz = l ? R.range(-0.05, 0.25) * h * k : 0, oy = l ? (l === 1 ? R.range(-0.22, -0.05) : R.range(0.05, 0.2)) * h : 0, b0 = pos.length / 3;
      for (let i = 0; i < g.pos.length; i += 3) { v.set(g.pos[i] + ox, g.pos[i + 1] + oy, g.pos[i + 2] + oz); n.set(g.nor[i], g.nor[i + 1], g.nor[i + 2]); v.applyQuaternion(q).add(at); n.applyQuaternion(q); pos.push(v.x, v.y, v.z); nrm.push(n.x, n.y, n.z); pivot.push(at.x, at.y, at.z, seed); ao.push(0.9); const t = tint * g.tone[i / 3]; col.push(t, t * 0.97, t * 0.92); blk.push(g.rim[i / 3], 0, 0, 0); }
      for (const i of g.idx) idx.push(i + b0); }
  };
  for (const [x, y, hp, k, D, roll] of SHARDS) shard(fromOpening(x, y, D, at), (hp / f) * D, k, roll);
  const g = new THREE.BufferGeometry(), A = (name, a, s) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, s)); A('position', pos, 3); A('normal', nrm, 3); A('ao', ao, 1); A('color', col, 3); A('aBlk', blk, 4); A('aPivot', pivot, 4); g.setIndex(idx);

  const air = airUniforms(ctx), m = worldMaterial(ctx, { set: 'stone', scale: 0.3, moss: 0.42, wet: 0, bump: 1.5, vao: true, vcolor: true, tint: 0xd8dade, extra: { key: 'backdrop-ring',
    uniforms: { ...air, uRingInv: { value: M.clone().invert() }, uSunV: { value: SUN_VISIBLE }, uArcs: { value: ARCS.map(([a, b, k]) => new V(a * RAD, b * RAD, k)) } },
    vertHead: 'attribute vec4 aBlk, aPivot; varying vec4 vBlk; uniform mat4 uRingInv; uniform float uTime; varying vec4 vRing;\nvec3 spinAbout(vec3 p, vec3 k, float a){ float c = cos(a), s = sin(a); return p*c + cross(k, p)*s + k*dot(k, p)*(1.0 - c); }',
    vert: `vBlk = aBlk; vRing = vec4((uRingInv*vec4(position, 1.0)).xyz, step(aPivot.w, -0.5));
      if(aPivot.w > -0.5){ float s = aPivot.w; vec3 k = normalize(vec3(sin(s*7.1)*0.35, 1.0, cos(s*5.3)*0.35)); float a = sin(uTime*(0.045 + 0.02*fract(s*3.7)) + s*9.0)*0.22 - sin(s*9.0)*0.22; transformed = aPivot.xyz + spinAbout(position - aPivot.xyz, k, a); objectNormal = spinAbout(normal, k, a); transformed.y += (sin(uTime*(0.11 + 0.05*fract(s*1.9)) + s*4.0) - sin(s*4.0))*0.22; vNormal = normalize(normalMatrix*objectNormal); }`,
    fragHead: `${AIR}\nvarying vec4 vBlk, vRing; uniform vec3 uSunV, uArcs[${ARCS.length}]; float gGold = 0.0, gHeat = 0.0, gRim = 0.0;
      float frame(vec2 p, vec2 h){ vec2 q = abs(p) - h; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0); }`,
    albedo: `if(vRing.w > 0.5){ float r = length(vRing.xy), a = atan(vRing.y, vRing.x); float fr = smoothstep(0.75, 0.95, dot(wNg, vec3(${FACE.toArray().map((x) => x.toFixed(4))})));
      float lit = 0.0; for(int i=0;i<${ARCS.length};i++){ vec3 q = uArcs[i]; float b = a < q.x - 0.1 ? a + 6.2831853 : a; lit = max(lit, q.z*smoothstep(q.x, q.x + 0.012, b)*smoothstep(q.y, q.y - 0.012, b)); }
      float groove = fr*(1.0 - smoothstep(0.30, 0.42, abs(r - ${(GOLD + 0.03).toFixed(3)})))*(1.0 - smoothstep(1.30, 1.55, vRing.z)); float wob = texture(uNoise3D, vec3(a*1.7, r*0.05, 0.3)).r;
      wAlb = mix(wAlb, wAlb*vec3(1.25, 0.72, 0.42), groove*0.7); gGold = groove*lit*clamp((0.095 - abs(r - ${GOLD}) + (wob - 0.5)*0.03)/max(fwidth(r), 0.004) + 0.5, 0.0, 1.0);   // filtered over the pixel: the line is less than two pixels wide in the opening shot
      gHeat = lit*exp(-abs(r - ${GOLD})*2.6)*step(0.9, vRing.z);
      wAlb = pow(max(wAlb/0.15, 0.0), vec3(1.35))*vec3(0.122, 0.139, 0.134);
      // dark joints and worn, paler edges tell the blocks apart from far away
      float on = fr*step(0.02, abs(vBlk.z)), ed = min(abs(vBlk.z) - abs(vBlk.x), vBlk.w - abs(vBlk.y)) + (texture(uNoise3D, vRing.xyz*0.21).r - 0.5)*0.22, seam = on*(1.0 - smoothstep(0.02, 0.17, ed)), worn = on*smoothstep(0.12, 0.20, ed)*(1.0 - smoothstep(0.24, 0.50, ed)); vec2 rd = vRing.xy/r, sd = vBlk.w - abs(vBlk.y) < abs(vBlk.z) - abs(vBlk.x) ? rd*sign(vBlk.y) : vec2(-rd.y, rd.x)*sign(vBlk.x); float to = dot(sd, vec2(0.5, 0.866));
      float pat = texture(uNoise3D, vRing.xyz*0.075 + 0.4).r, shd = on*(1.0 - smoothstep(0.1, 0.6, ed))*smoothstep(0.1, 0.9, -to); wAlb *= (1.0 - 0.80*seam - 0.26*shd + 0.62*worn*smoothstep(-0.1, 0.8, to)*smoothstep(0.34, 0.60, pat))*mix(0.70, 1.30, smoothstep(0.30, 0.70, texture(uNoise3D, vRing.xyz*0.034).r)); wAO *= 1.0 - 0.6*seam; gRim = worn*smoothstep(0.25, 0.95, to)*smoothstep(0.46, 0.66, pat);
      if(vBlk.z < -0.02 && fr > 0.0){ vec2 h = vec2(-vBlk.z, vBlk.w); float d = frame(vBlk.xy, h - 0.45), gr = fr*max(1.0 - smoothstep(0.03, 0.10, abs(d)), 0.7*(1.0 - smoothstep(0.02, 0.08, abs(abs(vBlk.x) - h.x*0.45)))*step(d, 0.0)); wAlb *= 1.0 - 0.38*gr; } }
    else { // shards: broad facets, lit from the right, with thin worn edges
      wN = normalize(mix(wN, wNg, 0.6)); float k = smoothstep(-0.35, 0.80, dot(wNg, vec3(0.86, 0.35, 0.10))), e = 1.0 - smoothstep(0.03, 0.16, vBlk.x + (texture(uNoise3D, vWP*0.35).r - 0.5)*0.12); wAlb = pow(max(mix(vec3(dot(wAlb, vec3(0.3333))), wAlb, 0.35)/0.15, 0.0), vec3(1.25))*vec3(0.080, 0.090, 0.100)*mix(vec3(0.56, 0.57, 0.58), vec3(2.05, 1.75, 1.32), k*k)*(1.0 + e*(0.30 + 1.5*k)); gRim = e*smoothstep(0.45, 0.95, k)*1.6; }`,
    emissive: 'totalEmissiveRadiance += vec3(3.3, 1.75, 0.36)*gGold*(0.92 + 0.08*sin(uTime*0.9)) + vec3(0.50, 0.21, 0.05)*gHeat*wAlb*2.4 + vec3(0.34, 0.21, 0.085)*gRim\n      + wAlb*wAO*(vec3(2.1, 1.75, 1.35)*pow(max(dot(wN, vec3(0.72, 0.52, 0.46)), 0.0), 3.0) + vec3(0.19, 0.25, 0.36)*max(dot(wN, vec3(-0.45, 0.60, 0.66)), 0.0));   // glow of the bright sky on the sun side: gives facets and steps their shape in the backlight' } });
  const base = m.onBeforeCompile; m.onBeforeCompile = (s, r) => {
    base(s, r); s.vertexShader = s.vertexShader.replace('vTP = vWP; vTN = vWN;', 'vTP = position; vTN = normal;');   // map by rest position so drifting shards keep their skin
    s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight = farAir(outgoingLight, vWP, 0.46, 0.7, uSunV);\n#include <opaque_fragment>'); };
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; ctx.scene.add(mesh); return { mesh, update() {} };
}
