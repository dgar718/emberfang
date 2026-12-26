// The wake of light behind a dash: a film on the water, two leaning sheets above it and a few hundred thin streaks. All of them follow the
// recorded path of the hero, so the wake also bends when he slides along the rim. Everything is computed from the time he passed each point.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { bake } from '../lib/texgen.js';

const NP = 40, STEP = 0.2, SEG = 44, STREAKS = 360;

/** One tile is 4 m along the wake and about 1.2 m across. R: soft bands, G: long wavy lines, B: short fine glints, A: branching filaments. */
export function wakeTexture(renderer) {
  return bake(renderer, { size: [1024, 512], aniso: 16, glsl: /* glsl */ `
    float lines(vec2 p, vec2 per, float sharp){ return pow(max(0.0, 1.0 - abs(pnoise(p, per))*1.6), sharp); }
    float bolt(vec2 uv, vec2 per, float seed, out float d){ // distance in metres to the zero line of a stretched noise
      vec2 q = uv + seed; q += vec2(0.035, 0.05)*vec2(pnoise(q*vec2(5.0, 4.0), vec2(5.0, 4.0)), pnoise(q*vec2(5.0, 4.0) + 3.7, vec2(5.0, 4.0))) + vec2(0.006, 0.016)*vec2(pnoise(q*vec2(26.0, 9.0), vec2(26.0, 9.0)), pnoise(q*vec2(26.0, 9.0) + 8.1, vec2(26.0, 9.0)));
      float e = 0.0015, n = pnoise(q*per, per); vec2 g = vec2(pnoise((q + vec2(e, 0.0))*per, per) - n, pnoise((q + vec2(0.0, e))*per, per) - n)/e; g /= vec2(4.0, 1.2); d = abs(n)/max(length(g), 0.35); return smoothstep(0.72, 0.94, abs(g.y)/max(length(g), 1e-3)); }
    vec4 texel(vec2 uv){
      float w = pnoise(uv*vec2(2.0, 3.0), vec2(2.0, 3.0)), w2 = pnoise(uv*vec2(5.0, 4.0) + 2.3, vec2(5.0, 4.0)); vec2 q = uv + vec2(0.0, 0.05*w + 0.016*w2);
      float soft = 0.5 + 0.62*pnoise(q*vec2(2.0, 8.0), vec2(2.0, 8.0)) + 0.42*pnoise(q*vec2(4.0, 17.0) + 1.3, vec2(4.0, 17.0)) + 0.24*pnoise(q*vec2(9.0, 38.0) + 2.9, vec2(9.0, 38.0));
      float brk = smoothstep(-0.3, 0.4, pnoise(uv*vec2(5.0, 9.0) + 1.7, vec2(5.0, 9.0))), brk2 = smoothstep(-0.05, 0.45, pnoise(uv*vec2(16.0, 24.0) + 4.7, vec2(16.0, 24.0)));
      float g = max(lines(q*vec2(2.0, 11.0), vec2(2.0, 11.0), 5.0)*(0.2 + 0.8*brk), lines(q*vec2(5.0, 23.0) + 0.7, vec2(5.0, 23.0), 5.0)*brk*0.7);
      float b = max(lines(q*vec2(10.0, 40.0), vec2(10.0, 40.0), 5.0)*brk2, lines(q*vec2(17.0, 64.0) + 0.3, vec2(17.0, 64.0), 4.0)*brk2*0.8);
      float d1, d2, d3, d4, h1 = bolt(uv, vec2(2.0, 2.0), 0.0, d1), h2 = bolt(uv, vec2(2.0, 3.0), 0.37, d2), h3 = bolt(uv, vec2(4.0, 5.0), 0.61, d3), h4 = bolt(uv, vec2(3.0, 3.0), 0.21, d4), v = 0.35 + 0.65*brk;
      float a = 0.0, near = 0.0; // main lines, then thin side branches that only live close to them
      a = max(a, h1*(smoothstep(0.013, 0.002, d1) + 0.4*exp(-d1*26.0))); a = max(a, v*h2*(smoothstep(0.011, 0.002, d2) + 0.36*exp(-d2*28.0))*0.9); a = max(a, (1.25 - v)*h4*(smoothstep(0.009, 0.002, d4) + 0.3*exp(-d4*30.0))*0.75); near = max(h1*smoothstep(0.2, 0.02, d1), h2*smoothstep(0.16, 0.02, d2)); a = max(a, near*(0.3 + 0.7*h3)*(0.7*smoothstep(0.008, 0.002, d3) + 0.18*exp(-d3*34.0)));
      return vec4(clamp(soft, 0.0, 1.0), clamp(g, 0.0, 1.0), clamp(b, 0.0, 1.0), clamp(a, 0.0, 1.0)); }` });
}

