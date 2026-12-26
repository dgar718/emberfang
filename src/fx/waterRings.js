// Marks on the water surface: foam rings that run outwards and thin glinting ripples. Flat instanced quads just above the floor.
import * as THREE from 'three';
import { Pool } from './waterPool.js';

const VERT = /* glsl */ `
attribute vec4 iA, iB, iC; // iA: x, z, birth, life | iB: start radius, end radius, strength, kind (0 ripple, 1 foam) | iC: band width in m, random, cyan, softness of the growth
uniform float uNow; varying vec2 vP; varying vec4 vK; varying vec4 vB; varying vec3 vW;
void main(){ float age = uNow - iA.z, k = age/max(iA.w, 1e-3); vP = vec2(0.0); vK = vB = vec4(0.0); vW = vec3(0.0); gl_Position = vec4(2.0, 2.0, 2.0, 1.0); if(age < 0.0 || k >= 1.0) return;
  float g = 1.0 - pow(1.0 - k, iC.w), R = mix(iB.x, iB.y, g), O = R + iC.x*2.5; vP = position.xy*O; vW = vec3(iA.x + vP.x, 0.02 + 0.004*iB.w, iA.y + vP.y); vK = vec4(k, R, iB.z, iB.w); vB = iC; gl_Position = projectionMatrix*viewMatrix*vec4(vW, 1.0); }`;
const FRAG = /* glsl */ `
precision highp float; varying vec2 vP; varying vec4 vK; varying vec4 vB; varying vec3 vW; uniform sampler2D uSpray; uniform vec3 uSunDir, uCamPos, uSunCol, uAmb, uCyan;
void main(){ float r = length(vP), k = vK.x, R = vK.y; vec2 n = vP/max(r, 1e-3); vec4 t = texture2D(uSpray, vW.xz*0.31 + vB.y), t2 = texture2D(uSpray, vW.xz*0.83 + vB.y*3.0); float rr = r + (t.b - 0.6)*vB.x*1.1; float a; vec3 c; vec3 rd = normalize(vW - uCamPos); float ph = max(dot(rd, uSunDir), 0.0);
  if(vK.w > 0.5){ float front = smoothstep(R + vB.x*0.35, R - vB.x*0.25, rr), trail = smoothstep(R - vB.x*3.6, R, rr); a = front*trail*trail; float th = mix(0.32, 0.86, k); a *= smoothstep(th, th + 0.32, t.b*0.62 + t2.b*0.38 + 0.18*trail - 0.06 + 0.12*t2.r); a *= (1.0 - k)*smoothstep(0.02, 0.18, k)*vK.z; c = (uAmb*1.2 + uSunCol*(0.42 + 1.1*ph*ph))*(0.75 + 0.5*t2.b + 0.35*t2.a); }
  else { float s = 0.0; for(int i = 0; i < 3; i++){ float q = (r - R*(1.0 - 0.27*float(i)))/vB.x; s += (exp(-q*q*4.0) - 0.45*exp(-(q-1.1)*(q-1.1)*3.0))*(1.0 - 0.3*float(i)); } float side = 0.35 + 0.65*max(0.0, dot(n, normalize(uSunDir.xz))); a = clamp(abs(s), 0.0, 1.0)*(1.0 - k)*vK.z*side; c = s > 0.0 ? (uAmb*1.4 + uSunCol*(0.5 + 2.4*ph*ph)) : vec3(0.02, 0.025, 0.03); a *= s > 0.0 ? 1.0 : 0.6; }
  c = mix(c, uCyan, vB.z); if(a < 0.004) discard; gl_FragColor = vec4(c*a, a); }`;

export class Rings {
  constructor(ctx, spray, shared, { max = 24, order = 1 } = {}) {
    const g = this.geometry = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 2, 1, 0, 3, 2]); this.pool = new Pool(g, ['iA', 'iB', 'iC'], max);
    this.uniforms = { uNow: { value: 0 }, uSpray: { value: spray }, uSunDir: ctx.uniforms.uSunDir, uCamPos: ctx.uniforms.uCamPos, uSunCol: shared.uSunCol, uAmb: shared.uAmb, uCyan: shared.uCyan };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor })); this.mesh.frustumCulled = false; this.mesh.renderOrder = order; ctx.noReflect(this.mesh); ctx.fx.add(this.mesh);
  }
  emit({ x, z, r0 = 0.05, r1 = 1, life = 1, strength = 0.5, foam = 0, width = 0.06, cyan = 0, curve = 1.6, delay = 0 }) {
    const p = this.pool, i = p.take(delay + life); p.set(i, 0, x, z, p.now + delay, life); p.set(i, 1, r0, r1, strength, foam); p.set(i, 2, width, Math.random() * 7, cyan, curve);
  }
  update(dt) { this.mesh.visible = this.pool.update(dt); this.uniforms.uNow.value = this.pool.now; }
  clear() { this.pool.clear(); }
}
