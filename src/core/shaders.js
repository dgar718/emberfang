// Full-screen shaders used by the render pipeline.
import { NOISE } from '../lib/noise.glsl.js';

export const FULL_VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// Raw depth -> distance along the camera axis in metres. Sky becomes 1e5.
export const LINEARIZE = /* glsl */ `
precision highp float; varying vec2 vUv; uniform highp sampler2D tDepth; uniform mat4 uInvProj;
void main(){ float d = texture2D(tDepth, vUv).r; if(d >= 0.999999){ gl_FragColor = vec4(1e5); return; }
  vec4 p = uInvProj * vec4(vUv*2.0-1.0, d*2.0-1.0, 1.0); gl_FragColor = vec4(-p.z/p.w); }`;

// Horizon-style ambient occlusion from linear depth, half resolution.
export const AO = /* glsl */ `
precision highp float; varying vec2 vUv; uniform highp sampler2D tLin; uniform vec2 uTexel; uniform vec2 uRay; uniform float uRadius; uniform float uProjY;
vec3 pos(vec2 uv){ float z = texture2D(tLin, uv).r; return vec3((uv*2.0-1.0)*uRay, -1.0)*z; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
void main(){
  vec3 P = pos(vUv); float z = -P.z; if(z > 70.0){ gl_FragColor = vec4(1.0); return; }
  vec3 r = pos(vUv+vec2(uTexel.x,0.0))-P, l = P-pos(vUv-vec2(uTexel.x,0.0)), u = pos(vUv+vec2(0.0,uTexel.y))-P, d = P-pos(vUv-vec2(0.0,uTexel.y));
  vec3 dx = abs(r.z) < abs(l.z) ? r : l, dy = abs(u.z) < abs(d.z) ? u : d; vec3 N = normalize(cross(dx, dy));
  float rad = uRadius * uProjY / z; rad = min(rad, 0.16); float a0 = ign(gl_FragCoord.xy)*3.14159265, j = ign(gl_FragCoord.yx+17.3); float occ = 0.0;
  for(int i=0;i<3;i++){ float a = a0 + float(i)*1.04719755; vec2 dir = vec2(cos(a), sin(a)) * vec2(uTexel.x/uTexel.y, 1.0);
    for(int s=0;s<2;s++){ float sg = s==0 ? 1.0 : -1.0; float h = 0.0;
      for(int k=0;k<4;k++){ float t = (float(k)+0.35+0.65*j)/4.0; vec3 S = pos(vUv + sg*dir*rad*t*t) - P; float L = length(S) + 1e-4; float c = dot(N, S/L) - 0.12; h = max(h, c * (1.0 - smoothstep(0.6*uRadius, 1.6*uRadius, L))); }
      occ += h; } }
  float ao = clamp(1.0 - occ/6.0*1.5, 0.0, 1.0); gl_FragColor = vec4(mix(ao, 1.0, smoothstep(45.0, 70.0, z))); }`;
export const AO_BLUR = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tAO; uniform highp sampler2D tLin; uniform vec2 uStep;
void main(){ float z = texture2D(tLin, vUv).r, s = 0.0, w = 0.0;
  for(int i=-3;i<=3;i++){ vec2 q = vUv + uStep*float(i); float k = exp(-float(i*i)*0.18) * max(0.0, 1.0 - abs(texture2D(tLin, q).r - z)*4.0/(0.3+z*0.06)); s += texture2D(tAO, q).r*k; w += k; }
  gl_FragColor = vec4(w > 0.0 ? s/w : 1.0); }`;

export const MIST_BLUR = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform highp sampler2D tLin; uniform vec2 uStep;
void main(){ float z = texture2D(tLin, vUv).r, w = 0.0; vec4 s = vec4(0);
  for(int i=-3;i<=3;i++){ vec2 q = vUv + uStep*float(i); float k = exp(-float(i*i)*0.14) * max(0.02, 1.0 - abs(texture2D(tLin, q).r - z)*2.0/(0.6+z*0.12)); s += texture2D(tSrc, q)*k; w += k; }
  gl_FragColor = s/w; }`;

