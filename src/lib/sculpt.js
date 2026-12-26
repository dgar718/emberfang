// Main-thread side of the SDF sculptor: a small worker pool returning THREE.BufferGeometry.
import * as THREE from 'three';

const N = Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2));
let pool = null, seq = 0, next = 0; const jobs = new Map();

function start() {
  pool = Array.from({ length: N }, () => {
    const w = new Worker(new URL('./sdfWorker.js', import.meta.url), { type: 'module' });
    w.onmessage = ({ data }) => { const j = jobs.get(data.id); jobs.delete(data.id); data.error ? j.no(new Error('sculpt: ' + data.error)) : j.ok(data.r); };
    w.onerror = (e) => { for (const [k, j] of jobs) { j.no(new Error('sculpt worker: ' + (e.message || 'a part of the game did not arrive'))); jobs.delete(k); } };
    return w;
  });
}
/** Free the workers once loading is finished. */
export function endSculpting() { if (pool) pool.forEach((w) => w.terminate()); pool = null; }

export function toGeometry(r) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(r.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(r.normal, 3));
  if (r.ao) g.setAttribute('ao', new THREE.BufferAttribute(r.ao, 1));
  for (const k in r.attributes) g.setAttribute(k, new THREE.BufferAttribute(r.attributes[k].array, r.attributes[k].size));
  g.setIndex(new THREE.BufferAttribute(r.index, 1));
  return g;
}

/**
 * Sculpt off-thread:  await sculpt(new URL('./thing.sdf.js', import.meta.url), 'build', params)
 * The module's function must return a spec for meshSDF (see sdf.js) and must not import 'three'.
 */
export function sculpt(url, name = 'build', params = {}) {
  if (!pool) start();
  return new Promise((ok, no) => { const id = ++seq; jobs.set(id, { ok: (r) => ok(toGeometry(r)), no }); pool[next++ % N].postMessage({ id, url: String(url), name, params }); });
}
