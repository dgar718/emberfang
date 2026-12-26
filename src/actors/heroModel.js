// The hero: sculpted armour, undersuit, cowl and power gauntlet on the shared skeleton.
//   const m = await createHeroModel(ctx, rig);  m.update(dt, t, hero);  m.reset();
// Hard plates follow one bone each. Knees, elbows, shoulders, hips and wrists get an extra half-way bone so bends keep their volume,
// and pauldrons, hip petals, coat plate and pouch hang from helper bones that are driven here.
import * as THREE from 'three';
import { damp, sat, clamp } from '../lib/util.js';
import { bake } from '../lib/texgen.js';
import { NOISE } from '../lib/noise.glsl.js';

const V = THREE.Vector3, Q = THREE.Quaternion;
// piece: [name, sides]  R = as sculpted, L = mirrored, G = mirrored as a plain black glove. Slowest first.
const JOBS = [['leg', 'RL'], ['hips', 'R'], ['torso', 'R'], ['head', 'R'], ['scarf', 'R'], ['arm', 'RL'], ['gauntlet', 'R'], ['bracer', 'L'], ['palmR', 'R'], ['palmL', 'L'], ['thumbR', 'RG'], ['fingR0', 'RG'], ['fingR1', 'RG'], ['fingR2', 'RG'], ['fingR3', 'RG']];
const HELPERS = (() => { const h = []; for (const s of 'LR') h.push(['hipH' + s, 'hips', 'thigh' + s], ['kneeH' + s, 'thigh' + s, 'shin' + s], ['shoH' + s, 'clav' + s, 'arm' + s], ['elbH' + s, 'arm' + s, 'fore' + s], ['wriH' + s, 'fore' + s, 'hand' + s], ['pau' + s, 'clav' + s, 'arm' + s], ['tas' + s, 'hips', 'thigh' + s]); return h; })();
const FREE = { loin: ['hips', 0, 1.02, -0.11], skirt: ['hips', -0.06, 1.03, 0.12], pouch: ['hips', -0.19, 1.05, 0.08] };

function sculptAll(bones) {
  return new Promise((ok, no) => {
    const out = {}, queue = JOBS.map((j) => j[0]), n = Math.max(2, Math.min(7, (navigator.hardwareConcurrency || 4) - 2)); let left = queue.length; const pool = [];
    const done = (e) => { pool.forEach((w) => w.terminate()); e ? no(e) : ok(out); };
    for (let i = 0; i < Math.min(n, queue.length); i++) {
      const w = new Worker(new URL('./heroModelKit.sdf.js', import.meta.url), { type: 'module' }); pool.push(w); const next = () => { const name = queue.shift(); if (name) w.postMessage({ id: name, name, bones }); };
      w.onmessage = ({ data }) => { if (data.error) return done(new Error('hero sculpt ' + data.error)); out[data.id] = data.r; if (--left === 0) done(); else next(); }; w.onerror = (e) => done(new Error('hero sculpt worker: ' + (e.message || 'a part of the game did not arrive'))); next();
    }
  });
}

/** Join pieces into one skinned geometry; sides are produced by mirroring in x. */
function assemble(res, jobs, bones, names) {
  let nv = 0, ni = 0; for (const [k, sides] of jobs) { nv += res[k].ao.length * sides.length; ni += res[k].index.length * sides.length; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), ao = new Float32Array(nv), mat = new Uint8Array(nv * 4), info = new Float32Array(nv * 4), si = new Uint8Array(nv * 4), sw = new Uint16Array(nv * 4), idx = new Uint32Array(ni), flip = names.map((n) => (n.endsWith('R') ? bones[n.slice(0, -1) + 'L'] : /R$/.test(n) ? 0 : bones[n.replace(/R(\d)$/, 'L$1')] ?? bones[n]));
  let v = 0, o = 0;
  for (const [k, sides] of jobs) for (const s of sides) {
    const r = res[k], n = r.ao.length, m = s === 'R' ? 1 : -1, A = r.v, S = 17;
    for (let i = 0; i < n; i++) {
      const a = v + i, b = i * S; for (let c = 0; c < 3; c++) { pos[a * 3 + c] = r.position[i * 3 + c] * (c ? 1 : m); nor[a * 3 + c] = r.normal[i * 3 + c] * (c ? 1 : m); }
      ao[a] = r.ao[i]; for (let c = 0; c < 4; c++) mat[a * 4 + c] = Math.round(A[b + c] * 255); if (s === 'G') mat[a * 4 + 2] = 0;
      info[a * 4] = A[b + 4]; info[a * 4 + 1] = A[b + 5]; info[a * 4 + 2] = A[b + 6]; info[a * 4 + 3] = A[b + 7]; let rest = 65535, big = 0; for (let c = 0; c < 4; c++) { si[a * 4 + c] = s === 'R' ? A[b + 8 + c] : flip[A[b + 8 + c]]; const w = Math.round(A[b + 12 + c] * 65535); sw[a * 4 + c] = w; rest -= w; if (A[b + 12 + c] > A[b + 12 + big]) big = c; } sw[a * 4 + big] += rest;
    }
    const I = r.index; for (let i = 0; i < I.length; i += 3) { idx[o++] = I[i] + v; idx[o++] = I[i + (m > 0 ? 1 : 2)] + v; idx[o++] = I[i + (m > 0 ? 2 : 1)] + v; } v += n;
  }
  const g = new THREE.BufferGeometry(), set = (n, a, k, nrm = false) => g.setAttribute(n, new THREE.BufferAttribute(a, k, nrm)); set('position', pos, 3); set('normal', nor, 3); set('ao', ao, 1); set('aMat', mat, 4, true); set('aInfo', info, 4); set('skinIndex', si, 4); set('skinWeight', sw, 4, true); g.setIndex(new THREE.BufferAttribute(nv > 65535 ? idx : new Uint16Array(idx), 1)); return g;
}

