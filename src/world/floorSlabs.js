// Everything of the floor that stands above the water: raised broken slabs, the curb of the arena and loose rubble, as one mesh.
// The outlines in the first list were traced from the opening shot; the rest is scattered with a fixed seed.
import * as THREE from 'three';
import { rng, clamp, sat, smooth } from '../lib/util.js';

// height of the top (m), moss amount, outline [x, z]
const TRACED = [
  [0.034, 0.5, [[-1.37, 14.32], [-1.03, 13.94], [-0.61, 13.44], [-0.06, 13.14], [0.19, 13.21], [0.3, 13.72], [0.38, 14.2], [0.4, 14.85], [-0.03, 14.9], [-0.45, 14.8], [-0.96, 14.56]]],
  [0.052, 0.55, [[0.27, 12.02], [0.81, 11.74], [1.26, 11.85], [1.5, 12.3], [1.62, 13.0], [1.5, 13.66], [0.94, 13.7], [0.4, 13.74], [0.3, 13.33], [0.23, 12.77]]],
  [0.058, 0.35, [[0.5, 13.8], [1.0, 13.76], [1.56, 13.72], [2.02, 13.5], [2.47, 13.58], [2.59, 14.39], [2.19, 14.57], [1.29, 14.62], [0.56, 14.68], [0.56, 14.33]]],
  [0.042, 0.3, [[1.72, 13.05], [1.9, 12.92], [2.35, 13.12], [2.49, 13.48], [2.02, 13.42], [1.62, 13.58]]],
  [0.036, 0.5, [[2.0, 12.45], [2.38, 12.42], [2.6, 12.75], [2.36, 13.02], [1.95, 12.85]]],
  [0.118, 1.0, [[3.22, 12.93], [3.79, 12.5], [4.16, 12.55], [4.66, 12.79], [4.79, 13.28], [3.93, 14.21], [3.47, 14.21], [3.09, 14.04], [3.0, 13.53]]],
  [0.045, 0.6, [[2.7, 14.6], [3.02, 14.45], [3.42, 14.55], [3.33, 14.96], [3.02, 15.15], [2.62, 15.07]]],
  [0.058, 0.7, [[-0.71, 16.77], [-0.55, 16.59], [-0.21, 16.36], [0.19, 16.28], [0.78, 16.35], [1.05, 16.62], [0.81, 16.95], [0.33, 17.12], [-0.17, 17.03], [-0.49, 16.92]]],
  [0.075, 0.7, [[-1.36, 17.93], [-1.19, 17.72], [-0.87, 17.52], [-0.52, 17.41], [-0.22, 17.41], [-0.2, 17.65], [-0.4, 17.84], [-0.42, 18.04], [-0.49, 18.2], [-0.63, 18.23], [-0.85, 18.16], [-1.03, 18.14], [-1.2, 18.04]]],
  [0.017, 0.8, [[-3.48, 15.96], [-3.09, 15.82], [-2.67, 15.86], [-2.24, 15.99], [-1.84, 16.14], [-1.54, 16.31], [-1.42, 16.41], [-1.65, 16.52], [-1.97, 16.63], [-2.26, 16.8], [-2.6, 16.77], [-2.8, 16.71], [-3.27, 16.62]]],
  [0.088, 0.8, [[-8.1, 14.05], [-8.3, 12.99], [-8.32, 12.51], [-7.62, 12.72], [-6.98, 13.27], [-6.62, 14.0], [-6.94, 14.22], [-7.04, 14.7], [-7.35, 14.81]]],
  [0.115, 1.0, [[-7.87, 12.5], [-7.44, 12.4], [-6.73, 13.1], [-6.4, 13.81], [-6.53, 13.96], [-6.86, 13.24], [-7.48, 12.66]]],
  [0.055, 0.8, [[-9.52, 12.32], [-9.01, 12.0], [-8.62, 12.11], [-8.45, 12.58], [-8.43, 13.34], [-8.61, 13.9], [-9.3, 13.4]]],
];
// centre x, z, mean radius, height, moss: the seldom seen rest, same style
const MORE = [[4.6, 15.4, 0.95, 0.06, 0.6], [6.2, 14.2, 1.1, 0.085, 0.7], [7.6, 13.0, 0.95, 0.05, 0.5], [5.7, 12.1, 0.8, 0.04, 0.5], [6.9, 15.9, 0.8, 0.09, 0.9], [2.4, 16.6, 0.85, 0.05, 0.6], [4.0, 17.1, 0.8, 0.075, 0.8], [8.9, 11.6, 0.8, 0.07, 0.8], [8.6, 14.9, 0.75, 0.06, 0.8],
  [-5.4, 15.5, 0.7, 0.03, 0.8], [-9.9, 14.3, 0.8, 0.09, 1.0], [-10.9, 12.4, 0.75, 0.06, 0.9], [-15.9, 6.3, 0.95, 0.08, 0.9], [-16.6, 3.6, 0.7, 0.05, 0.9], [-15.8, -5.0, 0.85, 0.06, 0.9], [-10.5, -13.0, 0.9, 0.05, 0.8], [3.7, -16.4, 0.95, 0.06, 0.7], [6.0, -15.9, 0.7, 0.09, 0.9], [13.6, -9.9, 0.95, 0.08, 0.8], [15.6, -7.4, 0.7, 0.05, 0.9], [16.2, 3.4, 0.95, 0.07, 0.9], [15.0, 6.0, 0.75, 0.05, 0.8], [11.9, 11.3, 0.9, 0.08, 0.9]];

