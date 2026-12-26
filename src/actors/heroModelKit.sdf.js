// Sculpting kit of the hero, and the worker that runs it. A "piece" is a closed surface made of parts (undersuit, plates, straps ...).
// Every vertex knows its material weights, distance to the plate border, convexity, variant and bone weights. After meshing,
// flat areas are decimated: plates can be sculpted finely and still fit the triangle budget.
import { meshSDF } from '../lib/sdf.js';
const { abs, min, max, sqrt, exp } = Math;

export const SUIT = 0, IVORY = 1, LEATHER = 2, METAL = 3, CRYSTAL = 4;
/** Distance and border distance of every part of the piece being evaluated. ev(x, y, z) fills them. */
export const D = new Float64Array(48), E = new Float64Array(48);
export const h2 = (a, b) => sqrt(a * a + b * b);
export const smax = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return max(a, b) + h * h * k * 0.25; };
/** Solid plate on a body surface b (distance), standing off by `off`, inside region reg (negative inside). k rounds the rim, dm lets it curve in towards the border. */
export function plate(i, b, off, reg, k = 0.008, dm = min(0.0065, off * 0.34)) { E[i] = -reg; return (D[i] = smax(b - off + dm * exp(min(0, reg) * 52), reg, k)); }
/** Free-standing plate with a real back side. */
export function shell(i, b, off, th, reg, k = 0.008, dm = 0.005) { E[i] = -reg; return (D[i] = smax(abs(b - off + th / 2 + dm * exp(min(0, reg) * 52)) - th / 2, reg, k)); }
/** Two-bone blend along s. knots: [s0, bone0, s1, bone1, ...] with s decreasing or increasing. */
export function chain(s, k, o) {
  const n = k.length / 2, up = k[2] > k[0]; let i = 0; while (i < n - 1 && (up ? s > k[i * 2 + 2] : s < k[i * 2 + 2])) i++;
  if (i >= n - 1 || (i === 0 && (up ? s <= k[0] : s >= k[0]))) { o[0] = k[(i >= n - 1 ? n - 1 : 0) * 2 + 1]; o[1] = 1; o[2] = null; o[3] = 0; return o; }
  let t = (s - k[i * 2]) / (k[i * 2 + 2] - k[i * 2]); t = t * t * (3 - 2 * t); o[0] = k[i * 2 + 1]; o[1] = 1 - t; o[2] = k[i * 2 + 3]; o[3] = t; return o;
}

const S = 17; // floats per vertex: 4 material weights, border, convexity, seed, variant, 4 bones, 4 weights, part
function meshPiece(p, bones) {
  const { ev, parts, cell } = p, n = parts.length, W = new Float64Array(5), sk = [], id = (b) => { const i = bones[b] ?? bones[b + 'R']; if (i === undefined) throw new Error('no bone ' + b); return i; };
  const sdf = (x, y, z) => { ev(x, y, z); let m = D[0]; for (let i = 1; i < n; i++) if (D[i] < m) m = D[i]; return m; };
  const fn = (x, y, z, nx, ny, nz, o) => {
    const m = sdf(x, y, z); let k = 0; W.fill(0);
    for (let i = 0; i < n; i++) { if (D[i] <= m) k = i; const a = 1 - (D[i] - m) / (cell * 0.9), q = parts[i].m; if (a > W[q]) W[q] = a; }
    const s = W[0] + W[1] + W[2] + W[3] + W[4], P = parts[k]; o[0] = W[1] / s; o[1] = W[2] / s; o[2] = W[3] / s; o[3] = W[4] / s; o[4] = P.m === SUIT ? 0.08 : max(0, min(E[k], 0.08));
    o[6] = P.s ?? (k * 0.618034) % 1; o[7] = typeof P.v === 'function' ? P.v(x, y, z, nx, ny, nz) : P.v || 0; o[16] = k;
    o[8] = o[9] = o[10] = o[11] = 0; o[12] = 1; o[13] = o[14] = o[15] = 0;
    if (typeof P.b === 'string') o[8] = id(P.b); else { sk[4] = sk[6] = null; P.b(x, y, z, sk); let t = 0; for (let i = 0; i < 4; i++) t += sk[i * 2] ? sk[i * 2 + 1] : 0; for (let i = 0; i < 4; i++) { const w = sk[i * 2] ? sk[i * 2 + 1] / t : 0; o[8 + i] = w > 0 ? id(sk[i * 2]) : 0; o[12 + i] = w; } }
    const h = 0.009; o[5] = max(0, min(1, 1 + sdf(x - nx * h, y - ny * h, z - nz * h) / h));
  };
  const b = p.box, r = meshSDF({ min: b.slice(0, 3), max: b.slice(3), cell, sdf, lipschitz: p.lip ?? 1.25, ao: p.ao || { dist: 0.05, steps: 4 }, attributes: { v: { size: S, fn } } });
  return simplify({ position: r.position, normal: r.normal, ao: r.ao, v: r.attributes.v.array, index: r.index }, p.keep ?? 0.3, p.err ?? 0.0007, p.edge ?? 0.05);
}