// Volumetric ground mist: a low slab ray-marched at half resolution, fed by up to 10 emitters.
export const MIST = /* glsl */ `
precision highp float; precision highp sampler3D; varying vec2 vUv;
uniform highp sampler2D tLin; uniform sampler3D tNoise; uniform vec2 uRay; uniform mat4 uCamWorld; uniform vec3 uCam; uniform float uTime; uniform vec3 uSunDir, uSunCol, uAmb;
uniform int uCount; uniform vec4 uA[10]; uniform vec4 uB[10]; uniform vec4 uC[10]; uniform vec4 uD[10]; uniform float uTop;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
void main(){
  vec3 rd = mat3(uCamWorld) * vec3((vUv*2.0-1.0)*uRay, -1.0); float z = min(texture2D(tLin, vUv).r, 75.0);
  float t0 = 0.05, t1 = z; if(uCam.y > uTop){ if(rd.y >= -1e-4){ gl_FragColor = vec4(0,0,0,1); return; } t0 = max(t0, (uTop-uCam.y)/rd.y); } else if(rd.y > 1e-4) t1 = min(t1, (uTop-uCam.y)/rd.y);
  if(t1 <= t0){ gl_FragColor = vec4(0,0,0,1); return; }
  const int N = 18; float len = length(rd), j = ign(gl_FragCoord.xy + fract(uTime*7.0)*61.0), T = 1.0; vec3 L = vec3(0); float cosT = dot(rd/len, uSunDir); float ph = 0.35 + 0.65*pow(max(cosT,0.0), 5.0);
  float pt = t0;
  for(int i=0;i<N;i++){ float f = (float(i)+j)/float(N); float t = t0 + (t1-t0)*f*f; float dt = (t-pt)*len; pt = t; vec3 p = uCam + rd*t;
    float n = texture(tNoise, p*vec3(0.11,0.16,0.11) + vec3(uTime*0.012, -uTime*0.01, uTime*0.02)).r, n2 = texture(tNoise, p*vec3(0.31,0.4,0.31) - vec3(uTime*0.04, uTime*0.03, 0.0)).r; float cl = clamp((n*0.65+n2*0.35)*2.4-0.62, 0.0, 1.4);
    float dens = 0.0; vec3 col = vec3(0);
    for(int e=0;e<10;e++){ if(e >= uCount) break; vec3 q = p - uA[e].xyz; float r = length(q.xz); float R = uA[e].w; float inner = uB[e].w; if(r > R*1.15) continue;
      float edge = 1.0 - smoothstep(R*0.72, R*1.08, r + (n-0.5)*R*0.3); edge *= inner > 0.0 ? smoothstep(inner*0.7, inner, r) : 1.0;
      float h = uC[e].w; float v = 1.0 - smoothstep(0.35*h, h, q.y + (n2-0.5)*h*0.7);
      float d = uD[e].w * edge * v * mix(1.0, cl, uD[e].y); dens += d; col += d * (uB[e].rgb * (uAmb + uSunCol*ph) + uC[e].rgb * (0.6 + 0.8*n2)); }
    if(dens > 1e-4){ float a = exp(-dens*dt); L += T * (col/dens) * (1.0-a); T *= a; if(T < 0.01) break; } }
  gl_FragColor = vec4(L, T); }`;

