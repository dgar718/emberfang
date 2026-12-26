// The hero's blast: muzzle flash at the palm, the travelling bolt with its trail of light, and three clearly different hits
// (open core: blue-white burst plus orange fireball | open body: smaller, a lick of fire | closed armour: a small flash that glances off).
// Four draws: flash cards (slot order = draw order, fire first), bolts, haze, sparks. Idle systems draw nothing but stay compiled.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { Particles } from './particles.js';
import { sat, smooth } from '../lib/util.js';

const V = THREE.Vector3, UP = new V(0, 1, 0), rnd = (a, b) => a + (b - a) * Math.random();
const CARDS = 18, FIRE_SLOTS = 4, BOLTS = 6, TRAIL = 5.6;
const WATER = { floor: 0.35 };   // the shots show as reflections in the water; they hardly light the floor itself
const KIND = { MUZZLE: 0, BURST: 1, FIRE: 2, FLOOR: 3, CLINK: 4, PLUME: 5 };

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
const PREMUL = { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };

function instanced(quads, count, names, part) {
  const g = new THREE.InstancedBufferGeometry(), p = [], idx = [], pt = [];
  for (let q = 0; q < quads; q++) { p.push(...QUAD); pt.push(q, q, q, q); for (const i of [0, 1, 2, 0, 2, 3]) idx.push(q * 4 + i); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); if (part) g.setAttribute('aPart', new THREE.Float32BufferAttribute(pt, 1)); g.setIndex(idx); g.instanceCount = 0; const a = {};
  for (const n of names) { a[n] = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4); a[n].setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a[n]); }
  return { g, a };
}

// ---------------------------------------------------------------- flash cards
const CARD_VERT = /* glsl */ `
attribute vec4 iA, iB, iC; // iA: centre + birth | iB: axis + life | iC: kind, half size, seed, metres pulled towards the eye
uniform float uNow, uIsReflection; varying vec2 vP; varying float vAge, vK, vSeed, vZ, vR; flat varying int vKind;
void main(){
  float age = uNow - iA.w; vAge = age; vK = age/max(iB.w, 1e-4); vSeed = iC.z; vKind = int(iC.x + 0.5); vR = iC.y; vP = position.xy; vZ = 0.0;
  if(vK < 0.0 || vK >= 1.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec4 mv = viewMatrix*vec4(iA.xyz, 1.0);
  if(vKind == 3) mv = viewMatrix*vec4(iA.xyz + vec3(vP.x, 0.0, vP.y)*vR, 1.0);                                  // flat on the floor
  else if(vKind == 5){ vec3 ax = mat3(viewMatrix)*iB.xyz, sd = cross(ax, mv.xyz); sd = normalize(sd + vec3(1e-4, 0.0, 0.0)); mv.xyz += ax*(vP.x*0.5 + 0.5)*vR + sd*vP.y*vR*0.42; } // along the shot
  else mv.xy += vP*vR;
  float s = max(0.25, -mv.z - iC.w)/max(-mv.z, 0.01); mv.xyz *= s;    // closer to the eye but at the same place on screen, so a burst is not swallowed by the body it hits
  vZ = -mv.z; gl_Position = projectionMatrix*mv; if(uIsReflection > 0.5 && vKind != 5 && vKind != 3) vP = -vP;
}`;
const CARD_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; precision highp sampler3D;
varying vec2 vP; varying float vAge, vK, vSeed, vZ, vR; flat varying int vKind;
uniform sampler2D uDepthTex; uniform sampler3D uNoise3D; uniform vec2 uResolution; uniform float uIsReflection;
${NOISE}
#define TAU 6.2831853
float n3(vec3 p){ return texture(uNoise3D, p).r; }
float easeOut(float x){ x = clamp(x, 0.0, 1.0); return 1.0 - (1.0-x)*(1.0-x)*(1.0-x); }
// A fan of n tapered needles, each with its own angle, length and width. a = angle 0..1
float rays(float a, float r, float n, float seed, float len, float wid){
  float c = a*n, i0 = floor(c), s = 0.0;
  for(int k=-1;k<=1;k++){ float i = i0 + float(k); vec3 h = hash33(vec3(mod(i, n), seed, n)); float L = len*(0.3 + 0.7*h.y), x = r/L; if(x >= 1.0) continue;
    float d = abs(c - i - 0.5 - (h.x - 0.5)*0.9)*TAU/n*r, w = wid*(0.35 + h.z)*(1.0 - x)*(0.35 + 1.3*sqrt(x)); s += (1.0 - smoothstep(0.0, w, d))*(1.0 - x*x); }
  return s; }
// Crooked threads of electricity running out from the palm
float arcs(vec2 p, float seed, float R, float w){
  float s = 0.0; for(int i=0;i<8;i++){ vec3 h = hash33(vec3(float(i), seed, 5.0)); float a = TAU*(float(i) + h.x)/8.0; vec2 d = vec2(cos(a), sin(a)); float L = R*(0.45 + 0.75*h.y), x = dot(p, d); if(x < 0.0 || x > L) continue;
    float y = dot(p, vec2(-d.y, d.x)) - (n3(vec3(x*2.1, h.z*3.0, seed*0.37)) - 0.5)*(0.05 + x*1.1); s += exp(-abs(y)/w)*(1.0 - x/L); } return s; }
