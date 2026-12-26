// The body of the tornado: a real volume, ray-marched inside a bounding hull. No cones, no cards.
// Streaks come from a baked texture wrapped round the axis. Every streak lives about a quarter of a second: two copies of the pattern
// fade in and out in turn and get a new random offset each time, so the surface keeps changing and never reads as a turning picture.
// Samples sit on nested shells (constant fraction of the local radius), so neighbouring pixels agree and the front needs no dithering; only
// rays that graze the wall are dithered, with blue noise.
import * as THREE from 'three';
import { bake } from '../lib/texgen.js';
import { clamp } from '../lib/util.js';
import { blueNoise } from './vortexNoise.js';

export const TOP = 23; // metres; the density has faded out by then
/** Radius of the dense body at a height, fitted to the clip: waist 3.5 m at 4.8 m, 7 m at 10.5 m, wide flat skirt below 2.5 m. Must match PROFILE. */
export const radiusAt = (y) => { const q = y - 4.8, k = clamp((2.9 - y) / 2.4, 0, 1); return 3.5 + (q > 0 ? (0.487 * q * q) / (1 + 0.63 * q) : 0.19 * q * q) + 3.2 * k * k * (3 - 2 * k) * k; };
export const PROFILE = /* glsl */ `float radiusAt(float y){ float q = y - 4.8, k = clamp((2.9-y)/2.4, 0.0, 1.0); return 3.5 + (q > 0.0 ? 0.487*q*q/(1.0 + 0.63*q) : 0.19*q*q) + 3.2*k*k*(3.0-2.0*k)*k; }`;

/** R streaks (0.5 = neutral), G near-white glints, B feathery strands, A soft clumps. u runs round the axis, v up. */
export function streakTexture(ctx) {
  return (ctx.assets.vortexStreaks ||= bake(ctx.renderer, { size: 1024, aniso: 4, glsl: /* glsl */ `
    // tapered brush strokes scattered in a periodic grid
    float strokes(vec2 uv, vec2 cells, float seed, vec2 len, vec2 thick, float chance){
      vec2 p = uv*cells, i = floor(p); float m = 0.0;
      for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c = i + vec2(x,y), w = nz_mod2(c, cells); vec3 h = hash33(vec3(w, seed)), g = hash33(vec3(w, seed+9.0)); if(g.x > chance) continue;
        vec2 d = p - c - 0.5 - (h.xy-0.5)*0.9; float L = mix(len.x, len.y, g.y), T = mix(thick.x, thick.y, g.z), a = d.x/L; d.y -= a*a*0.35*(h.z-0.5); T *= max(0.05, 1.0 - a*a);
        m = max(m, (1.0 - smoothstep(0.0, 1.0, length(vec2(a, d.y/T))))*(0.45+0.55*h.z)); }
      return m; }
    vec4 texel(vec2 uv){
      float w = pfbm(uv*vec2(3.0,6.0), vec2(3.0,6.0), 3), w2 = pfbm(uv*vec2(5.0,9.0)+3.7, vec2(5.0,9.0), 3); vec2 q = uv + vec2(0.05*w2, 0.012*w);
      float a = pnoise(q*vec2(3.0,8.0), vec2(3.0,8.0)), b = pnoise(q*vec2(5.0,19.0)+1.3, vec2(5.0,19.0)), c = pnoise(q*vec2(9.0,42.0)+4.1, vec2(9.0,42.0)), d = pnoise(q*vec2(17.0,90.0), vec2(17.0,90.0));
      float r = 0.5 + 0.34*a + 0.34*b + 0.20*c + 0.08*d;
      r += 0.26*strokes(q, vec2(4.0,13.0), 1.0, vec2(0.5,0.95), vec2(0.35,0.8), 0.4) - 0.34*strokes(q+0.31, vec2(3.0,13.0), 2.0, vec2(0.5,0.95), vec2(0.35,0.85), 0.46);
      float g = strokes(q, vec2(4.0,11.0), 3.0, vec2(0.18,0.36), vec2(0.15,0.30), 0.30); g = max(g, 0.7*strokes(q+0.17, vec2(9.0,27.0), 5.0, vec2(0.25,0.55), vec2(0.15,0.30), 0.12));
      vec2 k = uv + vec2(0.06*w, 0.05*w2); float f = pridged(k*vec2(5.0,15.0), vec2(5.0,15.0), 3), f2 = 0.5 + 0.5*pfbm(k*vec2(6.0,8.0)+7.0, vec2(6.0,8.0), 3);
      float s = smoothstep(0.35, 0.95, f)*smoothstep(0.25, 0.75, f2);
      float cl = 0.5 + 0.7*pfbm(uv*vec2(5.0,5.0) + 0.25*vec2(w,w2), vec2(5.0,5.0), 4);
      return clamp(vec4(r, g, s, cl), 0.0, 1.0); }` }));
}

