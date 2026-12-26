// Jet, burning floor, smoke and mouth glow as one ray-marched volume that samples the baked flame simulation (fireTile.js):
//   jet    the simulation sheet is the cross-section of the stream and its time axis runs along the stream, so what left the mouth earlier is
//          further away: smooth at the mouth, rolling billows downstream. It parts round the shield like water round a stone.
//   crown  flames that roll off the foot of the jet to all sides. Here the sheet stands upright, so its curls are seen from the front.
//   floor  the sheet lies on the ground and its time axis points down, so flames rise out of the floor and lean away from the jet.
//   smoke  low brown haze that climbs behind the fire and is lit by it.
// The march runs in its own small target (about 480 lines, half of that for the floor reflection) right before it is blended into the picture.
import * as THREE from 'three';

export const RAMP = /* glsl */ `// heat 0..1 -> light. The stops are the flame colours of the clip taken back through the film curve.
vec3 ramp(float h){
  vec3 c = mix(vec3(0.10, 0.022, 0.010), vec3(0.60, 0.150, 0.062), smoothstep(0.02, 0.20, h)); c = mix(c, vec3(1.13, 0.245, 0.085), smoothstep(0.16, 0.40, h));
  c = mix(c, vec3(1.70, 0.420, 0.095), smoothstep(0.36, 0.60, h)); c = mix(c, vec3(2.40, 0.820, 0.130), smoothstep(0.56, 0.80, h)); return mix(c, vec3(3.3, 2.20, 0.60), smoothstep(0.78, 1.02, h)); }
`;
const RAY_VERT = 'varying vec3 vRay; varying vec2 vUv; void main(){ vUv = position.xy*0.5 + 0.5; vRay = transpose(mat3(viewMatrix))*vec3(position.xy/vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -1.0); gl_Position = vec4(position.xy, 0.0, 1.0); }';
const MARCH = /* glsl */ `
precision highp float; precision highp sampler3D; precision highp sampler2D; varying vec3 vRay; varying vec2 vUv;
uniform sampler3D uTile, uNoise3D; uniform sampler2D uDepthTex; uniform float uIsReflection, uTime, uT; uniform vec3 uSunDir;
uniform vec3 uMouth, uDir, uSide, uCore, uHero; uniform vec4 uJet, uFlow, uFoot, uSpread, uShield, uHaze, uWind, uFlare;
// uJet: front, strength, dying 0..1.3, aim height | uFlow: bend length, where the stream breaks up, crown radius, crown strength | uFoot: x, z, arena radius, strength
// uSpread: side, forward, back, height | uHaze: height, density, firelight, how fresh the floor fire is | uWind: centre, strength | uFlare: strength, radius
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float noise(vec3 p){ return textureLod(uNoise3D, p, 0.0).r; }
${RAMP}
void clip(float a, float b, inout vec2 r){ if(b > 1e-6) r.y = min(r.y, -a/b); else if(b < -1e-6) r.x = max(r.x, -a/b); else if(a > 0.0) r.y = -1.0; }  // keep the part of the ray where a + b*t <= 0

// heat of the stream; skip = distance that is safely empty
float jet(vec3 p, float lod, out float soot, out float skip){
  vec3 q = p - uMouth; float s = dot(q, uDir), x = dot(q, uSide), sp = max(s, 0.0), u = clamp(s/uFlow.x, 0.0, 1.0), turb = smoothstep(-0.2, 2.6, sp), last = smoothstep(uFlow.y*0.5, uFlow.y - 0.5, sp), away = smoothstep(uFlow.x - 0.5, uFlow.x + 5.5, sp); soot = 0.0;   // away: past its foot the stream spreads, sinks, cools and breaks up
  float lid = mix(uMouth.y + 0.70, 1.95, smoothstep(0.0, 4.5, sp)); skip = max(0.0, (p.y - lid - 0.2)*0.85);
  float yc = mix(uMouth.y, uJet.w, u*(2.0 - u)) - 0.22*away, rl = 0.34 + 0.92*(1.0 - exp(-sp*0.38)) - 0.52*last, rv = 0.32 + 0.50*(1.0 - exp(-sp*0.42)) - 0.14*last; rl = max(rl, 0.3)*(1.0 + 0.6*u*(1.0 - last)*exp(-p.y*1.8))*(1.0 + 0.40*away*(1.0 - last)); rv = max(rv, 0.3)*(1.0 + 0.25*away*(1.0 - last)); lod = max(0.0, lod - log2(min(rl, rv)));
  vec2 d = vec2(x, p.y - yc); float calm = 1.0;
  if(uShield.w > 0.0){ vec2 o = vec2(dot(uShield.xyz - uMouth, uSide), uShield.y - yc); float ax = s - dot(uShield.xyz - uMouth, uDir), R = 0.80*uShield.w*smoothstep(-1.0, -0.05, ax)*(1.0 - smoothstep(1.2, 6.5, ax));
    vec2 w = d - o; float l = length(w) + 1e-3; calm = smoothstep(R*0.96, R*1.06 + 0.02, l); d = o + w*(sqrt(max(l*l - R*R, 0.0))/l); }
  d /= vec2(rl, rv); float rho0 = length(d); skip = max(skip, max(0.0, rho0 - mix(1.45, 1.95, turb))*min(rl, rv)); if(skip > 0.0) return 0.0;
  // the rim trails a little behind the core and rises as it ages; a coarse swirl bends the whole stream
  float age = sp/16.0, tm = uT - age - 0.12*smoothstep(0.15, 1.3, rho0)*(1.0 - exp(-sp*0.4)); d.y -= 0.7*age*age*rho0;
  vec2 wb = 0.10*sin(vec2(tm*7.1 + d.y*2.3, tm*8.3 + d.x*2.0 + 1.7)) + 0.09*sin(vec2(tm*19.0 - d.y*3.9 + 0.6, tm*16.0 - d.x*4.7)) + (textureLod(uTile, vec3(d*0.17 + 0.6, tm*1.3), 3.0).r - 0.45)*vec2(0.5, -0.4); d += wb*mix(0.25, 1.5, turb)*(1.0 - 0.5*last); float rho = length(d);
  float cut = uJet.z*mix(1.8, 0.80, exp(-sp*1.4)) + 2.0*smoothstep(0.0, -0.18, s) + 0.30*last + 0.40*last*last + 0.26*smoothstep(uFlow.x*0.7, uFlow.x + 3.0, sp) + 0.80*away + 2.4*smoothstep(lid - 0.6, lid + 0.2, p.y) + 2.4*smoothstep(uFlow.y - 0.3, uFlow.y + 1.6, s + wb.x);
  float h = (1.0 - rho)*mix(1.8, 1.25, turb) + mix(0.36, 0.44, turb) - cut, edge = min(rho, 1.0), rag = mix(0.35, 0.60 + 0.90*edge, turb) + 0.40*away; if(h < -1.1) return 0.0;
  vec4 n = textureLod(uTile, vec3(d*mix(0.30, 0.62, turb)*(1.0 + 0.3*away) + 0.37, tm*3.2), max(0.0, lod - 1.1)); h += (n.r - 0.42)*rag - 1.7*smoothstep(uJet.x - 2.2, uJet.x + 0.1, s + rho*rho*0.6 - (n.r - 0.42)*2.2*turb); soot = n.g*turb;
  if(h > -0.45*turb && h < 1.0 + 0.4*turb) h += (textureLod(uTile, vec3(d.yx*1.35 + 0.11, tm*5.3 + 0.5), lod).r - 0.42)*(0.55 + 0.45*edge + 0.20*away)*turb;
  return clamp(h, 0.0, 1.0)*calm*uJet.y; }

// 1 in the lee of the shield
float behind(vec3 p){ if(uShield.w <= 0.0) return 0.0; vec3 w = p - uShield.xyz; float ax = dot(w, uDir); return uShield.w*smoothstep(-0.2, 0.7, ax)*(1.0 - smoothstep(2.0, 6.0, ax))*(1.0 - smoothstep(0.6, 1.4, abs(dot(w, uSide)))); }
// a ring vortex that runs outwards along the floor and winds the flames up: tells where the gas at q (distance, height) came from
vec2 unroll(vec2 q, float w, float R){ vec2 c = vec2(R*(0.25 + 0.68*w), 0.45 + 0.45*w), d = q - c; float a = 1.5*sin(w*3.14159)*exp(-dot(d, d)*2.2), k = cos(a), n = sin(a); return c + mat2(k, -n, n, k)*d; }
float crown(vec3 p, float lod){
  vec2 f = p.xz - uFoot.xy; float a = dot(f, uDir.xz), b = dot(f, uSide.xz), R = uFlow.z, r = length(f) + 1e-3; if(r > R) return 0.0;
  float ca = a/r, cb = b/r, w = uT*0.9 + 0.45*sin(ca*2.3 + uT*0.7) + 0.45*sin(cb*2.9 - uT*0.5 + 1.0); vec2 q = unroll(unroll(vec2(r, p.y), fract(w), R), fract(w + 0.5), R);
  float N = noise(vec3(r*0.17 - uT*0.62, ca*0.28 + 0.2, cb*0.28 + uT*0.16)), E = 0.55 + 1.3*smoothstep(0.35, 0.64, N);      // humps that travel outwards
  float h = 0.80 - 0.55*max(q.y, 0.0)/E - 0.58*smoothstep(0.1, 1.0, r/R) - 1.2*smoothstep(0.82, 1.0, r/R) - 1.5*smoothstep(1.7, 2.3, p.y) - 0.8*behind(p) - 0.7*smoothstep(-0.4, 1.0, a)*(1.0 - smoothstep(0.7, 1.9, abs(b))); if(h < -0.95) return 0.0;
  vec2 g = vec2(q.x*0.46 - uT*1.25, q.y*0.36 - uT*0.45) + (N - 0.5)*vec2(0.4, 0.7); float n = textureLod(uTile, vec3(g, uT*0.8 + a*0.05 + N*0.2), max(0.0, lod - 1.3)).r - 0.42; h += n*1.05;
  if(h > -0.42) h += (textureLod(uTile, vec3(r*0.92 - uT*2.4 + n*0.45, p.y*0.86 - uT*1.15 + n*0.3, uT*1.5 + (a + b)*0.075), max(0.0, lod - 0.3)).r - 0.42)*1.15;   // lumps that are not wound up, only bent by the big curls
  return clamp(h - 1.1*(1.0 - uFlow.w), 0.0, 1.0); }

float sheet(vec3 p, float lod, out float glow){
  vec2 f = p.xz - uFoot.xy; float a = dot(f, uDir.xz), b = dot(f, uSide.xz); vec2 e2 = vec2(b/uSpread.x, a/(a > 0.0 ? uSpread.y : uSpread.z)); float big = noise(vec3(f*0.045 + 0.2, uT*0.12));
  float e = length(e2) + (big - 0.5)*0.6, mask = smoothstep(1.04, 0.70, e)*smoothstep(uFoot.z + 0.6, uFoot.z - 1.2, length(p.xz)); glow = 0.0; if(mask <= 0.0) return 0.0;
  float d2 = dot(f, f), near = exp(-d2*0.035), rush = smoothstep(0.35, 0.9, e), fresh = uHaze.w; vec2 g = vec2(b*0.50, a*1.15 - uT*4.6);   // long low waves that roll away from the beast
  float H = uSpread.w*(0.55 + 0.9*near)*(0.7 + 0.9*big), y = p.y/H, amp = mix(0.72, 1.25, fresh); glow = mask*exp(-y*1.6)*(0.4 + big*0.8)*(0.45 + 0.55*smoothstep(-5.0, 3.5, a));
  float h = 0.02 + 0.36*exp(-d2*0.035) + (0.25 + 0.14*rush)*fresh*exp(-d2*0.009) - (y*0.22 + y*y*0.22)/mask - 0.3*behind(p); if(h < -0.5*amp) return 0.0;
  h += (textureLod(uTile, vec3(mat2(0.8,-0.6,0.6,0.8)*g*0.11 + 0.31, uT*0.36 - p.y*0.22), max(0.0, lod - 1.7)).r*0.40 - 0.47)*amp; if(h < -0.65*amp) return 0.0;
  h += textureLod(uTile, vec3(g*0.36 + (big-0.5)*0.5, uT*0.75 - p.y*0.6), lod).r*0.68*amp; return clamp(h*mask - 0.8*(1.0 - uFoot.w), 0.0, 1.0); }

// smoke: density and colour (daylight plus the glow of the fire below); the flame simulation, slow and metres wide, gives it real billows
float smoke(vec3 p, vec3 day, out vec3 col){
  vec2 f = p.xz - uFoot.xy; float a = dot(f, uDir.xz), b = dot(f, uSide.xz), e = length(vec2(b/(uSpread.x + 2.0), a/(a > 0.0 ? uSpread.y + 1.5 : uSpread.z + 5.0)));
  float n = noise(p*vec3(0.058, 0.066, 0.058) + vec3(uT*0.02, -uT*0.13, 0.13)), m = textureLod(uTile, vec3(b*0.125 + n*0.6, p.y*0.150 - uT*0.13 + n*0.4, uT*0.13 + a*0.022), 1.0).r, puff = smoothstep(0.34, 0.57, n), c = n*0.4 + m*0.6;   // separate clouds, each with curls of its own
  float H = uHaze.x*(0.25 + 1.25*puff), front = smoothstep(0.55, 0.92, e)*uHaze.w, d = smoothstep(1.10, 0.86, e + (c - 0.45)*0.7)*exp(-p.y/H)*(0.12 + (0.45 + 1.6*puff)*smoothstep(0.30, 0.60, c))*(1.0 + 1.6*front);
  col = (0.55 + 1.0*m)*(day + vec3(0.86, 0.240, 0.085)*exp(-p.y*0.42)*(0.15 + 0.85*exp(-length(f)*0.10))*uHaze.z); return d*uHaze.y; }

void main(){
  float len = length(vRay); bool refl = uIsReflection > 0.5; vec3 ro = cameraPosition, rd = vRay/len; float tz = min(textureLod(uDepthTex, vUv, 0.0).r*len, 60.0), t0 = refl ? max(0.05, (0.02 - ro.y)/max(rd.y, 1e-3)) : 0.05;
  float j = ign(gl_FragCoord.xy + fract(uTime*7.0)*61.0), core = length(cross(uCore - ro, rd)), tCore = dot(uCore - ro, rd), seeCore = smoothstep(0.22, 0.75, core), tHero = dot(uHero - ro, rd);
  // --- where the ray crosses the jet (J), the layer over the floor (S) and the crown (C)
  vec2 J = vec2(t0, tz), S = J, C = J; vec3 q = ro - uMouth; float s0 = dot(q, uDir), sd = dot(rd, uDir), x0 = dot(q, uSide), xd = dot(rd, uSide);
  clip(-s0 - 0.25, -sd, J); clip(s0 - uJet.x - 0.3, sd, J); clip(s0 - uFlow.y - 1.8, sd, J); clip(x0 - 1.0 - 0.36*s0, xd - 0.36*sd, J); clip(-x0 - 1.0 - 0.36*s0, -xd - 0.36*sd, J); clip(x0 - 2.7, xd, J); clip(-x0 - 2.7, -xd, J);
  clip(ro.y - max(uMouth.y, 2.2) - 0.6, rd.y, J); clip(-ro.y, -rd.y, J); J.x = max(J.x, tHero - mix(3.0, 0.6, uShield.w)); if(uJet.y <= 0.0 || uJet.x < 0.05) J.y = -1.0;
  clip(ro.y - uSpread.w*2.6, rd.y, S); clip(-ro.y, -rd.y, S); if(uFoot.w <= 0.0) S.y = -1.0;
  vec2 fo = ro.xz - uFoot.xy, fd = rd.xz; float fb = dot(fo, fd)/dot(fd, fd), fc = fb*fb - (dot(fo, fo) - uFlow.z*uFlow.z)/dot(fd, fd); C.x = max(C.x, -fb - sqrt(max(fc, 0.0))); C.y = min(C.y, -fb + sqrt(max(fc, 0.0))); clip(ro.y - 2.3, rd.y, C); clip(-ro.y, -rd.y, C); if(uFlow.w <= 0.0 || fc <= 0.0) C.y = -1.0;
  bool hj = J.y > J.x, hs = S.y > S.x, hc = C.y > C.x; float T = 1.0, along = smoothstep(0.55, 0.95, abs(sd)); vec3 L = vec3(0);
  if(hj || hs || hc){
    float t = min(hj ? J.x : 1e5, min(hs ? S.x : 1e5, hc ? C.x : 1e5)), first = 1.0, idle = 1.0, skip = 0.0, end = max(hj ? J.y : 0.0, max(hs ? S.y : 0.0, hc ? C.y : 0.0)); int N = refl ? 32 : 76;
    for(int i=0;i<76;i++){ if(i >= N || T < 0.03) break;
      bool a = hj && t < J.y && t >= J.x - 1e-3, b = hs && t < S.y && t >= S.x - 1e-3, c = hc && t < C.y && t >= C.x - 1e-3;
      if(!a && !b && !c){ float nx = 1e5; if(hj && t < J.x) nx = J.x; if(hs && t < S.x) nx = min(nx, S.x); if(hc && t < C.x) nx = min(nx, C.x); if(nx > 9e4) break; t = nx; first = 1.0; continue; }
      // small steps near the eye, longer ones further away, never so small that the ray runs out of steps before its end; empty space is jumped over
      float dt = max((a || c ? max(0.08, t*0.0155) : max(0.09, t*0.026))*(refl ? 2.2 : t < tHero - 0.6 ? 1.5 : 1.0)*idle, t*log(max(end/t, 1.0))/float(N - i)), jump = b || c ? 0.0 : skip*0.9;
      if(jump > dt){ t += jump; first = 1.0; } else { t += first > 0.5 ? dt*(0.1 + 0.9*j) : dt; first = 0.0; } if(t > end) break;
      vec3 p = ro + rd*t; float lod = log2(max(max(dt*64.0, t*0.22), 1.0)), soot = 0.0, glow = 0.0, h = 0.0, k = 0.0, f = 0.0, w = 0.0; skip = 0.0;
      if(a){ h = jet(p, lod, soot, skip); float v = smoothstep(tHero - 0.5, tHero - 0.5 + min(7.0, uFlow.y*0.6), t); k = (0.4*smoothstep(0.02, 0.25, h) + 8.0*h*h*h)*mix(1.0, 0.05 + 0.95*v*v*v, along); }   // seen from behind the hero the near end is thin, so the hot middle shows
      if(b) f = sheet(p, max(0.0, lod - 2.6), glow)*smoothstep(1.0, 5.0, t);
      if(c) w = crown(p, lod);
      float open = (t < tCore ? mix(0.3, 1.0, seeCore) : 1.0), near = smoothstep(tHero - 0.6, tHero + 0.9, t); w *= mix(0.45, 1.0, near); f *= mix(0.55, 1.0, max(near, smoothstep(0.35, 0.05, p.y))); glow *= mix(0.40, 1.0, near); idle = h + f + w + glow > 0.0 ? 1.0 : 1.7;
      if(k > 0.0){ float al = 1.0 - exp(-k*open*dt); L += T*al*ramp(h)*(1.0 - 0.35*soot*(1.0-h)); T *= 1.0 - al*0.92; }
      if(w > 0.0){ float al = 1.0 - exp(-(1.9*smoothstep(0.03, 0.16, w) + 6.0*w*w)*open*mix(0.35, 1.0, near)*dt); L += T*al*ramp(w*0.95); T *= 1.0 - al*0.88; }
      if(f + glow > 0.0){ float al = 1.0 - exp(-(3.4*f*sqrt(f) + mix(0.18, 0.30, uHaze.w)*glow*uFoot.w)*dt); L += T*al*mix(vec3(1.00, 0.270, 0.105), ramp(f*1.1), smoothstep(0.08, 0.36, f)); T *= 1.0 - al*0.85; } } }
  // --- smoke behind it
  if(uHaze.y > 0.0 && T > 0.02){ vec2 R = vec2(t0, tz); clip(ro.y - uHaze.x*3.0, rd.y, R); clip(-ro.y, -rd.y, R);
    if(R.y > max(R.x, 4.0)){ const int M = 11; float Th = 1.0; vec3 Lh = vec3(0); vec3 day = mix(vec3(0.225, 0.200, 0.172), mix(vec3(0.165, 0.118, 0.096), vec3(0.275, 0.195, 0.158), uHaze.w), uHaze.z)*(1.05 - 0.60*max(dot(rd, uSunDir), 0.0)), col;     // bright dust first, dark smoke later, grey mist when the fire is out; darker against the sun
      // layers at fixed distances with little jitter: billows stay visible instead of dissolving in noise
      for(int i=0;i<M;i++){ float x = (float(i) + 0.38 + 0.24*j)/float(M), t = 3.5 + 42.0*pow(x, 1.5), dt = 63.0*sqrt(x)/float(M); if(t < R.x) continue; if(t > tz) break;
        float v = smoke(ro + rd*t, day, col)*smoothstep(2.5, 10.0, t)*min(1.0, (tz - t)*0.6); if(t < tCore) v *= mix(0.35, 1.0, seeCore); float al = 1.0 - exp(-v*dt); Lh += Th*al*col; Th *= 1.0 - al; }
      L += T*Lh; T *= Th; } }
  // --- hot air round the chest and the ball of light in the mouth
  if(uWind.w > 0.0){ vec3 o = uWind.xyz - ro; float tc = dot(o, rd), r = 2.3; if(length(rd*tc - o) < r && tc > 0.0){ float hf = sqrt(r*r - dot(rd*tc - o, rd*tc - o)), dt = hf*0.25; vec2 ax = normalize(vec2(-o.z, o.x));       // wisps on a sheet that faces the camera
    for(int i=0;i<8;i++){ float t = tc + hf*((float(i) + j)*0.25 - 1.0); if(t > tz || t < t0) continue; vec3 w = ro + rd*t - uWind.xyz; float x = dot(w.xz, ax), g = max(0.0, 1.0 - dot(w, w)/(r*r)); g *= g;
      float n = textureLod(uTile, vec3(x*0.34 + w.y*0.05, w.y*0.30 - uT*0.55, uT*0.9 + t*0.06), 1.5).r, hh = clamp(g*0.95 + (n - 0.45)*1.1 - 0.42, 0.0, 1.0); L += (vec3(1.5, 0.40, 0.11)*g*(0.03 + 0.20*n) + ramp(hh)*hh*0.8)*uWind.w*dt; } } }
  if(uFlare.x > 0.0){ vec3 o = uMouth - ro; float tm = dot(o, rd); vec3 w = rd*tm - o; if(tm > t0){ float n = textureLod(uTile, vec3(dot(w, uSide)*0.55 + 0.3, w.y*0.55 - uT*0.8, uT*2.0), 2.0).r, d = length(w)/uFlare.y*(1.25 - 0.55*n);
    float I = uFlare.x*smoothstep(-0.9, 0.1, tz - tm), hot = min(1.0, I*exp(-d*d*2.2)); L += vec3(5.0, mix(1.4, 3.9, hot), mix(0.3, 1.7, hot))*exp(-d*d*2.2)*I + vec3(1.5, 0.42, 0.08)*exp(-d*1.7)*0.55*I; } }
  gl_FragColor = vec4(min(L, vec3(30.0)), 1.0 - T); }`;

