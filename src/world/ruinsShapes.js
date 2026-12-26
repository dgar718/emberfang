// Stone blocks of the ruins, meshed without three.js so the work can run in a worker (see ruinsWorker.js).
// Every stone is a rounded box with worn edges, bites and broken corners. Its surface is found by walking from a grid on the
// plain box towards the inside of the signed-distance shape: dense lines at the edges, few in the middle of the faces.
import { noise3, smax, box } from '../lib/sdf.js';
import { FALLS } from './ruinsSdf.js';
const { abs, min, max, floor, sin, cos, tan, sqrt, PI, hypot } = Math, D2R = PI / 180, cl = (v, a, b) => (v < a ? a : v > b ? b : v);

export function rng(seed) { let a = (seed * 2654435761) >>> 0; const r = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; r.r = (a, b) => a + (b - a) * r(); return r; }
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qaxis = (x, y, z, a) => { const s = sin(a / 2); return [x * s, y * s, z * s, cos(a / 2)]; };
const euler = (yaw, tx, tz) => qmul(qaxis(0, 1, 0, yaw), qmul(qaxis(1, 0, 0, tx), qaxis(0, 0, 1, tz)));
const rot = (q, x, y, z, o) => { const tx = 2 * (q[1] * z - q[2] * y), ty = 2 * (q[2] * x - q[0] * z), tz = 2 * (q[0] * y - q[1] * x); o[0] = x + q[3] * tx + q[1] * tz - q[2] * ty; o[1] = y + q[3] * ty + q[2] * tx - q[0] * tz; o[2] = z + q[3] * tz + q[0] * ty - q[1] * tx; return o; };

/**
 * Triangles that can be seen from inside the arena (or mirrored in its wet floor). Nobody ever walks behind the ruins, so the rest is dropped.
 * Shadows do not suffer: three draws the faces turned away from the light into the map, and what stands towards the sun shows those to the arena.
 */
export function cull(P, N, I, R = 19.4, H = 10) {
  const out = new Uint32Array(I.length); let n = 0; for (let i = 0; i < I.length; i += 3) {
    let ok = false; for (let k = 0; k < 3 && !ok; k++) { const a = I[i + k] * 3, x = N[a], y = N[a + 1], z = N[a + 2], d = x * P[a] + y * P[a + 1] + z * P[a + 2] - 0.1; ok = R * hypot(x, z) + H * abs(y) > d || 21.6 * z - 2 * x + 1.5 * y > d; } // second test: the opening camera stands a little outside
    if (ok) { out[n] = I[i]; out[n + 1] = I[i + 1]; out[n + 2] = I[i + 2]; n += 3; } }
  return out.slice(0, n);
}
const mesh = () => ({ p: [], n: [], ao: [], c: [], q: [], g: [], i: [] });
const pack = (M) => ({ position: new Float32Array(M.p), normal: new Float32Array(M.n), index: cull(M.p, M.n, M.i), ao: new Float32Array(M.ao), attributes: { color: { size: 3, array: new Float32Array(M.c) }, bq: { size: 4, array: new Float32Array(M.q) }, gly: { size: 4, array: new Float32Array(M.g) } } });

/** Grid lines along one axis: three at each worn edge (two on plain stones), even steps between, plus extra lines where something was bitten off. */
function lines(H, r, step, extra, fine, round) {
  if (round) return [-1, -0.82, -0.52, -0.18, 0.18, 0.52, 0.82, 1].map((v) => v * H);
  const e = 1.15 * r, inner = H - e, L = fine ? [-H, -H + 0.45 * r, H - 0.45 * r, H] : [-H, H]; if (inner < r * 0.6) return [-H, -H * 0.45, H * 0.45, H];
  const n = max(1, Math.round((2 * inner) / step)); for (let i = 0; i <= n; i++) L.push(-inner + (2 * inner * i) / n);
  for (const t of extra) if (abs(t) < inner && !L.some((l) => abs(l - t) < (fine ? 0.05 : 0.11))) L.push(t);
  return L.sort((a, b) => a - b);
}

const o3 = [0, 0, 0], nb = [0, 0, 0], AOS = [[0.05, 1], [0.13, 1], [0.32, 0.9], [0.75, 0.7]];
/** Distance to the plain boxes of the neighbours. */
function around(near, x, y, z) { let d = 1e9; for (const b of near) { rot(b.qi, x - b.c[0], y - b.c[1], z - b.c[2], nb); const v = box(nb[0], nb[1] + b.low, nb[2], 0, 0, 0, b.h[0], b.h[1] - b.low, b.h[2]); if (v < d) d = v; } return d; }

/**
 * Append one stone to M. b: { c centre, h half sizes, q rotation, r edge wear, step, seed, bites, breaks, slope [x,z] of the top, tint, gly kind }.
 * near: blocks that may cover it, map(x,y,z,out): block-group space -> world, gl: { x, y, s, mirror } centre of the inlaid sign.
 */
