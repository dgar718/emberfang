// The waterfall: sheets of separate strands that fall in two steps, foam and droplets where they break, a pool, and drifting mist.
// The pattern is drawn over "seconds since the lip", not over height, so it speeds up and stretches on the way down like real water.
import * as THREE from 'three';
import { bake } from '../lib/texgen.js';
import { Particles } from '../fx/particles.js';
import { FALLS } from './ruinsSdf.js';
import { rng, sat, smooth, lerp } from '../lib/util.js';

// r: bunches of water, round head downstream and a fading tail upstream   g: fine threads   b: foam cells   a: broad, soft variation
const STRANDS = /* glsl */ `
float bunch(vec2 uv, vec2 n, float seed){ vec2 p = uv*n, ip = floor(p); float s = 0.0;
  for(int j=-1;j<=2;j++) for(int i=-1;i<=1;i++){ vec2 c = ip + vec2(i, j); vec3 h = hash33(vec3(mod(c, n), seed)), g = hash33(vec3(mod(c, n), seed + 40.0)); vec2 o = c + h.xy - p; float t = o.y, w = mix(0.16, 0.46, h.z*h.z), len = mix(0.9, 1.9, g.x);
    float bend = 0.10*sin(t*3.0 + g.y*6.28); float along = t > 0.0 ? pow(max(0.0, 1.0 - t/len), 1.5) : smoothstep(-0.14, 0.02, t); float wid = w*(t > 0.0 ? mix(1.0, 0.3, clamp(t/len, 0.0, 1.0)) : 0.8 + t*2.0); float d = abs(o.x + bend)/max(wid, 0.02); s = max(s, along*smoothstep(1.0, 0.1, d)*mix(0.45, 1.0, g.z)); } return s; }
vec4 texel(vec2 uv){ vec2 w = vec2(0.012*pnoise(uv*vec2(9.0, 4.0), vec2(9.0, 4.0)), 0.0); vec2 q = uv + w;
  float big = max(bunch(q, vec2(11.0, 7.0), 1.0), 0.8*bunch(q + 0.37, vec2(19.0, 11.0), 2.0)); float th = pridged(q*vec2(46.0, 5.0), vec2(46.0, 5.0), 4); float fine = bunch(q + 0.11, vec2(34.0, 17.0), 3.0);
  vec4 v = voronoi(q*vec2(26.0, 30.0) + 0.8*pfbm(q*8.0, vec2(8.0), 3), vec2(26.0, 30.0), 1.0); float broad = 0.5 + 0.75*pfbm(q*vec2(7.0, 2.0), vec2(7.0, 2.0), 4);
  return vec4(big, clamp(th*0.62 + fine*0.55, 0.0, 1.0), smoothstep(0.75, 0.05, v.x)*(0.55 + 0.45*v.z), clamp(broad, 0.0, 1.0)); }`;
// soft lumps of spray: four different ones
const PUFFS = `vec4 texel(vec2 uv){ vec2 c = floor(uv*2.0), p = fract(uv*2.0)*2.0 - 1.0; float s = dot(c, vec2(1.0, 2.0))*17.0, r = length(p), n = fbm(p*1.7 + s, 5), m = fbm(p*4.5 + s*1.7, 4); float a = smoothstep(0.92, 0.12, r + n*0.55 + m*0.18); a *= smoothstep(1.0, 0.8, r); return vec4(0.5 + 0.55*n + 0.3*m, a, a*a, 1.0); }`;

/** The same distance haze as the main picture, for things drawn after it. */
const FOG = /* glsl */ `uniform vec4 uFog; uniform vec3 uFogCol, uFogSun, uCamPos, uSunDir; uniform float uFogMax;
vec3 haze(vec3 c, vec3 wp){ vec3 v = wp - uCamPos; float d = length(v); vec3 dir = v/d; float k = uFog.y, ry = dir.y*k; float od = uFog.x*exp(-max(uCamPos.y - uFog.z, -2.0)*k)*(abs(ry) > 1e-4 ? (1.0 - exp(-d*ry))/ry : d); od = max(od - uFog.x*uFog.w, 0.0); float s = pow(max(dot(dir, uSunDir), 0.0), 6.0); return mix(c, mix(uFogCol, uFogSun, s), min(1.0 - exp(-od), uFogMax)); }`;
export function hazeUniforms(ctx) { const L = ctx.look; return { uFog: { value: new THREE.Vector4(L.fogDensity, L.fogFalloff, L.fogBase, L.fogStart) }, uFogCol: { value: L.fogColor }, uFogSun: { value: L.fogSun }, uFogMax: { value: L.fogMax }, uCamPos: ctx.uniforms.uCamPos, uSunDir: ctx.uniforms.uSunDir }; }