// blend the small target into the picture: a soft tent that melts the sampling noise, and near the edges of things in front only texels of the same depth
const BLEND = /* glsl */ `precision highp float; precision highp sampler2D; uniform sampler2D tFire, uDepthTex; uniform vec2 uResolution, uLow; uniform float uIsReflection; uniform vec4 uHaze;
float D(vec2 p){ return min(textureLod(uDepthTex, p, 0.0).r, 90.0); }
void main(){ vec2 uv = gl_FragCoord.xy/uResolution, t = 1.0/uLow; float z = D(uv); vec4 s = vec4(0); vec4 n = vec4(D(uv + vec2(t.x, 0.0)), D(uv - vec2(t.x, 0.0)), D(uv + vec2(0.0, t.y)), D(uv - vec2(0.0, t.y)));
  if(max(max(n.x, n.y), max(n.z, n.w)) - min(min(n.x, n.y), min(n.z, n.w)) < 0.4 + z*0.16){ vec2 h = t*0.5; s = 0.25*(textureLod(tFire, uv + h, 0.0) + textureLod(tFire, uv - h, 0.0) + textureLod(tFire, uv + vec2(h.x, -h.y), 0.0) + textureLod(tFire, uv + vec2(-h.x, h.y), 0.0)); }
  else { vec2 q = uv*uLow - 0.5, b = floor(q), f = q - b; float w = 0.0; for(int i=0;i<4;i++){ vec2 o = vec2(float(i&1), float(i>>1)), c = (b + o + 0.5)/uLow, k = mix(1.0 - f, f, o); float g = (k.x*k.y + 0.004)/(0.03 + abs(D(c) - z)/(0.25 + z*0.07)); s += textureLod(tFire, c, 0.0)*g; w += g; } s /= w; }
  if(s.a + s.r < 0.003) discard; if(uIsReflection > 0.5) s.rgb *= mix(vec3(1.0), vec3(1.4, 2.0, 2.4), uHaze.z*min(uHaze.y*3.3, 1.0)); gl_FragColor = s; }`;

