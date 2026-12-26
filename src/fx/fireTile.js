// A small fluid simulation, run once while loading: a periodic sheet of burning gas that rises, rolls up and cools.
// Its frames are stacked in a 3D texture (x, y = the sheet, z = time; all three wrap without a seam), so every flame that samples it
// has real curls, thin bright fronts and dark gaps instead of cloudy noise.  R = heat, G = soot.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';

const HEAD = /* glsl */ `precision highp float; precision highp sampler2D; varying vec2 vUv; uniform sampler2D tV, tS, tP; uniform vec2 px; uniform float uT; vec2 V(vec2 p){ return textureLod(tV, p, 0.0).xy; }`;
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const back = 'vec2 v0 = V(vUv), b = vUv - V(vUv - 0.5*v0*px)*px;';   // where the gas in this cell came from

// self-advection, buoyancy, a slow stirring wind and vorticity confinement (keeps the small curls alive)
const VEL = `${HEAD}\n${NOISE}
float w(vec2 p){ return 0.5*((V(p+vec2(px.x,0.0)).y - V(p-vec2(px.x,0.0)).y) - (V(p+vec2(0.0,px.y)).x - V(p-vec2(0.0,px.y)).x)); }
float psi(vec2 p){ return pnoise(vec2(p*3.0 + vec2(0.0, uT*0.004)), vec2(3.0)) + 0.5*pnoise(vec2(p*5.0 - vec2(uT*0.006, 0.0)), vec2(5.0)); }
void main(){ ${back} vec2 v = V(b); vec4 s = textureLod(tS, vUv, 0.0); float m = textureLod(tS, vUv, 9.0).r;
  float c = w(vUv); vec2 g = vec2(abs(w(vUv+vec2(px.x,0.0))) - abs(w(vUv-vec2(px.x,0.0))), abs(w(vUv+vec2(0.0,px.y))) - abs(w(vUv-vec2(0.0,px.y)))); g /= length(g) + 1e-3;
  v += 0.22*vec2(g.y, -g.x)*c; v.y += 0.12*(s.r - m); float e = 0.01; v += 0.010*vec2(psi(vUv+vec2(0.0,e)) - psi(vUv-vec2(0.0,e)), psi(vUv-vec2(e,0.0)) - psi(vUv+vec2(e,0.0)))/(2.0*e)*0.4;
  vec2 mean = textureLod(tV, vUv, 9.0).xy; v -= mean*0.5; gl_FragColor = vec4(v*0.994, 0.0, 1.0); }`;
const DIV = `${HEAD} void main(){ gl_FragColor = vec4(0.5*(V(vUv+vec2(px.x,0.0)).x - V(vUv-vec2(px.x,0.0)).x + V(vUv+vec2(0.0,px.y)).y - V(vUv-vec2(0.0,px.y)).y), 0.0, 0.0, 1.0); }`;
const JAC = `${HEAD} uniform sampler2D tD; float P(vec2 p){ return textureLod(tP, p, 0.0).r; }
void main(){ gl_FragColor = vec4(0.25*(P(vUv+vec2(px.x,0.0)) + P(vUv-vec2(px.x,0.0)) + P(vUv+vec2(0.0,px.y)) + P(vUv-vec2(0.0,px.y)) - textureLod(tD, vUv, 0.0).r), 0.0, 0.0, 1.0); }`;
const PRJ = `${HEAD} float P(vec2 p){ return textureLod(tP, p, 0.0).r; }
void main(){ gl_FragColor = vec4(V(vUv) - 0.5*vec2(P(vUv+vec2(px.x,0.0)) - P(vUv-vec2(px.x,0.0)), P(vUv+vec2(0.0,px.y)) - P(vUv-vec2(0.0,px.y))), 0.0, 1.0); }`;
// heat and soot ride along; small pockets of fuel keep lighting up at random places
const SCA = `${HEAD}\n${NOISE}
void main(){ ${back} vec4 s = textureLod(tS, b, 0.0); float src = 0.0;
  for(int i=0;i<20;i++){ float f = uT/56.0 + float(i)/20.0, k = floor(f), a = fract(f); vec3 h = hash33(vec3(float(i), k, 5.0)); vec2 d = vUv - h.xy; d -= floor(d + 0.5); d.y *= 1.6; float r = mix(0.045, 0.125, h.z);
    float n = pnoise(vUv*16.0 + float(i)*3.1, vec2(16.0))*0.35; src += smoothstep(1.0, 0.35, length(d)/r + n)*sin(3.14159*a); }
  float T = s.r; T = max(0.0, T*0.990 - 0.0022); T += (1.0 - T)*min(1.0, src)*0.15; float soot = s.g*0.985 + 0.03*T*(1.0-T)*4.0*0.35; gl_FragColor = vec4(T, min(soot, 1.5), 0.0, 1.0); }`;
