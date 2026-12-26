// The hero, sculpted in rest pose (metres, feet on y = 0, facing -Z, right side at +X). Limbs are sculpted once, on the right, and mirrored.
import { D, E, SUIT, IVORY, LEATHER, METAL, CRYSTAL, chain, plate, shell, smax, h2 } from './heroModelKit.sdf.js';
import { capsule, ellipsoid, sphere, box, smin, mix, sstep, noise3 } from '../lib/sdf.js';
const { abs, min, max, sqrt, sin, cos, atan2, exp, PI } = Math;

const wrap = (a) => (a > PI ? a - 2 * PI : a < -PI ? a + 2 * PI : a);
const cap2 = (x, z, ax, az, bx, bz, r1, r2) => { const dx = bx - ax, dz = bz - az, t = max(0, min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz))); return h2(x - ax - dx * t, z - az - dz * t) - r1 - (r2 - r1) * t; };
const ell2 = (x, z, rx, rz) => { const k0 = h2(x / rx, z / rz), k1 = h2(x / (rx * rx), z / (rz * rz)); return k1 < 1e-6 ? -min(rx, rz) : (k0 * (k0 - 1)) / k1; };
const bump = (v, w) => exp(-(v * v) / (w * w));

// ------------------------------------------------------------------ bodies
function torsoBody(x, y, z) {
  const ax = sqrt(x * x + 1e-5); let d = ellipsoid(x, y, z, 0, 1.35, 0.005, 0.179, 0.19, 0.114);
  d = smin(d, capsule(ax, y, z, 0, 1.455, 0.014, 0.158, 1.45, 0.008, 0.068, 0.062), 0.05);
  d = smin(d, ellipsoid(ax, y, z, 0.081, 1.385, -0.052, 0.09, 0.072, 0.058), 0.03);
  return smin(d, smax(ell2(x, z - 0.002, 0.133, 0.094), abs(y - 1.12) - 0.13, 0.03), 0.07);
}
function pelvisBody(x, y, z) {
  const ax = sqrt(x * x + 1e-5); let d = ellipsoid(x, y, z, 0, 0.985, 0, 0.156, 0.112, 0.107);
  d = smin(d, ellipsoid(ax, y, z, 0.083, 0.925, 0.044, 0.088, 0.092, 0.083), 0.03);
  return smin(d, smax(ell2(x, z - 0.002, 0.133, 0.094), abs(y - 1.09) - 0.08, 0.02), 0.05);
}
function legBody(x, y, z) {
  let d = capsule(x, y, z, 0.103, 0.925, 0.004, 0.106, 0.56, -0.004, 0.094, 0.0605); d = smin(d, ellipsoid(x, y, z, 0.114, 0.79, -0.024, 0.077, 0.155, 0.074), 0.05);
  d = smin(d, ellipsoid(x, y, z, 0.106, 0.512, -0.01, 0.057, 0.06, 0.057), 0.04); let c = capsule(x, y, z, 0.106, 0.49, 0.003, 0.105, 0.11, 0.014, 0.0555, 0.041);
  c = smin(c, ellipsoid(x, y, z, 0.11, 0.378, 0.03, 0.057, 0.105, 0.058), 0.04); return smin(d, c, 0.035);
}
const legSkin = (x, y, z, o) => { chain(y, [1.0, 'hips', 0.94, 'hipH', 0.87, 'thigh', 0.585, 'thigh', 0.51, 'kneeH', 0.44, 'shin', 0.15, 'shin', 0.09, 'foot'], o); };
const footSkin = (x, y, z, o) => { if (y > 0.09) chain(y, [0.145, 'shin', 0.1, 'foot'], o); else chain(z, [-0.15, 'toe', -0.105, 'foot'], o); };
const armSkin = (x, y, z, o) => { chain(y, [1.54, 'clav', 1.48, 'shoH', 1.4, 'arm', 1.25, 'arm', 1.19, 'elbH', 1.13, 'fore', 0.968, 'fore', 0.93, 'wriH', 0.9, 'hand'], o); };
const trunkSkin = (x, y, z, o) => { chain(y, [1.03, 'hips', 1.13, 'spine', 1.2, 'spine', 1.31, 'chest'], o); };
const neckSkin = (x, y, z, o) => { chain(y, [1.5, 'chest', 1.56, 'neck', 1.6, 'neck', 1.66, 'head'], o); };