function stone(M, b, near, map, wq, gl) {
  const R = rng(b.seed + 11), H = b.h, r = b.round ? 0.8 * min(...H) : min(b.r, 0.4 * min(...H)), lump = b.round ? 0.2 * min(...H) : 0, sd = (b.seed * 7.31) % 97, inset = min(0.34, 0.62 * min(...H)), ex = [[], [], []], bites = [], cuts = [];
  for (let k = 0; k < b.bites; k++) { const ax = R() < 0.55 ? 1 : R() < 0.5 ? 0 : 2, a1 = (ax + 1) % 3, a2 = (ax + 2) % 3, rad = 0.07 + 0.24 * R() * R(), off = rad * R.r(0.38, 0.62), t = R.r(-0.95, 0.95) * H[ax], c = [0, 0, 0]; c[ax] = t; c[a1] = (R() < 0.5 ? -1 : 1) * (H[a1] + off); c[a2] = (R() < 0.5 ? -1 : 1) * (H[a2] + off); bites.push([c[0], c[1], c[2], rad]); ex[ax].push(t - rad * 0.4, t + rad * 0.4); }
  for (let k = 0; k < b.breaks; k++) { const s = [R() < 0.5 ? -1 : 1, R() < 0.65 ? 1 : -1, R() < 0.6 ? 1 : -1], n = [s[0] * R.r(0.3, 1), s[1] * R.r(0.3, 1), s[2] * R.r(0.3, 1)], l = hypot(...n), dp = inset * R.r(0.35, 1.05); n[0] /= l; n[1] /= l; n[2] /= l; cuts.push([n[0], n[1], n[2], n[0] * s[0] * H[0] + n[1] * s[1] * H[1] + n[2] * s[2] * H[2] - dp]); for (let a = 0; a < 3; a++) ex[a].push(s[a] * (H[a] - dp * 0.8), s[a] * (H[a] - dp * 1.6)); }
  const f = (x, y, z) => {
    const n1 = noise3(x * 1.9 + sd, y * 1.9, z * 1.9), n2 = noise3(x * 6.7, y * 6.7 + sd, z * 6.7), rr = r * cl(0.46 + 0.75 * n1 + 0.5 * n2, 0.16, 1);
    let d = box(x, y, z, 0, 0, 0, H[0], H[1], H[2], lump ? r : rr) + b.wave * n1 + 0.004 * n2; if (lump) d += lump * (0.6 + noise3(x * 1.1 + sd, y * 1.3, z * 1.1) + 0.4 * n1);
    for (const c of cuts) d = max(d, c[0] * x + c[1] * y + c[2] * z - c[3] + 0.03 * n2 + 0.03 * n1);
    for (const c of bites) d = smax(d, c[3] * (1 + 0.35 * n2) - hypot(x - c[0], y - c[1], z - c[2]), 0.02);
    return d;
  };
  const S = b.slope, tilt = (x, y, z) => y + (S[0] * x + S[1] * z) * cl((y + H[1]) / (2 * H[1]), 0, 1); // slanted top, straight foot
  const world = (x, y, z, o) => { rot(b.q, x, tilt(x, y, z), z, o); return map(o[0] + b.c[0], o[1] + b.c[1], o[2] + b.c[2], o); };
  const L = [0, 1, 2].map((a) => lines(H[a], r, a === 1 ? b.step : b.step * 1.25, ex[a], b.fine, b.round)), P = [0, 0, 0], G = [0, 0, 0], w0 = [0, 0, 0], w1 = [0, 0, 0], w2 = [0, 0, 0], g0 = [0, 0, 0], gn = [0, 0, 0], E = 0.011;
  for (let a = 0; a < 3; a++) for (const s of [-1, 1]) {
    if (a === 1 && s < 0 && b.c[1] - H[1] < 0.05) continue; // the underside of what stands in the ground
    const u = (a + 1) % 3, v = (a + 2) % 3, U = L[u], V = L[v], nu = U.length, nv = V.length, id = new Int32Array(nu * nv).fill(-1), keep = new Uint8Array(nu * nv), buf = [];
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      P[a] = s * H[a]; P[u] = U[i]; P[v] = V[j]; let dx = cl(P[0], inset - H[0], H[0] - inset) - P[0], dy = cl(P[1], inset - H[1], H[1] - inset) - P[1], dz = cl(P[2], inset - H[2], H[2] - inset) - P[2]; const l = hypot(dx, dy, dz); dx /= l; dy /= l; dz /= l;
      let t = 0; for (let k = 0; k < 6; k++) { const d = f(P[0] + dx * t, P[1] + dy * t, P[2] + dz * t); t = cl(t + d * 0.95, -0.03, l); if (abs(d) < 0.0015) break; }
      const x = P[0] + dx * t, y = P[1] + dy * t, z = P[2] + dz * t, A = f(x + E, y - E, z - E), B = f(x - E, y - E, z + E), C = f(x - E, y + E, z - E), D = f(x + E, y + E, z + E);
      G[0] = A - B - C + D; G[1] = -A - B + C + D; G[2] = -A + B - C + D; const gl2 = hypot(...G) || 1; G[0] /= gl2; G[1] /= gl2; G[2] /= gl2;
      // carry the normal through the slant, lean and flare by mapping two tangents
      const ux = abs(G[1]) < 0.9 ? 0 : 1, uy = 1 - ux; let ax = uy * G[2], ay = -ux * G[2], az = ux * G[1] - uy * G[0]; const al = hypot(ax, ay, az); ax /= al; ay /= al; az /= al; const bx = G[1] * az - G[2] * ay, by = G[2] * ax - G[0] * az, bz = G[0] * ay - G[1] * ax;
      world(x, y, z, w0); world(x + ax * 0.01, y + ay * 0.01, z + az * 0.01, w1); world(x + bx * 0.01, y + by * 0.01, z + bz * 0.01, w2); for (let k = 0; k < 3; k++) { w1[k] -= w0[k]; w2[k] -= w0[k]; }
      let nx = w1[1] * w2[2] - w1[2] * w2[1], ny = w1[2] * w2[0] - w1[0] * w2[2], nz = w1[0] * w2[1] - w1[1] * w2[0]; const nl = hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
      // occlusion and hidden parts, measured in group space against the neighbours
      rot(b.q, x, tilt(x, y, z), z, g0); const X = g0[0] + b.c[0], Y = g0[1] + b.c[1], Z = g0[2] + b.c[2]; rot(b.q, G[0], G[1], G[2], gn); let occ = 0, ws = 0, open = 0;
      for (const [h, k] of AOS) { const gy = Y + gn[1] * h, d = min(near.length ? around(near, X + gn[0] * h, gy, Z + gn[2] * h) : 9, gy + 0.06); occ += k * cl(1 - d / h, 0, 1); ws += k; if (h === 0.13 && d > 0.03) open = 1; }
      if (!open) { P[a] = 0; for (const [p, q] of [[u, 1], [u, -1], [v, 1], [v, -1]]) { const w = [x, y, z]; w[p] += q * 0.24; w[a] += s * 0.13; rot(b.q, ...w, o3); if (around(near, o3[0] + b.c[0], o3[1] + b.c[1], o3[2] + b.c[2]) > 0.02) { open = 1; break; } } }
      const k = i + nu * j; keep[k] = open && Y > -0.45 ? 1 : 0; const front = b.gly ? 1 : 0;
      const e0 = H[0] - abs(P[0]), e1 = H[1] - abs(P[1]), e2 = H[2] - abs(P[2]), edge = Math.exp(-max(min(e0, e1), min(max(e0, e1), e2)) / (r * 0.9)); // distance to the nearest edge of the box
      buf.push([w0[0], w0[1], w0[2], nx, ny, nz, 1 - occ / ws, front ? ((X - gl.x) / gl.s) * (gl.mirror || 1) : 0, front ? (Y - gl.y) / gl.s : 0, edge]);
    }
    const lit = a === 2 && s > 0 ? b.lit : 1; // the front can be paler than the sides
    const put = (k) => { if (id[k] >= 0) return id[k]; const e = buf[k]; id[k] = M.p.length / 3; M.p.push(e[0], e[1], e[2]); M.n.push(e[3], e[4], e[5]); M.ao.push(max(0.03, e[6])); M.c.push(b.tint[0] * lit, b.tint[1] * lit, b.tint[2] * lit); M.q.push(...wq(b.q)); M.g.push(e[7], e[8], (b.gly || 0) + 0.9 * e[9], (b.seed * 0.6180339) % 1); return id[k]; };
    for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) {
      const A = i + nu * j, B = A + 1, C = B + nu, D = A + nu; if (!(keep[A] || keep[B] || keep[C] || keep[D])) continue; const q = [put(A), put(B), put(C), put(D)]; if (s < 0) { const t = q[1]; q[1] = q[3]; q[3] = t; }
      const e = buf[A], g = buf[C], h = buf[B], k = buf[D], ac = (e[0] - g[0]) ** 2 + (e[1] - g[1]) ** 2 + (e[2] - g[2]) ** 2, bd = (h[0] - k[0]) ** 2 + (h[1] - k[1]) ** 2 + (h[2] - k[2]) ** 2;
      if (ac <= bd) M.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); else M.i.push(q[0], q[1], q[3], q[1], q[2], q[3]);
    }
  }
}

