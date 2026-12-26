// Plant library: leaf textures baked on the GPU, a small leaf modeller, one shared leaf shader, and the plants themselves.
//   plant(ctx, kind, lod = 0) -> { geometry, material }   built once and cached. Kinds: see KINDS at the end. Origin at the root, y up.
//   scatter(ctx, kind, list, { cast, sectors }) -> Group of InstancedMeshes split into sectors for culling.
//       list items { x, y, z, s, yaw, tilt, nx, ny, nz, hue }: s scale (number or [x, y, z]), n = normal to grow along, hue -1..1
//   leafMaterial(ctx, options), Builder, mat4For, tintFor: used by jungle.js for its own plants.
import * as THREE from 'three';
import { NOISE } from '../lib/noise.glsl.js';
import { blit } from '../lib/texgen.js';
import { rng, clamp, lerp } from '../lib/util.js';

const { sin, cos, abs, pow, max, min, PI, sqrt, atan2 } = Math, TAU = PI * 2;

// ------------------------------------------------------------------------------------------------ textures
// Atlas 2048 x 1024. Left half: 4 x 2 single blades of 256 x 512 (u across -1..1, v from stalk to tip), drawn as functions.
// Right half: 2 x 2 leaf clusters of 512 x 512, rendered from modelled leaves so that overlap, folds and depth are real.
const BLADE = /* glsl */ `
#define PI 3.14159265
float line(float d, float w){ return exp(-d*d/(w*w)); }
// c colour (linear), al coverage, h height, thin light that shines through, gl gloss
void blade(int id, vec2 p, out vec3 c, out float al, out float h, out float thin, out float gl){
  float u = p.x, v = p.y, a = abs(u); al = 1.0; float n1 = fbm(vec2(u*2.0, v*4.0) + float(id)*7.3, 4), n2 = fbm(vec2(u*9.0, v*18.0) + float(id)*3.1, 4); gl = 1.0; thin = 1.0; h = 0.0;
  if(id == 0){ // broad tropical leaf: strong midrib, curved side veins, quilted surface, water drops
    float t = (v*0.94 + 0.05 - 0.17*pow(a, 1.35))*13.0, f = abs(fract(t) - 0.5)*2.0; float side = line(1.0 - f, 0.13)*smoothstep(0.02, 0.12, a)*(1.0 - 0.6*a), mid = line(u, 0.045*(1.15 - 0.8*v)); vec4 cell = voronoi(vec2(a*9.0, t*1.6), vec2(64.0), 1.0); float net = smoothstep(0.07, 0.0, cell.y);
    h = 0.5*sqrt(max(0.0, 1.0 - f*f*0.96)) - 0.55*side - 0.9*mid + 0.10*n1 - 0.10*net; c = mix(vec3(0.042, 0.075, 0.014), vec3(0.086, 0.130, 0.024), clamp(0.5 + 0.9*n1 + 0.35*n2, 0.0, 1.0)); c = mix(c, vec3(0.18, 0.20, 0.050), clamp(side*0.42 + mid*0.85, 0.0, 1.0)); c *= 1.0 - 0.12*net; c = mix(c, vec3(0.17, 0.16, 0.04), smoothstep(0.86, 1.0, a + 0.16*n2)*0.45);
    vec4 dr = voronoi(vec2(u*5.0, v*17.0), vec2(64.0), 1.0); float big = step(0.74, dr.z)*smoothstep(0.24, 0.0, dr.x); h += 1.1*big; c *= 1.0 - 0.15*big; thin = 1.0 - 0.55*side - 0.8*mid; gl = 0.80 + 0.35*n1 + big; }
  else if(id == 1){ // long lily leaf: parallel veins
    float f = 0.5 + 0.5*cos(u*(1.0 + 0.35*v)*PI*9.0), mid = line(u, 0.06*(1.1 - 0.6*v)); h = 0.10*f - 0.8*mid + 0.12*n1; c = mix(vec3(0.036, 0.062, 0.011), vec3(0.084, 0.120, 0.020), clamp(0.45 + 0.9*n1 + 0.22*(f - 0.5), 0.0, 1.0)); c = mix(c, vec3(0.13, 0.18, 0.045), mid*0.6); thin = 1.0 - 0.2*f - 0.6*mid; gl = 0.75 + 0.3*n1; }
  else if(id == 2){ // red petal: dark fine veins that fan out, paler ridge, yellow-green throat
    float w = u*(0.55 + 0.45*v), f = 0.5 + 0.5*cos(w*PI*15.0 + n1*1.5), mid = line(u, 0.10*(1.2 - 0.7*v)); h = 0.16*f - 0.75*mid + 0.18*n1; c = mix(vec3(0.52, 0.046, 0.043), vec3(0.29, 0.016, 0.019), clamp(0.55*f*smoothstep(1.0, 0.2, v) + 0.4*n1 + 0.15, 0.0, 1.0)); c = mix(c, vec3(0.66, 0.185, 0.165), smoothstep(0.45, 1.0, a + 0.2*n1)*0.60 + mid*0.40);
    c = mix(c, vec3(0.46, 0.30, 0.05), smoothstep(0.20, 0.02, v)*0.8); thin = 0.9 - 0.25*f; gl = 0.55 + 0.25*n1; }
  else if(id == 3){ // fern frond: pointed leaflets, alpha cut
    float env = pow(max(1.0 - v, 0.0), 0.72)*smoothstep(0.0, 0.10, v + 0.03)*0.98, k = 25.0, s = v*k - a*2.9 + step(0.0, u)*0.5, i = floor(s), r = a/max(env, 1e-3); float hw = 0.47*pow(max(1.0 - r, 0.0), 0.42)*smoothstep(-0.05, 0.12, r + 0.06), d = abs(fract(s) - 0.5); float teeth = 0.05*sin(a*150.0); float lf = smoothstep(0.05, -0.05, d - hw*(1.0 + teeth))*step(r, 1.0), rib = smoothstep(0.034, 0.018, a/(1.05 - 0.75*v)); al = max(lf*step(0.03, v), rib); float vein = line(d, 0.07); h = 0.5*(1.0 - d*2.0) - 0.4*vein; float g = hash12(vec2(i, step(0.0, u)));
    c = mix(vec3(0.046, 0.086, 0.014), vec3(0.100, 0.152, 0.026), clamp(0.3 + 0.5*g + 0.6*n1, 0.0, 1.0))*(1.0 - 0.18*vein); c = mix(c, vec3(0.10, 0.085, 0.030), rib); thin = 1.0 - rib*0.8; gl = 0.35; }
  else if(id == 4){ // small simple leaf, used inside the clusters
    float t = (v - 0.20*a)*8.0, f = abs(fract(t) - 0.5)*2.0, side = line(1.0 - f, 0.2)*smoothstep(0.02, 0.2, a), mid = line(u, 0.08); h = 0.35*sqrt(max(0.0, 1.0 - f*f)) - 0.3*side - 0.6*mid; c = mix(vec3(0.054, 0.082, 0.014), vec3(0.096, 0.132, 0.021), clamp(0.5 + n1, 0.0, 1.0)); c = mix(c, vec3(0.18, 0.19, 0.045), 0.35*side + 0.6*mid); thin = 1.0 - 0.5*mid - 0.25*side; gl = 0.6; }
  else if(id == 5){ // grass
    float f = 0.5 + 0.5*cos(u*PI*7.0); h = 0.3*f - 0.5*line(u, 0.12); c = mix(vec3(0.050, 0.075, 0.014), vec3(0.120, 0.140, 0.034), clamp(0.25 + 0.65*v + 0.5*n1, 0.0, 1.0))*(0.9 + 0.2*f); c = mix(c, vec3(0.20, 0.16, 0.06), smoothstep(0.82, 1.0, v)*0.6); gl = 0.3; }
  else if(id == 6){ // stalks, twigs, vines
    float f = ridged(vec2(u*5.0, v*2.0), 3); h = f; c = mix(vec3(0.045, 0.038, 0.018), vec3(0.120, 0.105, 0.050), f)*(0.9 + 0.5*n1); c = mix(c, vec3(0.055, 0.080, 0.018), smoothstep(0.0, 0.5, n1)*0.6); thin = 0.15; gl = 0.2; }
  else { // palm frond: long narrow leaflets, alpha cut
    float env = pow(max(1.0 - v, 0.0), 0.6)*smoothstep(-0.02, 0.22, v)*0.99, k = 17.0, s = v*k - a*7.0*(1.0 - 0.35*v) + step(0.0, u)*0.5, i = floor(s), r = a/max(env, 1e-3), hw = 0.34*pow(max(1.0 - r, 0.0), 0.6)*(0.55 + 0.45*smoothstep(0.0, 0.3, r)), d = abs(fract(s) - 0.5); float lf = smoothstep(0.06, -0.06, d - hw)*step(r, 1.0), rib = smoothstep(0.045, 0.02, a/(1.05 - 0.8*v)); al = max(lf, rib); h = 0.6*(1.0 - d*2.6) - 0.5*line(d, 0.05); float g = hash12(vec2(i, 5.0 + step(0.0, u))); c = mix(vec3(0.044, 0.076, 0.014), vec3(0.100, 0.140, 0.027), clamp(0.2 + 0.6*g + 0.5*n1, 0.0, 1.0)); c = mix(c, vec3(0.13, 0.12, 0.04), rib); thin = 1.0 - rib*0.8; gl = 0.7; }
  gl = clamp(gl, 0.0, 1.0); }
void cellOf(vec2 uv, out int id, out vec2 p){ vec2 q = uv*vec2(4.0, 2.0), f = fract(q); id = int(floor(q.x)) + 4*int(floor(q.y)); p = vec2((f.x*2.0 - 1.0)*1.045, clamp((f.y - 0.02)/0.96, 0.0, 1.0)); }`;
const FILL = 'vec3(0.056, 0.078, 0.014)';

