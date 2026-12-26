// Worker entry of the beast: one message = one part of the body, answered with ready vertex arrays (see Buf.pack).
import { len3, noise3, sstep, hash3, capsule } from '../lib/sdf.js';
import { BODY, BODY_BOX, bodySDF, pawSDF, pawBox, toe, headSDF, jawSDF, palate, throat, lip, brow, socket, ridge, HEAD_BOX, JAW_BOX, HEAD_SCALE, HEAD_C, CORE, CORE_N, coreUV, hexa, skinner, norm, cross, dot } from './bossModelShape.sdf.js';
import { Buf, Plates, KIND, gridMesh, armour, occlusion, spike } from './bossModelArmour.sdf.js';

const { abs, max, min, sin, cos, PI, floor } = Math;
let BONE = {};

// ---------------------------------------------------------------- where the fire shows (right half, mirrored)
/** Open vents, bare lava: points, then the half width at each point. */
const VENTS = [
  [[[0.42, 3.28, -0.28], [0.72, 3.1, -0.04], [0.92, 2.82, 0.2], [0.93, 2.7, 0.48], [0.88, 2.84, 0.72], [0.9, 2.7, 0.96], [0.86, 2.84, 1.2], [0.78, 2.95, 1.46]], [0.03, 0.1, 0.09, 0.045, 0.075, 0.045, 0.06, 0.02]], // the rift between shoulder and haunch
  [[[1.36, 3.04, -0.88], [1.55, 2.72, -0.8], [1.5, 2.28, -0.78]], [0.012, 0.05, 0.014]],                       // in front of the leaf plate on the shoulder
  [[[1.32, 1.13, -1.14], [1.45, 1.2, -0.9], [1.42, 1.42, -0.6]], [0.014, 0.032, 0.02]],                       // under the elbow guard
  [[[0.7, 3.02, 1.36], [1.0, 2.86, 1.4], [1.1, 2.6, 1.48]], [0.015, 0.045, 0.012]], [[[0.98, 2.44, 2.7], [0.92, 2.3, 2.86], [0.9, 2.1, 2.8]], [0.014, 0.045, 0.012]], [[[1.16, 2.2, 1.86], [1.2, 1.84, 1.96], [1.14, 1.56, 2.02]], [0.01, 0.034, 0.01]], // haunch
  [[[1.0, 0.94, 2.72], [1.03, 0.76, 2.72]], [0.012, 0.03]],                                                     // hock
];
/** Plate borders that glow when they run along the line from a to b: a, b, radius, strength */
const FIRE = [
  [1.45, 2.15, -0.85, 1.2, 2.12, -1.7, 0.22, 0.75], [1.2, 2.95, -1.6, 1.25, 2.95, -0.7, 0.16, 0.45], [1.4, 2.95, -0.42, 1.42, 2.2, -0.5, 0.18, 0.75],                     // shoulder
  [1.4, 1.24, -1.2, 1.45, 1.2, -0.55, 0.2, 0.6], [1.4, 1.1, -0.9, 1.3, 0.62, -1.05, 0.2, 0.8], [0.8, 1.3, -1.0, 0.85, 0.7, -1.15, 0.2, 0.5],                                // foreleg
  [1.1, 2.5, 1.6, 1.1, 2.35, 2.6, 0.2, 0.55], [1.1, 1.4, 1.9, 1.05, 1.1, 2.3, 0.2, 0.55], [0.5, 1.3, -1.6, 0.3, 1.15, -0.2, 0.3, 0.55], [0.3, 1.3, 0.2, 0.3, 1.6, 1.2, 0.3, 0.35], // haunch, belly
  [1.0, 2.62, -0.1, 0.95, 2.55, 1.2, 0.22, 0.5], [1.02, 2.05, -0.25, 0.92, 2.0, 1.1, 0.2, 0.45], [1.2, 2.4, 1.55, 1.12, 1.5, 1.8, 0.2, 0.7], [0.5, 3.2, 0.3, 0.45, 3.1, 1.6, 0.18, 0.3],  // flank, front of the thigh, back
  [0.5, 2.45, -2.1, 0.45, 2.5, -2.6, 0.3, 0.32], [0, 2.8, 3.1, 0, 2.5, 4.0, 0.45, 0.5],                                                                                    // throat, root of the tail
].map((f) => [...f, ...norm([f[3] - f[0], f[4] - f[1], f[5] - f[2]])]);
/** Point beside the core, u across and v up, in its own plane */
const by = (u, v) => [u, CORE[1] - v * CORE_N[2], CORE[2] + v * CORE_N[1]];
/** Thin cracks drawn across the plates: half width, strength, points. The first list is mirrored, the second is not. */
const CRACKS = [
  [0.02, 1.0, [1.27, 1.2, -1.22], [1.16, 0.98, -1.36], [1.12, 0.7, -1.46]], [0.016, 0.9, [0.98, 1.5, -1.24], [1.06, 1.3, -1.3], [1.2, 1.08, -1.32]], [0.013, 0.7, [0.82, 1.2, -1.0], [0.88, 0.86, -1.2]], [0.02, 0.9, [1.38, 0.8, -1.0], [1.36, 0.62, -1.12]],
  [0.016, 0.9, [1.46, 2.2, -0.98], [1.4, 2.3, -1.36], [1.12, 2.12, -1.72]], [0.014, 0.7, [1.32, 1.98, -1.44], [1.1, 2.04, -1.6], [0.92, 1.92, -1.66]], [0.012, 0.6, [1.2, 2.98, -1.4], [1.32, 2.82, -1.5], [1.3, 2.62, -1.6]],
  [0.02, 0.9, [0.66, 1.62, -1.62], [0.44, 1.38, -1.62], [0.22, 1.18, -1.5]], [0.012, 0.7, [0.44, 1.38, -1.62], [0.46, 1.5, -1.72]], [0.014, 0.8, [0.2, 1.22, -1.5], [0.05, 1.14, -1.42]], [0.012, 0.6, [0.62, 2.62, -2.02], [0.56, 2.46, -2.06]], [0.012, 0.6, [0.42, 2.5, -2.3], [0.5, 2.62, -2.4]],
  [0.014, 0.7, [1.1, 1.4, 1.62], [1.14, 1.24, 1.84]], [0.013, 0.6, [1.18, 2.05, 2.3], [1.12, 1.74, 2.3]],
];
const NICKS = [ // around the core
  [-0.27, 0.5, -0.36, 0.34], [0.27, 0.56, 0.26, 0.4], [0.62, 0.64, 0.44, 0.42], [0.66, 0.4, 0.55, 0.38, 0.49, 0.27], [0.56, 0.1, 0.61, -0.04], [0.7, -0.24, 0.52, -0.33], [0.42, -0.56, 0.18, -0.64], [0.34, -0.42, 0.26, -0.46], [-0.5, -0.27, -0.6, -0.23], [-0.32, -0.42, -0.2, -0.51], [-0.24, -0.7, -0.04, -0.76], [-0.6, 0.04, -0.62, 0.24], [-0.64, 0.5, -0.5, 0.44], [-0.02, 0.82, 0.06, 0.66], [-0.3, 0.76, -0.2, 0.66], [0.5, -0.74, 0.62, -0.6],
].map((n, i) => [0.009 + 0.004 * hash3(i, 2, 3), 0.75 + 0.35 * hash3(i, 4, 1), ...Array.from({ length: n.length / 2 }, (_, k) => by(n[2 * k], n[2 * k + 1]))]);
const seam = (x, y, z, tx, ty, tz) => { const a = abs(x), s = x < 0 ? -1 : 1; let m = 0; for (const f of FIRE) { const d = capsule(a, y, z, f[0], f[1], f[2], f[3], f[4], f[5], 0) / f[6]; if (d < 1) m = max(m, f[7] * min(1, (1 - d * d) * 1.7) * sstep(0.5, 0.88, abs(tx * s * f[8] + ty * f[9] + tz * f[10]))); } const n = 0.5 + 0.55 * noise3(x * 2.6 + 9, y * 2.6, z * 2.6) + 0.3 * noise3(x * 6.1, y * 6.1 + 3, z * 6.1); return max(0.0, min(1.35, m * (0.4 + 0.95 * n))); };
/** How late the inner fire shows here: 0 = throat, chest and front of the belly, about 1 = outside of the shoulders and forelegs, 2 = never. The inner sides of the legs, which face the core, light up first. */
const heat = (x, y, z, q) => { const t = max(0, min(1, (z + 2) / 0.9)), Y = y - 2.1 + 0.4 * t, Z = z + 2 - 0.9 * t, d = len3(x, Y, Z), away = (q[0] * x) / (d || 1); return max(0, (d - 0.72) / 1.3) + 0.5 * max(0, away) * sstep(0.85, 1.3, d) + 0.6 * max(0, q[1]) * sstep(1.9, 2.7, y) + max(0, z + 0.7) * 0.32; };