// Scene colour * AO, then height fog, then mist.
export const COMPOSITE = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tColor; uniform highp sampler2D tLin; uniform sampler2D tAO; uniform sampler2D tMist; uniform highp sampler2D tLinHalf;
uniform vec2 uRay, uHalfTexel; uniform mat4 uCamWorld; uniform vec3 uCam, uSunDir, uFogCol, uFogSun; uniform vec4 uFog; uniform float uAOk; uniform float uUseMist; uniform float uFogMax;
void main(){
  vec3 c = texture2D(tColor, vUv).rgb; float z = texture2D(tLin, vUv).r; vec3 rd = mat3(uCamWorld) * vec3((vUv*2.0-1.0)*uRay, -1.0); float len = length(rd); vec3 dir = rd/len;
  #ifdef FULL
  // depth-aware upsample of the half-resolution AO and mist
  vec4 m = vec4(0); float ao = 0.0, w = 0.0; vec2 b = (floor(vUv/uHalfTexel - 0.5) + 0.5)*uHalfTexel;
  for(int i=0;i<4;i++){ vec2 q = b + vec2(float(i&1), float(i>>1))*uHalfTexel; vec2 f = 1.0 - abs(vUv-q)/uHalfTexel; float k = (f.x*f.y+0.02) / (0.02 + abs(texture2D(tLinHalf, q).r - z)/(0.2+z*0.1)); ao += texture2D(tAO, q).r*k; m += texture2D(tMist, q)*k; w += k; }
  ao /= w; m /= w; c *= mix(1.0, ao, uAOk);
  #endif
  if(z < 9e4){ float d = z*len; float k = uFog.y; float ry = dir.y*k; float od = uFog.x*exp(-max(uCam.y-uFog.z,-2.0)*k) * (abs(ry) > 1e-4 ? (1.0-exp(-d*ry))/ry : d); od = max(od - uFog.x*uFog.w, 0.0);
    float a = min(1.0-exp(-od), uFogMax); float s = pow(max(dot(dir,uSunDir),0.0), 6.0); c = mix(c, mix(uFogCol, uFogSun, s), a); }
  #ifdef FULL
  if(uUseMist > 0.5) c = c*m.a + m.rgb;
  #endif
  gl_FragColor = vec4(clamp(c, vec3(0.0), vec3(400.0)), 1.0); }`;

export const BLOOM_DOWN = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst, uThresh;
vec3 s(vec2 o){ return min(texture2D(tSrc, vUv+o*uTexel).rgb, vec3(60.0)); }
vec3 kar(vec3 c){ return c/(1.0+max(c.r,max(c.g,c.b))); }
void main(){ vec3 a=s(vec2(-2,2)),b=s(vec2(0,2)),c=s(vec2(2,2)),d=s(vec2(-2,0)),e=s(vec2(0)),f=s(vec2(2,0)),g=s(vec2(-2,-2)),h=s(vec2(0,-2)),i=s(vec2(2,-2)),j=s(vec2(-1,1)),k=s(vec2(1,1)),l=s(vec2(-1,-1)),m=s(vec2(1,-1)); vec3 o;
  if(uFirst > 0.5){ vec3 g0=(j+k+l+m)*0.25,g1=(a+b+d+e)*0.25,g2=(b+c+e+f)*0.25,g3=(d+e+g+h)*0.25,g4=(e+f+h+i)*0.25; o = kar(g0)*0.5+(kar(g1)+kar(g2)+kar(g3)+kar(g4))*0.125; o = o/(1.0-min(max(o.r,max(o.g,o.b)),0.985)); float L = max(o.r,max(o.g,o.b)); float kn = clamp(L-uThresh+0.5, 0.0, 1.0); kn = kn*kn*0.5; o *= max(kn, L-uThresh)/max(L,1e-4); }
  else o = e*0.125+(a+c+g+i)*0.03125+(b+d+f+h)*0.0625+(j+k+l+m)*0.125;
  gl_FragColor = vec4(max(o, 0.0), 1.0); }`;