/** Rectangle of blade id in atlas coordinates [x0, y0, w, h], a little inside the cell. */
const bladeRect = (id) => { const x = (id % 4) * 0.125, y = Math.floor(id / 4) * 0.5; return [x + 0.125 * 0.022, y + 0.5 * 0.02, 0.125 * 0.956, 0.5 * 0.96]; };
const clusterRect = (id) => [0.5 + (id % 2) * 0.25 + 0.003, (id >> 1) * 0.5 + 0.006, 0.244, 0.488];

// ------------------------------------------------------------------------------------------------ leaf modeller
/** Outline of a leaf: half width 0..1 at position v, with its widest point at a / (a + b). */
const prof = (a, b) => { const m = a / (a + b), k = 1 / (pow(m, a) * pow(1 - m, b)); return (v) => k * pow(max(v, 0), a) * pow(max(1 - v, 0), b); };
const norm = (v) => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const OVATE = (v) => pow(max(0, sin(PI * pow(v, 0.60))), 0.95) * (1.05 - 0.38 * v * v * v), LANCE = prof(0.72, 0.9), PETAL = (v) => pow(max(0, sin(PI * pow(v, 0.78))), 0.8) * (1.08 - 0.42 * v * v), HEART = prof(0.42, 0.9), GRASS = (v) => pow(1 - v, 0.6) * (0.75 + 0.25 * min(1, v * 6)), FULL = () => 1;

