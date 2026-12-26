// The misty valley all round the arena: wooded cliffs, hills, rock spires, a thin waterfall and pale mountains.
// One mesh for all rock, one instanced mesh for all trees. The part seen in the opening shot is laid out in pixels of that frame.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { matSet } from './materials.js';
import { AIR, airUniforms } from './backdropAir.js';
import { SUN_VISIBLE } from './backdropSky.js';
import { fromOpening } from './backdropRing.js';
import { bakeTrees, TREE as K } from './backdropTrees.js';
import { rng, lerp, clamp, sat, smooth, TAU } from '../lib/util.js';
import { noise3, fbm3 } from '../lib/sdf.js';

const F = 360 / Math.tan((LAYOUT.camera.fov / 2) * Math.PI / 180), V = THREE.Vector3, _p = new V(), _q = new V();

// Opening shot: x from, x to, y of the tree tops, distance, size of a tree picture in pixels, steepness 0 hill .. 1 cliff, depth/width, kinds of trees
const MIX = { crowns: [K.umbrella, K.wide, K.canopyB, K.canopyA, K.round, K.canopyA, K.wide], forest: [K.canopyA, K.canopyB, K.wide, K.round, K.umbrella, K.wide], tall: [K.umbrella, K.wide, K.layered, K.canopyB], far: [K.canopyA, K.canopyB, K.canopyA, K.round], palms: [K.palms, K.canopyA, K.wide] };
const OPEN = [
  [418, 552, 172, 66, 50, 0.95, 0.5, 'crowns'], [540, 684, 160, 67, 42, 1, 0.45, 'crowns'], [660, 762, 180, 63, 38, 1, 0.45, 'crowns'], [470, 556, 208, 56, 46, 0.8, 0.6, 'tall'], [536, 606, 262, 55.5, 26, 1, 0.8, 'forest'],
  [772, 838, 210, 57, 42, 1, 0.8, 'crowns'], [622, 712, 141, 86, 34, 1, 0.7, 'forest'], [682, 738, 151, 84, 30, 1, 0.6, 'forest'], [718, 757, 167, 82, 26, 1, 0.7, 'forest'], [744, 796, 186, 92, 28, 1, 0.5, 'forest'], [776, 846, 160, 82, 34, 1, 0.8, 'crowns'], [818, 900, 148, 87, 36, 1, 0.7, 'forest'], [872, 985, 148, 90, 38, 0.95, 0.8, 'crowns'],
  [856, 990, 204, 64, 48, 0.85, 0.6, 'crowns'], [972, 1110, 92, 74, 64, 0.6, 0.6, 'tall'], [1080, 1230, 84, 80, 60, 0.6, 0.7, 'forest'],
  [684, 806, 108, 168, 14, 0.5, 0.6, 'far'], [720, 764, 96, 174, 12, 0.7, 0.8, 'far'], [776, 880, 122, 176, 13, 0.35, 0.7, 'far'], [820, 960, 139, 185, 15, 0.35, 0.7, 'far'], [900, 1050, 126, 205, 22, 0.3, 0.7, 'far'],
  [482, 590, 148, 112, 40, 0.5, 0.7, 'tall'], [398, 520, 112, 150, 28, 0.35, 0.8, 'far'], [360, 470, 88, 175, 24, 0.3, 0.8, 'far'], [500, 610, 134, 160, 24, 0.35, 0.7, 'far'], [250, 400, 70, 190, 24, 0.3, 0.8, 'far'],
];
// rock columns: x, y of the tip, y of the foot, width in pixels, distance
const SPIRES = [[553.5, 88, 152, 17, 190], [568, 104, 152, 15, 188], [561, 118, 150, 14, 186], [520, 108, 146, 9, 225], [527, 118, 146, 8, 222], [509, 122, 146, 7, 230], [763.5, 78, 142, 9, 236], [770, 72, 142, 9.5, 240], [777.5, 99, 142, 9, 232], [784, 92, 142, 7, 238], [788.5, 94, 142, 6, 236], [793.5, 105, 142, 6, 234], [813, 123, 150, 8, 226], [819, 128, 150, 7, 226], [913, 112, 170, 17, 178], [922, 116, 170, 15, 180], [904, 124, 170, 12, 176], [948, 118, 160, 12, 260], [957, 126, 160, 12, 262], [592, 158, 196, 9, 104], [601, 163, 196, 11, 104]];

