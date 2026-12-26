// Tree pictures for the far forest. Eight trees are modelled from thousands of leaf rosettes and limbs, drawn once into an atlas
// (colour, then normal, openness and thinness) and used as lit cards from 45 m outwards.
import * as THREE from 'three';
import { blit } from '../lib/texgen.js';
import { rng, lerp, TAU } from '../lib/util.js';

const COLS = 4, ROWS = 2, CELL = 512;
/** What sits in which cell, with the height of the crown centre (0..1) used for shading. */
export const TREE = { umbrella: 0, wide: 1, round: 2, layered: 3, canopyA: 4, canopyB: 5, palms: 6, drape: 7 };

/** Collects rosettes (one leaf cluster each) and limbs for one cell. Units: cell widths, x -0.5..0.5, y 0..1, z towards the viewer. */
class Sketch {
  constructor() { this.leaf = []; this.limb = { p: [], uv: [], i: [] }; }
  clump(R, cell, x, y, z, r, { flat = 0.62, hue = 0, crown = [0, 0.4, 0], size = 0.024, fill = 1 } = {}) {
    const n = Math.max(8, Math.round(fill * 0.95 * (r * r * 4 * flat * 3.1) / (size * size))), tone = R.range(-0.14, 0.14) + hue;
    for (let k = 0; k < n; k++) {
      const u = R.range(-0.45, 1), a = R() * TAU, s = Math.sqrt(1 - u * u), dx = Math.cos(a) * s, dz = Math.sin(a) * s; if (dz < -0.55) continue; const q = R.range(0.66, 1.14);
      const px = x + dx * r * q, py = y + u * r * flat * q, pz = z + dz * r * q, cx = px - crown[0], cy = py - crown[1], cz = pz - crown[2], cl = Math.hypot(cx, cy, cz) || 1;
      let nx = dx * 0.52 + (cx / cl) * 0.60 + R.range(-0.42, 0.42), ny = u * 0.72 + (cy / cl) * 0.45 + R.range(-0.30, 0.48), nz = dz * 0.6 + (cz / cl) * 0.4 + R.range(-0.25, 0.35); const l = Math.hypot(nx, ny, nz) || 1;
      this.leaf.push(cell, px, py, pz, size * R.range(0.75, 1.35), nx / l, ny / l, nz / l, R(), tone, R.range(0, 1), 0);
    }
  }
  /** Tapered limb through points [x, y, z]; drawn as a ribbon that is shaded like a round one. */
  stem(cell, pts, w0, w1) {
    const L = this.limb, b = L.p.length / 4, n = pts.length - 1; for (let i = 0; i <= n; i++) { const p = pts[i], a = pts[Math.max(0, i - 1)], c = pts[Math.min(n, i + 1)], dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, w = lerp(w0, w1, i / n); for (const s of [-1, 1]) { L.p.push(p[0] + (dy / l) * w * s, p[1] - (dx / l) * w * s, p[2], cell); L.uv.push(s, i / n, dy / l, -dx / l); } }
    for (let i = 0; i < n; i++) { const o = b + i * 2; L.i.push(o, o + 1, o + 3, o, o + 3, o + 2); }
  }
}
const bend = (R, a, b, k, n = 5) => { const m = [(a[0] + b[0]) / 2 + R.range(-k, k), (a[1] + b[1]) / 2 + R.range(-k, k) * 0.6, (a[2] + b[2]) / 2], o = []; for (let i = 0; i <= n; i++) { const t = i / n, s = 1 - t; o.push([0, 1, 2].map((d) => s * s * a[d] + 2 * s * t * m[d] + t * t * b[d])); } return o; };