const VERT = /* glsl */ `attribute vec4 flow; attribute vec2 rim; varying vec4 vF; varying vec2 vR; varying vec3 vW; varying float vZ;
void main(){ vF = flow; vR = rim; vec4 w = modelMatrix*vec4(position, 1.0); vW = w.xyz; vec4 m = viewMatrix*w; vZ = -m.z; gl_Position = projectionMatrix*m; }`;
// flow: s lateral metres, seconds since the lip, foam 0..1, layer seed | rim: distance to the side of the stream, thinning
const FRAG = /* glsl */ `precision highp float; precision highp sampler2D; varying vec4 vF; varying vec2 vR; varying vec3 vW; varying float vZ;
uniform sampler2D tS, uDepthTex; uniform vec2 uResolution; uniform float uTime, uCover, uSoft, uBody, uAlpha, uRope; uniform vec3 uShade, uWhite, uRim; ${FOG}
// returns the brightness pattern; cov is how solid the water is there. The rock sends it down in ropes: the same places always run thick or thin,
// the ropes wander and spread a little on the way
float water(vec2 st, float se, out float body, out float cov){ float ph = st.y - uTime, x = st.x + 0.05*sin(st.y*3.7 + se*9.0 + st.x*1.7) + 0.02*sin(st.y*11.0 + st.x*5.0), rx = st.x + 0.09*st.y*sin(st.x*2.1 + se*20.0) + 0.05*sin(ph*2.0 + st.x);
  float rope = (texture2D(tS, vec2(rx*0.082 + se*0.29, 0.31 + st.y*0.025)).a - 0.5)*1.1 + (texture2D(tS, vec2(rx*0.21 + se*0.61, 0.77 + st.y*0.04)).a - 0.5)*1.0;
  float a = texture2D(tS, vec2(x*0.115 + se*0.37, ph*0.33), 0.6).r, b = texture2D(tS, vec2(x*0.24 + se*0.71 + 0.3, ph*0.47 + 0.37), 0.5).r, c = texture2D(tS, vec2(x*0.33 + se*0.13, ph*0.30 + 0.7), 0.4).g, c2 = texture2D(tS, vec2(x*0.71 + se*0.43, ph*0.47 + 0.2), 0.5).g, br = texture2D(tS, vec2(x*0.11 + se*0.53, ph*0.10 + 0.2)).a;
  body = max(a, b*0.8); cov = rope*uRope + (br - 0.5)*0.55 + (body - 0.40)*uBody + (c - 0.4)*0.18; return body*0.52 + c*0.42 + c2*0.22 + rope*0.70 + (br - 0.5)*0.4; }
void main(){
  if(vF.w > 1.5){ // the wet wall round the streams stays dark however thick the haze in front of it is; close up this film is not there
    float h = 1.0 - exp(-max(length(vW - uCamPos) - uFog.w, 0.0)*uFog.x), n = texture2D(tS, vF.xy*vec2(0.11, 0.09)).a; float al = min(h*6.0, 0.72)*smoothstep(0.0, 2.0, vR.x)*smoothstep(0.0, 1.2, vR.y)*mix(0.7, 1.0, n); al *= smoothstep(-0.1, 0.1, texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ); if(al < 0.004) discard; gl_FragColor = vec4(vec3(0.010, 0.026, 0.040)*(0.5 + n)*al, al); return; }
  float se = vF.w, body, body2, cov, cov2; vec2 st = vF.xy; float d = water(st, se, body, cov), d2 = water(st + vec2(0.04, -0.008), se, body2, cov2);
  float spray = texture2D(tS, vec2(st.x*0.8 + se, (st.y - uTime)*0.55)).b*0.6 + texture2D(tS, vec2(st.x*1.5 + se + 0.4, (st.y - uTime*0.95)*0.9)).b*0.6;
  float early = smoothstep(0.42, 0.0, st.y), late = smoothstep(0.5, 2.0, st.y); // glassy over the lip, broken further down
  float edge = smoothstep(0.0, 0.34 + 0.30*late, vR.x + (body - 0.5)*0.42 + (spray - 0.55)*(0.14 + 0.30*late)); float k = uCover + cov + vF.z*0.5 + early*0.25 - (1.0 - edge)*1.15 - vR.y; float al = smoothstep(0.10, 0.85, k + (spray - 0.4)*0.45*late); // frayed into drops at the sides
  float relief = clamp((d - d2)*2.4, -1.0, 1.0), lum = clamp((d - 0.22)*1.05 + 0.30*relief + 0.18*smoothstep(0.4, 1.3, k) + vF.z*(0.15 + 0.6*spray) + late*0.16*spray, 0.0, 1.35);
  vec3 c = mix(uShade, uWhite, lum); c += uRim*early*early*(0.3 + 0.7*d)*smoothstep(0.2, 0.8, k);
  al *= uAlpha*(1.0 - 0.35*early*(1.0 - body)); al *= smoothstep(0.0, uSoft, texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ + uSoft*0.4); if(al < 0.004) discard;
  gl_FragColor = vec4(mix(c, haze(c, vW), 0.25)*al, al); }`; // white water keeps its own colour far through the haze