// ------------------------------------------------------------------ surface look
// One baked tile, sampled at the REST position so the wear sticks to the moving body. R soft stains, G small chips, B cloudy dirt, A grain and scratches.
const WEAR = `vec4 texel(vec2 uv){
  float big = pfbm(uv*4.0, vec2(4.0), 5), mid = pfbm(uv*11.0+3.0, vec2(11.0), 4), fine = pfbm(uv*46.0+7.0, vec2(46.0), 4);
  vec4 s = voronoi(uv*9.0 + 0.5*vec2(mid, fine), vec2(9.0), 1.0); float stain = step(0.74, s.z)*smoothstep(0.36, 0.04, s.x + 0.45*fine + 0.2*mid - 0.12*s.w)*(0.45 + 0.55*s.w);
  vec4 c = voronoi(uv*27.0 + 0.5*vec2(fine, mid), vec2(27.0), 1.0); float chip = step(0.80, c.z)*smoothstep(0.10 + 0.24*c.w*c.w, 0.05, c.x + 0.6*fine)*smoothstep(-0.15, 0.25, big + 0.4*mid);
  float scr = 0.0; for(int i=0;i<3;i++){ vec2 q = rot2(0.5 + 2.1*float(i))*(uv-0.5)*1.4142; vec2 g = vec2(q.x*(9.0+3.0*float(i)), q.y*60.0); vec2 id = floor(g); vec3 h = hash33(vec3(id, float(i))); vec2 e = abs(uv-0.5); scr = max(scr, step(0.93, h.x)*smoothstep(0.5, 0.1, abs(fract(g.x)-0.5))*smoothstep(0.16, 0.02, abs(fract(g.y)-0.5-0.3*(h.y-0.5)))*step(max(e.x,e.y),0.47)); }
  return vec4(stain, chip, clamp(0.5+0.75*big+0.25*mid, 0.0, 1.0), clamp(0.5+0.7*fine-0.45*scr, 0.0, 1.0)); }`;

// Energy lines of the gauntlet on the unrolled forearm: x around it from the outer back (m), y down from the elbow (m)
const VEINS = [[-0.062, 0.02, -0.03, 0.036], [-0.03, 0.036, 0.004, 0.05], [0.004, 0.05, 0.034, 0.03], [0.034, 0.03, 0.062, 0.022],
  [0.004, 0.056, -0.016, 0.088], [-0.016, 0.088, -0.017, 0.124], [-0.017, 0.124, 0.002, 0.158], [0.002, 0.158, 0.012, 0.212], [0.004, 0.056, 0.024, 0.09], [0.024, 0.09, 0.033, 0.135], [0.033, 0.135, 0.03, 0.212], [-0.046, 0.1, -0.017, 0.124],
  [0.056, 0.05, 0.062, 0.12], [0.062, 0.12, 0.052, 0.17], [0.052, 0.17, 0.054, 0.212], [-0.046, 0.1, -0.05, 0.15], [-0.05, 0.15, -0.036, 0.212],
  [-0.15, 0.06, -0.17, 0.125], [-0.17, 0.125, -0.152, 0.185], [-0.152, 0.185, -0.15, 0.212], [-0.15, 0.06, -0.124, 0.1], [-0.124, 0.1, -0.12, 0.15], [-0.12, 0.15, -0.144, 0.19], [-0.092, 0.09, -0.112, 0.16], [-0.112, 0.16, -0.1, 0.212], [0.1, 0.07, 0.11, 0.15], [0.11, 0.15, 0.095, 0.212]];

// Painted structure lines. Torso front and back: (|x|, y). Legs: (angle x radius from the front, y); positive = outside.
const seg = (...p) => p.slice(1).map((b, i) => [...p[i], ...b]);
const LINES = {
  front: [...seg([0, 1.17], [0, 1.52]), ...seg([0.1, 1.32], [0.104, 1.25]), ...seg([0.142, 1.35], [0.147, 1.24]), ...seg([0.06, 1.5], [0.066, 1.42], [0.11, 1.375]), ...seg([0.105, 1.285], [0.18, 1.292])],
  back: [...seg([0.028, 1.52], [0.036, 1.44], [0.068, 1.392], [0.122, 1.368], [0.186, 1.392]), ...seg([0.068, 1.392], [0.058, 1.33], [0.088, 1.262]), ...seg([0.122, 1.368], [0.152, 1.305], [0.134, 1.235], [0.148, 1.18]), ...seg([0.152, 1.305], [0.188, 1.282])],
  thigh: [...seg([-0.03, 0.94], [-0.012, 0.8], [0.022, 0.735], [0.016, 0.64]), ...seg([-0.012, 0.8], [-0.07, 0.765]), ...seg([0.105, 0.95], [0.118, 0.8], [0.09, 0.71]), ...seg([0.118, 0.8], [0.18, 0.775]), ...seg([0.185, 0.9], [0.18, 0.775], [0.2, 0.65]), ...seg([0.2, 0.7], [0.27, 0.69])],
  shin: [...seg([-0.024, 0.415], [-0.012, 0.33], [-0.007, 0.14]), ...seg([0.024, 0.415], [0.012, 0.33], [0.007, 0.14]), ...seg([0.075, 0.47], [0.082, 0.4], [0.12, 0.37], [0.16, 0.39]), ...seg([0.12, 0.37], [0.115, 0.29]), ...seg([0.188, 0.48], [0.188, 0.33])],
};
const EMBLEM = [...seg([-0.046, 0.022], [-0.022, 0.009], [0, 0.001]), ...seg([-0.037, 0.002], [-0.014, -0.002], [0, 0]), ...seg([-0.013, 0.04], [-0.008, 0.018], [0.001, 0.002]), ...seg([0.031, 0.014], [0.022, 0.001], [0.004, -0.001]), ...seg([0.026, -0.014], [0.012, -0.012], [0, -0.003]), ...seg([0.015, 0.012], [0.004, 0.007]), ...seg([-0.01, -0.021], [0, -0.01])];
const f4 = (a) => `vec4[${a.length}](${a.map((v) => `vec4(${v.map((n) => n.toFixed(4)).join(',')})`).join(',')})`;

