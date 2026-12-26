// Light in the air: shafts through the crown of the cliff tree, drifting mist banks between the hills, low haze, and motes near the player.
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { SUN_VISIBLE } from './backdropSky.js';
import { fromOpening } from './backdropRing.js';
import { rng, TAU } from '../lib/util.js';

const V = THREE.Vector3, PRE = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
// distance along the view ray to the solid scene behind this pixel
const SCENE_T = /* glsl */ `uniform sampler2D uDepthTex; uniform vec2 uResolution; float sceneDepth(){ return texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r; }`;

/**
 * Sun shafts. Each one is a real volume: a soft round beam parallel to the sunlight, integrated in closed form along the view ray and cut off at
 * solid geometry, so it is never a flat card. The beams stand on a lattice in the plane across the sunlight that repeats every 15 x 11 m. Only
 * those just below and left of the line from the eye to the sun are drawn, so there are shafts from wherever the player looks at the sun, and they
 * slide past in parallax when he moves.
 */
function createShafts(ctx) {
  const S = SUN_VISIBLE, left = new V().crossVectors(new V(0, 1, 0), S).normalize(), down = new V().crossVectors(left, S).normalize(); if (down.y > 0) down.negate();
  const tree = new V(...LAYOUT.cliffTree.pos).add(new V(0, 6.5, 0)), D = Math.PI / 180, W = [3.5, 2.5], P = [15, 11];
  // seen from the opening camera: angle below the horizontal, distance from the line to the sun (m), softness (m), strength
  const beams = [[31, 4.8, 0.42, 1.45], [48.5, 5.0, 0.42, 0.85], [56, 4.8, 0.32, 0.6], [40.5, 5.4, 0.20, 0.25], [22, 5.9, 0.24, 0.3], [67, 4.7, 0.28, 0.25]].map(([a, r, s, k]) => [Math.cos(a * D) * r, Math.sin(a * D) * r, s, k]);
  beams.push([8.4, 2.0, .42, 1], [9.5, 5.2, .52, 1.1], [7.2, 6.6, .4, .7], [10.8, 0.6, .36, .6], [10.6, 7.6, .55, .9], [4.2, 7.9, .4, .7], [0.6, 7.6, .48, .9], [-2.5, 6.8, .42, .7], [-2.2, 3.4, .5, 1], [-3, 0.7, .34, .6], [-1.5, -1.5, .42, .9], [1.7, -1.8, .48, 1], [4.9, -1.4, .38, .7], [8.0, -1.2, .5, 1.1], [10.9, -2.0, .42, .7]);
  const n = beams.length, a = new Float32Array(n * 4), b = new Float32Array(n); beams.forEach((q, i) => { a.set(q, i * 4); b[i] = (i * 0.381966) % 1; });
  const hull = new THREE.CylinderGeometry(1, 1, 1, 8, 1).translate(0, 0.5, 0).rotateX(Math.PI / 2), g = new THREE.InstancedBufferGeometry(); g.index = hull.index; g.setAttribute('position', hull.attributes.position); g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 1)); g.instanceCount = n;
  const uK = { value: 0.40 }, U = ctx.uniforms, m = new THREE.ShaderMaterial({ ...PRE, side: THREE.BackSide, depthTest: false, uniforms: { uDepthTex: U.uDepthTex, uResolution: U.uResolution, uNoise3D: U.uNoise3D, uTime: U.uTime, uU: { value: left }, uVv: { value: down }, uS: { value: S }, uTree: { value: tree }, uK, uCol: { value: new THREE.Color(1.55, 0.88, 0.38) }, uO: { value: new V(...LAYOUT.camera.pos) }, uW: { value: new THREE.Vector4(...W, ...P) } },
    vertexShader: `attribute vec4 iA; attribute float iB; uniform vec3 uU, uVv, uS, uTree, uO; uniform vec4 uW; varying vec3 vP, vW; flat varying vec3 vC; flat varying vec4 vB; const float END = 0.46;
      void main(){ vec3 e = cameraPosition - uO, k = uTree - cameraPosition; vec2 q = mod(iA.xy - vec2(dot(e, uU), dot(e, uVv)) + uW.xy, uW.zw) - uW.xy; float r = length(q), T = dot(k, uS);
        float w = iA.w*smoothstep(0.8, 2.6, r)*(1.0 - smoothstep(5.6, 8.4, r))*smoothstep(0.05, 0.42, q.y/r)*smoothstep(-0.35, 0.35, q.x/r); w *= (1.0 - smoothstep(9.0, 14.0, dot(k, -uVv)))*smoothstep(14.0, 24.0, T); T += 18.0;  // none when the eye is in the shadow of the cliff
        float R = iA.z*2.2, t0 = min(r/END - R, T*0.8); vP = vec3(position.xy*R*1.08, mix(T, t0, position.z)); vC = vec3(-q, 0.0); vB = vec4(iA.z, iB, w, T); vW = cameraPosition + uU*(q.x + vP.x) + uVv*(q.y + vP.y) + uS*vP.z;
        gl_Position = w < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix*viewMatrix*vec4(vW, 1.0); }`,
    fragmentShader: `precision highp float; precision highp sampler3D; varying vec3 vP, vW; flat varying vec3 vC; flat varying vec4 vB; uniform sampler3D uNoise3D; uniform float uTime, uK; uniform vec3 uCol, uS; ${SCENE_T}
      float serf(float x){ return sign(x)*sqrt(1.0 - exp(-1.27*x*x)); }
      void main(){ vec3 d = normalize(vP - vC); float s2 = dot(d.xy, d.xy), sn = sqrt(max(s2, 1e-6)), tm = -dot(vC.xy, d.xy)/max(s2, 1e-6); vec2 p = vC.xy + d.xy*tm; float s = vB.x, fall = exp(-dot(p, p)/(s*s)), z = tm*d.z; if(fall < 0.01) discard;
        vec3 wd = normalize(vW - cameraPosition); float cosF = max(1e-3, dot(wd, -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z))), t1 = min(sceneDepth()/cosF, vB.w/max(d.z, 0.05)); // light in the piece of the ray that is in front of solid things
        float L = fall*0.886*s/sn*(serf((t1 - tm)*sn/s) + 1.0); L *= (1.0 - smoothstep(vB.w - 30.0, vB.w, z))*(1.0 - smoothstep(0.10, 0.41, sn));
        float h = (d.x*p.y - d.y*p.x)/(sn*s), streak = texture(uNoise3D, vec3(h*0.27 + vB.y*7.0, vB.y, uTime*0.006)).r; vec3 w = cameraPosition + wd*tm; float dust = texture(uNoise3D, w*vec3(0.05, 0.08, 0.05) + vec3(uTime*0.006, -uTime*0.004, 0.0)).r;
        float k = 1.0 - exp(-L*vB.z*uK*0.080*(0.40 + 1.2*smoothstep(0.25, 0.75, streak))*(0.5 + dust)); gl_FragColor = vec4(uCol*k, k*0.5); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 12; o.name = 'sun shafts'; ctx.noReflect(o); ctx.fx.add(o); return { mesh: o, uK };
}

/** Soft billows of mist hanging between the hills. Few, large and slow; each fades where it meets rock or trees. */
function createBanks(ctx) {
  const R = rng(99), L = [], p = new V(), F = 360 / Math.tan(25 * Math.PI / 180), add = (x, y, w, h, D, al, warm = 0 /* > 0 sunlit, < 0 in blue shade */) => { fromOpening(x, y, D, p); L.push([p.x, p.y, p.z, (w / F) * D, (h / F) * D, al, warm, R() * 50]); };
  add(580, 160, 170, 56, 124, 1); add(486, 142, 130, 36, 128, 0.6); add(740, 168, 180, 50, 109, 0.75, -0.8); add(842, 214, 130, 110, 73, 0.8); add(950, 156, 130, 40, 112, 0.4, 0.2); add(748, 252, 230, 100, 56, 0.28); add(580, 238, 110, 90, 53, 0.4, -0.5);
  add(738, 156, 210, 44, 158, 0.62, -1); add(562, 146, 120, 40, 150, 1);   // round the feet of the hill inside the ring and left of it
  for (let i = 0; i < 13; i++) { const az = 0.75 + (i / 12) * (TAU - 1.6) + R.range(-0.12, 0.12), r = R.range(54, 100), h = R.range(9, 18); L.push([Math.sin(az) * r, R.range(1, 7) + r * 0.05, -Math.cos(az) * r, h * R.range(2.4, 3.6), h, R.range(0.4, 0.75), 0, R() * 50]); }
  const c = (q) => q[0] * q[0] + q[2] * q[2]; L.sort((a, b) => c(b) - c(a)); const n = L.length, a = new Float32Array(n * 4), b = new Float32Array(n * 4); L.forEach((q, i) => { a.set([q[0], q[1], q[2], q[7]], i * 4); b.set([q[3], q[4], q[5], q[6]], i * 4); });
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4)); g.instanceCount = n;
  const m = new THREE.ShaderMaterial({ ...PRE, side: THREE.DoubleSide, uniforms: { uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution, uNoise3D: ctx.uniforms.uNoise3D, uTime: ctx.uniforms.uTime, uS: { value: SUN_VISIBLE } },
    vertexShader: 'attribute vec4 iA, iB; varying vec2 v; varying vec3 vW; varying vec4 vI; varying float vZ, vS; void main(){ v = position.xy*2.0; vI = vec4(iB.zw, smoothstep(50.0, 105.0, length(iA.xz)), iB.y); vS = iA.w; vec3 f = normalize(vec3(cameraPosition.x - iA.x, 0.0, cameraPosition.z - iA.z)), r = vec3(f.z, 0.0, -f.x); vW = iA.xyz + r*position.x*iB.x + vec3(0.0, position.y*iB.y, 0.0); vec4 mv = viewMatrix*vec4(vW, 1.0); vZ = -mv.z; gl_Position = projectionMatrix*mv; }',
    fragmentShader: `precision highp float; precision highp sampler3D; varying vec2 v; varying vec3 vW; varying vec4 vI; varying float vZ, vS; uniform sampler3D uNoise3D; uniform float uTime; uniform vec3 uS; ${SCENE_T}
      void main(){ vec3 q = vec3((vW.x + vW.z)*0.036 + uTime*0.0045, vW.y*0.040 - uTime*0.0012, vS*0.37 + uTime*0.0022); float n = texture(uNoise3D, q).r; q.xy += (n - 0.5)*0.12; vec3 q2 = q*2.6 + vec3(0.0, uTime*0.003, 0.3); float n2 = texture(uNoise3D, q2).r, n3 = texture(uNoise3D, q*6.3 + vec3(uTime*0.002, 0.0, 0.7)).r, f = n*0.48 + n2*0.34 + n3*0.18, puff = n2 - texture(uNoise3D, q2 + vec3(0.055, 0.055, 0.0)).r;
        float e = 1.0 - dot(v*vec2(1.0, 1.0), v), a = smoothstep(0.10, 0.95, e*0.95 + (f - 0.50)*3.0); a *= 1.0 - smoothstep(0.62, 1.0, length(v)); a *= vI.x*smoothstep(0.0, 1.0, (sceneDepth() - vZ)/(vI.w*0.8))*smoothstep(8.0, 30.0, vZ); if(a < 0.004) discard;
        float s = max(dot(normalize(vW - cameraPosition), uS), 0.0), top = clamp(v.y*0.45 + 0.5 + (f - 0.5)*0.9 + puff*1.1, 0.0, 1.0); vec3 c = mix(vec3(0.27, 0.33, 0.43), vec3(0.90, 0.94, 1.03), smoothstep(0.18, 1.0, top)*vI.z); c = mix(c, c*vec3(1.35, 1.04, 0.72), clamp(pow(s, 26.0)*0.8 + vI.y*0.6, 0.0, 1.0)); c *= mix(vec3(1.0), vec3(0.72, 0.84, 1.0), clamp(-vI.y, 0.0, 1.0)); gl_FragColor = vec4(c*a, a); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = -10; o.name = 'mist banks'; ctx.fx.add(o); return o;
}

/** Dust and small insects drifting round the camera. They live in a box that wraps, brighten towards the sun and near the shafts. */
function createMotes(ctx) {
  const N = 150, R = rng(5), a = new Float32Array(N * 4); for (let i = 0; i < N; i++) a.set([R(), R(), R(), R()], i * 4);
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4)); g.instanceCount = N;
  const m = new THREE.ShaderMaterial({ ...PRE, blendDst: THREE.OneFactor, uniforms: { uTime: ctx.uniforms.uTime, uS: { value: SUN_VISIBLE }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution },
    vertexShader: `attribute vec4 iA; uniform float uTime; uniform vec3 uS; varying vec2 v; varying float vK, vZ; const vec3 B = vec3(15.0, 5.0, 15.0);
      void main(){ v = position.xy; float s = iA.w, bug = step(0.90, s), t = uTime; vec3 p = iA.xyz*B + vec3(0.22, 0.03, 0.10)*t*(0.4 + s) + vec3(sin(t*0.31 + s*40.0), sin(t*0.23 + s*70.0)*0.6, cos(t*0.27 + s*55.0))*0.35; p += bug*vec3(sin(t*2.3 + s*90.0) + 0.5*sin(t*5.1), 0.6*sin(t*3.1 + s*30.0), cos(t*1.9 + s*50.0))*0.22;
        vec3 c = vec3(cameraPosition.x, 2.6, cameraPosition.z); vec3 q = mod(p - c + B*0.5, B) - B*0.5; vec3 w = c + q; vec3 e = abs(q)/(B*0.5); float edge = (1.0 - smoothstep(0.75, 1.0, e.x))*(1.0 - smoothstep(0.75, 1.0, e.z))*(1.0 - smoothstep(0.8, 1.0, e.y))*smoothstep(0.05, 0.4, w.y); vec4 mv = viewMatrix*vec4(w, 1.0); vZ = -mv.z; float mu = max(dot(normalize(w - cameraPosition), uS), 0.0); vK = edge*smoothstep(1.2, 2.8, vZ)*(0.10 + 1.5*pow(mu, 4.0))*(0.35 + 0.65*sin(t*(0.5 + s) + s*60.0)*sin(t*0.37 + s*20.0) + 0.1*bug);
        float size = (bug > 0.5 ? 0.007 : 0.0045 + 0.004*fract(s*17.0))*(1.0 + vZ*0.06); mv.xy += position.xy*size; gl_Position = vK <= 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix*mv; }`,
    fragmentShader: `precision highp float; varying vec2 v; varying float vK, vZ; ${SCENE_T} void main(){ float d = max(0.0, 1.0 - dot(v, v)); float a = d*d*vK*clamp((sceneDepth() - vZ)/0.15, 0.0, 1.0); gl_FragColor = vec4(vec3(2.6, 1.85, 0.95)*a, 0.0); }` });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 20; o.name = 'motes'; ctx.noReflect(o); ctx.fx.add(o); return o;
}

export function createLight(ctx) {
  const shafts = createShafts(ctx), banks = createBanks(ctx), motes = createMotes(ctx);
  // haze behind the far rim, at the feet of the trees, and a thin veil over the arena (lowest priority: they give way when effects need the mist volumes)
  const haze = [ctx.mist.add({ position: new V(0, 0, -24), radius: 26, inner: 0, height: 6, density: 0.016, color: 0x8a8f96, noise: 0.8, priority: -2 }), ctx.mist.add({ position: new V(3, 0, -4), radius: 20, inner: 0, height: 5, density: 0.006, color: 0x94928e, noise: 1, priority: -3 })];
  return { shafts, banks, motes, haze, update() {} };
}
