// Signed-distance shapes of the ruins module (no three.js here: this also runs in the sculpt workers): the cliff and the old tree on it.
import { noise3, fbm3, hash3, smin, smax, box, capsule, sstep, mix } from '../lib/sdf.js';
const { abs, min, max, floor, sqrt, hypot } = Math;

/** The falls: foot, unit vector to the right along the wall (seen from the arena), unit vector out of the wall, and the profile the water follows. */
export const FALLS = { foot: [23.69, 0, -20.43], R: [0.342, 0.94], N: [-0.94, 0.342], lip: 12.8, ledge: 8.2, wall: -2.0 }; // 1.2 m left of the layout mark: fits the opening shot
/** Plan of the cliff: z -> x of the wall face, height of its top edge. */
const PATH = [[-42, 18.4, 8.6], [-37, 21.2, 10.2], [-31, 22.9, 11.7], [-26, 24.0, 12.4], [-20, 25.95, 12.9], [-14, 28.1, 13.7], [-7, 30.0, 14.4], [0, 30.8, 14.0], [6, 30.4, 12.6], [11, 28.9, 10.6], [17, 25.6, 7.6]];
const N = 240, Z0 = -42, Z1 = 17, TX = new Float32Array(N + 1), TT = new Float32Array(N + 1), TS = new Float32Array(N + 1);
for (let i = 0; i <= N; i++) { const z = Z0 + ((Z1 - Z0) * i) / N; let k = 0; while (k < PATH.length - 2 && z > PATH[k + 1][0]) k++; const p = (j, c) => PATH[max(0, min(PATH.length - 1, j))][c], t = (z - p(k, 0)) / (p(k + 1, 0) - p(k, 0)), cr = (c) => { const a = p(k - 1, c), b = p(k, c), d = p(k + 1, c), e = p(k + 2, c); return b + 0.5 * t * (d - a + t * (2 * a - 5 * b + 4 * d - e + t * (3 * (b - d) + e - a))); }; TX[i] = cr(1); TT[i] = cr(2); if (i) TS[i] = TS[i - 1] + hypot(TX[i] - TX[i - 1], (Z1 - Z0) / N); }
const look = (T, z) => { const u = max(0, min(N - 0.001, ((z - Z0) / (Z1 - Z0)) * N)), i = floor(u); return T[i] + (T[i + 1] - T[i]) * (u - i); };
export const cliffX = (z) => look(TX, z), cliffTop = (z) => look(TT, z), CLIFF_Z = [Z0, Z1];