const OUT = `${HEAD} uniform float uK; void main(){ vec4 s = textureLod(tS, vUv, 0.0); gl_FragColor = vec4(s.r, s.g*0.8, 0.0, 1.0)*uK; }`;

/** Returns a THREE.Data3DTexture-like render-target texture of n x n x frames. */
export function bakeFireTile(renderer, { n = 128, sim = 192, frames = 192, blend = 32, sub = 1, warm = 150, iterations = 14 } = {}) {
  const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const mesh = new THREE.Mesh(tri), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); mesh.frustumCulled = false; const px = new THREE.Vector2(1 / sim, 1 / sim), uT = { value: 0 }, uK = { value: 1 };
  const RT = (mips) => new THREE.WebGLRenderTarget(sim, sim, { type: THREE.HalfFloatType, depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, magFilter: THREE.LinearFilter, minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, generateMipmaps: mips });
  const pair = (mips) => { const p = { a: RT(mips), b: RT(mips), swap() { [p.a, p.b] = [p.b, p.a]; } }; return p; }, v = pair(true), s = pair(true), p = pair(false), d = RT(false);
  const M = (fragmentShader, extra) => new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, depthTest: false, depthWrite: false, uniforms: { tV: { value: null }, tS: { value: null }, tP: { value: null }, tD: { value: null }, px: { value: px }, uT, uK }, ...extra });
  const m = { vel: M(VEL), div: M(DIV), jac: M(JAC), prj: M(PRJ), sca: M(SCA), out: M(OUT, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }) };
  const out = new THREE.WebGL3DRenderTarget(n, n, frames, { type: THREE.UnsignedByteType, format: THREE.RGFormat, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }); out.texture.wrapR = THREE.RepeatWrapping;
  const prev = renderer.getRenderTarget(), ac = renderer.autoClear; renderer.autoClear = false;
  const run = (mat, target, layer = 0) => { mesh.material = mat; renderer.setRenderTarget(target, layer); renderer.render(mesh, cam); };
  renderer.setClearColor(0, 0); for (const t of [v.a, v.b, s.a, s.b, p.a, p.b]) { renderer.setRenderTarget(t); renderer.clear(true, false, false); } for (let z = 0; z < frames; z++) { renderer.setRenderTarget(out, z); renderer.clear(true, false, false); }
  const step = () => {
    uT.value++; for (const k of ['vel', 'div', 'prj', 'sca']) { m[k].uniforms.tV.value = v.a.texture; m[k].uniforms.tS.value = s.a.texture; }
    run(m.vel, v.b); v.swap(); m.div.uniforms.tV.value = v.a.texture; run(m.div, d); m.jac.uniforms.tD.value = d.texture;
    for (let i = 0; i < iterations; i++) { m.jac.uniforms.tP.value = p.a.texture; run(m.jac, p.b); p.swap(); }
    m.prj.uniforms.tV.value = v.a.texture; m.prj.uniforms.tP.value = p.a.texture; run(m.prj, v.b); v.swap(); m.sca.uniforms.tV.value = v.a.texture; run(m.sca, s.b); s.swap();
  };
  for (let i = 0; i < warm; i++) step();
  // the last frames fade into the first ones, so time loops as well
  for (let i = 0; i < frames + blend; i++) { const k = i < blend ? i / blend : i >= frames ? 1 - (i - frames) / blend : 1; for (let j = 0; j < sub; j++) step(); m.out.uniforms.tS.value = s.a.texture; uK.value = k; if (i === frames + blend - 1) out.texture.generateMipmaps = true; run(m.out, out, i % frames); }
  renderer.setRenderTarget(prev); renderer.autoClear = ac; for (const t of [v.a, v.b, s.a, s.b, p.a, p.b, d]) t.dispose(); for (const k in m) m[k].dispose(); tri.dispose();
  return out.texture;
}