const TINT = [[1.0, 0.99, 0.97], [0.86, 0.86, 0.86], [1.12, 1.09, 1.04], [0.78, 0.77, 0.78], [1.02, 0.98, 0.92], [0.92, 0.94, 0.97]];
/** Block from its extents. o: slope, gly, tint multiplier, r, bites, breaks, tilt */
function mk(R, x0, x1, y0, y1, z0, z1, o = {}) {
  const h = [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], j = o.loose ?? 1, t = TINT[floor(R() * TINT.length)], k = (o.dark ?? 1) * R.r(0.9, 1.1), q = euler((o.yaw || 0) + R.r(-1, 1) * 0.014 * j, (o.tx || 0) + R.r(-1, 1) * 0.007 * j, (o.tz || 0) + R.r(-1, 1) * 0.007 * j), slope = o.slope || [0, 0];
  const c = [(x0 + x1) / 2 + R.r(-1, 1) * 0.012 * j, (y0 + y1) / 2, (z0 + z1) / 2 + R.r(-1, 1) * 0.03 * j], area = h[0] * h[1] + h[1] * h[2] + h[0] * h[2];
  return { c, h, q, qi: [-q[0], -q[1], -q[2], q[3]], low: (abs(slope[0]) * h[0] + abs(slope[1]) * h[2]) / 2, r: o.r ?? cl(0.055 + 0.03 * sqrt(area) * R(), 0.03, 0.12), step: o.step || 0.56, seed: floor(R() * 1e6), bites: o.bites ?? floor(1.5 + 2.6 * sqrt(area) * R()), breaks: o.breaks ?? (R() < 0.5 ? 1 : R() < 0.4 ? 2 : 0), slope, tint: o.warm ? [k * 1.1, k * 0.95, k * 0.8] : [t[0] * k, t[1] * k, t[2] * k], gly: o.gly || 0, wave: o.wave ?? 0.011, lit: o.lit ?? 1 };
}
const slab = (R, out, x0, x1, y0, y1, z0, z1, o) => out.push(mk(R, x0, x1, y0, y1, z0, z1, o));
/** One upright column of the masonry: blocks from the ground to `top`, split at the joints. */
function column(R, out, x0, x1, z0, z1, top, joints = [], o = {}) {
  const J = [-0.5, ...joints.filter((j) => j < top - 0.25), top], g = o.gap ?? 0.018;
  for (let k = 0; k < J.length - 1; k++) { const last = k === J.length - 2, sh = o.set ? o.set[k] || 0 : 0, G = o.gly && !(o.glyTop && last) ? o.gly : 0; out.push(mk(R, x0 + g + R() * 0.012, x1 - g - R() * 0.012, J[k] + (k ? 0.012 : 0), J[k + 1] - (last ? 0 : 0.012), z0 + g, z1 - g + sh, { ...o, gly: G, slope: last ? o.slope : undefined, dark: (o.dark ?? 1) * (o.glyTop && last ? 0.55 : 1) })); }
}