// layers of the rock as fractions of the height
const U = [-0.12, 0.075, 0.17, 0.30, 0.385, 0.50, 0.585, 0.72, 0.80, 0.905, 1.0];
/** Stacked, broken layers: every layer is a row of blocks that stick out by different amounts. */
function strata(s, y, d, T) {
  const u = y / T; let j0 = 0; while (j0 < U.length - 2 && u > U[j0 + 1]) j0++; let f = d + 0.85 - 1.1 * max(0, 1 - y / 5) ** 1.5;
  for (let j = max(0, j0 - 1); j <= min(U.length - 2, j0 + 1); j++) {
    const y0 = U[j] * T, y1 = U[j + 1] * T, w = 2.1 + 1.9 * hash3(j, 3, 9), off = hash3(j, 7, 1) * 5, c0 = floor(s / w + off), out = 0.75 * noise3(s * 0.16, j * 0.63, 4.2), base = 1.5 * max(0, 1 - (y0 + y1) / 2 / 5.5) ** 1.4 + (j === U.length - 2 ? 0.32 : 0);
    for (let c = c0 - 1; c <= c0 + 1; c++) {
      const a = (c - off + 0.42 * (hash3(c, j, 11) - 0.5)) * w, b = (c + 1 - off + 0.42 * (hash3(c + 1, j, 11) - 0.5)) * w, h = hash3(c, j, 5), p = base + out + 0.95 * (h - 0.42) * (h > 0.86 ? 1.5 : 1), g = 0.045, ya = y0 + 0.16 * (hash3(c, j, 21) - 0.5), yb = y1 + 0.3 * (hash3(c, j, 31) - 0.6) * (j === U.length - 2 ? 1.6 : 0.4);
      f = min(f, box(s, y, d, (a + b) / 2, (ya + yb) / 2 - 0.05 * (d - p) * (h - 0.5), (p - 3.5) / 2, (b - a) / 2 - g, (yb - ya) / 2 - g, (p + 3.5) / 2, 0.16));
    }
  }
  return f;
}
/** The niche of the falls in its own frame: s to the right, y up, n out of the wall. Two lips, a dividing rib, the broad ledge under the right stream. */
function niche(s, y, n) {
  let f = n + 2.75; // back wall
  f = min(f, box(s, y, n, -1.5, 12.26, -4.0, 1.95, 0.42, 2.05, 0.12), box(s, y, n, 2.12, 12.36, -4.0, 1.42, 0.46, 2.0, 0.12)); // the two lips
  f = min(f, box(s, y, n, 0.6, 9.9, -4.0, 0.3, 3.4, 1.95 + 0.2 * noise3(y * 0.9, 1, 1), 0.15), box(s, y, n, 0.62, 12.72, -4.2, 0.36, 0.5, 2.3, 0.15)); // rib between them
  f = min(f, box(s, y - 0.12 * (s - 0.3), n, 1.75, 7.62, -3.0, 1.25, 0.5, 2.1, 0.14), box(s, y, n, 3.45, 7.9, -3.0, 0.85, 0.55, 2.0, 0.14), box(s, y, n, 0.6, 6.95, -3.0, 0.6, 0.62, 1.75, 0.12)); // ledge, rising to the right
  f = min(f, box(s, y, n, 2.0, 3.5, -3.4, 2.0, 4.0, 1.95, 0.2), box(s, y, n, 4.0, 4.6, -3.2, 0.8, 3.4, 2.15, 0.2)); // wall under it
  f = min(f, box(s, y, n, -2.6, 0.7, -2.6, 0.9, 0.9, 1.5, 0.2), box(s, y, n, -0.7, 0.35, -2.4, 0.8, 0.75, 1.5, 0.2)); return f; // foot
}
const wx = (x, y, z) => 0.34 * noise3(x * 0.42, y * 0.42, z * 0.42 + 7), wy = (x, y, z) => 0.30 * noise3(x * 0.36 + 9, y * 0.5, z * 0.36), wz = (x, y, z) => 0.34 * noise3(x * 0.42, y * 0.42 + 5, z * 0.42);
function cliffBase(x, y, z) {
  const X = look(TX, z), T = look(TT, z), i = (look(TX, z + 0.3) - look(TX, z - 0.3)) / 0.6, d0 = (X - x) / sqrt(1 + i * i); if (d0 > 5) return d0 - 4; if (d0 < -4.5) return -1;
  const qx = x + wx(x, y, z), qy = y + wy(x, y, z), qz = z + wz(x, y, z), s = look(TS, qz), d = d0 - wx(x, y, z) * 0.8; let f = strata(s, qy, d, T);
  const F = FALLS, px = x - F.foot[0], pz = z - F.foot[2], a = px * F.R[0] + pz * F.R[1], w = sstep(5.1, 3.9, abs(a - 0.25)); if (w > 0) f = mix(f, niche(a + wx(x, y, z) * 0.35, y + wy(x, y, z) * 0.35, px * F.N[0] + pz * F.N[1] + 0.12 * noise3(x * 1.3, y * 1.3, z * 1.3)), w);
  // ground on top falls back from the edge, so nothing pokes up behind it
  return smax(f, y - T - 0.35 - 0.12 * max(0, -d0 - 1), 0.3);
}
/** One stretch of the cliff between two z values. */
export function cliff({ z0, z1, cell }) {
  let lo = 1e9, hi = -1e9, top = 0; for (let z = z0 - 0.5; z <= z1 + 0.5; z += 0.25) { lo = min(lo, cliffX(z)); hi = max(hi, cliffX(z)); top = max(top, cliffTop(z)); }
  const g = (v) => floor(v / cell) * cell, rough = (x, y, z) => 0.16 * fbm3(x * 0.9, y * 1.3, z * 0.9, 3) + 0.05 * abs(noise3(x * 3.1, y * 4.3, z * 3.1));
  const sdf = (x, y, z) => { const f = cliffBase(x, y, z); return f > 0.6 || f < -0.6 ? f : f + rough(x, y, z); };
  return { min: [g(lo - 3.7), g(-0.8), g(z0)], max: [g(hi + 2.6), g(top + 1.2), g(z1) + cell * 1.01], cell, sdf, detail: (x, y, z) => sdf(x, y, z) + 0.035 * fbm3(x * 5, y * 7, z * 5, 2), lipschitz: 1.15, project: 1, ao: { dist: 1.3, steps: 5 } };
}

