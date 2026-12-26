// The giant fig: stems and roots are traced from the opening frame of the clip (pixel, pixel, depth, pixel radius), then sculpted.
import * as THREE from 'three';
import { sculpt } from '../lib/sculpt.js';
import { mergeGeometries, lerp } from '../lib/util.js';
import { worldMaterial } from './materials.js';
import { Builder, leafMaterial, ARENA_LIGHT } from './foliage.js';
import { unproject, groundY } from './jungleGround.js';

const px = (a) => a.map(([x, y, z, r]) => { const w = unproject(x, y, z); return [w[0], w[1], z, r * w[3]]; });
const TOP = (x, z, r, y = 24) => [[x, y + 3, z, r * 0.9], [x, y - 2, z, r]];
// k: how softly a stem melts into its neighbours. The first points of the trunk stems are world positions above the frame.
export const STEMS = [
  // trunk: bundle that flows into the roots
  { k: 0.28, pts: [...TOP(-22.0, -14.6, 1.0), ...px([[197, -30, -14.4, 20], [195, 10, -14.2, 21], [192, 42, -13.9, 22], [182, 74, -13.5, 21], [163, 100, -13.1, 17], [139, 115, -12.8, 14], [112, 126, -12.4, 12], [84, 142, -12.0, 10], [55, 170, -11.4, 8], [20, 215, -10.8, 6]])] },
  { k: 0.28, pts: [...TOP(-20.2, -14.4, 1.0), ...px([[267, -30, -13.6, 21], [266, 4, -13.4, 21], [261, 40, -13.2, 21], [254, 75, -12.9, 19], [257, 104, -12.6, 16], [259, 128, -12.3, 14], [246, 150, -12.0, 13], [216, 162, -11.8, 11], [186, 167, -11.6, 11], [160, 172, -11.4, 9], [130, 180, -11.1, 7], [98, 190, -10.8, 6], [64, 206, -10.3, 5]])] },
  { k: 0.22, pts: [...TOP(-19.4, -14.6, 0.95), ...px([[292, -30, -13.7, 13], [290, 2, -13.4, 12], [284, 40, -13.1, 9.5], [283, 76, -12.9, 9], [289, 108, -12.7, 9.5], [297, 140, -12.5, 9], [299, 170, -12.4, 7.5], [297, 200, -12.4, 5.5], [296, 240, -12.5, 4.5], [295, 300, -12.8, 4], [294, 352, -13.0, 3.5]])] },
  { k: 0.22, pts: [...TOP(-21.2, -15.8, 1.1), ...px([[226, -30, -15.6, 15], [226, 10, -15.3, 13], [227, 48, -14.7, 10.5], [230, 82, -14.0, 9], [217, 118, -13.2, 8.5], [203, 142, -12.8, 7], [188, 160, -12.2, 6]])] },
  { k: 0.2, pts: [...TOP(-20.8, -15.4, 1.1), ...px([[243, -30, -15.0, 13], [244, 20, -14.4, 11], [246, 70, -13.6, 9], [243, 108, -13.1, 8], [229, 136, -12.7, 7.5], [214, 152, -12.3, 6.5], [200, 172, -12.0, 5]])] },
  { k: 0.25, pts: [...TOP(-22.3, -16.3, 0.9), ...px([[180, -30, -16.2, 13], [173, 10, -16.0, 12], [160, 46, -15.5, 11.5], [142, 76, -14.9, 10], [118, 91, -14.3, 8.5], [92, 98, -13.8, 8], [60, 108, -13.2, 7], [25, 130, -12.6, 6]])] },
  // back of the trunk, seen from other sides
  { k: 0.6, pts: [[-21.4, 27, -16.4, 1.1], [-21.6, 20, -17.0, 1.35], [-21.9, 13, -17.8, 1.35], [-23.0, 9, -19.2, 1.1], [-25.4, 6.6, -21.6, 0.8], [-28.6, 5.0, -24.0, 0.5]] },
  { k: 0.6, pts: [[-22.0, 27, -16.6, 1.1], [-22.3, 19, -17.0, 1.2], [-23.2, 12.5, -17.2, 1.1], [-25.6, 9.2, -16.4, 1.0], [-28.6, 7.2, -16.6, 0.75], [-32.0, 5.6, -16.4, 0.5]] },
  { k: 0.6, pts: [[-20.4, 27, -16.0, 1.0], [-19.8, 20, -16.8, 1.3], [-19.4, 13.5, -17.6, 1.2], [-18.6, 10.0, -19.0, 0.9], [-18.0, 7.0, -21.4, 0.6], [-17.6, 4.6, -24.4, 0.4]] },
  // the long roots to the right, over the terrace and down to the pavement
  { k: 0.4, tone: [0.74, 0.79, 0.64], pts: [[-19.6, 19, -14.6, 0.8], ...px([[289, 40, -13.8, 9], [292, 80, -13.6, 9], [302, 120, -13.6, 9.5], [320, 146, -13.9, 11], [346, 171, -14.4, 11.5], [374, 187, -14.9, 12], [402, 206, -15.5, 11], [418, 224, -15.9, 10.5], [441, 233, -16.5, 11], [462, 244, -16.9, 10.5], [481, 259, -17.3, 9.5], [500, 281, -17.7, 8.5], [515, 303, -18.0, 7.5], [527, 330, -18.2, 6.5], [536, 356, -18.3, 5]])] },
  // apron of fused roots under the first part of the long root
  { k: 0.22, tone: [0.56, 0.54, 0.50], pts: px([[352, 186, -14.5, 8], [373, 214, -14.6, 10], [385, 250, -14.7, 10], [393, 292, -14.8, 9.5], [399, 356, -14.9, 9]]) },
  { k: 0.22, tone: [0.52, 0.51, 0.48], pts: px([[368, 192, -14.9, 8], [391, 224, -15.0, 10.5], [403, 258, -15.0, 10.5], [411, 296, -15.1, 10], [418, 356, -15.1, 9.5]]) },
  { k: 0.22, tone: [0.48, 0.48, 0.45], pts: px([[386, 200, -15.3, 7], [405, 226, -15.4, 9], [416, 260, -15.5, 9], [424, 298, -15.6, 8.5], [434, 356, -15.7, 8]]) },
  { k: 0.3, tone: [0.80, 0.76, 0.70], pts: px([[297, 142, -13.2, 7], [312, 168, -13.3, 8], [331, 194, -13.4, 8], [347, 218, -13.5, 7], [357, 243, -13.6, 6], [364, 285, -13.8, 5], [369, 350, -14.0, 4]]) },
  { k: 0.25, pts: px([[270, 84, -12.9, 6], [277, 118, -12.6, 5], [279, 150, -12.5, 4.5], [280, 190, -12.6, 4], [279, 250, -12.8, 3.5], [281, 350, -13.1, 3.5]]) },
  { k: 0.25, pts: px([[262, 128, -12.3, 7], [262, 158, -12.2, 6], [252, 176, -12.1, 4.5], [247, 206, -12.2, 3.5], [246, 280, -12.5, 3], [244, 350, -12.8, 3]]) },
  { k: 0.3, tone: [0.44, 0.44, 0.42], pts: px([[340, 172, -15.1, 11], [368, 200, -15.5, 16], [390, 238, -15.8, 20], [402, 282, -16.0, 24], [410, 356, -16.2, 28]]) },
  // buttress wall under the rest of it
  { k: 0.3, tone: [0.50, 0.49, 0.45], pts: px([[420, 230, -16.4, 8], [434, 258, -16.6, 11], [445, 300, -16.7, 12.5], [452, 356, -16.8, 13]]) },
  { k: 0.3, tone: [0.52, 0.50, 0.46], pts: px([[444, 238, -17.0, 8], [458, 264, -17.2, 11], [469, 304, -17.3, 12.5], [477, 356, -17.4, 13]]) },
  { k: 0.3, tone: [0.54, 0.52, 0.47], pts: px([[466, 250, -17.4, 8], [481, 276, -17.7, 10.5], [492, 312, -17.8, 11.5], [500, 356, -17.9, 12]]) },
  { k: 0.3, tone: [0.58, 0.55, 0.50], pts: px([[486, 268, -17.8, 7], [500, 296, -18.1, 8.5], [511, 326, -18.2, 9], [518, 356, -18.3, 9]]) },
  // second trunk, further back, leaning to the right, with its limb
  { k: 0.5, tone: [0.56, 0.53, 0.39], pts: [[-10.8, 25, -19.4, 0.55], [-11.6, 20.5, -19.6, 0.75], ...px([[437, -20, -19.8, 15], [430, 20, -20.0, 19], [412, 58, -20.2, 23], [392, 98, -20.4, 27], [374, 132, -20.6, 29], [358, 170, -20.8, 31], [338, 210, -21.0, 34]])] },
  { k: 0.3, tone: [0.60, 0.56, 0.41], pts: px([[392, 98, -20.0, 14], [404, 134, -19.6, 13], [412, 176, -19.4, 12], [424, 216, -19.4, 10], [446, 250, -19.6, 8]]) },
  { k: 0.4, tone: [0.52, 0.50, 0.38], pts: px([[372, 130, -21.2, 14], [350, 168, -21.6, 13], [322, 200, -22.0, 12], [290, 226, -22.4, 10]]) },
  { k: 0.35, tone: [0.66, 0.59, 0.46], pts: px([[270, 74, -14.4, 14], [292, 60, -14.9, 20], [316, 42, -15.9, 16], [348, 25, -17.4, 12.5], [378, 4, -18.8, 10.5], [410, -26, -19.8, 9], [440, -62, -20.2, 8]]) },
  { k: 0.3, tone: [0.58, 0.53, 0.41], pts: px([[272, 92, -14.4, 9], [298, 85, -15.2, 7.5], [326, 82, -16.6, 7], [354, 76, -18.0, 7.5], [380, 60, -19.2, 9], [406, 44, -20.0, 9]]) },
  { k: 0.3, pts: px([[424, 44, -20.0, 11], [446, 57, -19.8, 8], [464, 69, -19.6, 6.5], [482, 76, -19.4, 5.5], [501, 74, -19.2, 4.8], [518, 63, -19.0, 4.2], [534, 58, -18.8, 3.4], [552, 63, -18.6, 2.6]]) },
  { k: 0.25, pts: px([[484, 76, -19.4, 4], [496, 90, -19.2, 3.4], [512, 100, -19.0, 2.8], [530, 101, -18.8, 2.2]]) },
];
// limbs of the crown (world positions): over the arena, along its edge, over the jungle behind
export const LIMBS = [
  { k: 0.6, pts: [[-20.6, 21.5, -14.2, 0.95], [-17.6, 24.6, -12.2, 0.75], [-13.4, 26.2, -9.6, 0.56], [-8.6, 26.6, -6.8, 0.38], [-4.4, 26.0, -4.6, 0.22]] },
  { k: 0.6, pts: [[-19.8, 20.5, -13.4, 0.8], [-18.4, 22.0, -9.6, 0.6], [-17.4, 22.4, -4.6, 0.45], [-15.6, 21.8, 0.6, 0.3], [-14.4, 20.6, 4.6, 0.18]] },
  { k: 0.6, pts: [[-20.0, 23, -15.6, 0.8], [-16.0, 26.5, -18.0, 0.6], [-10.6, 28.0, -20.4, 0.42], [-5.4, 27.6, -21.6, 0.24]] },
  { k: 0.6, pts: [[-22.4, 22, -14.0, 0.95], [-26.0, 25.0, -10.4, 0.7], [-29.6, 26.6, -5.4, 0.48], [-31.6, 26.6, 0.8, 0.28]] },
  { k: 0.6, pts: [[-22.8, 23, -16.0, 0.9], [-28.4, 27.0, -18.6, 0.65], [-34.4, 28.4, -20.4, 0.4], [-39.6, 28.0, -21.0, 0.24]] },
  { k: 0.6, pts: [[-21.4, 25, -15.4, 1.2], [-21.0, 29.0, -15.0, 0.8], [-19.2, 32.4, -13.4, 0.5], [-17.6, 34.4, -11.2, 0.25]] },
  { k: 0.6, pts: [[-21.6, 25, -15.8, 0.9], [-22.4, 29.4, -18.4, 0.6], [-22.0, 32.0, -22.4, 0.4], [-20.8, 33.0, -27.0, 0.22]] },
  { k: 0.4, pts: [[-11.6, 20.5, -19.6, 0.6], [-9.4, 23.0, -18.0, 0.4], [-6.4, 24.6, -16.0, 0.22]] },
];
[...STEMS, ...LIMBS].forEach((s, i) => (s.id = i + 1));
// The clip lights the main trunk although the second trunk and the crown stand in the way of the sun, so those cast no shadow.
const CASTS = new Set([1, 4, 6, 7, 8, 9]);