/** Collects outlines as bevelled, chipped stones. Vertex data: position, normal, aS (edge distance, id, moss, kind), aD (surface coordinates in metres). */
class Stones {
  constructor() { this.p = []; this.n = []; this.s = []; this.d = []; this.i = []; this.v = 0; }
  vert(x, y, z, nx, ny, nz, e, id, moss, kind, u, v) { const l = Math.hypot(nx, ny, nz) || 1; this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.s.push(e, id, moss, kind); this.d.push(u, v); return this.v++; }
  strip(a, b, n) { for (let k = 0; k < n; k++) { const j = (k + 1) % n; this.i.push(a + k, b + k, a + j, a + j, b + k, b + j); } }
  /** poly: [[x, z], ...] in any winding, h: height of the top, seg: spacing of the outline points, tilt: slope of the top */
  add(poly, h, { R, seg = 0.08, moss = 0.5, bevel = 0.016, rough = 0.022, chips = 1.5, lean = false, tilt = [0, 0], base = -0.05, kind = 0 }) {
    let A = 0, cx = 0, cz = 0; const m = poly.length; for (let k = 0; k < m; k++) { const a = poly[k], b = poly[(k + 1) % m]; A += a[0] * b[1] - b[0] * a[1]; cx += a[0] / m; cz += a[1] / m; } if (A < 0) poly = poly.slice().reverse();
    // resample the outline, then break pieces out of it: "br" is how far the edge has crumbled at each point
    const q = []; for (let k = 0; k < m; k++) { const a = poly[k], b = poly[(k + 1) % m], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / seg)); for (let j = 0; j < n; j++) { const t = (j + (j ? R.range(-0.3, 0.3) : 0)) / n; q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); } }
    const n = q.length, id = R(), br = new Array(n).fill(0), jag = q.map(() => (R() - 0.5) * rough), W = q.map((c, k) => { const a = q[(k + n - 1) % n], b = q[(k + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dz / l, -dx / l]; });   // outward for counter-clockwise (x, z)
    for (let c = Math.round((n * seg * chips) / 0.8); c > 0; c--) { const k0 = R.int(0, n - 1), w = R.int(1, 5), d = R.range(0.2, 1); for (let j = 0; j < w; j++) br[(k0 + j) % n] = Math.max(br[(k0 + j) % n], d * R.range(0.7, 1)); }
    const o = q.map((c, k) => { const d = jag[k] - br[k] * rough * 2.6; return [c[0] + W[k][0] * d, c[1] + W[k][1] * d]; }), top = (x, z) => h + (x - cx) * tilt[0] + (z - cz) * tilt[1]; let arc = 0; const L = o.map((c, k) => { const r = arc, e = o[(k + 1) % n]; arc += Math.hypot(e[0] - c[0], e[1] - c[1]); return r; });
    const ring = (fn) => { const s = this.v; for (let k = 0; k < n; k++) fn(k, o[k], W[k]); return s; }, bv = o.map((c, k) => Math.min(bevel * R.range(0.3, 1.3) + br[k] * h * 0.62, h * 0.86)), inw = o.map((c, k) => bevel * R.range(0.5, 1.4) + br[k] * R.range(0.03, 0.11));
    const inward = (c, d) => { const dx = cx - c[0], dz = cz - c[1], l = Math.hypot(dx, dz) || 1, t = Math.min(d, l * 0.5) / l; return [c[0] + dx * t, c[1] + dz * t]; };
    // side in two uneven layers, from below the water up to the broken edge
    const side = (y, out) => ring((k, c, w) => { const u = out(k), v = y(k, c); this.vert(c[0] + w[0] * u, v, c[1] + w[1] * u, w[0], 0.12, w[1], 0, id, moss, kind + 1, L[k] + id * 5, v); }), edge = o.map((c, k) => Math.max(top(c[0], c[1]) - bv[k], 0.003));
    const a0 = side(() => base, () => 0.02), a2 = side((k) => edge[k], () => 0); if (lean) this.strip(a0, a2, n); else { const a1 = side((k) => edge[k] * R.range(0.3, 0.6), () => (R() - 0.25) * rough * 1.1); this.strip(a0, a1, n); this.strip(a1, a2, n); }
    // broken shoulder and uneven face
    const b0 = ring((k, c, w) => this.vert(c[0], edge[k], c[1], w[0], 0.7, w[1], 0, id, moss, kind, c[0], c[1])), b1 = ring((k, c, w) => { const e = inward(c, inw[k] + 0.004); this.vert(e[0], top(e[0], e[1]) - 0.0015 * R(), e[1], w[0] * 0.22 - tilt[0], 1, w[1] * 0.22 - tilt[1], 0.03, id, moss, kind, e[0], e[1]); }); this.strip(b0, b1, n);
    const b2 = lean ? b1 : ring((k, c) => { const d = 0.12 + 0.05 * R(), e = inward(c, d); this.vert(e[0], top(e[0], e[1]) + (R() - 0.5) * 0.005, e[1], -tilt[0], 1, -tilt[1], d, id, moss, kind, e[0], e[1]); }); if (!lean) this.strip(b1, b2, n);
    const mid = this.vert(cx, top(cx, cz) + 0.004, cz, -tilt[0], 1, -tilt[1], 0.5, id, moss, kind, cx, cz); for (let k = 0; k < n; k++) this.i.push(b2 + k, mid, b2 + ((k + 1) % n));
    return { poly, h, top, cx, cz, o, W, edge, moss };
  }
  /** A cushion of moss: a low lumpy dome, stretched along (ux, uz). */
  cushion(R, x, y, z, len, wid, hgt, ux, uz) {
    const n = 7, id = R(), rows = []; for (const [f, g, e] of [[1.12, -0.35, 0], [0.8, 0.55, 0.5]]) { const s = this.v; for (let k = 0; k < n; k++) { const a = (k / n) * 6.2832 + id * 6, j = R.range(0.65, 1.3), c = Math.cos(a) * len * f * j, d = Math.sin(a) * wid * f * j; const px = x + ux * c - uz * d, pz = z + uz * c + ux * d; this.vert(px, y + hgt * g * R.range(0.6, 1.4), pz, ((px - x) / len) * 0.8, 0.5 + g, ((pz - z) / wid) * 0.8, e, id, 1, 4, px, pz + y); } rows.push(s); }
    this.strip(rows[0], rows[1], n); const c = this.vert(x, y + hgt, z, 0, 1, 0, 1, id, 1, 4, x, z); for (let k = 0; k < n; k++) this.i.push(rows[1] + k, c, rows[1] + ((k + 1) % n));
  }
  /** A tuft of moss and small leaves: single triangles that bend outward. aS.x runs from 0 at the root to 1 at the tip. */
  tuft(R, x, y, z, r, h, blades) {
    const id = R(); for (let k = 0; k < blades; k++) { const a = R() * 6.2832, q = r * Math.sqrt(R()), dx = Math.cos(a), dz = Math.sin(a), bx = x + dx * q, bz = z + dz * q, H = h * R.range(0.5, 1.35), w = R.range(0.003, 0.0065) + H * 0.05, b = H * R.range(0.3, 1.1), t = clamp(id + R.range(-0.25, 0.25), 0, 1);
      const i = this.vert(bx - dz * w, y - 0.012, bz + dx * w, dx * 0.4, 1, dz * 0.4, 0, t, 1, 5, bx, bz); this.vert(bx + dz * w, y - 0.012, bz - dx * w, dx * 0.4, 1, dz * 0.4, 0, t, 1, 5, bx, bz); this.vert(bx + dx * b, y + H, bz + dz * b, dx * 0.7, 0.8, dz * 0.7, 1, t, 1, 5, bx, bz); this.i.push(i, i + 1, i + 2); }
  }
  /** Moss along the broken rim of a slab, in clumps: low cushions with tufts on and beside them. */
  rim(R, s, density, step = 1) {
    const n = s.o.length; let on = 0; for (let k = 0; k < n; k++) { if (on <= 0 && R() < 0.12 * density * s.moss * step) on = R.int(2, 8); if (on-- <= 0) continue; const [x, z] = s.o[k], w = s.W[k], a = R.range(-0.05, 0.03), y = s.edge[k] * R.range(0.55, 1.0);
      if (k % 3 === 0) this.cushion(R, x + w[0] * a, y, z + w[1] * a, R.range(0.06, 0.15), R.range(0.035, 0.09), R.range(0.014, 0.036), -w[1], w[0]);
      for (let j = 0; j < 2; j++) { const c = R.range(-0.07, 0.045), u = R.range(-0.06, 0.06); this.tuft(R, x + w[0] * c - w[1] * u, c > 0.015 ? Math.max(0.004, y * 0.4) : y + 0.008, z + w[1] * c + w[0] * u, R.range(0.015, 0.045), R.range(0.02, 0.075), step > 1 ? 6 : 8); } }
  }
  /** The lower layer of a split slab: a thin wet ledge that shows round its foot. */
  ledge(R, poly, h) { let cx = 0, cz = 0; for (const p of poly) { cx += p[0] / poly.length; cz += p[1] / poly.length; } const q = poly.map(([x, z]) => { const l = Math.hypot(x - cx, z - cz), k = 1 + (R() < 0.35 ? -0.12 : R.range(0.03, 0.17)) / l; return [cx + (x - cx) * k, cz + (z - cz) * k]; }); this.add(q, h, { R, seg: 0.13, moss: 0.4, bevel: 0.006, rough: 0.035, chips: 2.2, lean: true }); }
  geometry() { const g = new THREE.BufferGeometry(); const F = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); F('position', this.p, 3); F('normal', this.n, 3); F('aS', this.s, 4); F('aD', this.d, 2); g.setIndex(this.v > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1)); return g; }
}

