// Water thrown into the air. One instance = one burst (a crown, or a fan to one side): a few cards that play the simulated water of
// waterSprite.js, real droplets flying round them and patches of fog rolling at the foot. The whole flight is computed in the vertex shader;
// emitting a burst writes 20 floats, nothing else.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { bake } from '../lib/texgen.js';
import { COLS, ROWS } from './waterSprite.js';
import { Pool } from './waterPool.js';

const CARDS = 8, DROPS = 130, PUFFS = 8;

/** R: fine droplets, G: soft noise (0.5 is the mean) for streaks and patches of fog, B: billowing cloud, A: sparse larger drops. Tiles. */
export function sprayTexture(renderer) {
  return bake(renderer, { size: 512, glsl: /* glsl */ `
    float dots(vec2 uv, float n, float fill, float seed){ vec2 p = uv*n, c = floor(p); float s = 0.0;
      for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g = c + vec2(i,j); vec3 h = hash33(vec3(nz_mod2(g, vec2(n)), seed)), k = hash33(vec3(nz_mod2(g, vec2(n)), seed+5.0)); if(h.z > fill) continue; vec2 d = p - g - 0.15 - 0.7*h.xy; float r = mix(0.16, 0.42, k.x*k.x); s = max(s, smoothstep(r, r*0.35, length(d*vec2(1.0, mix(0.55, 1.0, k.z))))*mix(0.35, 1.0, k.y)); }
      return s; }
    vec4 texel(vec2 uv){
      float w = pnoise(uv*vec2(5.0), vec2(5.0)), w2 = pnoise(uv*vec2(4.0)+7.3, vec2(4.0));
      float clump = smoothstep(-0.35, 0.65, pfbm(uv*6.0 + 0.4*w, vec2(6.0), 4)*1.6);
      float fine = max(dots(uv, 96.0, 0.55, 1.0), max(dots(uv, 150.0, 0.6, 2.0)*0.75, dots(uv, 58.0, 0.3, 3.0))) * mix(0.35, 1.0, clump);
      float a = 0.5, s = 0.0; vec2 p = uv*4.0 + 0.35*vec2(w, w2), per = vec2(4.0); for(int i=0;i<5;i++){ s += a*abs(pnoise(p, per)); p *= 2.0; per *= 2.0; a *= 0.52; } float cloud = clamp(1.0 - s*1.75, 0.0, 1.0);
      float soft = clamp(0.5 + 1.25*pfbm(uv*6.0 + 0.6*vec2(w2, w) + 3.1, vec2(6.0), 5), 0.0, 1.0); return vec4(fine, soft, cloud, dots(uv, 26.0, 0.32, 9.0)); }` });
}

