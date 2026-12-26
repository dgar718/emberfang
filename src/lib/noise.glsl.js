// GLSL noise library (WebGL2). Prepend NOISE to any fragment or vertex shader body.
// Functions starting with p are periodic, so textures baked with them tile without a seam.
export const NOISE = /* glsl */ `
#ifndef NOISE_LIB
#define NOISE_LIB
uint nz_pcg(uint v){ uint s = v * 747796405u + 2891336453u; uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u; return (w >> 22u) ^ w; }
uvec3 nz_pcg3(uvec3 v){ v = v * 1664525u + 1013904223u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; return v; }
vec3 hash33(vec3 p){ return vec3(nz_pcg3(uvec3(ivec3(floor(p)) + 32768))) * (1.0/4294967295.0); }
vec2 hash22(vec2 p){ return hash33(vec3(p, 0.0)).xy; }
vec3 hash32(vec2 p){ return hash33(vec3(p, 7.0)); }
float hash12(vec2 p){ return hash33(vec3(p, 3.0)).x; }
float hash13(vec3 p){ return hash33(p).x; }
float hash11(float p){ return float(nz_pcg(uint(int(floor(p)) + 32768))) * (1.0/4294967295.0); }
vec2 nz_mod2(vec2 p, vec2 per){ return p - per * floor(p / per); }

// value-style gradient noise, range about -1..1
float gnoise(vec3 p){
  vec3 i = floor(p), f = p - i; vec3 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  #define NZ_G(o) dot(hash33(i + o) * 2.0 - 1.0, f - o)
  return 1.15 * mix(mix(mix(NZ_G(vec3(0,0,0)), NZ_G(vec3(1,0,0)), u.x), mix(NZ_G(vec3(0,1,0)), NZ_G(vec3(1,1,0)), u.x), u.y),
             mix(mix(NZ_G(vec3(0,0,1)), NZ_G(vec3(1,0,1)), u.x), mix(NZ_G(vec3(0,1,1)), NZ_G(vec3(1,1,1)), u.x), u.y), u.z);
}
float gnoise(vec2 p){
  vec2 i = floor(p), f = p - i; vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  #define NZ_H(o) dot(hash22(i + o) * 2.0 - 1.0, f - o)
  return 1.4 * mix(mix(NZ_H(vec2(0,0)), NZ_H(vec2(1,0)), u.x), mix(NZ_H(vec2(0,1)), NZ_H(vec2(1,1)), u.x), u.y);
}
// cheap value noise 0..1 (3D), good for smoke and fog
float vnoise(vec3 p){
  vec3 i = floor(p), f = p - i; f = f*f*(3.0-2.0*f);
  #define NZ_V(o) hash33(i + o).x
  return mix(mix(mix(NZ_V(vec3(0,0,0)), NZ_V(vec3(1,0,0)), f.x), mix(NZ_V(vec3(0,1,0)), NZ_V(vec3(1,1,0)), f.x), f.y),
             mix(mix(NZ_V(vec3(0,0,1)), NZ_V(vec3(1,0,1)), f.x), mix(NZ_V(vec3(0,1,1)), NZ_V(vec3(1,1,1)), f.x), f.y), f.z);
}
float vnoise(vec2 p){
  vec2 i = floor(p), f = p - i; f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec3 p, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ s += a*gnoise(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
float fbm(vec2 p, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ s += a*gnoise(p); p = mat2(1.6,1.2,-1.2,1.6)*p + 9.7; a *= 0.5; } return s; }
float ridged(vec2 p, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ float n = 1.0-abs(gnoise(p)); s += a*n*n; p = mat2(1.6,1.2,-1.2,1.6)*p + 5.3; a *= 0.5; } return s; }
float ridged(vec3 p, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ float n = 1.0-abs(gnoise(p)); s += a*n*n; p = p*2.03 + 11.3; a *= 0.5; } return s; }

// periodic versions: per is the integer period in noise cells
float pnoise(vec2 p, vec2 per){
  vec2 i = floor(p), f = p - i; vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  #define NZ_P(o) dot(hash22(nz_mod2(i + o, per)) * 2.0 - 1.0, f - o)
  return 1.4 * mix(mix(NZ_P(vec2(0,0)), NZ_P(vec2(1,0)), u.x), mix(NZ_P(vec2(0,1)), NZ_P(vec2(1,1)), u.x), u.y);
}
float pfbm(vec2 p, vec2 per, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ s += a*pnoise(p + float(i)*per*0.37, per); p *= 2.0; per *= 2.0; a *= 0.5; } return s; }
float pridged(vec2 p, vec2 per, int oct){ float a = 0.5, s = 0.0; for(int i=0;i<oct;i++){ float n = 1.0-abs(pnoise(p, per)); s += a*n*n; p *= 2.0; per *= 2.0; a *= 0.5; } return s; }

// Voronoi. Returns x: distance to nearest point, y: distance to the nearest cell border, z: random id 0..1, w: second id
vec4 voronoi(vec2 p, vec2 per, float jitter){
  vec2 n = floor(p), f = p - n, mg = vec2(0), mr = vec2(0); float md = 8.0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 g = vec2(i,j); vec2 o = 0.5 + jitter*(hash22(nz_mod2(n+g,per))-0.5); vec2 r = g + o - f; float d = dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
  float eb = 8.0;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){ vec2 g = mg + vec2(i,j); vec2 o = 0.5 + jitter*(hash22(nz_mod2(n+g,per))-0.5); vec2 r = g + o - f; if(dot(mr-r,mr-r)>1e-5) eb = min(eb, dot(0.5*(mr+r), normalize(r-mr))); }
  vec2 id = hash22(nz_mod2(n+mg,per)+31.0); return vec4(sqrt(md), eb, id);
}
vec4 voronoi(vec3 p, float jitter){
  vec3 n = floor(p), f = p - n, mg = vec3(0), mr = vec3(0); float md = 8.0;
  for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec3 g = vec3(i,j,k); vec3 r = g + 0.5 + jitter*(hash33(n+g)-0.5) - f; float d = dot(r,r); if(d<md){ md=d; mr=r; mg=g; } }
  float eb = 8.0;
  for(int k=-1;k<=1;k++) for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec3 g = mg + vec3(i,j,k); vec3 r = g + 0.5 + jitter*(hash33(n+g)-0.5) - f; if(dot(mr-r,mr-r)>1e-5) eb = min(eb, dot(0.5*(mr+r), normalize(r-mr))); }
  return vec4(sqrt(md), eb, hash33(n+mg+31.0).xy);
}
mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c,-s,s,c); }
#endif
`;