// Measured colours from faint to bright: (cyan) 165978 40b4d9 a0e2f6 white, (blue) 1563ad 3194da 8fcbea white
vec3 glowRamp(float i, float bl){
  vec3 c = mix(vec3(0.0), mix(vec3(0.012,0.13,0.21), vec3(0.012,0.13,0.44), bl), smoothstep(0.0, 0.25, i));
  c = mix(c, mix(vec3(0.03,0.46,0.86), vec3(0.04,0.36,1.0), bl), smoothstep(0.18, 0.55, i)); c = mix(c, mix(vec3(0.2,1.25,2.1), vec3(0.3,0.95,1.9), bl), smoothstep(0.5, 0.95, i)); c = mix(c, vec3(2.2,2.75,2.95), smoothstep(0.85, 1.6, i));
  return c*(1.0 + 0.6*max(i - 1.6, 0.0)); }

vec4 muzzle(vec2 p){ // the bolt leaves with the first frame, so: peak at once, 0.04 s small core with long needles, 0.1 s on only threads that shrink back to the hand
  float r = length(p), a = atan(p.y, p.x)/TAU + 0.5, st = floor(vAge*24.0), sd = floor(vSeed*97.0) + st*7.0, hot = 1.0 - smoothstep(0.03, 0.105, vAge), late = 1.0 - smoothstep(0.2, 0.34, vAge);
  float rc = mix(0.07, 0.138, hot), core = 2.5*exp(-r*r/(rc*rc)*1.25)*(1.0 - smoothstep(0.07, 0.15, vAge)); float R = mix(0.3, 0.5, hot);
  float ray = rays(a, r, 13.0, sd, R, 0.05) + rays(a, r, 27.0, sd + 3.0, R*0.82, 0.02)*0.85 + rays(a, r, 57.0, floor(vSeed*31.0), R*1.25, 0.0065)*0.75;
  float mist = exp(-r*r/0.16)*(0.35 + 1.0*smoothstep(0.32, 0.72, n3(vec3(p*0.7, vSeed + vAge*1.6)))), rim = smoothstep(0.34, 0.58, r)*(1.0 - smoothstep(0.58, 0.7, r))*smoothstep(-0.25, 0.35, p.x);
  float th = arcs(p, sd, mix(0.36, 0.17, smoothstep(0.06, 0.28, vAge)), 0.0055)*smoothstep(0.02, 0.07, vAge)*late, w = 1.0 - smoothstep(0.1, 0.17, vAge);
  float i = core + ray*(0.95*hot + 0.6*w*(1.0 - smoothstep(0.12, 0.3, r)) + 0.2*late*(1.0 - smoothstep(0.08, 0.16, r))) + mist*0.27*(0.35*w + 0.65*hot) + rim*0.14*hot + th*1.05 + 0.45*exp(-r*r/0.005)*late; return vec4(glowRamp(i, 0.0), clamp(i*0.5, 0.0, 0.8)); }

vec4 plume(vec2 u){ // u.x 0..1 along the shot, u.y -1..1 across: a soft deep-blue cloud with a few bright wisps
  float x = u.x*0.5 + 0.5, wd = 0.25 + 0.75*sqrt(x), y = u.y/wd, f = 1.0 - smoothstep(0.25, 1.0, vK), run = x - vK*0.55;
  float n = n3(vec3(run*0.4, u.y*0.6 + vSeed, vSeed*3.0)), m = n3(vec3(run*0.7, u.y*3.0, vSeed*5.0 + vAge)); float b = exp(-y*y*2.4)*smoothstep(0.0, 0.15, x)*(1.0 - smoothstep(0.3 + 0.6*vK, 1.0, x));
  float i = b*(0.32 + 0.4*smoothstep(0.35, 0.75, n) + 1.1*smoothstep(0.6, 0.82, m))*f*0.5; return vec4(glowRamp(i, 0.0), clamp(i*0.45, 0.0, 0.5)); }