// ------------------------------------------------------------------ right leg with boot
const leg = {
  box: [-0.012, -0.006, -0.235, 0.232, 1.025, 0.14], cell: 0.0068, keep: 0.14, err: 0.0017,
  parts: [{ m: SUIT, b: legSkin }, { m: IVORY, b: 'thigh', v: 1 }, { m: IVORY, b: 'thigh', v: 1 }, { m: IVORY, b: 'kneeH', v: 1 }, { m: IVORY, b: 'kneeH', v: 1 }, { m: IVORY, b: 'shin', v: 1 }, { m: IVORY, b: 'shin', v: 1 }, { m: IVORY, b: 'shin' }, { m: SUIT, b: footSkin, v: 0.3 }, { m: SUIT, b: footSkin, v: 1 }, { m: IVORY, b: 'toe' }, { m: IVORY, b: 'foot', v: 1 }, { m: IVORY, b: 'foot' }, { m: IVORY, b: 'thigh', v: 1 }],
  ev(x, y, z) {
    for (let i = 1; i < 14; i++) D[i] = 1; const dx = x - 0.106; let b = 1;
    if (y > 0.06) {
      b = legBody(x, y, z); let s = b;
      if (y > 0.52 && y < 0.7) { const u = (y - 0.55) / 0.0425, f = u > 0 && u < 3 ? Math.pow(abs(sin(PI * u)), 0.6) : 0; s -= 0.0085 * f * sstep(0.35, -0.35, cos(atan2(dx, -z) + PI)); } // padded rolls above the knee
      if (y < 0.36 && y > 0.12) s -= 0.0035 * max(0, sin(y * 210)) * sstep(0.0, 0.03, z);
      D[0] = s;
    } else D[0] = 1;
    if (y > 0.54) { // cuisse in three plates with open strap gaps, inner thigh left bare; the hem arches up behind the knee
      const a = atan2(dx, -z), R = 0.088, w = -0.4 + 1.6 * sstep(0.67, 0.9, y), inner = (w - abs(wrap(a + 1.62))) * R, c = cos(a), aw = a < -1.95 ? a + 2 * PI : a, g = 0.0055 + 0.004 * sstep(0.68, 0.9, y), o = mix(0.0115, 0.0185, sstep(0.62, 0.78, y));
      const top = mix(0.965, 0.79, sstep(1.75, 2.45, abs(a))) + (a > 0 ? 0.03 : 0) * sstep(2.2, 1.9, abs(a)), r = max(inner, y - top, 0.587 + (c > 0 ? 0.092 : 0.06) * c * c - y), g1 = 0.36 + 0.42 * sstep(0.66, 0.93, y);
      plate(1, b, o, max(r, (aw - g1) * R + g + 0.005, (-1.95 - aw) * R)); plate(2, b, o + 0.002, max(r, (g1 - aw) * R + g + 0.006, (aw - 1.95) * R + g)); plate(13, b, o, max(r, (1.95 - aw) * R + g, (aw - 4.33) * R + 0.003));
    }
    if (y > 0.4 && y < 0.64) { // knee guard: cap in front, a plate on either side
      const a = atan2(dx, 0.004 - z), e = ellipsoid(x, y, z, 0.106, 0.522, 0.002, 0.073, 0.124, 0.09), u = abs(a) * 1.13, v = abs(y - 0.522) / (y > 0.522 ? 0.077 : 0.088);
      const dent = min(cap2(abs(dx), y, 0, 0.548, 0.034, 0.592, 0, 0), cap2(abs(dx), y, 0, 0.548, 0, 0.462, 0, 0)); shell(3, e - 0.004 * bump(abs(dx) - 0.02, 0.013) * sstep(0.42, 0.5, y) + 0.0042 * bump(dent, 0.0075), 0.008, 0.0125, (Math.pow(Math.pow(u * (1 + 0.28 * sstep(0.53, 0.45, y)), 3.2) + Math.pow(v, 3.2), 0.3125) - 1) * 0.056, 0.009);
      const p = abs(abs(a) - 1.47) * 0.068 - 0.017, q = abs(y - 0.51) - 0.05; shell(4, e, 0.004, 0.012, h2(max(p, 0), max(q, 0)) + min(max(p, q), 0) - 0.014, 0.008);
    }
    if (y > 0.07 && y < 0.54) {
      const zz = z - 0.008, a = atan2(dx, -zz), aa = abs(a), R = 0.058, aw = a < -1.6 ? a + 2 * PI : a, front = z < 0 ? 0.008 * bump(dx, 0.016) : 0;
      plate(5, b - front, mix(0.014, 0.02, sstep(0.12, 0.38, y)), max(y - 0.462 + 0.045 * bump(a, 0.34), 0.142 + 0.008 * (1 - cos(a)) - y, (aa - mix(1.55, 2.1, sstep(0.15, 0.33, y))) * R));
      const back = bump(aw - PI, 0.42); plate(6, b, mix(0.039, 0.019, sstep(1.1, 2.15, abs(aw - 2.86))) * mix(0.58, 1, sstep(0.255, 0.35, y)), max(y - 0.468 - 0.02 * back, 0.262 + 0.1 * max(0, 1 - abs(aw - PI) / 0.95) + 0.085 * sstep(1.5, 0.75, aw) - y, (0.66 - aw) * R, (aw - 5.05) * R), 0.012); plate(7, b, 0.015, max(abs(dx) - 0.019, -z, y - 0.345, 0.135 - y));
    }
    if (y < 0.2) {
      const out = smin(cap2(x, z, 0.105, 0.034, 0.107, -0.105, 0.037, 0.048), cap2(x, z, 0.107, -0.105, 0.101, -0.166, 0.047, 0.035), 0.02), q = out + 0.004, h = abs(y - 0.0125) - 0.0085; let sole = h2(max(q, 0), max(h, 0)) + min(max(q, h), 0) - 0.004;
      if (y < 0.012) sole += 0.0035 * max(0, sin(z * 260 + (x > 0.105 ? 1 : -1) * dx * 60)) * sstep(0.012, 0.004, y); D[9] = sole; E[9] = 0.08;
      let u = capsule(x, y, z, 0.105, 0.112, 0.016, 0.106, 0.066, -0.08, 0.047, 0.038); u = smin(u, ellipsoid(x, y, z, 0.104, 0.038, -0.138, 0.042, 0.036, 0.066), 0.035); u = smin(u, ellipsoid(x, y, z, 0.105, 0.06, 0.036, 0.041, 0.055, 0.042), 0.03);
      D[8] = max(u + (y > 0.1 ? 0.004 * sin(y * 330) * 0.5 : 0), 0.012 - y); plate(10, u, 0.0095, max(z + 0.115 - 0.05 * max(0, y - 0.05), 0.0215 - y)); const side = atan2(dx, y - 0.02);
      plate(11, u, 0.017, max(-0.128 - z, z + 0.012, abs(side) * 0.05 - 0.056 - 0.012 * sstep(-0.09, -0.02, z), 0.03 - y)); plate(12, u, 0.008, max(-z, abs(y - 0.105) - 0.0125));
      const an = ellipsoid(x, y, z, 0.105 + (dx > 0 ? 0.05 : -0.05), 0.09, 0.014, 0.009, 0.0235, 0.025); if (an < D[12]) { D[12] = an; E[12] = 0.03; }
    }
  },
};

