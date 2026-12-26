// The torn red cape: a small position-based cloth on the CPU, drawn as a smooth spline surface on the GPU.
// The cloth lives in a frame that travels with the hero (not turning with him), so a dash of 25 m/s or a restart never tears it;
// speed reaches it as air drag, changes of speed as a limited jolt.
import * as THREE from 'three';
import { bake, bakeNormal } from '../lib/texgen.js';
import { clamp, damp, lerp, sat, smooth } from '../lib/util.js';

const NX = 13, NY = 19, N = NX * NY, WIDTH = 0.7, LENGTH = 1.08, TAPER = 0.7, STEP = 1 / 240, SPREAD = 2.4, FOLD = 0.05, V = THREE.Vector3; // TAPER: width at the hem against the collar. SPREAD: air under the upper edge keeps the sheet broad
// Collar line, right to left, in the rest pose: [x, y, z, bone]. It starts under the cowl at the right of the neck and runs down over the left shoulder blade:
// that slant is what lets the cloth stream sideways as a broad sheet. It is shorter than the cloth is wide, so the cloth gathers into folds.
const COLLAR = [[0.14, 1.50, 0.085, 'clavR'], [0.075, 1.505, 0.13, 'chest'], [-0.02, 1.49, 0.148, 'chest'], [-0.10, 1.45, 0.155, 'chest'], [-0.16, 1.40, 0.155, 'chest'], [-0.19, 1.33, 0.15, 'chest']];
// what the cloth must not enter: bone, start and end in the rest pose, radius (2 cm more than the armour, the folds dip that deep)
const BODY = [['chest', [0, 1.34, 0.0], [0, 1.44, 0.02], 0.18], ['spine', [0, 1.16, 0], [0, 1.3, 0], 0.165], ['chest', [-0.17, 1.44, 0.01], [0.17, 1.44, 0.01], 0.115], ['hips', [-0.06, 0.98, 0.02], [0.06, 0.98, 0.02], 0.178], ['head', [0, 1.7, 0], [0, 1.8, -0.02], 0.15],
  ...['L', 'R'].flatMap((s) => { const m = s === 'L' ? -1 : 1; return [['thigh' + s, [0.1 * m, 0.92, 0], [0.105 * m, 0.55, 0], 0.115], ['shin' + s, [0.105 * m, 0.48, 0.02], [0.105 * m, 0.14, 0.02], 0.085], ['arm' + s, [0.225 * m, 1.45, 0], [0.235 * m, 1.21, 0], 0.105], ['fore' + s, [0.237 * m, 1.17, 0], [0.248 * m, 0.95, 0], 0.075]]; })];

const SPLINE = /* glsl */ `
uniform sampler2D uCloth, uRelief;
vec4 bsp(float f){ float g = 1.0-f; return vec4(g*g*g, 3.0*f*f*f-6.0*f*f+4.0, -3.0*f*f*f+3.0*f*f+3.0*f+1.0, f*f*f)/6.0; }
vec4 dbsp(float f){ float g = 1.0-f; return vec4(-g*g, 3.0*f*f-4.0*f, -3.0*f*f+2.0*f+1.0, f*f)*0.5; }
void clothAt(vec2 g, out vec3 P, out vec3 dU, out vec3 dV){
  vec2 b = clamp(floor(g), vec2(0.0), vec2(${NX - 2}.0, ${NY - 2}.0)), f = g - b; ivec2 o = ivec2(b); vec4 wx = bsp(f.x), dx = dbsp(f.x), wy = bsp(f.y), dy = dbsp(f.y); P = dU = dV = vec3(0.0);
  for(int j=0;j<4;j++){ vec3 r = vec3(0.0), s = vec3(0.0); for(int i=0;i<4;i++){ vec3 c = texelFetch(uCloth, o + ivec2(i,j), 0).xyz; r += c*wx[i]; s += c*dx[i]; } P += r*wy[j]; dU += s*wy[j]; dV += r*dy[j]; }
}
// the cloth plus the folds that are too narrow for the simulation
vec3 raise(vec2 uv, vec3 P, vec3 n){ return P + n*(textureLod(uRelief, uv, 0.0).r - 0.45)*${FOLD}*smoothstep(0.0, 0.07, uv.y); }`;