/** Bark material whose fibres follow the stems: mapping position and stem direction come from the sculpture. */
function barkMaterial(ctx) {
  const m = worldMaterial(ctx, { set: 'bark', scale: 0.30, moss: 0.62, mossY: 0, wet: 0.5, bump: 0.32, vao: true, vcolor: true, extra: { key: 'fig', fragHead: ARENA_LIGHT,
    // figs have smooth grey-brown skin: calm the fibres, add pale blotches and wrinkles across the stems
    albedo: `float fl = dot(tri(tA, wP*vec3(0.42, 0.55, 0.42) + 0.4, wW).rgb, vec3(0.33)), fs = dot(tri(tA, wP*vec3(0.9, 2.6, 0.9) + 0.17, wW).rgb, vec3(0.33)), fm = smoothstep(0.05, 0.11, tri(tMA, vTP*0.21 + 0.3, wW).g*1.3 - fl*0.25);\n    vec3 fc = mix(vec3(0.108, 0.079, 0.059), vec3(0.340, 0.268, 0.212), smoothstep(0.05, 0.16, fl*0.65 + fs*0.35)); fc = mix(fc, vec3(0.112, 0.130, 0.024), fm*(0.42 + 0.42*smoothstep(0.25, 0.8, wNg.y))*smoothstep(-0.5, 0.6, wNg.y + 0.5*fl)); wAlb = mix(fc*vTint, wAlb*vec3(2.1, 1.95, 1.6), 0.14)*mix(0.35, 1.0, vAO); wRough = mix(0.50, wRough, 0.4);`,
    emissive: 'vec4 ar = arenaLight(vWP); vec3 aN = normalize((vec4(normal, 0.0)*viewMatrix).xyz), aL = directionalLights[0].color; aL = mix(aL, vec3(dot(aL, vec3(0.3, 0.6, 0.1))), 0.35); totalEmissiveRadiance += aL*RECIPROCAL_PI*(wAlb*1.1 + 0.03*ar.w)*ar.w*(0.42 + 10.0*ar.w*ar.w*ar.w)*pow(saturate(dot(aN, ar.xyz)*0.92 + 0.08), 1.35)*wAO*vAO*(0.35 + 1.1*smoothstep(0.03, 0.15, fs));' } }), base = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => { base(s, r); const cut = (a, b, src) => { if (!src.includes(a)) throw new Error('fig bark: shader text changed: ' + a); return src.replace(a, b); };
    s.vertexShader = cut('varying vec3 vWP, vTP, vWN, vTN;', 'varying vec3 vWP, vTP, vWN, vTN, vAx; attribute vec3 tp, ax;\nvoid figFrame(vec3 t, out vec3 a, out vec3 b){ float k = 1.0/max(1.0 - t.y, 0.05); vec3 h = vec3(t.x, t.y - 1.0, t.z); a = vec3(1.0, 0.0, 0.0) - t.x*k*h; b = vec3(0.0, 0.0, 1.0) - t.z*k*h; }', s.vertexShader);
    s.vertexShader = cut('vTP = vWP; vTN = vWN;', 'vec3 fa, fb; figFrame(ax, fa, fb); vTP = tp; vTN = vec3(dot(vWN, fa), dot(vWN, ax), dot(vWN, fb)); vAx = ax;', s.vertexShader);
    s.fragmentShader = cut('varying vec3 vWP, vTP, vWN, vTN;', 'varying vec3 vWP, vTP, vWN, vTN, vAx;', s.fragmentShader);
    // a triangle that joins two stems has no common mapping: fall back to world space there
    s.fragmentShader = cut('vec3 wTN = normalize(vTN), wW = triW(wTN), wP = vTP*uScale;', 'float figBad = step(3.0, length(fwidth(vTP))/max(length(fwidth(vWP)), 1e-5)); vec3 figN = normalize(vWN), wTN = normalize(mix(vTN, figN, figBad)), wW = triW(wTN), wP = mix(vTP, vWP, figBad)*uScale;', s.fragmentShader);
    s.fragmentShader = cut('normal = normalize(normal + (viewMatrix*vec4(dn, 0.0)).xyz*(gl_FrontFacing ? 1.0 : -1.0));', 'vec3 ft = normalize(vAx); float fk = 1.0/max(1.0 - ft.y, 0.05); vec3 fh = vec3(ft.x, ft.y - 1.0, ft.z), fa = vec3(1.0, 0.0, 0.0) - ft.x*fk*fh, fb = vec3(0.0, 0.0, 1.0) - ft.z*fk*fh; vec3 dw = mix(fa*dn.x + ft*dn.y + fb*dn.z, dn, figBad); normal = normalize(normal + (viewMatrix*vec4(dw, 0.0)).xyz);', s.fragmentShader); };
  const key = m.customProgramCacheKey; m.customProgramCacheKey = () => key() + '|fig'; return m;
}