const V0 = 3.0, G = 2.6; // m/s over the lip, m/s2: 12.8 m in 2.2 s
/** Path of one stream: list of [n out of the wall, y, seconds, foam]. */
function fallPath(n0, y0, y1, out, t0 = 0, v0 = V0, steps = 26, foam0 = 0) { const L = [], T = (-v0 + Math.sqrt(v0 * v0 + 2 * G * (y0 - y1))) / G; for (let i = 0; i <= steps; i++) { const t = (T * i) / steps; L.push([n0 + out * t, y0 - v0 * t - 0.5 * G * t * t, t0 + t, foam0 * Math.exp(-t * 4)]); } return L; }

/** ropes: [centre 0..1 across, half width, strength]: where the water runs thick; between them the rock shows. */
function sheet(o) { // o: path, top [s0, s1], bottom [s0, s1], seed, lift (metres in front of the path), cols, ropes
  const { path, cols = 22 } = o, P = [], F = [], E = [], I = [], { foot, R, N } = FALLS, r = rng(o.seed * 97 + 3), wob = Array.from({ length: cols + 1 }, () => (r() - 0.5) * 0.22), t0 = path[0][2], T = path[path.length - 1][2] - t0;
  path.forEach(([n, y, t, foam], j) => { const k = o.spread ? o.spread((t - t0) / T) : ((t - t0) / T) ** 1.3, a = lerp(o.top[0], o.bottom[0], k), b = lerp(o.top[1], o.bottom[1], k);
    for (let i = 0; i <= cols; i++) { const u = i / cols, s = a + (b - a) * u, m = n + o.lift + wob[i] * Math.min(1, (t - t0) * 1.5) + 0.10 * Math.sin(u * 9 + o.seed) - (o.bow || 0) * (2 * u - 1) ** 2, dy = o.sag ? o.sag(s) : 0; P.push(foot[0] + R[0] * s + N[0] * m, y + (j < 6 ? dy * (1 - j / 6) : 0), foot[2] + R[1] * s + N[1] * m); F.push(s + o.seed * 3.7, t, foam, (o.seed * 0.6180339) % 1); let q = (o.thin || 0) * sat((t - t0) / T); if (o.ropes) { q += o.gap ?? 0.52; for (const [c, w, k] of o.ropes) { const d = (u - c - 0.03 * Math.sin((t - t0) * 2.3 + c * 9)) / (w * (1 + (o.grow ?? 0.25) * sat((t - t0) / T))); q -= k * Math.exp(-d * d); } } E.push(Math.min(u, 1 - u) * (b - a), q); } });
  const w = cols + 1; for (let j = 0; j < path.length - 1; j++) for (let i = 0; i < cols; i++) { const a = j * w + i, b = a + 1, c = a + w, d = c + 1; I.push(a, c, b, b, c, d); }
  return { P, F, E, I };
}
function join(list) { const g = new THREE.BufferGeometry(), P = [], F = [], E = [], I = []; for (const s of list) { const o = P.length / 3; for (const v of s.P) P.push(v); for (const v of s.F) F.push(v); for (const v of s.E) E.push(v); for (const v of s.I) I.push(v + o); } g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('flow', new THREE.Float32BufferAttribute(F, 4)); g.setAttribute('rim', new THREE.Float32BufferAttribute(E, 2)); g.setIndex(I); g.computeBoundingSphere(); return g; }

