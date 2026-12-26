// Shared GPU particles. Every particle is one instance; its whole flight is computed in the vertex shader from its launch values,
// so thousands cost almost nothing on the CPU. Emitting only writes one slot of a ring buffer (no allocation during play).
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';

const col = new THREE.Color();
const VERT = /* glsl */ `
attribute vec4 iPos, iVel, iA, iB, iCol; // iPos: xyz + birth | iVel: xyz + life | iA: size0, size1, gravity, drag | iB: angle, spin, seed, stretch | iCol: rgb + alpha
uniform float uNow, uFloor; varying vec2 vUv; varying vec4 vCol; varying float vK, vSeed, vZ; varying vec3 vWorld;
void main(){
  float age = uNow - iPos.w, k = age / max(iVel.w, 1e-4); vK = k; vSeed = iB.z; vCol = iCol; vUv = position.xy;
  if(k < 0.0 || k >= 1.0 || iVel.w <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vZ = 0.0; vWorld = vec3(0); return; }
  float d = iA.w, e = d > 1e-3 ? (1.0 - exp(-d*age))/d : age; vec3 p = iPos.xyz + iVel.xyz*e; vec3 v = iVel.xyz*exp(-d*age);
  float g = iA.z; p.y -= d > 1e-3 ? g*(age - e)/d : 0.5*g*age*age; v.y -= g*e;
  if(uFloor > -100.0 && p.y < uFloor) { p.y = uFloor; v *= 0.05; }
  float s = mix(iA.x, iA.y, OUT_SIZE(k)); vec4 mv = viewMatrix*vec4(p, 1.0); vec2 q;
  if(iB.w > 0.0){ vec3 vv = (viewMatrix*vec4(v, 0.0)).xyz; vec2 a = vv.xy - mv.xy*(vv.z/min(mv.z, -0.05)); float l = length(a); vec2 dir = l > 1e-4 ? a/l : vec2(0.0, 1.0); float len = s + l*iB.w; q = dir*position.y*len + vec2(dir.y, -dir.x)*position.x*s; }
  else { float a = iB.x + iB.y*age, c = cos(a), n = sin(a); q = mat2(c, n, -n, c)*position.xy*s; }
  mv.xy += q; vZ = -mv.z; vWorld = p; gl_Position = projectionMatrix*mv;
}`;

/**
 * new Particles(ctx, {
 *   max: 512,            ring size: the oldest particle is overwritten when it is full
 *   shade: GLSL,         vec4 shade(vec2 p, float k, float seed, vec4 c)   p: -1..1 on the quad, k: age 0..1, c: colour and alpha from emit
 *                        returns straight (not premultiplied) linear HDR rgb and alpha. Default: soft round dot fading out.
 *   add: 0..1,           1 = additive (light), 0 = normal alpha blending (smoke, water, dust). Values in between mix.
 *   soft: 0.25,          metres over which it fades where it meets solid geometry (0 = off)
 *   floor: 0 | null,     particles stop at this height (null = fall through)
 *   sizeCurve: 'k',      GLSL expression of k giving the blend from size to size2 (default ease-out 'k*(2.0-k)')
 *   scene: ctx.fx,       ctx.distort for refraction: then return the screen offset in rg (about 0.01) and alpha 1
 *   order: 0,            renderOrder inside the effects scene
 *   uniforms: {}         extra uniforms for shade (declare them yourself inside the GLSL string)
 * })
 * p.emit({ x,y,z, vx,vy,vz, life, size, size2, gravity, drag, angle, spin, stretch, color, alpha, seed })   (or pos/vel vectors)
 *   stretch = seconds of motion the sprite is elongated by, e.g. 0.03 for sparks and droplets.
 * p.update(dt) once per frame, p.clear() on reset.
 */
