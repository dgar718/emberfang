// Signed-distance sculpting: primitives plus a sparse surface-nets mesher.
// IMPORTANT: no imports here. This file also runs inside web workers, where import maps do not apply.
const { sqrt, abs, min, max, floor, ceil, cos, sin } = Math;

// ---- primitives (plain numbers in, distance out, negative inside)
export const len3 = (x, y, z) => sqrt(x * x + y * y + z * z);
export const sphere = (x, y, z, cx, cy, cz, r) => len3(x - cx, y - cy, z - cz) - r;
export function ellipsoid(x, y, z, cx, cy, cz, rx, ry, rz) {
  x -= cx; y -= cy; z -= cz;
  const k0 = len3(x / rx, y / ry, z / rz), k1 = len3(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 < 1e-9 ? -min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
/** Tapered capsule from a (radius r1) to b (radius r2). */
export function capsule(x, y, z, ax, ay, az, bx, by, bz, r1, r2 = r1) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, px = x - ax, py = y - ay, pz = z - az;
  const t = max(0, min(1, (px * dx + py * dy + pz * dz) / (dx * dx + dy * dy + dz * dz + 1e-12)));
  return len3(px - dx * t, py - dy * t, pz - dz * t) - (r1 + (r2 - r1) * t);
}
/** Rounded box: half sizes hx,hy,hz and corner radius r. */
export function box(x, y, z, cx, cy, cz, hx, hy, hz, r = 0) {
  const qx = abs(x - cx) - hx + r, qy = abs(y - cy) - hy + r, qz = abs(z - cz) - hz + r;
  return len3(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
}
export const plane = (x, y, z, nx, ny, nz, d) => x * nx + y * ny + z * nz - d;
export const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
export const mix = (a, b, t) => a + (b - a) * t;
export const sstep = (a, b, v) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- noise
function h3(ix, iy, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 2147483647 ^ 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
export const hash3 = h3;
/** Value noise, -1..1 */
export function noise3(x, y, z) {
  const i = floor(x), j = floor(y), k = floor(z); let u = x - i, v = y - j, w = z - k;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const a = mix(mix(h3(i, j, k), h3(i + 1, j, k), u), mix(h3(i, j + 1, k), h3(i + 1, j + 1, k), u), v);
  const b = mix(mix(h3(i, j, k + 1), h3(i + 1, j, k + 1), u), mix(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), u), v);
  return mix(a, b, w) * 2 - 1;
}
export function fbm3(x, y, z, oct = 4) { let a = 0.5, s = 0; for (let o = 0; o < oct; o++) { s += a * noise3(x, y, z); x = x * 2.03 + 13.7; y = y * 2.03 + 7.1; z = z * 2.03 + 3.3; a *= 0.5; } return s; }
/** 3D Voronoi. Fills out = [F1 distance, distance to cell border, id 0..1, nearest point x, y, z] */
export function voronoi3(x, y, z, jitter = 0.9, out = [0, 0, 0, 0, 0, 0]) {
  const i0 = floor(x), j0 = floor(y), k0 = floor(z); let d1 = 1e9, bx = 0, by = 0, bz = 0, id = 0;
  for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = i0 + i, b = j0 + j, c = k0 + k;
    const px = a + 0.5 + jitter * (h3(a, b, c) - 0.5), py = b + 0.5 + jitter * (h3(a + 57, b, c) - 0.5), pz = c + 0.5 + jitter * (h3(a, b + 113, c) - 0.5);
    const d = (px - x) ** 2 + (py - y) ** 2 + (pz - z) ** 2;
    if (d < d1) { d1 = d; bx = px; by = py; bz = pz; id = h3(a + 11, b + 23, c + 37); }
  }
  let e = 1e9;
  for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const a = i0 + i, b = j0 + j, c = k0 + k;
    const px = a + 0.5 + jitter * (h3(a, b, c) - 0.5), py = b + 0.5 + jitter * (h3(a + 57, b, c) - 0.5), pz = c + 0.5 + jitter * (h3(a, b + 113, c) - 0.5);
    const nx = px - bx, ny = py - by, nz = pz - bz, l = len3(nx, ny, nz);
    if (l > 1e-5) e = min(e, (((bx + px) / 2 - x) * nx + ((by + py) / 2 - y) * ny + ((bz + pz) / 2 - z) * nz) / l);
  }
  out[0] = sqrt(d1); out[1] = e; out[2] = id; out[3] = bx; out[4] = by; out[5] = bz; return out;
}

