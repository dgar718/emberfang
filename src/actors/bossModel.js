// The beast: a panther of basalt plates with fire inside. The shape is sculpted and cut into plates in workers (bossModel*.sdf.js);
// this file joins the parts into one skinned mesh, shades stone, lava, claws, eyes and mouth in one material, and adds the core gem.
import * as THREE from 'three';
import { skeletonOf } from './rigs.js';
import { bake } from '../lib/texgen.js';
import { clamp, damp, sat } from '../lib/util.js';

const CORE = new THREE.Vector3(0, 2.0, -1.95), CORE_N = new THREE.Vector3(0, -0.24, -1).normalize();

/** Run all sculpting jobs in a private worker pool. */
function sculptAll(jobs, bones) {
  const n = clamp((navigator.hardwareConcurrency || 4) - 2, 2, jobs.length), queue = jobs.map((j, id) => ({ id, ...j, bones })), out = [];
  return new Promise((ok, no) => {
    let left = jobs.length; const pool = Array.from({ length: n }, () => new Worker(new URL('./bossModelWorker.sdf.js', import.meta.url), { type: 'module' })), stop = () => pool.forEach((w) => w.terminate());
    for (const w of pool) { const next = () => { const j = queue.shift(); if (j) w.postMessage(j); }; w.onerror = (e) => { stop(); no(new Error('boss sculpt: ' + (e.message || 'a part of the game did not arrive'))); }; w.onmessage = ({ data }) => { if (data.error) { stop(); no(new Error('boss sculpt: ' + data.error)); return; } out[data.id] = data.r; if (--left === 0) { stop(); ok(out); } else next(); }; next(); }
  });
}
const SIZES = { position: 3, normal: 3, aA: 4, aB: 3, aDir: 3, aOpen: 3, skinIndex: 4, skinWeight: 4 };
function join(parts) {
  const g = new THREE.BufferGeometry(), vc = parts.reduce((s, p) => s + p.position.length / 3, 0), ic = parts.reduce((s, p) => s + p.index.length, 0);
  for (const [k, size] of Object.entries(SIZES)) { const a = new parts[0][k].constructor(vc * size); let o = 0; for (const p of parts) { a.set(p[k], o); o += p[k].length; } g.setAttribute(k, new THREE.BufferAttribute(a, size)); }
  const idx = new Uint32Array(ic); let i = 0, v = 0; for (const p of parts) { for (let k = 0; k < p.index.length; k++) idx[i++] = p.index[k] + v; v += p.position.length / 3; } g.setIndex(new THREE.BufferAttribute(idx, 1)); return g;
}

