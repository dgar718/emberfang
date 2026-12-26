// The hex shield: an irregular 13-cornered, slightly domed pane in front of the palm. It heats up from the side the flames come from,
// answers with a fountain of yellow-green sparks, dissolves when lowered and shatters when broken.
// Six draws at most: pane, refraction (ctx.distort), hub card, sparks, haze, shards. Idle ones draw nothing but stay compiled.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { Particles } from './particles.js';
import { clamp, damp, dampAngle, sat, smooth, wrapAngle } from '../lib/util.js';

const V = THREE.Vector3, rnd = (a, b) => a + (b - a) * Math.random();
const R = 0.96, DOME = 0.17, HEX = 0.0705, SHARD = 0.15;
// Corners seen from behind the hero, x right, y up, in units of the half height (measured on f239; the three at the lower left are hidden there).
const CORNERS = [[-0.04, 0.99], [0.36, 0.93], [0.75, 0.47], [0.87, 0.09], [0.87, -0.22], [0.77, -0.58], [0.38, -0.99], [-0.24, -0.91], [-0.58, -0.66], [-0.77, -0.32], [-0.86, 0.2], [-0.78, 0.48], [-0.44, 0.91]].map(([x, y]) => [x * R, y * R]);
const EDGES = CORNERS.map((a, i) => { const b = CORNERS[(i + 1) % CORNERS.length], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy), nx = -dy / l, ny = dx / l; return new V(nx, ny, nx * a[0] + ny * a[1]); });
const insideOf = (x, y) => EDGES.reduce((m, e) => Math.min(m, e.z - e.x * x - e.y * y), 9);
const PREMUL = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

function paneGeometry() {
  const g = new THREE.InstancedBufferGeometry(), p = [0, 0, 0], idx = [], RN = 9, UN = 4, n = CORNERS.length * UN;
  for (let r = 1; r <= RN; r++) for (let i = 0; i < n; i++) { const a = CORNERS[Math.floor(i / UN)], b = CORNERS[(Math.floor(i / UN) + 1) % CORNERS.length], u = (i % UN) / UN, k = r / RN, x = (a[0] + (b[0] - a[0]) * u) * k, y = (a[1] + (b[1] - a[1]) * u) * k; p.push(x, y, DOME * (x * x + y * y)); }
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; idx.push(0, 1 + j, 1 + i); for (let r = 0; r < RN - 1; r++) { const a = 1 + r * n; idx.push(a + i, a + j, a + n + i, a + j, a + n + j, a + n + i); } }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(idx); g.instanceCount = 0; return g;
}

const COMMON = /* glsl */ `
precision highp float; precision highp sampler2D; precision highp sampler3D;
uniform vec3 uEdge[13]; uniform sampler3D uNoise3D; uniform float uTime, uIsReflection;
float n3(vec3 p){ return texture(uNoise3D, p).r; }
float band(float d, float a, float b, float px){ return clamp((d - a)/px + 0.5, 0.0, 1.0)*clamp((b - d)/px + 0.5, 0.0, 1.0); }
float inside(vec2 p){ float d = 9.0; for(int i=0;i<13;i++) d = min(d, uEdge[i].z - dot(uEdge[i].xy, p)); return d; }
// Pointy-top honeycomb. x: metres to the nearest cell wall, yz: cell id
vec4 honey(vec2 p, float w){ const vec2 s = vec2(1.0, 1.7320508); p /= w; vec4 c = floor(vec4(p, p - vec2(0.5, 1.0))/s.xyxy) + 0.5, h = vec4(p - c.xy*s, p - (c.zw + 0.5)*s); vec4 r = dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, c.xy) : vec4(h.zw, c.zw + 0.5); vec2 q = abs(r.xy); return vec4((0.5 - max(q.x, dot(q, s*0.5)))*w, r.zw, 0.0); }
`;
const RIPPLE = /* glsl */ `
uniform vec4 uRip[4]; uniform vec2 uHeatPos; uniform float uHeat;
// Rings running out from the last impacts plus a steady shiver round the flame. xy: push in metres, z: crest brightness
vec3 ripple(vec2 p){ vec3 o = vec3(0.0); for(int i=0;i<4;i++){ vec2 v = p - uRip[i].xy; float l = length(v) + 1e-4, x = l - uRip[i].z*1.7 - 0.03, w = exp(-x*x/0.0045)*uRip[i].w*exp(-uRip[i].z*3.2)*smoothstep(0.0, 0.12, l); o += vec3(v/l*w, w); }
  vec2 v = p - uHeatPos; float l = length(v) + 1e-4, w = sin(l*44.0 - uTime*21.0)*exp(-l*3.0)*uHeat*smoothstep(0.02, 0.22, l); return o + vec3(v/l*w*0.35, max(w, 0.0)*0.3); }`;