function draw() {
  const S = new Sketch(), R = rng(4711);
  const crown = (cell, hub, list, w, o = {}) => { for (const [x, y, z, r] of list) { S.clump(R, cell, x, y, z, r, { crown: [hub[0], hub[1] - 0.12, 0], ...o }); if (R() < 0.6) S.stem(cell, bend(R, hub, [x * 0.93 + hub[0] * 0.07, y - r * 0.35, z * 0.7], 0.035), w, w * 0.22); } };
  const dome = (cx, cy, rx, ry, n, r0, r1, off = R() * 9) => Array.from({ length: n }, (_, i) => { const q = Math.sqrt((i + 0.5) / n), a = i * 2.39996 + off; return [cx + Math.cos(a) * rx * q * R.range(0.9, 1.08), cy + ry * (1 - q * q) + R.range(-0.018, 0.018), Math.sin(a) * rx * q * 0.9, lerp(r1, r0, q) * R.range(0.8, 1.2)]; });
  // 0: tall umbrella with an open trunk    1: broad umbrella of three domes, short trunk
  S.stem(0, [[0.02, 0, 0], [0.012, 0.18, 0], [-0.012, 0.36, 0], [0.0, 0.54, 0]], 0.026, 0.017); crown(0, [0, 0.52, 0], dome(0, 0.70, 0.40, 0.15, 34, 0.066, 0.105), 0.011); crown(0, [0, 0.46, 0], [[-0.27, 0.6, 0.1, 0.06], [0.3, 0.63, 0.05, 0.055]], 0.007);
  S.stem(1, [[-0.03, 0, 0], [-0.02, 0.15, 0], [0.01, 0.30, 0]], 0.036, 0.026); crown(1, [0.01, 0.30, 0], dome(-0.20, 0.46, 0.25, 0.13, 17, 0.066, 0.1), 0.012); crown(1, [0.01, 0.30, 0], dome(0.19, 0.52, 0.27, 0.15, 20, 0.066, 0.1), 0.012); crown(1, [0.01, 0.3, 0], dome(0.02, 0.62, 0.2, 0.12, 12, 0.06, 0.09), 0.01);
  // 2: round, dense    3: layered plates with sky between them
  S.stem(2, [[0, 0, 0], [0.01, 0.2, 0]], 0.03, 0.024); { const l = []; for (let i = 0; i < 58; i++) { const u = 1 - (2 * (i + 0.5)) / 58, a = i * 2.39996, s = Math.sqrt(1 - u * u); if (Math.sin(a) * s < -0.35) continue; l.push([Math.cos(a) * s * 0.36 * (1 + 0.12 * Math.sin(a * 3)), 0.50 + u * 0.33, Math.sin(a) * s * 0.34, R.range(0.07, 0.11)]); } crown(2, [0, 0.35, 0], l, 0.008, { flat: 0.72 }); }
  S.stem(3, [[0.03, 0, 0], [0.0, 0.25, 0], [0.03, 0.5, 0], [0.01, 0.78, 0]], 0.024, 0.008); for (const [x, y, rx, n] of [[-0.2, 0.42, 0.22, 11], [0.21, 0.52, 0.22, 11], [-0.13, 0.66, 0.24, 12], [0.12, 0.76, 0.2, 10], [0, 0.88, 0.15, 7]]) crown(3, [0.01, y - 0.1, 0], dome(x, y, rx, 0.05, n, 0.05, 0.075), 0.007, { flat: 0.55 });
  // 4, 5: pieces of closed canopy, wider than high, dark below
  for (const [cell, L] of [[4, [[-0.33, 0.30, 0.17, 0.16], [-0.08, 0.42, 0.21, 0.20], [0.2, 0.34, 0.19, 0.17], [0.38, 0.24, 0.12, 0.12], [-0.42, 0.18, 0.09, 0.1], [0.05, 0.20, 0.2, 0.12]]], [5, [[-0.3, 0.42, 0.2, 0.2], [0.0, 0.30, 0.2, 0.16], [0.27, 0.46, 0.21, 0.21], [-0.05, 0.62, 0.17, 0.13], [0.42, 0.24, 0.08, 0.1], [-0.42, 0.22, 0.09, 0.1], [0.12, 0.16, 0.24, 0.1]]]]) {
    for (const [x, y, rx, ry] of L) { const h = R.range(-0.12, 0.16); for (const c of dome(x, y, rx, ry, Math.round(150 * rx), 0.05, 0.075)) S.clump(R, cell, c[0], c[1], c[2] + (0.4 - y) * 0.4, c[3], { hue: h, crown: [x, y - 0.1, 0], size: 0.026 }); S.stem(cell, [[x, 0, -0.1], [x, y, -0.1]], 0.012, 0.01); }
    for (let i = 0; i < 26; i++) S.clump(R, cell, R.range(-0.44, 0.44), R.range(0.02, 0.16), R.range(0, 0.15), R.range(0.04, 0.07), { hue: -0.25, crown: [0, 0, 0], size: 0.026 });
  }
  // 6: three palms: arching fronds made of narrow rosettes strung along the rib
  for (const [bx, tx, ty, s] of [[-0.05, -0.2, 0.72, 1], [0.02, 0.12, 0.84, 1.05], [0.1, 0.3, 0.6, 0.85]]) {
    S.stem(6, bend(R, [bx, 0, 0], [tx, ty, 0], 0.03, 8), 0.0125, 0.008);
    for (let f = 0; f < 19; f++) { const a = (f / 19) * TAU + R.range(-0.15, 0.15), up = R.range(0.1, 0.95), len = 0.21 * s * R.range(0.85, 1.12), pts = []; for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push([tx + Math.cos(a) * len * t * (1 - 0.25 * t), ty + len * (up * t - (0.55 + up * 0.55) * t * t), Math.sin(a) * len * t]); }
      S.stem(6, pts, 0.0028, 0.001); for (let i = 1; i <= 10; i++) for (let k = 0; k < 5; k++) { const p = pts[i], q = pts[i - 1], t = R(); const dx = p[0] - q[0], dy = p[1] - q[1]; S.leaf.push(6, lerp(q[0], p[0], t), lerp(q[1], p[1], t) - 0.006, lerp(q[2], p[2], t), 0.036 * s * (1 - 0.045 * i), R.range(-0.3, 0.3) + Math.cos(a) * 0.35, 0.85, 0.45 + Math.sin(a) * 0.3, R(), R.range(-0.15, 0.15), Math.atan2(dy, dx) / TAU, 1); } }
  }
  // 7: shrubs along a cliff edge with vines and roots hanging down
  for (let i = 0; i < 46; i++) { const x = R.range(-0.42, 0.42), e = 1 - Math.abs(x) * 1.2; S.clump(R, 7, x, 0.80 + R.range(-0.09, 0.08) * e, R.range(-0.1, 0.12), R.range(0.045, 0.085), { crown: [x, 0.7, 0], size: 0.027 }); }
  for (let i = 0; i < 58; i++) { const x = R.range(-0.42, 0.42), len = R.range(0.12, 0.7) * (1 - Math.abs(x) * 0.8), n = Math.round(len * 70), y0 = 0.80; S.stem(7, bend(R, [x, y0, 0.05], [x + R.range(-0.02, 0.02), y0 - len, 0.05], 0.012, 4), 0.0022, 0.001); if (i % 4) for (let k = 0; k < n; k++) { const t = R(), w = 0.022 * (1 - t * 0.6); S.leaf.push(7, x + R.range(-w, w), y0 - len * t, 0.06 + R.range(0, 0.04), R.range(0.014, 0.024), R.range(-0.4, 0.4), 0.45, 0.8, R(), R.range(-0.2, 0.1), R(), 0); } }
  return S;
}

