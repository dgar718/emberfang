// Turns a smooth body into overlapping stone plates: grid mesher, plate layout, and the cutter that splits the mesh exactly along
// the plate borders, pulls the plates apart and fills the gaps with lava walls. Also the free-standing parts: blades, claws, tail.
// Runs in workers: must not import three.
import { len3, noise3, hash3, sstep } from '../lib/sdf.js';
import { norm, cross, dot, CORE } from './bossModelShape.sdf.js';

const { sqrt, abs, max, min, floor, ceil } = Math;
export const KIND = { PLATE: 0, SEAM: 1, CLAW: 2, EYE: 3, MOUTH: 4, BLADE: 5, TOOTH: 6 };

// ---------------------------------------------------------------- growing vertex buffer shared by everything
/** a = [edge distance, seam strength, kind, plate id]; b = [heat order, occlusion, height above the plate next to it (-9 = broken edge of a slab)]; dir = rest direction away from the plate edge; open = shift when the core is exposed */
export class Buf {
  constructor() { this.pos = []; this.nor = []; this.a = []; this.b = []; this.dir = []; this.open = []; this.si = []; this.sw = []; this.idx = []; this.n = 0; }
  v(p, n, a, b, dir, open, si, sw) { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.a.push(a[0], a[1], a[2], a[3]); this.b.push(b[0], b[1], b[2] || 0); this.dir.push(dir[0], dir[1], dir[2]); this.open.push(open[0], open[1], open[2]); this.si.push(si[0], si[1], si[2], si[3]); this.sw.push(sw[0], sw[1], sw[2], sw[3]); return this.n++; }
  tri(a, b, c) { this.idx.push(a, b, c); }
  /** Copy of everything mirrored at x = 0, optionally shifted: used for the left paws. */
  mirror(dx, swap) { const m = this.n, k = this.idx.length; for (let i = 0; i < m; i++) { const g = (A, s, j) => A[i * s + j]; this.v([-g(this.pos, 3, 0) + dx, g(this.pos, 3, 1), g(this.pos, 3, 2)], [-g(this.nor, 3, 0), g(this.nor, 3, 1), g(this.nor, 3, 2)], [g(this.a, 4, 0), g(this.a, 4, 1), g(this.a, 4, 2), g(this.a, 4, 3)], [g(this.b, 3, 0), g(this.b, 3, 1), g(this.b, 3, 2)], [-g(this.dir, 3, 0), g(this.dir, 3, 1), g(this.dir, 3, 2)], [g(this.open, 3, 0), g(this.open, 3, 1), g(this.open, 3, 2)], [0, 1, 2, 3].map((j) => swap[g(this.si, 4, j)] ?? g(this.si, 4, j)), [0, 1, 2, 3].map((j) => g(this.sw, 4, j))); } for (let i = 0; i < k; i += 3) this.tri(this.idx[i] + m, this.idx[i + 2] + m, this.idx[i + 1] + m); }
  pack() { return { position: new Float32Array(this.pos), normal: new Float32Array(this.nor), aA: new Float32Array(this.a), aB: new Float32Array(this.b), aDir: new Float32Array(this.dir), aOpen: new Float32Array(this.open), skinIndex: new Uint8Array(this.si), skinWeight: new Float32Array(this.sw), index: new Uint32Array(this.idx) }; }
}

