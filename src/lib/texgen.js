// Procedural textures baked on the GPU from GLSL. Nothing is ever loaded from an image file.
import * as THREE from 'three';
import { NOISE } from './noise.glsl.js';

const tri = new THREE.BufferGeometry();
tri.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Run a fragment shader over a render target once. */
export function blit(renderer, material, target) {
  const mesh = new THREE.Mesh(tri, material); mesh.frustumCulled = false;
  const prev = renderer.getRenderTarget(), ac = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setRenderTarget(target); renderer.render(mesh, cam); renderer.setRenderTarget(prev);
  renderer.autoClear = ac;
}

/**
 * Bake one texture. `glsl` must define:  vec4 texel(vec2 uv)
 * Colour textures: return LINEAR colour and pass srgb:true (stored as sRGB8, decoded on sampling).
 */
export function bake(renderer, { size = 512, glsl, uniforms = {}, srgb = false, float = false, repeat = true, mips = true, aniso = 8 }) {
  const [w, h] = Array.isArray(size) ? size : [size, size];
  const rt = new THREE.WebGLRenderTarget(w, h, {
    type: float ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false, generateMipmaps: mips,
    minFilter: mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter,
    wrapS: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping, wrapT: repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping,
    colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: Math.min(aniso, renderer.capabilities.getMaxAnisotropy()),
  });
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, uniforms: { uSize: { value: new THREE.Vector2(w, h) }, ...uniforms }, depthTest: false, depthWrite: false,
    fragmentShader: `precision highp float; varying vec2 vUv; uniform vec2 uSize;\n${NOISE}\n${glsl}\nvoid main(){ gl_FragColor = texel(vUv); }`,
  });
  blit(renderer, mat, rt); mat.dispose();
  rt.texture.userData.renderTarget = rt;
  return rt.texture;
}

/** Tangent-space normal map from the red channel of a height texture. strength is slope scale. */
export function bakeNormal(renderer, height, { size = 512, strength = 4, repeat = true } = {}) {
  return bake(renderer, {
    size, repeat, uniforms: { uH: { value: height }, uK: { value: strength } },
    glsl: `uniform sampler2D uH; uniform float uK;
      float h(vec2 p){ return textureLod(uH, p, 0.0).r; }
      vec4 texel(vec2 uv){ vec2 e = 1.0/uSize;
        float l=h(uv-vec2(e.x,0)), r=h(uv+vec2(e.x,0)), d=h(uv-vec2(0,e.y)), u=h(uv+vec2(0,e.y));
        float a=h(uv+vec2(-e.x,e.y)), b=h(uv+e), c=h(uv-e), f=h(uv+vec2(e.x,-e.y));
        vec2 g = vec2((b+2.0*r+f)-(a+2.0*l+c), (a+2.0*u+b)-(c+2.0*d+f)) * 0.125;
        return vec4(normalize(vec3(-g*uK*uSize.x/64.0, 1.0))*0.5+0.5, 1.0); }`,
  });
}

/**
 * Bake a full PBR set from one GLSL function:
 *   void surface(in vec2 uv, out vec3 albedo, out float height, out float rough, out float ao, out float metal)
 * Returns { map, normalMap, ormMap, heightMap }. ormMap is R=ao, G=roughness, B=metalness, so it can be used
 * directly as aoMap + roughnessMap + metalnessMap of a MeshStandardMaterial.
 */
export function bakePBR(renderer, { size = 1024, glsl, uniforms = {}, normalStrength = 4, repeat = true, aniso = 8 }) {
  const call = 'vec3 a; float h, r, o, m; surface(uv, a, h, r, o, m);';
  const map = bake(renderer, { size, uniforms, repeat, aniso, srgb: true, glsl: `${glsl}\nvec4 texel(vec2 uv){ ${call} return vec4(max(a, 0.0), 1.0); }` });
  const ormMap = bake(renderer, { size, uniforms, repeat, aniso, glsl: `${glsl}\nvec4 texel(vec2 uv){ ${call} return vec4(o, clamp(r, 0.02, 1.0), m, 1.0); }` });
  const heightMap = bake(renderer, { size, uniforms, repeat, aniso, float: true, glsl: `${glsl}\nvec4 texel(vec2 uv){ ${call} return vec4(h, h, h, 1.0); }` });
  const normalMap = bakeNormal(renderer, heightMap, { size, strength: normalStrength, repeat });
  return { map, normalMap, ormMap, heightMap };
}