const HEAD = /* glsl */ `
vec4 place(float cell, vec3 p){ vec2 o = vec2(mod(cell, ${COLS}.0), floor(cell/${COLS}.0)); vec2 q = (o + vec2(p.x + 0.5, p.y))/vec2(${COLS}.0, ${ROWS}.0); return vec4(q*2.0 - 1.0, -p.z*0.8, 1.0); }`;
const LEAF_V = /* glsl */ `precision highp float; attribute vec4 iA, iB, iC; varying vec2 v; varying vec3 vN; varying vec4 vC; varying float vZ; varying vec2 vCell; ${HEAD}
void main(){ v = position.xy; vN = vec3(iB.y, iB.z, iB.w); vC = vec4(iC.xyz, iC.w); float a = iC.z*6.2831853; vec2 e = vec2(cos(a), sin(a)); vec3 p = iA.yzw; vec2 q = position.xy*iB.x; if(iC.w > 0.5) q = position.x*iB.x*vec2(-e.y, e.x)*1.25 + position.y*iB.x*e*0.5; else q *= mix(0.72, 1.0, abs(vN.z)); vZ = p.z; p.xy += q; vCell = vec2(p.x + 0.5, p.y); gl_Position = place(iA.x, p); }`;
const LEAF_F = /* glsl */ `precision highp float; varying vec2 v; varying vec3 vN; varying vec4 vC; varying float vZ; varying vec2 vCell; uniform float uMode;
float h1(float x){ return fract(sin(x*91.7)*4375.85); }
void main(){ if(vCell.x < 0.006 || vCell.x > 0.994 || vCell.y < 0.0 || vCell.y > 0.994) discard; vec3 n = vN; float tone, rim;
  if(vC.w > 0.5){ float k = abs(fract(v.y*2.6 + abs(v.x)*1.4) - 0.5)*2.0; if(k < 0.34 + abs(v.x)*0.5 || abs(v.x) > 1.0) discard; tone = h1(floor(v.y*2.6 + abs(v.x)*1.4) + vC.x*7.0); rim = 0.4; n.y -= abs(v.x)*0.5; n.x += v.x*0.3; }
  else { float N = 5.0 + floor(vC.x*2.99), r = length(v), a = atan(v.y, v.x) + vC.z*6.2831853, w = 6.2831853/N, id = floor(a/w), b = (fract(a/w) - 0.5)*w; float L = 0.82 + 0.18*h1(id + vC.x*13.0); vec2 q = vec2(r*cos(b) - 0.53*L, r*sin(b)); float d = q.x*q.x/(0.24*L*L) + q.y*q.y/(0.052*(1.0 - 0.5*q.x)); if(d > 1.0) discard; tone = h1(id*3.1 + vC.x*31.0); rim = d; vec2 dir = vec2(cos((id + 0.5)*w - vC.z*6.2831853), sin((id + 0.5)*w - vC.z*6.2831853)); n.xy += dir*0.42; n.z += 0.1; }
  n = normalize(n); if(uMode > 0.5){ gl_FragColor = vec4(n*0.5 + 0.5, clamp(0.5 + vZ, 0.0, 1.0)); return; }
  float t = clamp(0.45 + vC.y*1.1 + (tone - 0.5)*0.75 + (fract(vC.x*17.3) - 0.5)*0.55, 0.0, 1.0); vec3 c = mix(vec3(0.026, 0.052, 0.012), vec3(0.090, 0.128, 0.026), t); c = mix(c, vec3(0.15, 0.135, 0.030), smoothstep(0.80, 1.0, tone)*0.35); gl_FragColor = vec4(sqrt(c*2.0), 1.0); }`;