/** Thin aerial roots and lianas as tubes: from the big roots down into the hollows, and down the front of the terrace. */
function strands(ctx) {
  const b = new Builder(77), r = b.r, drop = (x, y, z, end, rad, o = {}) => { const n = 9, pts = [], a = r() * 9; for (let j = 0; j <= n; j++) { const v = j / n; pts.push([x + (0.26 * Math.sin(v * 5 + a) + 0.09 * Math.sin(v * 13 + a * 3) + (o.dx || 0) * v) * (v + 0.1), lerp(y, end, v), z + (0.26 * Math.cos(v * 4 + a) + (o.dz || 0) * v) * (v + 0.1)]); } b.tube(pts, rad * 0.8, rad * 0.35, { sides: 5, tint: [2.3, 1.9, 1.4].map((v) => v * (0.6 + 0.6 * r())), ao: [0.55, 0.55], gloss: 0.3, vScale: 2, sway: o.sway || 0 }); };
  const at = (x, y0, y1, z, rad, o) => { const a = unproject(x, y0, z), c = unproject(x, y1, z); drop(a[0], a[1], z, Math.max(c[1], groundY(a[0], z) - 0.1), rad, o); };
  for (const [x, y0, y1, z, rad] of [[266, 150, 352, -12.4, 0.07], [272, 140, 352, -12.7, 0.05], [286, 150, 352, -12.9, 0.06], [303, 176, 352, -12.9, 0.05], [255, 172, 330, -12.0, 0.05], [236, 168, 300, -11.9, 0.045], [226, 172, 260, -11.8, 0.04], [212, 170, 240, -11.8, 0.035], [200, 172, 230, -11.6, 0.035], [310, 176, 300, -13.2, 0.05], [324, 196, 352, -13.4, 0.05], [342, 216, 352, -13.5, 0.045], [390, 108, 235, -19.2, 0.06], [398, 90, 240, -19.1, 0.05], [406, 70, 230, -19.0, 0.05], [414, 60, 215, -19.0, 0.04], [380, 118, 200, -19.4, 0.05]]) at(x, y0, y1, z, rad);
  for (let i = 0; i < 18; i++) { const t = i / 17, az = lerp(-63, -31, t) + r.range(-0.4, 0.4), R = 20.9 + 0.5 * r(), x = Math.sin(az * Math.PI / 180) * R, z = -Math.cos(az * Math.PI / 180) * R, y = groundY(x * 1.06, z * 1.06); drop(x, y - 0.1, z, groundY(x * 0.96, z * 0.96) - 0.1, 0.03 + 0.05 * r() * r(), { dx: -0.6 * Math.sin(az * Math.PI / 180) * r(), dz: 0.6 * Math.cos(az * Math.PI / 180) * r() }); }
  const m = new THREE.Mesh(b.geometry(), leafMaterial(ctx, { cut: false, wind: 0.5, gloss: 0.6 })); m.name = 'aerial roots'; return ctx.castStatic(m);
}