const VERT = /* glsl */ `
#include <common>
attribute vec4 aE;                       // element number, place in its group 0..1, unused, random
attribute vec4 iA, iB, iC, iD, iE;       // iA: position, birth | iB: size, life, seed, half sector | iC: push x, push z, ring radius, direction | iD: up, out, drag, strength of the cards | iE: cyan, number of cards (negative: fine spray), amount of drops, puffs
uniform float uNow; uniform vec2 uResolution; uniform vec3 uSunDir, uCamPos;
varying vec2 vP; varying vec4 vC, vK, vF; varying vec2 vL; varying vec3 vV; // vC: sun direction on the card, frame, alpha | vK: kind, age 0..1, random, random | vF: cell, next cell | vL: light, cyan | vV: view position
${NOISE}
float D, E, X, AGE;                      // drag, distance travelled per m/s of launch speed, speed left, age
vec3 fly(vec3 vel, float fall){ return vec3(vel.x*E, vel.y*E - fall*9.8*(AGE - E)/D, vel.z*E); }
vec3 speed(vec3 vel, float fall){ return vec3(vel.x*X, vel.y*X - fall*9.8*E, vel.z*X); }
void main(){
  float age = AGE = uNow - iA.w, kind = position.z, S = iB.x, cards = abs(iE.y); vP = position.xy; vC = vK = vF = vec4(0.0); vL = vec2(0.0); vV = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if(age < 0.0 || age > iB.y*2.6) return; if(kind < 1.5 ? iE.z <= 0.0 : kind < 2.5 ? (iD.w <= 0.0 || aE.x > cards - 0.5) : iE.w <= 0.0) return;
  vec3 h = hash33(vec3(aE.x, iB.z, kind)), g = hash33(vec3(aE.x, iB.z + 57.0, kind + 11.0)); if(kind < 1.5 && h.z > iE.z) return; float life = iB.y; D = iD.z;
  float place = kind > 1.5 && kind < 2.5 ? (aE.x + 0.5 + (h.x - 0.5)*0.7)/cards : aE.y + (h.x - 0.5)*0.07, az = iC.w + (place*2.0 - 1.0)*iB.w; vec2 dir = vec2(-sin(az), -cos(az)); float up = iD.x, o = iD.y, w, len, al = 1.0, rad = iC.z*mix(0.7, 1.15, h.y);
  float side = iB.w < 3.0 ? abs(place*2.0 - 1.0) : 0.0; up *= mix(1.0, 0.6, side*side); // the sides of a fan are thrown lower than its middle
  if(kind < 1.5){ life *= mix(0.8, 2.4, g.z*g.z); D *= mix(0.2, 0.8, g.y); up *= mix(0.22, 0.85, g.x*g.x); o *= mix(0.1, 1.15, h.y); } else if(kind < 2.5) life *= mix(0.9, 1.25, g.y); else { life *= mix(1.1, 2.0, g.y); up *= mix(0.02, 0.10, g.x); o *= mix(0.55, 1.0, h.y); D *= 0.85; }
  float k = age/life; if(k >= 1.0) return; X = exp(-D*age); E = (1.0 - X)/D; vec3 at = iA.xyz + vec3(dir.x*rad, 0.0, dir.y*rad), push = vec3(iC.x, 0.0, iC.y), p; vec4 mv; vec2 ax; float vary = aE.w; vec3 sun = (viewMatrix*vec4(uSunDir, 0.0)).xyz;
  if(kind > 1.5 && kind < 2.5){ // a card stands on the foot of the burst and reaches to its highest finger, leaning the way the water flies
    float fine = step(iE.y, 0.0), fr = k*${COLS - 1}.0, f0 = min(floor(fr), ${COLS - 2}.0), row = fine*2.0 + step(0.5, h.z), fl = g.z > 0.5 ? -1.0 : 1.0; vec3 tip = vec3(dir.x*o*mix(0.7, 1.2, h.y), up*mix(0.72, 1.0, g.x), dir.y*o*mix(0.7, 1.2, h.y)) + push, foot = vec3(tip.x*0.3, 0.0, tip.z*0.3); vec3 P1 = at + fly(tip, 1.0), P0 = at + fly(foot, 0.0), see = vec3(normalize(uCamPos.xz - P0.xz + 1e-4), 0.0).xzy; float ahead = dot(P1 - P0, see); P1 -= see*ahead*0.9; P0 += see*ahead*0.45; P1 += see*ahead*0.45; // seen from the front it stands upright instead of falling over towards the camera
    vec4 a = viewMatrix*vec4(P0, 1.0), b = viewMatrix*vec4(P1, 1.0); vec2 q = b.xy - a.xy; float l = length(q), tall = length(tip)*E; ax = l > 1e-3 ? q/l : vec2(0.0, 1.0); ax = normalize(vec2(clamp(ax.x, -0.6, 0.6), max(ax.y, 0.35))); mv = mix(a, b, 0.544); p = mix(P0, P1, 0.5); len = max(l, tall*0.35)*0.585; w = tall*mix(0.50*clamp(0.35 + 0.75*iD.y/iD.x, 0.5, 1.1), 0.58, fine)*mix(0.85, 1.15, vary) + iC.z*0.5; al = iD.w*smoothstep(0.0, 0.03, k);
    vF = vec4(f0, row, f0 + 1.0, fl); vC.xy = vec2(dot(sun.xy, vec2(ax.y, -ax.x))*fl, dot(sun.xy, ax))/max(length(sun.xy), 0.1); vC.z = fr - f0; }
  else {
    vec3 vel = vec3(dir.x*o, up, dir.y*o) + push; float fall = kind > 2.5 ? 0.4 : 1.0; p = at + fly(vel, fall); vec3 v = speed(vel, fall); if(kind < 1.5 && p.y < 0.012 && age > 0.05) return;
    mv = viewMatrix*vec4(p, 1.0); vec3 vv = (viewMatrix*vec4(v, 0.0)).xyz; vec2 a = vv.xy - mv.xy*(vv.z/min(mv.z, -0.05)); float sp = length(a); ax = sp > 1e-4 ? a/sp : vec2(0.0, 1.0);
    if(kind < 1.5){ w = min(sqrt(S), 1.1 + max(S - 2.0, 0.0))*mix(0.0032, 0.0098, vary*vary*vary*vary)*mix(1.0, 0.75, k) + 0.0016; len = w + min(sp*0.0032, w*3.5); al = 1.0 - smoothstep(0.65, 1.0, k); }
    else { w = S*mix(0.11, 0.28, vary)*(0.4 + 1.5*sqrt(k)); len = w*mix(0.8, 0.42, k); mv = viewMatrix*vec4(p.x, max(p.y, 0.0) + len*0.4, p.z, 1.0); al = iE.w*smoothstep(0.0, 0.08, k)*(1.0 - smoothstep(0.25, 1.0, k)); ax = vec2(0.0, 1.0); vC.xy = sun.xy/max(length(sun.xy), 0.1); }
  }
  float vZ = -mv.z; if(vZ < 0.12) return; float px = 2.0*vZ/(projectionMatrix[1][1]*uResolution.y), mn = 0.75*px; if(kind < 1.5 && w < mn){ al *= max(0.3, w/mn); w = mn; } len = max(len, kind < 1.5 ? w : 0.0);
  vec2 across = vec2(ax.y, -ax.x); if(kind > 1.5) across = vec2(1.0, 0.0); // cards are sheared, not turned: their foot stays level with the water
  mv.xy += ax*position.y*len + across*position.x*w; vV = mv.xyz; gl_Position = projectionMatrix*mv;
  al *= smoothstep(kind < 1.5 ? 0.12 : 0.6, kind < 1.5 ? 0.5 : 2.0, vZ); vC.w = al; vK = vec4(kind, k, vary, fract(h.x*7.0 + g.z));
  // the low sun behind the spray makes it glow; away from the sun mostly the sky lights it
  float ph = max(dot(normalize(p - uCamPos), uSunDir), 0.0); vL = vec2((0.34 + 0.75*ph*ph + 1.5*pow(ph, 9.0))*(1.0 + 0.5*dot(dir, normalize(uSunDir.xz))), iE.x); }`;