/** Collects leaves, stalks and cards into one geometry. aux = (sway in metres, flutter phase, ao, gloss); phase < 0 marks cards that keep their own soft normal. */
export class Builder {
  constructor(seed = 1) { this.p = []; this.n = []; this.uv = []; this.t = []; this.x = []; this.i = []; this.r = rng(seed); this.m = null; }
  get count() { return this.p.length / 3; }
  /** Everything added while f runs is transformed by the matrix. */
  within(m, f) { const old = this.m; this.m = old ? old.clone().multiply(m) : m; f(this); this.m = old; return this; }
  _vert(x, y, z, nx, ny, nz, u, v, tr, tg, tb, sway, ph, ao, gl) {
    if (this.m) { const e = this.m.elements, X = x, Y = y, Z = z, A = nx, B = ny, C = nz; x = e[0] * X + e[4] * Y + e[8] * Z + e[12]; y = e[1] * X + e[5] * Y + e[9] * Z + e[13]; z = e[2] * X + e[6] * Y + e[10] * Z + e[14]; nx = e[0] * A + e[4] * B + e[8] * C; ny = e[1] * A + e[5] * B + e[9] * C; nz = e[2] * A + e[6] * B + e[10] * C; }
    const l = Math.hypot(nx, ny, nz) || 1; this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.uv.push(u, v); this.t.push(tr, tg, tb); this.x.push(sway, ph, ao, gl); return this.count - 1;
  }
  /** A strip of leaf that starts at at[], leaves in direction yaw/pitch and bends on its way. All angles in radians. Returns the tip. */
  blade({ at = [0, 0, 0], yaw = 0, pitch = 0.6, len = 1, nv = 6, bend = -1, bendAt = 1, turn = 0, twist = 0, roll = 0, ...o }) {
    const F = []; let x = at[0], y = at[1], z = at[2];
    for (let j = 0; j <= nv; j++) {
      const v = j / nv, th = pitch + bend * pow(v, bendAt), ya = yaw + turn * v, ct = cos(th), dx = -sin(ya) * ct, dy = sin(th), dz = -cos(ya) * ct;
      if (j) { const vm = (j - 0.5) / nv, tm = pitch + bend * pow(vm, bendAt), ym = yaw + turn * vm, cm = cos(tm), ds = len / nv; x += -sin(ym) * cm * ds; y += sin(tm) * ds; z += -cos(ym) * cm * ds; }
      // side vector: horizontal, then rolled about the leaf axis
      const sx = cos(ya), sz = -sin(ya), nx = -sz * dy, ny = sz * dx - sx * dz, nz = sx * dy, ro = roll + twist * v, cr = cos(ro), sr = sin(ro); F.push([x, y, z, sx * cr + nx * sr, ny * sr, sz * cr + nz * sr, nx * cr - sx * sr, ny * cr, nz * cr - sz * sr]);
    }
    this._sheet(F, o); return [x, y, z];
  }
  /** A leaf along a drawn midrib: pts [[x, y, z], ...], up = direction its upper face looks to (or one per point). */
  ribbon({ pts, up = [0, 1, 0], nv = 8, twist = 0, roll = 0, ...o }) {
    const n = pts.length, at = (i) => pts[max(0, min(n - 1, i))], P = [], F = []; for (let j = 0; j <= nv; j++) { const q = (j / nv) * (n - 1), i = min(n - 2, Math.floor(q)), t = q - i, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); P.push([0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t))); }
    for (let j = 0; j <= nv; j++) { const v = j / nv, a = P[max(0, j - 1)], b = P[min(nv, j + 1)], t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]), u = Array.isArray(up[0]) ? up[min(up.length - 1, Math.round(v * (up.length - 1)))] : up, s = norm([t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]]), m = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]], ro = roll + twist * v, c = cos(ro), q = sin(ro); F.push([...P[j], ...s.map((e, k) => e * c + m[k] * q), ...m.map((e, k) => e * c - s[k] * q)]); }
    this._sheet(F, o);
  }
  /** Leaf surface over frames [centre, side, normal]. */
  _sheet(F, { wid = 0.2, prof: w = OVATE, nu = 2, fold = 0.25, curl = 0, wave = 0, waves = 3, cell = 0, tint = [1, 1, 1], tip = null, sway = 0.02, sway0 = 0, gloss = 1, ao = [0.6, 1], ph = null, soft = null, rect = null }) {
    const r = this.r, nv = F.length - 1, base = this.count, [U0, V0, UW, VH] = rect || bladeRect(cell), phase = soft ? -r() - 0.001 : ph ?? r(), W = nu * 2 + 1, P = [], C = [], T = tip || tint, wp = r() * 9;
    for (let j = 0; j <= nv; j++) { const v = j / nv, f = F[j], hw = wid * w(v); for (let i = 0; i < W; i++) { const u = (i / (W - 1)) * 2 - 1, a = abs(u), off = u * hw, lift = a * hw * fold - a * a * a * hw * curl + (wave ? wave * a * wid * sin(v * waves * TAU + wp + (u > 0 ? 1.7 : 0)) : 0); P.push(f[0] + f[3] * off + f[6] * lift, f[1] + f[4] * off + f[7] * lift, f[2] + f[5] * off + f[8] * lift); C.push(u, v); } }
    for (let j = 0; j <= nv; j++) for (let i = 0; i < W; i++) { // normals from the grid
      const g = (a, b) => (min(max(b, 0), nv) * W + min(max(a, 0), W - 1)) * 3, l = g(i - 1, j), q = g(i + 1, j), d = g(i, j - 1), u = g(i, j + 1), k = (j * W + i) * 3; let ex = P[q] - P[l], ey = P[q + 1] - P[l + 1], ez = P[q + 2] - P[l + 2]; if (ex * ex + ey * ey + ez * ez < 1e-12) { const o = g(i, j === 0 ? 1 : nv - 1), l2 = o - (i ? 3 : 0), q2 = o + (i < W - 1 ? 3 : 0); ex = P[q2] - P[l2]; ey = P[q2 + 1] - P[l2 + 1]; ez = P[q2 + 2] - P[l2 + 2]; } const fx = P[u] - P[d], fy = P[u + 1] - P[d + 1], fz = P[u + 2] - P[d + 2];
      let nx = ey * fz - ez * fy, ny = ez * fx - ex * fz, nz = ex * fy - ey * fx; if (soft) { const s = soft(P[k], P[k + 1], P[k + 2]), ln = Math.hypot(nx, ny, nz) || 1, sg = nx * s[0] + ny * s[1] + nz * s[2] < 0 ? -1 : 1, q3 = s[3] ?? 0.35; nx = s[0] + (nx / ln) * sg * q3; ny = s[1] + (ny / ln) * sg * q3; nz = s[2] + (nz / ln) * sg * q3; }
      const v = C[(j * W + i) * 2 + 1], u0 = C[(j * W + i) * 2]; this._vert(P[k], P[k + 1], P[k + 2], nx, ny, nz, U0 + UW * (0.5 + 0.5 * u0), V0 + VH * v, lerp(tint[0], T[0], v), lerp(tint[1], T[1], v), lerp(tint[2], T[2], v), sway0 + sway * v * v, phase, lerp(ao[0], ao[1], v), gloss);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < W - 1; i++) { const a = base + j * W + i, b = a + 1, c = a + W, d = c + 1; if (j === nv - 1 && w(1) < 0.02) this.i.push(a, b, i < (W - 1) / 2 ? d : c); else if (j === 0 && w(0) < 0.02) this.i.push(i < (W - 1) / 2 ? b : a, d, c); else this.i.push(a, b, d, a, d, c); }
  }
  /** Thin tapered tube through points [[x, y, z], ...]. */
  tube(pts, r0, r1, { sides = 4, tint = [1, 1, 1], tip = null, sway = 0, sway0 = 0, ao = [0.7, 1], gloss = 0.3, cell = 6, vScale = 1 } = {}) {
    const base = this.count, [U0, V0, UW, VH] = bladeRect(cell), n = pts.length, T = tip || tint, ph = this.r(); let px = 1, py = 0, pz = 0;
    for (let j = 0; j < n; j++) { const a = pts[max(0, j - 1)], b = pts[min(n - 1, j + 1)], v = j / (n - 1); let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2]; const l = Math.hypot(tx, ty, tz) || 1; tx /= l; ty /= l; tz /= l; if (j === 0 && abs(tx) > 0.9) { px = 0; pz = 1; } const k = px * tx + py * ty + pz * tz; px -= k * tx; py -= k * ty; pz -= k * tz; const m = Math.hypot(px, py, pz) || 1; px /= m; py /= m; pz /= m; const qx = ty * pz - tz * py, qy = tz * px - tx * pz, qz = tx * py - ty * px, r = lerp(r0, r1, v);
      for (let i = 0; i <= sides; i++) { const f = (i / sides) * TAU, c = cos(f), s = sin(f), nx = px * c + qx * s, ny = py * c + qy * s, nz = pz * c + qz * s, vv = (v * vScale) % 1.0001; this._vert(pts[j][0] + nx * r, pts[j][1] + ny * r, pts[j][2] + nz * r, nx, ny, nz, U0 + (UW * i) / sides, V0 + VH * vv, lerp(tint[0], T[0], v), lerp(tint[1], T[1], v), lerp(tint[2], T[2], v), sway0 + sway * v * v, ph, lerp(ao[0], ao[1], v), gloss); } }
    for (let j = 0; j < n - 1; j++) for (let i = 0; i < sides; i++) { const a = base + j * (sides + 1) + i, b = a + 1, c = a + sides + 1; this.i.push(a, c, b, b, c, c + 1); } return this;
  }
  /** A bent card with leaf cluster id, centred at c, facing direction d (unit), spun by spin. soft(x,y,z) gives the shading normal. */
  card(id, c, d, size, spin, { bulge = 0.18, tint = [1, 1, 1], soft = null, sway = 0.03, ao = 1, gloss = 0.5, seg = 2, aspect = 1 } = {}) {
    const [U0, V0, UW, VH] = clusterRect(id), base = this.count, ph = -this.r() - 0.001; let ux = abs(d[1]) > 0.95 ? 1 : 0, uy = abs(d[1]) > 0.95 ? 0 : 1, uz = 0; let ax = uy * d[2] - uz * d[1], ay = uz * d[0] - ux * d[2], az = ux * d[1] - uy * d[0]; const l = Math.hypot(ax, ay, az); ax /= l; ay /= l; az /= l; const bx = d[1] * az - d[2] * ay, by = d[2] * ax - d[0] * az, bz = d[0] * ay - d[1] * ax, cs = cos(spin), sn = sin(spin);
    for (let j = 0; j <= seg; j++) for (let i = 0; i <= seg; i++) { const u = (i / seg) * 2 - 1, v = (j / seg) * 2 - 1, k = size * 0.5, a = (u * cs - v * aspect * sn) * k, b = (u * sn + v * aspect * cs) * k, o = -bulge * size * (u * u + v * v) * 0.5 + bulge * size * 0.4; const x = c[0] + ax * a + bx * b + d[0] * o, y = c[1] + ay * a + by * b + d[1] * o, z = c[2] + az * a + bz * b + d[2] * o, s = soft ? soft(x, y, z) : d; this._vert(x, y, z, s[0], s[1], s[2], U0 + UW * (i / seg), V0 + VH * (j / seg), tint[0], tint[1], tint[2], sway, ph, typeof ao === 'function' ? ao(x, y, z) : ao, gloss); }
    for (let j = 0; j < seg; j++) for (let i = 0; i < seg; i++) { const a = base + j * (seg + 1) + i, b = a + 1, e = a + seg + 1; this.i.push(a, b, e + 1, a, e + 1, e); } return this;
  }
  geometry() { const g = new THREE.BufferGeometry(), F = (a, n) => new THREE.BufferAttribute(new Float32Array(a), n); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('uv', F(this.uv, 2)); g.setAttribute('tint', F(this.t, 3)); g.setAttribute('aux', F(this.x, 4)); g.setIndex(this.count > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1)); g.computeBoundingSphere(); g.boundingSphere.radius += 0.1; return g; }
}

