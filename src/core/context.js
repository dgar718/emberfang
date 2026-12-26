// The shared context every module receives: renderer, scenes, sun, point-light pool, ground mist, shared uniforms.
import * as THREE from 'three';
import { Pipeline, LAYER } from './pipeline.js';

export { LAYER };

// Things that come very close to the camera dissolve in a fine screen pattern instead of blocking the view (see ctx.nearFade).
THREE.ShaderChunk.clipping_planes_fragment += `
#ifdef NEAR_FADE
  { float nfZ = 1.0 / gl_FragCoord.w, nfK = clamp((nfZ - NEAR_FADE * 0.42) / (NEAR_FADE * 0.58), 0.0, 1.0);
    if (nfK < 1.0) { vec2 nfP = floor(gl_FragCoord.xy); if (nfK <= fract(52.9829189 * fract(dot(nfP, vec2(0.06711056, 0.00583715))))) discard; } }
#endif
`;

/** Up to 10 ground-mist volumes. add() returns a handle you can animate directly; set .density to 0 or call remove(). */
class Mist {
  constructor() {
    const v = () => Array.from({ length: 10 }, () => new THREE.Vector4());
    this.A = v(); this.B = v(); this.C = v(); this.D = v(); this.items = []; this.count = 0; this.top = 4;
  }
  add({ position = new THREE.Vector3(), radius = 6, inner = 0, height = 1.5, density = 0.3, color = 0xffffff, glow = 0x000000, noise = 1, priority = 0 } = {}) {
    const h = { position: position.clone(), radius, inner, height, density, color: new THREE.Color(color), glow: new THREE.Color(glow), noise, priority, remove: () => { const i = this.items.indexOf(h); if (i >= 0) this.items.splice(i, 1); } };
    this.items.push(h); return h;
  }
  pack() {
    const on = this.items.filter((h) => h.density > 0.0005 && h.radius > 0.05).sort((a, b) => b.priority - a.priority).slice(0, 10); this.count = on.length; this.top = 0.1;
    on.forEach((h, i) => {
      this.A[i].set(h.position.x, h.position.y, h.position.z, h.radius); this.B[i].set(h.color.r, h.color.g, h.color.b, h.inner);
      this.C[i].set(h.glow.r, h.glow.g, h.glow.b, h.height); this.D[i].set(0, h.noise, 0, h.density); this.top = Math.max(this.top, h.position.y + h.height * 1.35);
    });
    return this.count > 0;
  }
}

/**
 * A fixed pool of real point lights. Ask for a light every frame you want it: lights.glow('core', pos, color, intensity, range, priority, { plants, floor, hero }).
 * plants, floor = share of the light they take (uniforms uOnPlants, uOnFloor); hero = how hard strong blue light is toned down on him (uOnHero, 1.3 = normally, 0 = not at all).
 */
class LightPool {
  constructor(scene, n) {
    this.lights = Array.from({ length: n }, () => { const l = new THREE.PointLight(0xffffff, 0, 10, 2); l.layers.enableAll(); scene.add(l); return l; }); this.req = new Map(); this.onPlants = new Array(n).fill(1); this.onFloor = new Array(n).fill(1); this.onHero = new Array(n).fill(1.3);
  }
  glow(id, position, color, intensity, range = 12, priority = 0, share = {}) {
    let q = this.req.get(id); if (!q) this.req.set(id, (q = { p: new THREE.Vector3(), c: new THREE.Color() }));
    q.p.copy(position); q.c.set(color); q.i = intensity; q.r = range; q.pr = priority; q.plants = share.plants ?? 1; q.floor = share.floor ?? 1; q.hero = share.hero ?? 1.3; q.live = true;
  }
  flush(focus) {
    const list = [...this.req.values()].filter((q) => q.live && q.i > 0.01).sort((a, b) => (b.pr - a.pr) || b.i / (4 + b.p.distanceToSquared(focus)) - a.i / (4 + a.p.distanceToSquared(focus)));
    this.lights.forEach((l, k) => { const q = list[k]; if (q) { l.position.copy(q.p); l.color.copy(q.c); l.intensity = q.i; l.distance = q.r; } else l.intensity = 0; this.onPlants[k] = q ? q.plants : 1; this.onFloor[k] = q ? q.floor : 1; this.onHero[k] = q ? q.hero : 1.3; });
    for (const q of this.req.values()) q.live = false;
  }
}