// ------------------------------------------------------------------ belt, buckle, pouches, loin plate, hip petals, coat plate
/** Rounded box at (cx, y0, cz) facing deg (0 front, 90 right, 180 back). Called with a part index it also stores the border distance. */
const at = (cx, cz, deg, y0, hu, hv, hw, r) => { const p = (deg * PI) / 180, s = sin(p), c = cos(p); return (x, y, z, i, taper = 0) => { const u = (x - cx) * c + (z - cz) * s, n = (x - cx) * s - (z - cz) * c, v = y - y0, w = hu * (1 + (taper * v) / hv); if (i >= 0) E[i] = min(w - abs(u), hv - abs(v)) + 0.004; return box(u, v, n, 0, 0, 0, w, hv, hw, r); }; };
const mk = (deg, R, ...a) => at(R * sin((deg * PI) / 180), -R * cos((deg * PI) / 180), deg, ...a);
const boxes = [mk(141, 0.155, 1.062, 0.054, 0.041, 0.022, 0.019), mk(97, 0.178, 1.043, 0.05, 0.047, 0.03, 0.02), mk(-141, 0.155, 1.056, 0.05, 0.034, 0.02, 0.012), mk(-68, 0.171, 1.04, 0.045, 0.044, 0.028, 0.014), mk(58, 0.161, 1.04, 0.032, 0.036, 0.02, 0.012), mk(180, 0.133, 1.07, 0.058, 0.033, 0.018, 0.016)], tab = mk(147, 0.163, 0.99, 0.036, 0.027, 0.011, 0.009);
const buckle = mk(0, 0.127, 1.037, 0.053, 0.036, 0.018, 0.009), slot = mk(0, 0.145, 1.02, 0.024, 0.0055, 0.012, 0.003), loopR = mk(33, 0.151, 1.036, 0.0115, 0.034, 0.012, 0.006), loopL = mk(-33, 0.151, 1.036, 0.0115, 0.034, 0.012, 0.006);
const PX = -0.211, PZ = 0.108, PA = -136, PS = sin((PA * PI) / 180), PC = cos((PA * PI) / 180), onPouch = (out, ...a) => at(PX + out * PS, PZ - out * PC, PA, ...a); // big pouch: hangs at the left hip, its flap faces back
const pouch = onPouch(0, 0.925, 0.078, 0.104, 0.037, 0.018), strap = onPouch(0.041, 0.915, 0.012, 0.045, 0.007, 0.004), clasp = onPouch(0.047, 0.905, 0.017, 0.013, 0.007, 0.004), flapB = onPouch(0.001, 0.962, 0.0815, 0.071, 0.0425, 0.018), hanger = mk(-117, 0.168, 1.03, 0.034, 0.045, 0.02, 0.008);
const side = (n) => (x, y, z, o) => { o[0] = n + (x < 0 ? 'L' : 'R'); o[1] = 1; };
const hips = {
  box: [-0.32, 0.665, -0.19, 0.25, 1.185, 0.285], cell: 0.0069, keep: 0.135, err: 0.0017,
  parts: [{ m: SUIT, b: trunkSkin }, { m: LEATHER, b: 'hips' }, { m: IVORY, b: 'hips' }, { m: IVORY, b: 'hips', v: 1 }, { m: IVORY, b: 'hips', v: 0.5 }, { m: LEATHER, b: 'hips' }, { m: IVORY, b: 'loin', v: 1 }, { m: IVORY, b: side('tas'), v: 0.8 }, { m: IVORY, b: side('tas'), v: 0.8 }, { m: IVORY, b: 'skirt', v: 1 }, { m: IVORY, b: 'skirt' }, { m: LEATHER, b: 'pouch', v: 1 }, { m: LEATHER, b: 'pouch', v: 1 }, { m: IVORY, b: 'pouch' }, { m: IVORY, b: 'hips', v: 0.65 }],
  ev(x, y, z) {
    const ax = abs(x), b = pelvisBody(x, y, z), f = atan2(x, -z), c = cos(f); D[0] = b; E[0] = 1; for (let i = 1; i < 15; i++) D[i] = 1;
    if (y > 0.96 && y < 1.13) {
      const yb = 1.05 - 0.012 * c, rb = ell2(x, z, 0.153, 0.117), v = abs(y - yb), aw = abs(f); plate(1, rb, 0.0, v - 0.03, 0.006); plate(2, rb, 0.0105, max(v - 0.0265, (abs(aw - 0.82) - 0.33) * 0.14), 0.007);
      let m = 1, e = 0; for (let i = 0; i < 6; i++) { const d = boxes[i](x, y, z, 47, i === 5 ? -0.08 : 0.13); if (d < m) { m = d; e = E[47]; } } D[3] = m; E[3] = e; const bk = buckle(x, y, z, 4, 0.12); D[4] = smax(bk, -slot(x, y, z, -1), 0.003); D[5] = min(loopR(x, y, z, -1), loopL(x, y, z, -1), hanger(x, y, z, -1)); E[5] = 0.03;
    }
    if (z < 0 && ax < 0.1 && y < 1.06) { const w = 0.057 * (1 - Math.pow(max(0, min(1, (0.985 - y) / 0.186)), 3)) - 0.002; shell(6, -z - 0.122 - 0.012 * sstep(1.03, 0.95, y) + 2.4 * x * x - 0.004 * bump(x, 0.012), 0.006, 0.0125, max((ax - w) * 0.8, y - 1.03, 0.79 - y), 0.01); }
    if (ax > 0.03 && y < 1.07 && y > 0.8) { // two overlapping petals over each hip joint
      const h = smin(ellipsoid(ax, y, z, 0.02, 0.985, 0, 0.141, 0.12, 0.111), capsule(ax, y, z, 0.103, 0.925, 0.004, 0.106, 0.56, -0.01, 0.098, 0.079), 0.05), fa = atan2(ax - 0.02, -z);
      const pet = (i, f0, yt, L, W, off, tilt) => { const v = (yt - y) / L, u = ((fa - f0) * 0.15 - tilt * v * L) / W, q = (v - 0.45) / 0.56; shell(i, h, off + 0.012 * v, 0.0125, max((sqrt(u * u + q * q) - 1) * W * 0.85, y - yt), 0.009); };
      if (x > 0) pet(7, 1.98, 1.03, 0.185, 0.06, 0.033, 0.12); pet(8, 1.2, 1.03, 0.235, 0.06, 0.047, 0.04);
    }
    if (y < 1.04 && y > 0.95 && x > 0 && z > 0) D[14] = tab(x, y, z, 14, 0.42);
    if (x < 0.1 && z > -0.14 && y < 1.07) { // coat plates over the left rear, each running down to a point; U is the arc length from the spine, positive to the right
      let s = atan2(-x, -z); if (s < -1.2) s += 2 * PI; const U = (s - PI) * 0.165, h = 1.035 - y, r1 = ell2(x, z - 0.008, 0.171 + 0.12 * h, 0.144 + 0.13 * h);
      shell(9, r1, 0.004, 0.0125, max(-h, (U - 0.056 + 0.22 * h) * 0.98, (h - 0.165 - 0.8 * (0.014 - U)) * 0.8, -0.108 - 0.1 * h - U), 0.01);
      shell(10, r1, -0.013, 0.0115, max(-h, U + 0.05, (h - 0.225 - 1.0 * (-0.085 - U)) * 0.72, (-0.216 - 0.05 * h - U)), 0.01);
    }
    if (x < -0.05 && z > 0 && y < 1.1) { D[11] = pouch(x, y, z, 11); D[12] = flap(x, y, z); D[13] = min(strap(x, y, z, -1) + 1, clasp(x, y, z, -1)); E[13] = 0.03; }
  },
};
/** Flap with a round hem, and the strap that closes it */
function flap(x, y, z) { const u = (x - PX) * PC + (z - PZ) * PS, cut = 0.906 + 5.5 * u * u - y; return min(smax(flapB(x, y, z, 12), cut, 0.006), strap(x, y, z, -1)); }

