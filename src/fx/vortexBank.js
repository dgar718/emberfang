// The violet fog bank that races out over the water from the foot of the funnel: a low ray-marched disc with a rolling front.
// Early on the front is crisp with a bright line where it touches the water, later it is soft and fluffy.
import * as THREE from 'three';
import { blueNoise } from './vortexNoise.js';
import { streakTexture } from './vortexFunnel.js';

const FRAG = /* glsl */ `
precision highp float; precision highp sampler2D; precision highp sampler3D; varying vec3 vW;
uniform vec3 uBase, uHero; uniform vec2 uAxis; uniform sampler2D uDepthTex, uBlue, uStreak; uniform sampler3D uNoise3D; uniform vec2 uResolution; uniform float uAge, uFront, uCrisp, uDens, uCore, uTurn, uHigh, uLate, uFill, uSquash, uClear, uIsReflection;
vec2 sq(vec2 v){ return v + uAxis*(dot(v, uAxis)*uSquash); } // the front is an ellipse: distances towards the camera count more
void main(){
  vec3 ro = cameraPosition - uBase, rd = normalize(vW - cameraPosition), fw = -vec3(viewMatrix[0].z, viewMatrix[1].z, viewMatrix[2].z); float tScene = texture2D(uDepthTex, gl_FragCoord.xy/uResolution).r/max(dot(rd, fw), 1e-3);
  float iy = 1.0/(abs(rd.y) > 1e-4 ? rd.y : 1e-4), ya = -ro.y*iy, yb = (uHigh-ro.y)*iy, tA = max(0.1, min(ya, yb)), tB = max(ya, yb);
  { vec2 o = sq(ro.xz), d = sq(rd.xz); float A = max(dot(d, d), 1e-5), B = dot(o, d), Rm = uFront + mix(6.5, 2.2, uCrisp), D = B*B - A*(dot(o, o) - Rm*Rm); if(D < 0.0) discard; D = sqrt(D); tA = max(tA, (-B-D)/A); tB = min(tB, (-B+D)/A); }
  float A = max(dot(rd.xz, rd.xz), 1e-5), B = dot(ro.xz, rd.xz), c0 = dot(ro.xz, ro.xz);
  // the funnel hides what is behind it: rays through its foot stop there, rays beside it lose their far half gradually (no seam)
  float tc = -B/A, la = sqrt(max(c0 - B*B/A, 0.0)), beside = uCore > 0.0 ? smoothstep(0.75, 1.5, la/uCore) : 1.0; if(uCore > 0.0 && tc > 0.0){ float cut = tc - sqrt(max(uCore*uCore - la*la, 0.0))/sqrt(A)*0.75; tB = min(tB, mix(cut + 1.0, max(tB, cut + 1.0), beside)); }
  bool floorHit = tScene < tB + 0.3; tB = min(tB, tScene); if(tB <= tA) discard;
  float j = fract(texelFetch(uBlue, (ivec2(gl_FragCoord.xy) + 17) & 63, 0).r + fract(uAge*31.3)), len = min(tB - tA, 30.0), T = 1.0, pt = tA, pd = 0.0; vec3 L = vec3(0.0), pc = vec3(0.0); float grow = sqrt(8.0/max(uFront, 5.0));
  vec3 hc = uHero + vec3(0.0, 1.0, 0.0) - ro; float th = dot(hc, rd), win = uClear*(1.0 - smoothstep(0.75, 1.9, length((hc - rd*th)*vec3(1.0, 0.7, 1.0))));
  float N = uIsReflection > 0.5 ? 8.0 : 20.0; for(float i=0.0;i<=N;i+=1.0){
    float f = min((i + j*0.9)/N, 1.0), t = tA + len*f*mix(f, 1.0, 0.4); vec3 p = ro + rd*t; float r = length(p.xz), rf = length(sq(p.xz)); if(rf > uFront + mix(6.5, 2.2, uCrisp) || p.y > uHigh*1.1){ pt = t; pd = 0.0; continue; }
    float a = uTurn*6.2831853*exp(-max(r-6.0, 0.0)*0.22)*0.35, ca = cos(a), sa = sin(a); vec2 xz = mat2(ca, -sa, sa, ca)*p.xz*grow; // the pattern turns with the funnel and spreads with the front
    float n0 = texture(uNoise3D, vec3(xz*0.05 + 0.2, uAge*0.12)).r, n = texture(uNoise3D, vec3(xz*0.15, p.y*0.30*grow + uAge*0.2)).r; n = 0.5 + (n - 0.5)*mix(1.0, 0.35, smoothstep(0.5, 1.8, t - pt)); // detail finer than the step would only turn into grain
    float far = smoothstep(6.0 - 2.0*uFill, 12.0 - 2.0*uFill, r), edge = 1.0 - smoothstep(uFront*mix(0.76, 0.92, uCrisp), uFront, rf + (n0-0.5)*mix(11.0, 3.0, uCrisp) + (n-0.5)*mix(5.0, 1.6, uCrisp) + p.y*mix(1.6, 0.7, uCrisp));
    float h = mix(uHigh*(0.66 + 0.25*uFill), 2.9*(0.34 + 1.9*max(n0-0.36, 0.0))*(1.0 - 0.45*uCrisp), far) + (n-0.45)*2.0; // billows of different height; after the collapse a dome of haze round the beast
    float d = (t > tc ? beside : 1.0)*uDens*edge*(1.0 - smoothstep(0.1*h, h, p.y + 0.12))*mix(mix(0.16, 0.7, uFill), 0.16 + 2.0*smoothstep(0.36, 0.66, n*0.7 + n0*0.3), far); // thin near the foot, so the streaks of the funnel show down to the water
    d *= (1.0 - uLate*0.80*smoothstep(6.5, 10.5, r))*(1.0 - win*(1.0 - smoothstep(th - 0.2, th + 0.7, t))); // once the front has passed, only the ring round the funnel stays thick and the water shows again
    float band = textureLod(uStreak, vec2(atan(-p.z, p.x)*0.3183 - uTurn*1.2, r*0.10 - uAge*0.35 + p.y*0.05), 3.0).r - 0.5; band *= smoothstep(0.25, 0.85, abs(dot(p.xz, rd.xz))/(r*sqrt(A))); // long arcs, seen as flat streaks; not where the ray runs along them
    float up = clamp(p.y/max(h, 0.2), 0.0, 1.0), near = smoothstep(17.0, 5.0, r); vec3 c = mix(vec3(0.30,0.193,0.50), vec3(0.445,0.225,0.90), near*0.8 + 0.2*up)*mix(vec3(1.0), vec3(1.08,1.32,1.02), uLate)*(1.0 - 0.18*uFill*(1.0-far))*(0.82 + 0.3*up + 1.5*(n-0.48) + 0.8*(n0-0.5) + 0.12*near + 0.95*band);
    float a1 = 1.0 - exp(-0.5*(d + pd)*(t - pt)); L += T*a1*(c*d + pc*pd)/max(d + pd, 1e-4); T *= 1.0-a1; pt = t; pd = d; pc = c; if(T < 0.02) break; }
  // bright rim on the water under the leading edge
  if(floorHit && uCrisp > 0.01){ vec3 p = ro + rd*tB; if(p.y < 0.12){ float r = length(sq(p.xz)), n0 = texture(uNoise3D, vec3(p.xz*0.05*grow + 0.2, uAge*0.12)).r; float x = r + (n0-0.5)*3.0 - uFront*0.975; float l = exp(-x*x*(x > 0.0 ? 40.0 : 3.0))*(tB > tc ? beside : 1.0); L += T*vec3(0.78,0.42,1.33)*l*0.6*uCrisp*min(uDens, 1.0); T *= 1.0 - 0.5*l*uCrisp; } }
  if(T > 0.997) discard; gl_FragColor = vec4(L, 1.0-T); }`;