/** Limbs of the cliff tree: [x, y, z, radius] along each, relative to nothing: world metres. The first point sits on or inside its parent. */
export const LIMBS = [
  [[31.6, 11.6, -25.6, 1.9], [31.35, 13.4, -25.6, 1.45], [31.0, 15.3, -25.5, 1.18], [30.2, 17.0, -25.3, 0.95]],                                                       // main trunk, bent to the left
  [[30.2, 16.9, -25.3, 0.85], [28.8, 17.5, -25.0, 0.74], [27.3, 17.7, -24.6, 0.66], [25.9, 18.2, -24.2, 0.54], [24.5, 19.1, -23.8, 0.45], [23.3, 20.1, -23.5, 0.36], [21.9, 21.3, -23.0, 0.25], [20.0, 22.2, -22.7, 0.13]], // long level limb over the falls
  [[30.1, 16.9, -25.3, 0.8], [29.2, 19.0, -25.8, 0.62], [28.1, 20.8, -26.3, 0.5], [26.8, 22.6, -27.0, 0.33], [25.1, 23.8, -27.9, 0.16]],                              // second limb, steep
  [[32.5, 11.8, -26.3, 1.3], [32.45, 14.6, -26.2, 0.9], [31.9, 17.6, -26.0, 0.66], [31.75, 19.8, -25.8, 0.56], [32.5, 21.8, -25.2, 0.4], [34.0, 23.4, -24.6, 0.24], [35.9, 24.3, -24.0, 0.12]], // second stem, a gap of sky between them
  [[32.0, 17.9, -26.0, 0.46], [33.5, 19.8, -27.3, 0.36], [35.8, 21.1, -28.5, 0.24], [38.0, 21.8, -29.6, 0.12]],
  [[26.4, 17.9, -24.4, 0.36], [24.7, 17.35, -23.6, 0.26], [22.9, 17.0, -23.2, 0.19], [21.0, 17.5, -23.1, 0.13], [18.6, 18.4, -23.4, 0.07]],                              // low branch on the left
  [[27.4, 17.8, -24.6, 0.34], [26.3, 19.5, -23.0, 0.25], [25.3, 21.3, -21.6, 0.16], [24.6, 22.4, -20.4, 0.08]],
  [[29.6, 18.7, -25.7, 0.36], [30.0, 21.0, -24.0, 0.25], [30.6, 23.0, -22.4, 0.15], [31.0, 24.2, -21.0, 0.08]],
  [[31.8, 19.4, -25.9, 0.36], [30.4, 21.6, -28.0, 0.25], [29.8, 23.4, -29.8, 0.15], [29.4, 24.4, -31.4, 0.08]],
];
export function tree({ cell }) {
  const C = []; for (const L of LIMBS) for (let i = 0; i < L.length - 1; i++) { const a = L[i], b = L[i + 1]; if (b[3] < 0.19) continue; const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], r = hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + max(a[3], b[3]); C.push([a, b, m, r]); }
  const roots = []; for (let i = 0; i < 9; i++) { const t = i * 0.7 + 0.3 * hash3(i, 1, 1), l = 2.0 + 1.6 * hash3(i, 2, 1); roots.push([31.6 + Math.cos(t) * 0.9, 13.6, -25.8 + Math.sin(t) * 0.9, 31.6 + Math.cos(t) * l, 11.8, -25.8 + Math.sin(t) * l, 0.55, 0.2]); }
  const sdf = (x, y, z) => {
    let f = 1e3; for (const [a, b, m, r] of C) { const e = hypot(x - m[0], y - m[1], z - m[2]) - r; if (e > min(f, 3) + 0.5) { f = min(f, e + 0.4); continue; } f = smin(f, capsule(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], a[3], b[3]), 0.3); }
    if (y < 15) for (const q of roots) f = smin(f, capsule(x, y, z, ...q), 0.6);
    return f > 0.5 ? f : f + 0.07 * noise3(x * 1.4, y * 0.5, z * 1.4) + 0.03 * noise3(x * 4, y * 1.1, z * 4);
  };
  return { min: [19.6, 12, -31], max: [38, 25, -20], cell, sdf, project: 1, ao: { dist: 0.9, steps: 4 } };
}