// ------------------------------------------------------------------ torso: undersuit, chest, ribs, straps, back plate, neck
const torso = {
  box: [-0.232, 1.05, -0.172, 0.232, 1.68, 0.175], cell: 0.0069, keep: 0.112, err: 0.0017,
  parts: [{ m: SUIT, b: trunkSkin }, { m: IVORY, b: 'chest', v: 1 }, { m: IVORY, b: 'chest' }, { m: IVORY, b: 'chest' }, { m: IVORY, b: trunkSkin }, { m: IVORY, b: 'chest', v: 1 }, { m: IVORY, b: 'chest' }, { m: SUIT, b: neckSkin, v: 0.5 }, { m: SUIT, b: side('clav'), v: 0.5 }],
  ev(x, y, z) {
    const ax = abs(x), b = torsoBody(x, y, z); let s = b; for (let i = 1; i < 9; i++) D[i] = 1;
    if (y < 1.34) { const v = abs(sin((y - 0.6 * ax) * (z > 0 ? 68 : 82))); s -= z > 0 ? 0.007 * bump(ax, 0.017) * (0.55 + 0.45 * sin(y * 170)) + 0.007 * Math.pow(v, 0.55) * sstep(0.022, 0.034, ax) : 0.003 * Math.pow(abs(sin(y * 72)), 0.7); } D[0] = s;
    const arm = 0.102 - h2(h2(ax - 0.228, y - 1.437) * (y < 1.437 ? 1 : 0.9), max(0, abs(z) - 0.12)), seam = 0.016; // armhole cut
    if (y > 1.13) {
      const line = 1.268 + 0.55 * max(0, ax - 0.03) * sstep(0.03, 0.13, ax), low = 1.17 + 0.10 * sstep(0.055, 0.13, ax), pz = z - seam;
      plate(1, b, 0.021 + 0.004 * bump(ax - 0.07, 0.05) - 0.006 * bump(ax, 0.007), max(line + 0.004 - y, y - 1.52, arm, pz + 0.004), 0.009);
      plate(2, b, 0.017, max(y - line + 0.004, 1.262 - 0.25 * max(0, ax - 0.05) - y, arm, pz + 0.004, 0.02 - ax), 0.007); plate(3, b, 0.015, max(y - 1.258 + 0.25 * max(0, ax - 0.05), low - y, pz + 0.004, ax - 0.165), 0.007);
      const arch = 1.175 + 0.075 * sstep(0.137, 0.045, ax); plate(5, b, 0.022, max(arch - y, y - 1.52, arm, 0.004 - pz), 0.01);
      if (z > 0 && ax < 0.06) { const v = (y - 1.316) / 0.043, k = Math.floor(v), t = abs(v - k - 0.5) * 0.043; plate(6, b, 0.0268, max(ax - 0.026 + 0.14 * max(0, 1.4 - y), t - 0.0165, 1.316 - y, y - 1.48), 0.006, 0); }
    }
    if (y < 1.26 && z < 0) { const cx = 0.047 + 0.32 * max(0, y - 1.1); plate(4, b, 0.0105, max(abs(ax - cx) - 0.0145 - 0.05 * max(0, y - 1.13), y - 1.225, 1.045 - y), 0.006); }
    if (y > 1.44) D[7] = max(capsule(x, y, z, 0, 1.44, 0.014, 0, 1.68, -0.002, 0.063, 0.057) - 0.0028 * sin(y * 330), y - 1.665);
    { const q = h2(ax - 0.186, 0), r = h2(y - 1.44, z - 0.004); D[8] = h2(r - 0.083, q) - 0.018 + 0.003 * sin((r - ax) * 420); }
  },
};

