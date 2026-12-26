// Sky: gradient dome with a panorama of ray-marched cumulus baked once at load, plus the sun itself (disc and glare live in ctx.fx,
// so they never reach the image-based lighting).
import * as THREE from 'three';
import { LAYOUT } from './layout.js';
import { blit } from '../lib/texgen.js';

const RAD = Math.PI / 180, dirOf = (az, el, out = new THREE.Vector3()) => out.set(Math.sin(az * RAD) * Math.cos(el * RAD), Math.sin(el * RAD), -Math.cos(az * RAD) * Math.cos(el * RAD));
/** Direction of the visible sun disc: lower than the key light, so that from the opening camera it glints under the big branch of the cliff tree. */
export const SUN_VISIBLE = dirOf(LAYOUT.sun.azimuth - 2.4, 16.2);

// Sky radiance without sun or clouds. Shared with everything that fades into the sky.
export const SKY_GLSL = /* glsl */ `
vec3 skyBase(vec3 d, vec3 sunV){ float h = max(d.y, 0.0), s = max(dot(d, sunV), 0.0);
  vec3 c = mix(vec3(0.86, 0.96, 1.42), vec3(0.42, 0.66, 1.38), smoothstep(0.03, 0.30, h)); c = mix(c, vec3(0.25, 0.44, 1.02), smoothstep(0.26, 0.9, h));
  c *= 0.84 + 0.22*s*s*s; c += vec3(0.10, 0.12, 0.15)*pow(s, 12.0) + vec3(0.62, 0.42, 0.20)*pow(s, 60.0); return c; }`;

// Panorama mapping: azimuth across, square root of elevation up (more pixels near the horizon).
const PANO = /* glsl */ `vec2 panoUV(vec3 d){ return vec2(atan(d.x, -d.z)*0.15915494 + 0.5, sqrt(max(asin(clamp(d.y, 0.0, 1.0)), 0.0)*0.63661977)); }`;

