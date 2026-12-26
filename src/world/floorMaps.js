// Textures of the arena floor, all baked once on the GPU:
//   plan   : the paving seen from above over 40 x 40 m (joint distances, heights, moss, tint). Distances stay crisp when magnified.
//   ring   : the profile of the carved ring grooves over the radius. Rings are circles, so one line of texels is enough and it filters perfectly.
//   stone  : tiling close-up detail of worn wet flagstone.  ripple: slopes of small random waves.
import * as THREE from 'three';
import { bake } from '../lib/texgen.js';

export const SPAN = 40, RMAX = 20.48;   // metres covered by the plan maps, by the ring profile
// Carved rings: centre radius, half width of the raised notched band, inlay strength of its inner and outer lip,
// width of the lower brown step outside (ch) and inside (ci) of the band, each closed by one more thin lip (m)
export const RINGS = [
  { r: 0.95, w: 0.05, a: 0.5, b: 0.0, ch: 0, ci: 0 }, { r: 2.5, w: 0.11, a: 0.25, b: 0.75, ch: 0.07, ci: 0 }, { r: 4.2, w: 0.12, a: 0.8, b: 0.3, ch: 0.10, ci: 0 }, { r: 5.65, w: 0.11, a: 0.4, b: 0.6, ch: 0.07, ci: 0 }, { r: 6.95, w: 0.13, a: 0.1, b: 1.0, ch: 0.17, ci: 0.12 },
  { r: 8.3, w: 0.12, a: 0.55, b: 0.35, ch: 0.20, ci: 0 }, { r: 9.43, w: 0.13, a: 0.35, b: 0.6, ch: 0.27, ci: 0.12 }, { r: 11.55, w: 0.12, a: 0.5, b: 1.0, ch: 0.33, ci: 0.15 }, { r: 13.2, w: 0.06, a: 0.6, b: 0.2, ch: 0.05, ci: 0 },
];
const glf = (v) => { const s = String(+v.toFixed(5)); return s.includes('.') ? s : s + '.0'; };