function bodyPlates() {
  const S = new Plates(bodySDF), s = (z, y, a, l, w, o) => S.side(z, y, a, l, w, o); S.chip = 0.1;
  // bed of the core, just wider than the gem, and the broken plates around it
  S.add(CORE, [0, -1, 0], 0.5, 0.42, { n: CORE_N, kind: KIND.SEAM, dim: 0.55, f: (x, y, z) => { const q = coreUV(x, y, z); return 0.85 + (hexa(q[0], q[1]) - 1.05) * 9 + max(0, abs(q[2]) - 0.3) * 9; }, deep: () => 0.9 });
  for (let i = 0; i < 6; i++) { const a = (i * PI) / 3, X = sin(a), Y = cos(a); S.cast([X * 0.8, CORE[1] - 0.02 + Y * 0.92, -5], [0, 0, 1], [X, Y, 0], 0.46, 0.4, { h: 0.05, tilt: -0.025, ridge: 0.035, nose: 0, t: 0.5, flat: 0.12 }); }
  for (const v of VENTS) { S.vent(...v); S.vent(v[0].map(([x, y, z]) => [-x, y, z]), v[1]); }
  // shoulder: cap, two deltoid plates, the leaf-shaped plate behind them, long upper-arm plates that end in a point over the elbow
  s(-1.02, 3.08, -20, 0.62, 0.3, { h: 0.065, tilt: 0.05, ridge: 0.055, t: 0.9 }); s(-1.22, 2.58, -62, 0.6, 0.36, { h: 0.085, tilt: 0.04, ridge: 0.06, t: 0.8 }); s(-1.72, 2.48, -84, 0.5, 0.22, { h: 0.05, ridge: 0.04 }); s(-0.6, 2.66, -84, 0.56, 0.16, { h: 0.1, tilt: 0.04, ridge: 0.06, t: 1.9, pri: 0.1 });
  s(-0.76, 1.98, -52, 0.6, 0.21, { h: 0.095, tilt: 0.1, ridge: 0.06, t: 1.9, pri: 0.08 }); s(-1.26, 1.96, -76, 0.46, 0.26, { h: 0.055, tilt: 0.05, ridge: 0.05, t: 0.8 });
  // foreleg: elbow guard, outer and front shin plates, cuff
  s(-0.94, 1.52, -88, 0.36, 0.3, { h: 0.075, tilt: 0.04, ridge: 0.06, t: 0.9, pri: 0.05 }); s(-0.7, 0.98, -100, 0.46, 0.19, { h: 0.045, tilt: 0.03, ridge: 0.04, t: 0.7 }); s(-1.1, 0.94, -96, 0.46, 0.21, { h: 0.05, tilt: 0.03, ridge: 0.045, t: 0.5 });
  for (const [x, y, l, w, t] of [[1.12, 1.45, 0.32, 0.22, 0.9], [1.1, 0.92, 0.46, 0.2, 0.6], [1.06, 1.98, 0.42, 0.24, 0.8], [1.06, 2.55, 0.44, 0.26, 0.7]]) S.pair([x, y, -5], [0, 0, 1], [0.05, -1, 0], l, w, { h: 0.055, tilt: 0.045, ridge: 0.055, t });
  // flank: a few long scales swept back
  for (const [z, y, a, l, w] of [[0.1, 3.0, -14, 0.62, 0.24], [0.0, 2.44, -20, 0.66, 0.28], [-0.05, 1.86, -12, 0.62, 0.28], [0.98, 2.98, -4, 0.58, 0.2], [0.92, 2.46, -6, 0.6, 0.25], [0.85, 2.0, 2, 0.56, 0.24], [1.52, 2.36, 0, 0.38, 0.22]]) s(z, y, a, l, w, { h: 0.05, tilt: 0.06, ridge: 0.045, t: 1.1 });
  // haunch: the big leaf over the hip, thigh, knee, calf, hock
  s(2.08, 2.76, -20, 0.86, 0.27, { h: 0.12, tilt: 0.05, ridge: 0.085, t: 1.4, pri: 0.16 }); s(1.7, 2.14, -70, 0.6, 0.22, { h: 0.06, tilt: 0.05, ridge: 0.055, t: 1.1 }); s(2.16, 1.98, -66, 0.64, 0.22, { h: 0.075, tilt: 0.05, ridge: 0.065, t: 1.1 }); s(2.66, 2.05, -72, 0.54, 0.2, { h: 0.05, tilt: 0.05, ridge: 0.05, t: 1.1 });
  s(1.7, 1.46, -75, 0.3, 0.23, { h: 0.075, ridge: 0.055, tilt: 0.05, t: 0.8 }); s(2.15, 1.18, -32, 0.42, 0.18, { h: 0.05, tilt: 0.04, ridge: 0.04, t: 1.0 }); s(2.64, 0.94, -38, 0.3, 0.14, { h: 0.045, tilt: 0.03, t: 0.8 }); s(2.94, 0.82, -90, 0.2, 0.15, { h: 0.055, ridge: 0.035 }); s(2.76, 0.5, -100, 0.2, 0.17, { h: 0.045 });
  // neck: big scales pointing back, overlapping towards the shoulder
  for (const [z, y, a, l, w] of [[-1.96, 3.1, 0, 0.54, 0.28], [-2.0, 2.56, -14, 0.54, 0.28], [-2.62, 3.02, 2, 0.46, 0.25], [-2.62, 2.58, -8, 0.42, 0.22]]) s(z, y, a, l, w, { h: 0.07, tilt: 0.075, ridge: 0.05, t: 1.2 });
  // spine, keel and belly
  for (let i = 0; i < 8; i++) S.cast([0, 5, -2.45 + i * 0.75], [0, -1, 0], [0, 0, 1], 0.48, 0.25 - max(0, i - 4) * 0.02, { h: 0.06, tilt: 0.055, ridge: 0.06, t: 1.0, pri: 0.05 });
  for (const [z, l, w] of [[-1.42, 0.5, 0.28], [-0.6, 0.52, 0.3], [0.28, 0.55, 0.28], [1.2, 0.52, 0.24]]) S.cast([0, -1, z], [0, 1, 0], [0, 0, 1], l, w, { h: 0.05, tilt: 0.05, ridge: 0.06, t: 0.9 });
  // everything else: plates that follow the flow
  const R = [], add = (o, d, dir, a, b) => { const r = [o, d, dir, a, b, { h: 0.02 + 0.03 * hash3(R.length, 3, 5), tilt: 0.04, ridge: 0.04, t: 0.9, flat: 0.25 }]; R.push(r); if (o[0] > 0.05) R.push([[-o[0], o[1], o[2]], [-d[0], d[1], d[2]], [-dir[0], dir[1], dir[2]], a, b, r[5]]); };
  for (let i = 0; i < 46; i++) for (let j = 0; j < 14; j++) { const z = -2.7 + i * 0.15, a = (j / 13) * PI, q = [sin(a), cos(a), 0]; add([q[0] * 2.4, 2.4 + q[1] * 2.4, z], [-q[0], -q[1], 0], [0, -0.25 * q[0], 1], 0.42, 0.24); }
  for (const [x, z0, z1, y0, y1, a, b] of [[1.08, -0.95, -1.02, 2.3, 0.85, 0.36, 0.2], [0.86, 2.1, 2.75, 1.9, 0.4, 0.32, 0.17]]) for (let i = 0; i < 16; i++) for (let j = 0; j < 14; j++) { const t = i / 15, w = (j / 14) * 2 * PI, q = [cos(w), 0, sin(w)], y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t; add([x + q[0] * 0.52, y, z + q[2] * 0.52], [-q[0], 0, -q[2]], [0, -1, 0], a, b); }
  S.fill(R, 1.5); return S;
}

