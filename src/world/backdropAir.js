// Air shared by everything beyond the arena: mist that fills the valley and an exact inverse of the engine fog, so far things get the
// haze we want and not twice the haze.
import * as THREE from 'three';

/** Live copies of the engine's fog settings. Call sync(ctx) once per frame. */
export function airUniforms(ctx) {
  const v = (value) => ({ value }), L = ctx.look;
  return ctx.assets.backdropAir ||= { uFogP: v(new THREE.Vector4()), uFogC: v(L.fogColor), uFogS: v(L.fogSun), uFogM: v(1), uNoise3D: ctx.uniforms.uNoise3D, uTime: ctx.uniforms.uTime, uSunDir: ctx.uniforms.uSunDir, uMistC: v(new THREE.Color(0.26, 0.31, 0.41)), uMistL: v(new THREE.Color(0.60, 0.66, 0.78)), uMistS: v(new THREE.Color(1.15, 0.92, 0.66)) };
}
export function syncAir(ctx) { const u = airUniforms(ctx), L = ctx.look; u.uFogP.value.set(L.fogDensity, L.fogFalloff, L.fogBase, L.fogStart); u.uFogM.value = L.fogMax; }

// Needs `cameraPosition` and (declared here for the fragment stage) projectionMatrix, which tells the light bake (90 degree cube faces, no fog pass) from real views.
export const AIR = /* glsl */ `
precision highp sampler3D; uniform sampler3D uNoise3D; uniform vec4 uFogP; uniform vec3 uFogC, uFogS, uMistC, uMistL, uMistS; uniform float uFogM; uniform mat4 projectionMatrix;
// length of the way through the air, weighted by its density at each height
float airPath(vec3 wp){ vec3 v = wp - cameraPosition; float d = length(v), k = uFogP.y, ry = v.y/d*k; return exp(-max(cameraPosition.y - uFogP.z, -2.0)*k)*(abs(ry) > 1e-4 ? (1.0 - exp(-d*ry))/ry : d); }
float airFog(float path){ return min(1.0 - exp(-max(path - uFogP.w, 0.0)*uFogP.x), uFogM); }   // what the engine will add
float airHaze(float path){ return 1.0 - exp(-max(path - 8.0, 0.0)*0.0090); }                    // what the valley should have
// amount of valley mist at a point: thin and low near the arena, higher and brighter further out
float airMist(vec3 wp, out float glow){ float D = length(wp.xz), far = smoothstep(56.0, 190.0, D); vec3 q = wp + vec3(uTime*0.35, 0.0, uTime*0.12);
  float n = texture(uNoise3D, q*vec3(0.0105, 0.021, 0.0105)).r, m = texture(uNoise3D, q*vec3(0.031, 0.058, 0.031) + vec3(0.0, -uTime*0.004, 0.37)).r; float top = mix(1.5, 46.0, far); glow = n*0.55 + m*0.45 + clamp((wp.y - top*0.6)*0.022, -0.12, 0.16) + 0.16*far;
  float h = wp.y + (n - 0.5)*mix(18.0, 46.0, far) + (m - 0.5)*mix(8.0, 18.0, far); return (1.0 - smoothstep(top - mix(6.0, 12.0, far), top + mix(7.0, 14.0, far), h))*smoothstep(40.0, 74.0, D); }
/** c: lit colour of a far surface. keep: share of the haze it gets. mistK: share of the valley mist. */
vec3 farAir(vec3 c, vec3 wp, float keep, float mistK, vec3 sunV){ vec3 dir = normalize(wp - cameraPosition); float g, m = airMist(wp, g)*mistK, s = max(dot(dir, sunV), 0.0); vec3 mc = mix(uMistC, uMistL, smoothstep(0.38, 0.74, g)); mc = mix(mc, uMistS*(0.5 + g), pow(s, 26.0)*0.8);
  c = mix(c, mc, m); float path = airPath(wp), a = airFog(path), hz = airHaze(path); vec3 F = mix(uFogC, uFogS, pow(s, 6.0)); vec3 want = mix(c, mix(uFogC, uFogS, pow(s, 24.0)*0.7), hz*mix(keep, 0.3, m)); if(abs(abs(projectionMatrix[1][1]) - 1.0) < 1e-3) return want; return (want - a*F)/(1.0 - a); }  // may go below zero on purpose: the fog pass adds the rest back
`;