const PLAN = /* glsl */ `
#define SPAN ${glf(SPAN)}
float segD(vec2 p, vec2 a, vec2 b){ vec2 q = p-a, d = b-a; return length(q - d*clamp(dot(q,d)/dot(d,d), 0.0, 1.0)); }
float spokes(vec2 P, float r, float n, float a0, float r0, float r1){ float s = 6.2831853/n, a = mod(atan(P.y,P.x)+a0, s) - 0.5*s; float q = clamp(r, r0, r1); return length(vec2(r*cos(a)-q, r*sin(a))); }
void plan(vec2 uv, out float dJ, out float H, out float wear, out float moss, out float tint, out float dI, out vec2 id){
  vec2 P = (uv-0.5)*SPAN; float r = length(P);
  float k = 0.0; ${RINGS.filter((q) => q.w > 0.1).map((q) => `k += step(${glf(q.r)}, r);`).join(' ')}   // which annulus we are in: slabs are cut by the rings
  vec2 w = vec2(gnoise(P*0.31+3.1), gnoise(P*0.31+41.7))*0.6 + vec2(gnoise(P*1.3+7.7), gnoise(P*1.3+19.3))*0.10, wf = vec2(gnoise(P*5.0+1.7), gnoise(P*5.0+9.1))*0.022;
  vec4 v = voronoi((P+w+wf)/2.45 + 64.0, vec2(4096.0), 0.92); id = fract(v.zw + k*vec2(0.379, 0.617)); vec2 id2 = hash22(id*4093.0 + k);
  dJ = v.y*2.45;
  vec4 c = voronoi((P + w*1.7 + wf*2.2)/1.15 + 211.0, vec2(4096.0), 1.0); float cm = step(0.42, id2.x)*smoothstep(-0.12, 0.12, gnoise(P*0.55+71.0)); // hairline cracks, only in some slabs and not all the way
  dJ = min(dJ, c.y*1.15 + 0.013 + (1.0-cm)*0.3);
  float start = exp(-dot(P-vec2(-3.6,15.2), P-vec2(-3.6,15.2))/26.0);                                                                               // the deepest, calmest water, where the hero starts
  float und = gnoise(P*0.42 + id*97.0)*0.0105 + gnoise(P*1.6 + id*53.0)*0.0035 + gnoise(P*0.11+5.0)*0.005;                                   // every slab has settled in its own way
  float lip = exp(-pow((dJ-0.055)/0.045, 2.0))*smoothstep(-0.12, 0.40, gnoise(P*0.8+23.0))*0.0155*(1.0-0.85*start);                                              // rims stand proud of the film here and there
  float chip = smoothstep(0.16, 0.0, dJ)*smoothstep(0.1, 0.5, gnoise(P*2.6+51.0))*0.016;
  H = (id2.y-0.5)*0.011 + smoothstep(0.86, 0.96, id2.y)*0.009 + und + lip - chip + 0.0092*smoothstep(9.3, 8.0, r) + 0.004*smoothstep(15.5, 18.0, r) - 0.010*start;
  wear = clamp(0.5 + 0.55*fbm(P*0.33+13.0, 5) + 0.2*gnoise(P*2.3), 0.0, 1.0);
  float mn = fbm(P*0.6+37.0, 4); moss = clamp(smoothstep(0.13, 0.01, dJ - 0.09*gnoise(P*3.1+3.0))*smoothstep(0.02, 0.30, mn + 0.16*smoothstep(11.0, 18.0, r)) , 0.0, 1.0);
  tint = clamp(id2.x*0.7 + 0.15 + 0.35*gnoise(P*0.23+77.0), 0.0, 1.0);
  // inlaid lines: spokes between some rings and a worn star in the middle
  dI = min(spokes(P, r, 6.0, 0.35, 4.6, 5.5), spokes(P, r, 8.0, 0.12, 7.4, 8.12)); dI = min(dI, spokes(P, r, 12.0, 0.05, 13.35, 16.2)); dI = min(dI, spokes(P, r, 24.0, 0.2, 9.95, 11.1));
  for(int i=0;i<6;i++){ float a = float(i)*1.0471976+0.2, b = a+2.0943951; dI = min(dI, segD(P, 2.3*vec2(cos(a),sin(a)), 2.3*vec2(cos(b),sin(b)))); }
}`;

const STONE = /* glsl */ `
void stone(vec2 uv, out vec3 a, out float h, out float r, out float o){
  float big = pfbm(uv*4.0, vec2(4.0), 5), mid = pfbm(uv*15.0+3.0, vec2(15.0), 5), fine = pfbm(uv*84.0, vec2(84.0), 3);
  float fl = pfbm(uv*5.0+31.0, vec2(5.0), 6) , flake = 0.5*smoothstep(0.02, 0.055, fl) + 0.5*smoothstep(-0.17, -0.13, fl);       // thin layers that have scaled off
  vec4 v = voronoi(uv*5.0 + 0.9*vec2(mid,big), vec2(5.0), 1.0); float crack = smoothstep(0.018, 0.0, v.y)*smoothstep(0.02, 0.3, pfbm(uv*4.0+17.0, vec2(4.0), 3));
  float pits = smoothstep(0.34, 0.62, pnoise(uv*56.0, vec2(56.0)))*0.6 + smoothstep(0.36, 0.64, pnoise(uv*120.0, vec2(120.0)))*0.4;
  h = 0.5 + 0.26*big + 0.14*mid + 0.045*fine + 0.13*(flake-0.5) - 0.28*crack - 0.13*pits;
  vec3 c = mix(vec3(0.128,0.112,0.090), vec3(0.355,0.306,0.240), smoothstep(-0.45, 0.5, big*0.8 + 0.6*mid + 0.25*(flake-0.5))); c = mix(c, vec3(0.285,0.198,0.125), smoothstep(0.08, 0.5, pfbm(uv*6.0+9.0, vec2(6.0), 4))*0.5); c = mix(c, vec3(0.170,0.172,0.092), smoothstep(0.1, 0.5, pfbm(uv*3.0+21.0, vec2(3.0), 5))*0.4);
  float speck = smoothstep(0.42, 0.6, pnoise(uv*70.0+7.0, vec2(70.0))); c = mix(c, vec3(0.46,0.42,0.36), speck*0.35);
  c *= (1.0 - 0.7*crack - 0.42*pits)*(0.92 + 0.45*fine); a = c; r = clamp(0.62 + 0.16*mid - 0.12*big + 0.14*pits, 0.3, 0.95); o = 1.0 - 0.6*crack - 0.4*pits;
}`;