// Cloth coordinates in metres: p.x 0..WIDTH, p.y 0 (collar) .. LENGTH (hem).
const CLOTH = /* glsl */ `
const vec2 SZ = vec2(${WIDTH}, ${LENGTH});
// signed distance to the edge of the cloth, positive inside: torn tongues, slits, a few holes, frayed sides
float edge(vec2 uv){
  vec2 p = uv*SZ; float rough = 0.007*fbm(p*vec2(42.0,30.0), 4) + 0.012*fbm(p*vec2(13.0,9.0)+4.0, 3), y = p.y, d = 1.0;
  float x = p.x + 0.06*fbm(vec2(p.y*3.4, 3.0), 3)*smoothstep(0.55, 0.95, uv.y), k = floor(x/SZ.x*6.0), best = 1.0;                    // tongues wander sideways
  for(int i=-1;i<=1;i++){ float id = k+float(i); vec2 h = hash22(vec2(id, 5.0)); float c = (id+0.5+0.7*(h.x-0.5))/6.0*SZ.x;        // tears between the tongues, wide at the hem
    float len = mix(0.07, 0.36, h.y*h.y), top = SZ.y - 0.03 - len, w = (0.014+0.075*len)*pow(clamp((y-top)/(SZ.y-top), 0.0, 1.0), 1.25) - 0.001; best = min(best, y > top ? abs(x-c+0.009*sin(y*41.0+id)) - w : 1.0); }
  d = min(d, best);
  float t = x/SZ.x*6.0-0.5, ti = floor(t), a = hash12(vec2(ti, 9.0)), b = hash12(vec2(ti+1.0, 9.0)), tip = mix(a, b, smoothstep(0.3, 0.7, fract(t)));   // tongues end at different lengths
  float fray = ridged(vec2(p.x*38.0, y*7.0), 2)*0.045 + 0.03*abs(gnoise(vec2(p.x*95.0, y*9.0)));                                                  // threads hang out of the hem
  d = min(d, (SZ.y - 0.16*tip*tip - 0.01 - fray - y)*0.6);
  float side = 0.004 + 0.02*smoothstep(0.2, 1.0, uv.y)*abs(gnoise(vec2(y*11.0, 2.0))); d = min(d, min(p.x, SZ.x-p.x) - side);
  for(int i=0;i<4;i++){ vec2 h = hash22(vec2(float(i), 21.0)), g = hash22(vec2(float(i), 33.0)); vec2 c = vec2(0.06+0.58*h.x, SZ.y*mix(0.55, 0.88, sqrt(h.y))), q = (p-c)*vec2(1.0, 0.42); q = rot2((g.y-0.5)*1.2)*q; float r = mix(0.004, 0.012, g.x*g.x); d = min(d, length(q) - r + 0.004*gnoise(p*90.0)); }
  return d + rough*smoothstep(0.1, 0.9, uv.y) + 0.001*gnoise(p*240.0);
}
// height of the folds: gathers at the collar that open into long soft drapes
float folds(vec2 uv){
  float v = uv.y, w = 0.10*fbm(vec2(uv.x*3.0, v*2.4), 3); float g = sin((uv.x + w)*6.2832*5.0 + 1.8*gnoise(vec2(uv.x*3.5, v*2.0)))*0.5+0.5, b = smoothstep(0.18, 0.82, gnoise(vec2((uv.x + w*1.4)*5.0, v*1.5+7.0))*0.5+0.5), l = 1.0 - abs(gnoise(vec2((uv.x + w*0.8)*8.0, v*1.3+3.0))); b = 0.72*b + 0.34*l*l*l;
  float cre = ridged(vec2(uv.x*4.0 + v*1.2, v*5.0) + 0.6*fbm(uv*vec2(5.0,8.0), 3), 3);
  return mix(g*0.8, b, smoothstep(0.02, 0.5, v))*0.8 + 0.22*cre*smoothstep(0.1, 0.6, v) + 0.10*fbm(uv*vec2(18.0, 30.0), 3);
}`;