// ------------------------------------------------------------------ right upper arm with pauldron and elbow
const arm = {
  box: [0.12, 1.125, -0.142, 0.378, 1.59, 0.142], cell: 0.0065, keep: 0.14, err: 0.0016,
  parts: [{ m: SUIT, b: armSkin }, { m: IVORY, b: 'arm', v: 1 }, { m: IVORY, b: 'pau', v: 1 }, { m: IVORY, b: 'pau', v: 1 }, { m: SUIT, b: 'elbH', v: 0.6 }],
  ev(x, y, z) {
    let b = capsule(x, y, z, 0.222, 1.44, 0, 0.235, 1.2, 0, 0.063, 0.05); b = smin(b, ellipsoid(x, y, z, 0.222, 1.455, 0, 0.07, 0.073, 0.073), 0.03); b = smin(b, ellipsoid(x, y, z, 0.23, 1.32, -0.014, 0.055, 0.085, 0.054), 0.03); b = smin(b, capsule(x, y, z, 0.236, 1.19, 0, 0.238, 1.13, -0.002, 0.048, 0.049), 0.03);
    D[0] = b - (y > 1.34 ? 0.0025 * sin(y * 230 + x * 60) : 0); for (let i = 1; i < 5; i++) D[i] = 1;
    if (y < 1.37 && y > 1.17) { const a = atan2(x - 0.234, -z); plate(1, b, 0.0145, smax(max(y - 1.338 - 0.014 * cos(a - 1.2), 1.222 + 0.014 * cos(a - 3.1) - y), (abs(wrap(a - 2.2)) - 2.08) * 0.06, 0.04), 0.009); }
    if (y > 1.28) {
      const e = ellipsoid(x, y, z, 0.233, 1.436, -0.004, 0.107, 0.11, 0.108), in1 = 0.161 + 1.05 * max(0, z - 0.004) - x, low = 1.408 + 0.022 * sstep(-0.01, 0.07, z) - 0.056 * sstep(0.03, -0.05, z) - 0.024 * sstep(0.25, 0.31, x);
      shell(2, e, 0.0, 0.0125, max(low - y, in1 + 0.35 * max(0, y - 1.5)), 0.009); shell(3, e, 0.0125, 0.0135, max(low + 0.036 - y, in1 + 0.016, -0.03 - z + 0.5 * (1.52 - y)), 0.009);
    }
    if (y < 1.27) D[4] = ellipsoid(x, y, z, 0.236, 1.188, 0.027, 0.039, 0.043, 0.034);
  },
};

// ------------------------------------------------------------------ forearms
const foreBody = (x, y, z) => smin(capsule(x, y, z, 0.236, 1.18, 0, 0.25, 0.935, -0.009, 0.049, 0.032), ellipsoid(x, y, z, 0.24, 1.115, 0.002, 0.051, 0.077, 0.053), 0.03);
const foreAng = (x, y, z) => { const t = (1.19 - y) / 0.26; return atan2(x - 0.236 - 0.014 * t, -(z + 0.01 * t)); };
/** Left bracer (sculpted on the right, mirrored): ivory shell, outer blade plate, wrist band */
const bracer = {
  box: [0.152, 0.9, -0.09, 0.335, 1.235, 0.092], cell: 0.006, keep: 0.16, err: 0.0013,
  parts: [{ m: SUIT, b: armSkin }, { m: IVORY, b: 'fore', v: 1 }, { m: IVORY, b: 'fore', v: 1 }, { m: IVORY, b: 'fore' }],
  ev(x, y, z) {
    const b = foreBody(x, y, z), a = foreAng(x, y, z), aw = a < -1.57 ? a + 2 * PI : a; D[0] = b; plate(1, b, 0.0135 + 0.006 * sstep(1.12, 1.17, y), max(y - 1.158 - 0.018 * cos(a - 1.9), 0.985 - y), 0.009);
    const q = (y - 1.085) / 0.092, u = (aw - 1.75) * 0.056 / 0.052; plate(2, b, 0.024, (sqrt(q * q + u * u) - 1) * 0.05, 0.009); plate(3, b, 0.0145, abs(y - 0.967) - 0.0105, 0.007);
  },
};
/** Right gauntlet: dark overlapping blades with grooves where the energy runs, and crystal fins on the outer edge */
const gauntlet = {
  box: [0.15, 0.895, -0.1, 0.36, 1.27, 0.125], cell: 0.0056, keep: 0.32,
  parts: [{ m: METAL, b: armSkin }, { m: METAL, b: 'fore', v: 0.2 }, { m: IVORY, b: 'fore', v: 0.3 }, { m: METAL, b: 'fore', v: 0.3 }, { m: METAL, b: 'fore', v: 0.5 }, { m: CRYSTAL, b: 'fore' }],
  ev(x, y, z) {
    const b = foreBody(x, y, z), a = foreAng(x, y, z), aw = a < -0.9 ? a + 2 * PI : a; D[0] = b;
    plate(1, b, 0.013, max(y - 1.172 - 0.02 * cos(a - 3.1), 0.975 - y), 0.008);
    // two long leaves (outer-back and front) and a wrist cuff
    const leaf = (i, a0, y0, y1, w, off) => { const t = (y - y0) / (y1 - y0), hw = w * sqrt(max(0, 1 - ((t - 0.55) / 0.56) ** 2)) - 0.004; plate(i, b, off, max(abs(wrap(a - a0)) * 0.056 - hw, y0 - y, y - y1), 0.007); };
    leaf(2, 1.85, 0.985, 1.205, 0.031, 0.0235); leaf(3, -0.35, 0.99, 1.16, 0.032, 0.0205); plate(4, b, 0.0165 + 0.004 * sin(a * 3), abs(y - 0.962 - 0.006 * cos(a * 2)) - 0.013, 0.007);
    let f = 1; const fin = (y0, l, h) => { const u = (y - y0) / l, n = h2(x - 0.24, z), az = wrap(aw - 1.72), t = max(0, min(1, u)), e = 0.054 + h * Math.pow(t, 0.8) * (1 - 0.12 * t); f = min(f, max((n - e - 0.006) * 0.8, abs(az) * n - 0.0095 * (1.15 - t), (y0 - y), (y - y0 - l * (0.35 + 0.65 * sstep(0.03, 0.03 + h, n))), 0.03 - n)); };
    if (x > 0.2) { fin(1.02, 0.15, 0.052); fin(0.985, 0.1, 0.034); } D[5] = f; E[5] = 0.03;
  },
};

