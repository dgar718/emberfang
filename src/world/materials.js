// Shared stone, rock, moss and bark. One look for the whole world: surfaces are mapped in space (no UVs needed), get moss where
// they face up, darken and shine near the waterline, and accept baked vertex data (ao, color).
import * as THREE from 'three';
import { bakePBR } from '../lib/texgen.js';

const SETS = {
  // carved ruin stone: grey-brown, pitted, chipped, with hairline cracks and pale lichen. 1 tile is about 2.5 m
  stone: { size: 1024, k: 5, glsl: `void surface(in vec2 uv, out vec3 a, out float h, out float r, out float o, out float m){
    float big = pfbm(uv*3.0, vec2(3.0), 5), mid = pfbm(uv*12.0+3.0, vec2(12.0), 5), fine = pfbm(uv*64.0, vec2(64.0), 3); vec4 v = voronoi(uv*5.0 + 0.9*vec2(mid, big), vec2(5.0), 1.0); float cm = smoothstep(0.02, 0.42, pfbm(uv*4.0+17.0, vec2(4.0), 3)); float crack = smoothstep(0.022, 0.0, v.y)*cm;
    float pits = smoothstep(0.32, 0.6, pnoise(uv*42.0, vec2(42.0)))*0.6 + smoothstep(0.35, 0.65, pnoise(uv*90.0, vec2(90.0)))*0.35; h = 0.55 + 0.30*big + 0.16*mid + 0.05*fine - 0.32*crack - 0.13*pits;
    vec3 c = mix(vec3(0.115,0.105,0.092), vec3(0.235,0.22,0.195), smoothstep(-0.5, 0.55, big + 0.5*mid)); c = mix(c, vec3(0.16,0.125,0.09), smoothstep(0.1, 0.6, pfbm(uv*5.0+9.0, vec2(5.0), 4))*0.55); float lichen = smoothstep(0.28, 0.5, pfbm(uv*9.0+21.0, vec2(9.0), 5)); c = mix(c, vec3(0.30,0.31,0.24), lichen*0.45);
    c *= 1.0 - 0.72*crack - 0.45*pits; c *= 0.9 + 0.35*fine; a = c; r = clamp(0.80 + 0.12*mid - 0.1*big, 0.45, 0.98); o = 1.0 - 0.6*crack - 0.4*pits; m = 0.0; }` },
  // raw cliff and boulder rock: strata, sharp ridges. 1 tile is about 4 m
  rock: { size: 1024, k: 7, glsl: `void surface(in vec2 uv, out vec3 a, out float h, out float r, out float o, out float m){
    float w = pfbm(uv*4.0, vec2(4.0), 4); float strata = pridged(vec2(uv.x*3.0 + w*0.6, uv.y*9.0 + w*1.2), vec2(3.0, 9.0), 4), ridge = pridged(uv*5.0+2.0, vec2(5.0), 5), fine = pfbm(uv*48.0, vec2(48.0), 4); vec4 v = voronoi(uv*4.0+0.9*w, vec2(4.0), 1.0); float crack = smoothstep(0.03, 0.0, v.y)*smoothstep(0.0, 0.3, w+0.15);
    h = 0.35*strata + 0.45*ridge + 0.08*fine + 0.06*v.z - 0.12*crack; vec3 c = mix(vec3(0.075,0.070,0.062), vec3(0.205,0.185,0.155), smoothstep(0.35, 1.1, h)); c = mix(c, vec3(0.15,0.115,0.08), smoothstep(0.0, 0.5, w)*0.5); a = c*(0.85+0.3*fine)*(1.0-0.55*crack); r = 0.86 - 0.12*ridge; o = smoothstep(0.1, 0.75, h)*0.7+0.3; m = 0.0; }` },
  // moss and leaf litter carpet. 1 tile is about 1.6 m
  moss: { size: 1024, k: 7, glsl: `void surface(in vec2 uv, out vec3 a, out float h, out float r, out float o, out float m){
    float big = pfbm(uv*4.0, vec2(4.0), 5), mid = pfbm(uv*18.0+5.0, vec2(18.0), 4); vec4 v = voronoi(uv*58.0+0.8*mid, vec2(58.0), 1.0), w = voronoi(uv*128.0+0.5*mid, vec2(128.0), 1.0); float tuft = 1.0-smoothstep(0.0, 0.8, v.x), t2 = 1.0-smoothstep(0.0, 0.85, w.x);
    h = 0.35 + 0.35*big + 0.25*mid + 0.22*tuft + 0.22*t2; vec3 c = mix(vec3(0.032,0.044,0.012), vec3(0.120,0.150,0.032), clamp(0.35 + 0.45*tuft*t2 + 0.5*mid + 0.25*big, 0.0, 1.0)); c = mix(c, vec3(0.19,0.175,0.05), smoothstep(0.05, 0.5, big+0.3*mid)*0.45); c = mix(c, vec3(0.10,0.070,0.035), smoothstep(0.25, 0.6, pfbm(uv*7.0+11.0, vec2(7.0), 4))*0.5);
    a = c*(0.8+0.3*v.z); r = 0.95; o = 0.5+0.5*clamp(0.5*tuft+0.6*t2+0.5*mid, 0.0, 1.0); m = 0.0; }` },
  // tree bark: long fibres along v, plates and knots. 1 tile is about 3 m
  bark: { size: 1024, k: 8, glsl: `void surface(in vec2 uv, out vec3 a, out float h, out float r, out float o, out float m){
    float w = pfbm(uv*vec2(4.0,2.0), vec2(4.0,2.0), 4); vec2 q = vec2(uv.x*14.0 + w*1.3, uv.y*3.0); float f = pridged(q, vec2(14.0,3.0), 5), g = pridged(vec2(uv.x*40.0+w*2.0, uv.y*7.0), vec2(40.0,7.0), 3), fine = pfbm(uv*vec2(90.0,30.0), vec2(90.0,30.0), 3); vec4 v = voronoi(vec2(uv.x*9.0+w, uv.y*4.0), vec2(9.0,4.0), 1.0);
    h = 0.55*f + 0.25*g + 0.08*fine + 0.12*smoothstep(0.0, 0.15, v.y); vec3 c = mix(vec3(0.050,0.036,0.024), vec3(0.215,0.160,0.105), smoothstep(0.3, 1.0, h)); c = mix(c, vec3(0.16,0.15,0.10), smoothstep(0.05, 0.5, w)*0.45); a = c*(0.85+0.4*fine); r = 0.9; o = smoothstep(0.15, 0.7, h)*0.75+0.25; m = 0.0; }` },
};
/** Texture set by name, baked once and shared: { map, normalMap, ormMap, heightMap } */
export function matSet(ctx, name) { const A = (ctx.assets.sets ||= {}); if (!A[name]) { const s = SETS[name]; A[name] = bakePBR(ctx.renderer, { size: s.size, glsl: s.glsl, normalStrength: s.k }); } return A[name]; }