const PATH = /* glsl */ `
uniform vec4 uPath[${NP}]; uniform float uLen, uNow, uT0; uniform vec2 uDir; // x, z, unused, time he passed | length so far | launch direction
void path(float s, out vec2 P, out vec2 D, out float T){ s = clamp(s, 0.0, uLen); float i = clamp(floor(s/${STEP.toFixed(2)}), 0.0, clamp(ceil(uLen/${STEP.toFixed(2)}) - 1.0, 0.0, ${NP - 2}.0)); vec4 a = uPath[int(i)], b = uPath[int(i) + 1]; float l = max(min(${STEP.toFixed(2)}, uLen - i*${STEP.toFixed(2)}), 1e-3), f = clamp((s - i*${STEP.toFixed(2)})/l, 0.0, 1.0); P = mix(a.xy, b.xy, f); T = mix(a.w, b.w, f); D = b.xy - a.xy; D = length(D) > 1e-4 ? normalize(D) : uDir; }
float agePast(float T){ return max(uNow - T, uNow - uT0 - 0.15); }
float tall(float s, float age){ return (1.0 + 0.03*sin(s*1.9))*(1.0 - 0.72*smoothstep(0.2, 0.62, age)); } // the sheets sink onto the water behind him
`;

const SHEET_VERT = /* glsl */ `
#include <common>
uniform vec3 uCamPos; varying vec4 vS; varying vec4 vQ; varying float vZ; varying vec3 vW;
${PATH}
void main(){ // position: place along the path 0..1, across -1..1 or height 0..1, part (0 film, 1 and 2 sheets)
  float s = position.x*uLen, part = position.z, T; vec2 P, D; path(s, P, D, T); vec2 N = vec2(-D.y, D.x); float age = agePast(T), back = uLen - s; vec3 p; float y, near = 0.0;
  if(part < 0.5){ float w = 1.2*mix(0.5, 1.0, smoothstep(0.0, 0.9, back + 0.1)); p = vec3(P.x + N.x*position.y*w, 0.022, P.y + N.y*position.y*w); y = position.y*w/1.2; }
  else { float sd = part < 1.5 ? 1.0 : -1.0, H = 1.17*tall(s, age), h = position.y; float o = sd*(0.1 + 0.34*h*h + 0.05*sin(s*2.3 + part*2.0)); p = vec3(P.x + N.x*o, 0.015 + h*H, P.y + N.y*o); y = part*0.37 + pow(h, 1.35)*1.15; near = smoothstep(-0.25, 0.25, dot(uCamPos.xz - P, N)*sd/max(length(uCamPos.xz - P), 0.1)); }
  vec4 mv = viewMatrix*vec4(p, 1.0); vZ = -mv.z; vW = p; vS = vec4(s, y, position.y, part); vec3 V = normalize(uCamPos - p); vQ = vec4(age, back, near, part < 0.5 ? 1.0 : smoothstep(0.06, 0.4, abs(dot(V.xz, N)))); gl_Position = projectionMatrix*mv; }`;

const RAMP = /* glsl */ `vec3 ramp(float i){ return vec3(0.015, 0.16, 0.32)*min(i, 1.0) + vec3(0.052, 0.285, 0.455)*smoothstep(0.3, 1.2, i) + vec3(0.22, 0.86, 1.18)*smoothstep(1.0, 2.6, i) + vec3(0.72, 1.3, 1.6)*smoothstep(2.4, 4.8, i); }`;

