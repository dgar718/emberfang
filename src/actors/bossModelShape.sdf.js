// Anatomy of the beast in rest-pose model space (metres, feet on y = 0, facing -Z). Runs in workers: must not import three.
// The body is a list of muscles. Each muscle belongs to a bone, so the same list gives the surface and the skin weights.
import { smin, smax, len3, ellipsoid, capsule, noise3, sstep } from '../lib/sdf.js';

const { abs, max, min, sqrt, exp } = Math;
export const norm = (v) => { const l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// Ellipsoid: c centre, r radii along (side, axis, across). axis = direction of the muscle. s = softness of its skin weight.
const E = (bone, c, r, k = 0.2, axis = [0, 1, 0], s) => { const Y = norm(axis), X = norm(cross(abs(Y[0]) > 0.9 ? [0, 1, 0] : Y, abs(Y[0]) > 0.9 ? Y : [0, 0, 1])), Z = cross(X, Y); return { t: 0, bone, C: c, r, k, X, Y, Z, R: max(...r), pair: bone.endsWith('*') || c[0] > 0.02, s: s ?? 0.16 }; };
// Tapered capsule from a (radius r1) to b (radius r2)
const C = (bone, a, b, r1, r2, k = 0.14, s) => ({ t: 1, bone, a, b, r1, r2, k, C: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], R: len3(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + max(r1, r2), pair: bone.endsWith('*') || a[0] > 0.02, s: s ?? 0.12 });

const primDist = (p, x, y, z) => {
  if (p.t) return capsule(x, y, z, p.a[0], p.a[1], p.a[2], p.b[0], p.b[1], p.b[2], p.r1, p.r2);
  const dx = x - p.C[0], dy = y - p.C[1], dz = z - p.C[2], X = p.X, Y = p.Y, Z = p.Z;
  return ellipsoid(dx * X[0] + dy * X[1] + dz * X[2], dx * Y[0] + dy * Y[1] + dz * Y[2], dx * Z[0] + dy * Z[1] + dz * Z[2], 0, 0, 0, p.r[0], p.r[1], p.r[2]);
};
/** Smooth union of a muscle list. Paired muscles are mirrored at x = 0. */
function field(prims) {
  return (x, y, z) => {
    const ax = abs(x); let d = 1e3;
    for (let i = 0; i < prims.length; i++) {
      const p = prims[i], px = p.pair ? ax : x, c = p.C, dx = px - c[0], dy = y - c[1], dz = z - c[2]; if (sqrt(dx * dx + dy * dy + dz * dz) - p.R > d + p.k) continue;
      d = smin(d, primDist(p, px, y, z), p.k);
    }
    return d;
  };
}
/** Skin weights from the nearest muscles: fills idx[4], w[4] (sorted, normalised). bone = { name: index } */
export function skinner(prims, bone) {
  const acc = new Float64Array(64), ds = new Float64Array(prims.length);
  return (x, y, z, idx, w) => {
    const ax = abs(x), side = x < 0 ? 'L' : 'R'; let m = 1e9; acc.fill(0);
    for (let i = 0; i < prims.length; i++) { ds[i] = primDist(prims[i], prims[i].pair ? ax : x, y, z); if (ds[i] < m) m = ds[i]; }
    for (let i = 0; i < prims.length; i++) { const p = prims[i], e = (ds[i] - m) / p.s; if (e < 6) acc[bone[p.bone.endsWith('*') ? p.bone.slice(0, -1) + side : p.bone]] += exp(-e); }
    let sum = 0; for (let k = 0; k < 4; k++) { let b = 0, bv = 0; for (let i = 0; i < 64; i++) if (acc[i] > bv) { bv = acc[i]; b = i; } idx[k] = bv > 1e-3 ? b : 0; w[k] = bv > 1e-3 ? bv : 0; acc[b] = 0; sum += w[k]; }
    for (let k = 0; k < 4; k++) w[k] /= sum || 1;
  };
}

export const CORE = [0, 2.0, -1.95], CORE_N = norm([0, -0.24, -1]);

// ---------------------------------------------------------------- body: torso, neck and legs down to the wrists
export const BODY = [
  // trunk: deep chest with a keel, tucked waist, strong rump
  E('chest', [0, 2.28, -0.72], [1.0, 1.0, 1.25], 0.2, [0, 1, 0], 0.24), E('chest', [0, 1.72, -0.98], [0.46, 0.66, 0.92], 0.4, [0, 1, 0.12], 0.24), E('spine2', [0, 2.44, 0.45], [0.62, 0.62, 1.15], 0.3, [0, 1, 0], 0.24),
  E('spine1', [0, 2.58, 1.35], [0.43, 0.43, 1.0], 0.3, [0, 1, 0], 0.24), E('hips', [0, 2.54, 2.3], [0.58, 0.53, 0.95], 0.3, [0, 1, 0], 0.24),
  E('chest', [0, 3.0, -0.9], [0.5, 0.48, 1.0], 0.3, [0, 1, 0], 0.24), C('spine2', [0, 3.04, 0.0], [0, 2.96, 0.9], 0.24, 0.2, 0.3, 0.24), C('spine1', [0, 2.96, 0.9], [0, 2.95, 1.8], 0.2, 0.22, 0.3, 0.24), C('hips', [0, 2.95, 1.8], [0, 2.82, 2.9], 0.22, 0.24, 0.3, 0.24),
  // neck: long, thick, carried low, its front end follows the skull
  C('chest', [0, 2.8, -1.2], [0, 2.86, -1.75], 0.7, 0.64, 0.3, 0.2), C('neck', [0, 2.88, -1.85], [0, 2.95, -2.5], 0.61, 0.5, 0.2, 0.2), C('neck', [0, 2.52, -1.75], [0, 2.68, -2.55], 0.4, 0.34, 0.25, 0.2), E('head', [0, 2.93, -2.8], [0.44, 0.44, 0.3], 0.2, [0, 1, 0], 0.16),
  // shoulders stand out like two boulders, forelegs like pillars
  E('chest', [0.76, 3.02, -0.8], [0.42, 0.44, 0.62], 0.22), E('chest', [0.5, 1.98, -1.4], [0.44, 0.5, 0.46], 0.18),
  E('armf*', [1.06, 2.6, -1.1], [0.5, 0.72, 0.62], 0.16, [0.06, 1, 0.12]), C('armf*', [1.04, 2.3, -1.14], [1.1, 1.62, -0.94], 0.42, 0.32, 0.14), C('armf*', [1.04, 2.5, -0.68], [1.12, 1.74, -0.58], 0.38, 0.23, 0.14),
  C('foref*', [1.1, 1.56, -0.84], [1.1, 0.98, -1.0], 0.36, 0.31, 0.1), E('foref*', [1.18, 1.3, -0.84], [0.33, 0.46, 0.4], 0.12, [0, 1, 0.25]), C('foref*', [1.1, 0.98, -1.0], [1.1, 0.54, -1.17], 0.31, 0.265, 0.12),
  // rump and hind legs
  E('hips', [0.4, 2.6, 2.5], [0.4, 0.46, 0.72], 0.24), E('thighb*', [0.76, 2.05, 2.06], [0.37, 0.84, 0.55], 0.18, [0.12, 1, 0.5]), C('thighb*', [0.7, 2.3, 2.66], [0.88, 1.52, 2.1], 0.4, 0.24, 0.18),
  C('shinb*', [0.9, 1.42, 1.72], [0.88, 1.2, 2.05], 0.3, 0.28, 0.12), C('shinb*', [0.88, 1.2, 2.05], [0.86, 0.8, 2.78], 0.27, 0.17, 0.12), C('hockb*', [0.85, 0.84, 2.9], [0.85, 0.45, 2.68], 0.185, 0.185, 0.1),
  C('tail0', [0, 2.52, 2.9], [0, 2.5, 3.65], 0.44, 0.33, 0.3, 0.14), C('tail1', [0, 2.5, 3.65], [0, 2.5, 3.9], 0.33, 0.31, 0.1, 0.14),
];
const bodyField = field(BODY), rough = (x, y, z) => 0.016 * noise3(x * 2.6 + 4.2, y * 2.6, z * 2.6);
export const BODY_BOX = { lo: [-1.8, 0.2, -3.2], hi: [1.8, 3.75, 4.0] };
/** Core outline in its own plane: 1 on the edge of the gem (0.77 x 1.0 m, long points at the top and bottom, short sides). */
export const hexa = (u, v) => { u = abs(u); return max(u * 1.922 + v * 2, u * 2.716 - v * 0.35, u * 1.855 - v * 2); };
/** Coordinates in the plane of the core: across, up, out. */
export const coreUV = (x, y, z) => { const a = y - CORE[1], b = z - CORE[2]; return [x, a * -CORE_N[2] + b * CORE_N[1], a * CORE_N[1] + b * CORE_N[2]]; };
/** The chest has a shallow bowl for the core, and the throat above it is cut away, so that the upper point of the gem shows. */
export function bodySDF(x, y, z) {
  let d = bodyField(x, y, z); if (d > 0.4 || d < -0.5) return d; d += rough(x, y, z);
  if (abs(x) < 0.8 && abs(y - CORE[1]) < 0.9 && abs(z + 2.2) < 0.95) { const [u, v, n] = coreUV(x, y, z), q = sqrt((u / 0.45) ** 2 + (v / 0.57) ** 2 + ((n + 0.01) / 0.1) ** 2); d = smax(d, (1 - q) * 0.1, 0.04); d = smax(d, min((1.12 + 0.55 * max(0, n) - hexa(u, v)) / 2.3, n + 0.01), 0.05); }
  return d;
}

// ---------------------------------------------------------------- paws, modelled at x = 0 and moved to their legs
const TOES = [[-53, 0.86], [-26, 0.98], [1, 1.04], [28, 0.98], [56, 0.84]];   // fan angle, length
/** Toe skeleton: base, knuckle, end, root and tip of the claw. z0 = heel of the fan, s = size */
export const toe = (i, z0, s) => { const [a, l] = TOES[i], t = (a * Math.PI) / 180, X = Math.sin(t), Z = -Math.cos(t), at = (r, y) => [X * r * s * l, y * s, z0 + Z * r * s * l]; return { o: at(0.02, 0.36), a: at(0.3, 0.29), b: at(0.55, 0.35), c: at(0.735, 0.15), claw: at(0.735, 0.205), tip: at(1.0, -0.005), dir: [X, 0, Z], s, l }; };
export function pawSDF(front) {
  const s = front ? 1.08 : 0.9, z0 = front ? -1.34 : 2.56, T = TOES.map((_, i) => toe(i, z0, s));
  return (x, y, z) => {
    // the front paw hangs in a ball joint inside the cuff, so it can turn freely; the hind paw moves with its hock
    let d = front ? len3(x, y - 0.47, z + 1.19) - 0.285 : capsule(x, y, z, 0, 0.6, 2.77, 0, 0.32, 2.6, 0.19, 0.23); d = smin(d, ellipsoid(x, y, z, 0, 0.23 * s, z0 - 0.15 * s, 0.37 * s, 0.23 * s, 0.4 * s), 0.14);
    for (const t of T) { let q = capsule(x, y, z, ...t.o, ...t.b, 0.05 * s, 0.07 * s); q = smin(q, capsule(x, y, z, ...t.a, ...t.b, 0.07 * s, 0.09 * s), 0.04); q = smin(q, capsule(x, y, z, ...t.b, ...t.c, 0.097 * s, 0.088 * s), 0.025); d = smin(d, q, 0.025); }
    return max(d + 0.004 * noise3(x * 7, y * 7, z * 7), -y);
  };
}
export const pawBox = (front) => { const s = front ? 1.08 : 0.9, z0 = front ? -1.34 : 2.56; return { lo: [-0.92 * s, -0.04, z0 - 0.98 * s], hi: [0.92 * s, front ? 0.8 : 0.82, z0 + 0.5 * s], s, z0 }; };

// ---------------------------------------------------------------- head: a chiselled wedge. Convex blocks give the flat planes; the brow is a thick plate (see the worker)
export const HEAD_BOX = { lo: [-0.64, 2.38, -4.3], hi: [0.64, 3.56, -2.62] }, JAW_BOX = { lo: [-0.42, 2.28, -4.18], hi: [0.42, 2.8, -2.92] }, HEAD_SCALE = [1.08, 1.03, 0.96, 0.84], HEAD_C = [0, 2.74, -3.05];
/** Convex block cut by planes [normal, point]; k rounds the edges. Only the right half is described (a = |x|). */
const hull = (k, ...pl) => { const L = pl.map(([n, p]) => { const q = norm(n); return [q[0], q[1], q[2], dot(q, p)]; }); return (a, y, z) => { let d = -1e3; for (const p of L) d = smax(d, p[0] * a + p[1] * y + p[2] * z - p[3], k); return d; }; };
const skull = hull(0.08, [[0, 0.905, -0.425], [0, 3.45, -3.05]], [[0.5, 0.8, -0.33], [0.13, 3.42, -3.05]], [[0.955, 0.1, -0.28], [0.43, 3.0, -3.1]], [[0.8, -0.55, -0.2], [0.42, 2.85, -3.1]], [[0, 0.1, 1], [0, 3.1, -2.78]], [[0, 0.72, 0.69], [0, 3.4, -2.93]], [[0, 0, -1], [0, 3, -3.95]], [[0, -1, 0], [0, 2.6, -3]]);
const muzzle = hull(0.05, [[0, 0.87, -0.49], [0, 2.9, -4.1]], [[0.6, 0.7, -0.39], [0.12, 2.88, -4.05]], [[0.96, 0.04, -0.28], [0.178, 2.78, -3.95]], [[0, -0.22, -0.98], [0, 2.78, -4.12]], [[0.68, -0.08, -0.73], [0.135, 2.78, -4.05]], [[0, 0, 1], [0, 2.9, -3.3]], [[0, -1, 0], [0, 2.6, -3.9]]);
const cheek = hull(0.04, [[0.35, 0.9, -0.25], [0.33, 2.965, -3.5]], [[0.86, 0.42, -0.28], [0.44, 2.95, -3.15]], [[0.8, -0.55, -0.25], [0.46, 2.85, -3.1]], [[0.7, 0.1, -0.7], [0.32, 2.85, -3.5]], [[0.25, 0, 0.97], [0.4, 2.85, -2.82]], [[0.2, -0.97, 0], [0.35, 2.6, -3.05]], [[-1, 0, 0], [0, 2.8, -3.2]]);
const jaw = hull(0.035, [[0.97, -0.1, -0.17], [0.172, 2.57, -3.9]], [[0, -0.985, -0.12], [0, 2.475, -3.95]], [[0.62, -0.76, -0.18], [0.158, 2.505, -3.85]], [[0, -0.42, -0.9], [0, 2.57, -4.05]], [[0.7, -0.25, -0.68], [0.13, 2.57, -3.98]], [[0, 0, 1], [0, 2.5, -2.97]]);
// nose: a flat shield, wide above and narrow below, not a button
const nose = hull(0.014, [[0, 0.82, -0.57], [0, 2.9, -4.12]], [[0, 0.12, -0.99], [0, 2.85, -4.165]], [[0.72, -0.66, -0.2], [0.108, 2.862, -4.1]], [[0.86, 0.4, -0.3], [0.112, 2.875, -4.08]], [[0, -0.86, -0.5], [0, 2.782, -4.15]], [[0, 0, 1], [0, 2.85, -3.95]]);
/** Brow line: from beside the nose bridge (0.1, 2.985, -3.88) up and back to the outer tip (0.45, 3.235, -3.36). brow() > 0 above it. */
export const brow = (a, y, z) => -0.349 * (a - 0.1) + 0.914 * (y - 2.985) - 0.205 * (z + 3.88);
/** Outline of the eye socket (negative inside), a slanted almond that stops just under the brow line */
export const socket = (a, y, z) => max((len3((a - 0.245) / 0.15, (y - 2.985 - (a - 0.245) * 0.5) / 0.072, 0) - 1) * 0.072, brow(a, y, z) + 0.032);
/** Ridge line of the face, nose to crest */
export const ridge = (z) => (z < -3.8 ? 2.9 + 0.563 * (z + 4.1) : 3.069 + 0.47 * (z + 3.8));
/** Lip line: height of the mouth split for a given z */
export const lip = (z) => 2.674 + 0.072 * sstep(-3.98, -3.55, z);
/** Insides of the upper and lower mouth: 1 on their outline. Used for the cut and for the glowing plate. */
export const palate = (x, y, z, m = 0) => len3(x / (0.2 + m), (y - 2.62) / (0.165 + m), (z + 3.58) / (0.48 + m)), throat = (x, y, z, m = 0) => len3(x / (0.16 + m), (y - 2.675) / (0.125 + m), (z + 3.5) / (0.43 + m));
export function headSDF(x, y, z) {
  const a = abs(x); let d = smin(skull(a, y, z), muzzle(a, y, z), 0.1); d = smin(d, cheek(a, y, z), 0.09);
  d = smin(d, ellipsoid(a, y, z, 0.095, 2.74, -3.97, 0.082, 0.06, 0.12), 0.06);                                   // lip pads
  d = smin(d, nose(a, y, z), 0.02);
  if (a > 0.05 && z < -3.3 && z > -4.05) d = smax(d, -smax(socket(a, y, z), -0.045 - d, 0.02), 0.03);         // eye sockets: a recess of even depth
  d = smax(d, -(palate(a, y, z) - 1) * 0.2, 0.025); d = smax(d, lip(z) - max(0, z + 3.32) * 1.35 - y, 0.02);   // the lip line drops behind the corner of the mouth
  if (abs(d) < 0.08 && z < -3.5 && a > 0.1) d += 0.014 * Math.sin((y * 0.8 - z * 0.55) * 44) * max(0, 1 - abs(y - 2.83) / 0.13) * min(1, (a - 0.1) / 0.07) * max(0, 1 - abs(z + 3.72) / 0.2);   // snarl folds
  return d + 0.003 * noise3(x * 9, y * 9, z * 9);
}
export function jawSDF(x, y, z) {
  const a = abs(x), t = max(0, min(1, (z + 3.4) / 0.35)); let d = smax(jaw(a, y, z), y - (lip(z) - 0.012 - 0.1 * t), 0.02); d = smax(d, -(throat(a, y, z) - 1) * 0.16, 0.025);
  return min(d, ellipsoid(a, y, z, 0, 2.565 - 0.12 * max(0, -3.7 - z), -3.58, 0.098, 0.05, 0.34)) + 0.003 * noise3(x * 9, y * 9, z * 9);   // with the tongue
}