// ------------------------------------------------------------------------------------------------ atlas
const vary = (r, k = 0.25, warm = 0.3) => { const b = 1 + (r() - 0.5) * 2 * k, w = (r() - 0.5) * 2 * warm; return [b * (1 + w), b, b * (1 - w * 0.5)]; };
/** Leaves of the four cluster cells, modelled in the xy plane inside -1..1, depth along z towards the viewer. */
function clusterGeometry(id) {
  const b = new Builder(40 + id), r = b.r, up = new THREE.Matrix4().makeRotationX(PI / 2); // blades grow along -z with their face up: turn them into the card plane
  const leaf = (x, y, z, ang, len, wid, o = {}) => { const m = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationZ(ang)).multiply(up).multiply(new THREE.Matrix4().makeRotationZ(o.roll ?? (r() - 0.5) * 1.1)); b.within(m, () => b.blade({ yaw: 0, pitch: o.pitch ?? 0.35 * r(), bend: o.bend ?? -0.9 * r(), len, wid, prof: o.prof || OVATE, nv: 5, nu: 1, fold: 0.3 * r() + 0.08, cell: 4, tint: o.tint || vary(r, 0.22, 0.22), ao: o.ao || [0.7, 1] })); };
  const twig = (pts, r0, r1) => b.tube(pts, r0, r1, { sides: 4, tint: [0.8, 0.75, 0.6] });
  if (id === 0) { // loose crown sprig: short side twigs with pointed oval leaves, airy outline
    for (let k = 0; k < 9; k++) { const a = (k / 9) * TAU + r() * 0.5, R = 0.35 + 0.4 * r(), ex = cos(a) * R, ey = sin(a) * R; twig([[0, 0, -0.3], [ex * 0.5, ey * 0.5 + 0.04, -0.22], [ex, ey, -0.15]], 0.018, 0.006); const n = 6; for (let i = 0; i < n; i++) { const q = (i + 0.4) / n, L = 0.24 + 0.12 * r(), x = ex * q, y = ey * q; leaf(x, y, -0.25 + 0.5 * r(), a - PI / 2 + (i % 2 ? 0.95 : -0.95) * (1.1 - 0.7 * q) + (r() - 0.5) * 0.6, L, L * 0.27); } leaf(ex * 0.97, ey * 0.97, 0.1 * r(), a - PI / 2 + (r() - 0.5) * 0.4, 0.26, 0.075); }
    for (let k = 0; k < 14; k++) { const a = r() * TAU, R = 0.45 * sqrt(r()); leaf(cos(a) * R, sin(a) * R, 0.1 + 0.35 * r(), r() * TAU, 0.26 + 0.1 * r(), 0.08, { tint: vary(r, 0.25, 0.3) }); }
  } else if (id === 1) { // bush: bigger, glossier leaves in rosettes, overlapping like tiles
    for (let k = 0; k < 60; k++) { const d = k / 60, a = k * 2.39996, R = 0.70 * sqrt(1 - d) * (0.85 + 0.3 * r()), L = 0.36 - 0.12 * d + 0.08 * r(); leaf(cos(a) * R * 0.86, sin(a) * R * 0.86, -0.5 + d * 0.9, a - PI / 2 + (r() - 0.5) * 1.3, min(L, 1.15 - R), L * 0.30, { tint: vary(r, 0.24 + 0.1 * (1 - d), 0.22).map((v) => v * (0.55 + 0.6 * d)), pitch: 0.25 + 0.3 * r(), bend: -0.9 }); }
  } else if (id === 2) { // ivy: heart-shaped leaves pointing down, hanging in rows, open lower edge
    for (let k = 0; k < 5; k++) { const x = -0.7 + 0.35 * k + (r() - 0.5) * 0.15; twig([[x, 0.95, -0.4], [x + 0.08 * (r() - 0.5), 0.2, -0.36], [x + 0.2 * (r() - 0.5), -0.75 + 0.5 * r(), -0.34]], 0.012, 0.005); }
    for (let k = 0; k < 92; k++) { const x = (r() * 2 - 1) * 0.84, lim = -0.72 + 0.45 * abs(sin(x * 7.0 + 1.0)), y = lerp(lim, 0.86, pow(r(), 0.85)), L = 0.15 + 0.13 * r(); leaf(x, y + L * 0.4, -0.35 + 0.7 * r(), PI + (r() - 0.5) * 1.5, L, L * 0.44, { prof: HEART, tint: vary(r, 0.3, 0.25), pitch: 0.2, bend: -0.7 * r() }); }
  } else { // dense mass of small leaves for crowns far away, ragged outline
    for (let k = 0; k < 330; k++) { const a = r() * TAU, R = pow(r(), 0.6) * (0.74 + 0.14 * sin(a * 5 + 1) + 0.07 * sin(a * 11)), z = (1 - R) * 0.6 * r() + 0.2 * r(), L = 0.12 + 0.08 * r(), y = sin(a) * R; leaf(cos(a) * R, y, z - 0.3, r() * TAU, L, L * 0.34, { tint: vary(r, 0.28, 0.25).map((v) => v * (0.62 + 0.45 * z + 0.24 * (y + 0.5))) }); }
  }
  return b.geometry();
}

function atlas(ctx) {
  if (ctx.assets.leafAtlas) return ctx.assets.leafAtlas; const r = ctx.renderer, aniso = min(8, r.capabilities.getMaxAnisotropy()), old = r.getRenderTarget(), ac = r.autoClear;
  const target = (w, h, srgb, o = {}) => { const t = new THREE.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace, anisotropy: aniso, ...o }); return t; };
  const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', col = target(1024, 1024, true), nrm = target(1024, 1024, false);
  const fs = (body) => new THREE.ShaderMaterial({ vertexShader: VERT, depthTest: false, depthWrite: false, fragmentShader: `precision highp float; varying vec2 vUv;\n${NOISE}\n${BLADE}\nvoid main(){ int id; vec2 p; cellOf(vUv, id, p); vec3 c; float al, h, th, gl; blade(id, p, c, al, h, th, gl); ${body} }` });
  const m1 = fs(`gl_FragColor = vec4(mix(${FILL}, c, smoothstep(0.0, 0.3, al)), al);`), m2 = fs('vec3 c2; float a2, hx, hy, t2, g2; vec2 e = vec2(2.0/256.0, 1.0/512.0)*1.2; blade(id, p + vec2(e.x, 0.0), c2, a2, hx, t2, g2); blade(id, p + vec2(0.0, e.y), c2, a2, hy, t2, g2); vec2 g = vec2(hx - h, hy - h)/vec2(1.2, 1.2)*3.2; vec3 n = normalize(vec3(-g, 1.0)); gl_FragColor = vec4(n.xy*0.5 + 0.5, th, gl);');
  blit(r, m1, col); blit(r, m2, nrm);
  // second step: copy the blades into the left half and draw the modelled clusters into the right half
  const scene = new THREE.Scene(), cam = new THREE.Camera(), bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); bg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const U = { tA: { value: col.texture }, tN: { value: nrm.texture }, uMode: { value: 0 }, uC: { value: new THREE.Vector4() } };
  const back = new THREE.Mesh(bg, new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, depthTest: false, depthWrite: false, fragmentShader: `varying vec2 vUv; uniform sampler2D tA, tN; uniform float uMode; void main(){ vec2 q = vec2(vUv.x*2.0, vUv.y); if(q.x < 1.0) gl_FragColor = textureLod(tA, q, 0.0)*(1.0 - uMode) + textureLod(tN, q, 0.0)*uMode; else gl_FragColor = uMode < 0.5 ? vec4(${FILL}, 0.0) : vec4(0.5, 0.5, 0.7, 0.4); }` })); back.frustumCulled = false; back.renderOrder = -1; scene.add(back);
  for (let id = 0; id < 4; id++) { const [x, y, w, h] = clusterRect(id), m = new THREE.Mesh(clusterGeometry(id), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { ...U, uC: { value: new THREE.Vector4(x + w / 2, y + h / 2, w / 2, h / 2) } }, vertexShader: 'attribute vec3 tint; attribute vec4 aux; uniform vec4 uC; varying vec2 vUv; varying vec3 vT, vN; varying float vZ, vA; void main(){ vUv = uv; vT = tint; vN = normal; vZ = position.z; vA = aux.z; gl_Position = vec4((uC.xy + position.xy*uC.zw)*2.0 - 1.0, -position.z*0.4, 1.0); }',
    fragmentShader: `precision highp float; varying vec2 vUv; varying vec3 vT, vN; varying float vZ, vA; uniform sampler2D tA, tN; uniform float uMode; void main(){ vec4 a = texture2D(tA, vec2(vUv.x*2.0, vUv.y)), n = texture2D(tN, vec2(vUv.x*2.0, vUv.y)); vec3 N = normalize(vN); if(N.z < 0.0) N = -N; float ao = mix(0.45, 1.0, smoothstep(-0.55, 0.25, vZ))*vA; if(uMode < 0.5) gl_FragColor = vec4(a.rgb*vT*ao, 1.0); else gl_FragColor = vec4(clamp(N.xy + (n.xy - 0.5)*0.8, -1.0, 1.0)*0.5 + 0.5, n.b*mix(0.35, 1.0, smoothstep(-0.4, 0.3, vZ)), n.a); }` })); m.frustumCulled = false; scene.add(m); }
  const A = target(2048, 1024, true, { samples: 4, depthBuffer: true }), N = target(2048, 1024, false, { samples: 4, depthBuffer: true }); r.autoClear = true; r.setRenderTarget(A); r.render(scene, cam); U.uMode.value = 1; r.setRenderTarget(N); r.render(scene, cam); r.setRenderTarget(old); r.autoClear = ac;
  scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); col.dispose(); nrm.dispose(); m1.dispose(); m2.dispose(); return (ctx.assets.leafAtlas = { map: A.texture, normalMap: N.texture });
}

// ------------------------------------------------------------------------------------------------ leaf shader
/** Light that reaches the edge of the jungle from the bright clearing: sun thrown back by the wet pavement, the falls and the cliff, broken
 * into patches by leaves; two larger gaps light the sweeping root and the edge of the trunk of the giant tree. xyz: direction to it, w: strength
 * (0..1, times the sun). Shared by leaves and bark. */
