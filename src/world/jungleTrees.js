// Trees of the jungle wall: a few trunk shapes with buttress roots and limbs, instanced. Each shape knows where its leaf clouds sit.
import * as THREE from 'three';
import { worldMaterial } from './materials.js';
import { mergeGeometries, rng, lerp } from '../lib/util.js';
import { noise2 } from './jungleGround.js';

/** Tube with ridges along its length. pts: [[x, y, z, r], ...]; flare adds root fins near the start. */
function limb(pts, sides, seed, { flare = 0, ridge = 0.12, ao0 = 0.6 } = {}) {
  const n = pts.length, P = [], C = [], A = [], I = []; let px = 1, py = 0, pz = 0;
  for (let j = 0; j < n; j++) { const a = pts[Math.max(0, j - 1)], b = pts[Math.min(n - 1, j + 1)], q = pts[j]; let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; if (!j && Math.abs(tx) > 0.9) { px = 0; pz = 1; } const k = px * tx + py * ty + pz * tz; px -= k * tx; py -= k * ty; pz -= k * tz; const m = Math.hypot(px, py, pz) || 1; px /= m; py /= m; pz /= m; const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px;
    for (let i = 0; i <= sides; i++) { const f = ((i % sides) / sides) * Math.PI * 2, c = Math.cos(f), s = Math.sin(f), fin = flare ? flare * Math.exp(-q[1] * 0.75) * Math.pow(0.5 + 0.5 * Math.cos(f * 5 + seed + 0.6 * Math.sin(f * 2 + seed)), 2) : 0, r = q[3] * (1 + ridge * noise2(f * 1.9 + seed * 3.1 + 20, q[1] * 0.35) + ridge * 0.7 * noise2(c * 3 + 9, s * 3 + q[1] * 0.2 + seed)) + fin; P.push(q[0] + (px * c + qx * s) * r, q[1] + (py * c + qy * s) * r - (fin > 0.1 ? 0.15 * fin : 0), q[2] + (pz * c + qz * s) * r); const g = 1 + 0.2 * noise2(f * 2 + seed, q[1] * 0.8); C.push(g, g, g * 0.97); A.push(lerp(ao0, 1, Math.min(1, j / 3))); } }
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < sides; i++) { const a = j * (sides + 1) + i, b = a + 1, c = a + sides + 1; I.push(a, c, b, b, c, c + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setAttribute('ao', new THREE.Float32BufferAttribute(A, 1)); g.setIndex(I); g.computeVertexNormals(); const N = g.attributes.normal; for (let j = 0; j < n; j++) { const a = j * (sides + 1), b = a + sides, x = N.getX(a) + N.getX(b), y = N.getY(a) + N.getY(b), z = N.getZ(a) + N.getZ(b), l = Math.hypot(x, y, z) || 1; N.setXYZ(a, x / l, y / l, z / l); N.setXYZ(b, x / l, y / l, z / l); } return g;
}
const curve = (a, b, bend, n, r0, r1) => { const o = []; for (let i = 0; i <= n; i++) { const t = i / n, w = Math.sin(t * Math.PI); o.push([lerp(a[0], b[0], t) + bend[0] * w, lerp(a[1], b[1], t) + bend[1] * w, lerp(a[2], b[2], t) + bend[2] * w, lerp(r0, r1, Math.pow(t, 0.8))]); } return o; };

/** Shape number v. Returns { lods: [geometry x 3], nodes: [[x, y, z, scale], ...] }. */
function shape(v) {
  const r = rng(500 + v * 17), H = [17, 21, 14, 11][v], R = [0.62, 0.85, 0.48, 0.30][v], lean = [r.range(-1.6, 1.6), 0, r.range(-1.6, 1.6)], top = [lean[0], H * 0.72, lean[2]], limbs = [], nodes = [], trunk = curve([0, -0.6, 0], top, [r.range(-0.8, 0.8), 0, r.range(-0.8, 0.8)], 14, R, R * 0.52), n = [6, 7, 5, 5][v];
  for (let k = 0; k < n; k++) { const a = k * 2.39996 + r(), h = lerp(0.52, 1, (k + 1) / n), i = Math.min(14, Math.round(h * 14)), p = trunk[i], L = H * (0.20 + 0.13 * r()) * (1.2 - 0.35 * h), e = [p[0] + Math.cos(a) * L, p[1] + L * (0.45 + 0.5 * h * r() + 0.15), p[2] + Math.sin(a) * L]; limbs.push([curve([p[0], p[1], p[2]], e, [0, -L * 0.10, 0], 6, p[3] * 0.62, 0.05), 40 + k]); const q = curve([p[0], p[1], p[2]], e, [0, -L * 0.10, 0], 6, 1, 1); nodes.push([...e.slice(0, 3), 2.1 + 0.7 * r()], [q[4][0] + r.range(-0.8, 0.8), q[4][1] + 0.9, q[4][2] + r.range(-0.8, 0.8), 1.8 + 0.5 * r()]); const b = a + r.sign() * 0.9, l2 = L * 0.55, e2 = [q[3][0] + Math.cos(b) * l2, q[3][1] + l2 * 0.5, q[3][2] + Math.sin(b) * l2]; limbs.push([curve(q[3].slice(0, 3), e2, [0, -l2 * 0.08, 0], 4, p[3] * 0.32, 0.035), 60 + k]); nodes.push([...e2, 1.6 + 0.6 * r()]); }
  nodes.push([top[0], top[1] + 2.0, top[2], 2.6], [top[0] + 1.6, top[1] + 0.8, top[2] - 1.2, 2.2]);
  const lods = [0, 1, 2].map((l) => { const S = [14, 9, 6][l], pick = (p, m) => p.filter((_, i) => i % m === 0 || i === p.length - 1); const parts = [limb(pick(trunk, l === 2 ? 3 : 1), S, v * 5 + 1, { flare: R * [1.5, 1.9, 1.2, 0.8][v] })]; limbs.forEach(([p, s], i) => { if (l === 2 && i % 2) return; parts.push(limb(pick(p, l === 2 ? 3 : l + 1), [7, 5, 4][l], s, { ao0: 0.85 })); }); const g = mergeGeometries(parts); g.computeBoundingSphere(); return g; });
  return { lods, nodes, H, R };
}
export function treeShapes(ctx) { const m = worldMaterial(ctx, { set: 'bark', scale: 0.45, space: 'local', moss: 0.35, wet: 0, tint: new THREE.Color(1.25, 1.2, 1.05), bump: 1.3, vao: true, vcolor: true }); return [0, 1, 2, 3].map((v) => { const s = shape(v); s.make = (l) => ({ geometry: s.lods[l], material: m }); return s; }); }
