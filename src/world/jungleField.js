// Thousands of plants with few draw calls: every frame the instances in front of the camera are sorted into one InstancedMesh per
// kind and level of detail. Shadows come from separate meshes that only the static shadow map sees, so culling never touches them.
import * as THREE from 'three';
import { plant, mat4For, tintFor, leafDepth } from './foliage.js';

const _m = new THREE.Matrix4(), _c = new THREE.Color();
export class Field {
  /** kinds: { name: { dist: [d1, d2], reflect, cast (0..1: share of the instances that throw a shadow), make?(lod) -> {geometry, material}, far } }. dist = metres (for scale 1) where the next level starts; item.q < 1 keeps a finer level further out; reflect: true, reflectFrom: first level that shows in the wet floor; levels: the levels of detail to use, e.g. [0, 2]. */
  constructor(ctx, kinds) { this.ctx = ctx; this.K = {}; this.group = new THREE.Group(); this.group.name = 'jungle plants'; this.vis = 0; for (const k in kinds) this.K[k] = { name: k, items: [], ...kinds[k] }; this.last = new Float64Array(6).fill(1e9); }
  add(kind, o) { const k = this.K[kind]; if (!k) throw new Error('field: ' + kind); k.items.push(o); return o; }
  build() {
    const { ctx } = this; for (const n in this.K) {
      const K = this.K[n], N = K.items.length; if (!N) continue; K.items.sort((a, b) => a.x * a.x + a.z * a.z - b.x * b.x - b.z * b.z); K.n = N; K.mat = new Float32Array(N * 16); K.col = new Float32Array(N * 3); K.pos = new Float32Array(N * 6); const parts = (K.levels || [0, 1, 2]).map((l) => (K.make ? K.make(l) : plant(ctx, K.base || n, l)));
      for (const p of parts) if (!p.geometry.boundingSphere) p.geometry.computeBoundingSphere(); const R = parts[0].geometry.boundingSphere, rad = R.radius + R.center.length(); K.items.forEach((o, i) => { mat4For(K.base || n, o, _m).toArray(K.mat, i * 16); tintFor(o, _c).toArray(K.col, i * 3); const s = Array.isArray(o.s) ? Math.max(...o.s) : o.s ?? 1, lodS = Array.isArray(o.s) ? o.s[0] : s; K.pos.set([o.x, o.z, rad * s, (o.q ?? 1) / (Math.max(0.35, lodS) ** 2), o.y, o.y < 3 && !o.keep && K.part !== false ? 0.6 * lodS * R.radius : -1], i * 6); });
      K.lods = parts.map((p, l) => { const im = new THREE.InstancedMesh(p.geometry, p.material, N); im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.instanceColor.setUsage(THREE.DynamicDrawUsage); im.frustumCulled = false; im.receiveShadow = true; im.name = `${n} ${l}`; im.matrixAutoUpdate = false; if (!K.reflect || l < (K.reflectFrom || 0)) ctx.noReflect(im); this.group.add(im); return { im, ra: { start: 0, count: 0 }, rb: { start: 0, count: 0 }, c: 0 }; });
      if (K.cast) { const pick = K.items.map((o, i) => i).filter((i) => K.items[i].cast !== false && (i * 0.61803) % 1 < K.cast && Math.hypot(K.pos[i * 6], K.pos[i * 6 + 1]) < 44), sm = new THREE.InstancedMesh(parts[K.castLod ?? 1].geometry, parts[1].material, Math.max(1, pick.length)); pick.forEach((i, j) => sm.instanceMatrix.array.set(K.mat.subarray(i * 16, i * 16 + 16), j * 16)); sm.count = pick.length; sm.customDepthMaterial = leafDepth(ctx); sm.castShadow = true; sm.frustumCulled = false; sm.layers.set(ctx.LAYER.CAST_STATIC); sm.name = n + ' shadow'; this.group.add(sm); }
      K.d1 = K.dist[0] ** 2; K.d2 = K.dist[1] ** 2; K.far2 = (K.far || 1e4) ** 2;
    }
    this.fill(0, 2, 0, 0, 0, -9); // everything, for the environment capture
  }
  /** Sort the instances; c = cosine and s = sine of the half angle of view (c < -1: keep all). */
  fill(px, pz, fx, fz, s, c) {
    let vis = 0; for (const n in this.K) { const K = this.K[n]; if (!K.n) continue; const { mat, col, pos, lods, d1, d2, far2 } = K; for (const L of lods) L.c = 0;
      for (let i = 0, o = 0, q = 0; i < K.n; i++, o += 16, q += 6) { const dx = pos[q] - px, dz = pos[q + 1] - pz, R = pos[q + 2]; const f = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx); if (side * c > f * s + R) continue; const dd = dx * dx + dz * dz, d = dd * pos[q + 3]; if (dd > far2) continue;
        let k1 = 1; const w = pos[q + 5]; if (w > 0 && dd < 40 && c > -2) { const al = f < 0 ? f : f > 3.6 ? f - 3.6 : 0, t = (Math.sqrt(al * al + side * side) - 0.35 - w * 0.6) / (0.75 + w * 0.5); if (t < 0.04) continue; if (t < 1) k1 = t * t * (3 - 2 * t); } /* plants part between the camera and the hero */ const L = lods[d < d1 ? 0 : d < d2 || !lods[2] ? 1 : 2], j = L.c++, a = L.im.instanceMatrix.array, b = L.im.instanceColor.array, oj = j * 16, cj = j * 3, ci = i * 3; for (let k = 0; k < 16; k++) a[oj + k] = mat[o + k]; if (k1 < 1) for (let k = 0; k < 12; k++) a[oj + k] *= k1; b[cj] = col[ci]; b[cj + 1] = col[ci + 1]; b[cj + 2] = col[ci + 2]; }
      for (const L of lods) { const im = L.im; im.count = L.c; im.visible = L.c > 0; vis += L.c; if (L.c) { const A = im.instanceMatrix, B = im.instanceColor; L.ra.count = L.c * 16; L.rb.count = L.c * 3; A.updateRanges.length = 0; B.updateRanges.length = 0; A.updateRanges.push(L.ra); B.updateRanges.push(L.rb); A.needsUpdate = true; B.needsUpdate = true; } } }
    this.vis = vis;
  }
  /** Follow whichever camera renders the scene (main view, mirrored view, environment capture). */
  attach(scene) { const old = scene.onBeforeRender, me = this; scene.onBeforeRender = function (r, s, cam, t) { old.call(this, r, s, cam, t); if (cam.isPerspectiveCamera) me.update(cam); }; }
  /** Sort again if this camera sees something else than the last one. */
  update(cam) {
    const e = cam.matrixWorld.elements, p = cam.projectionMatrix.elements, px = e[12], pz = e[14], fy = Math.abs(e[9]); let fx = -e[8], fz = -e[10]; const l = Math.hypot(fx, fz); if (l < 0.05) { if (this.last[0] !== px + 1e6) this.fill(px, pz, 0, 0, 0, -9); this.last[0] = px + 1e6; return; } fx /= l; fz /= l; const L = this.last;
    if (Math.abs(px - L[0]) + Math.abs(pz - L[1]) < 0.02 && Math.abs(fx - L[2]) + Math.abs(fz - L[3]) < 0.002 && Math.abs(fy - L[4]) < 0.01 && p[0] === L[5]) return; L[0] = px; L[1] = pz; L[2] = fx; L[3] = fz; L[4] = fy; L[5] = p[0];
    // widest horizontal angle seen by the pitched view (from the projection matrix: mirrored cameras do not keep fov and aspect up to date)
    const tv = Math.abs(1 / p[5]), h = Math.atan2(Math.abs(1 / p[0]), Math.max(0.02, l - tv * fy)) + 0.06; h > 1.5 ? this.fill(px, pz, fx, fz, 1, 0.0001) : this.fill(px, pz, fx, fz, Math.sin(h), Math.cos(h));
  }
}