/**
 * worldMaterial(ctx, options) -> MeshStandardMaterial with triplanar mapping.
 *   set: 'stone' | 'rock' | 'bark' | 'moss'      scale: tiles per metre (stone 0.4, rock 0.25, bark 0.33)
 *   moss: 0..1 cover on upward faces              mossY: extra moss below this height (m), 0 = none
 *   wet: 0..1 wetness near the waterline          tint: colour multiplier (1 = as baked)
 *   bump: normal strength                         space: 'world' (static things) | 'local' (moving or instanced things: uses object coordinates)
 *   extra: { uniforms, vertHead, vert, fragHead, albedo, emissive }  GLSL hooks. In `albedo` you can change: vec3 wAlb; float wRough; float wAO; vec3 wN (world normal), using vec3 vWP (world pos) and vec3 vTP (mapping pos).
 *            In `emissive` add to totalEmissiveRadiance (linear HDR).
 * Geometry may carry vertex attributes `ao` (float) and/or `color` (vec3, linear multiplier); they are detected through the flags vao / vcolor.
 */
export function worldMaterial(ctx, { set = 'stone', scale = 0.4, moss = 0.6, mossY = 0, wet = 0.6, tint = 0xffffff, bump = 1, space = 'world', vao = false, vcolor = false, side = THREE.FrontSide, rough = 1, extra = {}, instanced = false } = {}) {
  const S = matSet(ctx, set), M = moss > 0 || mossY > 0 ? matSet(ctx, 'moss') : null, m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, side }); void instanced;
  const u = { tA: { value: S.map }, tNm: { value: S.normalMap }, tO: { value: S.ormMap }, tMA: { value: M?.map || null }, tMN: { value: M?.normalMap || null }, uScale: { value: scale }, uMoss: { value: moss }, uMossY: { value: mossY }, uWet: { value: wet }, uTint: { value: new THREE.Color(tint) }, uBump: { value: bump }, uRoughK: { value: rough }, uTime: ctx.uniforms.uTime, ...(extra.uniforms || {}) }; m.userData.u = u;
  m.defines = { ...(M ? { W_MOSS: 1 } : {}), ...(vao ? { W_AO: 1 } : {}), ...(vcolor ? { W_COL: 1 } : {}), ...(space === 'local' ? { W_LOCAL: 1 } : {}) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP, vTP, vWN, vTN;\n#ifdef W_AO\nattribute float ao; varying float vAO;\n#endif\n#ifdef W_COL\nattribute vec3 color; varying vec3 vTint;\n#endif\n${extra.vertHead || ''}`)
      .replace('#include <project_vertex>', `${extra.vert || ''}\n#include <project_vertex>\n{ mat4 im = mat4(1.0);\n#ifdef USE_INSTANCING\n im = instanceMatrix;\n#endif\n vec4 wp = modelMatrix*im*vec4(transformed, 1.0); vWP = wp.xyz; vWN = normalize(mat3(modelMatrix)*mat3(im)*objectNormal);\n#ifdef W_LOCAL\n float sc = length((modelMatrix*im)[1].xyz); vTP = transformed*sc + fract((modelMatrix*im)[3].xyz*0.37)*7.0; vTN = objectNormal;\n#else\n vTP = vWP; vTN = vWN;\n#endif\n#ifdef W_AO\n vAO = ao;\n#endif\n#ifdef W_COL\n vTint = color;\n#endif\n }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vWP, vTP, vWN, vTN; uniform sampler2D tA, tNm, tO, tMA, tMN; uniform float uScale, uMoss, uMossY, uWet, uBump, uRoughK, uTime; uniform vec3 uTint;
#ifdef W_AO
varying float vAO;
#endif
#ifdef W_COL
varying vec3 vTint;
#endif
vec3 triW(vec3 n){ vec3 w = pow(abs(n), vec3(5.0)); return w/(w.x+w.y+w.z); }
vec4 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy)*w.x + texture2D(t, p.xz)*w.y + texture2D(t, p.xy)*w.z; }
vec3 triN(sampler2D t, vec3 p, vec3 w, vec3 n, float k){ vec3 a = texture2D(t,p.zy).xyz*2.0-1.0, b = texture2D(t,p.xz).xyz*2.0-1.0, c = texture2D(t,p.xy).xyz*2.0-1.0; // whiteout blend, returned in mapping space
  return normalize(vec3(0.0, a.y, a.x)*k*w.x + vec3(b.x, 0.0, b.y)*k*w.y + vec3(c.x, c.y, 0.0)*k*w.z + n); }
${extra.fragHead || ''}`)
      .replace('#include <map_fragment>', `vec3 wTN = normalize(vTN), wW = triW(wTN), wP = vTP*uScale; vec3 wAlb = tri(tA, wP, wW).rgb*uTint; vec3 wO = tri(tO, wP, wW).rgb; float wRough = wO.g*uRoughK, wAO = wO.r; vec3 wTN2 = triN(tNm, wP, wW, wTN, uBump);
 float wMac = 0.80 + 0.4*tri(tA, wP*0.137 + 0.31, wW).g/0.2*0.5; wAlb *= clamp(wMac, 0.7, 1.35);
 vec3 wNg = normalize(vWN);
#ifdef W_COL
 wAlb *= vTint;
#endif
#ifdef W_MOSS
 { vec3 mp = vTP*0.62; float hv = wO.r; float up = smoothstep(0.25, 0.85, wNg.y + 0.35*(wAlb.g/0.2-0.6)); float low = uMossY > 0.0 ? smoothstep(uMossY, 0.0, vWP.y + (wAlb.r/0.2-0.8)*uMossY*0.8) : 0.0; float n = tri(tMA, vTP*0.09, wW).g*6.0; float mk = clamp((up*uMoss*1.7 + low*0.75)*smoothstep(0.25, 0.75, n + 0.55*uMoss + (1.0-hv)*0.6), 0.0, 1.0); mk = smoothstep(0.25, 0.7, mk);
   vec3 mc = tri(tMA, mp, wW).rgb; wAlb = mix(wAlb, mc, mk); wRough = mix(wRough, 0.95, mk); wTN2 = normalize(mix(wTN2, triN(tMN, mp, wW, wTN, 1.3), mk)); wAO = mix(wAO, 1.0, mk*0.6); }
#endif
 { float wv = uWet*smoothstep(0.75, 0.0, vWP.y - 0.25*(wAlb.r*4.0-0.5)); wAlb *= 1.0 - 0.55*wv; wRough = mix(wRough, 0.16, wv*0.85); }
#ifdef W_AO
 wAO *= vAO; wAlb *= mix(0.55, 1.0, vAO);
#endif
 vec3 wN = wTN2; ${extra.albedo || ''}
 diffuseColor.rgb *= wAlb;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(wRough, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', `{ vec3 dn = wN - wTN;
#ifdef W_LOCAL
 // mapping space is object space here: carry the bend over to view space with the smooth normal as reference
 vec3 t1 = normalize(cross(abs(wTN.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0), wTN)), t2 = cross(wTN, t1); vec3 g1 = normalize(cross(abs(normal.y) < 0.9 ? vec3(0,1,0) : vec3(1,0,0), normal)), g2 = cross(normal, g1); normal = normalize(normal + g1*dot(dn, t1) + g2*dot(dn, t2));
#else
 normal = normalize(normal + (viewMatrix*vec4(dn, 0.0)).xyz*(gl_FrontFacing ? 1.0 : -1.0));
#endif
 }`)
      .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= wAO; reflectedLight.indirectSpecular *= clamp(wAO*1.1, 0.0, 1.0)*wAO; reflectedLight.directDiffuse *= mix(1.0, wAO, 0.35);')
      .replace('#include <emissivemap_fragment>', extra.emissive || '');
  };
  m.customProgramCacheKey = () => 'world|' + JSON.stringify(m.defines) + (extra.key || Object.values(extra).filter((x) => typeof x === 'string').join('|')); return m;
}
