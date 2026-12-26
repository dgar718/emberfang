// The frame: mirrored view for the wet floor -> main view (MSAA, HDR) -> AO, fog, mist -> effects -> bloom -> grade -> FXAA.
import * as THREE from 'three';
import { blit } from '../lib/texgen.js';
import * as S from './shaders.js';

// Object layers. Lights are on every layer.
export const LAYER = {
  MAIN: 0,          // seen by the camera and by the floor reflection
  NO_REFLECT: 1,    // main camera only (the floor itself, small clutter)
  REFLECT_ONLY: 2,  // reflection only (cheap stand-ins)
  CAST_STATIC: 5,   // drawn once into the big static sun shadow map
  CAST_DYNAMIC: 6,  // drawn every frame into the small sun shadow map (hero and boss)
};

// One sun, two shadow maps: directional light 0 carries the colour and the static map, light 1 only the dynamic map.
// Light 2 is a weak fill without shadows for the sides that face away from the sun.
// gSunVis (0..1) stays available to material code injected after this chunk.
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace(
  /#if \( NUM_DIR_LIGHTS > 0 \) && defined\( RE_Direct \)[\s\S]*?#pragma unroll_loop_end\s*#endif/,
  `float gSunVis = 1.0;
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
  getDirectionalLightInfo( directionalLights[ 0 ], directLight );
  #if defined( USE_SHADOWMAP ) && ( NUM_DIR_LIGHT_SHADOWS > 1 )
  if ( receiveShadow ) {
    gSunVis = getShadow( directionalShadowMap[ 0 ], directionalLightShadows[ 0 ].shadowMapSize, directionalLightShadows[ 0 ].shadowIntensity, directionalLightShadows[ 0 ].shadowBias, directionalLightShadows[ 0 ].shadowRadius, vDirectionalShadowCoord[ 0 ] );
    gSunVis *= getShadow( directionalShadowMap[ 1 ], directionalLightShadows[ 1 ].shadowMapSize, directionalLightShadows[ 1 ].shadowIntensity, directionalLightShadows[ 1 ].shadowBias, directionalLightShadows[ 1 ].shadowRadius, vDirectionalShadowCoord[ 1 ] );
    directLight.color *= gSunVis;
  }
  #endif
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #if NUM_DIR_LIGHTS > 2
  getDirectionalLightInfo( directionalLights[ 2 ], directLight );
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #endif
#endif`);
if (!THREE.ShaderChunk.lights_fragment_begin.includes('gSunVis')) throw new Error('sun shadow patch did not apply');
// Keep every solid surface between black and this limit. A single pixel below zero turns white in the tone curve and flares up in the bloom.
THREE.ShaderChunk.opaque_fragment = THREE.ShaderChunk.opaque_fragment.replace('vec4( outgoingLight,', 'vec4( clamp( outgoingLight, vec3( 0.0 ), vec3( 24.0 ) ),');

const mat = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: S.FULL_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
const U = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { value: v }]));
const HDR = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false };

function noise3D(n = 48) {
  const d = new Uint8Array(n * n * n), H = (x, y, z, p, s) => { x = ((x % p) + p) % p; y = ((y % p) + p) % p; z = ((z % p) + p) % p; let h = Math.imul(x + s * 71, 374761393) + Math.imul(y, 668265263) + Math.imul(z, 1440662683); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const oct = (x, y, z, p, s) => { const X = x * p / n, Y = y * p / n, Z = z * p / n, i = Math.floor(X), j = Math.floor(Y), k = Math.floor(Z); let u = X - i, v = Y - j, w = Z - k; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w); const L = (a, b, t) => a + (b - a) * t;
    return L(L(L(H(i, j, k, p, s), H(i + 1, j, k, p, s), u), L(H(i, j + 1, k, p, s), H(i + 1, j + 1, k, p, s), u), v), L(L(H(i, j, k + 1, p, s), H(i + 1, j, k + 1, p, s), u), L(H(i, j + 1, k + 1, p, s), H(i + 1, j + 1, k + 1, p, s), u), v), w); };
  let o = 0; for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) d[o++] = 255 * (oct(x, y, z, 6, 1) * 0.52 + oct(x, y, z, 12, 2) * 0.3 + oct(x, y, z, 24, 3) * 0.18);
  const t = new THREE.Data3DTexture(d, n, n, n); t.format = THREE.RedFormat; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

