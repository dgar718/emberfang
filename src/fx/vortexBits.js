// The small things round the tornado: the cyan cast flare at the hand, water beads that rise and circle, dark rock shards that are
// carried round and flung out when it collapses. One draw call each; all motion is worked out in the vertex shader from a few uniforms.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { rng, TAU } from '../lib/util.js';
import { PROFILE } from './vortexFunnel.js';

const PREMUL = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation };
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); return g; };
const add = (ctx, g, m, order) => { const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; o.visible = false; ctx.fx.add(o); return o; };

/** Radial cyan burst at the palm, blown towards the beast. uK runs 0..1 over half a second. */
export function createFlare(ctx) {
  const u = { uK: { value: 0 }, uT: { value: 0 }, uDir: { value: new THREE.Vector2(1, 0) }, uSize: { value: 1 }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution };
  const m = new THREE.ShaderMaterial({ ...PREMUL, uniforms: u, depthTest: false,
    vertexShader: 'uniform float uSize; varying vec2 vP; varying float vZ; void main(){ vP = position.xy; vec4 v = modelViewMatrix*vec4(0.0,0.0,0.0,1.0); v.xy += position.xy*uSize; vZ = -v.z; gl_Position = projectionMatrix*v; }',
    fragmentShader: `precision highp float; precision highp sampler2D; varying vec2 vP; varying float vZ; uniform float uK, uT, uSize; uniform vec2 uDir, uResolution; uniform sampler2D uDepthTex;\n${NOISE}
    void main(){
      float in1 = smoothstep(0.0, 0.10, uK), out1 = 1.0 - smoothstep(0.55, 1.0, uK), hold = 1.0 - smoothstep(0.35, 0.72, uK); vec2 p = vP; float along = dot(p, uDir);
      p -= uDir*0.10*uK; p -= uDir*max(along, 0.0)*0.35*uK; p.y -= 0.05*uK; p += vec2(gnoise(vec3(p*2.4, uT*2.2)), gnoise(vec3(p*2.4+5.0, uT*2.2)))*(0.05 + 0.26*uK)*smoothstep(0.02, 0.5, length(p)); // beams bend as they are blown away
      float r = length(p); vec2 d = p/max(r, 1e-3); float a = vnoise(vec3(d*1.7, uT*4.0)), b = vnoise(vec3(d*4.2, uT*6.0 + 3.0)), c = vnoise(vec3(d*11.0, uT*8.0)), brk = vnoise(vec3(d*4.0, r*7.0 - uT*7.0)); // a few broad beams of uneven length with finer ones inside
      float len = 0.10 + 0.40*a*a + 0.08*uK, ray = exp(-r/len*1.35)*smoothstep(0.30, 0.80, 0.50*b + 0.32*a + 0.22*c)*(0.45 + 1.1*brk)*mix(smoothstep(0.04, 0.3, r), 1.0, hold);
      float cloud = fbm(vec3(p*3.0 - uDir*uT*1.5, uT*1.4), 4)*1.1 + 0.5, haze = smoothstep(0.95, 0.10, r + 0.34*(cloud-0.5))*clamp(cloud, 0.0, 1.0), rag = r*(0.7 + 0.6*vnoise(vec3(p*13.0, uT*9.0)));
      float core = exp(-rag*rag*150.0)*hold; vec3 L = vec3(1.0,2.5,3.0)*(core*2.1 + exp(-rag*9.0)*0.55*hold) + vec3(0.10,0.92,1.30)*ray*(2.4*hold + 0.7) + vec3(0.008,0.19,0.30)*haze*1.5;
      for(int i=0;i<9;i++){ vec3 h = hash33(vec3(float(i)*3.7, 11.0, 5.0)); float g = h.x*6.2832; vec2 o = vec2(cos(g), sin(g)), q = o*(0.20 + (0.4+0.5*h.y)*pow(uK, 0.6)) + uDir*0.2*uK - vec2(0.0, 0.35*uK*h.z), v = vP - q; v -= o*dot(v, o)*0.6; float s = length(v)/(0.006+0.009*h.z); L += vec3(0.20,1.3,1.5)*2.0*exp(-s*s)*step(0.02, uK); }
      float e = in1*out1*smoothstep(1.0, 0.75, length(vP)), z = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r; e *= smoothstep(-0.45, 0.15, z - vZ + core*0.5); if(e < 0.004) discard;
      gl_FragColor = vec4(L*e, clamp(haze*0.78 + ray*0.4 + core, 0.0, 1.0)*e); }` });
  const g = quad(); g.instanceCount = 1; return { mesh: add(ctx, g, m, 30), u };
}