const PANE_VERT = /* glsl */ `varying vec3 vL, vN, vV; varying vec4 vC; void main(){ vL = position; vN = normalMatrix*normalize(vec3(-2.0*${DOME.toFixed(3)}*position.xy, 1.0)); vec4 mv = modelViewMatrix*vec4(position, 1.0); vV = mv.xyz; gl_Position = vC = projectionMatrix*mv; }`;
const PANE_FRAG = COMMON + NOISE + RIPPLE + /* glsl */ `
varying vec3 vL, vN, vV; varying vec4 vC; uniform float uHex, uRim, uFade, uFlash, uHub, uCyan, uAlpha, uAfter; uniform vec2 uHubPos;
void main(){
  vec2 p = vL.xy; float d = inside(p), px = max(length(fwidth(p))*0.7, 1e-4); if(d < 0.0) discard;
  vec3 rip = ripple(p); float soft = 1.0 - uHex; vec2 wob = vec2(n3(vec3(p*1.1, 0.2 + uTime*0.5)), n3(vec3(p*1.1 + 5.0, 0.7 + uTime*0.5))) - 0.5;
  vec2 q = p + rip.xy*0.013 + wob*(0.0025 + 0.16*soft*soft); vec4 h = honey(q, ${HEX}); vec3 id = hash32(h.yz*2.0 + 50.0); float cr = length(p);
  // density: thin in the middle, thick towards the rim and where the pane turns away from the eye
  float nz = n3(vec3(p*0.55, 3.1)), fres = 1.0 - abs(dot(normalize(vN), normalize(vV))), e = clamp(1.0 - smoothstep(0.0, 0.46, d + (nz - 0.5)*0.22), 0.0, 1.0); e = clamp(e + fres*fres*1.2, 0.0, 1.0);
  // heat creeps in from the side of the flames, first as a flat band; when the fire stops the pane cools from the palm outwards
  vec2 hv = (p - uHeatPos)*vec2(0.68, 1.9 - 0.72*uHeat); float hd = length(hv), heat = smoothstep(0.0, 1.0, (uHeat*1.55 - hd + (n3(vec3(p*0.8, uTime*0.35)) - 0.5)*0.5)/0.62)*step(0.001, uHeat); float hl = length(p - uHubPos); heat *= mix(1.0, smoothstep(0.5, 1.05, hl + (nz - 0.5)*0.35), uCyan); float gold = heat*exp(-hd*hd*3.2)*(0.7 + 0.6*n3(vec3(p*0.9, uTime*0.9)));
  vec3 fill = mix(vec3(0.075,0.185,0.18), vec3(0.135,0.42,0.455), e), line = mix(vec3(0.24,0.42,0.41), vec3(0.32,0.92,1.0), e), rimC = vec3(0.4,1.6,2.25); float a = mix(0.46, 0.74, e);
  fill = mix(fill, mix(vec3(0.74,0.28,0.14), vec3(0.62,0.48,0.42), e*e*0.85)*(0.55 + 0.9*n3(vec3(p*vec2(0.45, 1.0) + 9.0, uTime*0.3))), heat); fill = mix(fill, vec3(1.15,0.52,0.2), clamp(gold*0.8, 0.0, 1.0)); line = mix(line, vec3(1.0,0.6,0.44) + gold*vec3(0.5,0.32,0.12), heat); rimC = mix(rimC, vec3(2.0,1.75,1.85), heat); a = mix(a, 0.78, heat);   // denser when hot, so the glare behind it stays behind it
  // the fountain lights the pane from behind the hand
  float hub = uHub*exp(-hl*hl*mix(9.0, 6.0, uCyan)); fill = mix(fill, mix(vec3(0.95,0.9,0.3), vec3(0.2,0.5,0.46), uCyan), clamp(hub*0.8, 0.0, 0.8)); line += hub*vec3(0.5,0.8,0.3); fill = mix(fill, vec3(0.19,0.33,0.24), uAfter*0.7*(1.0 - heat)); fill = mix(fill, vec3(0.06,0.2,0.16), uFade*0.7); line *= 1.0 - 0.25*uAfter*(1.0 - heat);
  // cells: a little shading, slow flicker, a wall of light between them
  float show = smoothstep(0.0, 0.3, uHex*1.75 - cr*0.75 - id.x*0.45), lw = 0.0035, L = clamp((lw - h.x)/px + 0.5, 0.0, 1.0)*mix(0.12, 1.0, show); float lineGlow = exp(-h.x/0.0085);
  fill *= (0.86 + 0.2*id.y)*(0.9 + 0.35*lineGlow) + 0.5*pow(max(0.0, sin(uTime*1.7 + id.z*60.0)), 24.0)*show; fill += rip.z*mix(vec3(0.12,0.5,0.55), vec3(1.0,0.6,0.3), heat)*0.7; line *= 1.0 + rip.z*1.6;
  vec3 C = fill*a; float A = a, la = L*mix(0.6, 0.52, heat)*(1.0 - uFade)*(1.0 - uFade); C = mix(C, line, la); A += la*(1.0 - A); C += line*lineGlow*0.045*show*(1.0 - uFade);
  // double rim: bright outer band, thin gap, bright inner line with a glow that runs into the cells
  float along = 0.5 + 0.5*sin(atan(p.y, p.x)*2.0 + 0.9), b0 = band(d, -0.01, 0.0125, px), b1 = band(d, 0.0215, 0.0345, px), rim = max(b0*mix(1.0, 0.72, along), b1*mix(0.75, 1.0, along))*mix(0.55, 1.0, uRim), ra = max(b0, b1)*0.95*(1.0 - uFade*0.7); vec3 rc = rimC*rim*mix(0.6, 1.0 + 0.1*sin(uTime*3.0 + p.y*5.0), uRim)*(1.0 - uFade*0.75);
  C = mix(C, rc, ra); A += ra*(1.0 - A); C += rimC*exp(-max(d - 0.032, 0.0)/0.022)*0.17*step(0.0125, d)*uRim*(1.0 - uFade);
  C += uFlash*vec3(0.5,1.7,2.0)*(0.25 + L + lineGlow*0.3); A = min(1.0, A + uFlash*0.4);
  float k = uAlpha*mix(1.0, e*0.8, uFade)*smoothstep(uFade*1.5 - 0.8, uFade*1.5, n3(vec3(p*1.7, 7.3)) + 0.02)*(1.0 - uFade*uFade)*smoothstep(0.0, px, d)*mix(0.45, 1.0, max(uHex, uRim))*mix(1.0, 0.45, uIsReflection); if(k < 0.003) discard; gl_FragColor = vec4(C*k, A*k);
}`;
// Refraction. This pass has no depth buffer and its own size, so whatever stands in front is masked out by hand.
const BEND_FRAG = COMMON + RIPPLE + /* glsl */ `
varying vec3 vL, vN, vV; varying vec4 vC; uniform sampler2D uDepthTex; uniform float uAmt; void main(){ vec2 uv = vC.xy/vC.w*0.5 + 0.5; if(texture2D(uDepthTex, uv).r < -vV.z) discard; float d = inside(vL.xy), m = smoothstep(0.0, 0.14, d)*uAmt; if(m < 0.002) discard; vec3 n = normalize(vN), r = ripple(vL.xy);
  float w = n3(vec3(vL.xy*1.4, uTime*0.7)) - 0.5; gl_FragColor = vec4((n.xy*0.0075*sign(n.z) + r.xy*0.0055 + vec2(w, -w)*(0.0008 + 0.0035*uHeat))*m, 0.0, 0.0); }`;