const SHEET_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; varying vec4 vS; varying vec4 vQ; varying float vZ; varying vec3 vW; uniform sampler2D uWake, uDepthTex; uniform vec2 uResolution; uniform vec3 uCamPos; uniform float uNow, uGain, uSeed, uIsReflection;
${RAMP}
float n1(float x){ float i = floor(x), f = x - i; f = f*f*(3.0 - 2.0*f); return mix(fract(sin(i*127.1)*43758.545), fract(sin((i + 1.0)*127.1)*43758.545), f)*2.0 - 1.0; }
float curve(float s, float k){ return 0.62*n1(s*0.42 + k*13.7) + 0.13*n1(s*1.7 + k*7.1) + 0.045*n1(s*5.3 + k*3.3) + 0.016*n1(s*15.0 + k); }
float glow(float d, float w){ return smoothstep(w, w*0.25, d) + 0.34*exp(-d/(w*2.6)); }
// v: place across the sheet, m: metres per unit of v. Three long filaments that wander, cross and throw off short forks.
float bolts(float s, float v, float m, float seed, float age, float back){ float r = 0.0, open = mix(0.12, 1.0, smoothstep(0.0, 2.6, back)); // they meet at his foot and spread out behind him
  for(int j = 0; j < 3; j++){ float k = seed + float(j)*1.37, c = curve(s, k)*open, sl = (curve(s + 0.05, k)*open - c)*20.0*m, on = smoothstep(-0.5, 0.15, n1(s*0.8 + k*5.0) + 0.55 - 1.1*smoothstep(0.42, 0.85, age)); r = max(r, on*glow(abs(v - c)*m/sqrt(1.0 + sl*sl), 0.011)*(j == 0 ? 1.25 : 0.8));
    float cell = floor(s/0.9 + k), s0 = (cell - k + 0.15 + 0.4*fract(k*3.1 + cell*0.37))*0.9, x = s - s0, L = 0.3 + 0.35*fract(cell*0.61 + k); if(x > 0.0 && x < L){ float dir = fract(cell*0.53 + k*2.0) > 0.5 ? 1.0 : -1.0, b = curve(s0, k)*open + dir*x*(0.42 + 0.3*fract(cell*0.77))/m*(1.0 - 0.3*x/L) + 0.03*n1(s*9.0 + cell); r = max(r, on*(1.0 - x/L)*glow(abs(v - b)*m*0.93, 0.007)*0.85); } }
  return r; }