vec4 burst(vec2 p, float gap){ // f161-f168: first a spiky star, then a soft ball of radial brush strokes, pale cyan inside, blue at the ragged edge
  float r = length(p), age = vAge, sd = floor(vSeed*89.0), a = atan(p.y, p.x)/TAU + 0.5; vec2 e = p/max(r, 1e-3); float R = 0.32 + 0.27*easeOut(age/0.09) + 0.23*easeOut(age/0.45), young = 1.0 - smoothstep(0.03, 0.15, age), fade = 1.0 - smoothstep(0.5, 1.0, vK);
  float n1 = n3(vec3(e*0.42 + vSeed, r*0.45 - age*0.35)), n2 = n3(vec3(e*1.05 - vSeed, r*0.6 - age*0.7)), n4 = n3(vec3(e*2.3, r*0.9 - age*0.9 + vSeed*3.0)), cl = n3(vec3(p*1.25 + vSeed*5.0, age*0.9)); float tex = smoothstep(0.26, 0.74, n1*0.35 + n2*0.43 + n4*0.22);
  float ball = 1.0 - smoothstep(0.2, 1.24, r/(R*(0.8 + 0.28*tex + 0.4*(n1 - 0.5)))), L = 0.8*(0.45 + 0.55*easeOut(age/0.08))*(1.0 + 0.35*pow(max(0.0, e.y), 4.0));
  float s = (rays(a, r, 13.0, sd, L, 0.11) + rays(a, r, 29.0, sd + 5.0, L*0.95, 0.045)*0.9 + rays(a, r, 61.0, sd + 9.0, L*0.8, 0.02)*0.7)*young, rim = r/R;
  float i = ball*(0.78 + 0.5*(tex - 0.5)*smoothstep(0.1, 0.7, rim) + (0.5 + 0.7*rim)*(cl - 0.5)) + min(s, 1.4)*0.55 + 0.7*exp(-r*r/0.02)*young; float glow = exp(-r*r*2.8)*(1.0 - r)*(0.7 + 1.1*(cl - 0.3))*mix(1.0, 0.25, smoothstep(2.0, 5.0, gap))*smoothstep(0.03, 0.14, age)*(1.0 - smoothstep(0.55, 1.0, vK)); i *= fade;
  vec3 c = mix(vec3(0.03,0.09,0.36), vec3(0.06,0.27,0.95), smoothstep(0.05, 0.3, i)); c = mix(c, vec3(0.17,0.62,1.5), smoothstep(0.28, 0.5, i)); c = mix(c, vec3(0.6,1.7,2.5), smoothstep(0.46, 0.78, i)); c = mix(c, vec3(1.5,2.6,2.95), smoothstep(0.85, 1.4, i));
  float al = smoothstep(0.02, 0.5, i)*0.93; return vec4(c*al + vec3(0.012,0.1,0.42)*glow*(1.0 - al), al + (1.0 - al)*glow*0.5); }

vec4 fire(vec2 p){ // soft torn puffs of fire that lick up and away over the body behind the burst
  float g = 0.62 + 0.38*easeOut(vAge/0.1), turn = (vSeed - 0.5)*1.6; vec2 q = p/g; float r = length(q); vec2 fl = vec2(sin(turn), cos(turn)*0.7 + 0.3); fl = normalize(fl + q*0.9); vec2 sd = vec2(-fl.y, fl.x); q += (vec2(n3(vec3(q*0.45, vSeed + vAge*0.5)), n3(vec3(q*0.45 + 3.3, vSeed*2.0))) - 0.5)*0.35;
  float al1 = dot(q, fl) - vAge*1.1, ac = dot(q, sd), big = n3(vec3(q*0.42 + vSeed*7.0, vAge*0.5)), puff = n3(vec3(al1*0.5, ac*0.95, vSeed*3.0 + vAge*0.3)), lick = n3(vec3(al1*0.7, ac*1.9, vSeed*5.0 + vAge*0.4));
  float t = smoothstep(0.24, 0.72, puff*0.74 + lick*0.26), shape = 1.0 - smoothstep(0.2, 1.0, r + (big - 0.5)*1.15), fade = smoothstep(-0.02, 0.06, vK)*(1.0 - smoothstep(0.3, 1.0, vK + 0.25*(1.0 - t)*vK)), h = shape*fade*(0.44 + 0.88*t + 0.45*exp(-r*r*5.0));
  vec3 c = mix(vec3(0.19,0.06,0.036), vec3(0.42,0.11,0.05), smoothstep(0.05, 0.3, h)); c = mix(c, vec3(0.98,0.26,0.08), smoothstep(0.28, 0.56, h)); c = mix(c, vec3(1.7,0.66,0.18), smoothstep(0.52, 0.85, h)); c = mix(c, vec3(2.3,1.25,0.45), smoothstep(0.85, 1.25, h));
  float al = smoothstep(0.0, 0.85, h)*0.86; return vec4(c*al, al*0.8); }

vec4 floorHit(vec2 p){ float r = length(p), a = atan(p.y, p.x)/TAU + 0.5, g = easeOut(vK*1.4), f = 1.0 - smoothstep(0.3, 1.0, vK);
  float i = (exp(-r*r*14.0)*1.5 + rays(a, r, 19.0, floor(vSeed*77.0), 0.9*g, 0.05)*0.55 + exp(-abs(r - 0.75*g)*22.0)*0.5*g + exp(-r*r*3.5)*0.3)*f; return vec4(glowRamp(i, 0.4), clamp(i*0.4, 0.0, 0.6)); }