export const ARENA_LIGHT = /* glsl */ `
vec4 arenaLight(vec3 p){ vec3 d = vec3(9.0, 28.0, -18.0) - p, q = p*vec3(1.25, 0.70, 1.25); float a = sin(q.x*2.1 + 1.7*sin(q.y*1.3 + 0.6)), b = sin(q.y*2.3 + 1.5*sin(q.z*1.7 + 1.1)), c = sin(q.z*2.0 + 1.6*sin(q.x*1.5 + 2.0)), e = sin(p.x*5.3 + p.y*2.3 + 2.0*sin(p.y*1.7))*sin(p.z*5.7 - p.y*1.9);
  vec3 g = (p - vec3(-20.0, 8.3, -11.5))/vec3(3.2, 1.35, 2.2), h = (p - vec3(-18.1, 14.0, -13.2))/vec3(0.9, 2.6, 1.6); float sw = exp(-dot(g, g)), gap = sw + 0.8*exp(-dot(h, h));
  return vec4(normalize(d), clamp(smoothstep(-0.10, 1.0, (a*b + b*c + c*a)*0.50 + 0.42*e + 0.18) + gap*(0.72 + 0.4*e) + 0.3*sw, 0.0, 1.0 + 0.3*sw)*mix(1.0, 0.15, smoothstep(24.0, 42.0, length(p.xz)))); }`;

const LEAF_VERT = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_vertex>
#if NUM_POINT_LIGHTS > 0
uniform float uOnPlants[NUM_POINT_LIGHTS];
#endif
attribute vec3 tint; attribute vec4 aux; uniform float uTime, uWind; varying vec2 vUv; varying vec3 vN, vW, vTint, vGlow; varying vec4 vAux;
void main(){ mat4 im = modelMatrix;
#ifdef USE_INSTANCING
  im = modelMatrix*instanceMatrix;
#endif
  vec4 wp = im*vec4(position, 1.0); vec3 o = im[3].xyz; float s = length(im[1].xyz), ph = dot(o.xz, vec2(0.37, 0.29)), pa = abs(aux.y)*6.2831;
  vec3 g = vec3(sin(uTime*0.83 + ph) + 0.45*sin(uTime*1.9 + ph*2.3 + pa), 0.35*sin(uTime*2.3 + pa), cos(uTime*0.71 + ph*1.3) + 0.45*cos(uTime*1.7 + ph*1.9 + pa)); wp.xyz += g*aux.x*uWind*min(s, 2.0);
  vN = normalize(mat3(im)*normal); vW = wp.xyz; vUv = uv; vAux = aux; vTint = tint;
#ifdef USE_INSTANCING_COLOR
  vTint *= instanceColor;
#endif
  vec4 mv = viewMatrix*wp; vGlow = vec3(0.0);
#if NUM_POINT_LIGHTS > 0
  for(int i = 0; i < NUM_POINT_LIGHTS; i++){ vec3 d = pointLights[i].position - mv.xyz; vGlow += pointLights[i].color*getDistanceAttenuation(length(d), pointLights[i].distance, pointLights[i].decay)*uOnPlants[i]; }
#endif
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  vDirectionalShadowCoord[0] = directionalShadowMatrix[0]*vec4(wp.xyz + uSunDirV*0.12, 1.0);
#endif
  gl_Position = projectionMatrix*mv; }`;
const LEAF_FRAG = /* glsl */ `
#include <common>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
uniform sampler2D tA, tN; uniform samplerCube uEnv; uniform float uEnvLod, uEnvK, uIsReflection, uThin, uGloss; uniform vec3 uSunDir, uCamPos; varying vec2 vUv; varying vec3 vN, vW, vTint, vGlow; varying vec4 vAux;
${ARENA_LIGHT}
float sunVis(){
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  vec3 c = vDirectionalShadowCoord[0].xyz; if(c.x <= 0.0 || c.x >= 1.0 || c.y <= 0.0 || c.y >= 1.0 || c.z >= 1.0) return 1.0; c.z += directionalLightShadows[0].shadowBias; vec2 t = 2.0/directionalLightShadows[0].shadowMapSize; float a = interleavedGradientNoise(gl_FragCoord.xy)*6.2831, s = sin(a), k = cos(a);
  return (texture(directionalShadowMap[0], c) + texture(directionalShadowMap[0], c + vec3(t*vec2(k, s), 0.0)) + texture(directionalShadowMap[0], c - vec3(t*vec2(k, s), 0.0)))/3.0;
#else
  return 1.0;
#endif
}
void main(){
  { float nf = clamp((1.0/gl_FragCoord.w - 0.75)/0.95, 0.0, 1.0); if(nf < 1.0 && nf <= fract(52.9829189*fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))))) discard; } // dissolves right in front of the lens
  vec2 du = dFdx(vUv), dv = dFdy(vUv); vec4 tx = texture2D(tA, vUv); float al = 1.0;
#ifdef CUT
  // sharpen the coverage to one pixel and keep it from thinning out with distance
  vec2 e1 = du*vec2(2048.0, 1024.0), e2 = dv*vec2(2048.0, 1024.0); float lod = max(0.0, 0.5*log2(max(dot(e1, e1), dot(e2, e2)) + 1e-9)); al = tx.a*(1.0 + lod*0.20); al = (al - 0.45)/max(fwidth(al), 1e-3) + 0.5; if(uIsReflection > 0.5) al = step(0.5, al); if(al < 0.03) discard; al = min(al, 1.0);
