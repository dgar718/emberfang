// Shading of the flooded floor. One MeshStandardMaterial (so sun, both shadow maps, the point lights and the sky light all work)
// whose surface is computed from the plan, the ring profile and tiling detail. Where the stone lies below the water level it is
// covered by a clear film: a mirror fed by the pipeline's reflected view, bent by ripples. Where it stands proud you see rough wet stone.
import * as THREE from 'three';
import { SPAN, RMAX, RING_CENTRE } from './floorMaps.js';
import { LAYOUT } from './layout.js';

// the visible sun disc, as in backdropSky.js, and a gap in the canopy beside it: the clip shows two columns of light on the water
const dir = (az, el, r = Math.PI / 180) => [Math.sin(az * r) * Math.cos(el * r), Math.sin(el * r), -Math.cos(az * r) * Math.cos(el * r)].map((v) => v.toFixed(5)).join(', ');
const SUNV = dir(LAYOUT.sun.azimuth - 0.6, Math.min(LAYOUT.sun.elevation, 18)), GAP = dir(LAYOUT.sun.azimuth - 8.5, LAYOUT.sun.elevation);

export function floorMaterial(ctx, maps, shared, { stones = false } = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, ...(stones ? { side: THREE.DoubleSide, shadowSide: THREE.BackSide } : {}) }), U = ctx.uniforms;   // the blades of the moss tufts have no thickness
  const u = { tPlan: { value: maps.plan }, tPlanN: { value: maps.planN }, tId: { value: maps.id }, tRing: { value: maps.ring }, tStA: { value: maps.stoneA }, tStB: { value: maps.stoneB }, tRip: { value: maps.ripple }, tMoss: { value: maps.moss },
    uTime: U.uTime, uSunDir: U.uSunDir, uReflTex: U.uReflTex, uResolution: U.uResolution, uIsReflection: U.uIsReflection, uOnFloor: U.uOnFloor, ...shared };
  if (stones) m.defines = { ...m.defines, STONES: 1 };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP;\n#ifdef STONES\nattribute vec4 aS; attribute vec2 aD; varying vec4 vS; varying vec2 vD; varying vec3 vWN;\n#endif`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvWP = (modelMatrix*vec4(transformed, 1.0)).xyz;\n#ifdef STONES\nvS = aS; vD = aD; vWN = mat3(modelMatrix)*objectNormal;\n#endif`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}`)
      .replace('#include <map_fragment>', stones ? STONE_SURFACE : FLOOR_SURFACE)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(fRough, 0.045, 1.0);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = fMetal;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix*vec4(fN, 0.0)).xyz);')
      .replace('#include <lights_fragment_maps>', '#if defined( USE_ENVMAP ) && defined( ENVMAP_TYPE_PMREM )\n vec3 sky = getIBLIrradiance( normalize((viewMatrix*vec4(mix(fNs, vec3(0,1,0), 0.5), 0.0)).xyz) ); irradiance += mix(sky, vec3(dot(sky, vec3(0.3, 0.55, 0.15)))*vec3(1.04, 1.0, 0.95), 0.5);\n#ifdef STONES\n radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness )*(1.0 - fTop)*0.35;\n#endif\n#endif')
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= fAO; reflectedLight.indirectSpecular *= fAO; reflectedLight.directDiffuse *= mix(1.0, fAO, 0.4); reflectedLight.directSpecular *= 0.4;')   // wet stone shows the sun as glitter (see MIRROR), not as a broad white sheen
      .replace('#include <opaque_fragment>', `${MIRROR}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'arenaFloor|' + (stones ? 1 : 0); m.userData.u = u; return m;
}

// Highlights of the two directional lights. The key light stands higher than the sun disc one can see, so on the water its mirror image
// is almost removed (glint() below draws the right one); the weak fill light has no visible source and must not show up as a second sun.
let LIGHTS = THREE.ShaderChunk.lights_fragment_begin
  .replace('getDirectionalLightInfo( directionalLights[ 0 ], directLight );', (m) => `vec3 specWas = reflectedLight.directSpecular;\n  ${m}`)
  .replace(/getDirectionalLightInfo\( directionalLights\[ 2 \], directLight \);\s*RE_Direct\([^;]*\);/, (m) => `vec3 specSun = mix(reflectedLight.directSpecular, specWas, 0.9*film);\n  ${m}\n  reflectedLight.directSpecular = specSun;`);
LIGHTS = LIGHTS.replace('getPointLightInfo( pointLight, geometryPosition, directLight );', (m) => `${m} directLight.color *= uOnFloor[ i ];`);
if (!LIGHTS.includes('uOnFloor') || !LIGHTS.includes('specWas') || !LIGHTS.includes('specSun')) console.warn('floor: light chunk has changed, highlights are not corrected');

const HEAD = /* glsl */ `
#if NUM_POINT_LIGHTS > 0
uniform float uOnFloor[ NUM_POINT_LIGHTS ];
#endif
varying vec3 vWP; uniform highp mat4 projectionMatrix;
uniform sampler2D tPlan, tPlanN, tId, tRing, tStA, tStB, tRip, tMoss, tSim, uReflTex; uniform float uTime, uIsReflection, uLevel; uniform vec3 uSunDir; uniform vec2 uResolution; uniform vec4 uShock[3]; uniform vec4 uChop; uniform vec4 uTune; uniform vec4 uVeil; uniform float uStone; uniform vec3 uOuter; uniform vec4 uSheen;
#ifdef STONES
varying vec4 vS; varying vec2 vD; varying vec3 vWN;
#else
${RING_CENTRE}
#endif
const vec3 SUNV = vec3(${SUNV}), GAP = vec3(${GAP});
#ifdef STONES
#define SHEEN 1.15
#else
#define SHEEN 0.80
#endif
// the low sun in a wet surface: a small hot core and a soft halo. The half vector stretches both towards the viewer at grazing angles
float glint(vec3 n, vec3 v, float a, float b, float k){ float s = dot(n, normalize(v + SUNV))-1.0, q = dot(n, normalize(v + GAP))-1.0; return exp(a*s) + 0.6*exp(a*q) + k*(exp(b*s) + 0.8*exp(b*q)); }
// tiny flashes on the ripple crests. One random point per cell, measured in pixels, so it stays a point at any distance
float glitter(vec2 P, vec2 px, vec2 py, float D){
  float s = exp2(ceil(log2(max(D, 1.0)*0.026))); vec2 c = floor(P/s); vec3 h = fract(sin(vec3(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)), dot(c, vec2(419.2, 371.9))) + s*17.3)*43758.5453); if(h.z < 0.3) return 0.0;
  vec2 o = (c + 0.15 + 0.7*h.xy)*s - P, q = vec2(o.x*py.y - o.y*py.x, o.y*px.x - o.x*px.y)/(px.x*py.y - px.y*py.x)*(900.0/uResolution.y);
  return exp(-q.x*q.x*0.8 - q.y*q.y*2.6)*pow(0.5 + 0.5*sin(uTime*(2.0 + 4.0*h.x) + h.y*40.0), 4.0)*(0.4 + h.z);
}
// slopes of the water surface: small wind ripples, the simulated rings and the fast rings of heavy impacts
vec2 waterSlope(vec2 p, float gust, out float smear, out float foam, out float lift){
  vec4 a = texture2D(tRip, p/4.7 + vec2(0.014, 0.021)*uTime), b = texture2D(tRip, p.yx/1.43 + vec2(-0.043, 0.031)*uTime);
  float chop = uChop.w*exp(-dot(p-uChop.xy, p-uChop.xy)/(uChop.z*uChop.z));
  float k = 0.35 + 1.3*smoothstep(0.3, 0.7, gust) + chop*5.0; vec2 s = (a.xy*0.0058 + a.zw*0.0048 + b.yx*0.0050 + b.wz*0.0072)*k*uTune.w;
  vec4 sm = texture2D(tSim, p/${SPAN}.0 + 0.5); s += sm.zw; lift = clamp(sm.x*0.006, -0.004, 0.012); foam = 0.0;                              // lift: the wave crests raise the water (m) and wash over dry stones
  for(int i=0;i<3;i++){ vec4 q = uShock[i]; if(q.w > 0.0){ vec2 v = p - q.xy; float l = length(v) + 1e-3, x = l - q.z; if(x < 1.0 && x > -7.0){ float e = x > 0.0 ? 1.0-x : exp(x*0.55), k = e*e*q.w/(1.0 + l*0.06); s += v/l*cos(x*4.6)*k; foam += k*smoothstep(0.50, 1.0, cos(x*4.6+0.9)); lift += clamp(k*(0.5*sin(x*4.6+1.6)+0.3)*0.16, -0.004, 0.024); } } }
  smear = 0.011*k; return s;
}`;

const FLOOR_SURFACE = /* glsl */ `
vec2 P = vWP.xz; float fR = length(P); vec3 fV = cameraPosition - vWP; float fD = length(fV); fV /= fD;
vec2 pu = P*(1.0/${SPAN}.0) + 0.5; vec4 pl = texture2D(tPlan, pu), pn = texture2D(tPlanN, pu); vec2 id = textureLod(tId, pu, 0.0).xy;
// close-up stone: each slab gets its own offset and turn, so the tile never repeats visibly
float an = id.x*6.2831853, ca = cos(an), sa = sin(an); mat2 M = mat2(ca, sa, -sa, ca)*0.3333; vec2 sq = M*P + id*7.0; vec2 gx = M*dFdx(P), gy = M*dFdy(P);
vec4 sA = textureGrad(tStA, sq, gx, gy), sB = textureGrad(tStB, sq, gx, gy); vec2 sN = (sB.xy-0.5)*M*3.0;
vec2 px = dFdx(P), py = dFdy(P); vec4 macro = texture2D(tStA, P*0.071 + 0.37); float dJ = pl.x*0.25, soft = smoothstep(0.006, 0.05, dJ); sA = mix(vec4(0.19, 0.165, 0.130, 0.46), sA, soft); sN *= soft;   // the slab lookup is blocky, so detail fades out into the joints
float fine = sA.a - 0.5, H = (pl.y-0.5)*0.08, fw = length(vec2(dFdx(dJ), dFdy(dJ)));
vec4 rg = texture2D(tRing, vec2(fR/${RMAX}, 0.5), -0.7); float keep = smoothstep(0.30, 0.46, pl.z + 0.25*fine + 0.12*rg.z - 0.13*smoothstep(5.0, 11.0, P.y)), band = rg.z*mix(0.35, 1.0, keep), top = smoothstep(0.6, 0.9, rg.z), rec = smoothstep(0.15, 0.4, rg.z)*(1.0-top), blot = texture2D(tStA, P*0.115 + vec2(0.71, 0.17)).a, worn = smoothstep(0.40, 0.58, blot + 0.22*fine), lip = smoothstep(0.03, 0.34, rg.y*(1.0 + min(fwidth(fR)*12.0, 2.5)))*mix(0.12, 1.0, worn*keep);   // lips keep about a pixel of width in the distance
float joint = (1.0 - smoothstep(0.004 - fw, 0.017 + fw, dJ + fine*0.02))*(1.0-0.8*band)/(1.0 + fw*30.0), start = exp(-dot(P - vec2(-3.6, 15.2), P - vec2(-3.6, 15.2))/20.0); joint *= 1.0 - 0.6*start;   // start: calm, deeper water where the hero begins, few joints show there
float rc = ringCentre(fR), cell = atan(P.y, P.x)*floor(rc*31.4)*0.15915494, nf = fwidth(cell), seg = 1.0-smoothstep(0.25, 0.7, nf);                                        // the band is carved into short blocks, worn unevenly
float notch = top*(1.0-lip)*keep*mix(0.35, 1.0, worn)*(1.0-smoothstep(0.05, 0.13+nf, abs(fract(cell + 0.10*fine)-0.5)))*seg, block = (fract(sin(floor(cell+0.5)*12.9898 + rc*7.1)*43758.5453)-0.5)*top*(1.0-lip)*seg;
H = H*(1.0-0.85*rg.z) + fine*0.0085 - 0.03*joint + (rg.x-0.5)*0.1*mix(0.35, 1.0, keep)*mix(0.75, 1.0, worn) - notch*0.0045 + block*0.0035;
float jr = smoothstep(0.008, 0.020, dJ)*(1.0-smoothstep(0.028, 0.060 + fw, dJ + 0.02*fine))*smoothstep(0.42, 0.58, 1.0 - blot + 0.15*fine)*(1.0-rg.z)*(1.0-start); H += jr*0.0060;   // worn, bright slab edges that just break the surface
float line = 1.0 - smoothstep(0.016 - 0.5*fw, 0.030 + fw, pn.w*0.25 + fine*0.014); line *= smoothstep(0.32, 0.50, pl.z*0.7 + 0.35*macro.a + 0.2*fine); H += line*0.004;
float rim = smoothstep(18.3, 18.95, fR + 0.9*(pl.z-0.5) + 0.5*fine); H += rim*0.02;
vec2 rd = P/max(fR, 0.01); vec2 slope = (pn.xy-0.5)*0.9 + sN*uTune.x + rd*(rg.w-0.5)*2.2*mix(0.3, 1.0, keep);
vec3 fNs = normalize(vec3(-slope.x, 1.0, -slope.y));
// water film
float smear, foam, lift; vec2 ws = waterSlope(P, macro.a, smear, foam, lift); float dw = uLevel + lift - H, ew = 0.0015 + 0.6*fwidth(dw); float film = smoothstep(-ew, ew + 0.0015, dw); vec3 fNw = normalize(vec3(-ws.x, 1.0, -ws.y));
// stone colour
vec3 alb = sA.rgb*mix(0.72, 1.28, pn.z)*(0.75 + 0.5*macro.a)*mix(vec3(1.0), vec3(1.10, 0.98, 0.84), smoothstep(0.35, 0.75, macro.a)); float fAO = sB.a*(1.0 - 0.65*joint);
alb = mix(alb, vec3(dot(alb, vec3(0.34)))*vec3(1.03, 0.97, 0.92), 0.6*top); alb *= mix(vec3(1.0), vec3(0.56, 0.47, 0.41)*(0.6 + 0.8*sA.a), rec*(1.0-lip))*(1.0 + 0.7*jr); alb *= (1.0 - 0.75*joint)*(1.0 - 0.36*notch)*(1.0 + 0.42*block);
alb = mix(alb, vec3(0.56, 0.37, 0.25)*(0.45 + 1.1*sA.a), lip*0.85); float inl = clamp(max(rg.y-0.42, 0.0)*1.9*keep + line*0.9, 0.0, 1.0); if(inl > 0.004) inl *= smoothstep(0.36, 0.62, textureGrad(tStA, P*0.31 + 0.13, px*0.31, py*0.31).a + 0.5*fine + 0.25*(pl.z-0.5)); vec3 rust = mix(vec3(0.30, 0.135, 0.075), vec3(0.62, 0.39, 0.18), smoothstep(0.42, 0.75, macro.a + 0.6*fine)); alb = mix(alb, alb*vec3(1.35, 1.0, 0.82), rg.z*keep*smoothstep(0.42, 0.66, macro.a)); alb = mix(alb, rust*(0.55 + 0.9*sA.a), inl);
float moss = smoothstep(0.42, 0.75, pl.w + 0.55*fine); moss = max(moss, rim*smoothstep(0.35, 0.6, macro.a + 0.3*fine)); if(moss > 0.004) alb = mix(alb, textureGrad(tMoss, P*0.62, px*0.62, py*0.62).rgb*1.15, moss*(1.0-0.35*film));
float dry = smoothstep(0.002, 0.016, -dw); alb *= 1.0 + 0.35*smoothstep(10.0, 8.0, fR)*(1.0-film); alb *= mix(0.68, 0.94, dry)*(1.0-film*0.10); alb = mix(alb, alb*vec3(0.80, 0.84, 1.08)*(1.0 - 0.35*smoothstep(0.001, 0.012, dw)), film);
if(foam > 0.004){ foam = min(foam*3.2, 1.0)*smoothstep(0.38, 0.58, sA.a*0.5 + textureGrad(tStA, P*0.62 + 0.4, px*0.62, py*0.62).a*0.5)*film; alb = mix(alb, vec3(0.80, 0.78, 0.76), foam*0.75); } alb *= mix(1.0, clamp(dot(fNs, uSunDir)/max(uSunDir.y, 0.1), 0.0, 1.7), 0.7*film);   // keep the relief of the drowned stone although the light uses the water normal
alb *= 1.0 + clamp(dot(ws, vec2(0.52, -0.78))*8.0, -0.5, 1.1)*film;                                               // waves focus the light on the bottom, so rings also show where the mirror is dark
float fRough = mix(mix(0.20, 0.56, dry) + 0.34*rg.z*(1.0-lip) + 0.10*rec*(1.0-lip) - 0.14*lip - 0.10*jr + (sB.z-0.6)*0.5, 0.10, film); fRough = mix(fRough, 0.92, moss*(1.0-film)); float fMetal = inl*0.55*(1.0-film); vec3 fN = normalize(mix(fNs, fNw, film)); float fTop = 1.0, open = 1.0 - 0.55*rec*(1.0-lip)*keep, edge = max(lip*(0.4+0.6*keep), jr)*smoothstep(0.50, 0.64, 0.6*sA.a + 0.4*pl.z);   // open: the walls of the low step hide the far reflection
diffuseColor.rgb = alb*uStone*mix(1.0, uOuter.x, smoothstep(9.5, 14.0, fR));`;

const STONE_SURFACE = /* glsl */ `
vec2 P = vWP.xz; vec3 fV = cameraPosition - vWP; float fD = length(fV); fV /= fD; float kind = floor(vS.w + 0.5), blade = step(4.5, kind), cush = step(3.5, kind)*(1.0-blade), soft = cush + blade; vec3 n0 = normalize(vWN), nf = normalize(cross(dFdx(vWP), dFdy(vWP))); nf *= sign(dot(nf, n0)); n0 = normalize(mix(n0, nf, 0.8*smoothstep(0.034, 0.02, vS.x)*(1.0-soft))); float side = mod(kind, 2.0)*(1.0-blade), curb = step(1.5, kind)*(1.0-soft), id = vS.y;
vec2 sq = vD*(side > 0.5 ? vec2(0.55, 1.1) : vec2(0.41)) + vec2(id*7.0, id*3.7); float face = (1.0-side)*(1.0-soft)*(1.0-0.5*curb);   // the top faces are worn smooth and wet: only the coarse grain and soft bumps are left
vec4 sA = texture2D(tStA, sq, 2.8*face), sB = texture2D(tStB, sq, 2.4*face), macro = texture2D(tStA, vWP.xz*0.071 + 0.37), pl = texture2D(tPlan, P*(1.0/${SPAN}.0) + 0.5); vec4 sC = texture2D(tStB, sq*3.7 + 0.3), sD = texture2D(tStB, sq*0.45 + 0.7, 2.2); vec2 sN = ((sB.xy-0.5)*mix(3.6, 0.42, face) + (sC.xy-0.5)*2.2*(1.0-face) + (sD.xy-0.5)*1.25*face)*uTune.x*(1.0-soft)*(1.0 + 0.5*side); float fine = sA.a-0.5;
// cracks: the joint map of the paving again, much smaller. Mirrored at its border, so the slope needs the sign
vec2 cf = fract((P*0.068 + vec2(id*3.1, id*5.7))*0.5)*2.0 - 1.0, cs = sign(cf); vec4 cp = texture2D(tPlan, abs(cf)); float cd = cp.x*0.092, ck = (1.0-side)*(1.0-soft)*(1.0-smoothstep(0.0025, 0.0075, cd + fine*0.010)); sN += (texture2D(tPlanN, abs(cf)).xy-0.5)*cs*1.3*(1.0-side)*(1.0-soft)*(1.0-0.85*smoothstep(4.5, 9.0, fD));
vec3 T = side > 0.5 ? normalize(vec3(n0.z, 0.0, -n0.x) + 1e-4) : vec3(1,0,0), B = side > 0.5 ? vec3(0,1,0) : vec3(0,0,1); vec3 fNs = normalize(n0 - T*sN.x - B*sN.y); float fTop = smoothstep(0.55, 0.9, n0.y), e = vS.x;
float fAO = sB.a*mix(0.55, 1.0, smoothstep(-0.01, 0.06, vWP.y));
vec3 alb = mix(sA.rgb, vec3(dot(sA.rgb, vec3(0.34)))*vec3(1.01, 0.99, 1.05), 0.65)*mix(1.0, 1.3, id)*(0.75 + 0.5*macro.a)*mix(1.0, 0.85, side)*(1.0-0.85*ck)*(1.0 + 0.35*(1.0-side)*smoothstep(0.03, 0.0, e)); alb *= mix(vec3(1.0), vec3(0.56, 0.51, 0.60), face); float wl = smoothstep(0.05, 0.0, vWP.y - 0.02*fine);
float mz = texture2D(tPlan, P*0.137 + 0.21).z, moss = vS.z*smoothstep(0.46, 0.60, 0.30 + 0.75*fine - e*2.6 + 1.5*(mz-0.5) + 0.9*(macro.a-0.5) - side*0.05*(1.0-curb)); vec3 mc = texture2D(tMoss, vD*0.62).rgb; moss = max(moss, soft); alb = mix(alb*mix(0.72, 0.9, curb*(1.0-wl)), mc*vec3(2.1, 1.75, 0.80)*mix(1.0, 0.25 + 0.6*n0.y + 1.6*fine, cush), moss);
if(blade > 0.5){ alb = mix(vec3(0.045, 0.060, 0.012), mix(vec3(0.27, 0.34, 0.045), vec3(0.46, 0.40, 0.09), id), e*e*0.7 + 0.3*e); fAO = 0.4 + 0.6*e; fNs = normalize(n0 + uSunDir*0.55); fTop = 0.0; } if(cush > 0.5 && e < 0.62*texture2D(tStA, vD*2.3).a + 0.04) discard;
float film = fTop*(1.0-moss)*smoothstep(0.03, 0.10, e)*0.8*smoothstep(0.03, 0.09, 0.22*(pl.z-0.5) - fine*0.7)*(1.0-0.6*curb); alb *= 1.0 - 0.35*wl;
float smear, foam, lift; vec2 ws = waterSlope(P, macro.a, smear, foam, lift)*0.4; foam = 0.0; vec3 fNw = normalize(vec3(-ws.x, 1.0, -ws.y));
float fRough = mix(mix(0.34, 0.55, curb) - 0.10*face + (sB.z-0.6)*0.55, 0.13, film); fRough = mix(fRough, 0.93, moss); float fMetal = 0.0, inl = 0.0; vec3 fN = normalize(mix(fNs, fNw, film*0.85)), rust = vec3(1.0); float open = 1.0;
diffuseColor.rgb = alb;`;

const MIRROR = /* glsl */ `
if(uIsReflection < 0.5){
  float ndv = clamp(dot(fN, fV), 0.0, 1.0), g = 1.0 - ndv; vec3 R = reflect(-fV, fN); R.y = max(R.y, 0.02); float reach = 7.0 + 0.6*fD;
  vec4 c = projectionMatrix*(viewMatrix*vec4(vWP + vec3(R.x, -R.y, R.z)*reach, 1.0)); vec2 uv = c.xy/max(c.w, 0.05)*0.5 + 0.5; uv.x = 1.0-uv.x;
  float pix = projectionMatrix[1][1]*0.5*reach/(reach+fD), far = smoothstep(3.0, 20.0, fD);                       // screen heights per radian of bend
  float blur = mix(fRough*0.30, smear*(0.35 + 1.5*far), film)*pix, lod = clamp(log2(max(blur*mix(0.55, 0.22, film)*uResolution.y*0.5, 1.0)), 0.0, 6.0); vec3 rf = vec3(0); float w = 0.0; int n = blur*uResolution.y > 2.5 ? 2 : 1;
  for(int i=-n;i<=n;i++){ float x = float(i)*0.92/float(n), k = exp(-2.2*x*x); rf += min(textureLod(uReflTex, uv + vec2(0.0, x*blur*1.6), lod).rgb, vec3(60.0))*k; w += k; } rf /= w; rf = mix(rf, vec3(dot(rf, vec3(0.3, 0.55, 0.15)))*vec3(1.03, 1.0, 0.96), 0.45 - 0.23*film); float outer = smoothstep(9.5, 14.0, length(vWP.xz)); rf = mix(rf, uVeil.rgb, uVeil.w*film*mix(1.0, uOuter.y, outer));   // the thin mist over the water: its mirror never turns black
  float fw_ = mix(0.055, 1.0, pow(g, uTune.y*mix(1.0, uOuter.z, outer))), fs = (0.045 + SHEEN*pow(g, 3.2))*(1.0-0.8*smoothstep(0.25, 1.0, fRough)), F = mix(fs, fw_, film)*mix(1.0, fTop, 1.0-film)*uTune.z*(1.0-0.5*foam)*open;
  outgoingLight = outgoingLight*(1.0-F) + rf*F*mix(vec3(1.0), rust*2.2, inl*(1.0-film))*mix(fAO, 1.0, film);
  // sparkle: the ripples are exaggerated here, because the sun reaches the water through many gaps in the leaves
#ifdef STONES
  float gl = glint(fNs, fV, mix(900.0, 260.0, face), 75.0, mix(0.30, 0.05, face))*mix(2.0, 7.5, smoothstep(3.5, 8.0, fD))*(1.0-0.55*face)*mix(smoothstep(0.30, 0.62, sA.a), 0.15 + 1.1*smoothstep(0.42, 0.56, sA.a), face)*fTop*(1.0-moss)*(1.0-0.7*ck)*mix(1.0, 0.55, smoothstep(10.0, 28.0, fD));
#else
  float gl = mix(glint(fNs, fV, 700.0, 70.0, 0.10)*(1.0-moss)*2.2, glint(normalize(vec3(-ws.x*3.4, 1.0, -ws.y*3.4)), fV, 2600.0, 160.0, 0.09)*6.5, film);
  float sh = exp(7.0*(dot(vec3(-fV.x, fV.y, -fV.z), SUNV)-1.0))*(0.35 + film); if(sh > 0.05) gl += 6.0*sh*sh*smoothstep(2.0, 9.0, fD)*glitter(P, px, py, fD); gl += edge*(0.10 + 2.2*sh);
#endif
#ifdef STONES
  gl *= 0.8 - 0.25*gSunVis;            // where the sun really falls the light itself already makes highlights
#else
  gl *= 0.45 + 0.55*gSunVis;
#endif
  outgoingLight += vec3(1.0, 0.74, 0.50)*gl*(0.35 + 0.65*F);
  // the glare of the low sun on the wet paving: broad and warm towards the sun, broken up by the grain of the stone
  outgoingLight += uSheen.rgb*exp(uSheen.w*(dot(vec3(-fV.x, fV.y, -fV.z), SUNV)-1.0))*mix(0.15 + 1.5*sA.a, 0.10, film)*(0.35 + 0.65*gSunVis)*smoothstep(3.0, 12.0, fD)*(1.0 - 0.6*moss);
}`;