vec4 clink(vec2 p){ // armour shrugs it off: a hard little star and an arc of light, over in a few frames
  float r = length(p), a = atan(p.y, p.x)/TAU + 0.5, f = 1.0 - smoothstep(0.25, 1.0, vK), g = easeOut(vK*2.2);
  float i = exp(-r*r*60.0)*2.2*(1.0 - smoothstep(0.2, 0.7, vK)) + rays(a, r, 7.0, floor(vSeed*61.0), 0.95, 0.03)*0.9*f + rays(a, r, 17.0, floor(vSeed*43.0), 0.55, 0.02)*0.7*f + exp(-abs(r - 0.62*g)*34.0)*0.45*f*smoothstep(0.35, 0.65, n3(vec3(p*0.8, vSeed*7.0))) + exp(-r*r*9.0)*0.25*f;
  return vec4(glowRamp(i, 0.35), clamp(i*0.45, 0.0, 0.7)); }

void main(){
  float gap = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ;   // metres to whatever stands behind
  vec4 c; if(vKind == 0) c = muzzle(vP*vR); else if(vKind == 1) c = burst(vP, gap); else if(vKind == 2) c = fire(vP); else if(vKind == 3) c = floorHit(vP); else if(vKind == 4) c = clink(vP); else c = plume(vP);
  float k = vKind == 5 ? 1.0 : 1.0 - smoothstep(0.86, 1.0, length(vP)); if(vKind != 3) k *= clamp(gap/(vKind == 0 ? 0.08 : 0.45), 0.0, 1.0); if(vKind == 2) k *= mix(1.0, 0.4, smoothstep(2.0, 6.0, gap));   // fire clings to the body and is thinner in free air
  k *= mix(1.0, 0.75, uIsReflection); if(k < 0.002) discard; gl_FragColor = c*k;
}`;

// ---------------------------------------------------------------- bolts in flight
const BOLT_VERT = /* glsl */ `
attribute float aPart; attribute vec4 iHead, iTail, iMore; // iHead: xyz, core strength | iTail: xyz, trail strength | iMore: age, seed, -, -
uniform float uIsReflection; varying vec2 vP; varying float vZ, vAge, vSeed, vCore, vTrail, vPx; flat varying int vPart;
void main(){
  vPart = int(aPart + 0.5); vP = position.xy; vAge = iMore.x; vSeed = iMore.y; vCore = iHead.w; vTrail = iTail.w; vPx = 1.0; vec3 h = (viewMatrix*vec4(iHead.xyz, 1.0)).xyz, t = (viewMatrix*vec4(iTail.xyz, 1.0)).xyz, c;
  if(vPart == 0){ c = h; c.xy += vP*mix(1.0, 0.74, smoothstep(0.03, 0.16, vAge)); }
  else {
    vec3 d = h - t; float l = max(length(d), 1e-3); d /= l; if(vPart == 2){ t = h; float e = mix(1.7, 0.75, smoothstep(0.05, 0.2, vAge))*smoothstep(0.0, 0.02, vAge); h += d*e; vec3 q = h; h = t; t = q; }
    if(t.z > -0.1 && h.z < -0.1) t = mix(h, t, (h.z + 0.1)/(h.z - t.z)); if(h.z > -0.1 && t.z < -0.1) h = mix(t, h, (t.z + 0.1)/(t.z - h.z));
    c = mix(h, t, vP.x*0.5 + 0.5); vec3 s = cross(d, c); s = normalize(s + vec3(0.0, 1e-4, 0.0)); float w = 0.17; vPx = max(1.0, (-c.z)*0.0022/0.026); c += s*vP.y*w*max(1.0, vPx*0.8);
  }
  float k = max(0.2, -c.z - 0.25)/max(-c.z, 0.01); c *= k; vZ = -c.z; gl_Position = projectionMatrix*vec4(c, 1.0);
}`;
const BOLT_FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; precision highp sampler3D;
varying vec2 vP; varying float vZ, vAge, vSeed, vCore, vTrail, vPx; flat varying int vPart; uniform sampler2D uDepthTex; uniform sampler3D uNoise3D; uniform vec2 uResolution; uniform float uIsReflection;
void main(){
  vec3 c = vec3(0.0); float a = 0.0;
  if(vPart == 0){ // solid white ball, halo measured off the clip: a0e2f6, 40b4d9, 1a8cb0, 165978, nothing at 0.65 m
    float r = length(vP)*mix(1.0, 0.74, smoothstep(0.03, 0.16, vAge)); vec2 d = vP/max(length(vP), 1e-3); float w = texture(uNoise3D, vec3(d*0.32, vSeed + vAge*1.8)).r, wis = texture(uNoise3D, vec3(vP.x*0.35 - vAge*1.2, vP.y*1.5, vSeed*2.0)).r;
    float early = 1.0 - smoothstep(0.06, 0.2, vAge), edge = 1.0 - smoothstep(0.7, 1.0, length(vP)); float x = max(r - 0.12, 0.0)*(0.8 + 0.4*w);
    c = vec3(0.1,1.05,1.75)*exp(-x*x/0.0075) + vec3(0.01,0.42,0.76)*exp(-x*x/0.036) + vec3(0.004,0.17,0.31)*exp(-x*x/0.17)*(1.0 + early*2.2*smoothstep(0.42, 0.72, wis)); c *= edge;
    float core = 1.0 - smoothstep(0.085, 0.185, r); c = mix(c, vec3(5.0,5.8,6.2), core); a = max(core, 0.45*exp(-x*x/0.02))*edge; c *= vCore; a *= vCore;
  } else {
    float x = vP.x*0.5 + 0.5, y = abs(vP.y)*0.17*max(1.0, vPx*0.8);
    if(vPart == 1){ float w = 0.026*mix(1.0, 0.3, x)*vPx, l = 1.0 - smoothstep(w*0.35, w, y), g = exp(-y/(0.05*(1.0 - 0.75*x)*vPx)), f = (1.0 - smoothstep(0.45, 1.0, x))*mix(1.0, 0.7, x)/vPx;
      float dots = 0.8 + 0.45*texture(uNoise3D, vec3(x*3.0 - vAge*2.0, vSeed*5.0, 0.3)).r; c = mix(vec3(0.7,3.6,5.6), vec3(0.05,0.5,1.5), smoothstep(0.0, 0.75, x))*l*f*dots + vec3(0.012,0.34,0.62)*g*f*0.75; a = l*f*0.5; c *= vTrail; a *= vTrail; }
    else { float w = 0.016*(1.0 - x)*vPx, l = 1.0 - smoothstep(w*0.2, w, y), g = exp(-y/(0.03*vPx)), f = (1.0 - x)*(1.0 - x)/vPx; c = (vec3(0.1,1.1,1.9)*l + vec3(0.01,0.3,0.5)*g*0.6)*f*vCore; }
  }
  float k = clamp((texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r - vZ)/0.12, 0.0, 1.0)*mix(1.0, 0.3, uIsReflection); gl_FragColor = vec4(c*k, a*k);
}`;