// height of the ring relief in metres and the inlay mask at radius r
const RING = /* glsl */ `
float bump(float x, float c, float w, float s){ return smoothstep(w+s, w-s, abs(x-c)); }
void ring(float r, out float h, out float inlay, out float band){ h = 0.0; inlay = 0.0; band = 0.0; float x;
${RINGS.map((q) => { const l = Math.min(0.016, q.w * 0.35), lip = q.w - l;                       // band = 1 on the notched band, 0.5 on the lower step; inlay = 0.4 bare lip .. 1 full inlay
    const step = (s, c) => c > 0.02 ? `{ float c = bump(x, ${glf(s * (q.w + c / 2))}, ${glf(c / 2)}, 0.006), l = bump(x, ${glf(s * (q.w + c - 0.004))}, 0.011, 0.005); h = max(h, 0.0105*c + 0.0090*l); inlay = max(inlay, ${glf(0.4 + 0.3 * (s > 0 ? q.b : q.a))}*l); band = max(band, 0.5*c); }` : '';
    return `  x = r - ${glf(q.r)}; { float b = bump(x, 0.0, ${glf(q.w)}, 0.005), l0 = bump(x, -${glf(lip)}, ${glf(l)}, 0.004), l1 = bump(x, ${glf(lip)}, ${glf(l)}, 0.004); h = max(h, 0.0172*b + 0.0085*(l0+l1)); inlay = max(inlay, max(${glf(0.4 + 0.6 * q.a)}*l0, ${glf(0.4 + 0.6 * q.b)}*l1)); band = max(band, b);
    ${step(1, q.ch)}${step(-1, q.ci)} h -= 0.034*(bump(x, -${glf(q.w + q.ci + 0.017)}, 0.009, 0.006) + bump(x, ${glf(q.w + q.ch + 0.018)}, 0.011, 0.007)); }`; }).join('\n')} }`;
// carved notches need the same angle at both edges of a band, so they use the radius of the ring they belong to
export const RING_CENTRE = `float ringCentre(float r){ ${RINGS.slice(1).map((q, i) => `if(r < ${glf((q.r + RINGS[i].r) / 2 + (q.w + q.ci < 0.2 && RINGS[i].ch > 0.2 ? 0.12 : 0))}) return ${glf(RINGS[i].r)};`).join(' ')} return ${glf(RINGS.at(-1).r)}; }`;

