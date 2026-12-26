// Height map of the solid scenery round the arena: pillars, blocks, boulders, roots, the terrace. The camera uses it to find a free spot behind the hero, the shots end on it.
import * as THREE from 'three';

const HALF = 25.6, N = 320, CELL = (2 * HALF) / N, TOP = 7, GAP = 0.3; // cells of 16 cm; everything above TOP is ignored; GAP: distance the camera keeps from stone
const SOLID = /^(ruin stones|giant tree|cliff|jungle ground|(block|boulder|tree\d) shadow)$/; // the "shadow" sets hold every instance, the visible ones only those in view

export class SolidMap {
  constructor() { this.raw = new Float32Array(N * N); this.wide = this.raw; }
  /** Collects all solid meshes of the scene. About 50 ms, done once behind the loading screen. */
  static from(scene) {
    const s = new SolidMap(), m = new THREE.Matrix4(); scene.updateMatrixWorld(true);
    scene.traverse((o) => { if (!o.isMesh || !SOLID.test(o.name)) return; if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m); s._add(o.geometry, m.premultiply(o.matrixWorld)); } else s._add(o.geometry, o.matrixWorld); }); return s._widen();
  }
  _add(geo, m) {
    const P = geo.attributes.position, I = geo.index, n = I ? I.count : P.count, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), at = (v, i) => v.fromBufferAttribute(P, I ? I.getX(i) : i).applyMatrix4(m), raw = this.raw;
    for (let t = 0; t + 2 < n; t += 3) {
      at(a, t); at(b, t + 1); at(c, t + 2); if (Math.min(a.y, b.y, c.y) > TOP || Math.max(a.y, b.y, c.y) < 0.3 || Math.min(Math.hypot(a.x, a.z), Math.hypot(b.x, b.z), Math.hypot(c.x, c.z)) > HALF * 1.4) continue;
      const s = Math.min(40, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL * 0.9)))); // sample big flat faces as finely as the grid
      for (let u = 0; u <= s; u++) for (let v = 0; v <= s - u; v++) {
        const p = u / s, q = v / s, r = 1 - p - q, y = a.y * p + b.y * q + c.y * r; if (y > TOP) continue; const i = Math.floor((a.x * p + b.x * q + c.x * r + HALF) / CELL), j = Math.floor((a.z * p + b.z * q + c.z * r + HALF) / CELL);
        if (i >= 0 && j >= 0 && i < N && j < N && y > raw[j * N + i]) raw[j * N + i] = y;
      }
    }
  }
  /** A second map with every stone grown by GAP. */
  _widen() {
    const w = (this.wide = new Float32Array(N * N)), k = Math.ceil(GAP / CELL), near = []; for (let y = -k; y <= k; y++) for (let x = -k; x <= k; x++) if (Math.hypot(x, y) * CELL <= GAP + CELL * 0.5) near.push([x, y]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const h = this.raw[j * N + i]; if (h > 0) for (const [x, y] of near) { const p = i + x, q = j + y; if (p >= 0 && q >= 0 && p < N && q < N && w[q * N + p] < h) w[q * N + p] = h; } }
    return this;
  }
  height(x, z, map = this.wide) { const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL); return i >= 0 && j >= 0 && i < N && j < N ? map[j * N + i] : 0; }
  /** Free level distance along a ray that climbs `rise` metres per metre. The first metres next to the start may already touch a stone. */
  free(ox, oy, oz, dx, dz, max, rise = 0, from = 0.3) { for (let t = from; t <= max; t += 0.12) if (this.height(ox + dx * t, oz + dz * t) > oy + rise * t - 0.1) return Math.max(0, t - 0.12); return max; }
  /** Distance along a ray in space to the first stone, or max. */
  ray(o, d, from, max) { for (let t = from; t < max; t += 0.12) if (this.height(o.x + d.x * t, o.z + d.z * t, this.raw) > o.y + d.y * t) return t; return max; }
  /** Is there a clear line between two points? */
  sees(ax, ay, az, bx, by, bz) { const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.14); for (let i = 1; i < n; i++) { const k = i / n; if (this.height(ax + (bx - ax) * k, az + (bz - az) * k, this.raw) > ay + (by - ay) * k) return false; } return true; }
}