export class Particles {
  constructor(ctx, { max = 512, shade = null, add = 0, soft = 0.25, floor = null, sizeCurve = 'k*(2.0-k)', scene = null, order = 0, uniforms = {}, near = 0.35 } = {}) {
    this.max = max; this.head = 0; this.now = 0; this.high = 0; this.deadline = -1; const g = this.geometry = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = 0; this.a = {};
    for (const n of ['iPos', 'iVel', 'iA', 'iB', 'iCol']) { const a = this.a[n] = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); }
    this.uniforms = { uNow: { value: 0 }, uFloor: { value: floor === null ? -1000 : floor }, uAdd: { value: add }, uSoft: { value: soft }, uNear: { value: near }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution, uTime: ctx.uniforms.uTime, uSunDir: ctx.uniforms.uSunDir, ...uniforms };
    const m = this.material = new THREE.ShaderMaterial({ uniforms: this.uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: scene === ctx.distort ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation, vertexShader: VERT.replace('OUT_SIZE(k)', `(${sizeCurve})`),
      fragmentShader: `precision highp float; precision highp sampler2D; varying vec2 vUv; varying vec4 vCol; varying float vK, vSeed, vZ; varying vec3 vWorld; uniform float uAdd, uSoft, uNear, uTime; uniform sampler2D uDepthTex; uniform vec2 uResolution; uniform vec3 uSunDir;\n${NOISE}\n${shade || 'vec4 shade(vec2 p, float k, float seed, vec4 c){ float d = max(0.0, 1.0 - dot(p,p)); return vec4(c.rgb, c.a*d*d*(1.0-k)); }'}
      void main(){ vec4 c = shade(vUv, vK, vSeed, vCol); float a = clamp(c.a, 0.0, 1.0); if(uSoft > 0.0){ float z = texture2D(uDepthTex, gl_FragCoord.xy*${scene && scene === ctx.distort ? '4.0' : '1.0'}/uResolution).r; a *= clamp((z - vZ)/uSoft, 0.0, 1.0); } a *= smoothstep(uNear*0.4, uNear, vZ); if(a < 0.002) discard; gl_FragColor = vec4(c.rgb*a, a*(1.0-uAdd)); }` });
    const o = this.mesh = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = order; (scene || ctx.fx).add(o);
  }
  emit(o) {
    const i = this.head, k = i * 4, a = this.a, life = o.life ?? 1; this.head = (i + 1) % this.max; this.high = Math.max(this.high, i + 1); const P = o.pos, W = o.vel;
    let b = a.iPos.array; b[k] = o.x ?? P?.x ?? 0; b[k + 1] = o.y ?? P?.y ?? 0; b[k + 2] = o.z ?? P?.z ?? 0; b[k + 3] = this.now - (o.age || 0);
    b = a.iVel.array; b[k] = o.vx ?? W?.x ?? 0; b[k + 1] = o.vy ?? W?.y ?? 0; b[k + 2] = o.vz ?? W?.z ?? 0; b[k + 3] = life;
    b = a.iA.array; b[k] = o.size ?? 0.1; b[k + 1] = o.size2 ?? o.size ?? 0.1; b[k + 2] = o.gravity ?? 0; b[k + 3] = o.drag ?? 0;
    b = a.iB.array; b[k] = o.angle ?? Math.random() * 6.283; b[k + 1] = o.spin ?? 0; b[k + 2] = o.seed ?? Math.random(); b[k + 3] = o.stretch ?? 0;
    b = a.iCol.array; if (o.color?.isColor) col.copy(o.color); else col.set(o.color ?? 0xffffff); const g = o.gain ?? 1; b[k] = col.r * g; b[k + 1] = col.g * g; b[k + 2] = col.b * g; b[k + 3] = o.alpha ?? 1;
    for (const n in a) { a[n].addUpdateRange(k, 4); a[n].needsUpdate = true; } this.deadline = Math.max(this.deadline, this.now + life); this.geometry.instanceCount = this.high; return i;
  }
  update(dt) { this.now += dt; this.uniforms.uNow.value = this.now; if (this.now > this.deadline) { this.geometry.instanceCount = 0; this.high = 0; this.head = 0; if (this.now > 2000) this.now = 0, this.deadline = -1; } }
  clear() { this.a.iVel.array.fill(0); this.a.iVel.clearUpdateRanges(); this.a.iVel.needsUpdate = true; this.geometry.instanceCount = 0; this.high = this.head = 0; this.deadline = -1; }
}