// ---------------------------------------------------------------- surface nets on a sparse grid
/** skip = true leaves out faces owned by the first cell layer in z, so slabs that overlap by one layer join without a crack. */
export function gridMesh(sdf, lo, hi, cell, skip = false) {
  const nx = ceil((hi[0] - lo[0]) / cell) + 1, ny = ceil((hi[1] - lo[1]) / cell) + 1, nz = Math.round((hi[2] - lo[2]) / cell) + 1, B = 6, rad = 0.5 * sqrt(3) * (B + 1) * cell * 1.15, V = new Float32Array(nx * ny * nz).fill(1e3), act = [];
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const d = sdf(lo[0] + (bi + (B - 1) / 2) * cell, lo[1] + (bj + (B - 1) / 2) * cell, lo[2] + (bk + (B - 1) / 2) * cell); if (d > rad) continue; const near = d > -rad; if (near) act.push(bi, bj, bk);
    for (let k = bk; k < min(bk + B, nz); k++) for (let j = bj; j < min(bj + B, ny); j++) { let o = bi + nx * (j + ny * k); for (let i = bi; i < min(bi + B, nx); i++, o++) V[o] = near ? sdf(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell) : -1e3; }
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1), P = [], T = [], sy = nx, sz = nx * ny, C = [0, 1, sy, 1 + sy, sz, 1 + sz, sy + sz, 1 + sy + sz], Ed = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const each = (fn) => { for (let a = 0; a < act.length; a += 3) for (let k = act[a + 2]; k < min(act[a + 2] + B, nz - 1); k++) for (let j = act[a + 1]; j < min(act[a + 1] + B, ny - 1); j++) for (let i = act[a]; i < min(act[a] + B, nx - 1); i++) fn(i, j, k, i + nx * (j + ny * k)); };
  each((i, j, k, o) => {
    let m = 0; for (let c = 0; c < 8; c++) if (V[o + C[c]] < 0) m |= 1 << c; if (m === 0 || m === 255) return; let x = 0, y = 0, z = 0, n = 0;
    for (const [p, q] of Ed) { if (((m >> p) & 1) === ((m >> q) & 1)) continue; const va = V[o + C[p]], t = va / (va - V[o + C[q]]); x += (p & 1) + ((q & 1) - (p & 1)) * t; y += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t; z += (p >> 2) + ((q >> 2) - (p >> 2)) * t; n++; }
    vid[o] = P.length / 3; P.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell);
  });
  const n = P.length / 3, N = new Float32Array(n * 3), g = [0, 0, 0], mv = cell * 0.8;
  for (let v = 0; v < n; v++) {
    const x0 = P[v * 3], y0 = P[v * 3 + 1], z0 = P[v * 3 + 2]; let x = x0, y = y0, z = z0;
    for (let it = 0; it < 2; it++) { const s = grad(sdf, x, y, z, g, cell * 0.3), d = max(-cell, min(cell, sdf(x, y, z) / max(s, 0.4))); x -= g[0] * d; y -= g[1] * d; z -= g[2] * d; }
    x = max(x0 - mv, min(x0 + mv, x)); y = max(y0 - mv, min(y0 + mv, y)); z = max(z0 - mv, min(z0 + mv, z)); P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z; grad(sdf, x, y, z, g, cell * 0.4); N[v * 3] = g[0]; N[v * 3 + 1] = g[1]; N[v * 3 + 2] = g[2];
  }
  const D = (p, q) => (P[p * 3] - P[q * 3]) ** 2 + (P[p * 3 + 1] - P[q * 3 + 1]) ** 2 + (P[p * 3 + 2] - P[q * 3 + 2]) ** 2;
  const quad = (a, b, c, d, f) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (f) { const t = b; b = d; d = t; } if (D(a, c) <= D(b, d)) T.push(a, b, c, a, c, d); else T.push(a, b, d, b, c, d); };
  const k0 = skip ? 1 : 0;
  each((i, j, k, o) => {
    const s = V[o] < 0;
    if (j > 0 && k > 0 && s !== V[o + 1] < 0) quad(vid[o - sy - sz], vid[o - sz], vid[o], vid[o - sy], !s); if (i > 0 && k > 0 && s !== V[o + sy] < 0) quad(vid[o - sz - 1], vid[o - 1], vid[o], vid[o - sz], !s);
    if (k >= k0 && i > 0 && j > 0 && s !== V[o + sz] < 0) quad(vid[o - 1 - sy], vid[o - sy], vid[o], vid[o - 1], !s);
  });
  return { P, N, T };
}
function grad(f, x, y, z, g, e) { const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e); g[0] = a - b - c + d; g[1] = -a - b + c + d; g[2] = -a + b - c + d; const l = len3(g[0], g[1], g[2]) || 1; g[0] /= l; g[1] /= l; g[2] /= l; return l / (4 * e); }
/** Baked occlusion from the smooth shape: 1 open, 0 closed. */
export function occlusion(sdf, x, y, z, n, dist = 0.6, steps = 5) { let o = 0, w = 1, ws = 0; for (let s = 1; s <= steps; s++) { const h = (dist * s) / steps; o += w * max(0, h - sdf(x + n[0] * h, y + n[1] * h, z + n[2] * h)) / h; ws += w; w *= 0.82; } return max(0, 1 - o / ws); }