export const BLOOM_UP = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uK;
void main(){ vec2 t = uTexel; vec3 c = texture2D(tSrc,vUv).rgb*4.0; c += (texture2D(tSrc,vUv+vec2(t.x,0)).rgb+texture2D(tSrc,vUv-vec2(t.x,0)).rgb+texture2D(tSrc,vUv+vec2(0,t.y)).rgb+texture2D(tSrc,vUv-vec2(0,t.y)).rgb)*2.0;
  c += texture2D(tSrc,vUv+t).rgb+texture2D(tSrc,vUv-t).rgb+texture2D(tSrc,vUv+vec2(t.x,-t.y)).rgb+texture2D(tSrc,vUv+vec2(-t.x,t.y)).rgb; gl_FragColor = vec4(c/16.0*uK, 1.0); }`;

// Distortion, bloom, exposure, filmic curve and grade. Alpha carries luma for the FXAA pass.
export const GRADE = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tColor, tBloom, tDistort; uniform float uExposure, uBloom, uSat, uContrast, uVignette, uHurt, uDesat, uTime, uFlash; uniform vec3 uLift, uGain, uFlashCol; uniform vec2 uBlurDir;
vec3 aces(vec3 v){ v = mat3(0.59719,0.07600,0.02840,0.35458,0.90834,0.13383,0.04823,0.01566,0.83777)*v; vec3 a = v*(v+0.0245786)-0.000090537, b = v*(0.983729*v+0.4329510)+0.238081; return clamp(mat3(1.60475,-0.10208,-0.00327,-0.53108,1.10813,-0.07276,-0.07367,-0.00605,1.07602)*(a/b), 0.0, 1.0); }
vec3 oetf(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,1e-5), vec3(1.0/2.4))-0.055, step(0.0031308, c)); }
void main(){
  vec2 dis = texture2D(tDistort, vUv).rg; vec2 uv = vUv + dis; vec3 c;
  if(dot(uBlurDir,uBlurDir) > 1e-9){ c = vec3(0); float w = 0.0; for(int i=0;i<9;i++){ float f = (float(i)-4.0)/4.0, k = 1.0-0.5*abs(f); c += texture2D(tColor, uv + uBlurDir*f).rgb*k; w += k; } c /= w; } else c = texture2D(tColor, uv).rgb;
  c += texture2D(tBloom, uv).rgb*uBloom; c += uFlashCol*uFlash;
  vec2 q = vUv-0.5; float vig = 1.0 - uVignette*smoothstep(0.25, 0.95, dot(q*vec2(1.15,1.0),q*vec2(1.15,1.0))*2.4); c = max(c, 0.0)*vig*uExposure;
  c = aces(c); float l = dot(c, vec3(0.2126,0.7152,0.0722)); c = max(mix(vec3(l), c, uSat*(1.0-uDesat)), 0.0);
  c = 0.18*pow(max(c, 1e-5)/0.18, vec3(uContrast)); c = clamp(c + uLift*(1.0-c), 0.0, 1.0)*uGain;  // contrast pivots on mid grey, so shadows keep their detail
  float hv = smoothstep(0.30, 0.78, length(q*vec2(1.0,0.95))); c = mix(c, vec3(0.34,0.012,0.0), hv*uHurt*0.5); // edges only
  c = oetf(clamp(c,0.0,1.0)); gl_FragColor = vec4(c, dot(c, vec3(0.299,0.587,0.114))); }`;

// FXAA (3.11 console style) + light sharpening + dither
export const FXAA = /* glsl */ `
precision highp float; varying vec2 vUv; uniform sampler2D tLDR; uniform vec2 uTexel; uniform float uSharp, uTime;
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
void main(){ vec2 t = uTexel; vec4 M = texture2D(tLDR, vUv); float nw=texture2D(tLDR,vUv+vec2(-t.x,t.y)*0.5).a, ne=texture2D(tLDR,vUv+vec2(t.x,t.y)*0.5).a+0.0026, sw=texture2D(tLDR,vUv-t*0.5).a, se=texture2D(tLDR,vUv+vec2(t.x,-t.y)*0.5).a;
  float mx=max(max(nw,ne),max(sw,max(se,M.a))), mn=min(min(nw,ne),min(sw,min(se,M.a))); vec3 c;
  if(mx-mn < max(0.045, mx*0.11)) { c = M.rgb; vec3 n = texture2D(tLDR,vUv+vec2(0,t.y)).rgb+texture2D(tLDR,vUv-vec2(0,t.y)).rgb+texture2D(tLDR,vUv+vec2(t.x,0)).rgb+texture2D(tLDR,vUv-vec2(t.x,0)).rgb; c += (c-n*0.25)*uSharp; }
  else { vec2 d = vec2((sw+se)-(nw+ne), (nw+sw)-(ne+se)); d.x = -((nw+ne)-(sw+se)); d.y = ((nw+sw)-(ne+se)); vec2 d1 = normalize(d+1e-6); vec4 a = texture2D(tLDR, vUv-d1*t*0.5), b = texture2D(tLDR, vUv+d1*t*0.5); float mnd = min(abs(d1.x),abs(d1.y))*8.0; vec2 d2 = clamp(d1/max(mnd,1e-3), -2.0, 2.0); vec4 e = texture2D(tLDR, vUv-d2*t*2.0), f = texture2D(tLDR, vUv+d2*t*2.0); vec4 A = a+b, B = (e+f)*0.25 + A*0.25; c = (B.a < mn || B.a > mx) ? A.rgb*0.5 : B.rgb; }
  c += (ign(gl_FragCoord.xy + fract(uTime)*113.0)-0.5)/200.0; gl_FragColor = vec4(c, 1.0); }`;

export const COPY = 'precision highp float; varying vec2 vUv; uniform sampler2D tSrc; void main(){ gl_FragColor = texture2D(tSrc, vUv); }';
export { NOISE };