// is a point hidden by the funnel? c = camera, p = point, both relative to the axis
const HIDE = /* glsl */ `float seen(vec3 p, vec3 c, float R){ vec2 d = normalize(c.xz); float al = dot(p.xz, d), la = abs(p.x*d.y - p.z*d.x); return max(smoothstep(0.96, 1.12, la/R), smoothstep(-0.4, 0.5, al - sqrt(max(R*R - la*la, 0.0)))); }`;

/** Water beads: most rise slowly in front of the skirt, some are swept round by the funnel. */
export function createBeads(ctx, count = 190) {
  const r = rng(5), g = quad(), A = new Float32Array(count * 4), B = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { const swept = i % 4 === 0; A.set([r() * TAU, swept ? -1 - r() * 0.45 : 5.5 + 8.5 * r() ** 0.8, r(), r.range(1.2, 4.4)], i * 4); B.set([r.range(0.016, 0.05) * (r() < 0.08 ? 1.7 : 1), r(), r.range(0.7, 1.4), r()], i * 4); }
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.instanceCount = count;
  const u = { uBase: { value: new THREE.Vector3() }, uAge: { value: 0 }, uEnd: { value: 0 }, uFade: { value: 1 }, uSpin: { value: 7 } };
  const m = new THREE.ShaderMaterial({ ...PREMUL, uniforms: u,
    vertexShader: `attribute vec4 iA, iB; uniform vec3 uBase; uniform float uAge, uEnd, uFade, uSpin; varying vec2 vP; varying float vA, vS;\n${PROFILE}\n${HIDE}
    void main(){ float life = iB.z*1.5, k = fract(uAge/life + iB.y), y, a, r; vec2 off = vec2(0.0);
      if(iA.y < 0.0){ y = 0.4 + 6.5*iB.w + 2.0*k; r = radiusAt(y)*-iA.y + 7.0*(1.0-exp(-3.0*uEnd))*(0.4+iB.y); a = iA.x + uSpin*(uAge-uEnd)*(0.75+0.3*iB.y) + uSpin*(1.0-exp(-3.0*uEnd))/3.0; y += -4.9*uEnd*uEnd + 3.0*uEnd; }
      else { y = -0.1 + iA.z*1.6 + iA.w*k*life*0.75; r = iA.y; a = iA.x + 0.10*uAge + 0.25*sin(uAge*1.3 + iB.w*6.0)*0.1; }
      vec3 p = vec3(r*cos(a), y, -r*sin(a)); vA = uFade*smoothstep(0.0, 0.12, k)*smoothstep(1.0, 0.75, k)*seen(p, cameraPosition - uBase, radiusAt(max(y, 2.4))*0.95)*smoothstep(0.0, 0.15, y); vS = iB.y; vP = position.xy;
      vec4 v = viewMatrix*vec4(p + uBase, 1.0); float s = min(iB.x*(1.0 + 0.012*-v.z), 0.0075*-v.z); if(vA < 0.01) s = 0.0; /* small even right in front of the camera */ v.xy += position.xy*s; gl_Position = projectionMatrix*v; }`,
    fragmentShader: `precision highp float; varying vec2 vP; varying float vA, vS; void main(){ float r = length(vP); if(r > 1.0) discard; float rim = smoothstep(0.45, 0.85, r), hi = exp(-dot(vP-vec2(-0.28,0.36), vP-vec2(-0.28,0.36))*(9.0)); 
      vec3 c = mix(vec3(0.34,0.16,0.52), vec3(0.035,0.012,0.055), rim); float a = (0.45 + 0.5*rim)*smoothstep(1.0, 0.86, r); vec3 L = c*a + mix(vec3(2.6,1.5,2.4), vec3(2.8,2.2,2.6), vS)*hi*(vS > 0.35 ? 1.5 : 0.35); gl_FragColor = vec4(L, min(a + hi*0.5, 1.0))*vA; }` });
  return { mesh: add(ctx, g, m, 26), u };
}