// ---------------------------------------------------------------- plate layout
/** A set of plates. Each is an oriented leaf on the surface: half length a along u (towards its point), half width b, taper t. */
export class Plates {
  constructor(sdf) { this.sdf = sdf; this.list = []; }
  /** Drop a plate on the surface by a ray from o along d. dir = wanted direction of the point. Nothing happens when o is inside the body. */
  cast(o, d, dir, a, b, opt = {}) { let t = 0; for (let i = 0; i < 70; i++) { const s = this.sdf(o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t); if (i === 0 && s < 0.03) return null; t += s * 0.9; if (s < 0.004) return this.add([o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], dir, a, b, opt); if (t > 9) break; } return null; }
  add(p, dir, a, b, { h = 0.03, tilt = 0.03, ridge = 0.02, nose = 0.04, t = 0.35, pri = 0, flat = 0.6, kind = KIND.PLATE, n, f, deep, reach, dim = 1, id } = {}) {
    if (!n) { n = [0, 0, 0]; grad(this.sdf, p[0], p[1], p[2], n, 0.05); } const k = dot(dir, n), u = norm([dir[0] - n[0] * k, dir[1] - n[1] * k, dir[2] - n[2] * k]), v = cross(n, u);
    const s = { p, n, u, v, a, b, c: max(0.3, (a + b) * 0.6), h, tilt, ridge, nose, t, pri, flat, kind, f, deep, reach, dim, id: id ?? hash3(floor(p[0] * 97), floor(p[1] * 89), floor(p[2] * 83)) }, r = (i, j) => hash3(floor(s.id * 9973), i, j);
    // chips: planes that cut the roof at random places, [direction along, across, where they begin, how steep]
    s.cuts = this.chip && !kind ? [0, 1, 2, 3].map((i) => { const w = (i + 0.9 * r(i, 1)) * (Math.PI / 2); return [Math.cos(w), Math.sin(w), 0.12 + 0.4 * r(i, 2), this.chip * (0.5 + r(i, 3))]; }) : []; this.list.push(s); return s;
  }
  /** Open vent: a band of bare lava along a line on the surface. w = half width at each point. */
  vent(pts, w) {
    const g = [0, 0, 0], q = pts.map((p) => { p = [...p]; for (let i = 0; i < 5; i++) { const l = grad(this.sdf, p[0], p[1], p[2], g, 0.04), d = this.sdf(p[0], p[1], p[2]) / max(l, 0.5); p[0] -= g[0] * d; p[1] -= g[1] * d; p[2] -= g[2] * d; } return p; }), m = [0, 1, 2].map((i) => q.reduce((s, p) => s + p[i], 0) / q.length), R = max(...q.map((p) => len3(p[0] - m[0], p[1] - m[1], p[2] - m[2]))) + 0.35;
    const line = (x, y, z) => { if (len3(x - m[0], y - m[1], z - m[2]) > R) return 9; let d = 9; for (let i = 0; i < q.length - 1; i++) { const a = q[i], b = q[i + 1], dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], t = max(0, min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz))), e = len3(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) / (w[i] + (w[i + 1] - w[i]) * t); if (e < d) d = e; } return d; };
    const W = max(...w); return this.add(q[q.length >> 1], [0, 0, 1], 0.4, 0.2, { kind: KIND.SEAM, f: (x, y, z) => { const e = line(x, y, z); return e > 8 ? 9 : 0.55 + (e - 1) * W * 8 * (0.8 + 0.35 * noise3(x * 6, y * 6, z * 6)); }, deep: (x, y, z) => min(1, line(x, y, z)), reach: R });
  }
  /** Same call for both sides of the body. */
  pair(o, d, dir, a, b, opt) { this.cast(o, d, dir, a, b, opt); this.cast([-o[0], o[1], o[2]], [-d[0], d[1], d[2]], [-dir[0], dir[1], dir[2]], a, b, opt); }
  /** Side view: z, y, angle of the point (0 = to the tail, -90 = down). */
  side(z, y, ang, a, b, opt) { const r = (ang * Math.PI) / 180; this.pair([3, y, z], [-1, 0, 0], [0, Math.sin(r), Math.cos(r)], a, b, opt); }
  dist(s, x, y, z) {
    if (s.f) return s.f(x, y, z);
    x -= s.p[0]; y -= s.p[1]; z -= s.p[2]; let u = (x * s.u[0] + y * s.u[1] + z * s.u[2]) / s.a; const n = (x * s.n[0] + y * s.n[1] + z * s.n[2]) / s.c; let v = abs(x * s.v[0] + y * s.v[1] + z * s.v[2]) / s.b; if (u > 0) { v *= 1 + s.t * u * u; u *= 0.88; } else u *= 1.14;   // the point reaches over the plate behind it
    return 0.8 * sqrt(u * u + v * v + n * n) + 0.2 * (abs(u) + v) - s.pri;
  }
  /** Nearest and second nearest plate. */
  best(x, y, z, o) { let a = 1e9, b = 1e9, i = -1, j = -1; const L = this.list; for (let k = 0; k < L.length; k++) { const d = this.dist(L[k], x, y, z); if (d < a) { b = a; j = i; a = d; i = k; } else if (d < b) { b = d; j = k; } } o[0] = i; o[1] = a; o[2] = j; o[3] = b; return o; }
  /** Fill what the hand-placed plates leave open with smaller ones. rays = [origin, direction, dir, a, b, opt] */
  fill(rays, need = 1.45) { const o = [0, 0, 0, 0]; for (const r of rays) { const s = this.cast(...r); if (!s) continue; this.list.pop(); this.best(s.p[0], s.p[1], s.p[2], o); let ok = o[1] > need; if (ok) for (const q of this.list) if (this.dist(s, q.p[0], q.p[1], q.p[2]) < need) { ok = false; break; } if (ok) this.list.push(s); } }
  near(lo, hi, m = 1.0) { const p = new Plates(this.sdf); p.list = this.list.filter((s) => s.p.every((c, i) => c > lo[i] - max(m, s.reach || 0) && c < hi[i] + max(m, s.reach || 0))); return p; }
}