const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D;
varying vec2 vP; varying vec4 vC, vK, vF; varying vec2 vL; varying vec3 vV;
uniform sampler2D uAtlas, uSpray, uDepthTex; uniform vec2 uResolution; uniform vec3 uSunCol, uAmb, uCyan, uFire; uniform vec4 uCore; // uCore: the beast's glowing core, brightness
void main(){
  float kind = vK.x, k = vK.y, a, b, sun = vL.x; vec3 amb = uAmb; vec2 p = vP, r = vec2(vK.w, fract(vK.w*17.0 + vK.z*5.0));
  if(kind < 1.5){ float d = dot(p, p); if(d > 1.0) discard; a = (1.0 - d)*(1.0 - d*0.4)*mix(0.6, 1.0, vK.z); b = 1.25 + 1.5*pow(vK.w, 5.0); sun = min(sun, 1.7); }
  else if(kind < 2.5){ vec2 u = clamp(vec2(p.x*vF.w, p.y)*0.5 + 0.5, 0.004, 0.996), z = 1.0/vec2(${COLS}.0, ${ROWS}.0), u0 = (vec2(vF.x, vF.y) + u)*z, u1 = (vec2(vF.z, vF.y) + u)*z; float lod = vF.y < 1.5 ? 0.6 : 0.0; vec4 t = mix(texture2D(uAtlas, u0, lod), texture2D(uAtlas, u1, lod), vC.z); float lit = t.b - texture2D(uAtlas, u0 + vC.xy*0.02*z).b;
    if(vF.y < 1.5){ // froth that tears into clumps, some bright, some in the shade
      float br = texture2D(uSpray, p*vec2(0.30, 0.24) + r).g, tear = br*0.6 + texture2D(uSpray, p*vec2(0.85, 0.6) + r.yx).g*0.4, cut = 0.14 + 0.40*k; vec4 d1 = texture2D(uSpray, p*vec2(0.24, 0.17) + r), d2 = texture2D(uSpray, p*vec2(0.52, 0.36) + r.yx + 0.37); float drops = max(max(d1.r, d2.r*0.8), max(d1.a, d2.a)), mass = t.r*(0.30 + 1.35*tear), blob = smoothstep(cut, cut + 0.22, mass + 0.60*(drops - 0.55)); a = max(blob*(0.16 + 0.80*drops)*(0.55 + 0.45*smoothstep(0.1, 0.5, mass)) + 0.16*smoothstep(cut, cut + 0.4, mass), t.g*0.8*(0.3 + 0.7*drops)); // single drops where it is thin, froth where it is thick
      b = 0.98 + 0.55*(t.a - 0.5)*blob + 0.25*(t.r - t.b) + 1.5*(br - 0.5) + 0.35*t.g; amb *= vec3(1.05, 1.0, 0.92); sun *= clamp(0.95 + 5.0*lit + 0.6*(1.0 - t.r) + 0.5*t.g, 0.15, 2.4); }
    else { // fine spray: the simulation gives the mass, streaks running outwards from the foot tear it into fingers
      if(t.b < 0.02 && t.g < 0.05) discard;
      vec2 q = vec2(p.x*vF.w, p.y*0.5 + 0.62), w = vec2(texture2D(uSpray, q*0.34 + r).g, texture2D(uSpray, q*0.34 + r.yx + 0.31).g) - 0.5; float rr = length(q), th = atan(q.x + w.x*0.55*rr, q.y + w.y*0.3), tip = smoothstep(0.22, 1.25, rr + w.y*0.3), veil = smoothstep(0.16, 0.5, k);
      float n1 = texture2D(uSpray, vec2(th*0.62 + r.x*7.0, rr*0.17 - k*0.09 + r.y)).g, n2 = texture2D(uSpray, vec2(th*1.25 + r.y*5.0, rr*0.55 - k*0.2 + r.x)).g, n = n1*0.6 + n2*0.4, er = tip*mix(0.50, 0.30, veil) + 0.26*k; // later the fingers melt into a veil
      a = smoothstep(0.02, 0.45, t.b)*smoothstep(er - 0.06, er + mix(0.30, 0.62, veil), n + 0.16*(t.r - t.b))*mix(0.92, 0.56, tip); vec4 g = texture2D(uSpray, vec2(p.x*0.42, p.y*0.5 - k*0.12) + r); float grain = g.r*smoothstep(0.02, 0.2, t.b); a = a*mix(1.0, 0.45 + 1.0*t.r, 0.6*(1.0 - 0.6*veil))*mix(1.0, smoothstep(0.10, 0.62, 0.62*g.r + 0.75*(g.g - 0.32)), 0.88*smoothstep(0.15, 0.75, tip))*smoothstep(-1.0, -0.62, p.y + 0.35*w.x) + (0.42*grain + 0.16*t.g)*(1.0 - 0.7*k); b = 0.60 + 0.60*n + 0.40*(t.r - 0.4*t.b) + 0.75*grain*(g.a > 0.1 ? -0.5 : 1.0); amb *= vec3(0.88, 1.0, 1.16); sun *= clamp(mix(1.15, 0.36, tip) + 1.0*lit + 1.5*(n - 0.5), 0.08, 2.0); } }
  else { // fog rolling over the water: soft patches, some in the sun, some in the shade
    vec2 q = vec2(p.x*0.17, p.y*0.12) + r; float n = texture2D(uSpray, q - vec2(0.0, k*0.05)).g*0.62 + texture2D(uSpray, q*2.6 + vec2(k*0.06, 0.0)).g*0.38, m = texture2D(uSpray, q*0.8 + 0.43).g, d = dot(p, p), er = 0.10 + 0.46*k;
    a = smoothstep(er, er + 0.62, (1.0 - d)*(0.25 + 1.35*mix(0.45, n, smoothstep(0.0, 0.25, k)))); b = 0.82 + 0.45*(n - 0.35) + 0.10*p.y; amb *= vec3(0.95, 1.0, 1.08); sun *= mix(0.28, 1.85, smoothstep(0.36, 0.68, m*0.7 + n*0.3 + 0.10*dot(p, vC.xy))); }
  float vZ = -vV.z; a *= vC.w; if(kind > 1.5){ float z = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r; a *= clamp((z - vZ)/0.3, 0.0, 1.0); }
  // the fire inside the beast lights the water round it and shines through what hangs in front of it
  vec3 cv = (viewMatrix*vec4(uCore.xyz, 1.0)).xyz, dv = vV - cv; float near = uCore.w*exp(-dot(dv, dv)*0.8), q = length(vV.xy*(cv.z/vV.z) - cv.xy); a *= 1.0 - 0.6*min(uCore.w, 1.0)*exp(-q*q*2.2)*step(vZ, -cv.z);
  if(a < 0.004) discard;
  vec3 c = (amb + uSunCol*sun + uFire*near)*b; float cy = smoothstep(0.62, 1.2, b); c = mix(c, vec3(0.10, 0.50, 0.78) + (uCyan*0.6 + vec3(0.7, 0.6, 0.4))*cy*cy, vL.y); a = min(a, 1.0); gl_FragColor = vec4(c*a, a*(1.0 - 0.55*vL.y));
}`;

export class Splash {
  constructor(ctx, { spray, atlas }, { max = 80, order = 6 } = {}) {
    const quads = []; const add = (kind, id, frac, lam, r) => quads.push([kind, id, frac, lam, r]); let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < PUFFS; i++) add(3, i, (i + 0.5) / PUFFS, 0, rnd()); for (let i = 0; i < CARDS; i++) add(2, i, (i + 0.5) / CARDS, 1, rnd());
    for (let i = 0; i < DROPS; i++) add(1, i, rnd(), 0, rnd());
    const n = quads.length, P = new Float32Array(n * 12), E = new Float32Array(n * 16), I = new Uint16Array(n * 6), C = [-1, -1, 1, -1, 1, 1, -1, 1];
    quads.forEach(([kind, ...e], i) => { for (let v = 0; v < 4; v++) { P.set([C[v * 2], C[v * 2 + 1], kind], (i * 4 + v) * 3); E.set(e, (i * 4 + v) * 4); } I.set([0, 1, 2, 0, 2, 3].map((q) => q + i * 4), i * 6); });
    const g = this.geometry = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aE', new THREE.BufferAttribute(E, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); this.pool = new Pool(g, ['iA', 'iB', 'iC', 'iD', 'iE'], max);
    const U = ctx.uniforms; this.uniforms = { uNow: { value: 0 }, uSpray: { value: spray }, uAtlas: { value: atlas }, uCore: { value: new THREE.Vector4(0, -99, 0, 0) }, uFire: { value: new THREE.Color(1.5, 0.5, 0.1) }, uDepthTex: U.uDepthTex, uResolution: U.uResolution, uSunDir: U.uSunDir, uCamPos: U.uCamPos, uSunCol: { value: new THREE.Color(0.74, 0.54, 0.46) }, uAmb: { value: new THREE.Color(0.235, 0.238, 0.30) }, uCyan: { value: new THREE.Color(0.12, 1.5, 2.9) } };
    const m = this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation });
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; ctx.fx.add(this.mesh); this.quads = n;
  }
  /**
   * x, y, z; up/out: launch speeds in m/s; drag: 1/s; life: seconds of the water body (drops live up to twice as long); size: scale of drops and foam in metres;
   * dir + sector: a fan towards that yaw with this half angle (default full circle); px, pz: extra push in m/s; ring: radius it starts from;
   * cards: number of water cards (up to 8), body: their strength, fine: fine spray instead of froth; puffs: opacity of the fog at the foot; amount: share of the drops; cyan: 0 water, 1 glowing blue.
   */
  emit({ x, y = 0, z, size = 1, up = 8, out = 4, drag = 6, life = 0.42, dir = 0, sector = Math.PI, px = 0, pz = 0, ring = 0.06, cards = 5, body = 1, fine = false, puffs = 0.3, cyan = 0, amount = 1, delay = 0 }) {
    const p = this.pool, i = p.take(delay + life * 2.6); p.set(i, 0, x, y, z, p.now + delay); p.set(i, 1, size, life, Math.floor(Math.random() * 9999), sector); p.set(i, 2, px, pz, ring, dir); p.set(i, 3, up, out, drag, body); p.set(i, 4, cyan, fine ? -cards : cards, amount, puffs);
  }
  update(dt) { this.mesh.visible = this.pool.update(dt); this.uniforms.uNow.value = this.pool.now; }
  clear() { this.pool.clear(); }
}