// ---------------------------------------------------------------- hub of the fountain and the flash of a broken shield
const CARD_VERT = /* glsl */ `attribute vec4 iA, iB; varying vec2 vP; varying vec4 vB; varying float vZ; uniform float uIsReflection; void main(){ vB = iB; vec4 mv = viewMatrix*vec4(iA.xyz, 1.0); mv.xy += position.xy*iA.w; vZ = -mv.z; vP = position.xy*iA.w; gl_Position = iB.y > 0.001 ? projectionMatrix*mv : vec4(2.0, 2.0, 2.0, 1.0); if(uIsReflection > 0.5) vP = -vP; }`;
const CARD_FRAG = COMMON + NOISE + /* glsl */ `
varying vec2 vP; varying vec4 vB; varying float vZ; uniform sampler2D uDepthTex; uniform vec2 uResolution; uniform float uClock;
#define TAU 6.2831853
// Soft lens-shaped needles along random spokes, reborn at the hub with new values each time. x: white core, y: coloured halo
vec2 spray(float a, float r, float n, float seed, float R, float wid){ float c = a*n, i0 = floor(c); vec2 s = vec2(0.0); for(int k=-1;k<=1;k++){ float i = i0 + float(k), m = mod(i, n); vec3 h = hash33(vec3(m, seed, n)); float ph = uClock*(2.0 + 2.2*h.z) + h.y*9.0, x = fract(ph); vec3 g = hash33(vec3(m, floor(ph), seed + n)); float len = 0.05 + 0.1*g.y, t = (r - R*(0.12 + (0.4 + 0.55*g.x)*x))/len; if(t < 0.0 || t > 1.0) continue;
    float d = abs(c - i - 0.5 - (g.z - 0.5)*0.8)*TAU/n*r/(wid*pow(4.0*t*(1.0 - t), 0.7) + 1e-4); s += vec2(1.0 - smoothstep(0.3, 0.9, d), max(0.0, 1.0 - d*0.4))*(1.0 - x*x*x); } return s; }
void main(){
  float r = length(vP), k = vB.y, soft = clamp((texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ)/0.05, 0.0, 1.0); vec3 c = vec3(0.0), veil = vec3(0.0); float al = 0.0;
  if(vB.x < 0.5){ // hub: white core, a ragged brush of light, needles; turns cyan as it dies. The veil is glare that also covers the hand in front
    float a = atan(vP.y, vP.x)/TAU + 0.5, cy = vB.z, live = k*(1.0 - cy), R = mix(0.4, 0.8, k), br = n3(vec3(vP/max(r, 1e-4)*1.3, r*0.4 - uClock*1.4)), edge = (0.17 + 0.62*smoothstep(0.3, 0.72, br))*(0.45 + 0.55*k), brush = smoothstep(edge, edge*0.45, r)*live, core = exp(-r*r/mix(0.012, 0.004, cy))*k*mix(1.5, 1.0, cy), ring = exp(-r*r/mix(0.05, 0.02, cy))*k;
    vec2 s = (spray(a, r, 37.0, 1.0, R, 0.012) + spray(a, r, 47.0, 2.0, R*0.8, 0.0105) + spray(a, r, 29.0, 3.0, R*1.1, 0.013))*live; s = min(s, 1.0);
    c = mix(vec3(0.42,1.9,0.55), vec3(1.05,1.2,0.16), smoothstep(0.12, 0.4, r))*brush*0.5; al = brush*0.42; c = mix(c, vec3(0.85,0.95,0.12), s.y*0.4); al = mix(al, 1.0, s.y*0.25); c = mix(c, vec3(2.3,2.7,0.95), s.x*0.85); al = mix(al, 1.0, s.x*0.65);
    c += mix(vec3(0.34,1.65,0.85), vec3(0.12,0.75,0.95), cy)*ring + mix(vec3(2.3,2.9,2.1), vec3(1.0,2.3,2.6), cy)*core; al = clamp(al + core*0.9 + ring*0.45, 0.0, 0.95); veil = mix(vec3(0.05,0.62,0.2), vec3(0.02,0.3,0.4), cy)*exp(-r*r/0.026)*k*(1.0 - soft); float e = 1.0 - smoothstep(0.75, 0.95, r); c *= e; al *= e; }
  else { float x = r/vB.w, n = n3(vec3(normalize(vP + 1e-4)*0.9, x*0.4 - vB.z)); float f = exp(-x*x*5.0)*1.5 + exp(-abs(x - 0.75*(1.0 - k*k*0.8))*9.0)*(0.2 + 1.2*smoothstep(0.4, 0.7, n)); f *= 1.0 - smoothstep(0.7, 1.0, x); c = vec3(0.35,1.35,1.65)*f*k*k; al = clamp(f*k*0.4, 0.0, 0.6); }
  float m = soft*mix(1.0, 0.7, uIsReflection); gl_FragColor = vec4(c*m + veil, al*m);
}`;

