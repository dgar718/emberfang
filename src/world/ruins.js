// Ruins: carved pillars with gold inlay, rubble along the rim, the north-east cliff with its waterfall, and the old tree on top.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { matSet, worldMaterial } from './materials.js';
import { sculpt, toGeometry } from '../lib/sculpt.js';
import { CLIFF_Z } from './ruinsSdf.js';
import { cull } from './ruinsShapes.js';
import { createFalls } from './ruinsFalls.js';
import { crowns, dressCliff, dressPillars } from './ruinsPlants.js';
import { mergeGeometries } from '../lib/util.js';

// ---- stone blocks: every block carries its own rotation (bq) and seed, so the shared texture turns and shifts with it
const BLOCK = {
  vertHead: 'attribute vec4 bq, gly; varying vec3 vBP, vBN; varying vec4 vGly, vBQ; vec3 qinv(vec4 q, vec3 v){ vec3 t = 2.0*cross(-q.xyz, v); return v + q.w*t + cross(-q.xyz, t); }',
  vert: 'vBQ = bq; vGly = gly; vBP = qinv(bq, transformed) + fract(gly.w*vec3(71.3, 37.1, 53.7))*9.0; vBN = qinv(bq, objectNormal);',
  fragHead: `varying vec3 vBP, vBN; varying vec4 vGly, vBQ; uniform float uGold, uMossK, uFoot; uniform vec3 uSunDir; float gGold = 0.0;
#define vTP vBP
#define vTN vBN
// one sample on the plane the face lies in (a third of the cost of a triplanar one). Explicit gradients: no seam where the plane changes. b: blur
#define ONE(t, s, b) textureGrad(t, q0*(s), qx*(s)*(b), qy*(s)*(b))
vec3 qrot(vec4 q, vec3 v){ vec3 t = 2.0*cross(q.xyz, v); return v + q.w*t + cross(q.xyz, t); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 d = b-a, q = p-a; return length(q - d*clamp(dot(q,d)/dot(d,d), 0.0, 1.0)); }
float arc(vec2 p, float r, float mid, float half_){ float a = atan(p.y, p.x) - mid; a = mod(a + 3.14159265, 6.2831853) - 3.14159265; if(abs(a) < half_) return abs(length(p) - r); float e = mid + sign(a)*half_; return length(p - r*vec2(cos(e), sin(e))); }
// distance to the inlaid lines minus their half width, metres. 1: two open arcs with a bracket above, 2: double ring on a stem
float glyph(vec2 p, float kind){
  if(kind < 1.5){ float d = min(arc(p, 1.16, 3.14159, 1.24) - 0.043, arc(p - vec2(-0.02, 0.02), 0.56, 3.14159, 1.14) - 0.036); d = min(d, seg(p, vec2(-0.98, 1.52), vec2(-0.2, 1.5)) - 0.022); d = min(d, seg(p, vec2(-0.21, 1.5), vec2(-0.22, 1.3)) - 0.03); d = min(d, seg(p, vec2(-0.62, 0.62), vec2(-0.5, 0.52)) - 0.014); return min(d, seg(p, vec2(-0.42, -1.72), vec2(-0.4, -1.5)) - 0.02); }
  // the outer ring is open on the right, the inner one leans against it at the bottom right
  float d = min(arc(p, 0.66, 2.36, 1.8) - 0.029, arc(p - vec2(0.11, -0.1), 0.5, -0.5, 1.5) - 0.027); d = min(d, arc(p - vec2(0.11, -0.1), 0.5, 2.6, 1.7) - 0.017); d = min(d, arc(p - vec2(0.11, -0.1), 0.3, -0.75, 0.5) - 0.012); d = min(d, seg(p, vec2(0.09, -0.94), vec2(0.06, -2.05)) - 0.031); d = min(d, seg(p, vec2(0.12, 0.74), vec2(0.12, 0.9)) - 0.02);
  d = min(d, min(seg(p, vec2(-0.16, 1.34), vec2(0.2, 1.45)), seg(p, vec2(0.2, 1.45), vec2(0.53, 1.36))) - 0.022); return min(d, seg(p, vec2(-0.02, -0.78), vec2(0.18, -0.78)) - 0.014); }
vec4 h4(vec2 p){ return fract(sin(vec4(dot(p, vec2(12.99, 78.2)), dot(p, vec2(39.4, 11.1)), dot(p, vec2(73.1, 52.2)), dot(p, vec2(27.6, 57.5))))*4375.5); }`,
  albedo: `
 float kind = floor(vGly.z + 0.001), edge = fract(vGly.z + 0.001)/0.9;
 { // calmer than the baked stone: dressed faces made of slightly tilted panels with faint fitting lines, pale chips, damp sheen, and moss of our own
   vec3 w = wW, dX = dFdx(vBP), dY = dFdy(vBP); bool pY = w.y > 0.6, pX = !pY && w.x > w.z; vec2 q0 = pY ? vBP.xz : pX ? vBP.zy : vBP.xy, qx = pY ? dX.xz : pX ? dX.zy : dX.xy, qy = pY ? dY.xz : pX ? dY.zy : dY.xy;
   float n = ONE(tO, 0.33, 2.0).g, big = ONE(tA, 0.07, 4.0).g*5.0, fine = ONE(tO, 1.7, 1.0).r, grit = ONE(tA, 1.9, 1.0).g*5.5; vec3 soft = ONE(tA, uScale, 9.0).rgb;
   wAlb = mix(tri(tA, wP, w).rgb, soft, 0.5)*uTint*vTint*mix(0.46, 1.34, clamp(big*1.15 - 0.08, 0.0, 1.0))*mix(0.62, 1.0, smoothstep(0.35, 0.95, vAO))*mix(0.86, 1.12, clamp(grit - 0.4, 0.0, 1.0)); wAO = mix(wAO, 1.0, 0.3); wRough = mix(0.33, 0.78, smoothstep(0.70, 0.89, n));
   vec2 bn = (ONE(tNm, 1.9, 1.0).xy*2.0 - 1.0)*(0.35 + 0.8*smoothstep(0.8, 1.3, big)); wTN2 = normalize(wTN + (wTN2 - wTN)*0.7 + (pY ? vec3(bn.x, 0.0, bn.y) : pX ? vec3(0.0, bn.y, bn.x) : vec3(bn, 0.0)));
   vec2 q = q0, dq = abs(qx) + abs(qy); float px = min(max(dq.x, dq.y), 0.2), wob = (n - 0.8)*0.20 + (fine - 0.9)*0.05;
   q.y += 0.12*sin(q.y*2.7 + vGly.w*40.0) + wob; float row = floor(q.y/0.68), hr = fract(sin(row*91.7 + floor(vGly.w*61.0)*3.1)*437.5), sx = mix(0.5, 1.5, hr); q.x += hr*5.0 + wob; vec2 cell = vec2(floor(q.x/sx), row), f = fract(vec2(q.x/sx, q.y/0.68)); vec4 h = h4(cell + floor(vGly.w*97.0)); vec2 e = min(f, 1.0 - f)*vec2(sx, 0.68); float d = min(e.x, e.y);
   float ln = smoothstep(0.011 + px, 0.0, d)*min(1.0, 0.011/(px + 0.004))*smoothstep(0.45, 1.05, big + 0.6*(h.y - 0.5) + 0.45*(grit - 0.9)); wAlb *= (1.0 - 0.58*ln)*mix(0.70, 1.18, h.z); wAO *= 1.0 - 0.3*ln;
   vec2 tl = (h.xw - 0.5)*0.11; wTN2 = normalize(wTN2 + (pY ? vec3(tl.x, 0.0, tl.y) : pX ? vec3(0.0, tl.y, tl.x) : vec3(tl, 0.0)));
   float chip = smoothstep(0.05, 0.0, d)*smoothstep(0.95, 1.4, grit + 0.4*h.x), ew = edge*smoothstep(0.55, 1.15, grit*0.5 + n*0.45); wAlb = mix(wAlb, wAlb*1.9 + 0.06, clamp(ew + chip*0.9, 0.0, 1.0)); wRough -= 0.3*chip; wTN2 = normalize(wTN2 + chip*(h.wyx - 0.5)*0.9);
   // flakes: wet facets that throw the low sun back into the arena. Only from afar, where the mip levels have averaged the real relief away
   float fa = vGly.w*41.0, c0 = cos(fa), s0 = sin(fa); vec2 fq = mat2(c0, s0, -s0, c0)*(q + (fine - 0.9)*0.09)*vec2(5.0, 12.5), fc = abs(fract(fq) - 0.5); vec4 fh = h4(floor(fq) + floor(vGly.w*53.0)); float fl = step(0.80, fh.w)*smoothstep(0.03, 0.10, 0.40 - length(fc*vec2(0.8, 1.0)) - 0.16*fh.x + (fine - 0.88)*1.1 + (n - 0.78)*0.9)*smoothstep(0.50, 0.85, big + 0.5*edge)*smoothstep(14.0, 25.0, distance(vWP, cameraPosition))*smoothstep(-0.25, 0.1, dot(wNg, uSunDir));
   wTN2 = normalize(wTN2 + fl*(qrot(vec4(-vBQ.xyz, vBQ.w), uSunDir)*mix(0.2, 1.3, fh.y) + (fh.xyz - 0.5)*0.9)); wRough = mix(wRough, 0.3, fl); wAlb *= 1.0 + 0.25*fl;
   // damp foot, moss on ledges and near the water
   float wv = smoothstep(1.2, 0.0, vWP.y - 0.6*(n - 0.6)); wAlb *= 1.0 - 0.5*wv; wRough = mix(wRough, 0.2, wv*0.8);
   float up = smoothstep(0.35, 0.85, wNg.y), hv = wO.r, mn = ONE(tMA, 0.11, 1.0).g*6.0, run = ONE(tMA, vec2(0.35, 0.12), 1.0).g*6.0; float mk = up*uMossK*1.45*smoothstep(0.35, 0.95, grit*0.6 + mn*0.5) + smoothstep(uFoot, 0.0, vWP.y)*0.55 + smoothstep(0.72, 1.05, run)*0.24*uMossK + (1.0 - vAO)*0.35*uMossK; mk = smoothstep(0.35, 0.72, mk*smoothstep(0.15, 0.75, mn + 0.35*up + (1.0 - hv)*0.5));
   if(mk > 0.004){ vec3 mc = ONE(tMA, 0.62, 1.0).rgb*vec3(1.12, 1.0, 0.74); vec2 mb = (ONE(tMN, 0.62, 1.0).xy*2.0 - 1.0)*1.3; wAlb = mix(wAlb, mc, mk); wRough = mix(wRough, 0.95, mk); wTN2 = normalize(mix(wTN2, wTN + (pY ? vec3(mb.x, 0.0, mb.y) : pX ? vec3(0.0, mb.y, mb.x) : vec3(mb, 0.0)), mk)); } }
 float sk = smoothstep(-0.75, 0.35, dot(wNg.xz, vec2(0.555, -0.832))); wAO *= mix(0.36, 1.0, sk); wAlb *= mix(vec3(0.90, 1.0, 1.17), vec3(1.0), sk); // the open sky lies on the side of the sun; the other sides are dim and cool
 wN = wTN + qrot(vBQ, wTN2 - wTN); // bump from stone space to world space
 if(kind > 0.5 && vBN.z > 0.55){
   vec2 p = vGly.xy + (texture2D(tNm, vBP.xy*0.7).xy - 0.5)*0.035; float d = glyph(p, kind), e = 0.012; vec2 g = vec2(glyph(p + vec2(e, 0.0), kind), glyph(p + vec2(0.0, e), kind)) - d; g /= max(length(g), 1e-4);
   float px = fwidth(vGly.x) + fwidth(vGly.y); float worn = smoothstep(0.30, 0.52, tri(tA, vBP*0.9, wW).g*1.2 + wO.r*0.45); gGold = smoothstep(px*0.6, -px*0.6, d)*mix(0.35, 1.0, worn);
   float rim = smoothstep(0.045, 0.0, abs(d - 0.02)); wAlb *= mix(1.0, 0.42, rim*(1.0 - gGold)); wAO *= mix(1.0, 0.6, rim*(1.0 - gGold)); vec3 gw = qrot(vBQ, vec3(g, 0.0)); wN += gw*rim*0.75 - gw*gGold*0.35;
   wAlb = mix(wAlb, vec3(0.95, 0.60, 0.20)*(0.65 + 0.5*wO.r), gGold); wRough = mix(wRough, 0.34, gGold); }`,
  emissive: 'metalnessFactor = mix(metalnessFactor, 0.9, gGold); totalEmissiveRadiance += gGold*vec3(1.0, 0.54, 0.13)*uGold*mix(0.6, 1.25, wO.r*wO.r);',
};