void main(){
  float s = vS.x, y = vS.y, part = vS.w, age = vQ.x, back = vQ.y, t = uNow; float sheet = step(0.5, part); vec2 o = vec2(uSeed + part*0.31, uSeed*1.7);
  float wob = texture2D(uWake, vec2(s*0.09 - t*0.10, y*0.4 + t*0.06) + o).r - 0.5; vec2 p = vec2(s*0.25, y + wob*0.08) + o;
  vec4 A = texture2D(uWake, p + vec2(t*0.34, t*0.05)), B = texture2D(uWake, p*vec2(1.63, 1.31) + vec2(-t*0.27, 0.37 - t*0.07));
  float body = smoothstep(0.0, 0.025, age)*(1.0 - smoothstep(0.11, 0.38, age + (A.r - 0.5)*0.24)); float web = smoothstep(0.09, 0.25, age)*(1.0 - smoothstep(0.36, 0.84, age + (B.r - 0.5)*0.30)); float hot = 0.66 + 1.28*exp(-back*0.55) + 0.9*exp(-age*24.0);
  float edge, glint; if(sheet < 0.5){ float u = abs(vS.z) + (A.r - 0.5)*0.4; edge = 1.0 - smoothstep(0.12, 0.72, u); glint = 1.0 - smoothstep(0.5, 1.0, u); } else { float h = vS.z + (A.r - 0.5)*0.38; edge = (1.0 - smoothstep(0.66, 0.98, h))*smoothstep(0.0, 0.05, vS.z + 0.03); glint = 1.0 - smoothstep(0.8, 1.0, h); }
  float start = smoothstep(0.0, 1.1, s + (B.r - 0.5)*1.3 + (A.r - 0.5)*0.8); float tip = smoothstep(0.0, 0.75, back + (A.r - 0.5)*0.9 - 0.08*sheet); edge *= start*tip; glint *= smoothstep(-0.1, 0.5, s)*tip;
  float soft = A.r*0.7 + B.r*0.6, ln = A.g*(0.3 + 1.0*B.r) + B.g*(0.2 + 0.8*A.r), fine = A.b*0.8 + B.b*0.6;
  float fill = mix(1.0, 0.22, smoothstep(1.4, 5.2, back + (B.r - 0.5)*2.0)); // solid light behind him, single streaks at the far end
  float i = body*hot*(edge*((0.13 + smoothstep(0.44, 1.02, soft)*0.95)*fill + ln*mix(1.25, 0.95, fill) + fine*0.25) + glint*A.b*B.b*2.2);
  vec2 q = vec2(s*0.25, y*0.8 + wob*0.05) + o*1.3; float f = texture2D(uWake, q).a; if(sheet < 0.5) f = max(f, 0.75*texture2D(uWake, q*vec2(0.8, 0.9) + 0.43).a); float er = smoothstep(0.32, 0.82, age); f = smoothstep(er*0.6, er*0.6 + 0.4, f*(0.5 + 0.8*B.r));
  float bz = bolts(s, sheet > 0.5 ? vS.z*2.0 - 1.0 : vS.z*1.25, sheet > 0.5 ? 0.55 : 0.95, uSeed*9.0 + part*2.3, age, back); i += smoothstep(0.10, 0.28, age + 0.05*min(back - 2.0, 2.0))*(1.0 - smoothstep(0.62, 0.9, age))*bz*start*tip*(sheet > 0.5 ? 1.2 : 2.9)*(0.55 + 0.9*A.r)*(1.0 - 0.5*er);
  i += web*(edge*(f*(sheet > 0.5 ? 0.6 : 1.15) + ln*0.35*(1.0 - er)) + glint*(A.b*B.r*0.9 + A.g*B.b*0.8)*(1.0 - 0.7*er))*(0.7 + 0.5*exp(-back*0.4));
  float k = vQ.w*uGain; if(sheet > 0.5){ float ahead = smoothstep(0.1, 0.9, back); k *= mix(1.0, 0.30, vQ.z*(1.0 - smoothstep(0.9, 2.2, back)))*mix(0.55, 1.0, ahead)*0.85; k *= 1.0 - 0.6*smoothstep(0.35, 0.6, age); }
  float z = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r; if(sheet > 0.5) k *= clamp((z - vZ)/0.18, 0.0, 1.0); else k *= smoothstep(0.2, 0.14, uCamPos.y + (vW.y - uCamPos.y)*z/vZ); // the film also covers the raised slabs
  k *= smoothstep(0.5, 1.7, vZ)*mix(1.0, 0.22, uIsReflection); // the water in front of the wake stays dark, only a hint of its mirror image
  i *= k; if(i < 0.006) discard; vec3 c = ramp(i); float a = clamp(i*0.72, 0.0, 0.78)*(sheet > 0.5 ? 0.78 : 0.95); gl_FragColor = vec4(c, a); }`;

const LINE_VERT = /* glsl */ `
#include <common>
attribute vec4 aR, aQ; uniform vec2 uResolution; uniform vec3 uCamPos; uniform float uGain, uIsReflection; varying vec2 vP; varying float vI;
${NOISE}
${PATH}
void main(){ // aR: place, length, height, side | aQ: brightness, width, phase, life
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vP = position.xy; vI = 0.0; float s0 = aR.x*7.3; if(s0 > uLen - 0.12) return; vec2 P, D; float T, T0; path(s0, P, D, T0); float age = agePast(T0), life = mix(0.24, 0.8, aQ.w*aQ.w); if(age < 0.0 || age > life) return; float k = age/life;
  float L0 = mix(0.16, 1.7, aR.y*aR.y*aR.y), L = L0*mix(1.0, 0.35, k*k), mid = s0 + 0.5*L0; float s = clamp(mid + (position.x)*0.5*L, 0.0, uLen - 0.1); path(s, P, D, T); vec2 N = vec2(-D.y, D.x);
  float H = tall(s, age), h = 0.03 + 1.04*aR.z*H; float spread = mix(1.15, 0.34, smoothstep(0.0, 0.35, aR.z)); float o = (aR.w*2.0 - 1.0)*spread + 0.05*sin(s*2.1 + aQ.z*40.0); vec3 p = vec3(P.x + N.x*o, h + 0.035*sin(s*1.7 + aQ.z*30.0)*step(0.02, aR.z), P.y + N.y*o);
  vec4 mv = viewMatrix*vec4(p, 1.0); if(-mv.z < 0.25) return; vec3 dv = (viewMatrix*vec4(D.x, 0.0, D.y, 0.0)).xyz; vec2 a = dv.xy - mv.xy*(dv.z/mv.z); float al = length(a); a = al > 1e-3 ? a/al : vec2(1.0, 0.0); float px = 2.0*(-mv.z)/(projectionMatrix[1][1]*uResolution.y);
  float w = mix(0.007, 0.024, aQ.y*aQ.y)*(1.0 - 0.45*k)*mix(0.45, 1.0, smoothstep(0.15, 1.0, L)), W = max(w, 1.1*px); mv.xy += vec2(-a.y, a.x)*position.y*W; gl_Position = projectionMatrix*mv;
  float fl = 0.55 + 0.9*vnoise(vec2(uNow*17.0 + aQ.z*90.0, aQ.z*37.0)); vI = (0.35 + 3.4*aQ.x*aQ.x*aQ.x*aQ.x)*fl*smoothstep(0.0, 0.05, age)*(1.0 - smoothstep(0.45, 1.0, k))*(w/W)*(0.6 + 0.9*exp(-(uLen - s)*0.5))*smoothstep(0.5, 1.8, -mv.z)*uGain*mix(1.0, 0.22, uIsReflection);
  vI *= 1.0 - 0.85*smoothstep(0.55, 0.85, abs(dot(normalize(uCamPos.xz - P), D)))*smoothstep(0.25, 0.5, h)*(1.0 - smoothstep(0.9, 2.2, uLen - s)); } // seen from behind the streaks leave the cape free