#endif
  vec4 nt = texture2D(tN, vUv); vec3 V = normalize(uCamPos - vW), N = normalize(vN); float leaf = step(0.0, vAux.y); if(leaf > 0.5 && !gl_FrontFacing) N = -N;
  { vec3 q0 = dFdx(vW), q1 = dFdy(vW), a = cross(q1, N), b = cross(N, q0), T = a*du.x + b*dv.x, B = a*du.y + b*dv.y; float d = max(dot(T, T), dot(B, B)); vec2 n = nt.xy*2.0 - 1.0; if(d > 0.0) N = normalize(N + (T*n.x + B*n.y)*inversesqrt(d)*mix(0.75, 1.0, leaf)); }
  vec3 alb = tx.rgb*vTint; float ao = vAux.z, thin = nt.b*uThin, gl = clamp(vAux.w*nt.a*uGloss, 0.0, 1.0), nl = dot(N, uSunDir), sh = sunVis(); vec3 sun = directionalLights[0].color*RECIPROCAL_PI*sh;
  float mx = max(alb.r, alb.g), green = smoothstep(0.75, 1.1, alb.g/max(alb.r, 1e-4)); vec3 tc = mix(alb*vec3(1.5, 0.9, 0.9), mx*vec3(0.80, 1.11, 0.28), green*0.85); // light that has passed through a leaf is yellower
  float fwd = pow(saturate(-dot(V, uSunDir)), 3.0); vec3 wax = alb + 0.028*gl*leaf + 0.012*gl; vec3 c = sun*(wax*saturate(nl*0.85 + 0.15) + tc*thin*(saturate(0.25 - nl*0.75)*1.05 + fwd*0.8)*mix(0.35, 1.0, ao));
  { vec4 ar = arenaLight(vW); float n2 = dot(N, ar.xyz); vec3 k = directionalLights[0].color*RECIPROCAL_PI*ar.w*ao; c += k*(wax*saturate(n2*0.85 + 0.15)*1.25 + tc*thin*saturate(0.2 - n2*0.8)*0.7); vec3 h2 = normalize(V + ar.xyz); c += k*pow(saturate(dot(N, h2)), mix(14.0, 60.0, gl))*gl*0.22*mix(0.3, 1.0, leaf);
    vec3 fd = (vec4(directionalLights[NUM_DIR_LIGHTS - 1].direction, 0.0)*viewMatrix).xyz; c += directionalLights[NUM_DIR_LIGHTS - 1].color*RECIPROCAL_PI*alb*saturate(dot(N, fd)*0.85 + 0.15)*ao; }
  vec3 i0 = textureLod(uEnv, N, uEnvLod).rgb, i1 = textureLod(uEnv, -N, uEnvLod).rgb; i0 = mix(i0, vec3(dot(i0, vec3(0.3, 0.6, 0.1)))*vec3(1.12, 1.0, 0.72), 0.7); c += (alb*i0 + tc*thin*0.18*i1)*uEnvK*ao*ao*0.9;
  float nv = saturate(dot(N, V)), own = mix(0.16, 1.0, leaf), F = 0.035 + 0.75*own*pow(1.0 - nv, 5.0); vec3 H = normalize(V + uSunDir); float p = mix(10.0, 110.0, gl); c += sun*pow(saturate(dot(N, H)), p)*(p + 8.0)*0.04*gl*(0.25 + F*3.0)*step(0.0, nl)*mix(0.5, 1.0, leaf);
  c += textureLod(uEnv, reflect(-V, N), uEnvLod*mix(0.85, 0.30, gl)).rgb*uEnvK*F*gl*ao*ao*1.3; c += alb*vGlow*0.22;
  gl_FragColor = vec4(c, al); }`;

/** The leaf shader. cut: textures with holes (cards, ferns). wind 0..2. thin: how much light shines through. */
export function leafMaterial(ctx, { cut = true, wind = 1, thin = 1, gloss = 1 } = {}) {
  const key = `leaf${cut}|${wind}|${thin}|${gloss}`, cache = (ctx.assets.leafMats ||= {}); if (cache[key]) return cache[key]; const T = atlas(ctx), u = ctx.uniforms;
  const E = (ctx.assets.leafEnv ||= (() => { const t = new THREE.WebGLCubeRenderTarget(4, { type: THREE.HalfFloatType }), r = ctx.renderer, old = r.getRenderTarget(), c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(); r.setClearColor(new THREE.Color(0.32, 0.36, 0.38), 1); for (let f = 0; f < 6; f++) { r.setRenderTarget(t, f); r.clear(true, false, false); } r.setRenderTarget(old); r.setClearColor(c, a); return { tex: { value: t.texture }, lod: { value: 0 }, k: { value: 1 } }; })());
  const m = new THREE.ShaderMaterial({ name: 'leaf', lights: true, side: THREE.DoubleSide, vertexShader: LEAF_VERT.replace('uSunDirV', 'uSunDir').replace('uniform float uTime', 'uniform vec3 uSunDir; uniform float uTime'), fragmentShader: LEAF_FRAG, defines: cut ? { CUT: 1 } : {},
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), tA: { value: T.map }, tN: { value: T.normalMap }, uEnv: E.tex, uEnvLod: E.lod, uEnvK: E.k, uIsReflection: u.uIsReflection, uOnPlants: u.uOnPlants, uThin: { value: thin }, uGloss: { value: gloss }, uSunDir: u.uSunDir, uCamPos: u.uCamPos, uTime: u.uTime, uWind: { value: wind } } });
  m.alphaToCoverage = cut; m.onBeforeRender = (r, scene) => { const e = scene.environment; if (e && e !== E.tex.value && e.isCubeTexture) { E.tex.value = e; E.lod.value = max(0, (e.mipmaps?.length || 1) - 1); } E.k.value = scene.environmentIntensity; }; return (cache[key] = m);
}
/** Depth material so that cards cast leafy shadows. */
export function leafDepth(ctx) { return (ctx.assets.leafDepth ||= (() => { // slope-scaled offset: thin leaves nearly parallel to the sun would shade themselves in stripes
  return new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, map: atlas(ctx).map, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 }); })()); }

// ------------------------------------------------------------------------------------------------ plants
const DARK = [0.72, 0.80, 0.80], WARM = [1.30, 1.30, 0.95], WHITE = [1, 1, 1], RED = [1, 1, 1], mulv = (a, k) => a.map((v) => v * k), mixv = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
const tr = (x, y, z, rx = 0, ry = 0, rz = 0, s = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(s, s, s));

export { OVATE, LANCE, PETAL, HEART, GRASS, FULL, WARM, vary, mixv, mulv, norm, tr as place };
/** Star-shaped red flower, diameter about 1, opening along +y. open 0..1: how far the petals fold back. */
export function flower(b, { open = 0.7, lod = 0, sway = 0.02 } = {}) {
  const r = b.r, nv = [7, 4, 3][lod], nu = [2, 1, 1][lod];
  for (let k = 0; k < 6; k++) { const inner = k % 2, a = (k / 6) * TAU + (r() - 0.5) * 0.18, L = (inner ? 0.60 : 0.56) * (0.94 + 0.12 * r()), t = mulv(RED, 0.88 + 0.26 * r()); b.blade({ at: [-sin(a) * 0.02, inner ? 0.012 : 0, -cos(a) * 0.02], yaw: a, pitch: (inner ? 1.12 : 0.98) - 0.38 * open + (r() - 0.5) * 0.16, bend: -(0.75 + 0.95 * open) * (0.85 + 0.3 * r()), bendAt: 1.6, len: L, wid: inner ? 0.148 : 0.116, prof: PETAL, nv, nu, fold: 0.30, curl: 0.42, wave: lod ? 0 : 0.09, waves: 1.6, twist: (r() - 0.5) * 0.5, turn: (r() - 0.5) * 0.25, cell: 2, tint: mulv(t, 0.75), tip: t, sway, sway0: sway, gloss: 0.75, ao: [0.55, 1] }); }
  if (lod < 2) for (let k = 0; k < (lod ? 3 : 7); k++) { const a = r() * TAU, l = 0.26 + 0.09 * r(), q = 0.20 + 0.16 * r(), e = [-sin(a) * l * q * 1.4, l, -cos(a) * l * q * 1.4]; b.tube([[0, 0, 0], [e[0] * 0.35, l * 0.55, e[2] * 0.35], e], 0.0065, 0.004, { sides: 3, tint: [4.5, 2.4, 0.5], tip: [6.5, 3.4, 0.6], sway, sway0: sway }); if (!lod) b.tube([e, [e[0] + 0.012 * cos(a), e[1] + 0.018, e[2] + 0.02 * sin(a)], [e[0] + 0.02 * cos(a), e[1] + 0.012, e[2] + 0.045 * sin(a)]], 0.014, 0.008, { sides: 3, tint: [6.5, 2.6, 0.3], sway, sway0: sway }); }
}
const stalk = (b, from, to, r0, r1, o = {}) => { const m = [lerp(from[0], to[0], 0.4), lerp(from[1], to[1], 0.62), lerp(from[2], to[2], 0.4)]; b.tube([from, m, to], r0, r1, { sides: o.sides || 4, tint: [0.75, 1.15, 0.65], ...o }); };

const KINDS = {
  /** rosette of arching fronds, about 1.7 m across */
  fern(b, lod) { const r = b.r, n = [11, 9, 6][lod]; for (let k = 0; k < n; k++) { const q = k / n, a = k * 2.39996 + r() * 0.3, inner = q > 0.62, t = mixv(vary(r, 0.16, 0.2), WARM, inner ? 0.45 : 0.1); b.blade({ yaw: a, pitch: inner ? 1.25 - 0.2 * r() : 0.75 + 0.35 * r(), bend: -(inner ? 1.1 : 1.35) - 0.35 * r(), len: (inner ? 0.75 : 0.95) + 0.15 * r(), wid: 0.17, prof: FULL, nv: [7, 4, 3][lod], nu: 1, fold: 0.22, twist: (r() - 0.5) * 0.7, turn: (r() - 0.5) * 0.4, cell: 3, tint: mulv(t, 0.8), tip: t, sway: 0.05, gloss: 0.6, ao: [0.30, 1] }); } },
  /** big glossy leaves arching out of one point, about 2 m across and 1.1 m high */
  broadleaf(b, lod) { const r = b.r, n = [9, 8, 6][lod]; for (let k = 0; k < n; k++) { const q = k / n, a = k * 2.39996 + (r() - 0.5) * 0.4, p = lerp(0.62, 1.32, q) + (r() - 0.5) * 0.15, st = lerp(0.42, 0.55, q) * (0.85 + 0.3 * r()), e = [-sin(a) * cos(p) * st, sin(p) * st, -cos(a) * cos(p) * st], t = mixv(vary(r, 0.14, 0.18), WARM, 0.55 * q); stalk(b, [0, 0, 0], e, 0.016, 0.009, { sides: lod ? 3 : 5, sway: 0.012, ao: [0.35, 0.8] }); b.blade({ at: e, yaw: a, pitch: p - 0.2, bend: -(1.25 + 0.45 * r()) * lerp(1, 0.8, q), bendAt: 1.15, len: 0.78 + 0.22 * r(), wid: 0.165 + 0.03 * r(), prof: OVATE, nv: [9, 5, 3][lod], nu: lod ? 1 : 2, fold: 0.30, curl: 0.35, wave: lod ? 0 : 0.10, waves: 2.2, twist: (r() - 0.5) * 0.6, turn: (r() - 0.5) * 0.35, cell: 0, tint: mulv(t, 0.85), tip: t, sway: 0.06, sway0: 0.012, gloss: 1, ao: [0.55, 1] }); } },
  /** red lilies over dark strap leaves, about 1.1 m high and 1.5 m across */
  lily(b, lod) { const r = b.r, n = [10, 8, 5][lod]; for (let k = 0; k < n; k++) { const a = k * 2.39996 + (r() - 0.5) * 0.4, q = k / n, t = mixv(mulv(vary(r, 0.15, 0.16), 0.95), WARM, 0.4 * q); b.blade({ yaw: a, pitch: lerp(0.65, 1.25, q), bend: -(1.2 + 0.5 * r()), bendAt: 1.2, len: 0.70 + 0.22 * r(), wid: 0.095 + 0.03 * r(), prof: LANCE, nv: [7, 4, 3][lod], nu: lod ? 1 : 2, fold: 0.34, wave: lod ? 0 : 0.07, twist: (r() - 0.5) * 0.7, turn: (r() - 0.5) * 0.4, cell: 1, tint: mulv(t, 0.75), tip: t, sway: 0.05, gloss: 1, ao: [0.35, 1] }); }
    const F = [[0.02, 0.92, 0.03, 0.66, 0.35, 0.75], [0.34, 0.66, -0.16, 0.50, 0.75, 0.9], [-0.33, 0.60, 0.16, 0.44, 0.85, 0.6]]; F.forEach(([x, y, z, s, lean, open], k) => { if (lod === 2 && k === 2) return; stalk(b, [x * 0.15, 0, z * 0.15], [x, y, z], 0.016, 0.012, { sides: 4, sway: 0.03, ao: [0.4, 1] }); const yaw = atan2(-x, -z); b.within(tr(x, y, z, -lean, yaw, 0, s), () => flower(b, { open, lod, sway: 0.04 })); }); },
  /** one red bloom of diameter 1 on a short stalk with a collar of leaves; opens along the growing direction */
  bloom(b, lod) { const r = b.r; b.tube([[0, -0.05, 0], [0.01, 0.12, 0.01], [0, 0.24, 0]], 0.035, 0.022, { sides: 4, tint: [0.75, 1.15, 0.65] }); b.within(tr(0, 0.22, 0, 0, 0.4, 0), () => flower(b, { open: 0.62, lod, sway: 0.015 })); for (let k = 0; k < (lod ? 5 : 7); k++) { const a = k * 2.39996 + r(), t = vary(r, 0.16, 0.18); b.blade({ at: [0, 0.02, 0], yaw: a, pitch: 0.35 + 0.35 * r(), bend: -0.9 - 0.4 * r(), len: 0.62 + 0.25 * r(), wid: 0.13, prof: LANCE, nv: [6, 4, 3][lod], nu: lod ? 1 : 2, fold: 0.3, twist: (r() - 0.5) * 0.6, cell: 1, tint: mulv(t, 0.7), tip: t, sway: 0.03, gloss: 1, ao: [0.4, 1] }); } },
  /** tuft of thin blades, 0.5 m high */
  grass(b, lod) { const r = b.r, n = [18, 11, 6][lod]; for (let k = 0; k < n; k++) { const a = r() * TAU, q = r(), t = vary(r, 0.25, 0.3); b.blade({ at: [(r() - 0.5) * 0.16, 0, (r() - 0.5) * 0.16], yaw: a, pitch: 1.45 - 0.55 * q, bend: -(0.5 + 1.1 * q), bendAt: 1.5, len: 0.35 + 0.3 * r(), wid: 0.012 + (lod ? 0.008 * lod : 0), prof: GRASS, nv: lod ? 2 : 4, nu: 1, fold: 0.5, cell: 5, tint: mulv(t, 0.65), tip: t, sway: 0.05, gloss: 0.4, ao: [0.35, 1] }); } },
  /** dense mound of leaves, 1 m radius, origin at the ground */
  bush(b, lod) { const r = b.r, n = [30, 20, 11][lod], C = [0, 0.42, 0], soft = (x, y, z) => { const a = x, c = y - C[1] + 0.35, d = z, l = Math.hypot(a, c, d) || 1; return [a / l, c / l, d / l]; }; for (let k = 0; k < n; k++) { const h = 1 - ((k + 0.5) / n) * 1.25, R = sqrt(max(0, 1 - h * h)), a = k * 2.39996, d = [cos(a) * R, h, sin(a) * R], q = 0.60 + 0.16 * r(), t = mixv(vary(r, 0.18, 0.2), WARM, 0.25 * max(0, h)); b.card(1, [d[0] * q * 0.95, max(0.12, C[1] + d[1] * q * 0.72), d[2] * q * 0.95], norm([d[0] + (r() - 0.5) * 0.9, d[1] + 0.15 + (r() - 0.5) * 0.7, d[2] + (r() - 0.5) * 0.9]), (lod === 2 ? 1.05 : 0.82) + 0.2 * r(), r() * TAU, { bulge: 0.2, soft, tint: t, ao: (x, y, z) => clamp(0.25 + 0.75 * Math.hypot(x, (y - 0.25) * 1.1, z), 0.25, 1), sway: 0.035, gloss: 0.8, seg: lod === 2 ? 1 : 2 }); } if (!lod) for (let k = 0; k < 14; k++) { const a = r() * TAU, h = 0.2 + 0.8 * r(), q = 0.62; b.blade({ at: [cos(a) * q * (1.1 - 0.5 * h), h * 0.85, sin(a) * q * (1.1 - 0.5 * h)], yaw: -a - PI / 2 + (r() - 0.5), pitch: 0.7 * h + 0.2 * r(), bend: -1.1, len: 0.34 + 0.12 * r(), wid: 0.075, nv: 4, nu: 1, cell: 4, tint: mixv(vary(r, 0.15, 0.2), WARM, 0.35), sway: 0.05, sway0: 0.035, gloss: 0.9 }); } },
  /** loose cloud of crown sprigs, 1 m radius, origin in the middle */
  canopy(b, lod) { const r = b.r, n = [24, 15, 8][lod], soft = (x, y, z) => { const l = Math.hypot(x, y + 0.25, z) || 1; return [x / l, (y + 0.25) / l, z / l]; }; for (let k = 0; k < n; k++) { // every second sprig stands out of the cloud, which gives a ragged outline
      const h = 1 - ((k + 0.5) / n) * 1.85, R = sqrt(max(0, 1 - h * h)), a = k * 2.39996 + r() * 0.9, out = k % 2, q = out ? 0.60 + 0.34 * r() : 0.28 + 0.30 * r(), d = [cos(a) * R, h, sin(a) * R], j = [r() - 0.5, r() - 0.5, r() - 0.5], f = out ? [d[1] * j[2] - d[2] * j[1], d[2] * j[0] - d[0] * j[2] + 0.12, d[0] * j[1] - d[1] * j[0]] : [d[0] + j[0] * 1.3, d[1] + 0.3 + j[1], d[2] + j[2] * 1.3];
      const t = mixv(mulv(vary(r, 0.22, 0.24), lerp(0.55, 1.05, clamp(h * 0.6 + 0.5, 0, 1))), mulv(WARM, 1.2), (out ? 0.75 : 0.45) * clamp(h + 0.35, 0, 1)); b.card(lod === 2 && !out ? 3 : 0, [d[0] * q, d[1] * q * 0.8, d[2] * q], norm(f), (out ? 0.74 : 0.95) * [1, 1.1, 1.35][lod] + 0.28 * r(), r() * TAU, { bulge: 0.22, soft, tint: t, ao: (x, y, z) => clamp(0.35 + 0.5 * Math.hypot(x, y, z) + 0.3 * y, 0.28, 1), sway: 0.05, gloss: 0.55, seg: lod === 2 ? 1 : 2 }); } },
  /** flat patch 1 x 1 m that hangs on a wall: lies in the xy plane, faces +z, grows along the normal nx, ny, nz when that is given */
  ivy(b, lod) { const r = b.r, soft = (x, y) => { const l = Math.hypot(x * 0.5, y * 0.35 + 0.25, 1); return [(x * 0.5) / l, (y * 0.35 + 0.25) / l, 1 / l]; }; for (let k = 0; k < (lod ? 2 : 4); k++) b.card(2, [(k - 1.5) * 0.12 * (lod ? 0 : 1), (r() - 0.5) * 0.2, 0.03 + 0.045 * k], norm([(r() - 0.5) * 0.35, 0.12 + 0.2 * r(), 1]), k ? 0.85 : 1.15, (r() - 0.5) * 0.5, { bulge: 0.10, soft, tint: vary(r, 0.16, 0.2), ao: 0.6 + 0.13 * k, sway: 0.01 + 0.006 * k, gloss: 0.75 }); if (!lod) for (let k = 0; k < 16; k++) { const L = 0.12 + 0.09 * r(); b.blade({ at: [(r() - 0.5) * 0.9, (r() - 0.4) * 0.8, 0.05 + 0.06 * r()], yaw: PI + (r() - 0.5) * 1.6, pitch: 0.2 - 0.5 * r(), bend: -0.9, len: L, wid: L * 0.42, prof: HEART, nv: 3, nu: 1, cell: 4, tint: mixv(vary(r, 0.2, 0.2), WARM, 0.25), sway: 0.02, sway0: 0.01, gloss: 0.9 }); } },
  /** hanging strand: from y = 0 down to y = -1, stretch it with s = [1, length, 1] */
  vine(b, lod) { const r = b.r, pts = []; for (let j = 0; j <= 6; j++) { const v = j / 6; pts.push([0.025 * sin(v * 9 + 1), -v, 0.025 * cos(v * 7)]); } b.tube(pts, 0.013, 0.007, { sides: 3, sway: 0.10, tint: [0.8, 0.85, 0.7] }); for (let k = 0; k < (lod ? 9 : 22); k++) { const v = 0.03 + 0.95 * (k / 22) * (lod ? 22 / 9 : 1), a = k * 2.4 + r(), L = (0.10 + 0.07 * r()) * (lod ? 1.4 : 1); b.blade({ at: [0.02 * sin(v * 9 + 1), -v, 0.02 * cos(v * 7)], yaw: a, pitch: 0.1 - 0.9 * r(), bend: -0.8, len: L, wid: L * 0.36, prof: OVATE, nv: 2, nu: 1, fold: 0.2, cell: 4, tint: vary(r, 0.25, 0.25), sway: 0.01, sway0: 0.10 * v * v, gloss: 0.7, ao: [0.7, 1] }); } },
  /** liana: hangs from y = 0 down to y = -4, tufts of leaves along a thin stem */
  liana(b, lod) { const r = b.r, pts = [], n = lod ? 7 : 12, f = (v) => [0.10 * sin(v * 8 + 1), -4 * v, 0.10 * cos(v * 6)]; for (let j = 0; j <= n; j++) pts.push(f(j / n)); b.tube(pts, 0.022, 0.010, { sides: 3, sway: 0.16, tint: [0.8, 0.85, 0.7], vScale: 3 }); const m = [120, 64, 30][lod]; for (let k = 0; k < m; k++) { const v = pow((k + r()) / m, 1.25) * 0.99, q = f(v), a = r() * TAU, L = (0.075 + 0.085 * r()) * [1, 1.3, 1.9][lod] * (0.6 + 0.6 * abs(sin(v * 17))); b.blade({ at: q, yaw: a, pitch: 0.25 - 1.0 * r(), bend: -0.9, len: L, wid: L * 0.36, prof: OVATE, nv: 2, nu: 1, fold: 0.2, cell: 4, tint: mixv(vary(r, 0.25, 0.25), WARM, 0.3 * r()), sway: 0.015, sway0: 0.16 * v * v, gloss: 0.7, ao: [0.7, 1] }); } },
  /** feather palm: long fronds on a short stem, 3 m across */
  palm(b, lod) { const r = b.r, n = [12, 10, 7][lod]; for (let k = 0; k < n; k++) { const q = k / n, a = k * 2.39996 + r() * 0.3, t = mixv(vary(r, 0.14, 0.18), WARM, 0.3 * q); b.blade({ at: [0, 0.12, 0], yaw: a, pitch: lerp(0.55, 1.3, q), bend: -(1.0 + 0.5 * r()), bendAt: 1.3, len: 1.5 + 0.35 * r(), wid: 0.34, prof: FULL, nv: [9, 5, 3][lod], nu: 1, fold: 0.38, twist: (r() - 0.5) * 0.8, turn: (r() - 0.5) * 0.4, cell: 7, tint: mulv(t, 0.8), tip: t, sway: 0.09, gloss: 0.9, ao: [0.35, 1] }); } },
  /** low cushion of tiny bright leaves for joints and stone edges, 0.3 m across */
  moss(b, lod) { const r = b.r, n = [7, 5, 3][lod]; for (let k = 0; k < n; k++) { const a = k * 2.4, q = k ? 0.09 : 0, soft = () => [0, 1, 0]; b.card(3, [cos(a) * q, 0.03 + 0.02 * r(), sin(a) * q], norm([cos(a) * 0.6 * (k ? 1 : 0), 1, sin(a) * 0.6 * (k ? 1 : 0)]), 0.19 + 0.05 * r(), r() * TAU, { bulge: 0.3, soft, tint: mulv([1.05, 1.12, 0.62], 0.75 + 0.5 * r()), sway: 0.002, gloss: 0.3, seg: lod ? 1 : 2, ao: 0.85 }); } },
};
const SOLID = { broadleaf: 1, lily: 1, bloom: 1, grass: 1, vine: 1, liana: 1 }, MAT = { canopy: { wind: 1.2 }, ivy: { wind: 0.6 }, moss: { wind: 0.3 } };
export const KIND_NAMES = Object.keys(KINDS);

export function plant(ctx, kind, lod = 0) {
  const c = (ctx.assets.plants ||= {}), k = kind + lod; if (c[k]) return c[k]; if (!KINDS[kind]) throw new Error('unknown plant ' + kind); const b = new Builder(kind.length * 131 + kind.charCodeAt(0)); KINDS[kind](b, lod);
  return (c[k] = { geometry: b.geometry(), material: leafMaterial(ctx, { cut: !SOLID[kind], ...(MAT[kind] || {}) }) });
}

// ------------------------------------------------------------------------------------------------ placing
const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _s = new THREE.Vector3(), _n = new THREE.Vector3(), _y = new THREE.Vector3(0, 1, 0), _z = new THREE.Vector3(0, 0, 1), _x = new THREE.Vector3(1, 0, 0);
/** Matrix of one list item. Ivy is a wall plant: its face (+z) turns to the normal and its top stays up. Everything else grows along the normal. */
export function mat4For(kind, o, out = new THREE.Matrix4()) {
  const s = o.s ?? 1; Array.isArray(s) ? _s.set(s[0], s[1], s[2]) : _s.setScalar(s); _p.set(o.x, o.y, o.z); const has = o.nx !== undefined || o.nz !== undefined || o.ny !== undefined; if (has) _n.set(o.nx || 0, o.ny || 0, o.nz || 0).normalize();
  if (kind === 'ivy') { if (has && abs(_n.y) < 0.98) { _q.setFromAxisAngle(_y, atan2(_n.x, _n.z)); _q2.setFromAxisAngle(_x, -Math.asin(clamp(_n.y, -1, 1))); _q.multiply(_q2); } else if (has) _q.setFromUnitVectors(_z, _n); else _q.identity(); _q.multiply(_q2.setFromAxisAngle(_z, o.yaw || 0)); }
  else { if (has) _q.setFromUnitVectors(_y, _n); else _q.identity(); _q.multiply(_q2.setFromAxisAngle(_y, o.yaw || 0)); if (o.tilt) _q.multiply(_q2.setFromAxisAngle(_x, o.tilt)); }
  return out.compose(_p, _q, _s);
}
/** Colour of one list item: hue < 0 bluer and darker, > 0 yellower; lum multiplies the brightness. */
export function tintFor(o, out = new THREE.Color()) { const h = o.hue || 0, l = (o.lum ?? 1) * (1 + 0.10 * h); return out.setRGB(l * (1 + 0.20 * h), l * (1 + 0.07 * h), l * (1 - 0.18 * h)); }

export function scatter(ctx, kind, list, { cast = false, sectors = 8, lod = 0 } = {}) {
  const g = new THREE.Group(), { geometry, material } = plant(ctx, kind, lod), bins = Array.from({ length: max(1, sectors) }, () => []); g.name = 'plants:' + kind;
  for (const o of list) bins[sectors > 1 ? Math.floor(((atan2(o.x, -o.z) + PI) / TAU) * sectors) % sectors : 0].push(o);
  const m = new THREE.Matrix4(), c = new THREE.Color(); for (const l of bins) { if (!l.length) continue; const im = new THREE.InstancedMesh(geometry, material, l.length); l.forEach((o, i) => { im.setMatrixAt(i, mat4For(kind, o, m)); im.setColorAt(i, tintFor(o, c)); }); im.computeBoundingSphere(); im.receiveShadow = true; if (cast) { im.customDepthMaterial = leafDepth(ctx); ctx.castStatic(im); } g.add(im); }
  return g;
}