/** Size the head: stretch it around c by k = [x, y, z] and shorten the snout (everything in front of z0) by k[3] on top. */
const rescale = (buf, c, k, z0 = -3.5) => { for (let i = 0; i < buf.n; i++) { const front = buf.pos[i * 3 + 2] < z0, s = [k[0], k[1], k[2] * (front ? k[3] : 1)], n = norm([0, 1, 2].map((j) => buf.nor[i * 3 + j] / s[j])), z = buf.pos[i * 3 + 2]; if (front) buf.pos[i * 3 + 2] = z0 + (z - z0) * k[3]; for (let j = 0; j < 3; j++) { buf.pos[i * 3 + j] = c[j] + (buf.pos[i * 3 + j] - c[j]) * k[j]; buf.nor[i * 3 + j] = n[j]; } } };

const JOBS = {
  /** Slab i of n of the body. */
  body({ i, n, cell }) {
    const { lo, hi } = BODY_BOX, nz = Math.ceil((hi[2] - lo[2]) / cell), at = [0, 0.3, 0.5, 0.75, 1], k0 = Math.round(nz * (n === 4 ? at[i] : i / n)), k1 = Math.round(nz * (n === 4 ? at[i + 1] : (i + 1) / n)), a = [lo[0], lo[1], lo[2] + max(0, k0 - 1) * cell], b = [hi[0], hi[1], lo[2] + (k1 + (i < n - 1 ? 0 : 1)) * cell];
    const M = gridMesh(bodySDF, a, b, cell, i > 0), S = bodyPlates().near(a, b, 1.2), buf = new Buf(), skin = skinner(BODY, BONE);
    const cracks = [...CRACKS.flatMap((c) => [c, [c[0], c[1], ...c.slice(2).map(([x, y, z]) => [-x, y, z])]]), ...NICKS].map(([w, g, ...pts]) => ({ w: w * 1.3, g, pts })).filter(({ pts }) => { const z = pts[pts.length >> 1][2]; return (i === 0 || z >= lo[2] + k0 * cell) && (i === n - 1 || z < lo[2] + k1 * cell); });
    armour(buf, M, S, { skin, seam, cracks, tame: (x, y) => 0.3 + 0.7 * sstep(0.55, 0.95, y), keep: (z) => (i > 0 && z < a[2] + 3.2 * cell) || (i < n - 1 && z > b[2] - 3.2 * cell), info: (x, y, z, q) => [heat(x, y, z, q), occlusion(bodySDF, x, y, z, q, 0.7, 4)] }); return buf;
  },
  /** Both paws of one kind: modelled once at the origin of the leg, then copied to the other side. */
  paw({ front, cell }) {
    const f = pawSDF(front), { lo, hi, s, z0 } = pawBox(front), M = gridMesh(f, lo, hi, cell), S = new Plates(f), buf = new Buf(), w = BONE[front ? 'wristfR' : 'hockbR'], p = BONE[front ? 'pawfR' : 'pawbR'], X = front ? 1.1 : 0.85, T = [0, 1, 2, 3, 4].map((i) => toe(i, z0, s));
    // each toe: a hood above the claw, a raised cap on the knuckle, one plate behind it; then the back of the paw
    for (const t of T) {
      const [X, , Z] = t.dir; S.cast([t.c[0] + X * 0.9, t.c[1] + 0.6, t.c[2] + Z * 0.9], norm([-X, -0.55, -Z]), [X * 0.4, -1, Z * 0.4], 0.15 * s, 0.11 * s, { h: 0.014, tilt: 0.012, ridge: 0.03, nose: 0, t: 0.2, flat: 0.15 });
      S.cast([t.b[0] - X * 0.01, 2, t.b[2] - Z * 0.01], [0, -1, 0], t.dir, 0.12 * s, 0.12 * s, { h: 0.027, tilt: 0.006, ridge: 0.04, nose: 0.02, t: 0.3, flat: 0.1 }); S.cast([t.a[0] * 0.75, 2, z0 + (t.a[2] - z0) * 0.75], [0, -1, 0], t.dir, 0.2 * s, 0.1 * s, { h: 0.008, tilt: 0, ridge: 0.03, nose: 0, t: 0.3, flat: 0.1 });
    }
    for (const [x, z] of [[-1, 0.1], [1, 0.1], [0, 1], [-0.8, 0.8], [0.8, 0.8]]) S.cast([x * 1.2, 0.25 * s, z0 + z * 1.2], norm([-x, 0, -z]), [0, -1, 0], 0.3, 0.24, { h: 0.015, flat: 0.15 });
    const skin = (x, y, z, idx, sw) => { const t = sstep(z0 - 0.02, z0 - 0.3 * s, z); idx[0] = w; idx[1] = p; idx[2] = idx[3] = 0; sw[0] = 1 - t; sw[1] = t; sw[2] = sw[3] = 0; };
    armour(buf, M, S, { skin, seam: () => 0, info: (x, y, z, q) => [front ? 0.82 : 3, occlusion(f, x, y, z, q, 0.3, 4)], gap: 0.02, thin: 0.006, band: 0.06, depth: 0.025 });
    for (const t of T) spike(buf, { base: t.claw, tip: t.tip, bend: [t.dir[0] * 0.06 * s, 0.075 * s, t.dir[2] * 0.06 * s], chord: [0, 1, 0], w: 0.08 * s, th: 0.054 * s, seg: 8, kind: KIND.CLAW, bone: p, pow: 0.62, order: front ? 1.5 : 3, ao0: 0.8 });
    for (let i = 0; i < buf.n; i++) buf.pos[i * 3] += X; const L = {}; L[w] = BONE[front ? 'wristfL' : 'hockbL']; L[p] = BONE[front ? 'pawfL' : 'pawbL']; buf.mirror(0, L); return buf;
  },
  head({ cell }) {
    const buf = new Buf(), H = BONE.head, J = BONE.jaw, rigidTo = (b) => (x, y, z, i, w) => { i[0] = b; i[1] = i[2] = i[3] = 0; w[0] = 1; w[1] = w[2] = w[3] = 0; };
    const S = new Plates(headSDF), front = (x, y, a, l, w, o) => { const r = (a * PI) / 180, d = [sin(r), cos(r), 0]; x ? S.pair([x, y, -6], [0, 0, 1], d, l, w, o) : S.cast([0, y, -6], [0, 0, 1], d, l, w, o); }, side = (z, y, a, l, w, o) => S.side(z, y, a, l, w, o), P = { h: 0.02, tilt: 0.02, ridge: 0.015, t: 0.6, flat: 0.3 };
    const top = (x, z, d, l, w, o) => (x ? S.pair([x, 6, z], [0, -1, 0], d, l, w, o) : S.cast([0, 6, z], [0, -1, 0], d, l, w, o)), sat = (v) => max(0, min(1, v));
    S.add([0, 2.785, -3.6], [0, 0, 1], 0.4, 0.2, { kind: KIND.MOUTH, n: [0, -1, 0], f: (x, y, z) => (y > 2.84 ? 9 : 0.5 + (palate(x, y, z, 0.008) - 1) * 6), deep: (x, y, z) => sat((y - 2.67) / 0.1) });
    // The face is drawn with exact borders: a kite from the nose to the crest, brow plates above the brow line, the sockets below it, the sides of the muzzle.
    const kite = [[-4.12, 0.09], [-3.88, 0.1], [-3.7, 0.13], [-3.45, 0.205], [-3.22, 0.235], [-3.02, 0.15], [-2.88, 0.0]], half = (z) => { if (z <= kite[0][0]) return kite[0][1]; for (let i = 1; i < kite.length; i++) if (z < kite[i][0]) { const [z0, w0] = kite[i - 1], [z1, w1] = kite[i]; return w0 + ((w1 - w0) * (z - z0)) / (z1 - z0); } return -0.1; };
    const inKite = (a, y, z) => max(a - half(z), ridge(z) - 0.11 - y), inNose = (a, y, z) => max(a - 0.105, z + 4.055, 2.79 - y), face = (p, dir, a, b, d, o) => S.add(p, dir, a, b, { h: 0.02, tilt: 0, ridge: 0, nose: 0, flat: 0, f: (x, y, z) => 0.5 + 12 * d(abs(x), y, z), ...o });
    face([0, 3.24, -3.45], [0, 0.42, 1], 0.55, 0.22, (a, y, z) => max(inKite(a, y, z), -4.055 - z), { h: 0.035, ridge: 0.035, tilt: 0.01 }); face([0, 2.85, -4.16], [0, 1, 0], 0.06, 0.1, inNose, { h: 0.006, dim: 0.6 });
    for (const m of [1, -1]) { const only = (d) => ({ f: (x, y, z) => (x * m < -0.004 ? 9 : 0.5 + 12 * d(abs(x), y, z)) });
      face([0.27 * m, 3.12, -3.6], [0.35 * m, -0.6, -0.5], 0.11, 0.34, brow, { h: 0.024, tilt: 0.004, id: 0.06 + 0.04 * m, ...only((a, y, z) => max(-brow(a, y, z), half(z) - a, z + 3.42 - (a - 0.2) * 0.25)) });
      face([0.25 * m, 3.0, -3.7], [m, 0.4, 0.5], 0.15, 0.08, brow, { h: 0, ...only((a, y, z) => max(brow(a, y, z), min(socket(a, y, z) - 0.03, 0.3), z + 3.42)) });
      face([0.21 * m, 2.82, -3.85], [0.3 * m, 0.2, 1], 0.32, 0.17, brow, { h: 0.014, ...only((a, y, z) => max(brow(a, y, z) + 0.01, -inKite(a, y, z), -inNose(a, y, z), z + 3.5 - (2.9 - y) * 0.5)) }); }
    top(0, -2.86, [0, 0, 1], 0.24, 0.2, P); top(0.3, -3.12, [0.25, 0, 1], 0.34, 0.14, { ...P, h: 0.022, ridge: 0.03 }); top(0.22, -2.8, [0.2, 0, 1], 0.2, 0.15, P);
    side(-3.3, 2.93, 6, 0.36, 0.12, { ...P, h: 0.03, ridge: 0.035, pri: 0.05 }); side(-3.05, 2.68, 26, 0.32, 0.15, { ...P, ridge: 0.025 }); side(-3.12, 3.14, 16, 0.3, 0.11, { ...P, ridge: 0.02 });
    const info = (sdf) => (x, y, z, q) => [0.62 + 1.3 * sstep(2.68, 3.05, y), occlusion(sdf, x, y, z, q, 0.35, 5)], opt = { gap: 0.024, thin: 0.006, band: 0.05, depth: 0.03, rigid: 1 }, dark = () => 0;
    const cracks = [[0.011, 0.9, [0.035, 3.4, -3.26], [0.0, 3.27, -3.45], [0.02, 3.2, -3.6]], [0.018, 0.9, [-0.015, 3.45, -3.02], [0.01, 3.4, -3.14]], [0.01, 0.8, [0.47, 2.9, -3.2], [0.44, 2.84, -3.32]], [0.01, 0.8, [-0.46, 2.92, -3.16], [-0.43, 2.88, -3.32]], [0.008, 0.6, [-0.19, 3.3, -3.3], [-0.15, 3.24, -3.45]]].map(([w, g, ...pts]) => ({ w, g, pts }));
    armour(buf, gridMesh(headSDF, HEAD_BOX.lo, HEAD_BOX.hi, cell), S, { ...opt, cracks, skin: rigidTo(H), seam: dark, info: info(headSDF) });
    const Q = new Plates(jawSDF); Q.add([0, 2.53, -3.6], [0, 0, 1], 0.4, 0.2, { kind: KIND.MOUTH, n: [0, 1, 0], f: (x, y, z) => (y < 2.45 ? 9 : 0.5 + (throat(x, y, z, 0.008) - 1) * 6), deep: (x, y, z) => sat((2.68 - y) / 0.12) });
    Q.side(-3.5, 2.54, 2, 0.62, 0.16, { ...P, flat: 0.1, h: 0.018 }); Q.cast([0, 0, -3.5], [0, 1, 0], [0, 0, 1], 0.55, 0.17, { ...P, ridge: 0.03 }); Q.cast([0, 2.52, -6], [0, 0, 1], [0, 1, 0], 0.13, 0.17, { ...P, flat: 0.1, h: 0.012, tilt: 0, ridge: 0 });
    armour(buf, gridMesh(jawSDF, JAW_BOX.lo, JAW_BOX.hi, cell), Q, { ...opt, skin: rigidTo(J), seam: dark, info: info(jawSDF) });
    const flip = (v, s) => [v[0] * s, v[1], v[2]], two = (o) => { for (const s of [1, -1]) spike(buf, { ...o, base: flip(o.base, s), tip: flip(o.tip, s), bend: flip(o.bend || [0, 0, 0], s), chord: flip(o.chord, s) }); };
    /** Horns and thorns: the root is narrower and sits deeper in the plate, so that no cut end shows. */
    const horn = (o) => two({ ...o, base: o.base.map((v, i) => v - 0.14 * (o.tip[i] - v)), neck: 0.35, bone: o.bone ?? H });
    // teeth: canines, incisors, a few molars
    const tooth = (x, y, z, l, w, b, up) => two({ base: [x, y, z], tip: [x * 0.96, y + (up ? l : -l), z + (up ? -0.01 : 0.02)], bend: [0, 0, up ? -0.012 : -0.014], chord: [0, 0, 1], w, th: w * 0.8, seg: 4, kind: KIND.TOOTH, bone: b, pow: 0.7, round: 1, order: 1.2, ao0: 0.8 });
    tooth(0.14, 2.68, -3.98, 0.21, 0.034, H, false); for (const [x, z, l, w] of [[0.045, -4.06, 0.07, 0.02], [0.09, -4.04, 0.08, 0.021], [0.168, -3.84, 0.08, 0.026], [0.187, -3.72, 0.09, 0.028], [0.198, -3.59, 0.08, 0.028]]) tooth(x, lip(z) + 0.012, z, l, w, H, false);
    tooth(0.102, 2.63, -3.92, 0.16, 0.03, J, true); tooth(0.042, 2.61, -3.97, 0.06, 0.018, J, true); tooth(0.165, 2.62, -3.76, 0.07, 0.025, J, true); tooth(0.19, 2.64, -3.62, 0.07, 0.026, J, true);
    // eyes: almond lenses in the sockets, slanted with the brow; nostrils
    const lens = (p, X, n, u, v0, v1, out, kind) => { const Y = norm(cross(X, n)), Yk = Y[1] < 0 ? -1 : 1, r0 = buf.n, m = 16, si = [H, 0, 0, 0], w = [1, 0, 0, 0], at = (c, a, b, o) => [0, 1, 2].map((k) => c[k] + X[k] * a + Y[k] * b * Yk + n[k] * o); buf.v(at(p, 0, 0, out), n, [0, 0, kind, 0], [2, kind ? 1 : 0, -0.05], [0, 0, 0], [0, 0, 0], si, w);
      for (let i = 0; i <= m; i++) { const a = (i / m) * 2 * PI, c = cos(a), q = sin(a); buf.v(at(p, c * u, Math.sign(q) * abs(q) ** 1.5 * (q > 0 ? v0 : v1), 0), n, [1, 0, kind, 0], [2, kind ? 1 : 0, -0.05], [0, 0, 0], [0, 0, 0], si, w); if (i) { const g = r0 + i, h = g + 1, P3 = (k) => [buf.pos[k * 3], buf.pos[k * 3 + 1], buf.pos[k * 3 + 2]], A = P3(r0), B = P3(g), C = P3(h); dot(cross([B[0] - A[0], B[1] - A[1], B[2] - A[2]], [C[0] - A[0], C[1] - A[1], C[2] - A[2]]), n) > 0 ? buf.tri(r0, g, h) : buf.tri(r0, h, g); } } };
    const hit = (x, y) => { const p = S.cast([x, y, -6], [0, 0, 1], [0, 0, 1], 0.1, 0.1).p; S.list.pop(); return p; }, E0 = hit(0.232, 2.99), N0 = hit(0.05, 2.835);
    for (const s of [1, -1]) { lens([E0[0] * s, E0[1] + 0.01, E0[2] - 0.032], norm([0.7 * s, 0.46, 0.55]), norm([0.52 * s, 0.08, -0.85]), 0.118, 0.034, 0.044, 0.026, KIND.EYE); lens([N0[0] * s, N0[1], N0[2] - 0.017], norm([0.9 * s, 0.45, 0.2]), norm([0.25 * s, -0.25, -1]), 0.026, 0.011, 0.01, 0.0, KIND.PLATE); }
    // crown: ear-like horns, small ones, crest, brow points, cheek spikes, chin
    horn({ base: [0.31, 3.22, -3.0], tip: [0.6, 3.76, -2.42], bend: [0.14, -0.16, 0.05], chord: [-0.25, 0.75, -0.62], w: 0.26, th: 0.1, seg: 13, pow: 0.55, glow: 0.8, id: 0.31 }); horn({ base: [0.19, 3.36, -2.9], tip: [0.27, 3.66, -2.62], bend: [0.03, 0.02, -0.06], chord: [0, 0.3, 1], w: 0.1, th: 0.05, seg: 8, id: 0.62 });
    spike(buf, { base: [0, 3.34, -3.02], tip: [0, 3.76, -2.62], bend: [0, 0.03, -0.15], chord: [0, 0.25, 1], w: 0.23, th: 0.075, seg: 9, bone: H, id: 0.12 });
    horn({ base: [0.42, 3.04, -3.06], tip: [0.8, 3.16, -2.62], bend: [0.06, -0.05, -0.05], chord: [0, 1, 0.1], w: 0.1, th: 0.045, seg: 8, id: 0.7 }); horn({ base: [0.43, 2.87, -3.0], tip: [0.68, 2.86, -2.66], bend: [0.05, -0.05, -0.03], chord: [0, 1, 0], w: 0.09, th: 0.04, seg: 7, id: 0.2 }); horn({ base: [0.39, 2.69, -3.0], tip: [0.55, 2.55, -2.74], bend: [0.05, -0.01, -0.03], chord: [0, 1, 0.2], w: 0.08, th: 0.036, seg: 7, id: 0.6 });
    horn({ base: [0.29, 3.13, -3.38], tip: [0.5, 3.34, -3.1], bend: [0.03, -0.03, 0], chord: [0, 0.7, -0.4], w: 0.08, th: 0.045, seg: 7, id: 0.55 });
    horn({ base: [0.07, 2.5, -3.9], tip: [0.09, 2.33, -3.76], bend: [0, 0, 0.03], chord: [0, 0, 1], w: 0.055, th: 0.035, seg: 6, bone: J, id: 0.3 }); horn({ base: [0.24, 2.54, -3.36], tip: [0.32, 2.38, -3.12], bend: [0, -0.02, 0], chord: [0, 0, 1], w: 0.055, th: 0.03, seg: 6, bone: J, id: 0.8 });
    rescale(buf, HEAD_C, HEAD_SCALE); return buf;
  },
  /** Tail vertebrae, dorsal blades and spurs. */
  extras() {
    const buf = new Buf(), skin = skinner(BODY, BONE), on = (p, d) => { let t = 0; for (let i = 0; i < 60; i++) { const s = bodySDF(p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t); t += s * 0.9; if (s < 0.004) break; } return [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t]; }, boneAt = (p) => { const i = [0, 0, 0, 0], w = [0, 0, 0, 0]; skin(p[0], p[1], p[2], i, w); return i[0]; };
    // the dorsal row, shaped like shark fins: z on the spine, height, half length, lean back
    for (const [z, hh, w, lean] of [[-2.32, 0.48, 0.34, 0.42], [-1.4, 0.56, 0.56, 0.72], [-0.5, 0.38, 0.42, 0.5], [0.16, 0.44, 0.42, 0.54], [0.86, 0.34, 0.34, 0.44], [1.42, 0.26, 0.26, 0.3], [1.94, 0.2, 0.23, 0.27], [2.42, 0.17, 0.2, 0.24], [2.86, 0.15, 0.17, 0.22]]) { const b = on([0, 5, z], [0, -1, 0]); spike(buf, { base: [0, b[1] - 0.1, z], tip: [0, b[1] + hh, z + lean], bend: [0, 0.05, -lean * 0.46], chord: [0, 0, 1], w, th: 0.045 + w * 0.12, seg: 11, bone: boneAt(b), pow: 0.88, glow: z > -1 && z < 1 ? 0.7 : 0.1, id: hash3(Math.round(z * 50), 1, 2), order: 2.4 }); }
    const two = (o) => { for (const s of [1, -1]) { const m = (v) => [v[0] * s, v[1], v[2]]; spike(buf, { ...o, base: m(o.base), tip: m(o.tip), bend: m(o.bend || [0, 0, 0]), chord: m(o.chord), bone: BONE[o.on.endsWith('*') ? o.on.slice(0, -1) + (s < 0 ? 'L' : 'R') : o.on] }); } };
    // shoulders, elbows, hocks, hips
    for (const [z, y, dy, dz, w, l, bn] of [[-1.3, 3.24, 0.3, 0.34, 0.17, 0.45, 'chest'], [-0.62, 3.2, 0.24, 0.36, 0.16, 0.42, 'chest'], [-2.0, 3.24, 0.28, 0.36, 0.17, 0.4, 'neck'], [-2.5, 3.16, 0.24, 0.32, 0.13, 0.34, 'neck']]) { const b = on([3, y, z], [-1, 0, 0]); two({ base: [b[0] - 0.12, y - 0.07, z - 0.02], tip: [b[0] + 0.16, y + dy, z + dz], bend: [0.04, 0, -0.12], chord: [0, 0.3, 1], w, th: 0.065, seg: 8, neck: 0.5, on: bn, id: hash3(Math.round(z * 40), 3, 1), order: 1.6 }); }
    two({ base: [1.2, 1.46, -0.56], tip: [1.36, 2.02, -0.26], bend: [0.06, -0.08, 0.12], chord: [0, 0.3, 1], w: 0.16, th: 0.07, seg: 10, on: 'foref*', id: 0.33, glow: 0.7, order: 1.2 }); two({ base: [1.38, 1.38, -0.84], tip: [1.6, 1.84, -0.6], bend: [0.06, -0.05, 0.03], chord: [-0.2, 0.2, 1], w: 0.13, th: 0.055, seg: 8, on: 'foref*', id: 0.73, order: 1.2 });
    two({ base: [1.1, 0.9, -0.72], tip: [1.16, 1.1, -0.48], bend: [0, -0.04, 0.03], chord: [0, 1, 0], w: 0.09, th: 0.045, seg: 5, on: 'foref*', id: 0.13, order: 1.2 }); two({ base: [0.87, 0.82, 2.98], tip: [0.93, 1.12, 3.24], bend: [0, -0.05, 0.05], chord: [0, 1, 0.3], w: 0.1, th: 0.05, seg: 6, on: 'hockb*', id: 0.63, order: 3 }); two({ base: [1.0, 1.44, 1.56], tip: [1.12, 1.74, 1.36], bend: [0.02, -0.03, -0.04], chord: [0, 0.6, 1], w: 0.09, th: 0.045, seg: 5, on: 'shinb*', id: 0.53, order: 3 });
    // dark ring at each wrist, higher at the front
    for (const s of [1, -1]) {
      const m = 28, A = norm([0, 0.92, 0.39]), Z = norm(cross([1, 0, 0], A)), sec = [[-0.05, -0.045], [0.02, -0.035], [0.04, -0.005], [0.02, 0.035], [-0.05, 0.055]], si = [BONE[s > 0 ? 'forefR' : 'forefL'], 0, 0, 0]; let prev = null;   // Z points back
      for (let i = 0; i <= m; i++) {
        const a = (i / m) * 2 * PI, F = -cos(a), r = [sin(a) * s, F * Z[1], F * Z[2]], up = 0.05 * max(0, cos(a)) - 0.01, c = [1.1 * s + r[0] * 0.31, 0.6 + r[1] * 0.31 + A[1] * up, -1.147 + r[2] * 0.31 + A[2] * up], row = [];
        for (let j = 0; j < 4; j++) { const u = sec[j + 1][0] - sec[j][0], v = sec[j + 1][1] - sec[j][1], n = norm([0, 1, 2].map((q) => r[q] * v - A[q] * u)); for (const e of [j, j + 1]) row.push(buf.v([0, 1, 2].map((q) => c[q] + r[q] * sec[e][0] + A[q] * sec[e][1]), n, [e === 2 ? 0 : 0.05, 0, KIND.PLATE, 0.3], [1.5, 0.75, 0.03], [0, 0, 0], [0, 0, 0], si, [1, 0, 0, 0])); }
        if (prev) for (let j = 0; j < 8; j += 2) { const q = [prev[j], prev[j + 1], row[j + 1], row[j]], g = (k) => [buf.pos[k * 3], buf.pos[k * 3 + 1], buf.pos[k * 3 + 2]], [p0, p1, p2] = [g(q[0]), g(q[1]), g(q[2])], w = cross([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]); if (w[0] * buf.nor[q[0] * 3] + w[1] * buf.nor[q[0] * 3 + 1] + w[2] * buf.nor[q[0] * 3 + 2] < 0) q.reverse(); buf.tri(q[0], q[1], q[2]); buf.tri(q[0], q[2], q[3]); }
        prev = row;
      }
    }
    tail(buf); return buf;
  },
};