export function createBank(ctx, res) {
  const U = ctx.uniforms, u = { uBase: { value: new THREE.Vector3() }, uDepthTex: U.uDepthTex, uResolution: { value: res }, uNoise3D: U.uNoise3D, uIsReflection: U.uIsReflection, uBlue: { value: blueNoise(ctx) }, uStreak: { value: streakTexture(ctx) }, uLate: { value: 0 }, uFill: { value: 0 }, uAxis: { value: new THREE.Vector2(0, 1) }, uSquash: { value: 0.8 }, uAge: { value: 0 }, uFront: { value: 6 }, uCrisp: { value: 1 }, uDens: { value: 1 }, uCore: { value: 5 }, uTurn: { value: 0 }, uHigh: { value: 2.9 }, uHero: { value: new THREE.Vector3(0, 0, 99) }, uClear: { value: 0 } };
  const mat = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendEquation: THREE.AddEquation,
    vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }', fragmentShader: FRAG });
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 48).translate(0, 0.5, 0), mat); mesh.frustumCulled = false; mesh.renderOrder = 22; mesh.visible = false;
  return { mesh, u, set(base, front) { const a = u.uAxis.value, m = front + 7; u.uBase.value.copy(base); u.uFront.value = front; mesh.position.copy(base); mesh.rotation.y = Math.atan2(a.x, a.y); mesh.scale.set(m, u.uHigh.value, m / (1 + u.uSquash.value)); mesh.updateMatrixWorld(); } };
}
