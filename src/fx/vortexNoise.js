// Small baked helpers of the vortex: a blue-noise tile for dithering volume samples (its error reads as fine grain, not as a pattern).
import * as THREE from 'three';
import { rng } from '../lib/util.js';

/** Repeating n x n blue noise: white noise that is high-passed and re-ranked a few times. */
export function blueNoise(ctx, n = 64) {
  if (ctx.assets.vortexBlue) return ctx.assets.vortexBlue;
  const N = n * n, r = rng(11), idx = Uint16Array.from({ length: N }, (_, i) => i), K = [], b = new Float32Array(N); let v = Float32Array.from({ length: N }, () => r()), sum = 0;
  for (let y = -3; y <= 3; y++) for (let x = -3; x <= 3; x++) { const w = Math.exp(-(x * x + y * y) / 3.4); K.push([x, y, w]); sum += w; }
  for (let it = 0; it < 12; it++) {
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { let s = 0; for (const [i, j, w] of K) s += w * v[((y + j + n) % n) * n + ((x + i + n) % n)]; b[y * n + x] = v[y * n + x] - s / sum; }
    idx.sort((p, q) => b[p] - b[q]); for (let i = 0; i < N; i++) v[idx[i]] = (i + 0.5) / N;
  }
  const t = new THREE.DataTexture(Uint8Array.from(v, (x) => Math.floor(x * 256)), n, n, THREE.RedFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return (ctx.assets.vortexBlue = t);
}