// ---------------------------------------------------------------- cutter
/** Height of plate s over the smooth body at a point: a hipped roof with a keel along the middle, highest at its rear point, chipped by a few planes. o = [height, slope along, slope across] */
function roof(s, x, y, z, o, k = 1) {
  if (s.kind) { o[0] = o[1] = o[2] = 0; return 0; } x -= s.p[0]; y -= s.p[1]; z -= s.p[2];
  const u = max(-1.2, min(1.2, (x * s.u[0] + y * s.u[1] + z * s.u[2]) / s.a)), v = max(-1.2, min(1.2, (x * s.v[0] + y * s.v[1] + z * s.v[2]) / s.b)), off = x * s.n[0] + y * s.n[1] + z * s.n[2];
  let H = s.h + s.tilt * u - s.nose * max(0, -u - 0.15) - s.ridge * abs(v); o[1] = s.tilt + (u < -0.15 ? s.nose : 0); o[2] = -s.ridge * Math.sign(v) * min(1, abs(v) * 9);
  for (const c of s.cuts) { const q = u * c[0] + v * c[1] - c[2]; if (q > 0) { H -= q * c[3]; o[1] -= c[0] * c[3]; o[2] -= c[1] * c[3]; } } if (H < -0.012) { H = -0.012; o[1] = o[2] = 0; }
  H += max(-0.02, min(0.055, -off * s.flat)); return (o[0] = (H > 0.08 ? 0.08 + (H - 0.08) * 0.4 : H) * k);
}
/**
 * M = { P, N, T } smooth mesh, S = Plates. For each vertex of the result:
 * skin(x,y,z,idx,w), seam(x,y,z,tx,ty,tz) 0..1 how strongly a crack running along t glows there, info(x,y,z,n) -> [heat order, ao]
 * cracks = [{ pts, w, g }] thin glowing cracks drawn on top of the plates, tame(x,y,z) = how far the plates stand off the body,
 * keep(z) = true at the seams between two jobs, where the plate borders must not change
 */
