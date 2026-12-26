// Slots of an instanced effect that is animated entirely in its vertex shader: an event writes one slot, nothing is touched after that.
import * as THREE from 'three';

export class Pool {
  /** names: the per-instance vec4 attributes of the geometry. */
  constructor(geometry, names, max) {
    this.geometry = geometry; this.max = max; this.now = 0; this.count = 0; this.end = new Float64Array(max); this.warm = 4; geometry.instanceCount = 0;
    this.a = names.map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); geometry.setAttribute(n, a); return a; });
  }
  /** Reserve a slot for `life` seconds. Always the first free one, so that what is emitted later is also drawn later; if all are busy, the one that ends first. */
  take(life) {
    const e = this.end; let i = 0; while (i < this.count && e[i] > this.now) i++;
    if (i === this.max) { i = 0; for (let j = 1; j < this.max; j++) if (e[j] < e[i]) i = j; }
    e[i] = this.now + life; if (i >= this.count) this.geometry.instanceCount = this.count = i + 1; return i;
  }
  set(slot, attribute, x, y, z, w) { const a = this.a[attribute], b = a.array, k = slot * 4; b[k] = x; b[k + 1] = y; b[k + 2] = z; b[k + 3] = w; a.needsUpdate = true; }
  /** Returns whether there is anything to draw. */
  update(dt) {
    this.now += dt; while (this.count > 0 && this.end[this.count - 1] <= this.now) this.count--;
    if (!this.count && this.now > 1000) this.now = 0; // the shader's clock is a 32 bit float
    this.geometry.instanceCount = this.warm > 0 ? Math.max(1, this.count) : this.count; if (this.warm > 0) this.warm--; // one empty slot in the first frames, so that nothing has to be compiled during play
    return this.geometry.instanceCount > 0;
  }
  clear() { this.count = this.geometry.instanceCount = 0; }
}