export function createValley(ctx) {
  const R = rng(2024), G = { p: [], n: [], m: [], i: [] }, trees = [];
  const tree = (x, y, z, s, cell, tone = 0, shade = 1) => trees.push([x, y, z, s, cell, R() < 0.5 ? -1 : 1, tone, shade, x * x + z * z]);
  const emit = (P, nu, nv, mat, flip) => { // grid of points -> mesh part with smooth normals. mat(i, j) -> [kind, openness, tone, green]
    const b = G.p.length / 3, N = new Float32Array(P.length), idx = []; for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) { const a = j * nu + i, c = a + nu; flip ? idx.push(a, c, a + 1, a + 1, c, c + 1) : idx.push(a, a + 1, c, a + 1, c + 1, c); }
    for (let t = 0; t < idx.length; t += 3) { const a = idx[t] * 3, c = idx[t + 1] * 3, d = idx[t + 2] * 3, ux = P[c] - P[a], uy = P[c + 1] - P[a + 1], uz = P[c + 2] - P[a + 2], vx = P[d] - P[a], vy = P[d + 1] - P[a + 1], vz = P[d + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const v of [a, c, d]) { N[v] += x; N[v + 1] += y; N[v + 2] += z; } }
    for (let j = 0, o = 0; j < nv; j++) for (let i = 0; i < nu; i++, o += 3) { const l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1; G.p.push(P[o], P[o + 1], P[o + 2]); G.n.push(N[o] / l, N[o + 1] / l, N[o + 2] / l); G.m.push(...mat(i, j)); } for (const k of idx) G.i.push(k + b);
  };

  /** One wooded rock massif. (x, z) centre, a/b half width and depth, top = height of the rock, s = tree size in metres. */
  const massif = (x, z, a, b, top, s, cliff, kinds, { base = -5, density = 1, shade = 1 } = {}) => {
    const l = Math.hypot(x, z), fx = -x / l, fz = -z / l, rx = fz, rz = -fx, sd = R() * 90, H = top - base, D = l;
    // outline and profile: t runs from the foot (0) over the rim (about 0.55) to the middle of the top (1)
    const RHO = [1.16, 1.04, 0.99, 0.95, 0.90, 0.80, 0.62, 0.38, 0], HC = [0, 0.30, 0.62, 0.83, 0.92, 0.965, 0.99, 1.0, 1.01], HS = [0, 0.12, 0.28, 0.44, 0.58, 0.72, 0.86, 0.97, 1.0], nr = RHO.length;
    const surf = (th, t, out) => { const k = clamp(t, 0, 1) * (nr - 1), i = Math.min(nr - 2, Math.floor(k)), f = k - i, yh = lerp(lerp(HS[i], HS[i + 1], f), lerp(HC[i], HC[i + 1], f), cliff), c = Math.cos(th), sn = Math.sin(th); let rho = lerp(RHO[i], RHO[i + 1], f) * (cliff < 0.6 ? lerp(1.25, 1, cliff / 0.6 * t) : 1);
      const wall = sat(1 - Math.abs(t - 0.32) * 2.4), o = 1 + 0.24 * noise3(c * 1.7 + sd, sn * 1.7, 0) + 0.10 * noise3(c * 4.7 + sd, sn * 4.7, yh * 1.3) + wall * 0.075 * noise3(c * 15 + sd, sn * 15, yh * 2.2); rho *= o; const wob = 1 + 0.07 * noise3(c * 1.9 + sd + 40, sn * 1.9, rho * 1.5) * sat(t * 2.4);
      return out.set(x + rx * c * a * rho + fx * sn * b * rho, base + H * yh * wob, z + rz * c * a * rho + fz * sn * b * rho); };
    const px = (a / D) * F, nu = clamp(Math.round(px / 5) + 9, 13, 34), P = [], T0 = -0.55, T1 = Math.PI + 0.55, tr = [0, 0.14, 0.27, 0.40, 0.52, 0.64, 0.80, 1]; for (const t of tr) for (let i = 0; i < nu; i++) { surf(lerp(T0, T1, i / (nu - 1)), t, _p); P.push(_p.x, _p.y, _p.z); }
    const tone = R.range(-0.12, 0.12); emit(P, nu, tr.length, (i, j) => [0, 0.35 + 0.65 * smooth(0, 0.5, tr[j]), tone, smooth(0.36, 0.58, tr[j])], false);
    // trees: a dense fringe along the rim, more over the top and, on gentle hills, down the slope
    const arc = Math.PI * (a + b) * 0.5, n = (k) => Math.max(1, Math.round(k * density)), put = (th, t, sc, sink, kd) => { surf(th, t, _p); tree(_p.x, _p.y - s * sc * sink, _p.z, s * sc, kd ?? R.pick(MIX[kinds]), R.range(-0.5, 0.5) + tone, shade * lerp(0.75, 1, smooth(0.35, 0.8, t))); };
    for (let i = 0, m = n(arc / (s * 0.40)); i < m; i++) put(lerp(-0.25, Math.PI + 0.25, (i + R()) / m), R.range(0.50, 0.66), R.range(0.75, 1.1), R.range(0.12, 0.26));
    for (let i = 0, m = n((a * b * 1.5) / (s * s * 0.42)); i < m; i++) put(R.range(-0.4, Math.PI + 0.4), R.range(0.62, 1), R.range(0.8, 1.2), R.range(0.06, 0.2));
    for (let i = 0, m = n(((1 - cliff) * arc * H * 0.8) / (s * s * 0.30)); i < m; i++) put(R.range(-0.1, Math.PI + 0.1), R.range(0.10, 0.52), R.range(0.75, 1.1), R.range(0.15, 0.3));
    for (let i = 0, m = n((cliff * arc) / (s * 0.60)); i < m; i++) { const th = R.range(-0.05, Math.PI + 0.05); surf(th, R.range(0.36, 0.55), _p); const q = s * R.range(0.8, 1.6); tree(_p.x + fx * 0.05 * s, _p.y - q * 0.72, _p.z + fz * 0.05 * s, q, K.drape, R.range(-0.4, 0.3), shade * 0.8); }
    for (let i = 0, m = n((cliff * arc * H) / (s * s * 3.4)); i < m; i++) put(R.range(0, Math.PI), R.range(0.03, 0.42), R.range(0.40, 0.90), 0.3, R.pick([K.canopyA, K.wide, K.round, K.umbrella]));
    // gardens that hang from ledges all over the wall
    for (let i = 0, m = n((cliff * arc * H) / (s * s * 1.1)); i < m; i++) { const th = R.range(0, Math.PI); surf(th, R.range(0.08, 0.40), _p); const q = s * R.range(0.5, 1.3); tree(_p.x + fx * 0.04 * s, _p.y - q * 0.72, _p.z + fz * 0.04 * s, q, K.drape, R.range(-0.5, 0.1), shade * 0.55); }
  };
  // a rock needle: a few stout ribs round a core that narrows slowly and ends in a blunt, broken tip. Own random numbers, so the clip's spires keep their shape
  const Rc = rng(41), column = (x, y0, z, w, h, tone = 0, vary = 0.22, kind = 1, green = 0, tip = 0.74) => {
    const nu = 15, V0 = [0, 0.18, 0.38, 0.58, 0.76, 0.90, 0.975, 1], sd = Rc() * 60, tilt = Rc.range(-0.04, 0.04), P = [], ph = Rc() * TAU, cut = Rc() * TAU;
    for (const v of V0) for (let i = 0; i < nu; i++) { const a = (i / (nu - 1)) * TAU, rib = Math.abs(Math.sin(a * 2.5 + ph)), top = 1 - vary * sat(0.5 + 0.5 * Math.cos(a - cut)) ** 2, r = w * 0.5 * lerp(1.12, tip, v ** 1.3) * (0.80 + 0.28 * rib) * (1 + 0.20 * noise3(sd, v * 4, Math.cos(a) * 1.3 + 2)) * (v === 1 ? 0.40 : v > 0.93 ? 0.82 : 1); P.push(x + Math.cos(a) * r + tilt * v * h, y0 + h * v * lerp(1, top, v ** 3), z + Math.sin(a) * r); }
    emit(P, nu, V0.length, (i, j) => [kind, 0.45 + 0.55 * smooth(0, 0.6, V0[j]) * lerp(0.62, 1, Math.abs(Math.sin((i / (nu - 1)) * TAU * 2.5 + ph))), tone, green * V0[j]], true); };

  // --- the opening view
  for (const [x0, x1, yt, D, tp, cliff, depth, kinds] of OPEN) { const s = (tp / F) * D * 1.05; fromOpening((x0 + x1) / 2, yt, D, _q); const a = (((x1 - x0) / 2) / F) * D * 0.94; massif(_q.x, _q.z, a, a * depth, _q.y - s * 0.86, s, cliff, kinds, { base: D > 140 ? 0 : -5 }); }
  for (const [x, yt, yb, w, D] of SPIRES) { fromOpening(x, yb, D, _p); fromOpening(x, yt, D, _q); column(_q.x, _p.y - 6, _q.z, (w / F) * D * 1.15, _q.y - _p.y + 6, R.range(-0.1, 0.2)); }
  // a lone umbrella tree on a needle of rock in front of the right-hand cliffs
  for (const [x, y, D, h, k, t] of [[568, 206, 55, 74, K.umbrella, 0.2], [588, 215, 57, 62, K.umbrella, -0.2], [552, 218, 54, 66, K.umbrella, 0]]) { const s = (h / F) * D; fromOpening(x, y, D, _q); tree(_q.x, _q.y - 0.88 * s, _q.z, s, k, t, 1); }
  fromOpening(877, 178, 60, _q); tree(_q.x, _q.y - 5.6, _q.z, 5.8, K.umbrella, 0.1, 1); column(_q.x + 0.2, -6, _q.z - 0.4, 3.4, _q.y + 0.6, -0.1, 0.05, 0, 0.5); for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU, h = R.range(1.6, 3.4); tree(_q.x + 0.2 + Math.cos(a) * 1.0, _q.y - 5.8 - R.range(0, 4) - h * 0.7, _q.z - 0.4 + Math.sin(a) * 1.0, h, i % 3 ? K.drape : K.wide, R.range(-0.4, 0.1), 0.7); }; fromOpening(866, 200, 60, _q); tree(_q.x, _q.y - 3.8, _q.z, 4, K.layered, -0.2, 0.9);

  // --- the rest of the circle: near cliffs, then hills, then far heights. Azimuth measured at the arena centre, clockwise from north
  const polar = (az, r) => _q.set(Math.sin(az) * r, 0, -Math.cos(az) * r), free = (az, r, m) => { polar(az, r); const dx = _q.x - LAYOUT.camera.pos[0], dz = _q.z - LAYOUT.camera.pos[2], v = Math.atan2(dx, -dz); return v < -0.36 - m || v > 0.62 + m; };
  for (const [n, r0, r1, el0, el1, w0, w1, tp, c0, c1, kinds, m] of [[26, 62, 80, 7.5, 11.5, 12, 19, 58, 0.55, 1, 'forest', 0.03], [20, 100, 140, 9, 14, 20, 36, 38, 0.3, 0.9, 'forest', 0.05], [18, 170, 235, 9.5, 16, 40, 70, 26, 0.15, 0.6, 'far', 0.08]])
    for (let i = 0; i < n; i++) { const az = ((i + R.range(-0.35, 0.35)) / n) * TAU, r = R.range(r0, r1); if (!free(az, r, m)) continue; const a = R.range(w0, w1) * 0.5, s = (tp / F) * r * R.range(0.9, 1.2), el = R.range(el0, el1) * Math.PI / 180; polar(az, r); massif(_q.x, _q.z, a, a * R.range(0.5, 0.8), 1.5 + r * Math.tan(el) - s * 0.7, s, R.range(c0, c1), R() < 0.2 ? 'palms' : kinds, { base: r > 150 ? 0 : -3 }); }
  for (let c = 0; c < 9; c++) { const az = R.range(0.85, 5.75), r = R.range(150, 260), n = R.int(2, 5); if (!free(az, r, 0.1)) continue; for (let i = 0; i < n; i++) { polar(az + R.range(-0.035, 0.035), r + R.range(-8, 8)); const h = r * Math.tan(R.range(11, 19) * Math.PI / 180); column(_q.x, 4, _q.z, h * R.range(0.16, 0.24), h, R.range(-0.1, 0.2), 0.45, 1, 0, 0.42); } }
  // valley floor and two rings of pale mountains
  { const nu = 73, rr = [58, 90, 150, 330], P = []; for (const r of rr) for (let i = 0; i < nu; i++) { const a = (i / (nu - 1)) * TAU; P.push(Math.sin(a) * r, -5, -Math.cos(a) * r); } emit(P, nu, rr.length, () => [0, 0.6, 0, 1], false); }
  for (const [r, lo, hi, k, sd] of [[320, 3.5, 10.5, 5, 3.3], [430, 7, 14.5, 3.4, 8.1]]) { const nu = 241, P = []; for (const v of [0, 0.55, 1]) for (let i = 0; i < nu; i++) { const a = (i / (nu - 1)) * TAU, c = Math.cos(a) * k, s = Math.sin(a) * k, f = sat(0.5 + 1.1 * fbm3(c + sd, s, 1.7, 5)), h = r * Math.tan(lerp(lo, hi, f) * Math.PI / 180); const q = r + v * h * 0.7; P.push(Math.sin(a) * q, lerp(-4, h, v === 0.55 ? 0.5 : v), -Math.cos(a) * q); } emit(P, nu, 3, (i, j) => [3, 0.8 + 0.2 * j / 2, 0, 0.6], false); }
  // the thin waterfall below the ring: kind 2, tone = across, green = down
  { const P = [], nu = 5, nv = 9; for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const v = j / (nv - 1); fromOpening(lerp(759, 780, i / (nu - 1)) + 3 * Math.sin(v * 5), 183, 80, _p); P.push(_p.x, lerp(_p.y, -4, v), _p.z + 0.8 * Math.sqrt(v)); } emit(P, nu, nv, (i, j) => [2, 1, i / (nu - 1), j / (nv - 1)], true); }

  // --- rock mesh
  const g = new THREE.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s)); A('position', G.p, 3); A('normal', G.n, 3); A('aMat', G.m, 4); g.setIndex(G.i);
  const air = airUniforms(ctx), sunC = { value: new THREE.Color() }, amb = { value: new THREE.Color() }, rock = matSet(ctx, 'rock'), moss = matSet(ctx, 'moss'), U = { ...air, uSunC: sunC, uAmb: amb, uSunV: { value: SUN_VISIBLE } };
  const LIGHT = /* glsl */ `uniform vec3 uSunC, uAmb, uSunV, uSunDir; uniform float uTime;\nvec3 sky2(vec3 n){ return uAmb*(0.62 + 0.38*n.y)*mix(vec3(1.05, 1.0, 0.92), vec3(0.90, 1.0, 1.16), clamp(n.y*0.5 + 0.5, 0.0, 1.0)); }`;
  const rockMat = new THREE.ShaderMaterial({ uniforms: { ...U, tR: { value: rock.map }, tRN: { value: rock.normalMap }, tM: { value: moss.map } }, side: THREE.DoubleSide, alphaToCoverage: true,   // coverage: soft sides for the waterfall
    vertexShader: 'attribute vec4 aMat; varying vec3 vW, vN; varying vec4 vM; void main(){ vW = position; vN = normal; vM = aMat; gl_Position = projectionMatrix*viewMatrix*vec4(position, 1.0); }',
    fragmentShader: `precision highp float; varying vec3 vW, vN; varying vec4 vM; uniform sampler2D tR, tRN, tM; ${LIGHT}\n${AIR}
    void main(){ vec3 n = normalize(vN), c; float kind = floor(vM.x + 0.5), al = 1.0, k = abs(n.x) > abs(n.z) ? 1.0 : 0.0; vec2 q = k > 0.5 ? vW.zy : vW.xy; float mist = 1.0;
      if(kind > 1.5 && kind < 2.5){ float x = vM.z, v = vM.w; float s1 = texture(uNoise3D, vec3(x*0.42, v*0.30 - uTime*0.045, 0.2)).r, s2 = texture(uNoise3D, vec3(x*1.05, v*0.55 - uTime*0.075, 0.6)).r, w = smoothstep(0.30, 0.68, s1*0.6 + s2*0.4), side = min(x, 1.0 - x)*2.0; // strands of falling water, ragged at the sides, dissolving into the mist below
        al = clamp((side*1.15 + (s1 + s2 - 1.0)*1.3 - 0.22 - 0.35*v)*4.0, 0.0, 1.0)*(1.0 - smoothstep(0.22, 0.36, v)); if(al < 0.03) discard; c = mix(vec3(0.24, 0.31, 0.41), vec3(1.0, 1.06, 1.16), w); c = mix(c, uMistC*1.25, smoothstep(0.02, 0.27, v)); }
      else { // two samples per scale: coarse one pulled upright so cliffs read as columns and hanging roots
        vec3 r1 = texture2D(tR, q.yx*vec2(0.030, 0.085)).rgb, r2 = texture2D(tR, q*0.17).rgb; vec3 nm = texture2D(tRN, q.yx*vec2(0.030, 0.085)).xyz*2.0 - 1.0, n2 = texture2D(tRN, q*0.17).xyz*2.0 - 1.0; vec2 d = nm.yx*0.9 + n2.xy*0.7; if(kind < 2.5) n = normalize(n + (k > 0.5 ? vec3(0.0, d.y, d.x) : vec3(d.x, d.y, 0.0))*0.75);
        vec3 alb = (r1*0.65 + r2*0.6)*(1.0 + vM.z)*vec3(1.02, 1.0, 1.0); if(kind > 0.5 && kind < 1.5) alb = alb*1.7 + 0.16; vec3 m = texture2D(tM, vW.xz*0.11 + vW.y*0.07).rgb; float nz = texture(uNoise3D, vW*vec3(0.05, 0.028, 0.05)).r;
        float u = k > 0.5 ? vW.z : vW.x, st = texture(uNoise3D, vec3(u*0.21, vW.y*0.011, 0.31)).r*0.6 + texture(uNoise3D, vec3(u*0.63, vW.y*0.035, 0.77)).r*0.4; if(kind < 0.5) alb = mix(alb, vec3(0.052, 0.066, 0.056), 0.6)*mix(0.40, 1.35, smoothstep(0.34, 0.68, st));
        float gr = clamp(vM.w*1.3 + smoothstep(0.42, 0.72, nz + 0.35*n.y)*(kind > 0.5 && kind < 1.5 ? 0.25 : 0.55 + 0.5*smoothstep(0.40, 0.62, st)), 0.0, 1.0); alb = mix(alb, m*vec3(0.75, 0.85, 0.65), gr); if(kind > 2.5) alb = mix(vec3(0.045, 0.062, 0.05), vec3(0.10, 0.10, 0.09), smoothstep(0.5, 0.7, nz));
        float nl = max(dot(n, uSunDir), 0.0); c = alb*(uSunC*nl*smoothstep(0.25, 0.8, vM.y) + sky2(n)*(0.25 + 0.75*vM.y)*(0.55 + 0.45*r1.g/0.13)); }
      bool spire = kind > 0.5 && kind < 1.5; float near = kind < 0.5 ? 1.0 - smoothstep(70.0, 110.0, length(vW.xz)) : 0.0; gl_FragColor = vec4(farAir(c, vW, spire ? 0.58 : 0.8 - 0.50*near, spire ? 0.7 : mist*(1.0 - 0.75*near), uSunV), al); }` });
  const land = new THREE.Mesh(g, rockMat); land.frustumCulled = false; land.matrixAutoUpdate = false; land.name = 'valley rock'; ctx.scene.add(land);

  // --- trees, nearest first so that hidden ones are rejected early
  trees.sort((a, b) => a[8] - b[8]); const at = bakeTrees(ctx.renderer), n = trees.length, ia = new Float32Array(n * 4), ib = new Float32Array(n * 4); trees.forEach((t, i) => { ia.set(t.slice(0, 4), i * 4); ib.set(t.slice(4, 8), i * 4); });
  const tg = new THREE.InstancedBufferGeometry(); tg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); tg.setIndex([0, 1, 2, 0, 2, 3]); tg.setAttribute('iPos', new THREE.InstancedBufferAttribute(ia, 4)); tg.setAttribute('iA', new THREE.InstancedBufferAttribute(ib, 4)); tg.instanceCount = n;
  const treeMat = new THREE.ShaderMaterial({ uniforms: { ...U, tC: { value: at.color }, tN: { value: at.normal } }, side: THREE.DoubleSide, alphaToCoverage: true,
    vertexShader: `attribute vec4 iPos, iA; varying vec2 vUv, vLoc; varying vec3 vW, vF; varying vec4 vA; void main(){ vec3 f = normalize(vec3(-iPos.x, 0.0, -iPos.z)), r = vec3(f.z, 0.0, -f.x); vec2 p = position.xy; vLoc = vec2(p.x + 0.5, p.y); vec2 o = vec2(mod(iA.x, ${at.cols}.0), floor(iA.x/${at.cols}.0 + 0.01)); vUv = (o + vec2(p.x*iA.y + 0.5, p.y)*0.992 + 0.004)/vec2(${at.cols}.0, ${at.rows}.0);
      vW = iPos.xyz + (r*p.x + vec3(0.0, p.y, 0.0))*iPos.w; vF = f; vA = iA; gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.0); }`,
    fragmentShader: `precision highp float; varying vec2 vUv, vLoc; varying vec3 vW, vF; varying vec4 vA; uniform sampler2D tC, tN; ${LIGHT}\n${AIR}
    void main(){ vec4 t = texture2D(tC, vUv); vec2 px = vUv*vec2(${at.cols * 512}.0, ${at.rows * 512}.0); float lod = max(0.0, 0.5*log2(max(dot(dFdx(px), dFdx(px)), dot(dFdy(px), dFdy(px))))); float a = t.a*(1.0 + lod*0.22)*smoothstep(0.004, 0.03, min(min(vLoc.x, 1.0 - vLoc.x), 1.0 - vLoc.y)); // nothing from the neighbouring picture
      a = clamp((a - 0.5)/max(fwidth(a), 0.02) + 0.5, 0.0, 1.0); if(a < 0.05) discard;
      vec3 alb = t.rgb/max(t.a, 0.02); alb = alb*alb*0.5; alb *= (1.0 + 0.45*vA.z)*mix(vec3(1.0), vec3(1.25, 1.02, 0.70), clamp(0.35 + vA.z, 0.0, 1.0)*0.5); vec4 q = texture2D(tN, vUv); vec2 nn = q.xy*2.0 - 1.0; nn.x *= vA.y; vec3 nl = vec3(nn, sqrt(max(0.0, 1.0 - dot(nn, nn)))); vec3 r = vec3(vF.z, 0.0, -vF.x), n = normalize(r*nl.x + vec3(0.0, nl.y, 0.0) + vF*nl.z);
      vec3 v = normalize(vW - cameraPosition); // light that falls through and over a crown from behind reaches its top and flank: bend the key light a little towards the viewer
      float open = q.z; vec3 L = normalize(uSunDir + vF*max(0.0, -dot(uSunDir, vF))*0.75 + vec3(0.0, 0.12, 0.0)); float d = clamp(dot(n, L)*1.25 - 0.10, 0.0, 1.0), sun = d*sqrt(d)*smoothstep(0.30, 0.92, open)*vA.w, back = pow(max(dot(v, uSunDir), 0.0), 4.0)*q.w*smoothstep(0.3, 0.9, open);
      vec3 lit = alb*vec3(1.55, 1.30, 0.80) + vec3(0.010, 0.010, 0.005); vec3 c = lit*uSunC*(sun*sqrt(sun)*3.8 + 1.3*back*vA.w) + alb*sky2(n)*0.5*(0.03 + 0.97*open*open*open); float near = 1.0 - smoothstep(70.0, 110.0, length(vW.xz)); gl_FragColor = vec4(farAir(c, vW, 0.70 - 0.40*near, 1.0 - 0.50*near, uSunV), a); }` });
  const wood = new THREE.Mesh(tg, treeMat); wood.frustumCulled = false; wood.matrixAutoUpdate = false; wood.name = 'valley trees'; wood.renderOrder = -1; ctx.scene.add(wood);
  const sync = () => { const L = ctx.look; sunC.value.copy(ctx.uniforms.uSunColor.value).multiplyScalar(L.sunIntensity / Math.PI); amb.value.setRGB(0.78, 0.82, 0.92).multiplyScalar(L.envIntensity * 0.62); }; sync();
  return { land, wood, trees: n, rockTris: G.i.length / 3, update: sync };
}