// ------------------------------------------------------------------ hands (right hand; the left one is a mirrored glove)
const palmEv = (metal) => (x, y, z) => {
  let d = box(x, y, z, 0.2525, 0.888, -0.0085, 0.0165, 0.046, 0.0445, 0.0155); d = smin(d, capsule(x, y, z, 0.251, 0.945, -0.009, 0.252, 0.9, -0.009, 0.028, 0.03), 0.02); d = smin(d, capsule(x, y, z, 0.244, 0.915, -0.03, 0.236, 0.893, -0.049, 0.0215, 0.0165), 0.018);
  for (let i = 0; i < 4; i++) d = smin(d, sphere(x, y, z, 0.2535, 0.846 + 0.0025 * abs(i - 1.3), -0.045 + 0.0245 * i, 0.0138), 0.008); D[0] = d;
  const r = max(abs(z + 0.0085) - 0.037 + 0.1 * abs(y - 0.89), abs(y - 0.888) - 0.034, 0.255 - x); plate(1, d, 0.0075, r, 0.006); if (metal) { D[2] = 1; }
};
const palm = (metal) => ({ box: [0.205, 0.815, -0.078, 0.295, 0.985, 0.052], cell: 0.0048, keep: 0.26, err: 0.0006, parts: [{ m: metal ? METAL : SUIT, b: (x, y, z, o) => chain(y, [0.955, 'fore', 0.93, 'wriH', 0.905, 'hand'], o), v: 0.6 }, { m: metal ? METAL : IVORY, b: 'hand', v: metal ? 0.7 : 0 }], ev: palmEv(metal) });
/** Finger along the bones a -> b -> tip. Three armoured segments; the joints stay soft. */
const finger = (metal, i) => {
  const [x0, y0, z0, x1, y1, z1, len, r] = [[0.252, 0.845, -0.045, 0.252, 0.805, -0.047, 0.05, 0.0118], [0.255, 0.84, -0.02, 0.255, 0.795, -0.021, 0.054, 0.0122], [0.255, 0.843, 0.005, 0.255, 0.8, 0.006, 0.051, 0.0118], [0.252, 0.85, 0.028, 0.252, 0.815, 0.03, 0.043, 0.0106]][i];
  const x2 = x1 - 0.007, y2 = y1 - len * 0.55, z2 = z1, x3 = x1 - 0.019, y3 = y1 - len, z3 = z1, n = i + 1, skin = (x, y, z, o) => chain(y, [y0 + 0.012, 'hand', y0 - 0.004, 'fa' + n, y1 + 0.009, 'fa' + n, y1 - 0.009, 'fb' + n], o);
  return { box: [x3 - 0.02, y3 - 0.018, z0 - 0.02, x0 + 0.022, y0 + 0.012, z0 + 0.022], cell: 0.0042, keep: 0.24, err: 0.0005, ao: { dist: 0.02, steps: 3 }, parts: [{ m: metal ? METAL : SUIT, b: skin, v: 0.8 }, { m: metal ? METAL : SUIT, b: 'fa' + n, v: 0.9 }, { m: metal ? METAL : SUIT, b: 'fb' + n, v: 0.9 }],
    ev(x, y, z) {
      let d = capsule(x, y, z, x0, y0, z0, x1, y1, z1, r * 0.98, r * 0.92); d = min(d, capsule(x, y, z, x1, y1, z1, x2, y2, z2, r * 0.92, r * 0.86), capsule(x, y, z, x2, y2, z2, x3, y3, z3, r * 0.86, r * 0.74)); D[0] = d;
      const back = 0.002 - (x - mix(x0, x3, sstep(y0, y3, y))) * 0.8; plate(1, d, 0.0026, max(y - y0 + 0.006, y1 + 0.008 - y, back - 0.006), 0.003); plate(2, d, 0.0026, max(y - y1 + 0.006, back - 0.006, 0.0022 - abs(y - y2 - 0.001)), 0.003);
    } };
};
const thumb = (metal) => ({ box: [0.19, 0.8, -0.108, 0.262, 0.92, -0.024], cell: 0.0042, keep: 0.24, err: 0.0005, ao: { dist: 0.02, steps: 3 }, parts: [{ m: metal ? METAL : SUIT, b: (x, y, z, o) => chain(y, [0.905, 'hand', 0.888, 'ta', 0.872, 'ta', 0.852, 'tb'], o), v: 0.8 }, { m: metal ? METAL : SUIT, b: 'tb', v: 0.9 }],
  ev(x, y, z) { let d = capsule(x, y, z, 0.238, 0.9, -0.044, 0.225, 0.86, -0.068, 0.0155, 0.0128); d = min(d, capsule(x, y, z, 0.225, 0.86, -0.068, 0.2165, 0.828, -0.083, 0.0128, 0.0095)); D[0] = d; plate(1, d, 0.0026, max(y - 0.856, -(x - 0.222) * 0.8 - 0.006), 0.003); } });