const CLOUDS = /* glsl */ `
precision highp float; precision highp sampler3D; varying vec2 vUv; uniform sampler3D tN; uniform vec3 uSun; uniform vec4 uPuff[12];
const float LO = 1.0, HI = 1.9;
float n3(vec3 p){ return texture(tN, p).r; }
float cover(vec3 d){ float el = asin(d.y)*57.29578, az = atan(d.x, -d.z)*57.29578; float c = 0.34*(1.0 - smoothstep(6.0, 13.0, el)) + 0.21*(1.0 - smoothstep(14.0, 40.0, el)) + 0.10;
  c += 0.07*sin(az*0.0523599 + 1.3)*sin(az*0.0349066 - 0.7);   // whole periods round the horizon
  for(int i=0;i<12;i++){ vec4 q = uPuff[i]; if(q.z <= 0.0) continue; float da = az - q.x; da -= 360.0*floor((da + 180.0)/360.0); vec2 e = vec2(da, el - q.y)/vec2(q.z, q.z*0.42); if(el < q.y) e.y *= 0.6; c += q.w*exp(-dot(e, e)); }
  return c; }
// rounded heaps: broad shapes, then lobes whose creases are cut away, then fine wisps
float dens(vec3 p, float cv, bool fine){ float h = (p.y - LO)/(HI - LO); if(h <= 0.0 || h >= 1.0) return 0.0;
  float b = n3(p*vec3(0.24, 0.28, 0.24) + 0.13)*0.60 + n3(p*vec3(0.61, 0.70, 0.61) + 0.41)*0.40; float shape = smoothstep(0.0, 0.12, h)*(1.0 - smoothstep(0.18, 1.0, h));
  float d = b + cv - 1.03 + 0.34*(shape - 1.0); if(d <= -0.16) return 0.0;
  if(fine){ float e = abs(n3(p*vec3(1.25, 1.4, 1.25) + 0.7)*2.0 - 1.0), f = abs(n3(p*vec3(2.9, 3.1, 2.9) + 0.2)*2.0 - 1.0), g = n3(p*vec3(6.1, 6.4, 6.1)); d += (e*0.30 + f*0.15 - 0.13) - g*0.05; } else d += 0.02;
  return clamp(d*6.5, 0.0, 1.0); }
void main(){
  float el = vUv.y*vUv.y*1.5707963, az = (vUv.x - 0.5)*6.2831853; vec3 d = vec3(sin(az)*cos(el), sin(el), -cos(az)*cos(el));
  if(el < 0.012){ gl_FragColor = vec4(0.0); return; }
  float t0 = LO/d.y, t1 = min(HI/d.y, t0 + 11.0), cv = cover(d); const int N = 110; float dt = (t1 - t0)/float(N), T = 1.0; vec2 L = vec2(0.0); float j = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float mu = dot(d, uSun), ph = 0.55 + 0.45*pow(max(mu, 0.0), 6.0)*1.6;
  for(int i=0;i<N;i++){ vec3 p = d*(t0 + (float(i) + j)*dt); float k = dens(p, cv, true); if(k <= 0.002) continue;
    float s = 0.0, st = 0.05; vec3 q = p; for(int m=0;m<5;m++){ q += uSun*st; s += dens(q, cv, m < 2)*st; st *= 1.7; }
    float sun = exp(-s*7.0)*0.70 + exp(-s*1.4)*0.30; float powder = 1.0 - exp(-k*3.2); float h = (p.y - LO)/(HI - LO);
    float a = 1.0 - exp(-k*dt*11.0); L += T*a*vec2(sun*mix(0.7, 1.0, powder)*ph, 0.42 + 0.58*smoothstep(0.0, 0.55, h)); T *= 1.0 - a; if(T < 0.012) break; }
  float al = 1.0 - T; al *= smoothstep(0.02, 0.07, el); vec2 col = al > 1e-3 ? clamp(L/max(1.0 - T, 1e-3), 0.0, 1.0) : vec2(0.6);
  // thin streaks of high cloud, combed by the wind; only well above the hills
  vec2 c = d.xz/(d.y + 0.16); c = vec2(c.x*0.77 + c.y*0.64, c.y*0.77 - c.x*0.64); c.y += 0.25*n3(vec3(c*0.13, 0.2)); float veil = n3(vec3(c*vec2(0.055, 0.09), 0.61)), hair = n3(vec3(c*vec2(0.09, 0.62), 0.33))*0.6 + n3(vec3(c*vec2(0.21, 1.7), 0.83))*0.4;
  float ci = smoothstep(0.50, 0.78, veil)*smoothstep(0.32, 0.72, hair)*0.36*smoothstep(0.46, 0.80, el); float full = 1.0 - (1.0 - al)*(1.0 - ci); col = full > 1e-3 ? mix(vec2(0.62, 0.55), col, al/full) : col; gl_FragColor = vec4(col, 0.0, full); }`;