`;
const LINE_FRAG = /* glsl */ `precision highp float; varying vec2 vP; varying float vI; ${RAMP}
void main(){ float x = 1.0 - vP.x*vP.x, q = vP.y/(0.15 + 0.85*x), y = max(1.0 - q*q, 0.0); float i = 1.2*vI*x*x*y*y; if(i < 0.01) discard; gl_FragColor = vec4(ramp(i)*1.15, 0.25*clamp(i, 0.0, 1.0)); }`;

export class Trail {
  constructor(ctx, wake, { order = 2 } = {}) {
    const U = ctx.uniforms; this.path = Array.from({ length: NP }, () => new THREE.Vector4()); this.n = 0; this.now = 0; this.t0 = -9; this.live = false; this.on = false; this.head = new THREE.Vector3(); this.tail = new THREE.Vector3();
    this.uniforms = { uPath: { value: this.path }, uLen: { value: 0 }, uNow: { value: 0 }, uGain: { value: 1 }, uSeed: { value: 0 }, uT0: { value: 0 }, uDir: { value: new THREE.Vector2(0, -1) }, uWake: { value: wake }, uDepthTex: U.uDepthTex, uResolution: U.uResolution, uCamPos: U.uCamPos, uIsReflection: U.uIsReflection };
    const pos = [], idx = []; const strip = (part, lo, rows) => { const b = pos.length / 3; for (let i = 0; i <= SEG; i++) for (let j = 0; j <= rows; j++) pos.push(i / SEG, lo + (1 - lo) * (j / rows), part); for (let i = 0; i < SEG; i++) for (let j = 0; j < rows; j++) { const a = b + i * (rows + 1) + j, c = a + rows + 1; idx.push(a, c, c + 1, a, c + 1, a + 1); } };
    const geo = () => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx.slice()); pos.length = idx.length = 0; return g; }; strip(0, -1, 2); const film = geo(); strip(1, 0, 4); strip(2, 0, 4); const walls = geo();
    const blend = { transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, uniforms: this.uniforms };
    const sheet = (g, o, extra) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...blend, ...extra, vertexShader: SHEET_VERT, fragmentShader: SHEET_FRAG })); m.renderOrder = o; return m; }; this.film = sheet(film, order - 1, { depthTest: false }); this.sheet = sheet(walls, order);
    const l = new THREE.InstancedBufferGeometry(), R = new Float32Array(STREAKS * 4), Q = new Float32Array(STREAKS * 4); let s = 99; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < STREAKS; i++) { const low = i % 3 === 0; R.set([(i + rnd()) / STREAKS, rnd(), low ? 0.012 * rnd() : 0.04 + 0.96 * rnd() ** 0.8, rnd()], i * 4); Q.set([rnd(), rnd(), rnd(), rnd()], i * 4); }
    const V = []; for (let i = 0; i <= 6; i++) V.push(i / 3 - 1, -1, 0, i / 3 - 1, 1, 0); l.setAttribute('position', new THREE.Float32BufferAttribute(V, 3)); const I = []; for (let i = 0; i < 6; i++) I.push(i * 2, i * 2 + 2, i * 2 + 3, i * 2, i * 2 + 3, i * 2 + 1); l.setIndex(I);
    l.setAttribute('aR', new THREE.InstancedBufferAttribute(R, 4)); l.setAttribute('aQ', new THREE.InstancedBufferAttribute(Q, 4)); l.instanceCount = STREAKS;
    this.lines = new THREE.Mesh(l, new THREE.ShaderMaterial({ ...blend, vertexShader: LINE_VERT, fragmentShader: LINE_FRAG })); this.lines.renderOrder = order + 1;
    this.meshes = [this.film, this.sheet, this.lines]; for (const m of this.meshes) { m.frustumCulled = false; ctx.fx.add(m); } ctx.noReflect(this.film); this.warm = 4;
  }
  get age() { return this.now - this.t0; }
  _push(p) { const v = this.path[this.n++]; v.set(p.x, p.z, 0, this.now); }
  start(p, dir) { this.n = 0; if (dir) this.uniforms.uDir.value.set(dir.x, dir.z).normalize(); this.t0 = this.uniforms.uT0.value = this.now; this.on = true; this.live = true; this.uniforms.uLen.value = 0; this.uniforms.uSeed.value = Math.random(); this._push(p); this._push(p); this.head.copy(p); this.tail.copy(p); }
  /** Follow the hero: keep samples STEP apart, the last one always at his feet. */
  follow(p) {
    if (!this.on) return; let a = this.path[this.n - 2]; let dx = p.x - a.x, dz = p.z - a.y, d = Math.hypot(dx, dz);
    while (d > STEP && this.n < NP) { const h = this.path[this.n - 1], f = STEP / d; h.set(a.x + dx * f, a.y + dz * f, 0, a.w + (this.now - a.w) * f); this._push(p); a = h; dx = p.x - a.x; dz = p.z - a.y; d = Math.hypot(dx, dz); }
    if (d <= STEP) this.path[this.n - 1].set(p.x, p.z, 0, this.now); this.uniforms.uLen.value = (this.n - 2) * STEP + Math.min(d, STEP); this.head.set(p.x, 0, p.z);
  }
  stop() { this.on = false; this.t1 = this.now; }
  update(dt) {
    this.now += dt; this.uniforms.uNow.value = this.now; if (this.live && !this.on && this.now - this.t1 > 1.1) this.live = false; const on = this.live || this.warm > 0; if (this.warm > 0) this.warm--; for (const m of this.meshes) m.visible = on; // drawn (empty) in the first frames, so that nothing has to be compiled during play
    if (!this.live && this.now > 1000) { this.now = 0; this.t0 = -9; }
  }
  clear() { this.live = this.on = false; this.n = 0; this.uniforms.uLen.value = 0; }
}