const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; precision highp sampler3D; varying vec3 vW;
uniform vec3 uBase, uSide, uHero, uBeastA, uBeastB; uniform sampler2D uStreak, uDepthTex, uBlue; uniform sampler3D uNoise3D; uniform vec2 uResolution;
uniform float uAge, uSpin, uTurn, uTopY, uForm, uCloud, uLobes, uContrast, uPale, uDens, uTear, uPix, uSkirt, uCoreK, uClear, uVeil, uIsReflection; uniform vec3 uCorePos;
#define TAU 6.2831853
#define LIFE 0.26  // seconds one copy of the pattern is alive
#define TILE 5.6   // metres of height per texture repeat
#define REP 2.0    // repeats round the axis
#define DS (uIsReflection > 0.5 ? 0.12 : 0.06) // distance between shells, in local radii; the blurred mirror image needs fewer
#define EDGE 1.4
${PROFILE}
vec2 rnd(float k){ return fract(vec2(0.7548777, 0.5698403)*k + 0.31); } // well spread offsets, one per life of a copy
float shellR(float y){ float k = clamp((2.9-y)/2.4, 0.0, 1.0), full = radiusAt(y) - (1.0-uSkirt)*3.2*k*k*(3.0-2.0*k)*k; return uForm >= 1.0 ? full : mix(uCloud*(1.0 + 0.45*exp(-y*0.9) + 0.045*max(y-5.0, 0.0)), full, uForm); }
// colours are linear HDR values that come out of the film curve as the violets of the clip
vec3 ramp(float x){
  const vec3 c0 = vec3(0.105,0.035,0.18), c1 = vec3(0.215,0.078,0.43), c2 = vec3(0.345,0.128,0.725), c3 = vec3(0.56,0.205,1.17), c4 = vec3(1.0,0.39,1.85);
  return x < 0.3 ? mix(c0, c1, max(x, 0.0)/0.3) : x < 0.5 ? mix(c1, c2, (x-0.3)/0.2) : x < 0.74 ? mix(c2, c3, (x-0.5)/0.24) : mix(c3, c4, min((x-0.74)/0.26, 1.3)); }
// two copies of the pattern, cross-faded so that the contrast stays constant. x streak, y glint, z strands, w clumps
vec4 pattern(float u, float v, float dom, float q, float lod){
  float f0 = fract(q), f1 = fract(q + 0.5), w0 = 4.0*f0*(1.0-f0), w1 = 4.0*f1*(1.0-f1); vec2 h0 = rnd(floor(q)), h1 = rnd(floor(q + 0.5) + 57.3);
  vec4 a = textureLod(uStreak, vec2(u - dom*(f0-0.5), v) + h0, lod), b = textureLod(uStreak, vec2(u - dom*(f1-0.5), v) + h1, lod); vec4 n = 0.5 + (a-0.5)*w0 + (b-0.5)*w1;
  return vec4(n.x, a.y*w0*w0 + b.y*w1*w1, a.z*w0 + b.z*w1, n.w); }
// 1 where the scene pixel shows the beast (near its spine, or anything else standing by the axis that is not the hero with his cape)
float beastAt(vec2 px, vec3 ro, vec3 rd, float k){ vec3 q = ro + rd*(texture2D(uDepthTex, px/uResolution).r*k); vec2 ab = uBeastB.xz - uBeastA.xz, aq = q.xz - uBeastA.xz; float h = clamp(dot(aq, ab)/max(dot(ab, ab), 1e-3), 0.0, 1.0);
  return max(1.0 - smoothstep(1.7, 2.6, length(aq - ab*h)), smoothstep(18.0, 17.2, length(q.xz + uBase.xz))*smoothstep(11.0, 9.5, length(q.xz)))*smoothstep(0.3, 0.7, q.y)*smoothstep(2.1, 3.0, length(q.xz - uHero.xz)); }