/** Tiling basalt detail: rg = slope, b = height, a = pits and scratches. Flat faces that meet in sharp creases, with shallow scoops on top, like knapped flint. */
function basalt(renderer) {
  const H = bake(renderer, { size: 1024, float: true, glsl: `
    float scoop(vec2 p, vec2 per){ vec2 n = floor(p), f = p - n; float a = 9.0; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g = vec2(i,j), c = nz_mod2(n+g,per), r = g + 0.5 + 0.9*(hash22(c)-0.5) - f; a = min(a, dot(r,r)*(0.7+0.6*hash12(c+3.0)) + 0.35*hash12(c+9.0)); } return a; }
    vec4 texel(vec2 uv){ vec2 w = vec2(pfbm(uv*4.0, vec2(4.0), 2), pfbm(uv*4.0+11.0, vec2(4.0), 2))*0.35; float grain = pfbm(uv*80.0, vec2(80.0), 3), mid = pfbm(uv*10.0, vec2(10.0), 4), pit = smoothstep(0.42, 0.66, pnoise(uv*64.0, vec2(64.0)));
      float scr = smoothstep(0.93, 1.0, 1.0-abs(pnoise(vec2(uv.x*50.0+uv.y*10.0, uv.y*5.0), vec2(50.0, 5.0))))*smoothstep(0.1, 0.4, mid); float h = 0.5 + 0.5*scoop(uv*8.0+w, vec2(8.0)) + 0.13*scoop(uv*21.0+w*2.0+3.0, vec2(21.0)) + 0.03*mid + 0.006*grain - 0.025*pit - 0.012*scr; return vec4(h, max(pit, scr*0.7), mid*0.5+0.5, 1.0); }` });
  const t = bake(renderer, { size: 1024, uniforms: { uH: { value: H } }, glsl: `uniform sampler2D uH;
    // every cell leans its own way: xy = slope, z = distance to the crease
    vec3 face(vec2 p, vec2 per){ vec2 n = floor(p), f = p - n, id = vec2(0.0); float a = 9.0, b = 9.0; for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g = vec2(i,j), c = nz_mod2(n+g,per), r = g + 0.5 + 0.9*(hash22(c+17.0)-0.5) - f; float d = dot(r,r); if(d < a){ b = a; a = d; id = c; } else b = min(b, d); } return vec3((hash22(id+31.0)-0.5)*2.0, sqrt(b)-sqrt(a)); }
    vec4 texel(vec2 uv){ vec2 e = 1.0/uSize; vec4 c = textureLod(uH, uv, 0.0); vec3 F = face(uv*7.0, vec2(7.0)); float crease = (1.0 - smoothstep(0.0, 0.055, F.z))*smoothstep(0.35, 0.6, c.b); float l = textureLod(uH, uv-vec2(e.x,0), 0.0).r, r = textureLod(uH, uv+vec2(e.x,0), 0.0).r, d = textureLod(uH, uv-vec2(0,e.y), 0.0).r, u = textureLod(uH, uv+vec2(0,e.y), 0.0).r; vec2 g = vec2(r-l, u-d)*uSize.x*0.030 + F.xy*1.5; return vec4(clamp(0.5 - 0.5*g/sqrt(1.0+dot(g,g)), 0.0, 1.0), c.r - 0.4 + 0.4*crease, c.g); }` });
  H.userData.renderTarget.dispose(); return t;
}

const LAVA = /* glsl */ `
vec3 lava(float t){ // 0 dull red -> 1 amber -> 2 yellow-white
  vec3 a = vec3(0.10,0.010,0.002), b = vec3(0.82,0.20,0.026), c = vec3(2.05,0.64,0.085), d = vec3(5.2,3.0,0.85); return t < 0.5 ? mix(a, b, clamp(t*2.0,0.0,1.0)) : t < 1.0 ? mix(b, c, t*2.0-1.0) : mix(c, d, clamp(t-1.0,0.0,1.0)); }
vec3 blaze(float t){ // stone lit through from inside: nothing -> dull red -> orange -> amber -> yellow-white
  vec3 a = vec3(0.085,0.012,0.003), b = vec3(0.52,0.102,0.014), c = vec3(1.18,0.34,0.036), d = vec3(2.3,1.25,0.34); return t < 0.3 ? a*max(t, 0.0)/0.3 : t < 0.65 ? mix(a, b, (t-0.3)/0.35) : t < 1.0 ? mix(b, c, (t-0.65)/0.35) : mix(c, d, min(1.0, (t-1.0)/0.5)); }`;

// The lamps of the core and the fire sit right in front of the body and would paint it brown: warm light counts less on its own stone. So does the sun, as in the clip: no pale patches.
const LAMPS = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight ); { float warm = max(0.0, directLight.color.r - directLight.color.b); directLight.color *= mix(1.0, 0.4, warm/(0.15 + warm)); }').replace('directLight.color *= gSunVis;', 'directLight.color *= gSunVis*0.4;');
function beastMaterial(u) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aA; attribute vec3 aB, aDir, aOpen; uniform float uOpen; varying vec2 vE; varying vec3 vB, vDir, vRest, vS; varying mat3 vRot; flat varying vec2 vK;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
 vRest = position; vE = aA.xy; vB = aB; vDir = aDir; vK = aA.zw; vS = aOpen; if (aA.z < 1.5) transformed += aOpen*uOpen;
#ifdef USE_SKINNING
 vRot = normalMatrix*mat3(skinMatrix);