const VERT_HEAD = 'attribute float ao; attribute vec4 aMat, aInfo; varying vec3 vRP, vRN; varying vec4 vMat, vInfo; varying float vAO;';
const FRAG_HEAD = `varying vec3 vRP, vRN; varying vec4 vMat, vInfo; varying float vAO; uniform sampler2D tWear; uniform float uTime, uGlow;
vec4 triW4(vec3 p, vec3 w){ return texture2D(tWear, p.zy)*w.x + texture2D(tWear, p.xz)*w.y + texture2D(tWear, p.xy)*w.z; }
vec3 bumpN(vec3 P, vec3 N, float h){ vec3 dx = dFdx(P), dy = dFdy(P), r1 = cross(dy, N), r2 = cross(N, dx); float det = dot(dx, r1); vec3 q = abs(det)*N - sign(det)*(dFdx(h)*r1 + dFdy(h)*r2); float l = dot(q, q); return l > 1e-30 ? q*inversesqrt(l) : N; }
float hRough, hMetal, hH, hAO, hDir = 1.0, hSun = 1.0; vec3 hEmis;
/** A dark line of half width w at distance d. Once it is thinner than a pixel it fades instead of growing. */
float inkLine(float d, float w, float fw){ float s = 0.0012 + fw*0.55; return (1.0 - smoothstep(w, w + s, d))*mix(1.0, (2.0*w + 0.0012)/(2.0*w + s), 0.32); }`;

// The captured sky is much bluer than the shade in the clip: pull the bounce light towards a warm grey.
const SHADE = `#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )
 irradiance = mix(irradiance, dot(irradiance, vec3(0.3, 0.55, 0.15))*vec3(1.06, 1.0, 0.9), mix(0.72, 0.36, smoothstep(0.2, 0.95, inverseTransformDirection(geometryNormal, viewMatrix).y))); radiance = mix(radiance, dot(radiance, vec3(0.3, 0.55, 0.15))*vec3(1.03, 1.0, 0.95), 0.3);
#endif`;

// Lamps very close to the armour (the gauntlet's own glow beside the head) would flood it: soften their near field.
const LAMPS = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight ); directLight.color /= 1.0 + uOnHero[ i ]*max(0.0, directLight.color.b - directLight.color.r); { float warm = max(0.0, directLight.color.r - directLight.color.b)/6.0; directLight.color /= sqrt(1.0 + warm*warm); }');
// Surfaces facing down see the dark water, not the sky.
const GROUND = 'float hUp = mix(0.5, 1.0, smoothstep(-0.95, 0.3, inverseTransformDirection(normal, viewMatrix).y));';