/** The pool at the foot: rings running out from the two impacts, foam that drifts outwards and breaks up, a mirror image of the falls. The ground shows through at the edge, so the shore draws itself. */
const POOL_Y = 0.14;
function pool(ctx, hz, strands) {
  const { foot, R, N } = FALLS, P = [], S = [], I = [], na = 48, nr = 5; for (let j = 0; j <= nr; j++) for (let i = 0; i <= na; i++) { const a = (i / na) * Math.PI * 2, k = j / nr, s = 0.2 + Math.cos(a) * 9.2 * k, n = 3.6 + Math.sin(a) * 6.6 * k; P.push(foot[0] + R[0] * s + N[0] * n, POOL_Y, foot[2] + R[1] * s + N[1] * n); S.push(s, n, k); }
  for (let j = 0; j < nr; j++) for (let i = 0; i < na; i++) { const a = j * (na + 1) + i, b = a + 1, c = a + na + 1; I.push(a, b, c, b, c + 1, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('sn', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I); g.computeBoundingSphere();
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { ...hz, tS: { value: strands }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution, uTime: ctx.uniforms.uTime, uFR: { value: new THREE.Vector2(R[0], R[1]) }, uFN: { value: new THREE.Vector2(N[0], N[1]) } },
    vertexShader: 'attribute vec3 sn; varying vec3 vS, vW; varying float vZ; void main(){ vS = sn; vec4 w = modelMatrix*vec4(position, 1.0); vW = w.xyz; vec4 m = viewMatrix*w; vZ = -m.z; gl_Position = projectionMatrix*m; }',
    fragmentShader: `precision highp float; varying vec3 vS, vW; varying float vZ; uniform sampler2D tS, uDepthTex; uniform vec2 uResolution, uFR, uFN; uniform float uTime; ${FOG}
// xy: direction away from an impact strip, z: distance to it
vec3 from(vec2 p, float c, float w, float n){ vec2 q = vec2(sign(p.x - c)*max(abs(p.x - c) - w, 0.0), p.y - n); float l = max(length(q), 1e-3); return vec3(q/l, l); }
void main(){ vec2 p = vS.xy; float t = uTime, depth = (texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ)/vZ*max(uCamPos.y - vW.y, 0.05), no = texture2D(tS, p*0.05 + t*0.004).a; vec3 a = from(p, -1.8, 1.5, -0.9), b = from(p, 2.0, 1.8, -0.2);
  vec2 g = a.xy*cos(a.z*7.0 - t*6.2 + no*9.0)*exp(-a.z*0.30)*0.20 + b.xy*cos(b.z*8.3 - t*7.0 + no*7.0)*exp(-b.z*0.30)*0.20; g += 0.05*vec2(cos(p.x*5.1 + p.y*3.0 - t*3.1), cos(p.y*4.3 - p.x*2.2 + t*2.6)) + 0.03*vec2(cos(p.x*11.0 - t*4.7), cos(p.y*13.0 + p.x*6.0 - t*5.3));
  vec2 g3 = uFR*g.x + uFN*g.y; vec3 V = normalize(vW - uCamPos), Nn = normalize(vec3(-g3.x, 1.0/(0.45 + 9.0/(vZ + 3.0)), -g3.y)), Rf = reflect(V, Nn); Rf.y = abs(Rf.y); float F = 0.03 + 0.97*pow(1.0 - max(dot(-V, Nn), 0.0), 5.0);
  // what the mirror ray meets: the wall with the two streams, or the sky over it
  float rn = dot(Rf.xz, uFN), tw = (p.y + 1.2)/max(-rn, 0.04), hs = p.x + dot(Rf.xz, uFR)*tw, hy = Rf.y*tw; float st = smoothstep(-3.8, -3.3, hs)*smoothstep(0.3, -0.2, hs) + smoothstep(0.4, 0.9, hs)*smoothstep(4.2, 3.6, hs); st *= 0.5 + 0.5*texture2D(tS, vec2(hs*0.12, hy*0.03 + t*0.3), 2.0).r; vec3 wall = mix(vec3(0.028, 0.032, 0.026), vec3(0.42, 0.48, 0.62), clamp(st, 0.0, 1.0)); vec3 refl = mix(wall, vec3(0.45, 0.56, 0.74), smoothstep(11.5, 14.5, hy)*step(rn, -0.02) + step(-0.02, rn)*0.7);
  float amt = 1.15*exp(-min(a.z, b.z)*0.52) + 0.16*exp(-min(a.z, b.z)*0.16); vec2 dir = normalize(a.xy*exp(-a.z) + b.xy*exp(-b.z) + 1e-3); float p0 = fract(t*0.3), p1 = fract(t*0.3 + 0.5); vec2 uv = p*0.16; float c = mix(texture2D(tS, uv - dir*p0*0.16).b, texture2D(tS, uv + 0.41 - dir*p1*0.16).b, abs(p0*2.0 - 1.0)), c2 = mix(texture2D(tS, uv*2.7 - dir*p0*0.42).b, texture2D(tS, uv*2.7 + 0.2 - dir*p1*0.42).b, abs(p0*2.0 - 1.0)); float fo = smoothstep(1.0, 1.55, amt + c*0.55 + c2*0.35 + (no - 0.5)*0.5);
  vec3 col = mix(vec3(0.012, 0.022, 0.020), refl, F) + fo*0.0; col = mix(col, vec3(0.46, 0.52, 0.64)*(0.65 + 0.5*c2), fo*0.9); col = mix(col, haze(col, vW), 0.5);
  float al = smoothstep(0.0, 0.07, depth)*(0.55 + 0.45*smoothstep(0.05, 0.4, depth))*smoothstep(1.0, 0.86, vS.z); al = max(al, fo*smoothstep(0.0, 0.05, depth)*smoothstep(1.0, 0.86, vS.z)); gl_FragColor = vec4(col*al, al); }` });
  const o = new THREE.Mesh(g, m); o.renderOrder = -21; o.name = 'falls pool'; ctx.noReflect?.(o); ctx.fx.add(o); return o;
}