export function createSky(ctx) {
  const { renderer: r, uniforms: U } = ctx, W = 4096, H = 1024;
  const pano = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.ClampToEdgeWrapping });
  // Cloud banks where the clip has them (azimuth, elevation, size in degrees, strength): inside the ring, right of it, low on the left.
  const puffs = [[3.6, 15.0, 3.4, 0.30], [9.4, 17.6, 4.4, 0.20], [12.4, 14.6, 3.6, 0.26], [22, 19.6, 7, 0.24], [-3.5, 12.5, 5, 0.22], [17.5, 13.6, 4, 0.22], [-60, 14, 14, 0.2], [80, 15, 14, 0.2], [130, 18, 16, 0.22], [178, 15, 18, 0.24], [-120, 17, 16, 0.22], [-160, 22, 10, 0.16]];
  const m = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: CLOUDS, depthTest: false, depthWrite: false, uniforms: { tN: U.uNoise3D, uSun: { value: U.uSunDir.value }, uPuff: { value: Array.from({ length: 12 }, (_, i) => new THREE.Vector4(...(puffs[i] || [0, 0, 0, 0]))) } } });
  blit(r, m, pano); m.dispose();

  const sky = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 3), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { tPano: { value: pano.texture }, uSunV: { value: SUN_VISIBLE }, uTime: U.uTime },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*vec4(mat3(viewMatrix)*position, 1.0); gl_Position = p.xyww; }',  // always exactly on the far plane
    fragmentShader: `precision highp float; varying vec3 vD; uniform sampler2D tPano; uniform vec3 uSunV; uniform float uTime;\n${PANO}\n${SKY_GLSL}
    void main(){ vec3 d = normalize(vD), c = skyBase(d, uSunV); vec2 uv = panoUV(d); vec4 k = texture2D(tPano, uv + vec2(uTime*0.000028, 0.0)); float s = max(dot(d, uSunV), 0.0);
      vec3 lit = mix(vec3(1.70, 1.62, 1.62), vec3(2.3, 1.95, 1.5), pow(s, 10.0)), amb = vec3(0.98, 0.98, 1.20); vec3 cl = lit*k.r + amb*k.g; float hz = smoothstep(0.02, 0.22, d.y); cl = mix(c*1.12, cl, 0.4 + 0.6*hz); c = mix(c, cl, k.a*(0.6 + 0.4*hz));
      c = mix(vec3(0.62, 0.66, 0.74)*(0.85 + 0.4*s*s), c, smoothstep(-0.06, 0.03, d.y)); gl_FragColor = vec4(c, 1.0); }` }));
  sky.frustumCulled = false; sky.renderOrder = 1000; sky.matrixAutoUpdate = false; ctx.scene.add(sky);

  // The sun: a small hot disc tested against real depth, and a soft glare whose strength follows how much of the disc is uncovered.
  const quad = new THREE.PlaneGeometry(2, 2), at = SUN_VISIBLE.clone().multiplyScalar(620);
  const sunVert = (glare) => `uniform vec3 uAt; uniform float uSize; uniform vec2 uResolution; uniform sampler2D uDepthTex; varying vec2 v; varying float vK; void main(){ v = position.xy; vec4 c = projectionMatrix*viewMatrix*vec4(uAt, 1.0); vK = 1.0;
    ${glare ? `if(c.w > 0.0){ float o = 0.0; vec2 n = c.xy/c.w*0.5 + 0.5; for(int i=0;i<20;i++){ float a = float(i)*2.39996, q = sqrt((float(i) + 0.5)/20.0)*0.030; vec2 u = n + vec2(cos(a)*uResolution.y/uResolution.x, sin(a))*q; o += u.x < 0.0 || u.x > 1.0 || u.y < 0.0 || u.y > 1.0 ? 0.55 : textureLod(uDepthTex, u, 0.0).r > 500.0 ? 1.0 : 0.0; } vK = 0.10 + 0.90*smoothstep(0.0, 0.55, o/20.0); } else { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }` : ''}
    vec4 mv = viewMatrix*vec4(uAt, 1.0); mv.xy += position.xy*uSize; gl_Position = projectionMatrix*mv; ${glare ? 'gl_Position.z = 0.0;' : ''} }`;
  const add = (size, frag, glare, order) => { const o = new THREE.Mesh(quad, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: !glare, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: { uAt: { value: at }, uSize: { value: size }, uResolution: U.uResolution, uDepthTex: U.uDepthTex }, vertexShader: sunVert(glare), fragmentShader: `precision highp float; varying vec2 v; varying float vK; void main(){ float r = length(v); ${frag} }` })); o.frustumCulled = false; o.renderOrder = order; ctx.fx.add(o); return o; };
  add(620 * 0.14, 'float a = 1.0 - smoothstep(0.0, 0.2, r), h = max(0.0, 1.0 - r); float disc = 1.0 - smoothstep(0.01, 0.11, r); disc *= disc; gl_FragColor = vec4(vec3(42.0, 30.0, 15.0)*disc + vec3(4.0, 2.4, 1.0)*a*a + vec3(1.85, 1.32, 0.70)*h*h*0.85, h*h*0.85);', false, -20);   // only where the sky shows: turns the gaps in the crown to burning gold
  add(620 * 0.30, 'float a = max(0.0, 1.0 - r); gl_FragColor = vec4((vec3(1.0, 0.58, 0.22)*pow(a, 6.0)*0.6 + vec3(0.055, 0.031, 0.012)*a*a)*vK, 0.0);', true, 30);
  return { sky, pano, update() {} };
}