// The pillars, one by one. Local space: x to the right seen from the front, z towards the viewer, metres.
const PLANS = {
  // opening shot, left edge: a broad column, a slightly sunk strip with the arcs, another broad column that stands proud, thin slabs further left
  P1(R, B, h) {
    column(R, B, -1.27, -0.2, 0.0, 1.1, h + 0.08, [2.3, 4.86], { set: [0.03, 0.07, 0], slope: [-0.1, 0.05], gly: 1, dark: 1.9, wave: 0.022, step: 0.42, bites: 6 }); column(R, B, -0.19, 0.57, -0.1, 1.02, h - 0.3, [2.9, 6.2], { gly: 1, glyTop: true, step: 0.42, slope: [-0.1, 0], dark: 1.75, wave: 0.02 });
    column(R, B, 0.6, 1.84, 0.03, 1.22, 4.88, [1.75], { set: [0.02, 0.06], step: 0.42, bites: 6, dark: 1.9, wave: 0.022 }); slab(R, B, 0.61, 1.3, 4.91, h - 0.12, 0.05, 1.23, { slope: [-0.12, 0.04], step: 0.42, bites: 4, dark: 1.9, wave: 0.022 }); slab(R, B, 1.32, 1.83, 4.91, h - 0.5, 0.04, 1.19, { slope: [-0.16, 0.1], step: 0.42, bites: 4, breaks: 2, dark: 1.9, wave: 0.022 });
    column(R, B, -1.25, 0.2, -1.2, -0.03, h - 0.35, [2.6, 5.4], { dark: 0.85 }); column(R, B, 0.24, 1.8, -1.2, 0.0, h - 0.8, [3.4], { slope: [-0.15, 0], dark: 0.9 });
    column(R, B, -2.2, -1.32, -0.8, 0.5, h - 0.62, [4.5], { dark: 0.8, slope: [-0.16, 0.1] }); column(R, B, -3.15, -2.24, -0.9, 0.78, h - 0.24, [2.2, 5.2], { dark: 0.95, slope: [-0.12, 0.1], set: [0.1, 0.03, 0] });
    return { cores: [[-1.1, 1.6, 6.6, -0.95, 0.72], [-2.9, -1.2, 6.2, -0.6, 0.25]], gly: { x: 0.8, y: 4.92, s: 1.09 } };
  },
  // low, falling away to the right in steps
  P2(R, B, h) {
    column(R, B, -1.62, -0.6, -0.05, 1.22, h + 0.2, [2.6], { slope: [-0.14, 0], bites: 5, wave: 0.02, dark: 1.3 }); column(R, B, -0.57, 0.42, 0.0, 1.16, h - 0.1, [2.55], { slope: [-0.14, 0.06], bites: 5, wave: 0.02, dark: 1.3, set: [0.07, 0] }); column(R, B, 0.46, 1.6, -0.05, 1.2, h - 0.45, [2.4], { slope: [-0.16, 0.05], bites: 5, wave: 0.02, dark: 1.3 });
    column(R, B, -1.6, 0.1, -0.95, -0.08, h - 0.05, [2.2], { dark: 0.8, slope: [0.1, 0.1] }); column(R, B, 0.14, 1.56, -0.9, -0.09, h - 1.3, [1.5], { slope: [-0.2, 0], dark: 0.85 });
    return { cores: [[-1.3, 1.2, h - 2.0, -0.8, 0.8]] };
  },
  // tall, one block deep: the wide dark side faces the opening camera, the grooved front faces the arena
  P3(R, B, h) {
    column(R, B, -0.98, -0.1, -1.08, 1.05, h - 1.72, [1.9, 4.3, 7.65], { set: [0.12, 0.02, 0.07, 0], r: 0.1, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045 }); column(R, B, 0.02, 0.96, -1.02, 0.98, h - 1.76, [2.6, 5.7, 8.4], { set: [0.1, 0.05, 0, 0.03], r: 0.1, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045 });
    slab(R, B, -1.0, 0.16, h - 1.69, h + 0.05, -1.04, 1.08, { slope: [0.02, -0.04], r: 0.11, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045 }); slab(R, B, 0.2, 0.97, h - 1.73, h - 0.1, -1.0, 1.0, { slope: [-0.08, 0], r: 0.1, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045 });
    return { cores: [[-0.7, 0.7, h - 0.8, -0.75, 0.7]] };
  },
  // tall with the arcs on its narrow front, wider foot
  P4(R, B, h) {
    column(R, B, -1.14, 0.12, -1.34, 0.96, 6.75, [1.5, 4.2], { set: [0.24, 0.16, 0.1], gly: 1, r: 0.09, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045, bites: 5 }); slab(R, B, -0.93, 0.1, 6.78, h - 1.3, -1.02, 0.95, { gly: 1, r: 0.09, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045, bites: 5 }); column(R, B, 0.22, 0.93, -0.98, 0.98, h - 0.14, [2.2, 5.6], { set: [0.2, 0.12, 0], slope: [-0.3, 0.05], step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045, bites: 5 });
    slab(R, B, -0.95, 0.16, h - 1.27, h + 0.05, -1.04, 0.99, { slope: [-0.03, 0.03], r: 0.1, step: 0.55, dark: 0.42, lit: 3.2, wave: 0.022, gap: 0.045, bites: 5 });
    return { cores: [[-0.65, 0.65, h - 0.9, -0.7, 0.62]], gly: { x: 0.26, y: 6.45, s: 0.74 } };
  },
  // right edge of the opening shot: four columns, the ring sits in the sunk second one and is cut off by the third
  P5(R, B, h) {
    column(R, B, -1.5, -0.68, 0.0, 1.08, h - 0.42, [1.6, 4.9], { slope: [0.12, 0.04], gly: 2, set: [0.04, 0.02, 0], dark: 1.9, wave: 0.02, step: 0.42 }); column(R, B, -0.66, 0.34, -0.05, 1.02, h - 0.25, [2.1, 5.35], { slope: [0.1, 0], gly: 2, dark: 1.5, warm: 1, wave: 0.02, step: 0.42 }); column(R, B, 0.36, 0.98, 0.02, 1.13, h - 0.05, [2.7, 5.0], { slope: [-0.03, 0.08], set: [0.02, 0.03, 0], dark: 2.5, wave: 0.02, step: 0.42 }); column(R, B, 1.0, 1.56, -0.02, 1.08, h - 0.2, [1.4, 3.9], { slope: [-0.14, 0], dark: 2.5, wave: 0.02, step: 0.42 });
    column(R, B, -1.42, -0.3, -1.22, -0.08, h - 0.8, [2.8]); column(R, B, -0.26, 0.6, -1.25, -0.06, h - 0.35, [1.8, 4.4]); column(R, B, 0.64, 1.46, -1.15, -0.06, h - 1.1, [3.3]);
    return { cores: [[-1.2, 1.2, h - 1.4, -0.9, 0.6]], gly: { x: -0.36, y: 4.32, s: 0.95 } };
  },
  P6(R, B, h) {
    column(R, B, -1.5, -0.6, 0.05, 1.3, h - 1.6, [1.7], { slope: [0.25, 0] }); column(R, B, -0.57, 0.3, -0.05, 1.0, h - 0.3, [2.0], { gly: 2 }); column(R, B, 0.33, 1.0, 0.0, 1.32, h + 0.05, [1.3, 3.9], { slope: [0.1, 0.05], gly: 2 }); column(R, B, 1.03, 1.52, 0.1, 1.2, h - 0.7, [2.6]);
    column(R, B, -1.35, -0.1, -1.3, -0.08, h - 2.3, [1.5], { slope: [0.2, -0.1] }); column(R, B, -0.06, 0.8, -1.25, -0.1, h - 0.6, [3.0]); column(R, B, 0.84, 1.45, -1.2, 0.03, h - 1.4, []);
    return { cores: [[-1.1, 1.2, h - 2.9, -1.0, 0.7], [-0.3, 1.1, h - 1.3, -0.9, 0.6]], gly: { x: -0.1, y: 3.55, s: 0.95, mirror: -1 } };
  },
  P7(R, B, h) {
    column(R, B, -1.3, -0.5, 0.0, 1.2, h - 0.7, [1.4], { slope: [0.2, 0.1] }); column(R, B, -0.47, 0.35, -0.1, 1.1, h + 0.1, [1.9], { slope: [0.05, 0.1] }); column(R, B, 0.38, 1.28, 0.05, 1.18, h - 1.5, [], { slope: [-0.3, 0] }); column(R, B, -1.2, 0.0, -1.2, -0.13, h - 0.25, [1.2]); column(R, B, 0.05, 1.2, -1.15, 0.0, h - 1.1, [0.9], { slope: [-0.2, 0] });
    return { cores: [[-1.0, 1.0, h - 2.2, -0.8, 0.7]] };
  },
  P8(R, B, h) {
    column(R, B, -1.4, -0.74, 0.0, 1.2, h - 1.1, [2.2, 5.0], { slope: [0.3, 0], gly: 1 }); column(R, B, -0.71, 0.0, -0.1, 0.86, h - 0.5, [3.4, 6.6], { gly: 1, glyTop: true }); column(R, B, 0.03, 0.75, 0.05, 1.24, h + 0.05, [1.8, 4.6, 7.0], { slope: [0.06, 0.05] }); column(R, B, 0.78, 1.4, 0.0, 1.1, h - 2.4, [2.9], { slope: [-0.35, 0] });
    column(R, B, -1.3, -0.15, -1.2, -0.12, h - 1.8, [2.5, 4.4]); column(R, B, -0.11, 0.7, -1.15, 0.02, h - 0.6, [3.8]); column(R, B, 0.74, 1.35, -1.1, -0.04, h - 3.3, [2.0]);
    return { cores: [[-1.1, 1.1, h - 3.9, -0.9, 0.55], [-0.9, 0.5, h - 1.9, -0.9, 0.5]], gly: { x: 0.18, y: 5.1, s: 1 } };
  },
  P9(R, B, h) {
    column(R, B, -1.5, -0.7, 0.0, 1.3, h - 1.9, [], { slope: [0.3, 0] }); column(R, B, -0.67, 0.2, 0.05, 1.22, h - 0.4, [1.7], { slope: [0.2, 0] }); column(R, B, 0.23, 1.5, 0.0, 1.28, h + 0.1, [1.3, 2.7], { slope: [-0.05, 0.08] }); column(R, B, -1.4, -0.2, -1.3, -0.04, h - 1.2, [1.6]); column(R, B, -0.16, 1.4, -1.25, -0.04, h - 0.5, [2.2]);
    return { cores: [[-1.2, 1.2, h - 2.4, -0.9, 0.9]] };
  },
  P10(R, B, h) {
    column(R, B, -1.3, -0.62, 0.0, 1.15, h - 0.5, [2.4, 5.3, 7.7], { slope: [0.15, 0], gly: 1 }); column(R, B, -0.59, 0.05, -0.1, 0.82, h - 0.2, [3.1, 6.6], { gly: 1, glyTop: true }); column(R, B, 0.08, 0.7, 0.0, 1.17, h + 0.05, [1.6, 4.9, 8.1]); column(R, B, 0.73, 1.3, -0.05, 1.05, h - 1.7, [3.6, 6.1], { slope: [-0.3, 0] });
    column(R, B, -1.2, -0.05, -1.15, -0.12, h - 1.0, [3.0, 6.0]); column(R, B, 0.0, 1.22, -1.12, -0.08, h - 2.3, [2.2, 5.1]);
    return { cores: [[-1.0, 1.0, h - 2.9, -0.85, 0.5]], gly: { x: 0.24, y: 5.0, s: 1 } };
  },
  P11(R, B, h) {
    column(R, B, -1.34, -0.4, 0.0, 1.15, h + 0.05, [2.0, 4.4], { slope: [-0.1, 0] }); column(R, B, -0.36, 0.5, -0.1, 0.98, h - 1.2, [2.9], { slope: [-0.2, 0] }); column(R, B, 0.54, 1.34, 0.05, 1.18, h - 2.6, [1.5], { slope: [-0.3, 0] }); column(R, B, -1.25, 0.1, -1.15, -0.13, h - 0.7, [3.1]); column(R, B, 0.14, 1.25, -1.1, -0.13, h - 2.2, [1.9], { slope: [-0.2, 0] });
    return { cores: [[-1.1, 1.1, h - 3.2, -0.85, 0.7], [-1.0, 0.1, h - 1.7, -0.8, 0.6]] };
  },
};
/** Extra turn in degrees: in the clip these show the opening camera their dark side and turn their lit front to the arena. */
export const TURN = { P1: 46, P2: 53, P3: 63, P4: 67, P5: -52, P6: 24, P8: -20 }, SHIFT = { P1: [-0.3, 0.05], P2: [-0.2, 0], P5: [0.15, 0.6], P8: [0.2, 0.2] };