/** Bone-white plates, black undersuit, leather and the glowing gauntlet in one shader. */
function armourMaterial(ctx) {
  const wear = bake(ctx.renderer, { size: 1024, glsl: WEAR }), u = { tWear: { value: wear }, uTime: { value: 0 }, uGlow: { value: 1 } }, m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRP = position; vRN = normal; vMat = aMat; vInfo = aInfo; vAO = ao;');
    s.uniforms.uOnHero = ctx.uniforms.uOnHero; s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#if NUM_POINT_LIGHTS > 0\nuniform float uOnHero[ NUM_POINT_LIGHTS ];\n#endif\n${NOISE}\n${FRAG_HEAD}
const vec4 VEIN[${VEINS.length}] = ${f4(VEINS)}; const vec4 LF[${LINES.front.length}] = ${f4(LINES.front)}; const vec4 LB[${LINES.back.length}] = ${f4(LINES.back)}; const vec4 LT[${LINES.thigh.length}] = ${f4(LINES.thigh)}; const vec4 LS[${LINES.shin.length}] = ${f4(LINES.shin)}; const vec4 EM[${EMBLEM.length}] = ${f4(EMBLEM)};
float segd(vec2 p, vec4 s){ vec2 a = p - s.xy, b = s.zw - s.xy; return length(a - b*clamp(dot(a,b)/dot(b,b), 0.0, 1.0)); }
#define NEAR(A, N, q) for(int i=0;i<N;i++) d = min(d, segd(q, A[i]));
/** Distance to the painted panel lines */
float panels(vec3 p){ float d = 1.0, ax = abs(p.x); if(p.y > 1.12){ if(p.y < 1.54 && ax < 0.166){ vec2 q = vec2(ax, p.y); if(p.z < 0.0){ NEAR(LF, ${LINES.front.length}, q) } else { NEAR(LB, ${LINES.back.length}, q) } } }
  else if(p.y < 0.96 && p.y > 0.12){ float up = step(0.56, p.y), a = atan(ax - 0.106, -(p.z - 0.008*(1.0-up))); if(a < -1.2) a += 6.2831853; if(up > 0.5){ vec2 q = vec2(a*0.085, p.y); NEAR(LT, ${LINES.thigh.length}, q) } else { vec2 q = vec2(a*0.06, p.y); NEAR(LS, ${LINES.shin.length}, q) } } return d; }
/** Front view of the face, same drawing as visor() in the sculpt: negative inside the dark panels */
float visorD(vec3 p){ float ax = abs(p.x)/1.07, y = 1.9 + (p.y - 1.9)/1.07, b = 1.7575 + 0.34*max(0.0, sqrt(ax*ax + 0.0004) - 0.02), slit = abs(y - b - 0.008) - 0.0082, nose = ax - (0.0165 + 0.1*max(0.0, y - 1.665)); return min(slit, max(max(y - (ax < 0.082 ? b - 0.0125 : b + 0.004), -nose), max((ax - 0.0245 - (y - 1.66)*0.71)*0.8, 1.648 - y))); }
/** x: distance to the nearest energy line in metres, y: position along the arm for travelling pulses */
vec2 veins(vec3 p){ float t = 1.19 - p.y, k = t/0.26, d = 1.0;
  if(p.y > 0.952){ float a = atan(p.x - 0.236 - 0.014*k, -(p.z + 0.01*k)) - 2.35; a -= 6.2831853*floor((a + 3.14159265)/6.2831853); vec2 q = vec2(a*0.056, t) + 0.0045*vec2(sin(t*75.0 + a*2.0), sin(a*7.0 + t*40.0)); NEAR(VEIN, ${VEINS.length}, q) d = min(d, abs(t - 0.213 - 0.005*cos(a*2.0))); }
  else if(p.y > 0.79 && p.x > 0.243){ float f = clamp((0.93 - p.y)/0.09, 0.0, 1.0); for(int i=0;i<4;i++){ float z = mix(-0.026 + 0.0115*float(i), -0.0445 + 0.0245*float(i), f); d = min(d, abs(p.z - z) + max(0.0, 0.845 - p.y)); } }
  return vec2(d, t); }`)
      .replace('#include <map_fragment>', `
 vec3 W = pow(abs(normalize(vRN)), vec3(6.0)); W /= W.x + W.y + W.z; vec3 P = vRP; float E = vInfo.x, cvx = vInfo.y, sd = vInfo.z, va = vInfo.w; float fw = length(fwidth(P));
 vec4 a1 = triW4(P*2.2 + sd*0.7, W), a2 = triW4(P*4.7 + 0.37 + sd, W); float dirt = a1.b, grain = a2.a; vec4 mt = vMat; mt = smoothstep(0.35, 0.65, mt); float ms = clamp(1.0 - (mt.x + mt.y + mt.z + mt.w), 0.0, 1.0);
 float aoK = vAO*vAO; vec3 alb = vec3(0.0); hH = 0.0; hRough = 0.0; hMetal = 0.0; hEmis = vec3(0.0); hAO = vAO;
 vec4 vo = mt.x + ms > 0.01 ? voronoi(P*(ms > 0.5 ? vec3(6.0, 3.6, 6.0) : vec3(9.0, 7.0, 9.0)) + 0.9*(dirt - 0.5) + sd*5.0, 1.0) : vec4(1.0);
 if(mt.x > 0.004){ // bone-white plate
   float cd = vo.y*0.1, on = smoothstep(0.64, 0.82, dirt + 0.55*(vo.z - 0.5) + 0.12*a2.b), cw = mix(0.0006, 0.0021, vo.w); float crack = inkLine(cd, cw, fw)*on;
   float groove = va > 0.9 && va < 1.5 ? inkLine(abs(E - 0.0115), 0.0005, fw)*(0.2 + 0.5*smoothstep(0.42, 0.75, dirt)) : 0.0; float wall = 1.0 - smoothstep(0.0004, 0.0032, E); float rim = 1.0 - smoothstep(0.0015, 0.0075, E);
   float gr = clamp((1.0 - aoK)*1.05 + 0.62*smoothstep(0.42, 0.9, 1.0 - dirt + 0.25*(a2.b - 0.5)) + 0.42*smoothstep(0.72, 0.1, P.y)*smoothstep(0.3, 0.7, a2.b) + 0.10*(1.0 - smoothstep(0.0, 0.02, E))*dirt + 0.62*wall, 0.0, 1.0);
   vec3 c = mix(vec3(0.300, 0.246, 0.198), vec3(0.600, 0.515, 0.436), smoothstep(0.22, 0.72, 0.55*a2.b + 0.45*dirt)); c *= mix(vec3(1.0), vec3(0.34, 0.25, 0.18), gr*0.9); c *= 0.86 + 0.28*grain;
   float crown = va > 0.38 && va < 0.42 ? smoothstep(0.044, 0.060, E)*smoothstep(-0.05, 0.03, P.z) : 0.0; c *= mix(vec3(1.0), vec3(0.93, 0.97, 1.13), crown); // cool sheen on the back of the dome, above the nape guard
   float worn = smoothstep(0.24, 0.5, cvx + 0.18*(grain - 0.5))*(1.0 - gr); c = mix(c, vec3(0.80, 0.69, 0.55), worn*0.7);
   c = mix(c, vec3(0.70, 0.60, 0.50), rim*(1.0 - wall)*(0.25 + 0.5*grain)*step(va, 1.5)); float stain = a1.r*smoothstep(0.3, 0.6, a2.b + 0.1), chip = a2.g; c = mix(c, vec3(0.13, 0.105, 0.09), stain*0.72); c = mix(c, vec3(0.055, 0.042, 0.034), max(chip, a1.g)*0.85);
   float ln = max(crack*0.9, groove); float pd = panels(P + 0.004*(vec3(a2.b, dirt, a2.a) - 0.5) + 0.018*(vec3(dirt, a1.a, 0.5) - 0.5)), pw = 0.0010 + 0.0014*smoothstep(0.4, 0.8, a2.b); ln = max(ln, inkLine(pd, pw, fw)*(0.62 + 0.36*smoothstep(0.3, 0.6, dirt))*step(0.92, va)*step(va, 1.2));
   if(va > 0.5 && va < 0.6 && P.z < 0.02){ float V = visorD(P); ln = max(ln, 1.0 - smoothstep(0.0004, 0.0016 + fw*0.6, V)); vec2 q = vec2(abs(abs(P.x) - 0.0095), P.y); ln = max(ln, 0.6*(1.0 - smoothstep(0.0006, 0.0016 + fw*0.5, q.x))*smoothstep(1.625, 1.64, P.y)*smoothstep(1.735, 1.72, P.y)); }
   if(va > 0.38 && va < 0.42){ if(P.z < 0.0) ln = max(ln, 0.8*(1.0 - smoothstep(0.0045, 0.0085, length(vec2(abs(P.x) - 0.021, P.y - 1.803))))); else { float x = P.x + 0.004*(dirt - 0.5); ln = max(ln, 0.85*(1.0 - smoothstep(0.0030, 0.0075, abs(x) - 0.0022*smoothstep(1.835, 1.860, P.y)))*smoothstep(1.822, 1.834, P.y)*smoothstep(1.874, 1.860, P.y + 0.014*(a2.b - 0.5))); ln = max(ln, (0.45 + 0.45*(1.0 - smoothstep(0.0032, 0.0058, abs(fract(x/0.0155 + 0.5) - 0.5)*0.0155)))*(1.0 - smoothstep(0.0295, 0.0325, abs(x)))*smoothstep(0.017, 0.020, E)*smoothstep(0.044, 0.039, E + 0.006*a2.b)); } }
   { vec3 q = vec3(abs(P.x), P.yz) - vec3(0.313, 1.400, -0.066); float r = length(q); if(r < 0.03 && P.y > 1.3){ ln = max(ln, 0.85*(1.0 - smoothstep(0.0012, 0.0026 + fw*0.5, abs(r - 0.0105)))); ln = max(ln, 0.8*(1.0 - smoothstep(0.001, 0.0022 + fw*0.5, abs(q.y*0.8 + q.z*0.6)))*step(r, 0.0085)); } } // screw on the pauldron
   if(P.x < -0.04 && P.y > 1.3 && P.y < 1.45 && P.x > -0.16 && P.z < 0.0){ vec2 q = P.xy - vec2(-0.09, 1.372); float d = 1.0; for(int i=0;i<${EMBLEM.length};i++) d = min(d, segd(q, EM[i]) - 0.0002 - 0.0021*(1.0 - smoothstep(0.004, 0.036, length(q)))); d = min(d, length((q - vec2(0.004, -0.003))*vec2(0.8, 1.1)) - 0.0045); ln = max(ln, 0.93*(1.0 - smoothstep(0.0004, 0.0014 + fw*0.6, d + 0.0016*(grain - 0.5)))); } if(va > 0.38 && va < 0.42 && P.z > 0.0) ln = max(ln, 0.6*inkLine(abs(E - 0.051), 0.0008, fw)); if(va > 0.62 && va < 0.68) ln = max(ln, 0.9*smoothstep(0.0125, 0.0145, E)); c = mix(c, vec3(0.055, 0.034, 0.023), ln); if(va > 1.5){ float in1 = smoothstep(0.35, 0.65, va - 2.0)*smoothstep(0.0035, 0.0075, E + 0.003*(grain - 0.5)); c = mix(c, mix(vec3(0.125, 0.098, 0.082), vec3(0.31, 0.255, 0.21), smoothstep(0.018, 0.006, E)*0.9)*(0.7 + 0.6*grain), in1); hDir = mix(1.0, 0.7, in1); }
   float wet = smoothstep(0.42, 0.08, P.y + 0.12*(a2.b - 0.5)); c *= vec3(0.70, 0.685, 0.665)*(1.0 - 0.22*wet); alb += c*mt.x; hSun = mix(1.0, 1.75, mt.x); hRough += mt.x*clamp(0.36 - 0.07*crown - 0.13*wet + 0.28*gr + 0.2*stain + 0.18*(grain - 0.5) - 0.12*worn + 0.3*ln, 0.2, 1.0); hH += mt.x*(-0.0013*ln - 0.0006*chip - 0.0011*a1.g - 0.0003*stain + 0.00035*grain); hAO *= 1.0 - 0.6*ln*mt.x;
 }
 if(va > 0.2 && va < 0.35 && mt.x > 0.004 && P.x > 0.19 && P.y > 0.94 && P.y < 1.24){ float g = uGlow*(0.8 + 0.5*vnoise(vec3(P.y*26.0 + uTime*7.0, 1.0, uTime*5.0))); hEmis += mt.x*g*vec3(0.12, 0.72, 0.92)*(exp(-E*260.0)*0.75 + 0.035); } // light blade of the gauntlet, lit along its rim
 if(ms > 0.004){ // undersuit; variant 1 rubber sole, 2 visor glass
   float seam = 0.34*(1.0 - smoothstep(0.0006, 0.002 + fw*0.6, vo.y*0.16)); float glass = step(1.5, va); vec3 c = mix(vec3(0.026, 0.0235, 0.0225), vec3(0.052, 0.046, 0.043), dirt); c = mix(c, vec3(0.10, 0.088, 0.080), smoothstep(0.25, 0.5, cvx)*0.5); c *= 1.0 - 0.55*seam*(1.0 - glass); c = mix(c, mix(vec3(0.03, 0.028, 0.027), vec3(0.17, 0.155, 0.14), smoothstep(0.0095, 0.014, P.y))*(0.7 + 0.6*grain), step(0.95, va)*(1.0 - glass)); c = mix(c, vec3(0.070, 0.057, 0.050)*(0.7 + 0.6*grain), glass);
   alb += c*ms*mix(0.45, 1.0, aoK); hRough += ms*mix(mix(0.46, 0.36, dirt) + 0.12*grain, 0.42, glass); hH += ms*(1.0 - glass)*(-0.0009*seam + 0.0003*grain);
 }
 if(mt.y > 0.004){ vec3 c = mix(vec3(0.045, 0.025, 0.016), vec3(0.120, 0.064, 0.037), dirt*0.7 + 0.4*grain); c = mix(c, vec3(0.27, 0.165, 0.105), smoothstep(0.25, 0.55, cvx)*0.6); float st = va > 0.5 ? (1.0 - smoothstep(0.0008, 0.0018 + fw*0.5, abs(E - 0.0075)))*step(0.45, fract((P.x + P.y + P.z)*95.0))*(1.0 - smoothstep(0.0008, 0.002, fw)) : 0.0; c = mix(c, vec3(0.32, 0.22, 0.14), st*0.7); c *= mix(0.35, 1.0, aoK)*(1.0 - 0.5*a2.g);
   alb += c*mt.y; hRough += mt.y*(0.5 + 0.2*grain); hH += mt.y*(0.0005*grain - 0.0004*a2.g); }
 float en = mt.z + mt.w; if(en > 0.004){ // gauntlet: dark steel, energy lines, crystal
   vec2 vn = veins(P); float pulse = 0.75 + 0.5*vnoise(vec3(vn.y*26.0 + uTime*7.0, P.x*30.0, uTime*5.0)) + 0.35*smoothstep(0.72, 0.95, vnoise(vec3(P.y*14.0 - uTime*9.0, 3.0, uTime*2.5))); float g = uGlow*pulse;
   vec3 cy = vec3(0.10, 0.72, 0.95); vec3 c = mix(vec3(0.026, 0.031, 0.033), vec3(0.075, 0.088, 0.093), dirt); c = mix(c, vec3(0.25, 0.30, 0.31), smoothstep(0.2, 0.55, cvx + 0.1*(grain-0.5))*0.7); alb += c*mt.z; hRough += mt.z*(0.34 + 0.18*grain); hMetal += mt.z*0.55; float w = max(0.0008, fw*0.42);
   float core = 1.0 - smoothstep(w*0.6, w*1.7, vn.x), halo = exp(-vn.x*190.0)*0.2 + exp(-vn.x*45.0)*0.014; hEmis += mt.z*g*mix(0.55, 1.0, smoothstep(0.93, 0.96, P.y))*(cy*halo*1.5 + mix(cy, vec3(0.62, 1.0, 1.05), 0.4)*core*1.7);
   float inner = smoothstep(0.35, 0.8, -normalize(vRN).x)*step(P.y, 0.925); hEmis += mt.z*g*cy*inner*(0.30*exp(-length(vec2(P.y - 0.885, P.z + 0.012))*28.0) + 0.05);
   float fr = pow(max(0.0, 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)))), 2.0); alb += mt.w*vec3(0.05, 0.22, 0.27); hRough += mt.w*0.12; hEmis += mt.w*g*(cy*(0.16 + 0.5*fr) + vec3(0.4, 0.95, 1.05)*smoothstep(0.2, 0.6, cvx)*0.55); }
 diffuseColor.rgb = alb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(hRough, 0.08, 1.0);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = hMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = bumpN(-vViewPosition, normal, hH);').replace('#include <lights_fragment_maps>', SHADE).replace('#include <lights_fragment_begin>', LAMPS)
      .replace('#include <aomap_fragment>', GROUND + ' reflectedLight.indirectDiffuse *= 0.8*hAO*hUp; reflectedLight.indirectSpecular *= hAO*hAO*hUp; reflectedLight.directDiffuse *= hSun*mix(1.0, hAO, 0.4)*hDir; reflectedLight.directSpecular *= mix(0.4, 1.0, hAO)*hDir;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += hEmis;');
  };
  m.customProgramCacheKey = () => 'heroArmour'; return { material: m, uniforms: u };
}