#else
 vRot = normalMatrix;
#endif`);
    // Three's chunk order is map, roughness, normal, emissive, lights, ao: everything is worked out in the first block and handed on.
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
varying vec2 vE; varying vec3 vB, vDir, vRest, vS; varying mat3 vRot; flat varying vec2 vK; uniform sampler2D tRock; uniform sampler3D uNoise3D; uniform float uTime, uGlow, uOpen, uRage, uCold, uFlinch; uniform vec4 uSkin; uniform vec3 uSheen; uniform vec2 uBump;
${LAVA}
vec3 slope3(vec3 p, vec3 w, out vec2 ha){ vec4 a = texture2D(tRock, p.zy), b = texture2D(tRock, p.xz), c = texture2D(tRock, p.xy); ha = a.zw*w.x + b.zw*w.y + c.zw*w.z; vec2 A = a.xy*2.0-1.0, B = b.xy*2.0-1.0, C = c.xy*2.0-1.0; return vec3(0.0, A.y, A.x)*w.x + vec3(B.x, 0.0, B.y)*w.y + vec3(C.x, C.y, 0.0)*w.z; }`)
      .replace('#include <map_fragment>', `
 int kind = int(vK.x + 0.5); float id = vK.y, e = max(vE.x, 0.0), seamK = clamp(vE.y, 0.0, 1.4), px = 0.7*length(fwidth(vRest)) + 1e-4;   // clamped: multisampling extrapolates at thin triangles
 vec3 nR = normalize(transpose(vRot)*normalize(vNormal)); vec3 tw = pow(abs(nR), vec3(4.0)); tw /= tw.x+tw.y+tw.z; bool stone = kind == 0 || kind == 5;
 vec2 h1, h2; vec3 bump = slope3(vRest*0.24 + id*3.7, tw, h1)*uBump.x + slope3(vRest*0.80 + id*1.7, tw, h2)*uBump.y; float n3 = texture(uNoise3D, vRest*0.31).r, n4 = texture(uNoise3D, vRest*1.7 + 0.3).r;
 float occ = clamp(vB.y, 0.0, 1.0), cold = smoothstep(uCold - 0.7, uCold + 0.7, distance(vRest, vec3(0.0,2.0,-1.95)));
 // charcoal basalt; every plate has its own tone. The upper lip of an overlap is worn pale, the plate below lies in its shadow.
 vec3 alb = mix(vec3(0.040,0.029,0.021), vec3(0.130,0.094,0.066), clamp(0.30 + 0.35*(id-0.5) + 1.0*(n3-0.5) + 0.5*(h1.x-0.4), 0.0, 1.0)); float rough = 0.40 + 0.18*(n4-0.5) + 0.20*h2.y;   // warm, because most of its light comes from the blue sky
 alb *= 1.0 - 0.35*smoothstep(-2.6, -3.1, vRest.z);   // the head is sootier: it hangs right above the light of the core
 if (stone) { float proud = smoothstep(-0.012, 0.022, vB.z), jag = 0.5 + 1.2*n4 + 0.4*h2.x, edge = (1.0 - smoothstep(0.003*jag, 0.017*jag + px, e))*proud*(1.0 - 0.4*seamK)*min(1.0, 0.012/px), tuck = (1.0 - proud)*exp(-e/0.05); alb = mix(alb, vec3(0.50,0.42,0.36), edge*(0.40 + 0.60*smoothstep(0.35, 0.65, n4))); alb *= (1.0 - 0.35*h2.y)*(1.0 - 0.5*tuck); occ *= 1.0 - 0.6*tuck; rough = mix(rough, 0.38, edge); bump -= vDir*0.8*proud*(1.0 - smoothstep(0.0, 0.024 + px, e)); }
 alb *= uSkin.rgb; rough += uSkin.w;
 // fire
 vec3 fire = vec3(0.0); float flow = texture(uNoise3D, vRest*0.55 + vec3(0.0, -uTime*0.05, uTime*0.03)).r, fine = texture(uNoise3D, vRest*2.6 - vec3(0.0, uTime*0.12, 0.0)).r, near = 1.0 - smoothstep(0.5, 1.3, distance(vRest, vec3(0.0,2.0,-1.95)));
 // how far the inner fire has reached this spot: the stone itself and, earlier, its cracks, which do not all light up at once
 float rise = pow(uGlow, 0.7), hot = clamp(rise*2.05 - vB.x*1.4, 0.0, 1.1), vein = clamp(rise*2.4 - vB.x*1.2, 0.0, 1.5); vein *= smoothstep(0.62 - 0.42*vein, 0.80 - 0.42*vein, texture(uNoise3D, vRest*0.8 + 0.6).r);
 if (kind == 1) { float g = clamp(seamK*(1.0 + 0.5*uRage) + 0.22*uRage + near*uOpen*0.8 + vein, 0.0, 1.55), t = g*(0.42 + 0.70*flow + 0.45*fine)*mix(1.22, 0.52, min(e, 1.0)); fire = lava(t*1.12)*smoothstep(0.03, 0.22, g); alb *= 0.12; occ *= 0.3; }
 else if (kind == 0 && vB.z < -4.0 && uOpen*near > 0.0) { fire = lava(0.45 + 0.75*flow)*uOpen*min(1.0, near*2.5); alb *= 1.0 - 0.8*uOpen*near; }   // slabs that move apart around the core show the fire behind them
 else if (stone) { fire = lava(0.30)*seamK*exp(-e/0.022)*0.5*(1.0 + uRage*0.6)*(kind == 5 ? 1.0 - smoothstep(0.0, 0.4, vS.x) : 1.0)                     // stone heated by the crack next to it
     + vec3(1.0,0.215,0.018)*(0.36 + 0.48*n4)*exp(-max(0.0, length((vRest - vec3(0.0,2.0,-1.95))*vec3(1.2,0.92,0.8)) - 0.44)/0.12);   // and by the core: a warm ring around the gem
   if (vein > 0.0) { float cloud = 0.70*flow + 0.35*fine + 0.30*(h1.x - 0.4), line = kind == 0 ? 1.0 - smoothstep(0.0, 0.006 + 0.016*vein + px, e) : 0.0;
     float along = vRest.z*0.9 - vRest.y*0.5 + abs(vRest.x)*0.8, ridge = 1.0 - abs(2.0*texture(uNoise3D, vec3(along*0.62, abs(vRest.x)*0.2, vRest.x*0.03 + 0.2)).r - 1.0), streak = smoothstep(0.84, 0.99, ridge)*smoothstep(0.42, 0.58, n4);   // chevrons that run together on the keel
     float heart = smoothstep(1.9, 0.35, distance(vRest, vec3(0.0,1.55,-1.95))), veins = smoothstep(0.075, 0.0, abs(flow - 0.5 + (fine - 0.5)*0.22))*min(hot, 1.0);   // yellow round the core, deep orange further out, with a net of brighter runs
     fire += blaze(hot*(0.12 + 0.95*cloud + 0.17*heart) + (0.42*streak + 0.27*veins)*min(hot, 1.0)) + blaze(vein*(0.6 + 0.6*fine))*line*mix(1.1, 0.22, min(hot*1.3, 1.0)); alb *= 1.0 - 0.8*min(hot, 1.0); }
   if (kind == 5 && seamK > 0.3) fire += lava(0.75)*seamK*(1.0 - smoothstep(0.02, 0.30 + 0.3*id, vS.x))*(1.0 - smoothstep(0.0, 0.018 + px, e)); }
 else if (kind == 2) { float t = vS.x, r = smoothstep(0.0, 0.22, t)*(1.0 - 0.35*smoothstep(0.7, 1.0, t)); alb = vec3(0.04,0.022,0.015); rough = 0.35; fire = mix(vec3(0.20,0.034,0.004), vec3(1.50,0.52,0.080), r*pow(max(0.0, 1.0 - abs(vS.y)), 1.3))*(0.12 + 0.88*r)*(1.0 + (vB.x < 2.0 ? 2.2 : 0.2)*uGlow + 0.3*uRage); }
 else if (kind == 3) fire = mix(vec3(4.2,2.0,0.34), vec3(1.05,0.20,0.014), smoothstep(0.05, 0.80, e))*(1.0 + 0.4*uRage);
 else if (kind == 4) { alb *= 0.3; fire = lava(0.42 + 0.62*min(e, 1.0)*(0.5 + fine) + 0.6*uGlow)*(0.55 + 0.9*min(e, 1.0))*vec3(1.0, 0.84, 0.55); }
 else { float t = vS.x; alb = vec3(0.15,0.10,0.07); rough = 0.35; fire = lava(0.52)*0.8*(1.0 - t*0.7)*(1.0 + 1.5*uGlow); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, 0.05, 1.0);')
      .replace('#include <normal_fragment_maps>', 'normal = normalize(normal + vRot*(stone ? bump : bump*0.25)); diffuseColor.rgb *= mix(alb, vec3(dot(alb, vec3(0.4)))*1.7, cold*0.8);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vec3(0.032,0.023,0.023) + fire*(1.0 - cold)*(1.0 + 1.5*uFlinch*near);   // the constant part is the haze in the arena: in the clip the stone never sinks to black')
      .replace('#include <lights_fragment_begin>', LAMPS)
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n if (stone) material.specularColor = material.specularColorBlended = uSheen;   // satin sheen')
      .replace('#include <aomap_fragment>', // no white glints on the tips of the spikes; the beast stands in its own shadow: little light comes from the floor and the low horizon, so its forms are drawn from above
        'occ = pow(occ, 1.2); { float up = mix(0.32, 1.0, smoothstep(-0.8, 0.9, inverseTransformDirection(normal, viewMatrix).y)); vec3 tint = mix(vec3(1.0), vec3(1.17,1.0,0.76), up); reflectedLight.indirectDiffuse *= occ*up*tint; reflectedLight.indirectSpecular *= occ*occ*up*tint; } reflectedLight.directDiffuse *= mix(1.0, occ, 0.4); if (stone) reflectedLight.directSpecular *= 0.5*occ; reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.45)); if (kind == 1 || vB.z < -4.0) { reflectedLight.directDiffuse *= 0.15; reflectedLight.directSpecular *= 0.1; }   // hardly any sun in the gaps between the plates');
  };
  m.customProgramCacheKey = () => 'boss-beast'; return m;
}