// ---- mesher
/**
 * Mesh the zero surface of spec.sdf inside spec.min..spec.max with grid size spec.cell.
 * spec: { min:[x,y,z], max:[x,y,z], cell, sdf(x,y,z), detail?(x,y,z) for normals, lipschitz?=1, project?=2,
 *         ao?: {dist, steps}, attributes?: { name: { size, type?:'u16'|'f32', fn(x,y,z,nx,ny,nz,out) } } }
 * Returns plain typed arrays: { position, normal, index, ao?, attributes }.
 */
export function meshSDF(spec) {
  const { min: lo, max: hi, cell, sdf } = spec, lip = spec.lipschitz ?? 1, detail = spec.detail || sdf;
  const nx = ceil((hi[0] - lo[0]) / cell) + 1, ny = ceil((hi[1] - lo[1]) / cell) + 1, nz = ceil((hi[2] - lo[2]) / cell) + 1;
  const V = new Float32Array(nx * ny * nz).fill(1e3), B = 8, rad = 0.5 * sqrt(3) * (B + 1) * cell * lip, active = [];
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const d = sdf(lo[0] + (bi + (B - 1) / 2) * cell, lo[1] + (bj + (B - 1) / 2) * cell, lo[2] + (bk + (B - 1) / 2) * cell);
    if (d > rad) continue;
    const ei = min(bi + B, nx), ej = min(bj + B, ny), ek = min(bk + B, nz), near = d > -rad;
    if (near) active.push(bi, bj, bk);
    for (let k = bk; k < ek; k++) for (let j = bj; j < ej; j++) { let o = bi + nx * (j + ny * k); for (let i = bi; i < ei; i++, o++) V[o] = near ? sdf(lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell) : -1e3; }
  }
  const vid = new Int32Array(nx * ny * nz).fill(-1), P = [], sx = 1, sy = nx, sz = nx * ny, I = [];
  const C = [0, sx, sy, sx + sy, sz, sx + sz, sy + sz, sx + sy + sz];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let a = 0; a < active.length; a += 3) {
    const ei = min(active[a] + B, nx - 1), ej = min(active[a + 1] + B, ny - 1), ek = min(active[a + 2] + B, nz - 1);
    for (let k = active[a + 2]; k < ek; k++) for (let j = active[a + 1]; j < ej; j++) for (let i = active[a]; i < ei; i++) {
      const o = i + nx * (j + ny * k); let m = 0;
      for (let c = 0; c < 8; c++) if (V[o + C[c]] < 0) m |= 1 << c;
      if (m === 0 || m === 255) continue;
      let x = 0, y = 0, z = 0, n = 0;
      for (const [p, q] of E) {
        if (((m >> p) & 1) === ((m >> q) & 1)) continue;
        const va = V[o + C[p]], vb = V[o + C[q]], t = va / (va - vb);
        x += (p & 1) + ((q & 1) - (p & 1)) * t; y += ((p >> 1) & 1) + (((q >> 1) & 1) - ((p >> 1) & 1)) * t; z += (p >> 2) + ((q >> 2) - (p >> 2)) * t; n++;
      }
      vid[o] = P.length / 3; P.push(lo[0] + (i + x / n) * cell, lo[1] + (j + y / n) * cell, lo[2] + (k + z / n) * cell);
    }
  }
  const n = P.length / 3, position = new Float32Array(P), normal = new Float32Array(n * 3), e = cell * 0.35;
  const grad = (f, x, y, z, g) => {
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), c = f(x - e, y + e, z - e), d = f(x + e, y + e, z + e);
    g[0] = a - b - c + d; g[1] = -a - b + c + d; g[2] = -a + b - c + d; const l = len3(g[0], g[1], g[2]) || 1; g[0] /= l; g[1] /= l; g[2] /= l; return l / (4 * e);
  };
  const g = [0, 0, 0], ao = spec.ao ? new Float32Array(n) : null, proj = spec.project ?? 2;
  const attrs = {}, tmp = [0, 0, 0, 0];
  for (const [name, a] of Object.entries(spec.attributes || {})) attrs[name] = { size: a.size, array: a.type === 'u16' ? new Uint16Array(n * a.size) : new Float32Array(n * a.size), fn: a.fn };
  for (let v = 0; v < n; v++) {
    let x = position[v * 3], y = position[v * 3 + 1], z = position[v * 3 + 2]; const x0 = x, y0 = y, z0 = z;
    for (let it = 0; it < proj; it++) { const s = grad(sdf, x, y, z, g), d = sdf(x, y, z) / max(s, 0.3), dd = max(-cell, min(cell, d)); x -= g[0] * dd; y -= g[1] * dd; z -= g[2] * dd; }
    const mv = cell * 0.9; x = max(x0 - mv, min(x0 + mv, x)); y = max(y0 - mv, min(y0 + mv, y)); z = max(z0 - mv, min(z0 + mv, z));
    position[v * 3] = x; position[v * 3 + 1] = y; position[v * 3 + 2] = z;
    grad(detail, x, y, z, g); normal[v * 3] = g[0]; normal[v * 3 + 1] = g[1]; normal[v * 3 + 2] = g[2];
    if (ao) { const { dist, steps = 5 } = spec.ao; let o = 0, w = 1, ws = 0; for (let s = 1; s <= steps; s++) { const h = (dist * s) / steps; o += w * max(0, h - sdf(x + g[0] * h, y + g[1] * h, z + g[2] * h)) / h; ws += w; w *= 0.8; } ao[v] = max(0, 1 - o / ws); }
    for (const k in attrs) { const A = attrs[k]; A.fn(x, y, z, g[0], g[1], g[2], tmp); for (let c = 0; c < A.size; c++) A.array[v * A.size + c] = tmp[c]; }
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    const D = (p, q) => (position[p * 3] - position[q * 3]) ** 2 + (position[p * 3 + 1] - position[q * 3 + 1]) ** 2 + (position[p * 3 + 2] - position[q * 3 + 2]) ** 2;
    if (flip) { const t = b; b = d; d = t; }
    if (D(a, c) <= D(b, d)) I.push(a, b, c, a, c, d); else I.push(a, b, d, b, c, d);
  };
  for (let a = 0; a < active.length; a += 3) {
    const ei = min(active[a] + B, nx - 1), ej = min(active[a + 1] + B, ny - 1), ek = min(active[a + 2] + B, nz - 1);
    for (let k = active[a + 2]; k < ek; k++) for (let j = active[a + 1]; j < ej; j++) for (let i = active[a]; i < ei; i++) {
      const o = i + nx * (j + ny * k), s = V[o] < 0;
      if (j > 0 && k > 0 && s !== V[o + sx] < 0) quad(vid[o - sy - sz], vid[o - sz], vid[o], vid[o - sy], !s);
      if (i > 0 && k > 0 && s !== V[o + sy] < 0) quad(vid[o - sz - sx], vid[o - sx], vid[o], vid[o - sz], !s);
      if (i > 0 && j > 0 && s !== V[o + sz] < 0) quad(vid[o - sx - sy], vid[o - sy], vid[o], vid[o - sx], !s);
    }
  }
  const attributes = {}; for (const k in attrs) attributes[k] = { size: attrs[k].size, array: attrs[k].array };
  return { position, normal, index: n > 65535 ? new Uint32Array(I) : new Uint16Array(I), ao, attributes };
}