/** Folds of the cowl from the rest position, same drawing as `scarf` in the sculpt (keep in sync): x phase, y 0..1 from neck to hem, z depth. Creases drawn per pixel stay sharp on a light mesh. */
const FOLD = `vec3 cowlFold(vec3 p){ float z = p.z - 0.004, f = atan(p.x, -z), c = cos(f), s = sin(f), sq = sqrt(c*c + 0.05), cf = 0.5*(sq + c), cb = 0.5*(sq - c);
 vec2 a = vec2(0.083 + 0.017*cf, 1.617 - 0.043*c + 0.03*cb - 0.007*s*s + 0.005*sin(f*2.0 + 1.0)), d; float bl = max(0.0, cos(f + 2.3)); bl *= bl; d = vec2(0.226 - 0.072*cf*cf - 0.05*cb*cb + 0.02*bl + 0.006*sin(f*2.0 + 0.7), 1.552 - 0.107*cf - 0.104*cb - 0.062*bl + 0.006*sin(f*3.0 - 0.6)) - a;
 float q = clamp(dot(vec2(length(vec2(p.x, z)), p.y) - a, d)/dot(d, d), 0.0, 1.0); return vec3(q*(3.9 - 0.45*cf + 0.5*cb + 0.35*s) + f/6.2831853 + 0.17*sin(f*2.0 - 0.8) + 0.11*sin(f*3.0 + 1.9) + 0.04*sin(f*5.0 + 0.4) + 0.2*sin(q*5.2 + 2.2*s + 0.6), q, 0.5 + 0.5*sin(4.2*s - 2.6*c + q*9.0)); }`;