/** Frame of one pillar: map(x, y, z, out) takes its local metres to the world. It leans, flares a little and is never quite straight. */
export function frame(p) {
  const H = p.size[1], sd = +p.id.slice(1) * 3.7, yaw = (p.yaw + (TURN[p.id] || 0)) * D2R, cy = cos(yaw), sy = sin(yaw), ln = tan(p.lean * D2R * 1.6), fl = { P1: 0.09, P3: -0.08, P4: -0.06 }[p.id] ?? 0.03, off = SHIFT[p.id] || [0, 0], ox = p.pos[0] + off[0], oz = p.pos[1] + off[1];
  return { yaw, map(x, y, z, o) { const k = y / H - 0.4, s = 1 + fl * k, X = x * s + ln * y + 0.035 * noise3(y * 0.6, sd, x * 0.3), Z = z * (1 + fl * 0.5 * k) + 0.035 * noise3(x * 0.3, y * 0.6, sd), Y = y + 0.03 * noise3(x * 0.5, sd, z * 0.5) * min(1, max(0, y)); o[0] = ox + X * cy + Z * sy; o[1] = Y; o[2] = oz - X * sy + Z * cy; return o; } };
}
const plan = (p) => { const R = rng(+p.id.slice(1) * 131 + 5), B = [], info = PLANS[p.id](R, B, p.size[1]); return { R, B, info }; };
/** Tops that lie open, for plants: { x, y, z, w, d } in the world. */
export function tops(p) { const { B } = plan(p), { map } = frame(p); return B.filter((b) => !B.some((o) => o !== b && abs(o.c[0] - b.c[0]) < 0.4 && abs(o.c[2] - b.c[2]) < 0.6 && o.c[1] > b.c[1])).map((b) => { const q = map(b.c[0], b.c[1] + b.h[1], b.c[2], [0, 0, 0]); return { x: q[0], y: q[1], z: q[2], w: b.h[0], d: b.h[2] }; }); }