function blob(R, cx, cz, r, n = R.int(5, 8)) { const st = R() * 6.28, sq = R.range(0.7, 1.0), a0 = R() * 3.14, out = []; for (let k = 0; k < n; k++) { const a = st + ((k + R.range(-0.28, 0.28)) / n) * 6.2832, d = r * R.range(0.82, 1.18), x = Math.cos(a) * d, z = Math.sin(a) * d * sq; out.push([cx + x * Math.cos(a0) - z * Math.sin(a0), cz + x * Math.sin(a0) + z * Math.cos(a0)]); } return out; }

export function buildStones() {
  const R = rng(4711), S = new Stones(), walk = [];
  for (const [h, moss, p] of TRACED) { const s = S.add(p, h, { R, moss, seg: 0.07, tilt: [R.range(-0.006, 0.006), R.range(-0.004, 0.008)] }); walk.push(s); S.rim(R, s, 1); if (h > 0.054) S.ledge(R, p, R.range(0.012, 0.024)); }
  for (const [x, z, r, h, moss] of MORE) { const s = S.add(blob(R, x, z, r), h, { R, moss, seg: 0.15, tilt: [R.range(-0.012, 0.012), R.range(-0.012, 0.012)] }); walk.push(s); S.rim(R, s, 1.2, 2); }
  // curb: a broken ring of long blocks, sunk and shoved about, then rubble behind and between them. The inner edge stays outside the walkable circle.
  for (let a = 0; a < 6.283; ) {
    const len = R.range(0.55, 1.5), da = len / 18.95, m = a + da / 2, gone = R() < 0.17 || (Math.sin(m) > 0 && Math.abs(Math.cos(m) * 18.95 + 2.4) < 3.1),   // open water where the opening shot looks over the rim
       d = R.range(0.34, 0.6), rc = 18.42 + d / 2 + R.range(0, 0.22), yaw = R.range(-0.09, 0.09), c = Math.cos(m + yaw), s = Math.sin(m + yaw), x = Math.cos(m) * rc, z = Math.sin(m) * rc, hl = len / 2 - R.range(0.015, 0.05), hd = d / 2; a += da;
    if (!gone) { const q = [[-hd, -hl], [hd * R.range(0.8, 1), -hl * R.range(0.86, 1)], [hd, 0], [hd * R.range(0.75, 1), hl * R.range(0.86, 1)], [-hd * R.range(0.85, 1), hl]].map(([u, v]) => [x + u * c - v * s, z + u * s + v * c]); S.add(q, R.range(0.05, 0.24), { R, seg: 0.24, moss: R.range(0.5, 1), bevel: 0.03, rough: 0.04, lean: true, tilt: [R.range(-0.07, 0.07), R.range(-0.07, 0.07)], kind: 2 }); }
  }
  for (let k = 0; k < 70; k++) { const a = R() * 6.283, r = R.range(19.05, 19.8), s = R.range(0.1, 0.3); S.add(blob(R, Math.cos(a) * r, Math.sin(a) * r, s, R.int(5, 7)), s * R.range(0.4, 0.9), { R, seg: 0.6, moss: R.range(0.5, 1), bevel: s * 0.22, rough: 0.02, lean: true, chips: 0, tilt: [R.range(-0.25, 0.25), R.range(-0.25, 0.25)], kind: 2 }); }
  return { geometry: S.geometry(), heightAt: heightField(walk) };
}