// ------------------------------------------------------------------ helmet
const HK = 1.07; // overall helmet scale about the crown
const HORN = Array.from({ length: 9 }, (_, i) => { const t = i / 8, a = (1 - t) ** 3, b = 3 * t * (1 - t) ** 2, c = 3 * t * t * (1 - t), d = t ** 3; return [[0.103, 0.142, 0.147, 0.106], [1.762, 1.832, 1.888, 1.917], [-0.020, -0.006, 0.055, 0.154]].map((p) => p[0] * a + p[1] * b + p[2] * c + p[3] * d); });
const brow = (ax) => 1.7575 + 0.34 * max(0, sqrt(ax * ax + 0.0004) - 0.02);
/** Signed distance (front view) to the dark parts of the face: brow slit and the two eye panels. Negative inside. */
function visor(ax, y) {
  const b = brow(ax), slit = abs(y - b - 0.008) - 0.0082, nose = ax - (0.0165 + 0.1 * max(0, y - 1.665)), wing = max(y - (ax < 0.082 ? b - 0.0125 : b + 0.004), -nose, (ax - 0.0245 - (y - 1.66) * 0.71) * 0.8, 1.648 - y); return min(slit, wing);
}
const head = {
  box: [-0.172, 1.555, -0.172, 0.172, 2.05, 0.225], cell: 0.0056, keep: 0.19, err: 0.0009,
  parts: [{ m: SUIT, b: 'head', v: 0.5 }, { m: IVORY, b: 'head', v: 0.4 }, { m: IVORY, b: 'head', v: 0.55 }, { m: SUIT, b: 'head', v: 2 }, { m: IVORY, b: 'head', v: 1 }, { m: IVORY, b: 'head', v: (x, y, z, nx, ny, nz) => { const q = sstep(-0.01, 0.05, z); return 2 + sstep(0.12, -0.2, Math.sign(x) * nx * mix(0.9, 0.46, q) + ny * mix(0.1, 0.55, q) - nz * mix(0.42, 0.7, q)); } }, { m: IVORY, b: 'head', v: 1 }],
  ev(x, y, z) {
    x /= HK; y = 1.9 + (y - 1.9) / HK; z /= HK; const ax = sqrt(x * x + 1e-6), dome = ellipsoid(x, y, z, 0, 1.773, 0.002, 0.107, 0.127, 0.136); let j = ellipsoid(x, y, z, 0, 1.745, -0.012, 0.102, 0.137, 0.127);
    j = smax(j, ((ax - 0.103) * 0.86 - (y - 1.72) * 0.42 - (z + 0.02) * 0.2) * 1.02, 0.02); j = smax(j, -(y - 1.69) * 0.93 + (z - 0.02) * 0.36, 0.014); j = smax(j, (-z - 0.127 + 0.3 * ax - 0.22 * (y - 1.76)) * 0.92, 0.014);
    D[0] = smax(ellipsoid(x, y, z, 0, 1.725, 0.016, 0.083, 0.1, 0.096) - 0.0022 * sin(y * 250), 1.6 - y, 0.01); const front = z < 0.02, V = front ? visor(ax, y) : 1;
    plate(2, j, 0, max(front ? 0.0005 - V : -1, z - 0.045), 0.006); D[3] = max(j + 0.008, z - 0.05); E[2] = max(0, V);
    const t = sstep(-0.035, 0.035, z), cut = mix(brow(ax) + 0.0165, 1.774 - 8 * x * x, t); plate(1, dome, 0.0055 + 0.0032 * t * sstep(0.053, 0.049, y - cut), cut - y, 0.006); // the rim arches up over the nape
    D[4] = capsule(ax * 1.45, y, z, 0.107 * 1.45, 1.752, 0.02, 0.094 * 1.45, 1.682, -0.008, 0.0265, 0.0195) * 0.75; E[4] = 0.031 - h2(y - max(1.682, min(1.752, y)), z + 0.008 - 0.4 * (max(1.682, min(1.752, y)) - 1.682)); D[6] = max(ellipsoid(ax, y, z, 0.1, 1.764, -0.028, 0.026, 0.039, 0.039), ax - 0.1165); E[6] = 0.042 - h2(y - 1.764, z + 0.028);
    // horn: a tapering hollow blade along a curve. It leaves the helmet flat against its side and twists, so that the hollow looks back
    let bt = 0, bd = 1e9, bi = 0; for (let i = 0; i < 8; i++) { const A = HORN[i], B = HORN[i + 1], dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], q = max(0, min(1, ((ax - A[0]) * dx + (y - A[1]) * dy + (z - A[2]) * dz) / (dx * dx + dy * dy + dz * dz))), d = (ax - A[0] - dx * q) ** 2 + (y - A[1] - dy * q) ** 2 + (z - A[2] - dz * q) ** 2; if (d < bd) { bd = d; bt = q; bi = i; } }
    const A = HORN[bi], B = HORN[bi + 1], tx = B[0] - A[0], ty = B[1] - A[1], tz = B[2] - A[2], tl = sqrt(tx * tx + ty * ty + tz * tz), s = (bi + bt) / 8, px = ax - A[0] - tx * bt, py = y - A[1] - ty * bt, pz = z - A[2] - tz * bt;
    // outward normal of the blade: sideways at the root, up and forward from the middle on, made perpendicular to the curve
    const tw = sstep(0.06, 0.5, s); let ox = mix(0.9, 0.46, tw), oy = mix(0.1, 0.55, tw), oz = mix(-0.42, -0.7, tw); const k = (ox * tx + oy * ty + oz * tz) / (tl * tl); ox -= k * tx; oy -= k * ty; oz -= k * tz; const ol = sqrt(ox * ox + oy * oy + oz * oz); ox /= ol; oy /= ol; oz /= ol; const wx = (ty * oz - tz * oy) / tl, wy = (tz * ox - tx * oz) / tl, wz = (tx * oy - ty * ox) / tl;
    const n = px * ox + py * oy + pz * oz, w = px * wx + py * wy + pz * wz, al = (px * tx + py * ty + pz * tz) / tl, W = 0.044 * sqrt(min(1, (s + 0.012) / 0.11)) * Math.pow(1 - s, 0.66) * (0.9 + 0.6 * s * (1 - s)) + 0.003, H = 0.0215 * Math.pow(1 - s, 0.5) + 0.0036, m = n + H * 0.9 * (w / W) ** 2 * (1 - 0.6 * s), hol = (sqrt((w / (W * 0.76)) ** 2 + ((m + H * 1.2) / (H * 1.3)) ** 2) - 1) * H * 0.7 + 0.02 * sstep(0.55, 0.9, s) + 0.02 * sstep(0.2, 0.05, s);
    D[5] = smax(max((sqrt((w / W) ** 2 + (m / H) ** 2) - 1) * H * (0.55 + 0.45 * min(1, abs(m) / (abs(w) * 0.4 + 1e-4))), abs(al) - 0.004), -hol, 0.003); E[5] = max(0, W - abs(w)); for (let i = 0; i < 7; i++) { D[i] *= HK; E[i] *= HK; }
  },
};