// The smoke overhead takes the daylight away, so the floor is lit by fire alone: multiplies the picture, most of all on the floor, never on the hero.
// The mirrored flames are made brighter by the same amount (see BLEND), so their reflection on the wet floor stays.
const SHADE = /* glsl */ `precision highp float; precision highp sampler2D; varying vec3 vRay; varying vec2 vUv; uniform sampler2D uDepthTex; uniform vec3 uDir, uSide, uHero; uniform vec4 uFoot, uSpread, uHaze;
void main(){ vec3 p = cameraPosition + vRay*min(textureLod(uDepthTex, vUv, 0.0).r, 400.0); vec2 f = p.xz - uFoot.xy; float a = dot(f, uDir.xz), b = dot(f, uSide.xz), e = length(vec2(b/(uSpread.x + 1.5), a/(a > 0.0 ? uSpread.y + 2.0 : uSpread.z + 3.0)));
  float k = smoothstep(1.2, 0.5, e)*mix(0.30, 1.0, smoothstep(0.7, 0.05, p.y))*min(uHaze.y*3.3, 1.0)*mix(0.12, 1.0, uHaze.z)*(1.0 - smoothstep(1.3, 0.9, length(p.xz - uHero.xz))*smoothstep(0.06, 0.20, p.y)); if(k < 0.004) discard;
  gl_FragColor = vec4(mix(vec3(1.0), mix(vec3(0.72, 0.66, 0.62), vec3(0.72, 0.47, 0.37), uHaze.z), k), 1.0); }`;

