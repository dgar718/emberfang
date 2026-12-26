// The veil of a landing: torn patches of mist with fine drops in them, thrown up round the forepaws. It rises as high as the beast's back,
// hangs for a moment and dissolves from the edges. The crowns of waterSplash.js give the splash its shape, this gives it its body.
import { Particles } from './particles.js';

const SHADE = /* glsl */ `uniform sampler2D tSpray; uniform vec4 uCore; // uCore: the beast's glowing core, brightness
vec4 shade(vec2 p, float k, float seed, vec4 c){
  float r2 = dot(p, p); if(r2 >= 1.0) discard; vec4 t = texture2D(tSpray, p*0.17 + vec2(seed*7.31, seed*3.17 - 0.05*k)), f = texture2D(tSpray, p*0.62 + vec2(seed*2.9, seed*5.3 + 0.10*k));
  float body = (1.0 - r2)*(1.0 - r2), torn = smoothstep(0.42 + 0.30*k, 1.05, 0.75*t.b + 0.9*(t.g - 0.5) + 0.75*body), life = smoothstep(0.0, 0.10, k)*(1.0 - smoothstep(0.30, 1.0, k));
  float ph = max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), drops = max(f.r, 0.8*f.a)*smoothstep(0.0, 0.4, body)*(1.0 - smoothstep(0.35, 0.9, k));   // the low sun behind it makes it glow
  vec3 col = c.rgb*(0.86 + 0.34*(t.g - 0.5) + 0.75*ph*ph + 1.2*pow(ph, 9.0)); float a = c.a*life*torn*body*1.5, d = c.a*life*drops*0.95; 
  vec3 rd = normalize(vWorld - cameraPosition), tc = uCore.xyz - cameraPosition; float along = dot(tc, rd), off = length(tc - rd*along), open = 1.0 - 0.8*exp(-off*off*0.9)*smoothstep(-0.4, 0.4, along - vZ); a *= open; d *= open; // what hangs in front of the core leaves it visible
  return vec4(mix(col, col*1.7, d/(a + d + 1e-4)), a + d*(1.0 - a)); }`;

export class Veil {
  constructor(ctx, spray, rnd, core) { this.rnd = rnd; this.pool = new Particles(ctx, { max: 96, soft: 0.7, near: 2.2, order: 3, uniforms: { tSpray: { value: spray }, uCore: core }, shade: SHADE }); }
  /** c: middle of the forepaws, k: strength, open: direction in which it stays low, so that the hero and the core remain visible */
  burst(c, k, open) {
    const { rnd, pool } = this, n = Math.round(46 * k);
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd()) / n) * Math.PI * 2, free = Math.max(0, Math.cos(a - open)), sx = -Math.sin(a), sz = -Math.cos(a), r = (1.0 + 2.2 * rnd()) * k * (1 - 0.35 * free), h = rnd(), out = 1.5 + 5 * rnd() * (1 - 0.5 * free);
      pool.emit({ x: c.x + sx * r, y: 0.25 + 0.4 * rnd(), z: c.z + sz * r, vx: sx * out, vy: (3.0 + 9.5 * h * h) * k * (1 - 0.45 * free), vz: sz * out, life: 0.75 + 0.75 * rnd(), size: 0.55 * k, size2: (1.5 + 1.2 * rnd()) * k, gravity: 2.4, drag: 3.1, spin: 0.5 * (rnd() - 0.5), color: 0xf4f0ff, gain: 0.62, alpha: (0.62 - 0.26 * h) * (1 - 0.35 * free), age: -0.05 * rnd() });
    }
  }
  update(dt) { this.pool.update(dt); }
  clear() { this.pool.clear(); }
}
