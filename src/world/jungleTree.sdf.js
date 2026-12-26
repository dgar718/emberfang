// Runs in the sculpting workers: a bundle of tapered stems (points x, y, z, radius) melted into one fig tree.
import { smin, noise3 } from '../lib/sdf.js';
const { sqrt, abs, min, max } = Math, GRP = 5;

/** Smooth the control points (Catmull-Rom), pack them as segments and put every few segments into a bounding sphere. */
function prep(st) {
  const id = st.id, P = st.pts, n = P.length, Q = [], sub = 4, at = (i) => P[max(0, min(n - 1, i))];
  for (let i = 0; i < n - 1; i++) { const a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); for (let j = 0; j < sub; j++) { const t = j / sub, t2 = t * t, t3 = t2 * t; Q.push([0, 1, 2, 3].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t2 + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t3))); } } Q.push(P[n - 1]);
  // a little wander so that no stem is perfectly smooth
  let s = 0; const m = Q.length - 1, G = new Float64Array(m * 10); for (let i = 1; i < m; i++) { const w = min(0.22, Q[i][3] * 0.2); Q[i] = [Q[i][0] + w * noise3(i * 0.55, id * 5.1, 1.7), Q[i][1] + w * 0.6 * noise3(i * 0.55, id * 5.1, 8.7), Q[i][2] + w * noise3(i * 0.55, id * 5.1, 15.7), Q[i][3] * (1 + 0.13 * noise3(i * 0.6, id * 3.3, 4.1))]; }
  for (let i = 0; i < m; i++) { const a = Q[i], b = Q[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l2 = dx * dx + dy * dy + dz * dz + 1e-9; G.set([a[0], a[1], a[2], dx, dy, dz, 1 / l2, a[3], b[3] - a[3], s], i * 10); s += sqrt(l2); }
  const ball = (a, b) => { let x = 0, y = 0, z = 0, R = 0; for (let i = a; i <= b; i++) { x += Q[i][0]; y += Q[i][1]; z += Q[i][2]; } const c = b - a + 1; x /= c; y /= c; z /= c; for (let i = a; i <= b; i++) R = max(R, sqrt((Q[i][0] - x) ** 2 + (Q[i][1] - y) ** 2 + (Q[i][2] - z) ** 2) + Q[i][3]); return [x, y, z, R]; };
  const B = []; for (let i = 0; i < m; i += GRP) B.push(...ball(i, min(m, i + GRP))); const [cx, cy, cz, R] = ball(0, m); return { G, m, B: new Float64Array(B), g: B.length / 4, cx, cy, cz, R, id, k: st.k ?? 0.35, tone: st.tone || [1, 1, 1] };
}
const H = { d: 0, r: 0, s: 0, qx: 0, qy: 0, qz: 0, i: 0 };
/** Distance to one stem without its bark relief if it is below lim, otherwise some value >= lim. Leaves the nearest axis data in H. */
function axis(S, x, y, z, lim) {
  let best = lim; const G = S.G, B = S.B; for (let g = 0; g < S.g; g++) { const o4 = g * 4, a = x - B[o4], b = y - B[o4 + 1], c = z - B[o4 + 2], w = best + B[o4 + 3]; if (w <= 0 || a * a + b * b + c * c > w * w) continue; const e = min(S.m, g * GRP + GRP);
    for (let i = g * GRP, o = i * 10; i < e; i++, o += 10) { const px = x - G[o], py = y - G[o + 1], pz = z - G[o + 2]; let t = (px * G[o + 3] + py * G[o + 4] + pz * G[o + 5]) * G[o + 6]; t = t < 0 ? 0 : t > 1 ? 1 : t; const qx = px - G[o + 3] * t, qy = py - G[o + 4] * t, qz = pz - G[o + 5] * t, r = G[o + 7] + G[o + 8] * t, d = sqrt(qx * qx + qy * qy + qz * qz) - r; if (d < best) { best = d; H.r = r; H.s = G[o + 9] + t / sqrt(G[o + 6]); H.qx = qx; H.qy = qy; H.qz = qz; H.i = i; } } } return best;
}
/** Flutes and ridges run along the stem because the noise is read at the offset from its axis. */
function relief(S, d) { const r = H.r, f = 1.15 / (r + 0.08), i = S.id * 7.3, a = noise3(H.qx * f + i, H.qy * f + H.s * 0.16, H.qz * f + i * 0.5 + H.s * 0.13), g = min(8, 3.0 / (r + 0.1)), b = noise3(H.qx * g + i, H.qy * g + H.s * 0.35, H.qz * g + H.s * 0.3); return d - 0.15 * r * a - 0.018 * (r + 0.2) * (1 - abs(b) * 2.4) - 0.012 * noise3(H.qx * 2.1 + i, H.s * 3.1, H.qz * 2.1); }
export function build({ stems, min: lo, max: hi, cell, ao = 1.1 }) {
  const S = stems.map(prep).filter((s) => { const dx = max(lo[0] - s.cx, 0, s.cx - hi[0]), dy = max(lo[1] - s.cy, 0, s.cy - hi[1]), dz = max(lo[2] - s.cz, 0, s.cz - hi[2]); return dx * dx + dy * dy + dz * dz < (s.R + 1) ** 2; });
  const sdf = (x, y, z) => { let d = 6; for (const s of S) { const l = d + s.k + 0.3, a = x - s.cx, b = y - s.cy, c = z - s.cz, w = l + s.R; if (w <= 0 || a * a + b * b + c * c > w * w) continue; let e = axis(s, x, y, z, l); if (e >= l) continue; if (e < 0.7 && e > -0.7) e = relief(s, e); d = smin(d, e, s.k); } return d; };
  let lx = NaN, ly, lz, W = null; const T = [0, 0, 0];
  const pick = (x, y, z) => { if (x === lx && y === ly && z === lz) return W; lx = x; ly = y; lz = z; let d = 9; W = null; for (const q of S) { const e = axis(q, x, y, z, d); if (e < d) { d = e; W = q; } } if (!W) { W = S[0]; axis(W, x, y, z, 1e9); } const o = H.i * 10, G = W.G, l = sqrt(G[o + 6]); T[0] = G[o + 3] * l; T[1] = G[o + 4] * l; T[2] = G[o + 5] * l; return W; };
  return { min: lo, max: hi, cell, sdf, lipschitz: 1.2, project: 1, ao: { dist: ao, steps: 4 }, attributes: {
    // mapping position in the frame of the nearest stem (x and z across, y along the fibres) and the direction of that stem
    tp: { size: 3, fn(x, y, z, nx, ny, nz, o) { const w = pick(x, y, z), k = 1 / max(1 - T[1], 0.05), h = T[0] * k, g = T[2] * k, q = H.qx * T[0] + H.qy * (T[1] - 1) + H.qz * T[2]; o[0] = H.qx - h * q + w.id * 1.37; o[1] = H.s + w.id * 2.11; o[2] = H.qz - g * q + w.id * 0.77; } },
    ax: { size: 4, fn(x, y, z, nx, ny, nz, o) { const w = pick(x, y, z); o[0] = T[0]; o[1] = T[1]; o[2] = T[2]; o[3] = w.id; } },
    color: { size: 3, fn(x, y, z, nx, ny, nz, o) { const c = pick(x, y, z).tone, n = noise3(x * 0.8, y * 0.35, z * 0.8), v = 1 + 0.26 * n + 0.16 * noise3(x * 2.7, y * 1.1, z * 2.7); o[0] = v * 1.03 * c[0]; o[1] = v * c[1]; o[2] = v * (0.96 + 0.06 * n) * c[2]; } } } };
}