// ---------------------------------------------------------------- particles
// Streaks have a hot leading end and a thinning tail. Alpha above 1 marks a mote that twinkles instead.
const SPARK = /* glsl */ `vec4 shade(vec2 p, float k, float seed, vec4 c){ float tw = step(1.001, c.a), w = mix(mix(0.3, 1.0, smoothstep(-1.0, 0.6, p.y)), 1.0, tw), d = max(0.0, 1.0 - p.x*p.x/(w*w) - p.y*p.y), f = 1.0 - smoothstep(0.5, 1.0, k);
  float fl = mix(1.0, 0.2 + 1.6*step(0.42, hash11(seed*3571.0 + floor(k*11.0))), tw); vec3 col = mix(c.rgb, vec3(max(c.r, max(c.g, c.b))), d*d*0.22); return vec4(col, d*d*f*fl*mix(1.0, smoothstep(0.05, 0.3, k), tw)*min(c.a, 1.0)); }`;
// Glowing blue haze that hugs the surface it was knocked out of
const HAZE = /* glsl */ `precision highp sampler3D; uniform sampler3D uNoise3D; vec4 shade(vec2 p, float k, float seed, vec4 c){ float r = length(p), n = texture(uNoise3D, vec3(p*0.34 + seed*7.0, k*0.35 + seed*3.0)).r, m = texture(uNoise3D, vec3(p*1.0 - seed*5.0, k*0.6 + seed)).r;
  float d = 1.0 - smoothstep(0.15, 1.0, r + (n - 0.5)*0.9), t = smoothstep(0.3, 0.72, n*0.6 + m*0.4); float f = smoothstep(0.0, 0.08, k)*pow(1.0 - k, 1.35); return vec4(c.rgb*(0.45 + 2.1*t*t), c.a*d*(0.35 + 0.65*t)*f); }`;