// ---------------------------------------------------------------- shards
const SHARD_VERT = /* glsl */ `attribute vec4 iS, iT; varying vec2 vQ, vO; varying float vF, vG; uniform float uBreak; uniform vec2 uHubPos;
mat3 rot(vec3 a, float t){ float c = cos(t), s = sin(t), k = 1.0 - c; return mat3(c + a.x*a.x*k, a.y*a.x*k + a.z*s, a.z*a.x*k - a.y*s, a.x*a.y*k - a.z*s, c + a.y*a.y*k, a.z*a.y*k + a.x*s, a.x*a.z*k + a.y*s, a.y*a.z*k - a.x*s, c + a.z*a.z*k); }
void main(){ vec2 o = iS.xy, v = o - uHubPos; float r = length(v), t = max(0.0, uBreak - r*0.035); vec3 dir = vec3(v/max(r, 0.05)*(1.1 + 3.4*iS.z), 0.5 + 3.4*iS.w*iS.w - 0.7*iT.x); dir.y += 0.9; float e = (1.0 - exp(-1.9*t))/1.9; vec3 p = vec3(o, ${DOME.toFixed(3)}*dot(o, o)) + dir*e; p.y -= 3.2*t*t;
  float life = 0.42 + 0.42*iT.y; vF = 1.0 - smoothstep(life*0.45, life, uBreak); vG = 1.0 - smoothstep(0.0, 0.22, uBreak); vQ = position.xy; vO = o + position.xy*${(SHARD * 0.62).toFixed(4)}; vec3 ax = normalize(iT.xyz*2.0 - 1.0 + 0.01); vec3 q = rot(ax, t*(5.0 + 13.0*iT.w))*vec3(position.xy*${(SHARD * 0.62).toFixed(4)}*mix(0.55, 1.0, vF)*mix(1.0, 0.45 + 0.65*iT.w, smoothstep(0.0, 0.12, t)), 0.0); gl_Position = vF > 0.0 ? projectionMatrix*modelViewMatrix*vec4(p + q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`;