export function createContext(canvas, opts = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.LinearSRGBColorSpace; renderer.info.autoReset = false;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.debug.checkShaderErrors = true;
  const scene = new THREE.Scene(), fx = new THREE.Scene(), distort = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 700); camera.layers.enable(LAYER.NO_REFLECT);
  // Sun: ahead and to the right of the opening view, above the waterfall.
  const sunDir = new THREE.Vector3(0.52, 0.5, -0.78).normalize();
  const u = (value) => ({ value });
  const ctx = {
    renderer, scene, fx, distort, camera, LAYER, quality: { msaa: 4, reflection: 0.5, pointLights: 5, ...opts.quality }, assets: {},
    uniforms: { uTime: u(0), uSunDir: u(sunDir), uSunColor: u(new THREE.Color(1.0, 0.8, 0.56)), uDepthTex: u(null), uResolution: u(new THREE.Vector2(1, 1)), uReflTex: u(null), uCamPos: u(new THREE.Vector3()), uIsReflection: u(0), uNoise3D: u(null) },
    // Everything about the final image that is a matter of taste. Tuned against the reference.
    look: {
      exposure: 1.45, saturation: 1.04, contrast: 1.05, vignette: 0.32, sharpen: 0.2, lift: new THREE.Vector3(0.0, 0.001, 0.003), gain: new THREE.Vector3(1, 1, 1), bloom: 0.09, bloomThreshold: 1.1, ao: 0.85, aoRadius: 0.75,
      fogDensity: 0.013, fogFalloff: 0.05, fogBase: 0, fogStart: 36, fogMax: 0.94, fogColor: new THREE.Color(0.41, 0.49, 0.59), fogSun: new THREE.Color(0.64, 0.58, 0.52), mistSun: new THREE.Color(1.5, 1.2, 0.85), mistAmbient: new THREE.Color(0.42, 0.46, 0.5),
      sunIntensity: 5.2, envIntensity: 2.0, fillIntensity: 2.2, fillColor: new THREE.Color(1.0, 0.92, 0.82),
    },
    post: { hurt: 0, desaturate: 0, flash: 0, flashColor: new THREE.Color(1, 1, 1), blur: new THREE.Vector2() },
    /** Mark every mesh under obj as a shadow caster. Static = drawn once at load, dynamic = every frame. */
    castStatic(obj) { obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.layers.enable(LAYER.CAST_STATIC); } }); return obj; },
    castDynamic(obj) { obj.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.layers.enable(LAYER.CAST_DYNAMIC); } }); return obj; },
    /** Let everything under obj dissolve when it is closer to the camera than `at` metres. Call before the first render. */
    nearFade(obj, at = 1.6) { obj?.traverse?.((o) => { for (const m of o.isMesh ? [o.material].flat() : []) if (m.isMeshStandardMaterial) (m.defines ||= {}).NEAR_FADE = at.toFixed(2); }); return obj; },
    /** Keep an object out of the floor reflection (cheaper). */
    noReflect(obj) { obj.traverse((o) => { o.layers.disable(LAYER.MAIN); o.layers.enable(LAYER.NO_REFLECT); }); return obj; },
  };
  ctx.mist = new Mist(); ctx.lights = new LightPool(scene, ctx.quality.pointLights); for (const k of ['Plants', 'Floor', 'Hero']) ctx.uniforms['uOn' + k] = { value: ctx.lights['on' + k] };

  const mk = (size, half, far, layer, bias, nbias, radius) => { const s = new THREE.DirectionalLight(0xffffff, 0); s.castShadow = true; s.layers.enableAll(); const c = s.shadow; c.mapSize.set(size, size); c.camera.left = -half; c.camera.right = half; c.camera.top = half; c.camera.bottom = -half; c.camera.near = 1; c.camera.far = far; c.camera.layers.set(layer); c.bias = bias; c.normalBias = nbias; c.radius = radius; scene.add(s, s.target); return s; };
  const sun = mk(4096, 34, 160, LAYER.CAST_STATIC, -0.0004, 0.03, 2.2), sunDyn = mk(2048, 11, 60, LAYER.CAST_DYNAMIC, -0.0006, 0.02, 1.6);
  const fill = new THREE.DirectionalLight(0xffffff, 0); fill.layers.enableAll(); fill.position.set(-0.45, 0.42, 0.79).multiplyScalar(60); scene.add(fill, fill.target); ctx.fill = fill;
  sun.position.copy(sunDir).multiplyScalar(80); sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true; ctx.sun = sun; ctx.sunDyn = sunDyn;
  /** Centre the small shadow map on the action (called every frame). */
  ctx.focusShadow = (center, half = 11) => { const c = sunDyn.shadow.camera; if (Math.abs(c.right - half) > 0.5) { c.left = c.bottom = -half; c.right = c.top = half; c.updateProjectionMatrix(); } sunDyn.target.position.copy(center); sunDyn.position.copy(sunDir).multiplyScalar(30).add(center); };
  ctx.focusShadow(new THREE.Vector3());

  const pipe = ctx.pipeline = new Pipeline(renderer, ctx);
  ctx.resize = (w, h, dpr = 1) => { renderer.setPixelRatio(1); renderer.setSize(Math.round(w * dpr), Math.round(h * dpr), false); camera.aspect = w / h; camera.updateProjectionMatrix(); pipe.resize(Math.round(w * dpr), Math.round(h * dpr)); };
  /** Capture the world from the arena centre and use it as image-based lighting. Call after the world is built. */
  ctx.bakeEnvironment = (at = new THREE.Vector3(0, 2.2, 3)) => {
    const crt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(0.2, 500, crt); cc.position.copy(at); cc.layers.set(LAYER.MAIN); for (const c of cc.children) c.layers.mask = cc.layers.mask;
    const pm = new THREE.PMREMGenerator(renderer), old = scene.environment; ctx.applyLook(); renderer.shadowMap.needsUpdate = true; renderer.autoClear = true;
    for (let i = 0; i < 2; i++) { cc.update(renderer, scene); const t = pm.fromCubemap(crt.texture); if (ctx._env) ctx._env.dispose(); ctx._env = t; scene.environment = t.texture; }
    pm.dispose(); crt.dispose(); void old;
  };
  ctx.applyLook = () => { const L = ctx.look; sun.color.copy(ctx.uniforms.uSunColor.value); sun.intensity = L.sunIntensity; fill.color.copy(L.fillColor); fill.intensity = L.fillIntensity; scene.environmentIntensity = L.envIntensity; };
  /** Redraw the static shadow map (after adding static geometry). */
  ctx.refreshStaticShadow = () => { sun.shadow.needsUpdate = true; };
  ctx.render = (time) => { ctx.uniforms.uTime.value = time; ctx.applyLook(); ctx.lights.flush(sunDyn.target.position); pipe.render(camera, time); };
  return ctx;
}