// ------------------------------------------------------------------ scarf: a cowl of thick folds
const scarf = {
  box: [-0.3, 1.33, -0.228, 0.292, 1.715, 0.262], cell: 0.0066, keep: 0.24, err: 0.0009, lip: 1.5, ao: { dist: 0.06, steps: 5 }, parts: [{ m: SUIT, b: (x, y, z, o) => { chain(y, [1.5, 'chest', 1.6, 'neck'], o); if (o[3]) o[3] *= 0.6; } }],
  ev(x, y, z) {
    const f = atan2(x, -(z - 0.004)), c = cos(f), sf = sin(f), r = h2(x, z - 0.004), sq = sqrt(c * c + 0.05), cf = 0.5 * (sq + c), cb = 0.5 * (sq - c); // f: 0 front, +-PI back; cf, cb: how much front, how much back
    const rt = 0.083 + 0.017 * cf, yt = 1.617 - 0.043 * c + 0.03 * cb - 0.007 * sf * sf + 0.005 * sin(f * 2 + 1), bl = max(0, cos(f + 2.3)) ** 2, rb = 0.226 - 0.072 * cf * cf - 0.05 * cb * cb + 0.02 * bl + 0.006 * sin(f * 2 + 0.7), yb = 1.552 - 0.107 * cf - 0.104 * cb - 0.062 * bl + 0.006 * sin(f * 3 - 0.6); // bl: over the left shoulder blade, where the cape begins
    const dx = rb - rt, dy = yb - yt, L = sqrt(dx * dx + dy * dy), px = r - rt, py = y - yt, t = (px * dx + py * dy) / (L * L), q = max(0, min(1, t)), n = (-px * dy + py * dx) / L - 0.024 * sin(PI * Math.pow(q, 0.8)), al = (t - q) * L;
    // f / 2PI makes the folds climb by one per turn: the cloth is wrapped, not stacked. Same phase as cowlFold() in heroModel.js, keep in sync.
    const lean = f / (2 * PI), wob = 0.17 * sin(f * 2 - 0.8) + 0.11 * sin(f * 3 + 1.9) + 0.04 * sin(f * 5 + 0.4) + 0.2 * sin(q * 5.2 + 2.2 * sf + 0.6), u = q * (3.9 - 0.45 * cf + 0.5 * cb + 0.35 * sf) + lean + wob, g = sqrt(sin(PI * u) ** 2 + 0.06) * 0.971, id = noise3(sf * 1.7 + 4.1, c * 1.7, q * 3.1), dep = 0.5 + 0.5 * sin(4.2 * sf - 2.6 * c + q * 9), amp = 0.0195 * (0.52 + 0.42 * dep + 0.16 * id) * (0.3 + 0.7 * sstep(0.02, 0.36, q)); // shallow at the neck, where the folds run close together
    D[0] = h2(n, al) - 0.0175 - amp * (g - 0.55) * (n > 0 ? 1 : 0.3) - 0.0015 * noise3(x * 30, y * 30, z * 30) - 0.0012 * sin(u * 4 * PI + 1.1 * sin(f * 3)); E[0] = 0.05;
  },
};

export const PIECES = { head, torso, hips, leg, arm, bracer, gauntlet, scarf, palmR: palm(true), palmL: palm(false), thumbR: thumb(true), thumbL: thumb(false), ...Object.fromEntries([0, 1, 2, 3].flatMap((i) => [['fingR' + i, finger(true, i)], ['fingL' + i, finger(false, i)]])) };
