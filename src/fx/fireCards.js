// Single flames: a fixed set of camera-facing cards cut from the baked flame simulation (fireTile.js). Each one is a rolling vortex, so its
// flame winds up into a hook and tears off as it cools. Used for the curls off the jet's foot, licks round the shield and the last torn pieces.
import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec4 iA, iB, iC; // iA: start + birth | iB: velocity + life | iC: size at birth, size at the end, roll in turns, heat
uniform float uNow; varying vec2 vP; varying float vK, vAge, vSeed, vRoll, vHeat, vZ, vY;
void main(){
  float age = uNow - iA.w, k = age/max(iB.w, 1e-3); vP = position.xy*1.25; vK = k; vAge = age; vSeed = fract(iA.w*7.31 + iA.x*3.7); vHeat = iC.w; vZ = 0.0; vY = 0.0; vRoll = 0.0;
  if(k < 0.0 || k >= 1.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float e = (1.0 - exp(-1.5*age))/1.5, s = mix(iC.x, iC.y, k*(2.0 - k)); vec3 p = iA.xyz + iB.xyz*e; p.y = max(p.y + 0.5*age*age, s*0.55);
  vec4 mv = viewMatrix*vec4(p, 1.0); float side = (viewMatrix*vec4(iB.xyz, 0.0)).x; vRoll = -sign(side)*iC.z*6.2832*k; vP.x *= side < 0.0 ? -1.0 : 1.0; mv.xy += position.xy*1.25*s; vZ = -mv.z; vY = (transpose(viewMatrix)*(mv - viewMatrix[3])).y; gl_Position = projectionMatrix*mv; }`;
const FRAG = /* glsl */ `
precision highp float; precision highp sampler3D; precision highp sampler2D; varying vec2 vP; varying float vK, vAge, vSeed, vRoll, vHeat, vZ, vY; uniform sampler3D uTile; uniform sampler2D uDepthTex; uniform vec2 uResolution;
RAMP
void main(){
  float r = length(vP); if(r > 1.24) discard; float a = abs(vRoll)*exp(-r*r*1.7) - 0.5*vK, c = cos(a), s = sin(a); vec2 q = mat2(c, s, -s, c)*vP;      // the middle turns further than the rim
  vec2 sd = vec2(vSeed, vSeed*5.3); float n = textureLod(uTile, vec3(q*0.30 + sd, vAge*0.5 + vSeed*3.0), 0.5).r, f = textureLod(uTile, vec3(q*0.70 + n*0.12 + sd*2.1, vAge*0.9 + vSeed), 1.2).r, g = textureLod(uTile, vec3(q*1.5 + f*0.10 + sd*3.7, vAge*1.3 + vSeed), 1.8).r;
  float body = 1.0 - smoothstep(0.15, 1.12, length(vP*vec2(0.92, 1.12) + vec2(-0.10, 0.18)) + (0.45 - n)*0.45);
  float h = body*0.78 + (n - 0.45)*0.42 + (f - 0.45)*0.46 + (g - 0.45)*0.22 - 0.12 - 0.12*vP.y; h *= vHeat*smoothstep(0.0, 0.12, vK); h -= vK*vK*0.80; if(h < 0.02) discard;
  float al = (0.35*smoothstep(0.02, 0.40, h) + 0.60*smoothstep(0.20, 0.80, h))*clamp((textureLod(uDepthTex, gl_FragCoord.xy/uResolution, 0.0).r - vZ)/0.5 + 0.35, 0.0, 1.0)*smoothstep(3.0, 7.0, vZ)*smoothstep(-0.02, 0.15, vY)*smoothstep(1.22, 0.95, r); gl_FragColor = vec4(ramp(min(h*0.85, 0.74))*al, al*0.8); }`;

export class FireCards {
  constructor(ctx, tile, ramp, max = 26) {
    this.max = max; this.head = 0; this.now = 0; this.until = -1; const g = this.g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.instanceCount = max;
    this.a = ['iA', 'iB', 'iC'].map((n) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4); a.setUsage(THREE.DynamicDrawUsage); g.setAttribute(n, a); return a; });
    this.u = { uNow: { value: 0 }, uTile: { value: tile }, uDepthTex: ctx.uniforms.uDepthTex, uResolution: ctx.uniforms.uResolution };
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG.replace('RAMP', ramp), transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = -9.2; this.mesh.visible = false; ctx.fx.add(this.mesh);
  }
  /** x,y,z start; vx,vy,vz velocity; life; size from s0 to s1 (half width, metres); roll in turns; heat about 1 */
  emit(x, y, z, vx, vy, vz, life, s0, s1, roll = 0.8, heat = 1) {
    const i = this.head * 4, [A, B, C] = this.a; this.head = (this.head + 1) % this.max; A.array[i] = x; A.array[i + 1] = y; A.array[i + 2] = z; A.array[i + 3] = this.now; B.array[i] = vx; B.array[i + 1] = vy; B.array[i + 2] = vz; B.array[i + 3] = life; C.array[i] = s0; C.array[i + 1] = s1; C.array[i + 2] = roll; C.array[i + 3] = heat;
    for (const a of this.a) a.needsUpdate = true; this.until = Math.max(this.until, this.now + life);
  }
  update(dt) { this.now += dt; this.u.uNow.value = this.now; this.mesh.visible = this.now < this.until; if (!this.mesh.visible && this.now > 500) this.clear(); }
  clear() { this.a[1].array.fill(0); this.a[1].needsUpdate = true; this.now = 0; this.until = -1; this.head = 0; this.mesh.visible = false; }
}