export function createFalls(ctx) {
  const group = new THREE.Group(), { foot, R, N, lip, ledge, wall } = FALLS, at = (s, y, n, v = new THREE.Vector3()) => v.set(foot[0] + R[0] * s + N[0] * n, y, foot[2] + R[1] * s + N[1] * n);
  const strands = bake(ctx.renderer, { size: 1024, glsl: STRANDS }), puffs = bake(ctx.renderer, { size: 512, glsl: PUFFS, repeat: false });
  const hz = hazeUniforms(ctx), base = () => ({ ...hz, tS: { value: strands }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution, uTime: ctx.uniforms.uTime, uShade: { value: new THREE.Color().setRGB(0.105, 0.135, 0.185) }, uWhite: { value: new THREE.Color().setRGB(0.47, 0.56, 0.76) }, uRim: { value: new THREE.Color(0.9, 0.85, 0.75) }, uCover: { value: 0 }, uSoft: { value: 0.12 }, uBody: { value: 0.35 }, uAlpha: { value: 0.96 }, uRope: { value: 1.0 } });
  const mat = (o) => { const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: base(), transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }); for (const k in o) m.uniforms[k].value = o[k]; return m; };
  // --- paths: over the lip, down; the right stream meets the ledge half way and starts again, wider
  const over = (n, y, t = 0) => [[n - 1.1, y + 0.13, t - 0.42, 0], [n - 0.5, y + 0.12, t - 0.22, 0], [n - 0.16, y + 0.07, t - 0.08, 0]];
  const left = [...over(wall + 0.08, lip - 0.1), ...fallPath(wall + 0.1, lip - 0.12, 0.15, 0.72)], rt = [...over(wall + 0.05, lip + 0.02), ...fallPath(wall + 0.08, lip, ledge + 0.08, 0.42, 0, V0, 16)], t1 = rt[rt.length - 1][2];
  const rl = [[-1.45, ledge + 0.2, t1 - 0.02, 1], [-1.15, ledge + 0.16, t1 + 0.1, 1], [-0.88, ledge + 0.02, t1 + 0.2, 0.9], ...fallPath(-0.8, ledge - 0.12, 0.1, 0.62, t1 + 0.24, 2.6, 18, 0.7)];
  const stepS = (s) => 0.12 * (s - 0.3) - 0.45 * smooth(1.1, 0.2, s) + 0.07 * Math.sin(s * 5); // the edge of the ledge rises to the right
  const RL = [[0.13, 0.10, 0.95], [0.40, 0.125, 1.05], [0.63, 0.035, 0.5], [0.79, 0.035, 0.55], [0.91, 0.03, 0.5]], RR = [[0.15, 0.15, 0.85], [0.47, 0.17, 0.95], [0.82, 0.15, 0.85]], RD = [[0.1, 0.1, 0.8], [0.4, 0.15, 1.0], [0.6, 0.09, 0.6], [0.9, 0.07, 0.75]];
  const film = { P: [], F: [], E: [], I: [0, 1, 2, 2, 1, 3, 1, 4, 3, 3, 4, 5, 2, 3, 6, 6, 3, 7, 3, 5, 7, 7, 5, 8] }; [[-5.6, 12.4], [0, 12.6], [-5.6, 6], [0, 6], [5.6, 12.7], [5.6, 6], [-5.6, -0.2], [0, -0.2], [5.6, -0.2]].forEach(([s, y]) => { const v = at(s, y, -1.0); film.P.push(v.x, v.y, v.z); film.F.push(s, y, 0, 2); film.E.push(5.75 - Math.abs(s - 0.15), Math.min(12.7 - y, y + 0.2 + 1.2)); });
  const back = join([film, sheet({ path: left, top: [-3.45, 0.28], bottom: [-3.75, 0.5], seed: 1, lift: 0, ropes: RL, cols: 34, grow: 0.7, gap: 0.6 }), sheet({ path: rt, top: [0.85, 3.45], bottom: [0.7, 3.55], seed: 2, lift: 0, ropes: RR, cols: 26, gap: 0.2 }), sheet({ path: rl, top: [0.05, 3.95], bottom: [-0.8, 4.35], seed: 3, lift: 0, sag: stepS, bow: 0.25, cols: 32, ropes: RD, gap: 0.26 })]);
  const front = join([sheet({ path: left, top: [-3.35, -0.35], bottom: [-3.85, -0.4], seed: 4, lift: 0.22, bow: 0.3, ropes: [[0.12, 0.10, 0.75], [0.46, 0.13, 0.9]], grow: 0.5 }), sheet({ path: left.slice(2), top: [0.1, 0.62], bottom: [0.0, 0.55], seed: 9, lift: 0.1, cols: 5, thin: 0.25 }), sheet({ path: rt, top: [0.9, 3.35], bottom: [0.75, 3.5], seed: 5, lift: 0.18, bow: 0.2, ropes: [[0.2, 0.2, 0.7], [0.75, 0.22, 0.75]], gap: 0.36 }), sheet({ path: rl, top: [0.15, 2.7], bottom: [-1.0, 2.9], seed: 6, lift: 0.22, sag: stepS, bow: 0.35, ropes: [[0.15, 0.13, 0.75], [0.62, 0.2, 0.85]], gap: 0.4 }), sheet({ path: rl, top: [3.2, 4.15], bottom: [3.4, 4.5], seed: 7, lift: 0.12, sag: stepS, cols: 6 })]);
  const mBack = mat({ uCover: 0.60 }), mFront = mat({ uCover: 0.20, uBody: 1.0, uAlpha: 0.8 }); [[back, mBack, 0], [front, mFront, 1]].forEach(([g, m, i]) => { const o = new THREE.Mesh(g, m); o.renderOrder = -20 + i; o.name = 'falls' + i; group.add(o); ctx.fx.add(o); });
  const water = pool(ctx, hz, strands);

  // --- spray. Both systems share the baked lumps; the light comes from the sky in front and the low sun behind
  const U = { tP: { value: puffs }, ...hz }, lump = `uniform sampler2D tP; ${FOG.replace('uniform vec3 uFogCol, uFogSun, uCamPos, uSunDir;', 'uniform vec3 uFogCol, uFogSun, uCamPos;')}
vec4 lumpAt(vec2 p, float seed){ float i = floor(seed*4.0); vec2 q = p*0.5 + 0.5; if(fract(seed*8.0) > 0.5) q.x = 1.0 - q.x; return texture2D(tP, (q*0.98 + 0.01 + vec2(mod(i, 2.0), floor(i/2.0)))*0.5); }`;
  const foam = new Particles(ctx, { max: 420, soft: 0.5, order: -17, uniforms: U, sizeCurve: 'sqrt(k)', near: 1.2, shade: `${lump}
vec4 shade(vec2 p, float k, float seed, vec4 c){ vec4 t = lumpAt(p, seed); float a = t.g*smoothstep(k*0.6 - 0.1, k*0.6 + 0.5, t.r)*(1.0 - k)*smoothstep(0.0, 0.08, k)*1.5; vec3 l = c.rgb*(0.62 + 0.6*t.r); return vec4(mix(l, haze(l, vWorld), 0.2), a*c.a); }` });
  const mist = new Particles(ctx, { max: 140, soft: 2.2, order: -15, uniforms: U, sizeCurve: 'k', near: 5, shade: `${lump}
vec4 shade(vec2 p, float k, float seed, vec4 c){ vec4 t = lumpAt(p, seed); float a = t.g*smoothstep(0.25, 0.75, t.r)*smoothstep(0.0, 0.22, k)*smoothstep(1.0, 0.45, k); vec3 l = c.rgb*(0.75 + 0.4*t.r); return vec4(mix(l, haze(l, vWorld), 0.2), a*c.a); }` });
  const drops = new Particles(ctx, { max: 700, soft: 0.1, order: -16, floor: 0.1, near: 0.6, uniforms: { ...hz }, shade: `${FOG.replace('uniform vec3 uFogCol, uFogSun, uCamPos, uSunDir;', 'uniform vec3 uFogCol, uFogSun, uCamPos;')} vec4 shade(vec2 p, float k, float seed, vec4 c){ float d = max(0.0, 1.0 - dot(p, p)); return vec4(haze(c.rgb, vWorld), c.a*d*(1.0 - k*k)*smoothstep(0.0, 0.05, k)); }` });
  const r = rng(77), p = new THREE.Vector3(), white = new THREE.Color(0.66, 0.73, 0.86), warm = new THREE.Color(0.44, 0.48, 0.55), sunlit = new THREE.Color(0.86, 0.78, 0.74), acc = { f: 0, l: 0, m: 0, c: 0, d: 0 }, q = {};
  const emit = (P, s, y, n, vs, vy, vn, o) => { at(s, y, n, p); q.x = p.x; q.y = p.y; q.z = p.z; q.vx = R[0] * vs + N[0] * vn; q.vy = vy; q.vz = R[1] * vs + N[1] * vn; q.seed = r(); q.angle = o.stretch ? 0 : (r() - 0.5) * 1.2; q.spin = o.spin || 0; q.life = o.life; q.size = o.size; q.size2 = o.size2; q.gravity = o.gravity || 0; q.drag = o.drag || 0; q.stretch = o.stretch || 0; q.color = o.color; q.alpha = o.alpha; q.age = o.age || 0; P.emit(q); };
  const O = {}, opt = (life, size, size2, alpha, color, gravity = 0, drag = 0, stretch = 0, spin = 0, age = 0) => { O.life = life; O.size = size; O.size2 = size2; O.alpha = alpha; O.color = color; O.gravity = gravity; O.drag = drag; O.stretch = stretch; O.spin = spin; O.age = age; return O; };
  const footS = () => (r() < 0.46 ? r.range(-3.6, 0.1) : r.range(-0.3, 4.2));
  const one = {
    foot() { const s = footS(); emit(foam, s, r.range(0.05, 0.6), r.range(-0.6, 0.7), r.range(-0.5, 0.5), r.range(0.5, 2.4), r.range(0.2, 1.6), opt(r.range(0.8, 1.7), r.range(0.3, 0.6), r.range(1.2, 2.5), r.range(0.45, 0.8), white, 1.4, 1.0)); },
    ledge() { const s = r.range(0.7, 3.5); emit(foam, s, ledge + 0.12 * s + r.range(-0.05, 0.15), r.range(-1.3, -0.8), r.range(-0.3, 0.3), r.range(0.3, 1.5), r.range(0.4, 1.1), opt(r.range(0.35, 0.75), r.range(0.10, 0.2), r.range(0.3, 0.7), r.range(0.14, 0.3), white, 5, 0.6)); },
    drop() { const up = r() < 0.4, s = up ? r.range(0.6, 3.7) : footS(); if (up) emit(drops, s, ledge + 0.15, -0.85, r.range(-0.9, 0.9), r.range(0.6, 2.6), r.range(0.5, 1.9), opt(r.range(0.7, 1.25), r.range(0.012, 0.03), 0.012, 0.8, white, 6.5, 0.1, 0.035)); else emit(drops, s, 0.2, r.range(-0.5, 0.6), r.range(-1.6, 1.6), r.range(1.5, 4.8), r.range(0.2, 2.6), opt(r.range(0.6, 1.1), r.range(0.014, 0.035), 0.012, 0.75, white, 8, 0.1, 0.035)); },
    // the cloud that stands beside the foot of the falls: it rises slowly in the sun and drifts away to the left (clip: f050 to f066)
    cloud(age = 0) { const s = r.range(-9.5, -3.2); emit(mist, s, r.range(0.0, 1.4), r.range(-0.6, 2.4), r.range(-0.55, -0.1), r.range(0.22, 0.62), r.range(-0.05, 0.3), opt(r.range(5, 9), r.range(1.0, 1.7), r.range(2.8, 4.8), r.range(0.10, 0.20), sunlit, 0, 0.05, 0, r.range(-0.06, 0.06), age)); },
    // drifts from the pool towards the arena, thinning as it goes
    mist(age = 0) { const s = r.range(-5, 4.5); emit(mist, s, r.range(0.1, 1.2), r.range(-0.8, 1.2), r.range(-0.35, 0.05), r.range(0.06, 0.34), r.range(0.35, 1.05), opt(r.range(6, 10), r.range(1.4, 2.2), r.range(3.8, 6.8), r.range(0.075, 0.15), warm, 0, 0.06, 0, r.range(-0.05, 0.05), age)); },
  };
  const vol = ctx.mist.add({ position: at(-0.4, 0, 2.2), radius: 8, height: 3.4, density: 0.036, color: 0x8b95a5, noise: 0.9, priority: 0.1 });
  const run = (dt) => { acc.f += dt * 130; acc.l += dt * 70; acc.m += dt * 4.6; acc.c += dt * 5.5; acc.d += dt * 240; while (acc.f > 1) { acc.f--; one.foot(); } while (acc.l > 1) { acc.l--; one.ledge(); } while (acc.m > 1) { acc.m--; one.mist(); } while (acc.c > 1) { acc.c--; one.cloud(); } while (acc.d > 1) { acc.d--; one.drop(); } foam.update(dt); mist.update(dt); drops.update(dt); };
  for (let i = 0; i < 37; i++) one.mist(r() * 8); for (let i = 0; i < 38; i++) one.cloud(r() * 7); for (let i = 0; i < 40; i++) run(1 / 30); // already running when the game starts
  return { meshes: [back, front], water, materials: [mBack, mFront], foam, mist, drops, vol, at, strands, puffs, update(dt) { const L = ctx.look; hz.uFog.value.set(L.fogDensity, L.fogFalloff, L.fogBase, L.fogStart); hz.uFogMax.value = L.fogMax; if (dt > 0) run(Math.min(dt, 0.1)); } };
}