// The cyan lamps of the gauntlet and the bolts, a hand's breadth away, would turn the red cloth grey: soften their near field and warm them.
const LAMPS = THREE.ShaderChunk.lights_fragment_begin.replace('getPointLightInfo( pointLight, geometryPosition, directLight );', 'getPointLightInfo( pointLight, geometryPosition, directLight ); { float cold = max(0.0, directLight.color.b - directLight.color.r); directLight.color /= 1.0 + max(uOnHero[ i ], 0.5)*cold; directLight.color.gb *= mix(1.0, 0.55, cold/(0.3 + cold)); float warm = max(0.0, directLight.color.r - directLight.color.b)/6.0; directLight.color /= sqrt(1.0 + warm*warm); }');

export function createCape(ctx, rig) {
  // --- cloth state, relative to the hero's position
  const x = new Float32Array(N * 3), p = new Float32Array(N * 3), v = new Float32Array(N * 3), nor = new Float32Array(N * 3), pin0 = new Float32Array(NX * 3), pin1 = new Float32Array(NX * 3), phase = new Float32Array(N);
  const cy = LENGTH / (NY - 1), id = (i, j) => j * NX + i; let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); for (let k = 0; k < N; k++) phase[k] = rnd() * 0.9;
  // constraints: a, b, rest length, stiffness when stretched and when squeezed
  const link = []; const add = (a, b, l, s, q) => link.push([a, b, l, s, q]);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { // the lower half is cut into tongues: the threads across are weak there
    const across = lerp(0.9, 0.35, smooth(0.6, 0.95, j / (NY - 1))), cx = (WIDTH / (NX - 1)) * lerp(1, TAPER, smooth(0.1, 1, j / (NY - 1))); if (j) add(id(i, j - 1), id(i, j), cy, 1, 0.6); if (j && i) add(id(i - 1, j), id(i, j), cx, across, across * 0.4); if (j && i) { const l = Math.hypot(cx, cy); add(id(i - 1, j - 1), id(i, j), l, 0.28, 0.1); add(id(i, j - 1), id(i - 1, j), l, 0.28, 0.1); } if (j > 1) add(id(i, j - 2), id(i, j), cy * 2, 0.12, 0.12); if (j && i > 1) add(id(i - 2, j), id(i, j), cx * 2, 0.1, 0.16);
  }
  const M = link.length, A = new Uint16Array(M), B = new Uint16Array(M), L = new Float32Array(M), S = new Float32Array(M), Q = new Float32Array(M), WA = new Float32Array(M), WB = new Float32Array(M); link.forEach(([a, b, l, s, q], k) => { A[k] = a * 3; B[k] = b * 3; L[k] = l; S[k] = s; Q[k] = q; const wa = a < NX ? 0 : 1, wb = b < NX ? 0 : 1; WA[k] = wa / (wa + wb || 1); WB[k] = wb / (wa + wb || 1); });
  // collar points by arc length along the line, with small pleats
  const curve = new THREE.CatmullRomCurve3(COLLAR.map((c) => new V(c[0], c[1], c[2]))), pins = Array.from({ length: NX }, (_, i) => { const t = i / (NX - 1), a = curve.getPointAt(t), s = curve.getUtoTmapping(t) * (COLLAR.length - 1), k = Math.min(COLLAR.length - 2, Math.floor(s)), f = s - k, out = new V(a.x, 0, a.z).normalize(); a.addScaledVector(out, 0.02 * Math.sin(i * 2.1 + 0.6)); const b0 = COLLAR[k][3], b1 = COLLAR[k + 1][3]; return { b0: rig.bones[b0], b1: rig.bones[b1], f, p0: a.clone().sub(rig.rest[b0]), p1: a.clone().sub(rig.rest[b1]) }; });
  const caps = BODY.map(([b, a, c, r]) => ({ bone: rig.bones[b], a: new V(...a).sub(rig.rest[b]), b: new V(...c).sub(rig.rest[b]), r })), C0 = new Float32Array(caps.length * 6), C1 = new Float32Array(caps.length * 6), C = new Float32Array(caps.length * 6), a0 = new V(), a1 = new V(), root = rig.root.position, last = new V(), lastV = new V(), air = new V(), jolt = new V(), neck = new V(), hips = new V(), skip = new Uint8Array(N); /* steps for which a point ignores or only softly feels the body */ let fx = 0, fz = -1, upright = 1, side = 1; // fx, fz: where the chest faces

  function gather(pin, cap) { // collar and body where the bones are now
    for (let i = 0; i < NX; i++) { const q = pins[i]; a0.copy(q.p0).applyMatrix4(q.b0.matrixWorld); if (q.f > 0) a0.lerp(a1.copy(q.p1).applyMatrix4(q.b1.matrixWorld), q.f); a0.sub(root).toArray(pin, i * 3); }
    const m = rig.bones.chest.matrixWorld.elements, l = Math.hypot(m[8], m[10]) || 1; fx = -m[8] / l; fz = -m[10] / l; upright = smooth(0.35, 0.75, m[5]); neck.setFromMatrixPosition(rig.bones.neck.matrixWorld).sub(root); hips.setFromMatrixPosition(rig.bones.hips.matrixWorld).sub(root);
    for (let i = 0; i < caps.length; i++) { const c = caps[i]; a0.copy(c.a).applyMatrix4(c.bone.matrixWorld).sub(root).toArray(cap, i * 6); a0.copy(c.b).applyMatrix4(c.bone.matrixWorld).sub(root).toArray(cap, i * 6 + 3); }
  }
  function normals() {
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) { const l = id(Math.max(0, i - 1), j) * 3, r = id(Math.min(NX - 1, i + 1), j) * 3, u = id(i, Math.max(0, j - 1)) * 3, d = id(i, Math.min(NY - 1, j + 1)) * 3, ax = x[r] - x[l], ay = x[r + 1] - x[l + 1], az = x[r + 2] - x[l + 2], bx = x[d] - x[u], by = x[d + 1] - x[u + 1], bz = x[d + 2] - x[u + 2], nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, k = 1 / (Math.hypot(nx, ny, nz) + 1e-9), o = id(i, j) * 3; nor[o] = nx * k; nor[o + 1] = ny * k; nor[o + 2] = nz * k; }
  }

  function step(h, t, f, floorY) {
    const ux = air.x, uy = air.y, uz = air.z, sp = Math.hypot(ux, uz) + 0.01, sx = -uz / sp, sz = ux / sp, keep = Math.exp(-0.9 * h), flut = 0.55 + 0.13 * Math.min(sp, 9);
    for (let j = 1, k = NX; j < NY; j++) {
      // waves run from the collar to the tip
      const s = j / (NY - 1), belly = 9 * (1 - s) * (1 - s), a = Math.sin(t * 9.7 - s * 6.5), b = Math.sin(t * 19.6 - s * 9.5 + 1.3), c = Math.sin(t * 4.4 - s * 3 + 0.5), amp = flut * smooth(0, 0.7, s);
      for (let i = 0; i < NX; i++, k++) {
        const o = k * 3, w = phase[k], g = 7.2 + spread * Math.min(1, s * 3) * (i / (NX - 1) - 0.42) + belly * (i / (NX - 1)) ** 2, e = Math.sin(t * 13.1 - s * 8 + i * 0.9 + w * 2), lift = amp * (1.05 * a + 0.55 * b + 0.55 * c + 0.55 * e), sideways = amp * (0.7 * c - 0.6 * a + 0.75 * Math.sin(t * 7.3 - s * 5 + i * 0.55));
        const rx = ux + sx * sideways - v[o], ry = uy + lift - v[o + 1], rz = uz + sz * sideways - v[o + 2], nx = nor[o], ny = nor[o + 1], nz = nor[o + 2], q = rx * nx + ry * ny + rz * nz, push = q * (2.2 + 1.5 * Math.abs(q)), ct = 0.85;
        v[o] = (v[o] + (nx * push + rx * ct) * h) * keep; v[o + 1] = (v[o + 1] + (ny * push + ry * ct - g) * h) * keep; v[o + 2] = (v[o + 2] + (nz * push + rz * ct) * h) * keep;
        p[o] = x[o]; p[o + 1] = x[o + 1]; p[o + 2] = x[o + 2]; x[o] += v[o] * h; x[o + 1] += v[o + 1] * h; x[o + 2] += v[o + 2] * h;
      }
    }
    for (let i = 0; i < NX * 3; i++) x[i] = pin0[i] + (pin1[i] - pin0[i]) * f; for (let i = 0; i < C.length; i++) C[i] = C0[i] + (C1[i] - C0[i]) * f;
    for (let k = 0; k < M; k++) { const a = A[k], b = B[k], dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-9, e = d - L[k], g = (e / d) * (e > 0 ? S[k] : Q[k]), ga = g * WA[k], gb = g * WB[k]; x[a] += dx * ga; x[a + 1] += dy * ga; x[a + 2] += dz * ga; x[b] -= dx * gb; x[b + 1] -= dy * gb; x[b + 2] -= dz * gb; }
    // never longer than cloth: every point stays within reach of its place at the collar
    for (let j = 1, k = NX; j < NY; j++) { const m = j * cy * 1.015, m2 = m * m; for (let i = 0; i < NX; i++, k++) { const o = k * 3, c = i * 3, dx = x[o] - x[c], dy = x[o + 1] - x[c + 1], dz = x[o + 2] - x[c + 2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > m2) { const g = m / Math.sqrt(d2); x[o] = x[c] + dx * g; x[o + 1] = x[c + 1] + dy * g; x[o + 2] = x[c + 2] + dz * g; } } }
    // a cape belongs behind the shoulders: what has blown in front of the body is drawn back, through the body if need be, or it would stay wrapped round the neck
    for (let k = NX, o = NX * 3; k < N; k++, o += 3) {
      if (skip[k]) skip[k]--; if (upright <= 0) continue; const u = clamp((neck.y - x[o + 1]) / (neck.y - hips.y + 0.05), 0, 1.8), w = Math.min(1, u), dx = x[o] - neck.x - (hips.x - neck.x) * w, dz = x[o + 2] - neck.z - (hips.z - neck.z) * w, d = dx * fx + dz * fz - 0.03 - 0.12 * u; if (d <= 0) continue;
      const near = 1 - smooth(0.34, 0.6, Math.abs(dx * fz - dz * fx)); if (near > 0) { const g = d * 0.12 * near * upright; x[o] -= fx * g; x[o + 2] -= fz * g; p[o] -= fx * g * 0.7; p[o + 2] -= fz * g * 0.7; if (near > 0.4) skip[k] = 14; }
    }
    for (let c = 0; c < caps.length; c++) {
      const o = c * 6, r = caps[c].r, r2 = r * r, ax = C[o], ay = C[o + 1], az = C[o + 2], ex = C[o + 3] - ax, ey = C[o + 4] - ay, ez = C[o + 5] - az, el = 1 / (ex * ex + ey * ey + ez * ez);
      for (let k = NX * 3, q = NX; k < N * 3; k += 3, q++) { const sk = skip[q]; if (sk > 13) continue; const dx = x[k] - ax, dy = x[k + 1] - ay, dz = x[k + 2] - az, s = Math.min(1, Math.max(0, (dx * ex + dy * ey + dz * ez) * el)), qx = dx - ex * s, qy = dy - ey * s, qz = dz - ez * s, d2 = qx * qx + qy * qy + qz * qz; if (d2 < r2 && d2 > 1e-8) { const g = (r / Math.sqrt(d2) - 1) * (sk ? 0.2 : 1); x[k] += qx * g; x[k + 1] += qy * g; x[k + 2] += qz * g; } }
    }
    const inv = 1 / h; for (let o = NX * 3; o < N * 3; o += 3) { let grip = 1; if (x[o + 1] < floorY) { x[o + 1] = floorY; grip = Math.exp(-14 * h); } let a = (x[o] - p[o]) * inv, b = (x[o + 1] - p[o + 1]) * inv, c = (x[o + 2] - p[o + 2]) * inv; const s2 = a * a + b * b + c * c; if (s2 > 900) { const g = 30 / Math.sqrt(s2); a *= g; b *= g; c *= g; } v[o] = a * grip; v[o + 1] = b; v[o + 2] = c * grip; }
  }

  // --- drawing
  const data = new Float32Array((NX + 2) * (NY + 2) * 4), tex = new THREE.DataTexture(data, NX + 2, NY + 2, THREE.RGBAFormat, THREE.FloatType); tex.minFilter = tex.magFilter = THREE.NearestFilter;
  const put = (i, j, a, b, c) => { const o = ((j + 1) * (NX + 2) + i + 1) * 4; data[o] = a; data[o + 1] = b; data[o + 2] = c; data[o + 3] = 1; }, at = (i, j) => ((j + 1) * (NX + 2) + i + 1) * 4;
  const ext = (i, j, i1, j1, i2, j2) => { const a = at(i1, j1), b = at(i2, j2); put(i, j, 2 * data[a] - data[b], 2 * data[a + 1] - data[b + 1], 2 * data[a + 2] - data[b + 2]); };
  function upload() { // one extra ring of control points, so that the surface reaches its border
    for (let j = 0, k = 0; j < NY; j++) for (let i = 0; i < NX; i++, k += 3) put(i, j, x[k], x[k + 1], x[k + 2]);
    for (let i = 0; i < NX; i++) { ext(i, -1, i, 0, i, 1); ext(i, NY, i, NY - 1, i, NY - 2); } for (let j = -1; j <= NY; j++) { ext(-1, j, 0, j, 1, j); ext(NX, j, NX - 1, j, NX - 2, j); } tex.needsUpdate = true;
  }
  const r = ctx.renderer, size = [512, 1024];
  const map = bake(r, { size, srgb: true, repeat: false, glsl: `${CLOTH}
    vec4 texel(vec2 uv){ float e = edge(uv), h = folds(uv); vec2 q = uv*SZ; float n = fbm(q*vec2(7.0,5.0), 4), dirt = smoothstep(0.55, 1.0, uv.y)*(0.5+0.7*fbm(q*11.0+3.0, 4)), thread = gnoise(vec2(q.x*420.0, q.y*36.0));
      float nap = fbm(q*vec2(95.0,60.0), 3); vec3 c = mix(vec3(0.085,0.0120,0.0100), vec3(0.365,0.056,0.042), smoothstep(0.10, 0.88, h)); c *= 1.0 + 0.45*n + 0.16*thread + 0.30*nap; c = mix(c, vec3(0.13,0.028,0.016), clamp(dirt, 0.0, 1.0)*0.4);
      c = mix(c, vec3(0.55,0.13,0.075), (1.0-smoothstep(0.001, 0.007, e))*0.45); return vec4(max(c, 0.002), clamp(0.5 + e*70.0, 0.0, 1.0)); }` });
  const height = bake(r, { size, float: true, repeat: false, glsl: `${CLOTH}\nvec4 texel(vec2 uv){ return vec4(folds(uv), 0.0, 0.0, 1.0); }` }), normalMap = bakeNormal(r, height, { size, strength: 91 * FOLD, repeat: false }); height.userData.renderTarget.dispose(); // 91 = 64 / WIDTH: slopes in the map equal those of the raised folds below
  const relief = bake(r, { size: [128, 256], float: true, repeat: false, mips: false, glsl: `${CLOTH}\nvec4 texel(vec2 uv){ return vec4(folds(uv), 0.0, 0.0, 1.0); }` });
  const weave = bake(r, { size: 256, glsl: `vec4 texel(vec2 uv){ vec2 q = uv*24.0, i = floor(q), f = fract(q)-0.5; float o = mod(i.x+i.y, 2.0); vec2 g = o > 0.5 ? f : f.yx; float a = cos(g.x*3.1416)*(0.75+0.25*cos(g.y*3.1416)); vec2 n = o > 0.5 ? vec2(sin(f.x*3.1416), 0.35*sin(f.y*3.1416)) : vec2(0.35*sin(f.x*3.1416), sin(f.y*3.1416)); float k = 0.75+0.5*hash12(i); return vec4(n*0.5*k+0.5, a*k*0.8, 1.0); }` });
  const uCloth = { value: tex }, SX = 36, SY = 108, geo = new THREE.PlaneGeometry(1, 1, SX, SY), P = geo.attributes.position, UV = geo.attributes.uv; for (let i = 0; i < P.count; i++) { const u = UV.getX(i), w = 1 - UV.getY(i); P.setXYZ(i, u * (NX - 1), w * (NY - 1), 0); UV.setXY(i, u, w); }
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.82, metalness: 0, side: THREE.DoubleSide, alphaTest: 0.5, alphaToCoverage: true, normalScale: new THREE.Vector2(1, 1) });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uCloth, uRelief: { value: relief }, uWeave: { value: weave }, uSunDir: ctx.uniforms.uSunDir, uOnHero: ctx.uniforms.uOnHero });
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nuniform vec3 uSunDir;\n${SPLINE}`).replace('#include <beginnormal_vertex>', 'vec3 cP, cU, cV; clothAt(position.xy, cP, cU, cV); vec3 objectNormal = normalize(cross(cV, cU));').replace('#include <begin_vertex>', 'vec3 transformed = raise(uv, cP, objectNormal);')
      // thin cloth lets the light through: look the shadow up a little nearer to the sun, whichever way the surface faces
      .replace('#include <shadowmap_vertex>', THREE.ShaderChunk.shadowmap_vertex.replace(/vec3 shadowWorldNormal = transformNormalByInverseViewMatrix[^;]*;/, 'vec3 shadowWorldNormal = uSunDir * 2.4;'));
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#if NUM_POINT_LIGHTS > 0\nuniform float uOnHero[ NUM_POINT_LIGHTS ];\n#endif\nuniform sampler2D uWeave;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nvec4 wv = texture2D(uWeave, vMapUv*vec2(15.0, 27.0)); { vec3 wn = vec3((wv.xy*2.0-1.0)*0.42, 1.0); normal = normalize(tbn * normalize(vec3(mapN.xy + wn.xy, mapN.z))); }')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor = material.specularColorBlended = vec3(0.02); material.specularF90 = 0.15;') // wool does not mirror the sky at grazing angles
      .replace('#include <lights_fragment_begin>', `${LAMPS}
      { float back = saturate(-dot(normal, directionalLights[0].direction)*0.85 + 0.15), rim = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0); vec3 c = diffuseColor.rgb;
        reflectedLight.directDiffuse += directionalLights[0].color * gSunVis * back * c * vec3(0.27, 0.19, 0.20) * (0.9 + 0.2*wv.z);
        reflectedLight.directDiffuse += directionalLights[0].color * gSunVis * rim * c * 0.12; }`);
  };
  const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide, map, alphaTest: 0.5 }); depth.onBeforeCompile = (s) => { Object.assign(s.uniforms, { uCloth, uRelief: { value: relief } }); s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${SPLINE}`).replace('#include <begin_vertex>', 'vec3 cP, cU, cV; clothAt(position.xy, cP, cU, cV); vec3 transformed = raise(uv, cP, normalize(cross(cV, cU)));'); };
  const mesh = new THREE.Mesh(geo, material); mesh.name = 'cape'; mesh.frustumCulled = false; mesh.customDepthMaterial = depth; ctx.castDynamic(mesh); ctx.scene.add(mesh);

  // --- wind and motion
  let clock = 0, calm = 1, wake = 0, spread = SPREAD, fresh = true; const vel = new V(), dir = new V();
  function advance(dt, hero, warm) {
    clock += dt; vel.copy(hero?.vel || lastV.set(0, 0, 0)); if (warm) vel.set(0, 0, 0); const sp = Math.hypot(vel.x, vel.z), dash = !warm && (hero?.state === 'dash') ? 1 : 0;
    // steady wind towards -X with gusts. Running with the wind it dies down against the air he stirs himself.
    const with_ = sp > 0.5 ? Math.max(0, -vel.x / sp) * sat(sp / 5) : 0; calm = damp(calm, (1 - 0.8 * with_) * (1 - 0.6 * dash), 9, dt); spread = SPREAD * (1 - 0.7 * with_); const t = clock, gust = 0.86 + 0.3 * Math.sin(t * 0.71) * Math.sin(t * 0.43 + 1.7) + 0.16 * Math.sin(t * 1.9 + 0.4), k = lerp(0.5 + 1.15 * with_, 0.8, dash);
    const low = sat(hero?.aiming || 0) * (1.6 + 5.4 * with_); // while he aims the cloth hangs lower, so that it does not hide the arm
    dir.set(-7.4 * gust, 0.7 + 1.1 * Math.sin(t * 1.23) * Math.sin(t * 0.37 + 2) - low, 0.9 + 1.5 * Math.sin(t * 0.53 + 0.8)).multiplyScalar(calm); let ax = dir.x - vel.x * k, az = dir.z - vel.z * k;
    const behind = (ax * fx + az * fz) * upright, across = az * fx - ax * fz; if (Math.abs(across) > 1.5) side = Math.sign(across); if (behind > 0) { ax += -fx * behind - fz * side * behind * 0.5; az += -fz * behind + fx * side * behind * 0.5; } // wind from behind would throw it over his head: lead it past his side
    const rate = ax * ax + az * az > air.x * air.x + air.z * air.z ? 18 : 6; air.x = damp(air.x, ax, rate, dt); air.y = damp(air.y, dir.y - clamp(vel.y || 0, -6, 6) * 0.9, 12, dt); air.z = damp(air.z, az, rate, dt); const l = air.length(); if (l > 22) air.multiplyScalar(22 / l);
    // jolt: the part of a sudden change of speed that the cloth feels, spread over a few steps
    wake = dash ? 1 : damp(wake, 0, 5, dt); const jk = 0.32 * (1 - wake); jolt.x += clamp(vel.x - lastV.x, -7, 7) * jk; jolt.z += clamp(vel.z - lastV.z, -7, 7) * jk; jolt.y += clamp((root.y - last.y) / dt - lastV.y, -4, 4) * 0.4; lastV.set(vel.x, clamp((root.y - last.y) / dt, -8, 8), vel.z); last.copy(root);
    if (wake > 0.05) { const c = (NX >> 1) * 3, g = wake * 0.8, dx = (pin1[c] - pin0[c]) * g, dy = (pin1[c + 1] - pin0[c + 1]) * g, dz = (pin1[c + 2] - pin0[c + 2]) * g; for (let o = NX * 3; o < N * 3; o += 3) { x[o] += dx; x[o + 1] += dy; x[o + 2] += dz; } }
    const n = Math.max(1, Math.min(10, Math.ceil(dt / STEP))), h = Math.min(dt, 0.05) / n, give = (1 - Math.exp(-22 * dt)) / n, floorY = 0.02 - root.y; normals(); const jx = jolt.x * give, jy = jolt.y * give, jz = jolt.z * give; jolt.multiplyScalar(Math.exp(-22 * dt));
    for (let i = 1; i <= n; i++) { for (let j = 1, o = NX * 3; j < NY; j++) { const s = Math.min(1, j / 6); for (let q = 0; q < NX; q++, o += 3) { v[o] -= jx * s; v[o + 1] -= jy * s; v[o + 2] -= jz * s; } } step(h, clock - dt + h * i, i / n, floorY); }
    pin0.set(pin1); C0.set(C1);
  }
  function reset() {
    rig.root.updateMatrixWorld(true); gather(pin1, C1); pin0.set(pin1); C0.set(C1); last.copy(root); lastV.set(0, 0, 0); jolt.set(0, 0, 0); air.set(-7, 0.5, 1); calm = 1; wake = 0; v.fill(0); for (let j = 0, o = 0; j < NY; j++) for (let i = 0; i < NX; i++, o += 3) { x[o] = pin1[i * 3] - j * cy * 0.86; x[o + 1] = pin1[i * 3 + 1] - j * cy * 0.2 - i * 0.012 * Math.min(1, j / 4); x[o + 2] = pin1[i * 3 + 2] + j * cy * 0.32 + 0.02 * Math.sin(i * 1.7) * Math.min(1, j / 4); } p.set(x);
    for (let i = 0; i < 50; i++) advance(1 / 60, null, true); lastV.set(0, 0, 0); fresh = false; mesh.position.copy(root); upload();
  }
  function update(dt, t, hero) {
    if (fresh || last.distanceToSquared(root) > 9) reset(); if (dt > 0) { gather(pin1, C1); advance(Math.min(dt, 0.1), hero, false); upload(); } mesh.position.copy(root);
  }
  return { object: mesh, update, reset, points: x, air };
}