// hot air: bends the picture above the flames, never the hero in front of them. Runs in ctx.distort right after the march, so it sees this frame's fire.
const AIR = /* glsl */ `precision highp float; precision highp sampler2D; precision highp sampler3D; uniform sampler2D tFire, uDepthTex; uniform sampler3D uNoise3D; uniform vec3 uHero; uniform vec2 uResolution; uniform float uT, uK; varying vec2 vUv;
float heat(float dy){ return smoothstep(0.55, 2.0, textureLod(tFire, vUv - vec2(0.0, dy), 0.0).r); }
void main(){ float k = (heat(0.0) + heat(0.035) + 0.8*heat(0.075) + 0.55*heat(0.125) + 0.3*heat(0.18))*0.5*uK, zh = -(viewMatrix*vec4(uHero, 1.0)).z; k *= smoothstep(zh + 0.4, zh + 2.2, textureLod(uDepthTex, vUv, 0.0).r); if(k < 0.004) discard;
  vec2 p = vec2(vUv.x*uResolution.x/uResolution.y, vUv.y); vec3 q = vec3(p*1.15 - vec2(0.0, uT*0.27), uT*0.16);
  vec2 n = vec2(textureLod(uNoise3D, q, 0.0).r, textureLod(uNoise3D, q + vec3(0.37, 0.11, 0.53), 0.0).r) - 0.5; gl_FragColor = vec4(n*vec2(0.020, 0.030)*min(k, 1.0), 0.0, 1.0); }`;