/** Red wool of the cowl: deep folds, dark creases, fine weave. Colours follow cape.js, the two are one cloth. */
function clothMaterial(ctx, u) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_HEAD).replace('#include <begin_vertex>', '#include <begin_vertex>\nvRP = position; vRN = normal; vMat = aMat; vInfo = aInfo; vAO = ao;');
    s.uniforms.uOnHero = ctx.uniforms.uOnHero; s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n#if NUM_POINT_LIGHTS > 0\nuniform float uOnHero[ NUM_POINT_LIGHTS ];\n#endif\n${NOISE}\n${FRAG_HEAD}\n${FOLD}`)
      .replace('#include <map_fragment>', `vec3 W = pow(abs(normalize(vRN)), vec3(6.0)); W /= W.x + W.y + W.z; vec4 a1 = triW4(vRP*2.6, W), a2 = triW4(vRP*9.0, W); vec3 fo = cowlFold(vRP); float rd = abs(sin(3.14159265*fo.x)), body = smoothstep(0.0, 0.06, fo.y)*smoothstep(1.0, 0.94, fo.y), crease = (1.0 - smoothstep(0.02, 0.45 + 0.25*fo.z, rd + 0.25*(a1.b - 0.5)))*body*(0.35 + 0.65*fo.z);
 hAO = vAO*(1.0 - 0.55*crease); float k = smoothstep(0.2, 0.95, vAO)*(1.0 - 0.7*crease);
 vec3 c = mix(vec3(0.030, 0.0038, 0.0032), vec3(0.32, 0.045, 0.034), k*(0.66 + 0.5*a1.b)); c *= 0.8 + 0.4*a2.a; c = mix(c, vec3(0.55, 0.13, 0.085), smoothstep(0.80, 1.0, rd)*body*smoothstep(0.6, 0.95, vAO)*0.28); diffuseColor.rgb = c;
 hH = 0.0006*a2.a + 0.0012*a1.b + 0.0016*body*sin(fo.x*12.566 + 1.6*sin(vRP.x*21.0) + 3.0*a1.b);`)
      .replace('#include <normal_fragment_maps>', 'normal = bumpN(-vViewPosition, normal, hH);').replace('#include <lights_fragment_maps>', SHADE).replace('#include <lights_fragment_begin>', LAMPS)
      .replace('#include <aomap_fragment>', 'float hUp = mix(0.3, 1.25, smoothstep(-0.6, 0.9, inverseTransformDirection(normal, viewMatrix).y)); reflectedLight.indirectDiffuse *= hAO*hUp; reflectedLight.indirectSpecular *= 0.6*hAO*hAO*hUp; reflectedLight.directDiffuse *= mix(1.0, hAO, 0.6);');
  };
  m.customProgramCacheKey = () => 'heroCloth'; return m;
}