/** Rock shards: irregular dark splinters lit by the funnel. */
export function createShards(ctx, count = 150) {
  const r = rng(9), base = new THREE.IcosahedronGeometry(1, 0), P = base.attributes.position; // flat faces, each corner pushed about
  const push = new Map(); for (let i = 0; i < P.count; i++) { const k = [P.getX(i), P.getY(i), P.getZ(i)].map((v) => v.toFixed(2)).join(); if (!push.has(k)) push.set(k, r.range(0.55, 1.2)); const f = push.get(k); P.setXYZ(i, P.getX(i) * f, P.getY(i) * f * 0.5, P.getZ(i) * f * 0.72); } base.computeVertexNormals();
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', P); g.setAttribute('normal', base.attributes.normal); const A = new Float32Array(count * 4), B = new Float32Array(count * 4), C = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) { const big = i < 6, speck = i > 80; // specks drift over the mist all round, further out than the rest
    A.set([r() * TAU, speck ? r.range(0.4, 3.6) : r.range(0.5, 1) * r.range(0.6, 10), speck ? r.range(1.2, 3.3) : r.range(0.92, 1.4), speck ? r.range(0.12, 0.4) : r.range(0.65, 1.0)], i * 4); B.set([big ? r.range(0.2, 0.36) : speck ? r.range(0.018, 0.045) : 0.03 + 0.085 * r() ** 2, r.range(3, 15), r.range(2, 9), big ? 2 + r() : r()], i * 4); const v = new THREE.Vector3(r.gauss(), r.gauss(), r.gauss()).normalize(); C.set([v.x, v.y, v.z, r.range(5, 16)], i * 4); }
  g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); g.instanceCount = count;
  const u = { uBase: { value: new THREE.Vector3() }, uAge: { value: 0 }, uEnd: { value: 0 }, uFade: { value: 1 }, uSpin: { value: 7 }, uHaze: { value: 0 }, uSunDir: ctx.uniforms.uSunDir };
  const m = new THREE.ShaderMaterial({ ...PREMUL, depthWrite: true, uniforms: u,
    vertexShader: `attribute vec4 iA, iB, iC; uniform vec3 uBase; uniform float uAge, uEnd, uFade, uSpin; varying vec3 vN, vW; varying float vA, vS;\n${PROFILE}\n${HIDE}
    void main(){ float w = uSpin*iA.w, t = uAge - uEnd, e = uEnd, dr = (1.0-exp(-2.6*e))/2.6, y0 = iA.y + 0.35*sin(t*3.0 + iB.w*6.0), R = radiusAt(y0), r = R*iA.z, a = iA.x + w*t; vec3 p = vec3(r*cos(a), y0, -r*sin(a)), T = vec3(-sin(a), 0.0, -cos(a)), O = vec3(cos(a), 0.0, -sin(a));
      p += (T*w*r*0.62 + O*iB.y + vec3(0.0, iB.z, 0.0))*dr; p.y -= 3.2*e*e*(0.3 + fract(iB.w)); float on = (iB.w > 1.5 ? smoothstep(0.02, 0.12, e) : smoothstep(0.12 + 0.3*iB.w, 0.3 + 0.3*iB.w, uAge))*uFade; // the big ones only show when it breaks up
      if(p.y < 0.0) on = 0.0;
      float an = iC.w*uAge, c = cos(an), s = sin(an); vec3 k = iC.xyz; vec3 q = position*c + cross(k, position)*s + k*dot(k, position)*(1.0-c); vN = normal*c + cross(k, normal)*s + k*dot(k, normal)*(1.0-c);
      q *= iB.x; vec3 vd = mix(T, O, 0.4*min(e*4.0, 1.0)); q += vd*dot(q, vd)*0.9; // stretched along the flight, like motion blur
      vA = on*seen(p, cameraPosition - uBase, R*0.95); vS = fract(iB.w); vW = p; p += q*step(0.02, vA); gl_Position = projectionMatrix*viewMatrix*vec4(p + uBase, 1.0); }`,
    fragmentShader: `precision highp float; varying vec3 vN, vW; varying float vA, vS; uniform vec3 uSunDir; uniform float uHaze; void main(){ if(vA < 0.02) discard; vec3 n = normalize(vN); float f = max(dot(n, normalize(vec3(-vW.x, 1.5, -vW.z))), 0.0), s = max(dot(n, uSunDir), 0.0);
      vec3 c = vec3(0.035,0.024,0.045)*(0.6+vS) + vec3(0.16,0.06,0.30)*f + vec3(0.30,0.20,0.15)*s*0.5; c = mix(c, vec3(0.33,0.19,0.52), uHaze); gl_FragColor = vec4(c, 1.0)*vA; }` });
  return { mesh: add(ctx, g, m, 25), u };
}