export class FireVolume {
  set visible(v) { this.mesh.visible = this.air.visible = this.shade.visible = v; }
  constructor(ctx, tile) {
    const val = (value) => ({ value }), v4 = () => val(new THREE.Vector4()), v3 = (x = 0, y = 0, z = 0) => val(new THREE.Vector3(x, y, z)), U = ctx.uniforms, NONE = { depthTest: false, depthWrite: false };
    const RT = () => new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }); this.main = RT(); this.refl = RT();
    this.u = { uTile: val(tile), uNoise3D: U.uNoise3D, uDepthTex: U.uDepthTex, uIsReflection: U.uIsReflection, uTime: U.uTime, uSunDir: U.uSunDir, uMouth: v3(), uDir: v3(0, 0, 1), uSide: v3(1), uCore: v3(), uHero: v3(), uJet: v4(), uFlow: v4(), uFoot: v4(), uSpread: v4(), uShield: v4(), uHaze: v4(), uWind: v4(), uFlare: v4(), uT: val(0) };
    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const march = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: RAY_VERT, fragmentShader: MARCH, ...NONE })); march.frustumCulled = false; const scene = new THREE.Scene(); scene.add(march);
    const bu = this.bu = { tFire: val(this.main.texture), uDepthTex: U.uDepthTex, uResolution: U.uResolution, uIsReflection: U.uIsReflection, uHaze: this.u.uHaze, uLow: val(new THREE.Vector2(1, 1)) };
    const shade = this.shade = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: RAY_VERT.replace('varying vec3 vRay;', 'uniform float uIsReflection; varying vec3 vRay;').replace(/}$/, ' if(uIsReflection > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }'), fragmentShader: SHADE, transparent: true, ...NONE, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendEquation: THREE.AddEquation }));
    shade.frustumCulled = false; shade.renderOrder = -9.6; shade.visible = false; ctx.fx.add(shade);
    const mesh = this.mesh = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: bu, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: BLEND, transparent: true, ...NONE, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }));
    mesh.frustumCulled = false; mesh.renderOrder = -9.5; /* after the waterfall and the mist banks, so the smoke covers them */ mesh.visible = false; ctx.fx.add(mesh);
    const air = this.air = new THREE.Mesh(tri, new THREE.ShaderMaterial({ uniforms: { tFire: val(this.main.texture), uDepthTex: U.uDepthTex, uResolution: U.uResolution, uNoise3D: U.uNoise3D, uHero: this.u.uHero, uT: this.u.uT, uK: val(1) }, vertexShader: 'varying vec2 vUv; void main(){ vUv = position.xy*0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: AIR, transparent: true, ...NONE, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation }));
    air.frustumCulled = false; air.visible = false; ctx.distort.add(air);
    // the march happens here, after the depth of this very view is known
    mesh.onBeforeRender = (r, _s, camera) => {
      const R = U.uResolution.value, rt = U.uIsReflection.value > 0.5 ? this.refl : this.main, k = rt === this.refl ? 0.5 : Math.min(0.75, Math.max(0.4, 480 / R.y)), w = Math.max(8, Math.round(R.x * k)), h = Math.max(8, Math.round(R.y * k)); if (rt.width !== w || rt.height !== h) rt.setSize(w, h);
      const prev = r.getRenderTarget(); r.setRenderTarget(rt); r.render(scene, camera); r.setRenderTarget(prev); bu.tFire.value = rt.texture; bu.uLow.value.set(w, h);
    };
  }
}