export function bakeFloorMaps(ctx) {
  const R = ctx.renderer, N = 2048, out = {}, call = 'float dJ, H, wear, moss, tint, dI; vec2 id; plan(uv, dJ, H, wear, moss, tint, dI, id);';
  // x: distance to the nearest joint (0..0.25 m), y: height (-4..4 cm), z: wear, w: moss
  out.plan = bake(R, { size: N, repeat: false, aniso: 8, glsl: `${PLAN}\nvec4 texel(vec2 uv){ ${call} return vec4(dJ/0.25, H/0.08+0.5, wear, moss); }` });
  // xy: slopes of the settled slabs and joint bevels, z: tint, w: distance to the nearest inlaid line (0..0.25 m)
  out.planN = bake(R, { size: N, repeat: false, aniso: 8, uniforms: { uP: { value: out.plan } }, glsl: `${PLAN}\nuniform sampler2D uP; float hh(vec2 q){ vec4 t = textureLod(uP, q, 0.0); return (t.y-0.5)*0.08 - 0.03*smoothstep(0.05, 0.0, t.x*0.25); }
    vec4 texel(vec2 uv){ ${call} vec2 e = vec2(1.0/uSize.x, 0.0); vec2 g = vec2(hh(uv+e.xy)-hh(uv-e.xy), hh(uv+e.yx)-hh(uv-e.yx))/(2.0*SPAN*e.x); return vec4(clamp(g*1.0+0.5, 0.0, 1.0), tint, dI/0.25); }` });
  out.id = bake(R, { size: N, repeat: false, mips: false, aniso: 1, glsl: `${PLAN}\nvec4 texel(vec2 uv){ ${call} return vec4(id, tint, 1.0); }` }); out.id.minFilter = out.id.magFilter = THREE.NearestFilter;
  // x: height (-5..5 cm), y: inlay, z: band, w: slope
  out.ring = bake(R, { size: [4096, 1], repeat: false, aniso: 1, glsl: `${RING}\nvec4 texel(vec2 uv){ float r = uv.x*${glf(RMAX)}, h, i, b, h0, h1, q; float e = 0.004; ring(r, h, i, b); ring(r-e, h0, q, q); ring(r+e, h1, q, q); return vec4(h/0.1+0.5, i, b, clamp((h1-h0)/(2.0*e)*0.4+0.5, 0.0, 1.0)); }` });
  const S = 1024, hgt = bake(R, { size: S, float: true, mips: false, glsl: `${STONE}\nvec4 texel(vec2 uv){ vec3 a; float h, r, o; stone(uv, a, h, r, o); return vec4(h); }` });
  out.stoneA = bake(R, { size: S, srgb: true, aniso: 4, glsl: `${STONE}\nvec4 texel(vec2 uv){ vec3 a; float h, r, o; stone(uv, a, h, r, o); return vec4(max(a, 0.0), clamp(h, 0.0, 1.0)); }` });
  out.stoneB = bake(R, { size: S, aniso: 4, uniforms: { uH: { value: hgt } }, glsl: `${STONE}\nuniform sampler2D uH; float H(vec2 p){ return textureLod(uH, p, 0.0).r; }
    vec4 texel(vec2 uv){ vec3 a; float h, r, o; stone(uv, a, h, r, o); vec2 e = vec2(1.0/uSize.x, 0.0); vec2 g = vec2(H(uv+e.xy)-H(uv-e.xy), H(uv+e.yx)-H(uv-e.yx))*0.5*uSize.x; return vec4(clamp(g*0.022+0.5, 0.0, 1.0), r, o); }` }); // slope is stored for 1 cm of relief on a 3 m tile, times 6.6
  hgt.userData.renderTarget.dispose();
  // two independent sets of tiling waves: xy long, zw short. Stored as slopes with a standard deviation of about 1.
  out.ripple = bake(R, { size: 512, float: true, aniso: 8, glsl: `vec2 sea(vec2 uv, float k0, float k1, float seed){ vec2 s = vec2(0); float n = 0.0; for(int i=0;i<30;i++){ vec3 h = hash33(vec3(float(i), seed, 3.0)); float k = mix(k0, k1, h.x*h.x), a = h.y*6.2831853; vec2 K = floor(k*vec2(cos(a), sin(a))+0.5); s += K/k*cos(6.2831853*(dot(K, uv)+h.z)); n += 0.25; } return s/sqrt(n); }
    vec4 texel(vec2 uv){ return vec4(sea(uv, 2.0, 11.0, 1.0), sea(uv, 9.0, 34.0, 2.0)); }` });
  return out;
}