export function armour(buf, M, S, { skin, seam, info, rigid = 0.75, gap = 0.052, thin = 0.008, band = 0.15, depth = 0.05, cracks = [], tame = () => 1, keep = () => false }) {
  const { P, N, T } = M, n = P.length / 3, L = S.list, lab = new Int32Array(n), sec = new Int32Array(n), o = [0, 0, 0, 0];
  for (let v = 0; v < n; v++) { S.best(P[v * 3], P[v * 3 + 1], P[v * 3 + 2], o); lab[v] = o[0]; sec[v] = o[2]; }
  { // a plate may only be in one piece: slivers cut off by a vent go to the plate next to them
    const up = Int32Array.from({ length: n }, (_, i) => i), root = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; }, size = new Int32Array(n), top = new Map();
    for (let t = 0; t < T.length; t += 3) for (let k = 0; k < 3; k++) { const a = T[t + k], b = T[t + (k + 1) % 3]; if (lab[a] === lab[b]) up[root(a)] = root(b); }
    for (let v = 0; v < n; v++) size[root(v)]++; for (let v = 0; v < n; v++) { const r = root(v); if (size[r] > (top.get(lab[v]) || 0)) top.set(lab[v], size[r]); }
    const fixed = new Uint8Array(n); for (let v = 0; v < n; v++) if (keep(P[v * 3 + 2])) fixed[root(v)] = 1;
    for (let v = 0; v < n; v++) if (sec[v] >= 0 && size[root(v)] < 40 && size[root(v)] < top.get(lab[v]) && !fixed[root(v)]) { const s = lab[v]; lab[v] = sec[v]; sec[v] = s; }
  }
  const ti = [0, 0, 0, 0], tw = [0, 0, 0, 0], h = 0.012;
  for (const s of L) if (!s.sk) { skin(...s.p, ti, tw); s.sk = new Float32Array(64); for (let k = 0; k < 4; k++) s.sk[ti[k]] += tw[k]; const q = [s.p[0] - CORE[0], s.p[1] - CORE[1], s.p[2] - CORE[2]], r = len3(...q), k = (1 - sstep(0.45, 1.25, r)) * (s.kind ? 0 : 1), m = norm(q); s.open = [0, 1, 2].map((i) => k * (m[i] * 0.12 + s.n[i] * 0.06)); }
  // plates move almost as rigid pieces; towards their edge they follow the body a little more, so that the cracks do not tear open at the joints
  const mixSkin = (s, x, y, z, e = 1) => { skin(x, y, z, ti, tw); if (!s) return; const acc = new Float64Array(64), R = rigid < 1 ? rigid * (0.5 + 0.5 * sstep(0, 0.14, e)) : 1; for (let k = 0; k < 4; k++) acc[ti[k]] += tw[k] * (1 - R); for (let k = 0; k < 64; k++) acc[k] += s.sk[k] * R; let sum = 0; for (let k = 0; k < 4; k++) { let b = 0; for (let i = 1; i < 64; i++) if (acc[i] > acc[b]) b = i; ti[k] = b; tw[k] = acc[b]; sum += acc[b]; acc[b] = 0; } for (let k = 0; k < 4; k++) tw[k] /= sum; };
  // direction from the border (A|B) into A, in the surface; returns the slope of the difference
  const into = (A, B, x, y, z, nx, ny, nz, d) => { const f = (X, Y, Z) => S.dist(L[B], X, Y, Z) - S.dist(L[A], X, Y, Z); d[0] = f(x + h, y, z) - f(x - h, y, z); d[1] = f(x, y + h, z) - f(x, y - h, z); d[2] = f(x, y, z + h) - f(x, y, z - h); const k = d[0] * nx + d[1] * ny + d[2] * nz; d[0] -= nx * k; d[1] -= ny * k; d[2] -= nz * k; const l = len3(d[0], d[1], d[2]) || 1e-6; d[0] /= l; d[1] /= l; d[2] /= l; return l / (2 * h); };
  const pairK = (A, B) => { const a = L[A].id, b = L[B].id, r = hash3(floor((a + b) * 4096), floor(abs(a - b) * 4096), 7); return 0.75 + 0.4 * r; }, width = (g) => thin + gap * g * sqrt(g);
  /** Glow of the crack between A and B; the crack runs across d. */
  const strength = (A, B, x, y, z, nx, ny, nz, d) => { if (L[A].kind || L[B].kind) return L[A].kind === KIND.MOUTH || L[B].kind === KIND.MOUTH ? 0.2 : 0.9; return min(1.35, seam(x, y, z, ny * d[2] - nz * d[1], nz * d[0] - nx * d[2], nx * d[1] - ny * d[0]) * pairK(A, B)); };
  const d = [0, 0, 0], d2 = [0, 0, 0], ro = [0, 0, 0], r2 = [0, 0, 0];
  /** One corner of plate A next to plate B. e = distance to the border, dir points inwards, g = seam strength there. */
  const emit = (A, B, x, y, z, nx, ny, nz, e, dir, g) => {
    const s = L[A], nn = [nx, ny, nz]; if (s.kind) { mixSkin(null, x, y, z); return buf.v([x, y, z], nn, [s.deep ? s.deep(x, y, z) : 0, s.dim, s.kind, s.id], info(x, y, z, nn), dir, [0, 0, 0], ti, tw); }
    const K = tame(x, y, z), H = roof(s, x, y, z, ro, K), step = B >= 0 && e < 0.4 ? H - roof(L[B], x, y, z, r2, K) : 0, inset = 0.5 * width(g) * max(0, 1 - e / band), i = info(x, y, z, nn); i[2] = step; i[1] *= s.dim; mixSkin(s, x, y, z, e);
    const p = [x + dir[0] * inset + nx * H, y + dir[1] * inset + ny * H, z + dir[2] * inset + nz * H], gu = (K * ro[1]) / s.a, gv = (K * ro[2]) / s.b, f = min(0.8, s.flat * 1.25);
    const q = norm([nx * (1 - f) + s.n[0] * f - s.u[0] * gu - s.v[0] * gv, ny * (1 - f) + s.n[1] * f - s.u[1] * gu - s.v[1] * gv, nz * (1 - f) + s.n[2] * f - s.u[2] * gu - s.v[2] * gv]);
    return buf.v(p, q, [e, g, KIND.PLATE, s.id], i, dir, s.open, ti, tw);
  };
  const base = new Int32Array(n).fill(-1);
  const inner = (v) => { if (base[v] >= 0) return base[v]; const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 3], ny = N[v * 3 + 1], nz = N[v * 3 + 2], A = lab[v], B = sec[v]; let e = 1, g = 0; if (B >= 0) { const sl = into(A, B, x, y, z, nx, ny, nz, d); e = min(1, (S.dist(L[B], x, y, z) - S.dist(L[A], x, y, z)) / max(sl, 0.4)); if (e < 0.4) g = strength(A, B, x, y, z, nx, ny, nz, d); } else d[0] = d[1] = d[2] = 0; return (base[v] = emit(A, B, x, y, z, nx, ny, nz, e, d, g)); };
  // cut points on edges, shared between triangles and copied once per plate
  const cuts = [], cutOf = new Map(), copy = new Map();
  const cut = (a, b) => {
    const key = a < b ? a * n + b : b * n + a; let c = cutOf.get(key); if (c !== undefined) return c; const pa = [P[a * 3], P[a * 3 + 1], P[a * 3 + 2]], pb = [P[b * 3], P[b * 3 + 1], P[b * 3 + 2]]; if (pa[0] > pb[0] || (pa[0] === pb[0] && (pa[1] > pb[1] || (pa[1] === pb[1] && pa[2] > pb[2])))) return cutSwap(b, a, key); return cutSwap(a, b, key);
  };
  const cutSwap = (a, b, key) => { let lo = 0, hi = 1; const A = L[lab[a]], B = L[lab[b]], x0 = P[a * 3], y0 = P[a * 3 + 1], z0 = P[a * 3 + 2], dx = P[b * 3] - x0, dy = P[b * 3 + 1] - y0, dz = P[b * 3 + 2] - z0; for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2, x = x0 + dx * m, y = y0 + dy * m, z = z0 + dz * m; if (S.dist(A, x, y, z) < S.dist(B, x, y, z)) lo = m; else hi = m; } const t = (lo + hi) / 2, nn = norm([N[a * 3] + (N[b * 3] - N[a * 3]) * t, N[a * 3 + 1] + (N[b * 3 + 1] - N[a * 3 + 1]) * t, N[a * 3 + 2] + (N[b * 3 + 2] - N[a * 3 + 2]) * t]); cuts.push([x0 + dx * t, y0 + dy * t, z0 + dz * t, ...nn]); cutOf.set(key, cuts.length - 1); return cuts.length - 1; };
  const edge = (c, A, B, C2 = -1) => { const key = c * 4096 + A; let i = copy.get(key); if (i !== undefined) return i; const q = cuts[c]; into(A, B, q[0], q[1], q[2], q[3], q[4], q[5], d); let g = strength(A, B, q[0], q[1], q[2], q[3], q[4], q[5], d); if (C2 >= 0) { into(A, C2, q[0], q[1], q[2], q[3], q[4], q[5], d2); g = (g + strength(A, C2, q[0], q[1], q[2], q[3], q[4], q[5], d2)) / 2; const s = norm([d[0] + d2[0], d[1] + d2[1], d[2] + d2[2]]); d[0] = s[0] * 1.2; d[1] = s[1] * 1.2; d[2] = s[2] * 1.2; } i = emit(A, B, q[0], q[1], q[2], q[3], q[4], q[5], 0, d, g); copy.set(key, i); return i; };
  // wall between plate A (left of p->q) and B (right)
  const wv = (src, g, across, id, nn, kind = KIND.SEAM) => { const s3 = src * 3, s4 = src * 4; return buf.v([buf.pos[s3], buf.pos[s3 + 1], buf.pos[s3 + 2]], nn, [across, g, kind, id], [buf.b[src * 3], buf.b[src * 3 + 1] * (kind ? 1 : 0.5), kind ? 0 : -9], [0, 0, 0], [buf.open[s3], buf.open[s3 + 1], buf.open[s3 + 2]], buf.si.slice(s4, s4 + 4), buf.sw.slice(s4, s4 + 4)); };
  const mids = new Map(), mid = (c, g) => { let i = mids.get(c); if (i !== undefined) return i; const q = cuts[c], nn = [q[3], q[4], q[5]]; mixSkin(null, q[0], q[1], q[2]); const D = depth * (0.6 + 0.6 * g); i = buf.v([q[0] - nn[0] * D, q[1] - nn[1] * D, q[2] - nn[2] * D], nn, [0, g, KIND.SEAM, 0.5], info(q[0], q[1], q[2], nn), [0, 0, 0], [0, 0, 0], ti, tw); mids.set(c, i); return i; };
  // Which cut points open into a glowing trench. Decided once per point, so that neighbouring walls always meet.
  const hotCut = new Map(), glowAt = (c, A, B) => { const q = cuts[c]; into(A, B, q[0], q[1], q[2], q[3], q[4], q[5], d); return strength(A, B, q[0], q[1], q[2], q[3], q[4], q[5], d); }, hot = (c, g) => { let r = hotCut.get(c); if (r === undefined) hotCut.set(c, (r = g > 0.06)); return r; };
  const wall = (p, q, pA, qA, pB, qB, A, B) => {
    if (L[A].kind && L[B].kind) return; const cp = cuts[p], vent = L[A].kind || L[B].kind, gp = glowAt(p, A, B), gq = glowAt(q, A, B), hp = hot(p, vent ? 0 : gp), hq = hot(q, vent ? 0 : gq);
    const ax = buf.pos[pA * 3], bx = buf.pos[pB * 3], dh = (ax - bx) * cp[3] + (buf.pos[pA * 3 + 1] - buf.pos[pB * 3 + 1]) * cp[4] + (buf.pos[pA * 3 + 2] - buf.pos[pB * 3 + 2]) * cp[5], w = width(gp), nn = norm([-d[0] * dh + cp[3] * w, -d[1] * dh + cp[4] * w, -d[2] * dh + cp[5] * w]);
    // a glowing crack is a trench of lava; next to a vent the wall is lit from below; everywhere else it is the broken edge of the slab
    const lit = vent || hp || hq, k = lit ? KIND.SEAM : KIND.PLATE, e = lit ? 1 : 0.05, ga = !vent ? 0.6 : L[A].kind ? 1 : 0.1, gb = !vent ? 0.6 : L[B].kind ? 1 : 0.1, a0 = wv(pA, gp * ga, e, L[A].id, nn, k), a1 = wv(qA, gq * ga, e, L[A].id, nn, k), b0 = wv(pB, gp * gb, e, L[B].id, nn, k), b1 = wv(qB, gq * gb, e, L[B].id, nn, k);
    if (hp) { const m0 = mid(p, gp); if (hq) { const m1 = mid(q, gq); buf.tri(a0, m0, m1); buf.tri(a0, m1, a1); buf.tri(m0, b0, b1); buf.tri(m0, b1, m1); } else { buf.tri(a0, m0, a1); buf.tri(m0, b1, a1); buf.tri(m0, b0, b1); } }
    else if (hq) { const m1 = mid(q, gq); buf.tri(a0, m1, a1); buf.tri(a0, b0, m1); buf.tri(b0, b1, m1); } else { buf.tri(a0, b0, b1); buf.tri(a0, b1, a1); }
  };
  const shut = (...v) => { const nn = [buf.nor[v[0] * 3], buf.nor[v[0] * 3 + 1], buf.nor[v[0] * 3 + 2]]; buf.tri(...v.map((i) => wv(i, 0, 0.05, 0.3, nn, KIND.PLATE))); };
  for (let t = 0; t < T.length; t += 3) {
    let a = T[t], b = T[t + 1], c = T[t + 2]; const A = lab[a], B = lab[b], D = lab[c];
    if (A === B && B === D) { buf.tri(inner(a), inner(b), inner(c)); continue; }
    if (A !== B && B !== D && A !== D) { // three plates meet
      const p = cut(a, b), q = cut(b, c), r = cut(c, a), cp = cuts[p], cq = cuts[q], cr = cuts[r]; cuts.push([(cp[0] + cq[0] + cr[0]) / 3, (cp[1] + cq[1] + cr[1]) / 3, (cp[2] + cq[2] + cr[2]) / 3, ...norm([cp[3] + cq[3] + cr[3], cp[4] + cq[4] + cr[4], cp[5] + cq[5] + cr[5]])]); const m = cuts.length - 1, mA = edge(m, A, B, D), mB = edge(m, B, D, A), mD = edge(m, D, A, B), pA = edge(p, A, B), pB = edge(p, B, A), qB = edge(q, B, D), qD = edge(q, D, B), rD = edge(r, D, A), rA = edge(r, A, D);
      buf.tri(inner(a), pA, mA); buf.tri(inner(a), mA, rA); buf.tri(inner(b), qB, mB); buf.tri(inner(b), mB, pB); buf.tri(inner(c), rD, mD); buf.tri(inner(c), mD, qD); const lit = max(L[A].kind || L[B].kind ? 0 : glowAt(m, A, B), L[B].kind || L[D].kind ? 0 : glowAt(m, B, D), L[D].kind || L[A].kind ? 0 : glowAt(m, D, A)) > 0.06; hotCut.set(m, lit); if (!lit) shut(mA, mB, mD);
      wall(p, m, pA, mA, pB, mB, A, B); wall(q, m, qB, mB, qD, mD, B, D); wall(r, m, rD, mD, rA, mA, D, A); continue;
    }
    if (A === B) { const s = c; c = b; b = a; a = s; } else if (A === D) { const s = b; b = c; c = a; a = s; } // a is the odd one out
    const X = lab[a], Y = lab[b], p = cut(a, b), q = cut(a, c), pX = edge(p, X, Y), qX = edge(q, X, Y), pY = edge(p, Y, X), qY = edge(q, Y, X); buf.tri(inner(a), pX, qX); buf.tri(pY, inner(b), inner(c)); buf.tri(pY, inner(c), qY); wall(p, q, pX, qX, pY, qY, X, Y);
  }
  // thin cracks: a tapering ribbon that follows the plates it runs over
  const gr = [0, 0, 0], project = (p) => { for (let i = 0; i < 4; i++) { const l = grad(S.sdf, p[0], p[1], p[2], gr, 0.02), q = S.sdf(p[0], p[1], p[2]) / max(l, 0.5); p[0] -= gr[0] * q; p[1] -= gr[1] * q; p[2] -= gr[2] * q; } return [...p, gr[0], gr[1], gr[2]]; };
  for (const { pts, w, g = 1 } of cracks) {
    const len = pts.slice(1).reduce((s, p, i) => s + len3(p[0] - pts[i][0], p[1] - pts[i][1], p[2] - pts[i][2]), 0), m = max(4, ceil(len / 0.045)), row = [];
    for (let i = 0; i <= m; i++) { const t = (i / m) * (pts.length - 1), k = min(pts.length - 2, floor(t)), f = t - k, a = pts[k], b = pts[k + 1], j = i && i < m ? 0.35 * w + 0.012 : 0; row.push(project([0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * f + j * noise3(a[0] * 31 + i * 1.7, c * 5.3 + a[1] * 17, a[2] * 23 + i * 0.6)))); }
    let prev = null; for (let i = 0; i <= m; i++) {
      const q = row[i], a = row[max(0, i - 1)], b = row[min(m, i + 1)], nn = [q[3], q[4], q[5]], side = norm(cross(nn, [b[0] - a[0], b[1] - a[1], b[2] - a[2]])), t = i / m, prof = Math.sin(Math.PI * min(1, 0.04 + t * 0.94)) ** 0.75 * (0.8 + 0.45 * noise3(q[0] * 9, q[1] * 9, q[2] * 9)), W = max(0.002, w * prof); S.best(q[0], q[1], q[2], o);
      const s = L[o[0]], K = tame(q[0], q[1], q[2]), H = max(roof(s, q[0], q[1], q[2], ro, K), o[2] >= 0 && o[3] - o[1] < 0.35 ? roof(L[o[2]], q[0], q[1], q[2], r2, K) : -1) + 0.005, i3 = info(q[0], q[1], q[2], nn), k = g * (0.55 + 0.6 * prof), op = s.open; mixSkin(s, q[0], q[1], q[2], max(0, (o[3] - o[1]) * 0.3)); i3[1] = 1;
      const at = (c, e) => buf.v([q[0] + nn[0] * H + side[0] * W * c, q[1] + nn[1] * H + side[1] * W * c, q[2] + nn[2] * H + side[2] * W * c], nn, [e, k, KIND.SEAM, s.id], i3, [0, 0, 0], op, ti, tw), v = [at(-1, 1), at(0, 0), at(1, 1)];
      if (prev) for (const c of [0, 1]) { buf.tri(prev[c], v[c], v[c + 1]); buf.tri(prev[c], v[c + 1], prev[c + 1]); } prev = v;
    }
  }
}