/** Half-edge collapse with quadric errors in independent passes. Kept vertices stay exactly on the sculpted surface. */
function simplify(m, keep, maxErr, maxLen) {
  const { position: X, normal: N, ao: A, v: V } = m, nv = X.length / 3; let T = Int32Array.from(m.index), nt = T.length / 3; const target = nt * keep, Q = new Float64Array(nv * 10), area = new Float64Array(nv), dead = new Uint8Array(nv);
  for (let t = 0; t < nt; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], ux = X[b * 3] - X[a * 3], uy = X[b * 3 + 1] - X[a * 3 + 1], uz = X[b * 3 + 2] - X[a * 3 + 2], vx = X[c * 3] - X[a * 3], vy = X[c * 3 + 1] - X[a * 3 + 1], vz = X[c * 3 + 2] - X[a * 3 + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = sqrt(nx * nx + ny * ny + nz * nz); if (l < 1e-14) continue; nx /= l; ny /= l; nz /= l; const d = -(nx * X[a * 3] + ny * X[a * 3 + 1] + nz * X[a * 3 + 2]), w = l / 2;
    for (const q of [a, b, c]) { const o = q * 10; Q[o] += w * nx * nx; Q[o + 1] += w * nx * ny; Q[o + 2] += w * nx * nz; Q[o + 3] += w * nx * d; Q[o + 4] += w * ny * ny; Q[o + 5] += w * ny * nz; Q[o + 6] += w * ny * d; Q[o + 7] += w * nz * nz; Q[o + 8] += w * nz * d; Q[o + 9] += w * d * d; area[q] += w; }
  }
  const start = new Int32Array(nv + 1), lock = new Uint8Array(nv), edge = new Uint8Array(nv), mark = new Int32Array(nv).fill(-1); let stamp = 0;
  for (let pass = 0; pass < 22 && nt > target; pass++) {
    const thr = (maxErr * min(1, 0.22 + pass * 0.1)) ** 2; start.fill(0); for (let i = 0; i < nt * 3; i++) start[T[i] + 1]++; for (let i = 0; i < nv; i++) start[i + 1] += start[i];
    const fill = start.slice(), adj = new Int32Array(nt * 3); for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) adj[fill[T[t * 3 + k]]++] = t;
    edge.fill(0); for (let t = 0; t < nt; t++) { const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2], pa = V[a * S + 16], pb = V[b * S + 16], pc = V[c * S + 16]; if (pa !== pb || pb !== pc) edge[a] = edge[b] = edge[c] = 1; }
    lock.fill(0); let gone = 0; const live = nt;
    for (let u = 0; u < nv && live - gone > target; u++) {
      if (dead[u] || lock[u] || start[u] === start[u + 1]) continue; let best = -1, bc = thr; const ux = X[u * 3], uy = X[u * 3 + 1], uz = X[u * 3 + 2]; stamp++;
      for (let i = start[u]; i < start[u + 1]; i++) for (let k = 0; k < 3; k++) {
        const v = T[adj[i] * 3 + k]; if (v === u || mark[v] === stamp) continue; mark[v] = stamp; if (lock[v] || V[v * S + 16] !== V[u * S + 16] || (edge[u] && !edge[v])) continue;
        const x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2], a = u * 10, b = v * 10, L = (x - ux) ** 2 + (y - uy) ** 2 + (z - uz) ** 2; if (L > maxLen * maxLen) continue;
        let c = (Q[a] + Q[b]) * x * x + 2 * (Q[a + 1] + Q[b + 1]) * x * y + 2 * (Q[a + 2] + Q[b + 2]) * x * z + 2 * (Q[a + 3] + Q[b + 3]) * x + (Q[a + 4] + Q[b + 4]) * y * y + 2 * (Q[a + 5] + Q[b + 5]) * y * z + 2 * (Q[a + 6] + Q[b + 6]) * y + (Q[a + 7] + Q[b + 7]) * z * z + 2 * (Q[a + 8] + Q[b + 8]) * z + Q[a + 9] + Q[b + 9];
        c = abs(c) / (area[u] + area[v]); const p = u * S, q = v * S; let dw = 0; for (let j = 0; j < 4; j++) { const wa = V[p + 12 + j]; let wb = 0; for (let l = 0; l < 4; l++) if (V[q + 8 + l] === V[p + 8 + j] && V[q + 12 + l] > 0) { wb = V[q + 12 + l]; break; } dw += wa > 0 ? abs(wa - wb) : 0; }
        const db = min(V[p + 4], V[q + 4]) < 0.022 ? V[p + 4] - V[q + 4] : 0, dv = V[p + 7] - V[q + 7]; c += (dw * 0.006) ** 2 + ((A[u] - A[v]) * 0.0014) ** 2 + (db * 0.06) ** 2 + (dv * 0.004) ** 2 + L * 2e-6;
        if (c < bc) { bc = c; best = v; }
      }
      if (best < 0) continue; const v = best, x = X[v * 3], y = X[v * 3 + 1], z = X[v * 3 + 2]; let ok = true, shared = 0; stamp++;
      for (let i = start[v]; i < start[v + 1]; i++) for (let k = 0; k < 3; k++) mark[T[adj[i] * 3 + k]] = stamp; mark[u] = mark[v] = -1;
      for (let i = start[u]; i < start[u + 1] && ok; i++) {
        const o = adj[i] * 3; let a = T[o], b = T[o + 1], c = T[o + 2]; if (a === v || b === v || c === v) continue; if (b === u) { b = c; c = a; } else if (c === u) { c = b; b = a; } // now u, b, c
        const ax = X[b * 3], ay = X[b * 3 + 1], az = X[b * 3 + 2], ex = X[c * 3] - ax, ey = X[c * 3 + 1] - ay, ez = X[c * 3 + 2] - az, px = ux - ax, py = uy - ay, pz = uz - az, qx = x - ax, qy = y - ay, qz = z - az;
        const n0x = ey * pz - ez * py, n0y = ez * px - ex * pz, n0z = ex * py - ey * px, n1x = ey * qz - ez * qy, n1y = ez * qx - ex * qz, n1z = ex * qy - ey * qx, l0 = sqrt(n0x * n0x + n0y * n0y + n0z * n0z), l1 = sqrt(n1x * n1x + n1y * n1y + n1z * n1z);
        if (n0x * n1x + n0y * n1y + n0z * n1z < 0.5 * l0 * l1 || l1 < 0.08 * (qx * qx + qy * qy + qz * qz + ex * ex + ey * ey + ez * ez)) ok = false; else if (n1x * N[v * 3] + n1y * N[v * 3 + 1] + n1z * N[v * 3 + 2] < 0.25 * l1) ok = false;
      }
      if (!ok) continue; const st = stamp; stamp++;
      for (let i = start[u]; i < start[u + 1]; i++) for (let k = 0; k < 3; k++) { const w = T[adj[i] * 3 + k]; if (w !== u && w !== v && mark[w] === st) { shared++; mark[w] = stamp; } }
      if (shared !== 2) continue;
      for (let i = start[u]; i < start[u + 1]; i++) { const o = adj[i] * 3; for (let k = 0; k < 3; k++) lock[T[o + k]] = 1; if (T[o] === v || T[o + 1] === v || T[o + 2] === v) { T[o] = -1; gone++; } else for (let k = 0; k < 3; k++) if (T[o + k] === u) T[o + k] = v; }
      for (let k = 0; k < 10; k++) Q[v * 10 + k] += Q[u * 10 + k]; area[v] += area[u]; dead[u] = 1;
    }
    // drop dead triangles (those hit twice keep their first corner at -1)
    let w = 0; for (let t = 0; t < nt; t++) if (T[t * 3] >= 0 && T[t * 3] !== T[t * 3 + 1] && T[t * 3 + 1] !== T[t * 3 + 2] && T[t * 3] !== T[t * 3 + 2]) { T[w * 3] = T[t * 3]; T[w * 3 + 1] = T[t * 3 + 1]; T[w * 3 + 2] = T[t * 3 + 2]; w++; }
    if (w > nt * 0.985 && pass > 8) { nt = w; break; } nt = w;
  }
  const map = new Int32Array(nv).fill(-1), order = []; const I = new Uint32Array(nt * 3); for (let i = 0; i < nt * 3; i++) { const a = T[i]; if (map[a] < 0) { map[a] = order.length; order.push(a); } I[i] = map[a]; }
  const k = order.length, r = { position: new Float32Array(k * 3), normal: new Float32Array(k * 3), ao: new Float32Array(k), v: new Float32Array(k * S), index: I };
  order.forEach((a, i) => { for (let c = 0; c < 3; c++) { r.position[i * 3 + c] = X[a * 3 + c]; r.normal[i * 3 + c] = N[a * 3 + c]; } r.ao[i] = A[a]; for (let c = 0; c < S; c++) r.v[i * S + c] = V[a * S + c]; }); return r;
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) self.onmessage = async ({ data: { id, name, bones } }) => {
  try {
    const t = performance.now(), { PIECES } = await import('./heroModelBody.sdf.js'), t1 = performance.now(), r = meshPiece(PIECES[name], bones); r.ms = performance.now() - t1; r.wait = t1 - t;
    self.postMessage({ id, r }, [r.position.buffer, r.normal.buffer, r.ao.buffer, r.v.buffer, r.index.buffer]);
  } catch (e) { self.postMessage({ id, error: name + ': ' + String((e && e.stack) || e) }); }
};