/** Run block jobs in a few workers of our own; each returns one merged mesh. */
function stones(jobs) {
  return Promise.all(jobs.map((job) => new Promise((ok, no) => { const w = new Worker(new URL('./ruinsWorker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data }) => { w.terminate(); data.error ? no(new Error('ruins: ' + data.error)) : ok(toGeometry(data.r)); }; w.onerror = (e) => { w.terminate(); no(new Error('ruins worker: ' + (e.message || 'a part of the game did not arrive'))); }; w.postMessage({ id: 0, job }); })));
}

/** Drop what cannot be seen from the arena. */
const hide = (g) => { g.setIndex(new THREE.BufferAttribute(cull(g.attributes.position.array, g.attributes.normal.array, g.index.array), 1)); return g; };

export async function createRuins(ctx) {
  const group = new THREE.Group(); ctx.scene.add(group);
  const P = LAYOUT.pillars, by = (...ids) => P.filter((p) => ids.includes(p.id)), rub = LAYOUT.rubble.map((r, i) => [...r, i]);
  const M = matSet(ctx, 'moss'), stone = worldMaterial(ctx, { set: 'stone', scale: 0.42, moss: 0, wet: 0, tint: 0xf6f4ef, vao: true, vcolor: true, bump: 1.0, extra: { ...BLOCK, uniforms: { uGold: { value: 1.15 }, uMossK: { value: 0.7 }, uFoot: { value: 0.9 }, uSunDir: ctx.uniforms.uSunDir, tMA: { value: M.map }, tMN: { value: M.normalMap } } } });
  const rock = worldMaterial(ctx, { set: 'rock', scale: 0.21, tint: 0xd8dde2, moss: 0.6, mossY: 0.9, wet: 0.8, vao: true, bump: 1.3 }), bark = worldMaterial(ctx, { set: 'bark', scale: 0.4, moss: 0.35, wet: 0, vao: true, tint: 0x9a948c });
  const SDF = new URL('./ruinsSdf.js', import.meta.url), cuts = [CLIFF_Z[0] + 1, -31, -23.6, -15, -4, 5, CLIFF_Z[1] - 1], snap = (z, cell) => Math.floor(z / cell) * cell;
  const cliffs = Promise.all(cuts.slice(1).map((z, i) => { const cell = i > 0 && i < 4 ? 0.29 : 0.36; return sculpt(SDF, 'cliff', { z0: snap(cuts[i], cell) - cell, z1: snap(z, cell) + cell, cell }); })), trunk = sculpt(SDF, 'tree', { cell: 0.2 });
  // neighbours on the map share a mesh, so whole groups can be culled
  const geos = await stones([{ pillars: by('P1', 'P2', 'P6') }, { pillars: by('P3', 'P4'), rubble: rub.slice(5, 8) }, { pillars: by('P5', 'P8'), rubble: [...rub.slice(2, 5), rub[8]] }, { pillars: by('P7', 'P9', 'P10', 'P11') }, { rubble: [...rub.slice(0, 2), ...rub.slice(9)] }, { pool: true }]), rocks = geos.pop();
  for (const g of geos) { g.computeBoundingSphere(); const m = new THREE.Mesh(g, stone); m.name = 'ruin stones'; ctx.castStatic(m); if (g === geos[0]) m.receiveShadow = false; group.add(m); } // P1 and P2 stand in full sun in the clip; the limb of the giant tree would put their signs in the shade
  const walls = await cliffs; for (const k of ['color', 'bq', 'gly']) rocks.deleteAttribute(k); walls[2] = mergeGeometries([walls[2], rocks]); for (const g of walls) { hide(g); g.computeBoundingSphere(); const m = new THREE.Mesh(g, rock); m.name = 'cliff'; ctx.castStatic(m); group.add(m); }
  { const c = crowns(ctx), m = new THREE.Mesh(hide(mergeGeometries([await trunk, c.wood])), bark); m.name = 'cliff tree wood'; ctx.castStatic(m); ctx.castStatic(c.leaves); group.add(m, c.leaves); }
  group.add(dressCliff(ctx, walls), dressPillars(ctx));
  const falls = createFalls(ctx);
  return { group, stone, rock, bark, falls, update(dt) { falls.update(dt); } };
}