const HERO = ['P1', 'P2', 'P3', 'P4', 'P5']; // seen in the opening shot: rounder edges on their front row
function pillar(M, p) {
  const { R, B, info } = plan(p), { map, yaw } = frame(p), yq = qaxis(0, 1, 0, yaw), wq = (q) => qmul(yq, q), F = fallen(R, p); // fallen: a few stones that came down, lying at the foot
  for (const b of B) b.fine = HERO.includes(p.id) && b.c[2] + b.h[2] > 0.4;
  for (const b of B) stone(M, b, B.filter((o) => o !== b && hypot(o.c[0] - b.c[0], o.c[2] - b.c[2]) < 2.4 && abs(o.c[1] - b.c[1]) < o.h[1] + b.h[1] + 0.8), map, wq, info.gly);
  for (const [x0, x1, y, z0, z1] of info.cores) coreBox(M, x0, x1, -0.3, y, z0, z1, map, yq);
  return F;
}
/** Dark filling behind the seams, so no light shines through a pillar. */
function coreBox(M, x0, x1, y0, y1, z0, z1, map, q) {
  const o = [0, 0, 0], F = [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]];
  for (const f of F) { const w = f.map((v) => map(...v, o).slice()), a = w[0], b = w[1], c = w[2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = hypot(...n), s = M.p.length / 3; for (const p of w) { M.p.push(...p); M.n.push(n[0] / l, n[1] / l, n[2] / l); M.ao.push(0.04); M.c.push(0.5, 0.5, 0.5); M.q.push(...q); M.g.push(0, 0, 0, 0.3); } M.i.push(s, s + 1, s + 2, s, s + 2, s + 3); }
}
const loose = (R, x, y, z, w, h, d, yaw, tx, tz, o = {}) => { const b = mk(R, x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2, { loose: 0, step: 0.6, bites: 1 + floor(R() * 3), breaks: 1 + floor(R() * 2), ...o }); b.q = euler(yaw, tx, tz); b.qi = [-b.q[0], -b.q[1], -b.q[2], b.q[3]]; return b; };
const OUT = 18.62; // nothing may lie inside this radius: it is the player's floor
function clear(b) { const r = hypot(b.c[0], b.c[2]), e = hypot(b.h[0], b.h[2]) * 0.95; if (r - e < OUT) { const k = (OUT + e) / r; b.c[0] *= k; b.c[2] *= k; } return b; }
function fallen(R, p) { const L = [], n = 4 + floor(R() * 4); for (let i = 0; i < n; i++) { const a = R() * PI * 2, d = max(...p.size.filter((_, k) => k !== 1)) * 0.5 + R.r(0.2, 1.3), s = R.r(0.18, 0.5) * (R() < 0.3 ? 1.8 : 1), h = s * R.r(0.5, 0.9); L.push(clear(loose(R, p.pos[0] + cos(a) * d, h * 0.3, p.pos[1] + sin(a) * d, s * R.r(1, 1.9), h, s * R.r(0.8, 1.3), R() * 6, R.r(-0.25, 0.25), R.r(-0.25, 0.25)))); } return L; }