/** The core: a pointed hexagon of nested facets with a bright bevelled rim. Inner layers are drawn in the shader with parallax. */
function createGem(u) {
  // corners of the outline and, pulled in a little, the middle of each side: the rim flares at the corners
  const half = [[0, 0.5], [0.182, 0.292], [0.385, 0.13], [0.356, -0.025], [0.345, -0.18], [0.164, -0.322]], O = [...half, [0, -0.5], ...half.slice(1).reverse().map(([x, y]) => [-x, y])], n = O.length, ring = (s, z) => O.map(([x, y]) => [x * s, y * s, z]), P = [];
  const rings = [ring(1.03, -0.09), ring(1.0, 0.02), ring(0.93, 0.045), ring(0.85, 0.012), ring(0.5, 0.03)]; for (let r = 0; r < rings.length - 1; r++) for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = rings[r][i], b = rings[r][j], d = rings[r + 1][i], e = rings[r + 1][j]; P.push(...a, ...d, ...e, ...a, ...e, ...b); } const L = rings[4]; for (let i = 0; i < n; i++) P.push(...L[i], 0, 0, 0.045, ...L[(i + 1) % n]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uTime: u.uTime, uNoise3D: u.uNoise3D, uGlow: u.uGlow, uOpen: u.uOpen, uRage: u.uRage, uCold: u.uCold, uFlinch: u.uFlinch },
    vertexShader: 'varying vec3 vP, vV; void main(){ vP = position; vec4 w = modelMatrix*vec4(position,1.0); vV = (inverse(modelMatrix)*vec4(cameraPosition,1.0)).xyz - position; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: `precision highp float; precision highp sampler3D; varying vec3 vP, vV; uniform float uTime, uGlow, uOpen, uRage, uCold, uFlinch; uniform sampler3D uNoise3D;
      // x = 1 on the outline of the hexagon, y = 0..1 along its side (0.5 = middle), z = number of the side
      vec3 hexa(vec2 p){ float a = abs(p.x), t = a*1.922 + p.y*2.0, s = a*2.716 - p.y*0.35, b = a*1.855 - p.y*2.0, w = atan(p.y, a + 1e-5); vec3 r = w > 0.3256 ? vec3(t, (w-0.3256)/1.2452, 0.0) : w > -0.4809 ? vec3(s, (w+0.4809)/0.8065, 1.0) : vec3(b, (w+1.5708)/1.0899, 2.0); r.z += p.x < 0.0 ? 3.0 : 0.0; return r; }
      float rnd(float n){ return fract(sin(n*12.9898 + 4.1)*43758.5); }
      float hump(float d, float w){ return exp(-d*d/(w*w)); }
      void main(){ vec3 v = normalize(vV); vec2 o = v.xy/max(0.35, v.z), e = vP.xy, w = vec2(texture(uNoise3D, vec3(e*1.9, 0.2)).r, texture(uNoise3D, vec3(e.yx*1.9 + 4.0, 0.7)).r) - 0.5, p = e + w*0.10, q = p - o*0.045, q2 = p - o*0.09;   // w bends the inner shapes: molten, not drawn with a ruler
        float n = texture(uNoise3D, vec3(p*1.6, uTime*0.10)).r, n2 = texture(uNoise3D, vec3(p*4.5 + 3.0, uTime*0.22)).r; vec3 A = hexa(e), B = hexa(q), C = hexa(q2); float mid = 4.0*A.y*(1.0-A.y), sa = A.x*(1.0 + 0.055*mid), sb = B.x*(1.0 + 0.24*4.0*B.y*(1.0-B.y)), sc = C.x*(1.0 + 0.30*4.0*C.y*(1.0-C.y));
        vec3 c = mix(vec3(0.60,0.13,0.008), vec3(1.10,0.32,0.018), smoothstep(0.25, 0.75, n))*(0.75 + 0.4*rnd(A.z));                              // orange band behind the rim
        float in1 = 1.0 - smoothstep(0.58, 0.72, sb), half1 = step(0.5, B.y); c = mix(c, mix(vec3(0.95,0.27,0.012), vec3(1.45,0.50,0.026), clamp(1.05 - sb*1.3 + 0.9*(n2-0.5), 0.0, 1.0))*(0.80 + 0.32*rnd(B.z*2.0 + half1 + 7.0)), in1);   // inner gem, one tone per facet
        c += vec3(1.15,0.52,0.06)*hump(sb - 0.66, 0.045)*smoothstep(0.34, 0.66, n2 + 0.25*(rnd(B.z + 5.0) - 0.5));                                // pieces of its outline
        c += vec3(1.0,0.50,0.05)*hump(sc - 0.36, 0.05)*smoothstep(0.40, 0.70, n);                                                                 // and of a smaller one inside
        vec2 s = abs(q2)/vec2(0.385, 0.5); float r = length(q2/vec2(0.385, 0.5)); c += vec3(1.75,0.80,0.05)*(0.8*exp(-r*r*15.0) + 0.7*exp(-s.x*11.0 - s.y*3.2) + 0.5*exp(-s.y*13.0 - s.x*4.2))*(0.6 + 0.8*n2);      // burning centre
        // rim: a molten edge, broad towards the corners, thin and duller in places
        float wide = (0.032 + 0.09*smoothstep(0.30, 0.68, texture(uNoise3D, vec3(e*1.4 + 7.0, 0.4)).r))*(1.25 - 0.55*mid), rim = smoothstep(1.0 - wide - 0.055, 1.0 - wide + 0.02, sa), lit = 0.35 + 0.7*rnd(A.z + 3.0)*smoothstep(0.1, 0.6, n) + 0.8*smoothstep(0.40, 0.75, n2);
        c = mix(c, mix(vec3(1.15,0.36,0.022), vec3(2.4,1.12,0.14), clamp(lit - 0.3, 0.0, 1.0)), rim); c = mix(c, vec3(0.26,0.045,0.004), smoothstep(0.012, -0.03, vP.z)*step(0.9, A.x)); c *= vec3(0.94, 0.83, 0.54); float cold = smoothstep(0.9, 0.0, uCold); c = (c*(1.0 + 0.7*uOpen + 1.4*uGlow + 0.3*uRage + 1.2*uFlinch) + vec3(1.1,0.6,0.12)*uGlow)*(1.0 - cold); vec3 ash = vec3(0.075,0.068,0.066)*(0.35 + 0.9*rnd(B.z*2.0 + half1 + 7.0)*in1 + 0.7*rim + 0.5*n2); gl_FragColor = vec4(c + ash*cold, 1.0); }` });
  const o = new THREE.Mesh(g, m); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), CORE_N); o.rotateZ(Math.PI); return o;   // the turn to the front leaves it upside down
}

export async function createBossModel(ctx, rig) {
  const cell = 0.069, n = 4, jobs = [...Array.from({ length: n }, (_, i) => ({ job: 'body', params: { i, n, cell } })), { job: 'head', params: { cell: 0.032 } }, { job: 'paw', params: { front: true, cell: 0.052 } }, { job: 'paw', params: { front: false, cell: 0.059 } }, { job: 'extras', params: {} }];
  const parts = await sculptAll(jobs, rig.index), geo = join(parts), U = (value) => ({ value });
  const u = { tRock: U(basalt(ctx.renderer)), uNoise3D: ctx.uniforms.uNoise3D, uTime: U(0), uGlow: U(0), uOpen: U(0), uRage: U(0), uCold: U(30), uFlinch: U(0), uSkin: U(new THREE.Vector4(0.60, 0.655, 0.745, -0.06)), uSheen: U(new THREE.Vector3(0.11, 0.105, 0.097)), uBump: U(new THREE.Vector2(0.95, 0.42)) }; // uSkin: tint of the stone and added roughness; neutral slate like the clip. uBump: large and small facets
  const mesh = new THREE.SkinnedMesh(geo, beastMaterial(u)); mesh.name = 'beast'; mesh.frustumCulled = false; mesh.bind(skeletonOf(rig), new THREE.Matrix4()); rig.root.add(mesh); ctx.castDynamic(mesh);
  const gem = createGem(u); gem.name = 'core'; gem.frustumCulled = false; rig.sockets.core.add(gem); gem.position.copy(CORE_N).multiplyScalar(0.02); gem.scale.x = 0.9;
  let dead = -1;
  return {
    object: mesh, stats: { parts: parts.map((p) => ({ job: p.job, ms: Math.round(p.ms), tris: p.index.length / 3, verts: p.position.length / 3 })), tris: geo.index.count / 3 }, u,
    update(dt, t, a) {
      u.uTime.value = t; u.uGlow.value = damp(u.uGlow.value, a.glow || 0, 14, dt); u.uOpen.value = damp(u.uOpen.value, sat(a.exposed || 0), 9, dt); u.uRage.value = damp(u.uRage.value, a.rage ? 1 : 0, 1.5, dt);
      const f = a.flinch; u.uFlinch.value = f ? (f.power || 0) * Math.exp(-(f.t || 0) * 9) : 0; if (dead >= 0) { dead += dt; const k = sat(dead / 2); u.uCold.value = 11.5 * (1 - k) ** 1.4 - 1.2 * k; u.uGlow.value *= 1 - k; }
    },
    die() { dead = 0; }, reset() { dead = -1; u.uCold.value = 30; u.uGlow.value = 0; u.uOpen.value = 0; u.uRage.value = 0; u.uFlinch.value = 0; },
  };
}