/** Rock vertebrae with eight flat sides: each sleeve flares over the next one and draws back on both lower sides, which opens a thin lava crescent. The last third thins out into a scythe with a barb. */
function tail(buf) {
  const F = 8, z0 = 3.6, z1 = 8.75, N = 13, r = (z) => 0.125 + 0.21 * (1 - sstep(z0 - 0.6, 9.2, z)) ** 0.9, sw = [0, 0, 0, 0], si = [0, 0, 0, 0];
  const weight = (z) => { const u = (z - 3.15) / 0.68, i = floor(u + 0.5), f = sstep(-0.3, 0.3, u - i), a = max(0, min(9, i - 1)), b = max(0, min(9, i)); si[0] = BONE['tail' + a]; si[1] = BONE['tail' + b]; si[2] = si[3] = 0; sw[0] = 1 - f; sw[1] = f; sw[2] = sw[3] = 0; };
  let z = z0; for (let s = 0; s < N; s++) {
    const zb = z0 + (z1 - z0) * (1 - (1 - (s + 1) / N) ** 1.1), len = zb - z, id = hash3(s, 5, 9); let prev = null;
    // crescent: angle from the top 0..pi, one on each side, each with its own size
    const cres = (a) => { const q = a > PI ? 2 * PI - a : a, L = a > PI, k = hash3(s, L ? 1 : 2, 3), c = 1.95 + 0.35 * (hash3(s, L ? 3 : 4, 5) - 0.5); return max(0, 1 - abs(q - c) / (0.75 + 0.35 * k)) ** 0.8 * (0.55 + 0.6 * k); };
    // three points per side, so that every side keeps its own flat shading; its rear edge is a blunt tooth of its own length
    const ring = (t, k, kind, e, m, cut) => { const out = []; for (let i = 0; i < F * 3; i++) { const f = floor(i / 3), j = i % 3, a = ((f + j / 2) / F) * 2 * PI, am = ((f + 0.5) / F) * 2 * PI, up = cos(a), g = cres(a), zz = z + len * t + (0.11 * up + (j === 1 ? 0.03 + 0.04 * hash3(s, f, 7) : 0)) * min(1, max(0, t)) - cut * g * 0.06, rr = r(zz) * k * (j === 1 ? cos(PI / F) : 1) * 1.05 * (1 + 0.1 * max(0, up) ** 8), nx = 0.8 * sin(am) + 0.2 * sin(a), ny = 0.8 * cos(am) + 0.2 * up; weight(zz); out.push(buf.v([sin(a) * rr, 2.5 + up * rr, zz], norm([nx, ny, kind ? 0.9 : -m]), [e, kind ? g : 0.5 * g, kind, id * 0.6 + 0.4 * hash3(s, f, 1)], [3 + 0.3 * s, 0.6 + 0.22 * up, 0.03], [0, 0, -1], [0, 0, 0], si, sw)); } return out; };
    const join = (A, B) => { for (let i = 0; i < F * 3; i++) if (i % 3 < 2) { buf.tri(A[i], A[i + 1], B[i + 1]); buf.tri(A[i], B[i + 1], B[i]); } };
    for (const [t, k, m] of [[-0.06, 0.87, 0.3], [0.12, 0.96, 0.3], [0.55, 1.01, 0.12], [0.86, 1.07, 0.2], [1.0, 1.08, 0.0]]) { const q = ring(t, k, KIND.PLATE, max(0, (1 - t) * len), m, t); if (prev) join(prev, q); prev = q; }
    const a = ring(1.0, 1.08, KIND.SEAM, 1, 1, 1), b = ring(1.03, 0.94, KIND.SEAM, 0, 1, 0.8), c = ring(1.17, 0.9, KIND.SEAM, 0.5, 1, 0); join(a, b); join(b, c);
    if (s < N - 1) { const zz = z + len * 0.8, q = r(zz); weight(zz); spike(buf, { base: [0, 2.5 + q * 0.95, zz], tip: [0, 2.5 + q * 1.1 + 0.13 - s * 0.007, zz + 0.25], bend: [0, 0.01, -0.08], chord: [0, 0, 1], w: 0.15, th: 0.045, seg: 5, bone: si[sw[1] > 0.5 ? 1 : 0], id: hash3(s, 8, 2), order: 4 }); }
    z = zb;
  }
  spike(buf, { base: [0, 2.49, z1 - 0.2], tip: [0, 2.96, 10.4], bend: [0, -0.2, 0.12], chord: [0, 1, 0], w: 0.2, th: 0.11, seg: 18, bone: BONE.tail9, pow: 0.75, id: 0.44, order: 6, ao0: 0.7, neck: 0.55 });
  spike(buf, { base: [0, 2.49, z1 + 0.24], tip: [0, 2.15, z1 - 0.12], bend: [0, -0.04, 0.03], chord: [0, -0.4, 1], w: 0.11, th: 0.06, seg: 6, bone: BONE.tail9, id: 0.62, order: 6, ao0: 0.7 });
}

self.onmessage = ({ data: { id, job, params, bones } }) => { try { BONE = bones; const t = performance.now(), r = JOBS[job](params).pack(); r.ms = performance.now() - t; r.job = job; self.postMessage({ id, r }, Object.values(r).filter((a) => a.buffer).map((a) => a.buffer)); } catch (e) { self.postMessage({ id, error: String((e && e.stack) || e) }); } };