/** Restless arcs crawling over the gauntlet: its own surface once more, pushed outwards by noise and drawn additively. */
function arcMaterial(u) {
  return new THREE.ShaderMaterial({ uniforms: { uTime: u.uTime, uGlow: u.uGlow }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: `#include <common>
#include <skinning_pars_vertex>
uniform float uTime; varying vec3 vP, vN, vV; varying float vO;
${NOISE}
void main(){
 #include <beginnormal_vertex>
 #include <skinbase_vertex>
 #include <skinnormal_vertex>
 #include <begin_vertex>
 float k = vnoise(position*34.0 + vec3(uTime*2.0, -uTime*5.0, 0.0)), outer = smoothstep(-0.3, 0.9, normal.x); vO = outer*k; transformed += normal*(0.0025 + 0.034*outer*k*k*smoothstep(0.93, 0.99, position.y));
 #include <skinning_vertex>
 vec4 mv = modelViewMatrix*vec4(transformed, 1.0); vN = normalMatrix*objectNormal; vV = -mv.xyz; vP = position; gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `${NOISE}
uniform float uTime, uGlow; varying vec3 vP, vN, vV; varying float vO;
float ridge(vec3 p){ return 1.0 - abs(2.0*vnoise(p) - 1.0); }
void main(){
 float fr = 1.0 - abs(dot(normalize(vN), normalize(vV))), r = ridge(vP*vec3(58.0, 27.0, 58.0) + vec3(0.0, uTime*4.3, uTime*1.1)), r2 = ridge(vP*vec3(110.0, 60.0, 110.0) - vec3(uTime*3.0, uTime*7.0, 0.0));
 float on = smoothstep(0.42, 0.75, vnoise(vP*15.0 + vec3(0.0, uTime*3.3, uTime*2.1))), arc = pow(r*(0.82 + 0.18*r2), 13.0)*on, haze = pow(fr, 3.0)*0.05 + 0.10*vO*on*fr;
 vec3 c = vec3(0.10, 0.70, 0.92)*(arc*1.1 + haze) + vec3(0.5, 0.95, 1.0)*arc*arc*1.2; gl_FragColor = vec4(c*uGlow, 1.0); }` });
}

export async function createHeroModel(ctx, rig) {
  // --- helper bones, appended after the rig's own so skin indices of the shared rig stay valid
  const names = [...rig.names], bones = { ...rig.index }, B = { ...rig.bones }, list = rig.names.map((n) => rig.bones[n]), rest = rig.names.map((n) => rig.rest[n]);
  const addBone = (n, parent, at) => { const b = new THREE.Bone(); b.name = n; b.position.copy(at).sub(rig.rest[parent]); rig.bones[parent].add(b); bones[n] = names.length; names.push(n); B[n] = b; list.push(b); rest.push(at.clone()); return b; };
  for (const [n, p, at] of HELPERS) addBone(n, p, rig.rest[at]); for (const n in FREE) { const [p, x, y, z] = FREE[n]; addBone(n, p, new V(x, y, z)); }
  const skeleton = new THREE.Skeleton(list, rest.map((r) => new THREE.Matrix4().makeTranslation(-r.x, -r.y, -r.z)));

  const res = await sculptAll(bones), body = JOBS.filter((j) => j[0] !== 'scarf'), object = new THREE.Group(); object.name = 'hero'; const look = armourMaterial(ctx), cloth = clothMaterial(ctx, look.uniforms);
  const add = (geo, mat, name) => { const m = new THREE.SkinnedMesh(geo, mat); m.name = name; m.frustumCulled = false; m.bind(skeleton, new THREE.Matrix4()); object.add(m); return m; };
  const mesh = add(assemble(res, body, bones, names), look.material, 'armour'), scarf = add(assemble(res, [['scarf', 'R']], bones, names), cloth, 'scarf'); rig.root.add(object); ctx.castDynamic(object);
  // the arcs live in the effects scene but follow the same bones
  const arcs = new THREE.SkinnedMesh(assemble(res, [['gauntlet', 'R'], ['palmR', 'R']], bones, names), arcMaterial(look.uniforms)); arcs.name = 'gauntletArcs'; arcs.frustumCulled = false; arcs.bindMode = THREE.DetachedBindMode; arcs.bind(skeleton, new THREE.Matrix4()); ctx.fx.add(arcs);

  // --- helper bones and secondary motion (bones resolved once: nothing is allocated per frame)
  const I = new Q(), down = new V(0, -1, 0), d = new V(), q = new Q(), ax = new V(1, 0, 0), u = look.uniforms, st = { cast: 0, sway: 0, swayV: 0, px: 0, py: 0, pz: 0, first: true };
  const HALF = [], sides = []; // [helper, bone it follows, share]
  for (const s of 'LR') { for (const [h, b, k] of [['hipH', 'thigh', 0.5], ['kneeH', 'shin', 0.55], ['shoH', 'arm', 0.5], ['elbH', 'fore', 0.5], ['wriH', 'hand', 0.5]]) HALF.push([B[h + s], B[b + s], k]); sides.push({ arm: B['arm' + s], pau: B['pau' + s], thigh: B['thigh' + s], tas: B['tas' + s], flex: 0 }); }
  /** Follow the direction a limb points in, but not its twist. */
  const swing = (bone, limb, k) => { d.copy(down).applyQuaternion(limb.quaternion); q.setFromUnitVectors(down, d); bone.quaternion.slerpQuaternions(I, q, k); };
  function joints() {
    for (let i = 0; i < HALF.length; i++) HALF[i][0].quaternion.slerpQuaternions(I, HALF[i][1].quaternion, HALF[i][2]);
    for (let i = 0; i < 2; i++) { const s = sides[i]; swing(s.pau, s.arm, 0.5); d.copy(down).applyQuaternion(s.thigh.quaternion); s.flex = Math.atan2(-d.z, -d.y); swing(s.tas, s.thigh, s.flex > 0 ? 0.88 : 0.45); } // flex: hanging 0, thigh forward +90 degrees
    const l = sides[0].flex, r = sides[1].flex; B.loin.quaternion.setFromAxisAngle(ax, clamp(0.42 * Math.max(l, r, 0), 0, 0.75)); B.skirt.quaternion.setFromAxisAngle(ax, clamp(l < 0 ? l * 0.8 : l * 0.12, -0.9, 0.3) + st.sway * 0.5); B.pouch.quaternion.setFromAxisAngle(ax, clamp(l * 0.2, -0.3, 0.25) + st.sway);
  }
  /** Pouch and coat plate hang on a soft spring: speed drags them back, a step or a landing throws them up. */
  function sway(dt) {
    const p = rig.root.position, y = p.y + B.hips.position.y, f = rig.root.rotation.y, vf = -((p.x - st.px) * Math.sin(f) + (p.z - st.pz) * Math.cos(f)), vy = y - st.py; st.px = p.x; st.pz = p.z; st.py = y;
    if (st.first || dt <= 0) { st.first = false; return; } const to = clamp(-0.028 * clamp(vf / dt, -14, 14) + 0.09 * clamp(vy / dt, -6, 6), -0.42, 0.3), h = Math.min(dt, 1 / 30);
    st.swayV += ((to - st.sway) * 130 - st.swayV * 11) * h; st.sway = clamp(st.sway + st.swayV * h, -0.5, 0.35);
  }
  const reset = () => { st.cast = st.sway = st.swayV = 0; st.first = true; joints(); }; reset();
  const each = (f) => Object.fromEntries(Object.entries(res).map(([k, r]) => [k, f(r)]));
  return {
    object, mesh, scarf, arcs, bones: B, uniforms: u, stats: { ms: each((r) => Math.round(r.ms)), tris: each((r) => r.index.length / 3), total: (mesh.geometry.index.count + scarf.geometry.index.count + arcs.geometry.index.count) / 3 },
    update(dt, t, hero) {
      sway(dt); joints(); const s = hero?.state, shot = hero?.shotT ?? 9, pulse = shot < 0.15 ? 1 - shot / 0.15 : 0; st.cast = damp(st.cast, s === 'shield' || s === 'vortex' ? 1 : 0, 11, dt);
      const flicker = 1 + 0.16 * Math.sin(t * 23) * Math.sin(t * 37.3 + 1.3) * Math.sin(t * 11.1); u.uGlow.value = (1 + 0.9 * st.cast + 0.5 * sat(hero?.block || 0) + 2.2 * pulse) * flicker; u.uTime.value = t; arcs.visible = object.visible && rig.root.visible;
    },
    reset,
  };
}