const SHARD_FRAG = COMMON + /* glsl */ `varying vec2 vQ, vO; varying float vF, vG; void main(){ vec2 q = abs(vQ)*1.24; float e = 1.0 - max(q.x, dot(q, vec2(0.5, 0.8660254))); if(e < 0.0) discard; if(inside(vO) < -0.02) discard; vec4 h = honey(vO, ${HEX}); float w = fwidth(e) + 1e-4, pw = length(fwidth(vO))*0.7, rim = clamp((0.075 - e)/w + 0.5, 0.0, 1.0), ln = clamp((0.0035 - h.x)/pw + 0.5, 0.0, 1.0)*min(1.0, 0.012/pw);
  vec3 c = vec3(0.07,0.34,0.37) + ln*vec3(0.2,0.7,0.76) + rim*vec3(0.4,1.6,2.1) + exp(-e*6.0)*vec3(0.03,0.25,0.3); c *= 1.0 + 0.9*vG; float a = clamp(0.34 + 0.4*ln + 0.55*rim, 0.0, 1.0); gl_FragColor = vec4(c*a, a*0.85)*vF*mix(1.0, 0.5, uIsReflection); }`;

// A grain of light: lens-shaped, white-hot inside, its colour only in the halo. alpha > 1 marks round twinkling motes.
const SPARK = /* glsl */ `vec4 shade(vec2 p, float k, float seed, vec4 c){ float tw = step(1.001, c.a), y2 = p.y*p.y, x = mix(abs(p.x)/max(pow(max(0.0, 1.0 - y2), 0.8), 1e-3), length(p), tw), core = 1.0 - smoothstep(0.1, 0.72, x), halo = max(0.0, 1.0 - x)*(1.0 - y2); core *= 1.0 - smoothstep(0.5, 1.0, abs(p.y));
  float fl = mix(1.0, 0.3 + 1.2*step(0.4, hash11(seed*3571.0 + floor(k*12.0))), tw), m = max(c.r, max(c.g, c.b)); vec3 q = mix(c.rgb, vec3(0.22,1.0,0.32)*m, (1.0 - smoothstep(0.05, 0.5, k))*0.6*step(c.b, c.g*0.9)); // mint when it leaves the hand
  return vec4(mix(q*0.7, q + vec3(0.14,0.02,0.05)*m, core), max(core, pow(halo, 1.3)*0.7)*(1.0 - smoothstep(0.5, 1.0, k))*fl*min(c.a, 1.0)); }`;
