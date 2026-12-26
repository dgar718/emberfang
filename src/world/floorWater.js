// Interactive water: a damped wave equation on a height field over the whole arena, advanced on the GPU in fixed steps.
// Footsteps and splashes are short oscillating sources, so each sends out a train of rings. Heights are centimetres.
import * as THREE from 'three';
import { rng, TAU } from '../lib/util.js';

const N = 768, SPAN = 40, H = 1 / 120, C = 1.7, MAXS = 16, DX = SPAN / N;   // grid, metres, step (s), wave speed (m/s), sources per step

export class Ripples {
  constructor(ctx) {
    this.r = ctx.renderer; this.rand = rng(99); const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false };
    this.rt = [new THREE.WebGLRenderTarget(N, N, o), new THREE.WebGLRenderTarget(N, N, o)]; this.cur = 0; this.acc = 0; this.calm = 9; this.list = Array.from({ length: 64 }, () => ({ on: false, x: 0, z: 0, r: 1, s: 0, t: 0, f: 3, life: 1 })); this.next = 0;
    this.uTex = { value: this.rt[0].texture }; this.src = Array.from({ length: MAXS }, () => new THREE.Vector4()); this.n = { value: 0 };
    this.mat = new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { tH: { value: null }, uS: { value: this.src }, uN: this.n }, vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `precision highp float; varying vec2 vUv; uniform sampler2D tH; uniform vec4 uS[${MAXS}]; uniform int uN;
      void main(){ vec2 e = vec2(1.0/${N}.0, 0.0); vec4 c = texture2D(tH, vUv); float l = texture2D(tH, vUv-e.xy).r, r = texture2D(tH, vUv+e.xy).r, d = texture2D(tH, vUv-e.yx).r, u = texture2D(tH, vUv+e.yx).r;
        vec2 P = (vUv-0.5)*${SPAN}.0; float rad = length(P), k = ${((C * H / DX) ** 2).toFixed(6)};
        float a = texture2D(tH, vUv-e.xx).r + texture2D(tH, vUv+e.xx).r + texture2D(tH, vUv+vec2(e.x,-e.x)).r + texture2D(tH, vUv+vec2(-e.x,e.x)).r; float lap = (4.0*(l+r+d+u) + a - 20.0*c.r)/6.0;  // round rings need the diagonals
        float shore = smoothstep(18.2, 19.4, rad); float h = c.r + (c.r-c.g)*(0.9915 - 0.06*shore) + k*lap; h *= 0.9988 - 0.05*shore;
        for(int i=0;i<${MAXS};i++){ if(i >= uN) break; vec2 q = (P-uS[i].xy)/uS[i].z; float m = dot(q,q); if(m < 6.0) h += uS[i].w*(1.0-m)*exp(-m); }
        gl_FragColor = vec4(clamp(h, -20.0, 20.0), c.r, (r-l)*${(0.5 / DX / 100).toFixed(6)}, (u-d)*${(0.5 / DX / 100).toFixed(6)}); }` });
    this.scene = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)), this.mat); this.scene.frustumCulled = false; this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.reset();
  }
  /** radius: size of the disturbance in metres, strength: 1 = a paw. Big ones break up into several sources that start a moment apart. */
  add(x, z, radius, strength) { const n = Math.min(9, Math.floor(radius * 2.2)); this._source(x, z, radius, strength, 0); for (let i = 1; i < n; i++) { const a = this.rand() * TAU, d = Math.sqrt(this.rand()) * Math.min(radius, 4) * 0.6; this._source(x + Math.cos(a) * d, z + Math.sin(a) * d, 0.25 + this.rand() * radius * 0.4, strength * 0.4, this.rand() * 0.3); } this.calm = 0; }
  _source(x, z, radius, strength, delay) { const s = this.list[this.next]; this.next = (this.next + 1) % this.list.length; s.on = true; s.x = x; s.z = z; s.r = Math.min(0.42, 0.105 + 0.066 * radius); s.s = strength; s.t = -delay; s.f = C / (s.r * 2.7); s.life = 2.3 / s.f; }
  update(dt) {
    if ((this.calm += dt) > 7) return; this.acc = Math.min(this.acc + dt, H * 6); if (this.acc < H) return; const r = this.r, old = r.getRenderTarget(), ac = r.autoClear; r.autoClear = false;
    while (this.acc >= H) {
      this.acc -= H; let n = 0; for (const s of this.list) { if (!s.on) continue; s.t += H; if (s.t > s.life) { s.on = false; continue; } if (s.t > 0 && n < MAXS) { const k = s.t / s.life; this.src[n++].set(s.x, s.z, s.r, -s.s * (0.2 + 0.03 / s.r) * Math.sin(TAU * s.f * s.t) * (1 - k)); } }
      this.n.value = n; this.mat.uniforms.tH.value = this.rt[this.cur].texture; this.cur ^= 1; r.setRenderTarget(this.rt[this.cur]); r.render(this.scene, this.cam);
    }
    r.setRenderTarget(old); r.autoClear = ac;
    this.uTex.value = this.rt[this.cur].texture;
  }
  reset() { const c = this.r.getRenderTarget(), col = new THREE.Color(), a = this.r.getClearAlpha(); this.r.getClearColor(col); this.r.setClearColor(0, 0); for (const t of this.rt) { this.r.setRenderTarget(t); this.r.clear(true, false, false); } this.r.setRenderTarget(c); this.r.setClearColor(col, a); for (const s of this.list) s.on = false; this.calm = 9; this.acc = 0; }
}