/** Walkable height, rasterised once: slabs with their rims rounded off so the hero does not jitter. */
function heightField(list) {
  const G = 800, C = 40 / G, H = new Float32Array(G * G);
  for (const s of list) {
    const xs = s.poly.map((p) => p[0]), zs = s.poly.map((p) => p[1]), i0 = Math.floor((Math.min(...xs) + 20) / C), i1 = Math.ceil((Math.max(...xs) + 20) / C), j0 = Math.floor((Math.min(...zs) + 20) / C), j1 = Math.ceil((Math.max(...zs) + 20) / C);
    for (let j = Math.max(0, j0); j <= Math.min(G - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(G - 1, i1); i++) {
      const x = (i + 0.5) * C - 20, z = (j + 0.5) * C - 20; let inside = false, d = 9; const P = s.poly;
      for (let a = 0, b = P.length - 1; a < P.length; b = a++) { const [ax, az] = P[a], [bx, bz] = P[b]; if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside; const ex = bx - ax, ez = bz - az, t = sat(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)); d = Math.min(d, Math.hypot(x - ax - ex * t, z - az - ez * t)); }
      if (inside) H[j * G + i] = Math.max(H[j * G + i], Math.min(0.12, s.top(x, z)) * smooth(-0.02, 0.20, d));
    }
  }
  return (x, z) => { const u = clamp((x + 20) / C - 0.5, 0, G - 1.001), v = clamp((z + 20) / C - 0.5, 0, G - 1.001), i = u | 0, j = v | 0, a = u - i, b = v - j, o = j * G + i; return (H[o] * (1 - a) + H[o + 1] * a) * (1 - b) + (H[o + G] * (1 - a) + H[o + G + 1] * a) * b; };
}