// Standing remains inside the rubble heaps, from the opening shot and f060: heap index -> [dx, dz, width, height, depth, yaw]
const STUMPS = { 0: [[0.1, 0, 1.5, 1.35, 1.0, 0.35, 0.05], [1.15, 0.3, 0.9, 0.8, 0.8, 0.1, -0.16]], 1: [[-0.5, -0.4, 1.7, 0.8, 1.0, 0.2, 0.09], [0.9, 0.2, 0.7, 1.15, 0.7, -0.3, -0.05]], 2: [[0.1, 0, 1.0, 1.15, 0.9, -0.5, 0], [1.05, 0.55, 1.4, 0.8, 0.8, -0.6, 0.06], [-1.1, -0.7, 0.55, 0.65, 0.5, -0.3, 0]], 3: [[1.15, 0.05, 0.85, 2.65, 0.8, -0.75, 0], [0.55, -0.35, 0.55, 2.1, 0.6, -0.7, 0], [0.2, 0.3, 1.1, 1.05, 0.8, -0.8, 0]], 4: [[0.33, -0.42, 0.5, 2.75, 1.2, -0.72, 0.02], [0.72, -0.08, 0.55, 3.0, 1.25, -0.74, 0], [1.16, 0.32, 0.6, 3.2, 1.2, -0.7, -0.01]], 5: [[0.2, -0.2, 1.4, 0.8, 0.9, 0.3, -0.1]], 6: [[-0.3, 0, 1.0, 1.3, 0.9, 0.15, 0.07], [0.75, 0.15, 1.2, 0.6, 0.7, 0.3, -0.12]], 7: [[-0.6, 0.2, 0.9, 1.6, 0.9, 1.3, 0]], 8: [[0.7, 0.2, 1.0, 1.9, 0.9, -1.4, 0.04]], 9: [[-0.6, 0.1, 1.1, 2.1, 0.9, 1.9, 0]], 10: [[0.3, 0.7, 0.9, 1.3, 0.9, 2.6, -0.08]], 11: [[-0.4, 0.6, 1.2, 1.7, 1.0, 3.7, 0.05]] };
/** Tops of the standing remains, for moss. */
export const stumpTops = (rubble) => rubble.flatMap(([x, z], k) => (STUMPS[k] || []).map(([dx, dz, w, h, d, yaw]) => { const r = hypot(x + dx, z + dz), e = max(1, (OUT + hypot(w, d) / 2 * 0.95) / r); return { x: (x + dx) * e, y: h, z: (z + dz) * e, w: w / 2, d: d / 2, yaw }; }));
function heap(M, [x, z, rad], k) {
  const R = rng(900 + k * 37), B = [], U = (x0, z0, w, h, d, yaw, tz = 0) => { // a stump: one or two stones standing on each other
    const s = h > 1.5 ? R.r(0.45, 0.62) : 1, X = x + x0, Z = z + z0; B.push(clear(loose(R, X, h * s * 0.5 - 0.2, Z, w, h * s + 0.4, d, yaw, 0, tz, { dark: 0.72, slope: s === 1 ? [R.r(-0.2, 0.2), 0.05] : [0, 0], breaks: 1 }))); if (s < 1) { const g = B[B.length - 1]; B.push(loose(R, g.c[0] + R.r(-0.05, 0.05), h * s + h * (1 - s) * 0.5, g.c[2] + R.r(-0.05, 0.05), w * R.r(0.82, 0.96), h * (1 - s), d * 0.9, yaw + R.r(-0.05, 0.05), 0, tz + R.r(-0.02, 0.02), { dark: 0.72, slope: [R.r(-0.22, 0.22), R.r(-0.1, 0.15)] })); } };
  for (const s of STUMPS[k] || []) U(...s);
  const n = Math.round(6 + rad * 6); for (let i = 0; i < n; i++) { const a = R() * PI * 2, d = rad * sqrt(R()) * 1.15, big = 1 - d / (rad * 1.4), s = cl(0.14 + 0.62 * R() * R() * (0.4 + big), 0.1, 0.9), h = s * R.r(0.45, 0.85), t = R() < 0.3 ? 0.6 : 0.22; B.push(clear(loose(R, x + cos(a) * d * 1.25, h * R.r(0.05, 0.38), z + sin(a) * d, s * R.r(1, 2.0), h, s * R.r(0.8, 1.4), R() * 6.3, R.r(-t, t), R.r(-t, t), s < 0.3 ? { step: 0.8, bites: 1, breaks: 1 } : {}))); }
  return B;
}
/** Rounded rocks round the pool under the falls, from the water's edge to the wall. [side, out of the wall, size] in metres from the foot. */
function poolRocks({ foot, R: r, N }) {
  const R = rng(4242), B = [], put = (s, n, w, h) => B.push(loose(R, foot[0] + r[0] * s + N[0] * n, h * 0.08, foot[2] + r[1] * s + N[1] * n, w, h, w * R.r(0.7, 1.05), R() * 6, R.r(-0.2, 0.2), R.r(-0.2, 0.2), { bites: 0, breaks: 0 }));
  for (const [s, n, w, h] of [[-4.6, 0.3, 2.3, 2.2], [-3.3, 2.4, 1.5, 1.0], [0.0, 0.7, 1.5, 1.5], [0.7, 2.6, 1.1, 0.7], [4.9, 0.7, 2.2, 2.0], [3.9, 2.9, 1.4, 1.0], [-6.0, 2.1, 2.0, 1.5], [6.0, 3.0, 1.9, 1.4], [2.0, 4.6, 0.9, 0.6], [-1.6, 4.4, 1.2, 0.7], [-6.6, 5.0, 1.7, 1.1], [5.6, 6.0, 1.5, 1.0]]) put(s, n, w, h);
  for (const b of B) b.round = true; return B;
}

const idMap = (x, y, z, o) => { o[0] = x; o[1] = y; o[2] = z; return o; }, idQ = (q) => q;
function loosePile(M, B) { for (const b of B) stone(M, b, B.filter((o) => o !== b && hypot(o.c[0] - b.c[0], o.c[2] - b.c[2]) < hypot(...o.h) + hypot(...b.h) + 0.3), idMap, idQ, null); }

/** Jobs: { pillars: [layout entries] }, { rubble: [layout entries] } or { pool: true }. Returns one packed mesh. */
export function buildStones({ pillars = [], rubble = [], pool = false }) {
  const M = mesh(); for (const p of pillars) { const F = pillar(M, p); loosePile(M, F); } rubble.forEach((r, i) => loosePile(M, heap(M, r, r[3] ?? i))); if (pool) loosePile(M, poolRocks(FALLS)); return pack(M);
}