const HAZE = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise3D; vec4 shade(vec2 p, float k, float seed, vec4 c){ float n = texture(uNoise3D, vec3(p*0.4 + seed*7.0, k*0.4 + seed*3.0)).r; float d = 1.0 - smoothstep(0.1, 1.0, length(p) + (n - 0.5)*0.9); return vec4(c.rgb*(0.5 + n), c.a*d*smoothstep(0.0, 0.05, k)*(1.0 - k)*(1.0 - k)); }`;

export async function createShield(ctx) {
  const U = ctx.uniforms, val = (v) => ({ value: v }), base = { uEdge: val(EDGES), uNoise3D: U.uNoise3D, uTime: val(0), uIsReflection: U.uIsReflection, uDepthTex: U.uDepthTex, uResolution: U.uResolution };
  const S = { ...base, uHex: val(0), uRim: val(0), uFade: val(0), uFlash: val(0), uHub: val(0), uCyan: val(0), uAlpha: val(1), uHeat: val(0), uHeatPos: val(new THREE.Vector2()), uHubPos: val(new THREE.Vector2()), uRip: val(Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 9, 0))), uAmt: val(1), uAfter: val(0), uBreak: val(0), uClock: val(0) };
  const rig = new THREE.Group(); ctx.fx.add(rig); const rigD = new THREE.Group(); ctx.distort.add(rigD);
  const geo = paneGeometry(), pane = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...PREMUL, uniforms: S, vertexShader: PANE_VERT, fragmentShader: PANE_FRAG })); pane.renderOrder = 20; pane.frustumCulled = false; rig.add(pane);
  const bend = new THREE.Mesh(geo, new THREE.ShaderMaterial({ ...PREMUL, blendDst: THREE.OneFactor, depthTest: false, uniforms: S, vertexShader: PANE_VERT, fragmentShader: BEND_FRAG })); bend.frustumCulled = false; rigD.add(bend);
  // shards: one plate per large cell that lies on the pane
  const cells = []; for (let j = -7; j <= 7; j++) for (let i = -6; i <= 6; i++) { const x = (i + (j & 1) * 0.5) * SHARD, y = j * SHARD * 0.8660254; if (insideOf(x, y) > -0.035) cells.push(x, y); }
  const quad = (names, n) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); for (const k of names) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4)); g.instanceCount = 0; return g; };
  const N = cells.length / 2, sg = quad(['iS', 'iT'], N); for (let i = 0; i < N; i++) { sg.attributes.iS.setXYZW(i, cells[i * 2], cells[i * 2 + 1], Math.random(), Math.random()); sg.attributes.iT.setXYZW(i, Math.random(), Math.random(), Math.random(), Math.random()); }
  const shards = new THREE.Mesh(sg, new THREE.ShaderMaterial({ ...PREMUL, uniforms: S, vertexShader: SHARD_VERT, fragmentShader: SHARD_FRAG })); shards.renderOrder = 21; shards.frustumCulled = false; const rigS = new THREE.Group(); rigS.add(shards); ctx.fx.add(rigS);
  const cg = quad(['iA', 'iB'], 2), cards = new THREE.Mesh(cg, new THREE.ShaderMaterial({ ...PREMUL, depthTest: false, uniforms: S, vertexShader: CARD_VERT, fragmentShader: CARD_FRAG })); cards.renderOrder = 22; cards.frustumCulled = false; ctx.fx.add(cards);
  const sparks = new Particles(ctx, { max: 1500, add: 0.4, soft: 0.05, floor: 0.02, order: 24, near: 2.2, shade: SPARK }), haze = new Particles(ctx, { max: 48, add: 0.35, soft: 0.4, order: 19, shade: HAZE, uniforms: { uNoise3D: U.uNoise3D } });

  let state = 'off', age = 0, out = 0, mode = 0, heat = 0, hub = 0, cyan = 0, burn = 0, sinceTouch = 9, owed = 0, ripAt = 0, flash = 0, breakT = 9, after = 0, bursting = 0, size = 0, from = 1, yaw = 0, aim = 0, placed = false; const at = new V(), palm = new V(), hubAt = new V(), fwd = new V(), right = new V(), _a = new V(), _b = new V(), _v = new V(), E = {}, col = new THREE.Color();
  const LIME = new THREE.Color(0xc4ff4a), PALE = new THREE.Color(0xeaff9c), GOLD = new THREE.Color(0xf6e84e), MINT = new THREE.Color(0xa8ffb0), AQUA = new THREE.Color(0x7fe8f0), TEAL = new THREE.Color(0x49a09a);
  const put = (sys, p, v, life, size, size2, color, gain, alpha, gravity, drag, stretch) => { E.pos = p; E.vel = v; E.life = life; E.size = size; E.size2 = size2; E.color = color; E.gain = gain; E.alpha = alpha; E.gravity = gravity; E.drag = drag; E.stretch = stretch; sys.emit(E); };
  const local = (x, y, z, o) => o.set(0, 0, 0).addScaledVector(right, x).addScaledVector(fwd, -z).setY(y + o.y);
  const ring = (x, y, k) => { S.uRip.value[ripAt].set(x, y, 0, k); ripAt = (ripAt + 1) & 3; };
  /** Radial sparks in the plane of the pane, a little towards the hero. */
  function spray(n, v0, v1, pow, life0, life1, drag, size, glow = 1) { for (let i = 0; i < n; i++) { const a = rnd(0, 6.2832), sp = v0 + (v1 - v0) * Math.random() ** pow; local(Math.cos(a) * sp, Math.sin(a) * sp, rnd(-0.12, 0.42) * sp, _v); _a.copy(hubAt).addScaledVector(_v, rnd(0.004, 0.05)); const c = Math.random(); put(sparks, _a, _v, rnd(life0, life1), rnd(0.55, 1.15) * size, size * 0.35, c < 0.78 ? LIME : c < 0.9 ? PALE : c < 0.95 ? GOLD : MINT, rnd(1.0, 2.1) * glow, 1, 1.3, drag, 0.0085); } }

  function place(F, dt) {
    const h = F?.hero; if (!h) return; const want = h.aimYaw ?? h.yaw ?? 0; aim = placed ? dampAngle(aim, want, 22, dt) : want; const face = (a) => { fwd.set(-Math.sin(a), 0, -Math.cos(a)); right.set(Math.cos(a), 0, -Math.sin(a)); }; face(aim); palm.copy(h.palm);
    // in front of the hand, but never closer to the body than an arm's length and always clear of the floor
    _a.copy(h.palm).sub(h.pos); const ahead = Math.max(_a.dot(fwd) + 0.35, 0.82), side = clamp(_a.dot(right) - 0.2, -0.1, 0.3), y = clamp(h.palm.y - 0.04, 1.02, 1.38); _b.copy(h.pos).addScaledVector(fwd, ahead).addScaledVector(right, side); _b.y = h.pos.y + y;
    if (placed) { const k = 1 - Math.exp(-20 * dt); at.lerp(_b, k); } else at.copy(_b); placed = true;
    // seen from behind the hero the pane shows nearly its full width, as in the clip: it turns most of the way towards the eye
    const c = F.camera?.position; yaw = c ? aim + clamp(wrapAngle(Math.atan2(c.x - at.x, c.z - at.z) - aim), -0.7, 0.7) * 0.85 : aim; face(yaw);
    // the fountain springs from the pane, seen right beside the open hand: so the sparks fly behind his head and arm
    hubAt.copy(palm).addScaledVector(right, 0.1); if (c) { _v.copy(hubAt).sub(c); const q = _v.dot(fwd), l = (_a.copy(at).sub(c).dot(fwd) - 0.1) / (Math.abs(q) < 0.2 ? 0.2 : q); if (l > 0.5 && l < 3) hubAt.copy(c).addScaledVector(_v, l); }
    _a.copy(hubAt).sub(at); const hx = clamp(_a.dot(right), -0.45, 0.45), hy = clamp(_a.y, -0.4, 0.4); hubAt.copy(at).addScaledVector(right, hx).addScaledVector(fwd, -0.1); hubAt.y = at.y + hy;
  }
  /** The last burst when the fire stops, spread over three frames: that many launches at once would be a hitch. */
  function pop(n) { bursting += n; after = 1; }

  const api = {
    up() { state = 'open'; age = 0; out = 0; heat = 0; burn = 0; sinceTouch = 9; hub = 0; cyan = 0; after = 0; placed = false; for (const r of S.uRip.value) r.w = 0; },
    down({ broken = false, cancel = false } = {}) {
      if (state !== 'open') return; state = 'out'; out = 0; from = Math.min(size, 1); mode = broken ? 2 : cancel ? 1 : 0; if (hub > 0.25) pop(broken ? 60 : 110);
      if (broken) { breakT = 0; flash = 1; rigS.position.copy(rig.position); rigS.quaternion.copy(rig.quaternion); rigS.scale.copy(rig.scale); for (let i = 0; i < 90; i++) { const a = rnd(0, 6.283), r = Math.sqrt(Math.random()) * 0.75; local(Math.cos(a) * r, Math.sin(a) * r, 0.05, _a); _v.copy(_a).multiplyScalar(rnd(1.5, 6)).addScaledVector(fwd, -rnd(0, 2.5)); _v.y += rnd(0, 2); _a.add(at); put(sparks, _a, _v, rnd(0.3, 0.75), rnd(0.008, 0.017), 0.004, AQUA, rnd(2, 6), i % 3 ? 1 : 1.5, 5, 1.6, 0.022); } }
      else if (!cancel) { for (let i = 0; i < 14; i++) { const a = i * 2.4 + rnd(-0.4, 0.4), r = 0.78 * Math.sqrt((i + 0.5) / 14); local(Math.cos(a) * r * 0.9, Math.sin(a) * r, 0.1, _a); _v.copy(_a).multiplyScalar(0.5); _v.y += 0.12; _a.add(at); put(haze, _a, _v, rnd(0.25, 0.5), rnd(0.3, 0.42), rnd(0.5, 0.75), TEAL, 0.8, 0.17, 0, 2, 0); }
        for (let i = 0; i < 64; i++) { const a = rnd(0, 6.283), r = 0.86 * Math.sqrt(rnd(0.12, 1)); local(Math.cos(a) * r * 0.88, Math.sin(a) * r, 0.1, _a); _v.copy(_a).multiplyScalar(rnd(0.3, 1.5)); _v.y += rnd(-0.1, 0.6); _a.add(at); put(sparks, _a, _v, rnd(0.3, 0.8), rnd(0.006, 0.0125), 0.003, AQUA, rnd(1, 3), 1.5, 1.2, 1.8, 0); } }
    },
    hit() { if (state === 'open') ring(S.uHeatPos.value.x + rnd(-0.12, 0.12), S.uHeatPos.value.y + rnd(-0.12, 0.12), 0.8); },
    update(dt, t, F) {
      S.uTime.value = t; S.uClock.value = (S.uClock.value + dt) % 1000; sparks.update(dt); haze.update(dt); const on = state !== 'off'; if (on) place(F, dt);
      const fire = F?.fire, touch = state === 'open' && !!fire && fire.touch === 'shield' && age > 0.05; sinceTouch = touch ? 0 : sinceTouch + dt;
      if (on) {
        age += dt; let s, a = 1; if (state === 'open') { const g = sat(age / 0.21), b = sat((age - 0.18) / 0.27); s = 1 - (1 - g) ** 1.9 + 0.05 * Math.sin(Math.PI * b) * (1 - b * 0.3); S.uFade.value = 0; }
        else { out += dt; const D = mode === 1 ? 0.09 : 0.105, u = sat(out / D); s = from * (mode === 0 ? 1 + 0.12 * (1 - (1 - u) ** 2) : 1); S.uFade.value = mode === 2 ? 0 : u; if (mode === 2) a = 0; if (u >= 1) state = 'off'; }
        S.uAlpha.value = a; S.uHex.value = state === 'open' ? smooth(0.12, 0.29, age) : 1; S.uRim.value = smooth(0.08, 0.36, age); const k = state === 'open' ? sat(age / 0.17) : from; size = s; rig.position.copy(palm).lerp(at, 1 - (1 - k) ** 2); rig.quaternion.setFromAxisAngle(_v.set(0, 1, 0), yaw); rig.scale.setScalar(Math.max(0.02, s)); rigD.position.copy(rig.position); rigD.quaternion.copy(rig.quaternion); rigD.scale.copy(rig.scale);
        // where the flames meet the pane, in its own plane, pushed towards the side they come from
        if (touch) { const d = fire.dir, m = F.boss?.mouth, dz = d.dot(fwd), hp = S.uHeatPos.value; let x = -d.dot(right) * 1.1, y = clamp(-d.y, -0.3, 0.5) * 0.4; if (m && Math.abs(dz) > 0.15) { const l = _a.copy(at).sub(m).dot(fwd) / dz; _a.copy(m).addScaledVector(d, l).sub(at); x += clamp(_a.dot(right), -0.6, 0.6); y += clamp(_a.y, -0.4, 0.4); } if (m && F.camera) { const c = F.camera.position; _b.copy(m).sub(c); const q = _b.dot(fwd), l = _a.copy(at).sub(c).dot(fwd) / (Math.abs(q) < 0.2 ? 0.2 : q); if (l > 0) { _a.copy(c).addScaledVector(_b, l).sub(at); x = x * 0.4 + 0.75 * clamp(_a.dot(right), -1, 1); y = y * 0.75 + 0.2 * clamp(_a.y, -0.8, 0.8); } } // seen through the pane
          x = clamp(x, -0.66, 0.66); y = clamp(y, -0.4, 0.4); if (heat < 0.02) hp.set(x, y); else { hp.x = damp(hp.x, x, 3, dt); hp.y = damp(hp.y, y, 3, dt); } }
        heat = touch ? Math.min(1, heat + dt / 0.6) : Math.max(0, heat - dt / 0.36); S.uHeat.value = heat; S.uAmt.value = a * smooth(0.05, 0.2, age) * (1 - S.uFade.value);
        for (const r of S.uRip.value) r.z += dt;
      }
      // fountain: catches after 0.3 s of fire, dies with a last burst when the fire stops
      if (touch) burn += dt; else if (sinceTouch > 0.3) burn = 0; const want = touch && burn > 0.32 ? 1 : 0;
      if (touch) cyan = Math.max(0, cyan - dt * 6); if (want) { if (hub < 0.05) spray(24, 1.5, 6, 1.4, 0.15, 0.3, 5, 0.021); hub = Math.min(1, hub + dt / 0.13); owed += dt * 3300 * hub; const n = Math.min(100, Math.floor(owed)); owed = Math.min(owed - n, 100); spray(n, 2.0, 11, 1.05, 0.16, 0.37, 5, 0.03, 0.62); }
      else if (hub > 0) { if (cyan === 0 && state === 'open') pop(380); cyan = Math.min(1, cyan + dt / 0.07); hub = Math.max(0, hub - dt / 0.36); }
      S.uHubPos.value.set(_a.copy(hubAt).sub(at).dot(right), hubAt.y - at.y); after = Math.max(0, after - dt / 0.5); S.uAfter.value = after; S.uHub.value = hub; S.uCyan.value = cyan;
      if (bursting > 0) { const n = Math.min(bursting, 130); bursting -= n; spray(n, 1.2, 10.5, 1, 0.3, 0.8, 5, 0.026); }
      flash = Math.max(0, flash - dt / 0.14); S.uFlash.value = state === 'open' ? 0.5 * Math.max(0, 1 - age / 0.09) : 0; if (breakT < 1) { breakT += dt; S.uBreak.value = breakT; }
      const A = cg.attributes.iA.array, B = cg.attributes.iB.array; A[0] = hubAt.x; A[1] = hubAt.y; A[2] = hubAt.z; A[3] = 0.95; B[0] = 0; B[1] = hub * (0.92 + 0.08 * Math.sin(t * 57)); B[2] = cyan; A[4] = at.x - fwd.x * 0.1; A[5] = at.y; A[6] = at.z - fwd.z * 0.1; A[7] = 1.5; B[4] = 1; B[5] = flash; B[6] = breakT; B[7] = 1.5; cg.attributes.iA.needsUpdate = cg.attributes.iB.needsUpdate = hub > 0 || flash > 0;
      cg.instanceCount = hub > 0 || flash > 0 ? 2 : 0; geo.instanceCount = on && state !== 'off' ? 1 : 0; sg.instanceCount = breakT < 0.95 ? N : 0;
      // one light for everything the shield does
      if (flash > 0.05) ctx.lights.glow('shield', at, 0x8fe8ff, 60 * flash, 8, 0.6); else if (hub > 0.05) ctx.lights.glow('shield', hubAt, col.set(0x7dff86).lerp(AQUA, cyan), 24 * hub, 5, 0.55); else if (on) { _a.copy(at).addScaledVector(fwd, -0.12); ctx.lights.glow('shield', _a, col.set(0x4fd8e0).lerp(GOLD, heat), (2.2 + 5 * heat) * sat(age / 0.2) * (1 - S.uFade.value), 4, 0.15); }
    },
    reset() { state = 'off'; heat = hub = cyan = burn = flash = after = bursting = 0; breakT = 9; owed = 0; placed = false; sinceTouch = 9; geo.instanceCount = cg.instanceCount = sg.instanceCount = 0; sparks.clear(); haze.clear(); S.uFlash.value = 0; },
  };
  return api;
}