// ---------------------------------------------------------------- free-standing parts
/** Blade, horn, claw or tooth along a curve from base to tip. chord = direction of its width, w/th = half width and half thickness at the base,
 *  bend = how far the middle of the curve is pushed off the straight line, round = 1 for an oval section, 0 for a sharp lens, neck < 1 = narrow root. */
export function spike(buf, { base, tip, bend = [0, 0, 0], chord, w, th, seg = 7, kind = KIND.BLADE, id = 0.5, bone, pow = 0.9, round = 0, glow = 0, order = 1, ao0 = 0.35, neck = 1 }) {
  const mid = [0, 1, 2].map((i) => (base[i] + tip[i]) / 2 + bend[i]), at = (t) => [0, 1, 2].map((i) => (1 - t) * (1 - t) * base[i] + 2 * t * (1 - t) * mid[i] + t * t * tip[i]), tan = (t) => norm([0, 1, 2].map((i) => 2 * (1 - t) * (mid[i] - base[i]) + 2 * t * (tip[i] - mid[i])));
  // section: x across the width, y across the thickness; the two ends are sharp unless round
  const sec = round ? Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)]) : [[1, 0], [0.35, 0.8], [-0.35, 0.95], [-1, 0], [-0.35, -0.95], [0.35, -0.8]], m = sec.length, rows = [];
  const len = len3(tip[0] - base[0], tip[1] - base[1], tip[2] - base[2]);
  for (let s = 0; s <= seg; s++) { const t = s / seg, c = at(t), T = tan(t), k = dot(chord, T), X = norm([chord[0] - T[0] * k, chord[1] - T[1] * k, chord[2] - T[2] * k]), Y = cross(T, X), f = max(0.012, (1 - t) ** pow) * (neck + (1 - neck) * sstep(0.02, 0.16, t)), W = w * f, H = th * f; rows.push(sec.map(([a, b]) => [0, 1, 2].map((i) => c[i] + X[i] * a * W + Y[i] * b * H))); }
  const si = [bone, 0, 0, 0], sw = [1, 0, 0, 0];
  for (let j = 0; j < m; j++) { // each side strip has its own vertices, so the ridges stay crisp
    const j1 = (j + 1) % m; let prev = null;
    for (let s = 0; s <= seg; s++) {
      const p = rows[s][j], q = rows[s][j1], s0 = max(0, s - 1), s1 = min(seg, s + 1), al = [0, 1, 2].map((i) => rows[s1][j][i] + rows[s1][j1][i] - rows[s0][j][i] - rows[s0][j1][i]), ac = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], flat = norm(cross(ac, al)), t = s / seg, c = at(t);
      const soft = (v) => { const r = norm([v[0] - c[0], v[1] - c[1], v[2] - c[2]]), k = round ? 0.85 : 0.18; return norm([flat[0] * (1 - k) + r[0] * k, flat[1] * (1 - k) + r[1] * k, flat[2] * (1 - k) + r[2] * k]); };
      const eP = round ? 0.5 : (1 - abs(sec[j][0])) * w * (1 - t), eQ = round ? 0.5 : (1 - abs(sec[j1][0])) * w * (1 - t), ao = min(1, ao0 + (t * len) / 0.25), dirP = [0, 0, 0];
      const a = buf.v(p, soft(p), [eP, glow, kind, id], [order, ao, 0.03], dirP, [t, sec[j][1], len], si, sw), b = buf.v(q, soft(q), [eQ, glow, kind, id], [order, ao, 0.03], dirP, [t, sec[j1][1], len], si, sw);
      if (prev) { buf.tri(prev[0], prev[1], b); buf.tri(prev[0], b, a); } prev = [a, b];
    }
  }
}