export class Pipeline {
  constructor(renderer, ctx) {
    this.r = renderer; this.ctx = ctx; this.scale = 1; this.gpuMs = 0; this.profile = false; this.enabled = { ao: true, mist: true, bloom: true, reflection: true, fxaa: true };
    this.reflCam = new THREE.PerspectiveCamera(); this.reflCam.matrixAutoUpdate = true;
    this.reflCam.layers.set(LAYER.MAIN); this.reflCam.layers.enable(LAYER.REFLECT_ONLY);
    const n3 = noise3D(); ctx.uniforms.uNoise3D.value = n3;
    this.m = {
      lin: mat(S.LINEARIZE, U({ tDepth: null, uInvProj: new THREE.Matrix4() })),
      ao: mat(S.AO, U({ tLin: null, uTexel: new THREE.Vector2(), uRay: new THREE.Vector2(), uRadius: 0.75, uProjY: 1 })),
      aoBlur: mat(S.AO_BLUR, U({ tAO: null, tLin: null, uStep: new THREE.Vector2() })),
      mistBlur: mat(S.MIST_BLUR, U({ tSrc: null, tLin: null, uStep: new THREE.Vector2() })),
      copy: mat(S.COPY, U({ tSrc: null })),
      mist: mat(S.MIST, U({ tLin: null, tNoise: n3, uRay: new THREE.Vector2(), uCamWorld: new THREE.Matrix4(), uCam: new THREE.Vector3(), uTime: 0, uSunDir: ctx.uniforms.uSunDir.value, uSunCol: new THREE.Color(), uAmb: new THREE.Color(), uCount: 0, uA: ctx.mist.A, uB: ctx.mist.B, uC: ctx.mist.C, uD: ctx.mist.D, uTop: 4 })),
      comp: null, compRefl: null,
      down: mat(S.BLOOM_DOWN, U({ tSrc: null, uTexel: new THREE.Vector2(), uFirst: 0, uThresh: 1 })),
      up: mat(S.BLOOM_UP, U({ tSrc: null, uTexel: new THREE.Vector2(), uK: 1 }), { blending: THREE.AdditiveBlending, transparent: true }),
      grade: mat(S.GRADE, U({ tColor: null, tBloom: null, tDistort: null, uExposure: 1, uBloom: 0.1, uSat: 1, uContrast: 1, uVignette: 0.3, uHurt: 0, uDesat: 0, uTime: 0, uFlash: 0, uFlashCol: new THREE.Color(1, 1, 1), uLift: new THREE.Vector3(), uGain: new THREE.Vector3(1, 1, 1), uBlurDir: new THREE.Vector2() })),
      fxaa: mat(S.FXAA, U({ tLDR: null, uTexel: new THREE.Vector2(), uSharp: 0.18, uTime: 0 })),
    };
    const comp = () => U({ tColor: null, tLin: null, tAO: null, tMist: null, tLinHalf: null, uRay: new THREE.Vector2(), uHalfTexel: new THREE.Vector2(), uCamWorld: new THREE.Matrix4(), uCam: new THREE.Vector3(), uSunDir: ctx.uniforms.uSunDir.value, uFogCol: new THREE.Color(), uFogSun: new THREE.Color(), uFog: new THREE.Vector4(), uFogMax: 1, uAOk: 1, uUseMist: 1 });
    this.m.comp = mat(S.COMPOSITE, comp(), { defines: { FULL: 1 } }); this.m.compRefl = mat(S.COMPOSITE, comp());
    this.m.up.blending = THREE.CustomBlending; this.m.up.blendSrc = THREE.OneFactor; this.m.up.blendDst = THREE.OneFactor;
    this.timer = renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2'); this.queries = [];
    this.size = new THREE.Vector2();
  }

