// Marching the funnel and the fog bank is the costly part, and both are soft. So they are drawn into a buffer of at most 720 lines and
// laid over the frame with a depth-aware upsample that keeps the outline of the hero sharp. From close by the smoke fills the frame but its
// streaks are large, so only a part of the buffer is used. The mirrored view for the wet floor gets a buffer of its own at half its size.
import * as THREE from 'three';
import { smooth } from '../lib/util.js';

const LINES = 720;
const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; uniform sampler2D tLow, uDepthTex; uniform vec2 uResolution, uLow; uniform float uFar, uIsReflection;
void main(){
  vec2 uv = gl_FragCoord.xy/uResolution, st = uv*uLow - 0.5, b = floor(st), f = st - b; float z = min(texture2D(uDepthTex, uv).r, uFar), w = 0.0; vec4 s = vec4(0.0);
  for(int i=0;i<4;i++){ vec2 o = vec2(float(i&1), float(i>>1)), q = (b + o + 0.5)/uLow, k = mix(1.0 - f, f, o); float zi = min(texture2D(uDepthTex, q).r, uFar), g = (k.x*k.y + 0.003)/(0.03 + abs(zi - z)/(0.3 + 0.04*z)); s += texelFetch(tLow, ivec2(clamp(b + o, vec2(0.0), uLow - 1.0)), 0)*g; w += g; }
  s /= w; if(s.a < 0.004) discard; gl_FragColor = s*(1.0 - 0.32*uIsReflection); }`; // weaker in the water, as in the clip

/** meshes: the marched volumes. res: the resolution uniform they read. Returns the overlay mesh (in ctx.fx) that draws them. */
export function createPass(ctx, meshes, res) {
  const U = ctx.uniforms, scene = new THREE.Scene(), target = () => new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }), view = target(), mirror = target();
  const u = { tLow: { value: view.texture }, uDepthTex: U.uDepthTex, uResolution: U.uResolution, uLow: { value: res }, uFar: { value: 30 }, uIsReflection: U.uIsReflection }, clear = new THREE.Color(), d = new THREE.Vector3(), f = new THREE.Vector3(); scene.add(...meshes);
  const mat = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: FRAG });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false; ctx.fx.add(mesh);
  mesh.onBeforeRender = (r, sc, cam) => {
    const flip = U.uIsReflection.value > 0.5, R = U.uResolution.value, t = flip ? mirror : view, k = flip ? 0.5 : Math.min(1, LINES / R.y), w = Math.max(2, Math.round(R.x * k)), h = Math.max(2, Math.round(R.y * k));
    if (t.width !== w || t.height !== h) t.setSize(w, h); // only after the window was resized
    d.copy(meshes[0].position).sub(f.setFromMatrixPosition(cam.matrixWorld)); const q = 0.72 + 0.28 * smooth(8, 18, Math.hypot(d.x, d.z)); res.set(Math.ceil(w * q), Math.ceil(h * q)); t.viewport.set(0, 0, res.x, res.y);
    u.tLow.value = t.texture; u.uFar.value = Math.max(4, d.dot(f.set(0, 0, -1).transformDirection(cam.matrixWorld)) + 9); // behind the funnel depth no longer matters
    const old = r.getRenderTarget(), a = r.getClearAlpha(); r.getClearColor(clear); r.setRenderTarget(t); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.render(scene, cam); r.setRenderTarget(old); r.setClearColor(clear, a);
  };
  return mesh;
}

/** Draw everything once into a tiny target while loading, so that no shader compiles and no texture uploads during the fight. */
export function warmUp(ctx, overlay, meshes) {
  const r = ctx.renderer, t = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType }), s = new THREE.Scene(), all = [overlay, ...meshes], seen = all.map((m) => m.visible), old = r.getRenderTarget(), R = ctx.uniforms.uResolution.value, w = R.x, h = R.y;
  const parents = all.map((m) => m.parent); all.forEach((m) => { m.visible = true; if (m.parent === ctx.fx) s.add(m); }); R.set(8, 8); r.setRenderTarget(t); r.render(s, ctx.camera); r.setRenderTarget(old); R.set(w, h); all.forEach((m, i) => { m.visible = seen[i]; if (parents[i] === ctx.fx) ctx.fx.add(m); }); t.dispose();
}
