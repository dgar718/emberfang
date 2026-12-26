// The ground outside the paved circle: mossy banks, the terrace the giant tree stands on, boulders.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { worldMaterial } from './materials.js';
import { rng, clamp, lerp, sat, smooth } from '../lib/util.js';

const RAD = Math.PI / 180, F = 360 / Math.tan(25 * RAD), [CX, CY, CZ] = LAYOUT.camera.pos, CP = Math.cos(LAYOUT.camera.pitch), SP = Math.sin(LAYOUT.camera.pitch);
/** World point seen at pixel (px, py) of the opening frame (1280 x 720) on the plane z. Returns [x, y, z, metres per pixel]. */
export function unproject(px, py, z) { const a = (px - 640) / F, b = (360 - py) / F, dy = b * CP + SP, dz = b * SP - CP, t = (z - CZ) / dz; return [CX + a * t, CY + dy * t, z, t / F]; }
/** Azimuth in degrees, clockwise from north, -180..180. */
export const azimuth = (x, z) => Math.atan2(x, -z) / RAD;

// value noise for heights
const h2 = (i, j) => { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
export function noise2(x, y) { const i = Math.floor(x), j = Math.floor(y); let u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return lerp(lerp(h2(i, j), h2(i + 1, j), u), lerp(h2(i, j + 1), h2(i + 1, j + 1), u), v) * 2 - 1; }
export const fbm2 = (x, y, o = 4) => { let a = 0.5, s = 0; for (; o--; ) { s += a * noise2(x, y); x = x * 2.03 + 5.1; y = y * 2.03 + 9.7; a *= 0.5; } return s; };

const PIL = LAYOUT.pillars.map((p) => [p.pos[0], p.pos[1], Math.max(p.size[0], p.size[2]) * 0.62]);
/** Terrace under the giant tree: 0..1 along its length, by azimuth. */
const terrace = (az) => smooth(-79, -66, az) * (1 - smooth(-43, -25, az));
/** Height of the ground outside the circle. */
export function groundY(x, z) {
  const r = Math.hypot(x, z), az = azimuth(x, z), a = Math.abs(az), n = fbm2(x * 0.16, z * 0.16, 4), m = fbm2(x * 0.55 + 40, z * 0.55, 3);
  const north = smooth(-36, -24, az) * (1 - smooth(34, 46, az)), east = smooth(34, 44, az) * (1 - smooth(104, 116, az)), wall = Math.max(0, 1 - north - east);   // (the two meet in front of the falls: no bank there)
  let y = lerp(-0.22, 0.10, smooth(18.7, 19.5, r)) + smooth(19.3, 21.5, r) * (0.16 + 0.22 * m + 0.10 * n);
  y += wall * (smooth(22.2, 32, r) * (2.6 + 1.6 * n) + smooth(30, 60, r) * (6.0 + 3 * n)); y += north * (smooth(24, 34, r) * 0.5 * n - smooth(34, 62, r) * 3.2); y -= east * smooth(20.5, 23, r) * 0.35;
  const T = terrace(az), wob = 0.45 * noise2(az * 0.35, 3.3); y = Math.max(y, T * (4.9 + 0.5 * n) * smooth(20.2 + wob, 21.8 + wob, r));
  let k = 1; for (const p of PIL) { const d = Math.hypot(x - p[0], z - p[1]); k = Math.min(k, smooth(p[2], p[2] + 2.2, d)); } void a; return lerp(Math.min(y, 0.12), y, k);
}

export function buildGround(ctx) {
  const A = 320, R = []; for (let r = 18.6; r < 92; r *= r < 24 ? 1.012 : r < 34 ? 1.028 : 1.07) R.push(r); const n = R.length, pos = new Float32Array(n * (A + 1) * 3), col = new Float32Array(n * (A + 1) * 3), idx = [];
  for (let j = 0; j < n; j++) for (let i = 0; i <= A; i++) { const t = (i / A) * Math.PI * 2, x = Math.sin(t) * R[j], z = -Math.cos(t) * R[j], o = (j * (A + 1) + i) * 3; pos[o] = x; pos[o + 1] = groundY(x, z); pos[o + 2] = z;
    // leaf litter between the moss, dark wet soil by the pavement
    const l = smooth(-0.15, 0.35, fbm2(x * 0.45 + 9, z * 0.45, 4)), w = 1 - smooth(19, 20.6, R[j]), k = 0.85 + 0.5 * noise2(x * 1.3, z * 1.3) * 0.5; col[o] = lerp(lerp(0.85, 1.75, l), 0.75, w) * k; col[o + 1] = lerp(lerp(0.82, 1.05, l), 0.68, w) * k; col[o + 2] = lerp(lerp(0.8, 1.35, l), 0.85, w) * k; }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < A; i++) { const a = j * (A + 1) + i, b = a + 1, c = a + A + 1; idx.push(a, b, c, b, c + 1, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, worldMaterial(ctx, { set: 'moss', scale: 0.55, moss: 0, wet: 0.3, vcolor: true, bump: 1.1 })); m.name = 'jungle ground'; ctx.castStatic(m); return m;
}

/** One rounded, chipped boulder, cut by random planes or by shape = [[nx, ny, nz, distance], ...]; instanced with different turns and stretches. */
export function boulderGeometry(seed = 3, detail = 4, shape = null, rough = 0.1) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, r = rng(seed), planes = shape ? shape.map((q) => [new THREE.Vector3(q[0], q[1], q[2]).normalize(), q[3]]) : Array.from({ length: 9 }, () => { const v = new THREE.Vector3(r.gauss(), r.gauss(), r.gauss()).normalize(); return [v, 0.62 + 0.3 * r()]; }), v = new THREE.Vector3(), N = [];
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); let d = 1; for (const [n, k] of planes) { const c = v.dot(n); if (c > 0.05) d = Math.min(d, k / c); } const q = fbm2(v.x * 2.3 + v.z * 1.7 + seed, v.y * 2.3 - v.z * 1.1, 4); d *= 1 + rough * q; v.multiplyScalar(d); p.setXYZ(i, v.x, v.y, v.z); }
  // smooth normals over the shared corners of the non-indexed icosphere, a little sharpened
  g.computeVertexNormals(); const key = new Map(), nn = g.attributes.normal; for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`; let e = key.get(k); if (!e) key.set(k, (e = new THREE.Vector3())); e.add(v.fromBufferAttribute(nn, i)); N.push(e); } for (let i = 0; i < p.count; i++) { v.copy(N[i]).normalize(); nn.setXYZ(i, v.x, v.y, v.z); } g.deleteAttribute('uv'); return g;
}
/** Weathered ruin block, 1 m cube, instanced. */
export function blockGeometry(seed = 1, n = 6) {
  const g = new THREE.BoxGeometry(1, 1, 1, n, n, n), p = g.attributes.position, N = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3(), R = 0.045; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); c.set(clamp(v.x, -0.5 + R, 0.5 - R), clamp(v.y, -0.5 + R, 0.5 - R), clamp(v.z, -0.5 + R, 0.5 - R)); v.sub(c); const l = v.length(); if (l > 1e-6) { v.multiplyScalar(1 / l); N.setXYZ(i, v.x, v.y, v.z); } const e = l > R * 1.05 ? 1 : 0, q = fbm2(c.x * 3 + c.z * 2.3 + seed * 7, c.y * 3 - c.z * 1.7, 3); v.multiplyScalar(R * (1 - 0.8 * e * Math.max(0, q + 0.25))).add(c); p.setXYZ(i, v.x + 0.02 * q, v.y + 0.02 * q, v.z); } g.deleteAttribute('uv'); return g;
}
export { clamp, lerp, sat, smooth, rng, RAD };
