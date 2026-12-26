// A burst of water, simulated once at load time on the GPU: some fifteen thousand blobs thrown up from one point, painted at eight moments of
// their flight. Every cell is normalised to the reach of the burst, so between two moments the water hardly moves, it only thins out and tears.
// Columns: time. Rows 0 and 1: froth with fingers (the splash of a foot). Rows 2 and 3: a fan of fine spray (a piece of the landing's wall).
import * as THREE from 'three';
import { rng } from '../lib/util.js';
import { bake } from '../lib/texgen.js';

export const COLS = 8, ROWS = 4; const CELL = 256;

const VERT = /* glsl */ `
attribute vec4 iP, iQ, iJ; attribute float iX; // iP: launch velocity x, y, blob radius, length/width | iQ: brightness, life, weight, angle | iJ: jitter x, y, row, 1 for a round drop | iX: where its jet leaves the water
uniform float uT; uniform vec4 uWave[6]; varying vec2 vP, vC; varying vec4 vK;
void main(){
  float fall = 0.34*pow(uT, 1.6), turb = 0.022 + 0.075*uT, fine = step(1.5, iJ.z), grow = mix(mix(1.75, 1.0, smoothstep(0.0, 0.42, pow(uT, 0.8))), 0.7, smoothstep(0.42, 1.0, uT));
  vec2 d = vec2(0.0); for(int i = 0; i < 6; i++) d += vec2(sin(uWave[i].x + iJ.z*2.1 + iP.y*uWave[i].y), sin(uWave[i].z + iJ.z*1.3 + iP.x*uWave[i].w));
  vec2 c = vec2(iX + iP.x*mix(0.98, 0.92, fine) + turb*(0.32*d.x + 0.28*iJ.x), (iP.y - fall)/(1.0 - fall)*0.92 + turb*(0.2*d.y + 0.28*iJ.y));
  float drop = iJ.w, r = iP.z*(drop > 0.5 ? 0.7 + 0.35*grow : grow), w = iQ.z*(1.0 - smoothstep(iQ.y*0.6, iQ.y, uT))*smoothstep(-0.03, 0.05, c.y); float px = 2.0/${CELL}.0; vec2 s = drop > 0.5 ? vec2(max(r, px*0.8) + px) : max(vec2(r*mix(1.0, 1.5, fine), r*iP.w), vec2(px*0.6))*2.4;
  vP = position.xy*(drop > 0.5 ? s/px : vec2(2.4)); float sa = sin(iQ.w), ca = cos(iQ.w); vec2 q = position.xy*s; q = vec2(q.x*ca + q.y*sa, q.y*ca - q.x*sa); vec2 at = vec2(c.x*0.5 + 0.5, c.y*0.93 + 0.035) + q*vec2(0.5, 0.5); vC = at; vK = vec4(w, iQ.x, drop, max(r, px*0.8)/px);
  gl_Position = w < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4((vec2(floor(uT*${COLS - 1}.0 + 0.5), iJ.z) + at)/vec2(${COLS}.0, ${ROWS}.0)*2.0 - 1.0, 0.0, 1.0); }`;
const FRAG = /* glsl */ `precision highp float; varying vec2 vP, vC; varying vec4 vK; void main(){ if(min(min(vC.x, vC.y), min(1.0 - vC.x, 1.0 - vC.y)) < 0.006) discard; if(vK.z > 0.5){ gl_FragColor = vec4(0.0, vK.x*clamp(vK.w - length(vP) + 0.5, 0.0, 1.0), 0.0, 0.0); return; } float g = vK.x*exp(-0.5*dot(vP, vP)); gl_FragColor = vec4(g, 0.0, g*vK.y, 0.0); }`;