const LIMB_V = /* glsl */ `precision highp float; attribute vec4 aP, aS; varying vec4 vS; varying float vZ; varying vec2 vCell; ${HEAD}\nvoid main(){ vS = aS; vZ = aP.z; vCell = vec2(aP.x + 0.5, aP.y); gl_Position = place(aP.w, aP.xyz); }`;
const LIMB_F = /* glsl */ `precision highp float; varying vec4 vS; varying float vZ; varying vec2 vCell; uniform float uMode; void main(){ if(vCell.x < 0.006 || vCell.x > 0.994) discard; float u = vS.x; vec3 n = normalize(vec3(vS.zw*u, sqrt(max(0.0, 1.0 - u*u)))); if(uMode > 0.5){ gl_FragColor = vec4(n*0.5 + 0.5, clamp(0.5 + vZ, 0.0, 1.0)); return; } float g = 0.5 + 0.5*sin(vS.y*90.0 + u*6.0)*sin(vS.y*37.0); gl_FragColor = vec4(sqrt(mix(vec3(0.070, 0.052, 0.036), vec3(0.17, 0.14, 0.105), g)*2.0), 1.0); }`;
// Resolve 2x2 samples and work out how open each spot is: leaves that have others in front of and above them get less sky.
const RESOLVE = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tC, tN; uniform vec2 uTexel; uniform float uMode;
void main(){ vec4 c = vec4(0.0), n = vec4(0.0); for(int i=0;i<4;i++){ vec2 q = vUv + (vec2(float(i&1), float(i>>1)) - 0.5)*uTexel; vec4 a = textureLod(tC, q, 0.0), b = textureLod(tN, q, 0.0); c += vec4(a.rgb, 1.0)*a.a; n += b*a.a; }
  float w = c.a; if(uMode < 0.5){ gl_FragColor = vec4(c.rgb, w)*0.25; return; } if(w < 0.5){ gl_FragColor = vec4(0.5, 0.5, 1.0, 0.0); return; } n /= w;
  float o = 0.0, ow = 0.0, cover = 0.0; vec2 cell = vec2(1.0/${COLS}.0, 1.0/${ROWS}.0), base = floor(vUv/cell)*cell;
  for(int i=0;i<40;i++){ float f = (float(i) + 0.5)/40.0, a = float(i)*2.39996, r = sqrt(f)*0.13; vec2 d = vec2(cos(a), sin(a)*0.8 + 0.42)*r; vec2 q = vUv + d*cell; if(q.y > base.y + cell.y || q.x < base.x || q.x > base.x + cell.x) continue; float al = textureLod(tC, q, 0.0).a, z = textureLod(tN, q, 0.0).a; float k = 1.0 - 0.6*f; ow += k; cover += al*k; o += al*k*smoothstep(0.004, 0.05, z - n.a); }
  float open = 1.0 - o/max(ow, 1e-3); open = clamp((open - 0.30)/0.62, 0.0, 1.0); vec3 m = n.xyz*2.0 - 1.0; m /= max(length(m), 1e-3); gl_FragColor = vec4(m.xy*0.5 + 0.5, open, 1.0 - cover/max(ow, 1e-3)); }`;

/** Draws the atlas once. Returns { color, normal }: colour is square-root coded and multiplied by coverage; normal holds xy, openness, thinness. */
export function bakeTrees(renderer) {
  const S = draw(), W = COLS * CELL, H = ROWS * CELL, big = (depth) => new THREE.WebGLRenderTarget(W * 2, H * 2, { depthBuffer: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const a = big(true), b = big(true), scene = new THREE.Scene(), cam = new THREE.Camera(), uMode = { value: 0 };
  const lg = new THREE.InstancedBufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); lg.setIndex([0, 1, 2, 0, 2, 3]); const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(S.leaf), 12); ['iA', 'iB', 'iC'].forEach((n, i) => lg.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4))); lg.instanceCount = S.leaf.length / 12;
  const mg = new THREE.BufferGeometry(); mg.setAttribute('aP', new THREE.Float32BufferAttribute(S.limb.p, 4)); mg.setAttribute('aS', new THREE.Float32BufferAttribute(S.limb.uv, 4)); mg.setIndex(S.limb.i);
  const mk = (g, vs, fs) => { const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: fs, uniforms: { uMode }, side: THREE.DoubleSide })); m.frustumCulled = false; scene.add(m); return m; }; const ms = [mk(lg, LEAF_V, LEAF_F), mk(mg, LIMB_V, LIMB_F)];
  const prev = renderer.getRenderTarget(), cc = new THREE.Color(), ca = renderer.getClearAlpha(); renderer.getClearColor(cc); renderer.setClearColor(0, 0); [a, b].forEach((t, i) => { uMode.value = i; renderer.setRenderTarget(t); renderer.clear(true, true, false); renderer.render(scene, cam); }); renderer.setClearColor(cc, ca);
  const fin = () => new THREE.WebGLRenderTarget(W, H, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 }), out = [fin(), fin()];
  const rm = new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: RESOLVE, uniforms: { tC: { value: a.texture }, tN: { value: b.texture }, uTexel: { value: new THREE.Vector2(0.5 / W, 0.5 / H) }, uMode }, depthTest: false, depthWrite: false }); out.forEach((t, i) => { uMode.value = i; blit(renderer, rm, t); });
  renderer.setRenderTarget(prev); a.dispose(); b.dispose(); rm.dispose(); for (const m of ms) { m.geometry.dispose(); m.material.dispose(); }
  return { color: out[0].texture, normal: out[1].texture, leaves: S.leaf.length / 12, cols: COLS, rows: ROWS };
}