export async function createBolts(ctx) {
  const U = ctx.uniforms, shared = { uDepthTex: U.uDepthTex, uResolution: U.uResolution, uNoise3D: U.uNoise3D, uIsReflection: U.uIsReflection }, now = { value: 0 };
  // --- cards
  const cards = instanced(1, CARDS, ['iA', 'iB', 'iC']), cardMat = new THREE.ShaderMaterial({ ...PREMUL, uniforms: { ...shared, uNow: now }, vertexShader: CARD_VERT, fragmentShader: CARD_FRAG });
  const cardMesh = new THREE.Mesh(cards.g, cardMat); cardMesh.frustumCulled = false; cardMesh.renderOrder = 14; ctx.fx.add(cardMesh); const die = new Float64Array(CARDS).fill(-1); let fireAt = 0, lightAt = FIRE_SLOTS;
  function card(kind, pos, axis, life, size, bias) {
    const i = kind === KIND.FIRE ? (fireAt = (fireAt + 1) % FIRE_SLOTS) : (lightAt = lightAt + 1 >= CARDS ? FIRE_SLOTS : lightAt + 1), k = i * 4, { iA, iB, iC } = cards.a;
    iA.array[k] = pos.x; iA.array[k + 1] = pos.y; iA.array[k + 2] = pos.z; iA.array[k + 3] = now.value; iB.array[k] = axis.x; iB.array[k + 1] = axis.y; iB.array[k + 2] = axis.z; iB.array[k + 3] = life; iC.array[k] = kind; iC.array[k + 1] = size; iC.array[k + 2] = Math.random(); iC.array[k + 3] = bias;
    iA.needsUpdate = iB.needsUpdate = iC.needsUpdate = true; die[i] = now.value + life; cards.g.instanceCount = CARDS; return i;
  }
  /** Back to time zero. Old birth times must go too, or yesterday's explosions come back when the clock reaches them again. */
  function rewind() { now.value = 0; die.fill(-1); const a = cards.a.iA; for (let i = 0; i < CARDS; i++) a.array[i * 4 + 3] = 1e9; a.needsUpdate = true; cards.g.instanceCount = 0; muzzle.slot = -1; }
  // --- bolts
  const bolts = instanced(3, BOLTS, ['iHead', 'iTail', 'iMore'], true), boltMesh = new THREE.Mesh(bolts.g, new THREE.ShaderMaterial({ ...PREMUL, uniforms: shared, vertexShader: BOLT_VERT, fragmentShader: BOLT_FRAG })); boltMesh.frustumCulled = false; boltMesh.renderOrder = 16; ctx.fx.add(boltMesh);
  const list = Array.from({ length: BOLTS }, (_, i) => ({ i, b: null, on: false, head: new V(), tail: new V(), dir: new V(), age: 0, end: -1, seed: 0, shed: 0 }));
  const sparks = new Particles(ctx, { max: 700, add: 1, soft: 0.1, floor: 0.015, order: 18, shade: SPARK }), haze = new Particles(ctx, { max: 80, add: 0.86, soft: 0.7, order: 12, shade: HAZE, uniforms: { uNoise3D: U.uNoise3D } });
  const muzzle = { slot: -1, until: -1, dir: new V() }, light = { hit: 0, hitPos: new V(), hitFire: 0, muzzle: 0, muzzlePos: new V() }, _a = new V(), _b = new V(), _c = new V(), _r = new V(), _n = new V(), col = new THREE.Color(), E = {}; let lastHit = null; const hitAt = new V();

  // One reusable launch record, so emitting does not allocate.
  const put = (sys, p, v, life, size, size2, color, gain, alpha, gravity, drag, stretch, spin = 0) => { E.pos = p; E.vel = v; E.life = life; E.size = size; E.size2 = size2; E.color = color; E.gain = gain; E.alpha = alpha; E.gravity = gravity; E.drag = drag; E.stretch = stretch; E.spin = spin; sys.emit(E); };
  const CYAN = new THREE.Color(0x4fc4ff), PALE = new THREE.Color(0xb8ecff), BLUE = new THREE.Color(0x1f7dff), DEEP = new THREE.Color(0x0a58c8), EMBER = new THREE.Color(0xff7a22), GOLD = new THREE.Color(0xffb24a), TEAL = new THREE.Color(0x0e86b8);
  const dirRnd = (out) => { const z = rnd(-1, 1), a = rnd(0, 6.2832), s = Math.sqrt(1 - z * z); return out.set(Math.cos(a) * s, z, Math.sin(a) * s); };
  /** Point on the near side of a body part, so soft particles are not born inside the beast. */
  const near = (p, m, out) => { out.copy(ctx.camera.position).sub(p); const l = out.length() || 1; return out.multiplyScalar(Math.min(m, l * 0.5) / l).add(p); };

  function end(s, hit) { s.b = null; s.end = 0; if (hit && lastHit) s.head.copy(hitAt); lastHit = null; }

  const api = {
    muzzle(pos, dir) {
      muzzle.dir.copy(dir); muzzle.slot = card(KIND.MUZZLE, _a.copy(pos).addScaledVector(dir, 0.08), dir, 0.34, 0.82, 0.12); muzzle.until = now.value + 0.34; card(KIND.PLUME, _a, dir, 0.26, 2.1, 0.1); light.muzzle = 1; light.muzzlePos.copy(_a);
      for (let i = 0; i < 6; i++) { dirRnd(_r).multiplyScalar(rnd(0.3, 1.6)).addScaledVector(dir, rnd(3, 17)); _b.copy(_a).addScaledVector(dir, rnd(0.1, 0.5)); put(haze, _b, _r, rnd(0.18, 0.3), rnd(0.25, 0.42), rnd(0.55, 0.9), TEAL, 0.62, 0.7, -0.5, 9, 0, rnd(-1, 1)); }
      for (let i = 0; i < 26; i++) { dirRnd(_r).multiplyScalar(rnd(0.8, 3.4)).addScaledVector(dir, rnd(0, 4.5)); put(sparks, _a, _r, rnd(0.16, 0.42), rnd(0.008, 0.017), 0.004, Math.random() < 0.5 ? PALE : CYAN, rnd(5, 12), 1, 1.5, 4, 0.02); }
    },
    bolt(b) {
      let s = list.find((x) => !x.on) || list.reduce((m, x) => (x.age > m.age ? x : m)); s.b = b; s.on = true; s.age = 0; s.end = -1; s.seed = Math.random(); s.shed = 0; s.head.copy(b.pos); s.tail.copy(b.pos); s.dir.copy(b.dir); bolts.g.instanceCount = BOLTS;
      return { kill: (hit) => { if (s.b === b) end(s, hit); } };
    },
    hit({ point, core, open }) {
      hitAt.copy(point); lastHit = point; let s = null, best = 1e9; for (const x of list) if (x.b) { const d = x.head.distanceToSquared(point); if (d < best) { best = d; s = x; } } const dir = s ? _c.copy(s.dir) : _c.copy(point).sub(ctx.camera.position).normalize();
      near(point, 0.35, _a); const hot = open && core;
      if (!open) { // glances off: hard star, few sparks thrown back along the hide, no haze
        card(KIND.CLINK, _a, dir, core ? 0.22 : 0.19, core ? 0.72 : 0.6, 0.9); light.hit = Math.max(light.hit, 0.22); light.hitFire = 0; light.hitPos.copy(_a);
        const side = _b.crossVectors(dir, UP).normalize().multiplyScalar(Math.random() < 0.5 ? 1 : -1); for (let i = 0; i < 16; i++) { dirRnd(_r).multiplyScalar(rnd(0.3, 1.5)).addScaledVector(dir, -rnd(0.4, 2.2)).addScaledVector(side, rnd(1.5, 5.5)).addScaledVector(UP, rnd(0.5, 3)); put(sparks, _a, _r, rnd(0.16, 0.42), rnd(0.011, 0.02), 0.006, i % 4 ? PALE : GOLD, rnd(4, 9), 1, 11, 1, 0.03); } return;
      }
      const k = hot ? 1 : 0.74; if (hot) card(KIND.FIRE, near(point, 0.1, _b).addScaledVector(UP, 0.4), dir, 0.32, 3.0, 2.3); else card(KIND.FIRE, near(point, 0.1, _b).addScaledVector(UP, 0.12), dir, 0.26, 1.1, 1.6);
      card(KIND.BURST, _a, dir, hot ? 0.58 : 0.42, 1.86 * k, hot ? 2.5 : 1.8); light.hit = hot ? 1 : 0.62; light.hitFire = hot ? 1 : 0.35; light.hitPos.copy(near(point, 0.9, _b));
      const sc = Math.max(1, ctx.camera.position.distanceTo(point) / 8); near(point, 0.8, _n);                                 // sparks keep a readable size at range
      for (let i = 0, n = hot ? 10 : 6, a = rnd(0, 6.283); i < n; i++) { a += 2.4; _r.crossVectors(dir, UP).normalize().multiplyScalar(Math.cos(a)).addScaledVector(UP, Math.sin(a) * 0.9).multiplyScalar((0.5 + 1.4 * Math.sqrt(i / n)) * k); _b.copy(_n).addScaledVector(_r, 0.42); put(haze, _b, _r, rnd(0.45, 0.64), rnd(0.5, 0.8) * k, rnd(1.0, 1.7) * k, i % 3 ? DEEP : BLUE, 1.0, 0.8, -0.3, 3, 0, rnd(-0.6, 0.6)); }
      for (let i = 0, n = hot ? 34 : 20; i < n; i++) { dirRnd(_r); _b.copy(_a).addScaledVector(_r, 0.45 * k); _r.multiplyScalar(rnd(5, 12) * k).addScaledVector(dir, -rnd(0, 2)); put(sparks, _b, _r, rnd(0.16, 0.4), rnd(0.012, 0.024) * sc, 0.006 * sc, CYAN, rnd(2, 4.5), 1, 2, 5, 0.016); }        // needles of light
      for (let i = 0, n = hot ? 64 : 34; i < n; i++) { dirRnd(_r); _b.copy(_n).addScaledVector(_r, rnd(0.55, 1.35) * k); _r.multiplyScalar(rnd(0.5, 2.6) * k); put(sparks, _b, _r, rnd(0.36, 0.64), rnd(0.014, 0.034) * sc, 0.01 * sc, i % 3 ? CYAN : BLUE, rnd(3, 7), 1.5, 0.6, 3.2, 0); }                    // twinkling motes
      for (let i = 0, n = hot ? 64 : 14; i < n; i++) { dirRnd(_r).multiplyScalar(rnd(1.2, hot ? 6.5 : 4)); _r.y = Math.abs(_r.y) * 0.9 + rnd(-0.8, 1.4); _b.copy(_n).addScaledVector(_r, 0.05); put(sparks, _b, _r, rnd(0.35, hot ? 1.0 : 0.6), rnd(0.013, 0.027) * sc, 0.008 * sc, i % 3 ? EMBER : GOLD, rnd(3, 7), 1, 6, 1.6, 0.022); } // embers
    },
    floor({ pos }) {
      _a.copy(pos); _a.y = 0.03; card(KIND.FLOOR, _a, UP, 0.26, 0.95, 0.12); _a.y = 0.14; card(KIND.BURST, _a, UP, 0.24, 0.62, 0.25); light.hit = Math.max(light.hit, 0.3); light.hitFire = 0; light.hitPos.copy(pos).setY(0.45);
      for (let i = 0; i < 22; i++) { dirRnd(_r).multiplyScalar(rnd(0.6, 3)); _r.y = Math.abs(_r.y) * 1.5 + 0.4; put(sparks, _a, _r, rnd(0.2, 0.5), rnd(0.009, 0.02), 0.005, i % 3 ? CYAN : PALE, rnd(4, 9), i % 2 ? 1 : 1.5, 7, 1.5, 0.025); }
      put(haze, _a, _r.set(0, 0.5, 0), 0.4, 0.35, 0.8, BLUE, 0.9, 0.6, 0, 2, 0);
    },
    update(dt, t, F) {
      now.value += dt; sparks.update(dt); haze.update(dt); let any = false; for (let i = 0; i < CARDS; i++) if (die[i] > now.value) { any = true; break; } if (!any) { cards.g.instanceCount = 0; muzzle.slot = -1; if (now.value > 2000) rewind(); }
      // the flash stays on the hand while the hero runs
      if (muzzle.slot >= 0) { if (now.value > muzzle.until) muzzle.slot = -1; else if (F?.hero?.palm) { const k = muzzle.slot * 4, a = cards.a.iA.array; light.muzzlePos.copy(F.hero.palm).addScaledVector(muzzle.dir, 0.08); a[k] = light.muzzlePos.x; a[k + 1] = light.muzzlePos.y; a[k + 2] = light.muzzlePos.z; cards.a.iA.needsUpdate = true; } }
      let live = false, lead = null; const { iHead, iTail, iMore } = bolts.a;
      for (const s of list) {
        const k = s.i * 4; if (!s.on) { iHead.array[k + 3] = iTail.array[k + 3] = 0; continue; } live = true; s.age += dt; let core = 1, trail = 1;
        if (s.b) { s.head.copy(s.b.pos); s.dir.copy(s.b.dir); _a.copy(s.tail).sub(s.head); const l = _a.length(); if (l > TRAIL) s.tail.copy(s.head).addScaledVector(_a, TRAIL / l); if (!lead || s.age > lead.age) lead = s;
          if ((s.shed += dt * 55) > 1) { s.shed = 0; dirRnd(_r).multiplyScalar(0.5).addScaledVector(s.dir, 7); _a.copy(s.head).addScaledVector(s.dir, -rnd(0.1, 1.2)).addScaledVector(_r, 0.03); put(sparks, _a, _r, rnd(0.12, 0.3), rnd(0.007, 0.014), 0.003, CYAN, 7, 1, 0.5, 4, 0.015); } }
        else { s.end += dt; core = 1 - sat(s.end / 0.05); trail = 1 - sat(s.end / 0.15); s.tail.lerp(s.head, 1 - Math.exp(-dt * 11)); if (s.end > 0.15) { s.on = false; core = trail = 0; } }
        s.head.toArray(iHead.array, k); iHead.array[k + 3] = core * smooth(0, 0.03, s.age + 0.015); s.tail.toArray(iTail.array, k); iTail.array[k + 3] = trail; iMore.array[k] = s.age; iMore.array[k + 1] = s.seed;
      }
      if (live) iHead.needsUpdate = iTail.needsUpdate = iMore.needsUpdate = true; else bolts.g.instanceCount = 0;
      // at most three lights: the hand, the leading bolt, the last impact
      light.muzzle = Math.max(0, light.muzzle - dt * 6.5); light.hit = Math.max(0, light.hit - dt * (light.hit > 0.5 ? 2.2 : 3.4)); light.hitFire = Math.max(0, light.hitFire - dt * 4);
      if (light.muzzle > 0.02) ctx.lights.glow('muzzle', light.muzzlePos, 0x3fc4ff, 15 * light.muzzle, 5, 0.3, WATER); if (lead) ctx.lights.glow('bolt', lead.head, 0x25b0d7, 17, 7.5, 0.35, WATER); if (light.hit > 0.02) ctx.lights.glow('boltHit', light.hitPos, light.hitFire > 0.55 ? col.set(0xff9a4a) : col.set(0x2f8dff), (light.hitFire > 0.55 ? 62 : 92) * light.hit * light.hit + 12 * light.hit, 10, 0.5);
    },
    reset() { rewind(); bolts.g.instanceCount = 0; for (const s of list) { s.on = false; s.b = null; } sparks.clear(); haze.clear(); light.hit = light.muzzle = light.hitFire = 0; lastHit = null; },
  };
  return api;
}