/** R: density (cut it at a level to get clumps with crisp edges), G: small round drops, B: the same water blurred, A: brightness of the clump, 0.5 is neutral. */
export function splashAtlas(renderer) {
  const P = [], Q = [], J = [], X = [], T = (o, ...v) => o.push(...v); let x0 = 0;
  for (let row = 0; row < ROWS; row++) {
    const fine = row > 1, r = rng(31 + row * 17), ex = (s) => Math.exp(s * r.gauss());
    const blob = (th, s, rad, len, k) => { T(P, Math.sin(th) * s, Math.cos(th) * s, rad, len); T(Q, r(), 0.6 + 0.45 * Math.min(1, s * 1.6) + 0.6 * r(), k, th); T(J, r.gauss(), r.gauss(), row, 0); X.push(x0); };
    const drop = (th, s, rad, w) => { T(P, Math.sin(th) * s, Math.cos(th) * s, rad, 1); T(Q, 0.5, 0.6 + 0.9 * r(), w, 0); T(J, r.gauss(), r.gauss(), row, 1); X.push(x0); };
    const jets = fine ? 38 : 9;
    for (let j = 0; j < jets; j++) {
      let f = ((j + 0.5 + 0.8 * (r() - 0.5)) / jets) * 2 - 1; if (!fine) f = Math.sign(f) * Math.abs(f) ** 0.75; const th0 = f * (fine ? 0.62 : 1.0), reach = fine ? (0.7 + 0.3 * Math.cos(f * 1.5)) * (0.66 + 0.34 * r()) : (0.62 + 0.38 * Math.abs(f) ** 0.8) * (0.34 + 0.66 * r() ** 0.8), a = r() * 6.3, wob = fine ? 0.05 : 0.3, n = fine ? 60 : 26; x0 = fine ? f * 0.42 + 0.05 * r.gauss() : 0;
      for (let i = 0; i < n; i++) { // the jet itself: a string of clumps that gets thinner and more broken towards the tip
        const u = (i + r()) / n, s = reach * u ** 0.85, th = th0 + wob * Math.sin(a + u * 5) * u + (fine ? 0.045 : 0.05) * r.gauss();
        if (fine) { blob(th, s, 0.007 * (1.5 - 0.8 * u) * ex(0.4), 4.2, 0.4 * (1.15 - 0.5 * u)); if (i % 3 === 0) blob(th + 0.05 * r.gauss(), s * 0.85, 0.017 * (1.3 - 0.5 * u), 3, 0.14); continue; }
        blob(th, s, 0.026 * (1.15 - 0.6 * u) * ex(0.35), 1.2, 0.55); for (let m = 0; m < 5; m++) blob(th + 0.09 * r.gauss(), s * (1 + 0.07 * r.gauss()), 0.0125 * ex(0.35), 1.25, 0.5); for (let m = 0; m < 8; m++) blob(th + 0.14 * r.gauss(), s * (1 + 0.12 * r.gauss()), 0.0064 * ex(0.35), 1.3, 0.6);
      }
      for (let i = 0; i < (fine ? 26 : 40); i++) drop(th0 + (fine ? 0.09 : 0.26) * r.gauss(), reach * (0.35 + 0.8 * r()), (fine ? 0.005 : 0.008) * ex(0.42), 0.45 + 0.55 * r());
    }
    for (let i = 0; i < (fine ? 700 : 320); i++) { const f = r() * 2 - 1; x0 = fine ? f * 0.45 : 0; blob(f * (fine ? 0.6 : 1.12), (fine ? 0.74 * (1 - 0.25 * f * f) : 0.6 * (0.6 + 0.4 * Math.abs(f))) * r() ** 0.6, (fine ? 0.010 : 0.015) * ex(0.45), fine ? 3 : 1.2, fine ? 0.34 : 0.42); }
  }
  const n = P.length / 4, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = n;
  g.setAttribute('iP', new THREE.InstancedBufferAttribute(new Float32Array(P), 4)); g.setAttribute('iQ', new THREE.InstancedBufferAttribute(new Float32Array(Q), 4)); g.setAttribute('iJ', new THREE.InstancedBufferAttribute(new Float32Array(J), 4)); g.setAttribute('iX', new THREE.InstancedBufferAttribute(new Float32Array(X), 1));
  const w = rng(5), m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { uT: { value: 0 }, uWave: { value: Array.from({ length: 6 }, () => new THREE.Vector4(w() * 6.3, 3 + w() * 9, w() * 6.3, 3 + w() * 9)) } }, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; const cam = new THREE.Camera(), rt = new THREE.WebGLRenderTarget(CELL * COLS, CELL * ROWS, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const prev = renderer.getRenderTarget(), auto = renderer.autoClear, col = renderer.getClearColor(new THREE.Color()), al = renderer.getClearAlpha(); renderer.autoClear = false; renderer.setRenderTarget(rt); renderer.setClearColor(0, 0); renderer.clear();
  for (let i = 0; i < COLS; i++) { m.uniforms.uT.value = i / (COLS - 1); renderer.render(mesh, cam); } renderer.setRenderTarget(prev); renderer.autoClear = auto; renderer.setClearColor(col, al);
  const out = bake(renderer, { size: [CELL * COLS, CELL * ROWS], aniso: 2, repeat: false, uniforms: { uD: { value: rt.texture } }, glsl: /* glsl */ `uniform sampler2D uD;
    vec4 texel(vec2 uv){ vec4 d = textureLod(uD, uv, 0.0); float s = 0.0, k = 0.0; for(int j = -2; j <= 2; j++) for(int i = -2; i <= 2; i++){ vec2 o = vec2(i, j); float g = exp(-0.35*dot(o, o)); s += g*(1.0 - exp(-0.8*textureLod(uD, uv + o*5.0/uSize, 2.0).r)); k += g; }
      return vec4(1.0 - exp(-d.r*0.62), min(d.g, 1.0), min(s/k*1.15, 1.0), d.r > 1e-3 ? d.b/d.r : 0.5); }` });
  rt.dispose(); g.dispose(); m.dispose(); return out;
}