export async function buildTree(ctx) {
  const url = new URL('./jungleTree.sdf.js', import.meta.url), job = (min, max, cell, stems, ao) => sculpt(url, 'build', { stems, min, max, cell, ao }), c = 0.15, g = (v) => Math.round(v / c) * c;
  const X = [-33, -23.6, -20.2, -16.6, -6.4].map(g), Y = [-0.4, 9.2, 18.4].map(g), Z = [-25, -9].map(g), jobs = []; for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) jobs.push(job([X[i], Y[j], Z[0]], [X[i + 1] + c, Y[j + 1] + c, Z[1]], c, STEMS));
  const C = 0.27, E = 0.34, up = [...STEMS, ...LIMBS], crown = [job([-41, 18.4 - C, -28.5], [-20.4, 36, 2], C, up, 1.6), job([-20.4 - C, 18.4 - C, -28.5], [-3, 36, 6], C, up, 1.6)], low = [job([-33, -0.4, -25], [-20.2 + E, 18.8, -9], E, STEMS), job([-20.2, -0.4, -25], [-6.4, 18.8, -9], E, STEMS)];
  const merge = async (q) => mergeGeometries((await Promise.all(q)).filter((g2) => g2.index.count)), [a, b, d] = await Promise.all([merge(jobs), merge(crown), merge(low)]), bark = barkMaterial(ctx), tree = new THREE.Group(), mesh = (g2, name) => { const m = new THREE.Mesh(g2, bark); m.name = name; m.receiveShadow = true; tree.add(m); return m; };
  // the fine trunk is for the main view only; the wet floor mirrors a coarse copy, which also throws the shadow
  ctx.noReflect(mesh(a, 'giant tree')); mesh(b, 'giant tree crown'); mesh(d, 'giant tree, mirrored').layers.set(ctx.LAYER.REFLECT_ONLY);
  const id = d.attributes.ax.array, src = d.index.array, keep = []; for (let i = 0; i < src.length; i += 3) if (CASTS.has(Math.round(id[src[i] * 4 + 3]))) keep.push(src[i], src[i + 1], src[i + 2]); const sg = new THREE.BufferGeometry(); sg.setAttribute('position', d.attributes.position); sg.setIndex(new THREE.BufferAttribute(new Uint32Array(keep), 1)); const sm = new THREE.Mesh(sg, new THREE.MeshBasicMaterial()); sm.name = 'giant tree shadow'; sm.castShadow = true; sm.layers.set(ctx.LAYER.CAST_STATIC); sm.frustumCulled = false; tree.add(sm);
  return { tree, strands: strands(ctx) };
}