void main(){
  vec3 ro = cameraPosition - uBase, rd = normalize(vW - cameraPosition), fw = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z);
  float tScene = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r / max(dot(rd, fw), 1e-3);
  // slab between floor and top, then the bounding cylinder
  float iy = 1.0/(abs(rd.y) > 1e-4 ? rd.y : 1e-4), ya = -ro.y*iy, yb = (${TOP.toFixed(1)}-ro.y)*iy; float tA = max(0.2, min(ya, yb)), tB = max(ya, yb);
  float A = max(dot(rd.xz, rd.xz), 1e-5), B = dot(ro.xz, rd.xz), D = B*B - A*(dot(ro.xz, ro.xz) - 256.0); if(D < 0.0) discard; D = sqrt(D); tA = max(tA, (-B-D)/A); tB = min(tB, (-B+D)/A);
  // the beast is swallowed: pixels that show it do not stop the smoke, it only leaves a faint dark shape
  float zk = 1.0/max(dot(rd, fw), 1e-3), b0 = beastAt(gl_FragCoord.xy, ro, rd, zk), o = clamp(0.30/(max(length(ro.xz), 2.0)*uPix), 2.0, 26.0); vec4 b4 = vec4(beastAt(gl_FragCoord.xy + vec2(o, 0.4*o), ro, rd, zk), beastAt(gl_FragCoord.xy + vec2(-0.4*o, o), ro, rd, zk), beastAt(gl_FragCoord.xy + vec2(-o, -0.4*o), ro, rd, zk), beastAt(gl_FragCoord.xy + vec2(0.4*o, -o), ro, rd, zk));
  float beast = 0.28*b0 + 0.18*dot(b4, vec4(1.0)), tEnd = b0 > 0.02 ? tB : min(tB, tScene); if(tEnd <= tA) discard; // b0: only the pixel itself decides, or the smoke would eat the outline of the hero
  vec3 hc = uHero + vec3(0.0, 1.0, 0.0) - ro; float th = dot(hc, rd), win = uClear*(1.0 - smoothstep(0.75, 1.9, length((hc - rd*th)*vec3(1.0, 0.7, 1.0)))); // close by, the smoke between the camera and the hero thins out
  float bn = fract(texelFetch(uBlue, ivec2(gl_FragCoord.xy) & 63, 0).r + fract(uAge*23.7)), t = tA, T = 1.0, dp = 0.0, tp = -1.0; vec3 L = vec3(0.0), cp = vec3(0.0); float tG = -1.0;
  for(int i=0;i<STEPS;i++){
    if(T < 0.03) break; bool last = t >= tEnd; if(last){ if(tp < 0.0) break; t = tEnd; }
    vec3 p = ro + rd*t; float y = p.y, r = max(length(p.xz), 0.02), R = shellR(y), dR = (shellR(y + 0.1) - R)*10.0, s = r/R, rad = dot(p.xz, rd.xz)/r, sv = (rad - s*dR*rd.y)/R; // sv: shells crossed per metre
    if(s > EDGE + 0.01 && !last){ // empty air: step no further than the wall can possibly have come closer
      dp = 0.0; tp = -1.0; t += clamp((s - EDGE)*R/(max(-rad, 0.0) + s*abs(rd.y)*(rd.y > 0.0 ? 0.78 : y > 5.0 ? 0.6 : 3.0) + 0.05), 0.03*R, 1.2*R); continue; }
    float W = min(R, 3.5 + 0.8*max(y - 4.0, 0.0)); // step length follows the size of the details, not of the skirt
    float ph = atan(-p.z, p.x)/TAU, dom = REP*LIFE*0.8*clamp(1.12 - s, 0.0, 0.6)*uSpin/TAU, lod = max(1.6, log2(t*uPix*(1024.0/TILE))), u = REP*(ph - uTurn); // inner layers turn faster
    float q = uAge/LIFE + 0.33*sin(ph*TAU*2.0 + y*0.9) + 0.27*sin(y*2.1 - ph*TAU*3.0) + s*1.1, low = smoothstep(3.4, 1.4, y);
    float limb = dot(p.xz, rd.xz)/(r*max(length(rd.xz), 1e-3)); limb = 1.0 - limb*limb; // 0 = looking straight at the wall, 1 = along its edge
    if(tp < 0.0 && dp == 0.0 && !last){ dp = 1e-5; t += bn*(1.0 - sv*sv*R*R/(1.0 + s*s*dR*dR))*0.09*W; continue; } // rays along the wall get a random start
    float lump = 0.0, puff = 1.0; if(uForm < 1.0){ float n0 = texture(uNoise3D, p*vec3(0.075,0.06,0.075) - vec3(0.0, uAge*0.9, 0.0)).r*0.6 + texture(uNoise3D, p*0.19 - vec3(0.0, uAge*1.4, 0.3)).r*0.4; lump = (1.0-uForm)*(n0 - 0.5)*2.0; puff = mix(0.5 + 1.9*smoothstep(0.40, 0.70, n0), 1.0, uForm); } // billows with gaps while it is born
    float db = 0.0, dh = 0.0; vec3 cb = vec3(0.0), ch = vec3(0.0); float tearN = 0.0;
    if(s < 1.16){
      vec4 n = pattern(u, (y - 0.6*max(r-3.6, 0.0)*low)/TILE - ph + s*0.09, dom, q, lod); float k = uContrast*(1.0 - 0.3*low), sd = s - 0.42*(n.w-0.5) - 0.10*(n.x-0.5)*k - lump;
      db = smoothstep(1.04, mix(0.35, 0.84, uForm), sd)*3.0*(3.4/R + 0.25); float x = 0.48 + (n.x-0.5)*1.4*k + (sd-0.86)*0.5 + 0.20*limb + 0.12*low - 0.06*uSkirt*smoothstep(6.0, 12.0, y) + 0.24*min(uTear*3.0, 1.0);
      cb = ramp(x); tearN = 0.55*n.w + 0.45*n.x + 0.2*n.z; db *= exp(-5.0*uTear); cb = mix(cb, vec3(0.55,0.22,0.97)*(0.72 + 0.5*n.w + 0.9*lump), uPale); }
    if(s > 0.86){ // pale outer layer, thin in front and thick along the silhouette. Its strands climb as they go outward: feathers in profile
      vec4 n = pattern(u*0.5 + 0.37 + 0.16*y*(1.0-low), (y - 0.9*(r - R)*(1.0-low))*1.05/TILE - low*ph, 0.0, q*0.8 + 3.7, max(lod + 0.8, log2(5.2*R))); float st = (n.z*0.8 + max(n.x-0.42, 0.0)*0.9)*(1.0-0.6*low), sd = s - 0.85*(n.w-0.5)*mix(1.0, 0.6, low) - 0.34*(st-0.25)*uContrast*(1.0-low) - lump*0.6;
      dh = smoothstep(1.22, 0.95, sd)*(0.10 + 2.1*st*st)*(0.16 + limb)*(3.4/R + 0.15);
      ch = mix(vec3(0.37,0.14,0.76), vec3(1.15,0.52,1.85), clamp(st*1.35 + 0.10*limb, 0.0, 1.0)); dh *= exp(-1.8*uTear); ch = mix(ch, vec3(0.62,0.27,1.05), uPale); if(s >= 1.16) tearN = 0.55*n.w + 0.45*n.x + 0.2*n.z; }
    float dens = db + dh; vec3 col = (cb*db + ch*dh)/max(dens, 1e-4);
    // birth: a flat sheet, two side lobes, then a cloud that shoots up
    float sideK = dot(p.xz, uSide.xz)/r; dens *= uDens*puff*smoothstep(uTopY, uTopY*0.45, y + (tearN-0.5)*2.4*min(uTopY*0.3, 1.0)); dens *= 1.0 - uLobes*(1.0 - smoothstep(0.25, 0.75, abs(sideK)))*smoothstep(0.3, 1.6, y);
    dens *= 1.0 - smoothstep(13.0, ${TOP.toFixed(1)}, y + (tearN-0.5)*6.0);
    // collapse: holes open from the upper right, the streaks fray in place
    if(uTear > 0.0){ float bias = 0.16*sideK*min(s, 1.2) + 0.026*(y-5.0), th = mix(0.02, 0.86, pow(uTear, 0.7)); dens *= smoothstep(th - 0.06, th + 0.26, tearN - bias)*(1.0 - uTear*uTear*uTear); }
    dens *= smoothstep(0.2, 1.4, t)*(1.0 - win*(1.0 - smoothstep(th - 0.2, th + 0.7, t)));
    if(tp >= 0.0){ float od = 0.5*(dens+dp)*(t-tp), a = 1.0 - exp(-od); vec3 c = (col*dens + cp*dp)/max(dens+dp, 1e-4); L += T*a*c; float Tn = T*(1.0-a); if(tG < 0.0 && Tn < 0.62 && s < 1.1){ tG = mix(tp, t, clamp((T-0.62)/max(T-Tn, 1e-4), 0.0, 1.0)); } T = Tn; }
    if(last) break; tp = t; dp = dens; cp = col;
    float ds = s > 1.17 ? DS*1.5 : DS, next = sv < 0.0 ? (ceil(s/ds - 0.25) - 1.0)*ds : (floor(s/ds + 0.25) + 1.0)*ds; t += clamp(abs(next - s)/max(abs(sv), 1e-3), 0.022*W, 0.06*W*mix(2.6, 1.0, uForm));
  }
  // detail that is worked out once, where the smoke becomes solid, so that it stays crisp: billows of the young cloud, then fine streaks and near-white glints
  if(tG > 0.0 && uForm < 1.0){ vec3 p = ro + rd*tG; float n = texture(uNoise3D, p*0.09 - vec3(0.0, uAge*1.2, 0.3)).r*0.65 + texture(uNoise3D, p*0.21 - vec3(0.0, uAge*1.8, 0.0)).r*0.35; L *= mix(0.74 + 0.6*smoothstep(0.28, 0.72, n), 1.0, uForm); }
  if(tG > 0.0){ vec3 p = ro + rd*tG; float ph = atan(-p.z, p.x)/TAU, y = p.y, low = smoothstep(3.4, 1.4, y), r = length(p.xz), q = uAge/LIFE + 0.33*sin(ph*TAU*2.0 + y*0.9) + 0.27*sin(y*2.1 - ph*TAU*3.0) + 1.0;
    vec4 n = pattern(REP*(ph - uTurn), (y - 0.6*max(r-3.6, 0.0)*low)/TILE - ph, 0.0, q, max(0.0, log2(tG*uPix*(1024.0/TILE)))); float R = shellR(y), dR = (shellR(y + 0.1) - R)*10.0*r/R, face = smoothstep(0.14, 0.5, abs(dot(p.xz, rd.xz)/r - dR*rd.y)/sqrt(1.0 + dR*dR)); // no detail where the ray only grazes the wall
    L *= 1.0 + 1.05*(n.x-0.5)*uContrast*(1.0-uTear)*face; L += vec3(2.6,1.15,2.75)*n.y*n.y*smoothstep(0.25, 0.6, n.x)*uContrast*(1.0-0.6*low)*(1.0-uTear)*face*smoothstep(13.0, 9.0, y); }
  { float k = 1.0/max(1.0 - T, 0.97); if(T < 0.03){ L *= k; T = 0.0; } } // the march stops at 97 %
  float a = 1.0 - T; L *= 1.0 - 0.13*beast*a; { float veil = b0*uVeil*uDens*(1.0-uTear)*T; L += vec3(0.40,0.16,0.78)*veil; a += veil; } // parts that stick out are wrapped too
  if(uCoreK > 0.0){ vec3 c = uCorePos - ro; float d2 = dot(c, c) - pow(dot(c, rd), 2.0); L += vec3(1.5,0.42,0.40)*uCoreK*(exp(-d2*9.0) + 0.22*exp(-d2*1.3))*step(length(c)*0.8, tScene); } // the core shines through
  if(a < 0.003) discard; gl_FragColor = vec4(L, a); }`;

/** res: size of the buffer the volume is drawn into. */
export function createFunnel(ctx, res) {
  const U = ctx.uniforms, u = { uBase: { value: new THREE.Vector3() }, uSide: { value: new THREE.Vector3(1, 0, 0) }, uHero: { value: new THREE.Vector3(0, 0, 99) }, uBeastA: { value: new THREE.Vector3(0, -9, 0) }, uBeastB: { value: new THREE.Vector3(0, -9, 0) }, uStreak: { value: streakTexture(ctx) }, uBlue: { value: blueNoise(ctx) }, uDepthTex: U.uDepthTex, uNoise3D: U.uNoise3D, uResolution: { value: res }, uIsReflection: U.uIsReflection,
    uAge: { value: 0 }, uSpin: { value: 7.8 }, uTurn: { value: 0 }, uTopY: { value: 30 }, uForm: { value: 1 }, uCloud: { value: 5 }, uLobes: { value: 0 }, uContrast: { value: 1 }, uPale: { value: 0 }, uDens: { value: 1 }, uTear: { value: 0 }, uSkirt: { value: 1 }, uClear: { value: 0 }, uVeil: { value: 0.86 }, uCoreK: { value: 0 }, uCorePos: { value: new THREE.Vector3(0, 2, 0) }, uPix: { value: 0.001 } };
  // hull: wide enough for the soft outer layer and for the beast at the bottom
  const pts = []; for (let i = 0; i <= 16; i++) { const y = (TOP * i) / 16; pts.push(new THREE.Vector2(Math.max(radiusAt(y) * 1.52, y < 8 ? 10.5 : 0) + 0.2, y)); } pts.unshift(new THREE.Vector2(0.001, -0.01)); pts.push(new THREE.Vector2(0.001, TOP));
  const mat = new THREE.ShaderMaterial({ uniforms: u, defines: { STEPS: 56 }, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: FRAG });
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 40), mat); mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false;
  mesh.onBeforeRender = (r, sc, cam) => { u.uPix.value = 2 / (cam.projectionMatrix.elements[5] * res.y); };
  return { mesh, u };
}