  /** Allocate all targets for an output of w x h device pixels at the current render scale. */
  resize(w, h) {
    this.out = [w, h]; const W = Math.max(320, Math.round(w * this.scale)), H = Math.max(180, Math.round(h * this.scale));
    if (this.rt) for (const k in this.rt) { const t = this.rt[k]; Array.isArray(t) ? t.forEach((x) => x.dispose()) : t.dispose(); }
    const hw = W >> 1, hh = H >> 1, RT = (a, b, o) => new THREE.WebGLRenderTarget(a, b, o);
    const LIN = { type: THREE.FloatType, format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    const R8 = { format: THREE.RedFormat, type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    const rt = this.rt = {};
    rt.scene = RT(W, H, { ...HDR, depthBuffer: true, samples: this.ctx.quality.msaa, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) });
    rt.lin = RT(W, H, LIN); rt.linHalf = RT(hw, hh, LIN); rt.ao = RT(hw, hh, R8); rt.ao2 = RT(hw, hh, R8); rt.mist = RT(hw, hh, HDR); rt.mist2 = RT(hw, hh, HDR);
    rt.main = RT(W, H, { ...HDR, depthBuffer: true }); rt.main.depthTexture = rt.scene.depthTexture;
    const rs = this.ctx.quality.reflection, rw = Math.round(W * rs), rh = Math.round(H * rs);
    rt.refl = RT(rw, rh, { ...HDR, depthBuffer: true, depthTexture: new THREE.DepthTexture(rw, rh, THREE.UnsignedIntType) });
    rt.reflLin = RT(rw, rh, LIN);
    rt.reflC = RT(rw, rh, { ...HDR, depthBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); rt.reflC.depthTexture = rt.refl.depthTexture;
    rt.bloom = []; let bw = hw, bh = hh; for (let i = 0; i < 7 && bw > 6 && bh > 6; i++) { rt.bloom.push(RT(bw, bh, HDR)); bw >>= 1; bh >>= 1; }
    rt.distort = RT(W >> 2, H >> 2, HDR); rt.ldr = RT(W, H, { type: THREE.UnsignedByteType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    this.size.set(W, H); this.ctx.uniforms.uReflTex.value = rt.reflC.texture;
  }
  setScale(s) { if (Math.abs(s - this.scale) < 0.01) return; this.scale = s; if (this.out) this.resize(...this.out); }

  _mirror(cam) {
    const v = this.reflCam, p = new THREE.Vector3(), q = new THREE.Vector3(), up = new THREE.Vector3();
    p.setFromMatrixPosition(cam.matrixWorld); q.set(0, 0, -1).transformDirection(cam.matrixWorld); up.set(0, 1, 0).transformDirection(cam.matrixWorld);
    v.position.set(p.x, -p.y, p.z); v.up.set(up.x, -up.y, up.z).negate(); // reflect, then keep the image upright: x is mirrored instead
    v.up.set(up.x, -up.y, up.z); v.lookAt(p.x + q.x, -(p.y + q.y), p.z + q.z); v.updateMatrixWorld(); v.projectionMatrix.copy(cam.projectionMatrix);
    // oblique near plane at y = 0 so nothing under the floor leaks into the reflection
    const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(v.matrixWorldInverse), c = new THREE.Vector4(pl.normal.x, pl.normal.y, pl.normal.z, pl.constant), e = v.projectionMatrix.elements;
    const Q = new THREE.Vector4((Math.sign(c.x) + e[8]) / e[0], (Math.sign(c.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]); c.multiplyScalar(2 / c.dot(Q));
    e[2] = c.x; e[6] = c.y; e[10] = c.z + 1; e[14] = c.w; v.projectionMatrixInverse.copy(v.projectionMatrix).invert();
  }

  _compose(m, color, lin, cam) {
    const u = m.uniforms, L = this.ctx.look, e = cam.projectionMatrix.elements; u.tColor.value = color; u.tLin.value = lin; u.uRay.value.set(1 / e[0], 1 / e[5]);
    u.uCamWorld.value.copy(cam.matrixWorld); u.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    u.uFogCol.value.copy(L.fogColor); u.uFogSun.value.copy(L.fogSun); u.uFog.value.set(L.fogDensity, L.fogFalloff, L.fogBase, L.fogStart); u.uFogMax.value = L.fogMax; u.uAOk.value = this.enabled.ao ? L.ao : 0;
  }

  render(camera, time) {
    const { r, rt, m, ctx } = this, un = ctx.uniforms, L = ctx.look, gl = r.getContext(); r.autoClear = false;
    let q = null; if (this.profile && this.timer && this.queries.length < 4) { q = gl.createQuery(); gl.beginQuery(this.timer.TIME_ELAPSED_EXT, q); }
    camera.updateMatrixWorld(); r.info.reset();
    // --- mirrored view
    if (this.enabled.reflection) {
      this._mirror(camera); const v = this.reflCam; un.uIsReflection.value = 1; un.uDepthTex.value = rt.reflLin.texture; un.uResolution.value.set(rt.refl.width, rt.refl.height); un.uCamPos.value.copy(v.position);
      r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = false;
      r.setRenderTarget(rt.refl); r.setClearColor(0, 1); r.clear(true, true, false); r.render(ctx.scene, v);
      m.lin.uniforms.tDepth.value = rt.refl.depthTexture; m.lin.uniforms.uInvProj.value.copy(v.projectionMatrixInverse); blit(r, m.lin, rt.reflLin);
      this._compose(m.compRefl, rt.refl.texture, rt.reflLin.texture, v); blit(r, m.compRefl, rt.reflC);
      r.setRenderTarget(rt.reflC); r.render(ctx.fx, v); r.setRenderTarget(null); un.uIsReflection.value = 0;
    }
    // --- main view
    un.uDepthTex.value = rt.lin.texture; un.uResolution.value.copy(this.size); un.uCamPos.value.setFromMatrixPosition(camera.matrixWorld);
    r.shadowMap.needsUpdate = true;
    r.setRenderTarget(rt.scene); r.setClearColor(0, 1); r.clear(true, true, false); r.render(ctx.scene, camera);
    m.lin.uniforms.tDepth.value = rt.scene.depthTexture; m.lin.uniforms.uInvProj.value.copy(camera.projectionMatrixInverse); blit(r, m.lin, rt.lin);
    m.copy.uniforms.tSrc.value = rt.lin.texture; blit(r, m.copy, rt.linHalf);
    const pe = camera.projectionMatrix.elements, hw = rt.linHalf.width, hh = rt.linHalf.height;
    if (this.enabled.ao) {
      const a = m.ao.uniforms; a.tLin.value = rt.linHalf.texture; a.uTexel.value.set(1 / hw, 1 / hh); a.uRay.value.set(1 / pe[0], 1 / pe[5]); a.uProjY.value = pe[5] * 0.5; a.uRadius.value = L.aoRadius; blit(r, m.ao, rt.ao);
      const b = m.aoBlur.uniforms; b.tLin.value = rt.linHalf.texture; b.tAO.value = rt.ao.texture; b.uStep.value.set(1 / hw, 0); blit(r, m.aoBlur, rt.ao2); b.tAO.value = rt.ao2.texture; b.uStep.value.set(0, 1 / hh); blit(r, m.aoBlur, rt.ao);
    }
    const useMist = this.enabled.mist && ctx.mist.pack(); if (useMist) {
      const a = m.mist.uniforms; a.tLin.value = rt.linHalf.texture; a.uRay.value.set(1 / pe[0], 1 / pe[5]); a.uCamWorld.value.copy(camera.matrixWorld); a.uCam.value.copy(un.uCamPos.value); a.uTime.value = time; a.uCount.value = ctx.mist.count; a.uTop.value = ctx.mist.top; a.uSunCol.value.copy(L.mistSun); a.uAmb.value.copy(L.mistAmbient); blit(r, m.mist, rt.mist);
      const b = m.mistBlur.uniforms; b.tLin.value = rt.linHalf.texture; b.tSrc.value = rt.mist.texture; b.uStep.value.set(1 / hw, 0); blit(r, m.mistBlur, rt.mist2); b.tSrc.value = rt.mist2.texture; b.uStep.value.set(0, 1 / hh); blit(r, m.mistBlur, rt.mist);
    }
    this._compose(m.comp, rt.scene.texture, rt.lin.texture, camera); const c = m.comp.uniforms; c.tAO.value = rt.ao.texture; c.tMist.value = rt.mist.texture; c.tLinHalf.value = rt.linHalf.texture; c.uHalfTexel.value.set(1 / hw, 1 / hh); c.uUseMist.value = useMist ? 1 : 0; blit(r, m.comp, rt.main);
    r.shadowMap.needsUpdate = false; r.setRenderTarget(rt.main); r.render(ctx.fx, camera);
    r.setRenderTarget(rt.distort); r.setClearColor(0, 0); r.clear(true, false, false); if (ctx.distort.children.length) r.render(ctx.distort, camera);
    // --- post
    const src = rt.main.texture, B = rt.bloom, g = m.grade.uniforms;
    if (this.enabled.bloom) {
      let prev = src, pw = this.size.x, ph = this.size.y; const d = m.down.uniforms; d.uThresh.value = L.bloomThreshold;
      for (let i = 0; i < B.length; i++) { d.tSrc.value = prev; d.uTexel.value.set(1 / pw, 1 / ph); d.uFirst.value = i === 0 ? 1 : 0; blit(r, m.down, B[i]); prev = B[i].texture; pw = B[i].width; ph = B[i].height; }
      const u = m.up.uniforms; for (let i = B.length - 1; i > 0; i--) { u.tSrc.value = B[i].texture; u.uTexel.value.set(1 / B[i].width, 1 / B[i].height); u.uK.value = 0.92; blit(r, m.up, B[i - 1]); }
    }
    g.tColor.value = src; g.tBloom.value = B[0].texture; g.tDistort.value = rt.distort.texture; g.uTime.value = time; g.uBloom.value = this.enabled.bloom ? L.bloom : 0;
    g.uExposure.value = L.exposure; g.uSat.value = L.saturation; g.uContrast.value = L.contrast; g.uVignette.value = L.vignette; g.uLift.value.copy(L.lift); g.uGain.value.copy(L.gain);
    const P = ctx.post; g.uHurt.value = P.hurt; g.uDesat.value = P.desaturate; g.uFlash.value = P.flash; g.uFlashCol.value.copy(P.flashColor); g.uBlurDir.value.copy(P.blur); blit(r, m.grade, this.enabled.fxaa ? rt.ldr : null);
    if (this.enabled.fxaa) { const f = m.fxaa.uniforms; f.tLDR.value = rt.ldr.texture; f.uTexel.value.set(1 / this.size.x, 1 / this.size.y); f.uTime.value = time; f.uSharp.value = L.sharpen; blit(r, m.fxaa, null); }
    if (q) { gl.endQuery(this.timer.TIME_ELAPSED_EXT); this.queries.push(q); }
    while (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) { const o = this.queries.shift(); if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(o, gl.QUERY_RESULT) / 1e6; this.gpuMs = this.gpuMs ? this.gpuMs * 0.9 + ms * 0.1 : ms; this.lastGpuMs = ms; } gl.deleteQuery(o); }
  }
}
