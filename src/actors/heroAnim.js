// Procedural animation of the hero.
// A pose is a flat set of numbers in the frame of rig.root (angles, pelvis place, goals for the feet). Every state writes a target pose,
// a change of state is "inertialised" (the difference to the old pose, with its speed, dies out like a spring), and the legs are solved by IK last.
// Feet that carry weight are locked in world space, so they cannot slide. The run cycle advances with the distance covered, never with time.
import * as THREE from 'three';
import { TAU, clamp, damp, lerp, sat, smooth, wrapAngle } from '../lib/util.js';

const V = THREE.Vector3, Q = THREE.Quaternion, AX = new V(1, 0, 0), DOWN = new V(0, -1, 0), _e = new THREE.Euler(), _m = new THREE.Matrix4();

// --- pose layout. lean = forward, yaw = left, roll = to the left
const BODY = 'hx hy hz hp hw hr sp sw sr cp cw cr lp lw lr lk fr'.split(' ');   // pelvis place and lean/yaw/roll, spine, chest, head (look down, yaw, roll), lk: head held level (1) or carried by the chest (0), fr: feet follow the pelvis (1)
const ARM = 'cu cf af aa at el pr wf wd fi fs th'.split(' ');                    // collarbone up/forward, upper arm forward/out/twist in, elbow, palm down, wrist to the palm/tilt, fist, finger spread, thumb
const LEG = 'fx fy fz fw fp ft kn gx gy gz gp'.split(' ');                       // ball of the foot, its yaw, heel up, toe bend, knee out; gx..gp: the same goal in the pelvis frame
const SIDES = ['L', 'R'], SG = { L: -1, R: 1 }, KEYS = [...BODY, ...SIDES.flatMap((s) => [...ARM, ...LEG].map((k) => k + s))];
const ANGLES = new Set(KEYS.filter((k) => !/^(h[xyz]$|lk$|fr$|f[xyzis][LR]|g[xyz][LR])/.test(k))), FEET = SIDES.flatMap((s) => ['fx', 'fy', 'fz', 'fw', 'fp', 'ft'].map((k) => k + s)), R_ARM = new Set(ARM.map((k) => k + 'R'));
const ZERO = Object.fromEntries(KEYS.map((k) => [k, 0])); Object.assign(ZERO, { hy: 1, lk: 1, fxL: -0.105, fxR: 0.105, fzL: -0.13, fzR: -0.13, fiL: 1, fiR: 1, gxL: -0.12, gxR: 0.12, gyL: -0.8, gyR: -0.8 });

const eul = (q, lean, yaw, roll) => q.setFromEuler(_e.set(-lean, yaw, roll, 'YXZ'));
const copy = (o, a) => { for (const k of KEYS) o[k] = a[k]; return o; };
const mix = (o, b, w) => { if (w > 0) for (const k of KEYS) o[k] += (b[k] - o[k]) * w; return o; };
// slope for a curve that never overshoots its keys
const slope = (a, b, da, db) => { const p = a / da, q = b / db; return p * q <= 0 ? 0 : (2 * p * q) / (p + q); };
/** Smooth curve through x0,y0, x1,y1, ... flat at both ends. */
const curve = (...k) => {
  const n = k.length / 2, X = [], Y = []; for (let i = 0; i < n; i++) { X.push(k[2 * i]); Y.push(k[2 * i + 1]); }
  const M = X.map((_, i) => (i === 0 || i === n - 1 ? 0 : slope(Y[i] - Y[i - 1], Y[i + 1] - Y[i], X[i] - X[i - 1], X[i + 1] - X[i])));
  return (x) => { if (x <= X[0]) return Y[0]; if (x >= X[n - 1]) return Y[n - 1]; let i = 0; while (x > X[i + 1]) i++; return hermite(Y[i], Y[i + 1], M[i], M[i + 1], X[i + 1] - X[i], (x - X[i]) / (X[i + 1] - X[i])); };
};
const hermite = (a, b, ma, mb, d, t) => { const t2 = t * t, t3 = t2 * t; return a * (2 * t3 - 3 * t2 + 1) + b * (3 * t2 - 2 * t3) + ma * d * (t3 - 2 * t2 + t) + mb * d * (t3 - t2); };
/** The same through whole poses: track([t0, pose0], [t1, pose1], ...)(out, t). */
const track = (...seq) => {
  const n = seq.length, X = seq.map((s) => s[0]), P = seq.map((s) => s[1]), M = P.map((p, i) => Object.fromEntries(KEYS.map((k) => [k, i === 0 || i === n - 1 ? 0 : slope(p[k] - P[i - 1][k], P[i + 1][k] - p[k], X[i] - X[i - 1], X[i + 1] - X[i])])));
  return (o, x) => { if (x <= X[0]) return copy(o, P[0]); if (x >= X[n - 1]) return copy(o, P[n - 1]); let i = 0; while (x > X[i + 1]) i++; const d = X[i + 1] - X[i], t = (x - X[i]) / d, a = P[i], b = P[i + 1], ma = M[i], mb = M[i + 1]; for (const k of KEYS) o[k] = hermite(a[k], b[k], ma[k], mb[k], d, t); return o; };
};

// --- swing leg, s = 0 at toe-off, 1 at contact. The ankle moves on a polar path round the hip: angle and leg length.
const KICK = curve(0, 0, 0.24, 1, 0.5, 0.3, 0.7, 0, 1, 0), DRIVE = curve(0.4, 0, 0.76, 1, 1.05, 0), FOLD = curve(0, 0, 0.36, 1, 0.62, 0.66, 0.86, 0.14, 1, 0);
const PITCH = curve(0, 1.05, 0.2, 1.75, 0.42, 1.45, 0.7, 0.35, 0.88, -0.14, 1, -0.05), PITCH_BACK = curve(0, 0.35, 0.3, 0.7, 0.7, 0.55, 1, 0.42);
const STEP_PITCH = curve(0, 0, 0.3, 0.75, 0.7, 0.1, 0.88, -0.12, 1, 0);
// Stance feet: x, z and yaw relative to the body. Left foot leads, right foot back, hips open to the right: the guard of the clip.
const GUARD = { L: [-0.35, -0.4, -0.92], R: [0.33, 0.4, -1.2] }, STAND = { L: [-0.15, -0.06, 0.12], R: [0.15, 0.06, -0.3] };

export function createHeroAnimator(rig, { onStep } = {}) {
  const B = rig.bones, root = rig.root, rest = (n) => B[n].position.clone(), O = Object.fromEntries(rig.names.map((n) => [n, rest(n)]));
  // Bones hang along -Y except for a small offset; this turns the true direction to the next joint onto -Y.
  const fixOf = (n) => new Q().setFromUnitVectors(O[n].clone().normalize(), DOWN), FIX = {}, LEN = {}; for (const s of SIDES) for (const n of ['shin', 'foot', 'fore', 'hand']) { FIX[n + s] = fixOf(n + s); LEN[n + s] = O[n + s].length(); }
  const QH = new Q(), QS = new Q(), QC = new Q(), PH = new V(), PC = new V(), PS = new V(), QK = new Q(), q1 = new Q(), q2 = new Q(), q3 = new Q(), a1 = new V(), a2 = new V(), a3 = new V(), a4 = new V(), n1 = new V(), HJ = new V(), QF = new Q(), QT = new Q(), QN = new Q(), AN = new V(), BALL = O.toeL.clone().setX(0).negate();
  const GUN = ['armR', 'foreR', 'handR'].map((n) => ({ n, q: new Q(), o: new Q() })); // shown rotation, and the difference that dies out
  const basis = (q, x, y) => { a4.crossVectors(x, y); return q.setFromRotationMatrix(_m.makeBasis(x, y, a4)); };

  function torso(p) {
    PH.set(p.hx, p.hy, p.hz); eul(QH, p.hp, p.hw, p.hr); QS.multiplyQuaternions(QH, eul(q1, p.sp, p.sw, p.sr)); QC.multiplyQuaternions(QS, eul(q1, p.cp, p.cw, p.cr));
    PC.copy(O.spine).applyQuaternion(QH).add(PH).add(a1.copy(O.chest).applyQuaternion(QS));
  }
  const clav = (q, p, s) => q.setFromEuler(_e.set(0, SG[s] * p['cf' + s], SG[s] * p['cu' + s], 'YZX'));
  function shoulder(p, s) { QK.multiplyQuaternions(QC, clav(q1, p, s)); return PS.copy(O['clav' + s]).applyQuaternion(QC).add(PC).add(a1.copy(O['arm' + s]).applyQuaternion(QK)); }
  /** Authoring only: arm angles that bring the wrist to `at` (model space), elbow towards `hint`. */
  function reach(p, s, at, hint) {
    torso(p); shoulder(p, s); const inv = QK.clone().invert(), L1 = LEN['fore' + s], L2 = LEN['hand' + s], d = new V(...at).sub(PS), l = clamp(d.length(), 0.12, L1 + L2 - 0.004), ax = d.normalize(), h = new V(...hint); h.addScaledVector(ax, -h.dot(ax)).normalize();
    const c = (L1 * L1 + l * l - L2 * L2) / (2 * L1 * l), u = ax.clone().multiplyScalar(c).addScaledVector(h, Math.sqrt(Math.max(0, 1 - c * c))), v = ax.multiplyScalar(l).addScaledVector(u, -L1).normalize(); u.applyQuaternion(inv); v.applyQuaternion(inv);
    const out = Math.asin(clamp(u.x, -1, 1)), f = Math.atan2(-u.z, -u.y); v.applyQuaternion(new Q().setFromEuler(new THREE.Euler(f, 0, out, 'XYZ')).invert()); p['af' + s] = f; p['aa' + s] = SG[s] * out; p['el' + s] = Math.acos(clamp(-v.y, -1, 1)); p['at' + s] = SG[s] * Math.atan2(-v.x, -v.z); return p;
  }
  // K(base, { body keys, feet: stance, R: { at, elbow, ...arm keys }, L: {...}, legR: [x, y, z, yaw, heel, toe], pelR: [x, y, z, heel] })
  const K = (base, { feet, R, L, legR, legL, pelR, pelL, ...body }) => {
    const p = { ...base, ...body }; for (const [s, f] of Object.entries(feet || {})) { p['fx' + s] = f[0]; p['fz' + s] = f[1]; p['fw' + s] = f[2]; p['fy' + s] = p['fp' + s] = p['ft' + s] = 0; }
    for (const [s, f] of [['R', legR], ['L', legL]]) if (f) ['fx', 'fy', 'fz', 'fw', 'fp', 'ft'].forEach((k, i) => (p[k + s] = f[i] || 0)); for (const [s, f] of [['R', pelR], ['L', pelL]]) if (f) ['gx', 'gy', 'gz', 'gp'].forEach((k, i) => (p[k + s] = f[i] || 0));
    for (const [s, o] of [['R', R], ['L', L]]) if (o) { const { at, elbow, ...rest } = o; for (const k in rest) p[k + s] = rest[k]; if (at) reach(p, s, at, elbow); } return p;
  };

  // --- key poses
  const FIST = { fi: 1, fs: 0, th: 0, wf: 0.05, wd: 0, pr: 0.2 }, OPEN = { fi: 0.06, fs: 1, th: 0.3, pr: 1.4, wf: -1.15, wd: 0 };
  const READY = K(ZERO, { hx: 0.0, hy: 0.825, hz: 0.03, hp: 0.2, hw: -0.87, sp: 0.2, sw: 0.1, cp: 0.17, cw: 0.12, lp: 0.32, lw: -0.12, feet: GUARD, knL: 0.12, knR: 0.1, R: { at: [0.42, 1.13, -0.24], elbow: [0.5, -1, 0.25], ...FIST, pr: 0.5, cu: 0.1 }, L: { at: [-0.13, 0.95, -0.36], elbow: [-1, -0.2, 0.5], ...FIST, pr: 0.3, cu: 0.08 } });
  // behind the shield: side on, right shoulder up, forearm level in front of the chest with the open hand towards the pane (clip f234 to f286)
  const BRACE = K(READY, { hx: -0.06, hy: 0.675, hz: 0.03, hp: 0.1, hw: -0.85, sp: 0.26, sw: -0.14, sr: 0.08, cp: 0.3, cw: -0.2, cr: 0.1, lp: 0.28, lw: -0.45, knL: 0.2, knR: 0.2, R: { at: [0.38, 1.03, 0.13], elbow: [-0.8, -0.25, 1], ...OPEN, fi: 0.1, pr: -0.45, wf: -0.45, fs: 2.4, cu: 0.3 }, L: { at: [-0.16, 0.9, -0.3], elbow: [-0.2, -0.2, -1], ...FIST, fi: 0.8 } });
  // dash: push-off, dive, lunge on the front (left) foot, low slide
  const LUNGE = K(ZERO, { hy: 0.56, hz: 0.06, hp: 0.92, hw: -0.22, sp: 0.18, sw: 0.14, cp: 0.12, cw: 0.32, lp: 0.26, legL: [-0.08, 0, -0.44, 0, 0.1], legR: [0.1, 0.01, 0.83, -0.1, 1.0, 0.8], knL: 0.05, R: { at: [0.1, 0.56, -0.92], elbow: [0.4, -1, 0.3], ...FIST, pr: 0.9, cf: 0.25 }, L: { at: [-0.36, 0.78, 0.1], elbow: [-0.5, 1, 0.2], ...FIST } });
  const DIVE = K(LUNGE, { hy: 0.6, hz: -0.04, hp: 1.05, legL: [-0.07, 0.17, -0.16, 0, 0.95, 0.1], legR: [0.1, 0.03, 0.8, -0.1, 1.15, 0.7], R: { at: [0.08, 0.62, -1.02], elbow: [0.4, -1, 0.3] }, L: { at: [-0.33, 0.86, 0.12], elbow: [-0.4, 1, 0.2] } });
  const PUSH = K(LUNGE, { hy: 0.64, hz: 0.12, hp: 0.8, hw: -0.1, cw: 0.1, legL: [-0.1, 0.1, -0.22, 0, 0.5], legR: [0.12, 0, 0.62, -0.2, 0.9, 0.8], R: { at: [0.28, 0.62, -0.45], elbow: [0.6, 0.4, 1] }, L: { at: [-0.32, 0.72, -0.4], elbow: [-0.7, 0.2, 0.6] } });
  const SLIDE = K(LUNGE, { hy: 0.55, hz: 0.14, hp: 0.55, hw: -0.42, sp: 0.2, sw: 0.0, cp: 0.16, cw: 0.05, lp: 0.26, legL: [-0.12, 0, -0.5, -0.1, 0], legR: [0.2, 0, 0.72, -0.5, 0.75, 0.7], knL: 0.12, R: { at: [0.48, 0.66, 0.08], elbow: [0.5, 0.5, 1], ...FIST }, L: { at: [-0.36, 0.86, -0.52], elbow: [-0.8, -0.3, 0.4], ...FIST, fi: 0.6 } });
  const DASH = track([0, PUSH], [0.07, DIVE], [0.19, LUNGE], [0.34, SLIDE], [0.44, K(SLIDE, { hy: 0.66, hp: 0.42 })]);
  // vortex: arm drops palm up, spring, hover with the arm out, fist to the chest, legs reach down
  const WIND = K(READY, { hy: 0.7, hz: 0.04, hp: 0.14, sp: 0.18, cp: 0.16, R: { at: [0.44, 0.92, -0.26], elbow: [0.25, -1, 0.7], ...OPEN, pr: -1.25, wf: -0.1, fs: 0.6, fi: 0.18 }, L: { at: [-0.3, 0.88, -0.05], elbow: [-1, 0, 0.6] } });
  const COIL = K(WIND, { hy: 0.62, hp: 0.2, sp: 0.22, cp: 0.2, R: { at: [0.44, 0.8, -0.14], elbow: [0.3, -0.8, 1] } });
  const HOVER_LEGS = { legL: [-0.07, -0.09, 0.05, -0.45, 1.1, 0], legR: [0.2, 0.36, -0.13, -0.7, 0.95, 0.1], knR: 0.18 };
  const RISE = K(READY, { hx: 0, hy: 1.02, hz: 0, hp: -0.04, hw: -0.62, sp: 0, cp: -0.03, sw: 0.1, cw: 0.1, lp: 0.2, legL: [-0.08, -0.08, 0.06, -0.5, 1.1], legR: [0.12, 0.0, 0.02, -0.6, 1.1], R: { at: [0.42, 1.26, -0.34], elbow: [0.6, -1, 0.3], ...OPEN, wf: -0.5, pr: 0.6 }, L: { at: [-0.36, 1.08, 0.08], elbow: [-0.6, 0, 1] } });
  const CAST = K(RISE, { hy: 1.0, hp: 0.03, hw: -0.62, sp: 0.02, sw: 0.12, cp: 0.03, cw: 0.18, lw: -0.06, ...HOVER_LEGS, R: { at: [0.33, 1.47, -0.45], elbow: [0.3, -1, 0], ...OPEN, cf: 0.2 }, L: { at: [-0.36, 1.06, 0.1], elbow: [-0.6, 0, 1], ...FIST } });
  const HOLD = K(CAST, { hw: -0.66, sp: 0.04, cp: 0.05, cw: 0.12, R: { at: [0.42, 1.31, -0.22], elbow: [0.5, -1, 0.2], ...FIST, pr: 0.6 }, L: { at: [-0.27, 1.1, 0.1], elbow: [-1, 0.1, 0.7] } });
  const DESCEND = K(HOLD, { hy: 0.98, hp: 0.1, legL: [-0.18, -0.03, -0.14, -0.7, 0.9], legR: [0.3, 0.1, 0.1, -1.0, 0.5], knR: 0.1 }), TOUCH = K(HOLD, { hy: 0.93, hp: 0.14, hw: -0.8, sp: 0.1, cp: 0.08, feet: GUARD, legL: [...GUARD.L.slice(0, 1), 0.02, ...GUARD.L.slice(1), 0.25, 0.2], legR: [...GUARD.R.slice(0, 1), 0.0, ...GUARD.R.slice(1), 0.12, 0.1] });
  const VORTEX = track([0, WIND], [0.1, WIND], [0.155, COIL], [0.235, RISE], [0.31, CAST], [0.44, CAST], [0.66, HOLD], [1.24, HOLD], [1.37, DESCEND], [1.5, TOUCH]);
  // thrown on the back: flight, slide, roll over the shoulders, crouch
  const BACK = K(ZERO, { hy: 0.86, hz: 0, hp: -0.5, sp: -0.12, cp: 0.12, lp: 0.45, lk: 0, fr: 1, pelL: [-0.12, -0.74, -0.36, 0.3], pelR: [0.14, -0.66, -0.46, 0.4], R: { at: [0.42, 1.2, -0.5], elbow: [1, -0.4, 0.2], ...OPEN, wf: -0.3 }, L: { at: [-0.45, 1.25, -0.46], elbow: [-1, -0.4, 0.2], ...OPEN, wf: -0.3 } });
  const FLAT = K(BACK, { hy: 0.17, hz: -0.32, hp: -1.42, sp: 0.02, cp: 0.12, lp: 0.42, pelL: [-0.17, -0.55, -0.42, 0.3], pelR: [0.17, -0.66, -0.3, 0.5], R: { at: [0.62, 0.1, 0.2], elbow: [0.5, 0.3, 0.6], ...OPEN, wf: -0.1, pr: 0.2 }, L: { at: [-0.62, 0.1, 0.16], elbow: [-0.5, 0.3, 0.6], ...OPEN, wf: -0.1, pr: 0.2 } });
  const SKID = K(FLAT, { hy: 0.15, hz: -0.42, hp: -1.62, sp: 0.1, cp: 0.2, lp: 0.55, pelL: [-0.15, -0.42, -0.46, 0.2], pelR: [0.15, -0.5, -0.42, 0.3] });
  const CURL = K(SKID, { hy: 0.5, hz: -0.12, hp: -2.95, sp: 0.5, cp: 0.42, lp: 0.75, pelL: [-0.14, -0.24, -0.42, 0.5], pelR: [0.14, -0.28, -0.42, 0.5], R: { at: [0.4, 0.14, 0.28], elbow: [1, 0.4, 0.3] }, L: { at: [-0.4, 0.14, 0.28], elbow: [-1, 0.4, 0.3] } });
  const OVER = K(CURL, { hy: 0.6, hz: 0.12, hp: -4.6, sp: 0.42, cp: 0.36, pelL: [-0.16, -0.46, -0.36, 0.4], pelR: [0.16, -0.5, -0.32, 0.4], R: { at: [0.42, 0.14, -0.1], elbow: [1, 0.6, 0.3] }, L: { at: [-0.42, 0.14, -0.1], elbow: [-1, 0.6, 0.3] } });
  const CROUCH = K(READY, { hy: 0.5, hz: 0.06, hp: 0.46 - TAU, hw: -0.4, sp: 0.26, cp: 0.2, lp: 0.1, lk: 1, R: { at: [0.46, 0.62, -0.1], elbow: [1, 0, 0.5], ...FIST }, L: { at: [-0.34, 0.2, -0.42], elbow: [-1, 0.2, 0.4], ...OPEN, wf: -0.6 } });
  const DOWN_BACK = track([0, BACK], [0.1, K(BACK, { hy: 0.74, hp: -0.85 })], [0.25, FLAT], [0.46, SKID], [0.62, CURL], [0.75, OVER], [0.88, CROUCH], [1.0, K(READY, { hy: 0.68, hp: 0.26 - TAU })]);
  // thrown on the front: dive, slide on the forearms, push up over one knee
  const FRONT = K(ZERO, { hy: 0.84, hp: 0.6, sp: -0.25, cp: -0.2, lp: -0.3, lk: 0, fr: 1, pelL: [-0.13, -0.72, 0.36, 1.2], pelR: [0.13, -0.66, 0.46, 1.3], R: { at: [0.4, 1.0, -0.62], elbow: [1, 0, 0.3], ...OPEN, wf: -0.4 }, L: { at: [-0.4, 0.96, -0.6], elbow: [-1, 0, 0.3], ...OPEN, wf: -0.4 } });
  const PRONE = K(FRONT, { hy: 0.15, hz: 0.42, hp: 1.5, sp: -0.12, cp: -0.12, lp: -0.35, pelL: [-0.16, -0.8, 0.02, 1.5], pelR: [0.18, -0.74, 0.12, 1.4], R: { at: [0.36, 0.09, -0.36], elbow: [1, 0.2, 0.4], ...OPEN, wf: -0.1 }, L: { at: [-0.4, 0.09, -0.3], elbow: [-1, 0.2, 0.4], ...OPEN, wf: -0.1 } });
  const PRESS = K(PRONE, { hy: 0.42, hz: 0.3, hp: 1.05, sp: 0.1, cp: 0, lp: -0.2, pelL: [-0.12, -0.36, -0.12, 0.6], pelR: [0.14, -0.6, 0.28, 1.3], R: { at: [0.32, 0.1, -0.42], elbow: [1, 0.4, 0.4] }, L: { at: [-0.32, 0.1, -0.42], elbow: [-1, 0.4, 0.4] } });
  const DOWN_FRONT = track([0, FRONT], [0.1, K(FRONT, { hy: 0.7, hp: 0.95 })], [0.24, PRONE], [0.48, K(PRONE, { hz: 0.38 })], [0.68, PRESS], [0.86, K(CROUCH, { hp: 0.5 })], [1.0, K(READY, { hy: 0.68, hp: 0.26 })]);
  // death: the knees give way, he sways, then falls on his front
  const KNEEL = K(ZERO, { hy: 0.5, hz: 0.04, hp: 0.05, hw: -0.15, sp: 0.22, cp: 0.28, lp: 0.55, lk: 0, legL: [-0.17, 0.02, 0.36, 0.1, 1.45, 0.9], legR: [0.17, 0.02, 0.4, -0.1, 1.45, 0.9], knL: 0.15, knR: 0.15, R: { at: [0.34, 0.56, -0.02], elbow: [1, 0, 0.6], fi: 0.45, fs: 0.2, pr: 0.2 }, L: { at: [-0.34, 0.55, -0.04], elbow: [-1, 0, 0.6], fi: 0.45, fs: 0.2, pr: 0.2 } });
  const HIT = K(READY, { hy: 0.78, hz: 0.1, hp: -0.12, sp: -0.2, cp: -0.25, lp: -0.35, lk: 0.4, R: { at: [0.5, 1.02, -0.28], elbow: [1, 0, 0.2], fi: 0.3, fs: 0.6 }, L: { at: [-0.5, 1.0, -0.4], elbow: [-1, 0, 0.2], fi: 0.3, fs: 0.6 } });
  const FALL = K(KNEEL, { hy: 0.4, hz: -0.04, hp: 0.85, sp: 0.12, cp: 0.1, lp: 0.1, legL: [-0.17, 0.02, 0.5, 0.1, 1.5, 0.8], legR: [0.17, 0.02, 0.54, -0.1, 1.5, 0.8], R: { at: [0.4, 0.42, -0.5], elbow: [1, 0.2, 0.4] }, L: { at: [-0.36, 0.34, -0.5], elbow: [-1, 0.2, 0.4] } });
  const LIE = K(KNEEL, { hx: 0.03, hy: 0.145, hz: -0.02, hp: 1.5, hw: 0.12, hr: 0.16, sp: -0.02, sr: 0.08, cp: -0.02, cr: 0.06, lp: -0.12, lw: 0.75, lr: 0.1, legL: [-0.2, 0.03, 0.98, 0.25, 1.62, 0.1], legR: [0.2, 0.03, 0.9, -0.4, 1.6, 0.1], R: { at: [0.5, 0.07, -0.72], elbow: [1, 0.1, 0.3], fi: 0.35, fs: 0.3, pr: 1.2 }, L: { at: [-0.42, 0.07, -0.1], elbow: [-1, 0.1, -0.3], fi: 0.4, fs: 0.2, pr: 0.3 } });
  const DEAD = track([0, HIT], [0.16, HIT], [0.52, KNEEL], [0.78, K(KNEEL, { hy: 0.47, hp: 0.16, cp: 0.4 })], [1.02, FALL], [1.24, LIE], [1.34, K(LIE, { hy: 0.17, cp: -0.06 })], [1.46, LIE]);
  const WIN = K(ZERO, { hy: 0.985, hz: 0.01, hp: -0.02, hw: -0.1, sp: -0.04, cp: -0.1, cw: 0.04, lp: -0.3, lw: -0.1, feet: STAND, R: { at: [0.36, 0.99, 0.0], elbow: [0.7, 0, 1], fi: 0.55, fs: 0.2, pr: 0.25, th: 0.1 }, L: { at: [-0.35, 1.0, 0.02], elbow: [-0.7, 0, 1], fi: 0.6, fs: 0.2, pr: 0.25, th: 0.1 } });

  // --- running state
  // T: target of this step, out: what is shown, off/spd: dying difference after a change of state and its speed, vel/last: speed of what is shown
  const T = { ...ZERO }, out = { ...ZERO }, off = { ...ZERO }, spd = { ...ZERO }, vel = { ...ZERO }, last = { ...ZERO }, idle = { ...ZERO }, run = { ...ZERO };
  const foot = SIDES.map((s) => ({ s, x: 0, y: 0, z: 0, w: 0, p: 0, t: 0, on: true, swing: false, air: false, q: 0, q0: 0, s0: 0, da: 0, dr: 0, dl: 0, dp: 0, dw: 0, va: 0, vr: 0, vp: 0, step: -1, dur: 0.2, x0: 0, y0: 0, z0: 0, w0: 0, p0: 0, lift: 0.1, wait: 0, pos: new V(), rel: new V(), vel: new THREE.Vector4() }));
  let fresh = true, state = 'free', since = 9, from = 'free', clock = 0, ph = 0, cyc = false, move = 0, px = 0, pz = 0, vx = 0, vz = 0, mx = 0, mz = -1, v = 0, ox = 0, oz = 0, ux = 0, uz = 0, lx = 0, lz = 0, hipYaw = 0, look = 0, lookP = 0, hipVel = 0, legYaw = 0, backward = false, armed = false, armT = 9, armW = 30, aimWas = 0, blk = 0, blkV = 0, pyaw = 0, yo = 0, yv = 0, lastMode = '', drop = 0, downAs = DOWN_BACK, wBody = 14, wArm = 20, C = 1, SN = 0, X0 = 0, Z0 = 0, ground = 0;

  // model <-> world for points on the ground plane
  const toWorld = (f, x, z) => { f.x = X0 + C * x + SN * z; f.z = Z0 - SN * x + C * z; }, mdx = (x, z) => C * (x - X0) - SN * (z - Z0), mdz = (x, z) => SN * (x - X0) + C * (z - Z0);
  function plant(f, k) { f.on = true; f.swing = false; f.step = -1; f.y = 0; f.wait = 0.05; if (k > 0 && onStep) onStep(f.s, f.pos.set(f.x, root.position.y + ground, f.z), k); }

  /** Ankle relative to the hip joint HJ when the ball of the foot is at x, z (model space), y above the floor, facing yaw with the heel up by p. */
  const ankle = (o, x, y, z, yaw, p) => { const c = Math.cos(p), sn = Math.sin(p), back = 0.14 * c - 0.055 * sn; return o.set(x + Math.sin(yaw) * back - HJ.x, y + 0.035 + 0.055 * c + 0.14 * sn + ground - HJ.y, z + Math.cos(yaw) * back - HJ.z); };
  // Nominal ankle path from toe-off to contact, seen from the hip joint: SW holds angle and leg length at both ends, kick and amplitude.
  const SW = { a0: 0, r0: 0, a1: 0, r1: 0, kick: 0, amp: 0 };
  function nominal(st, jy, fwd, kick, amp) {
    const flat = fwd > 0.4, p0 = flat ? 1.05 : 0.35, p1 = flat ? 0 : 0.4, end = (b, p) => b - (0.14 * Math.cos(p) - 0.055 * Math.sin(p)) * fwd, up = (p) => jy - 0.035 - 0.055 * Math.cos(p) - 0.14 * Math.sin(p), x0 = end(-st / 2, p0), y0 = up(p0), x1 = end(st / 2, p1), y1 = up(p1) - (flat ? 0 : 0.02);
    SW.a0 = Math.atan2(x0, y0); SW.r0 = Math.min(0.858, Math.hypot(x0, y0)); SW.a1 = Math.atan2(x1, y1); SW.r1 = Math.min(0.852, Math.hypot(x1, y1)); SW.kick = kick; SW.amp = amp;
  }
  /** Angle of the leg, its length and the pitch of the foot at x = 0..1 of the swing. */
  function path(o, x) {
    const e = x * x * (3 - 2 * x), { kick, amp } = SW, fold = (0.13 + 0.27 * kick) * lerp(0.5, 1, amp); return o.set(SW.a0 + (SW.a1 - SW.a0) * e + amp * (kick * (-0.42 * KICK(x) + 0.26 * DRIVE(x)) + (1 - kick) * 0.12 * DRIVE(x)), SW.r0 + (SW.r1 - SW.r0) * e - fold * FOLD(x), lerp(PITCH_BACK(x), PITCH(x), kick) * lerp(0.6, 1, amp));
  }
  /** Run cycle for one foot. q: its phase, d: share of the stride on the ground, st: length of the stance, rate: strides per second. */
  function cycleFoot(f, q, d, st, fwd, h, rate) {
    const s = f.s, sg = SG[s], jx = HJ.x, jy = HJ.y - ground, jz = HJ.z, sidex = -mz * sg, sidez = mx * sg; if (q < f.q - 0.5) f.air = false; f.q = q; // sidex/z: towards this foot's side of the track
    if (q < d && !f.air) {
      if (!f.on) plant(f, clamp(0.45 + v * 0.1, 0.4, 1.15)); f.swing = false; f.step = -1; const u = q / d, x = mdx(f.x, f.z), z = mdz(f.x, f.z), yaw = wrapAngle(f.w - root.rotation.y); let p = lerp(0.42 * (1 - fwd), 0, sat(u * 5)) + (fwd > 0.4 ? 1.05 : 0.35) * smooth(0.42, 1, u) ** 1.25, r = 0;
      for (let i = 0; i < 4; i++) { r = ankle(a1, x, 0, z, yaw, p).length(); if (r < 0.85 || p > 1.2) break; p = Math.min(1.25, p + (r - 0.85) / 0.11); } // the heel comes up as soon as the leg is long
      f.p = damp(f.p, p, 60, h); if (r < 0.866) return;
      if (a1.x * mx + a1.z * mz > 0) { const k = 0.82 * 0.82 - a1.y * a1.y, l = Math.hypot(a1.x, a1.z), g = l - Math.sqrt(Math.max(0.01, k)); if (g > 0.03) toWorld(f, x - (a1.x / l) * (g - 0.03), z - (a1.z / l) * (g - 0.03)); return; } // set down too far ahead
      f.air = true; // out of reach behind him: this foot leaves early
    }
    if (!f.swing) f.q0 = Math.min(q, d); const q0 = f.q0, u = clamp((q - q0) / (1 - q0), 0, 1), kick = smooth(0.1, 0.85, fwd), amp = smooth(1, 5.5, v), track = 0.065;
    nominal(st, jy, fwd, kick, amp);
    if (!f.swing) { // lift off from wherever the foot is, with the speed it has, and bend the nominal path towards it
      path(a2, u); path(a3, Math.min(1, u + 0.02)).sub(a2).multiplyScalar(50); f.swing = true; f.on = false; f.step = -1; f.s0 = u; const yaw = wrapAngle(f.w - root.rotation.y); ankle(a1, mdx(f.x, f.z), f.y, mdz(f.x, f.z), yaw, f.p); const ay = a1.y, along = a1.x * mx + a1.z * mz, r = Math.hypot(along, ay), va = f.vel.x * mx + f.vel.z * mz, dt = (1 - q0) / Math.max(0.6, rate);
      f.da = wrapAngle(Math.atan2(along, -ay) - a2.x); f.dr = Math.min(0.858, r) - a2.y; f.dl = a1.x * sidex + a1.z * sidez - (track - O['thigh' + s].x * sidex); f.dp = f.p - a2.z; f.dw = wrapAngle(yaw - legYaw);
      f.va = clamp(((-va * ay + along * f.vel.y) / (r * r)) * dt - a3.x, -1.8, 1.8); f.vr = clamp(((along * va + ay * f.vel.y) / r) * dt - a3.y, -0.8, 0.8); f.vp = clamp(f.vel.w * dt - a3.z, -3, 3);
    }
    path(a2, u); const g = sat((u - f.s0) / Math.max(0.05, 1 - f.s0)), k = (1 - g) * (1 - g) * (1 + 2 * g), kv = g * (1 - g) * (1 - g) * (1 - f.s0), an = a2.x + f.da * k + f.va * kv, r = Math.min(0.858, a2.y + f.dr * k + f.vr * kv), lat = track - O['thigh' + s].x * sidex + f.dl * k, p = a2.z + f.dp * k + f.vp * kv, yaw = legYaw + f.dw * k - sg * 0.05 * kick;
    const along = r * Math.sin(an), c = Math.cos(p), sn = Math.sin(p), back = 0.14 * c - 0.055 * sn, ax = jx + mx * along + sidex * lat, az = jz + mz * along + sidez * lat; f.p = p; f.w = yaw + root.rotation.y; f.y = Math.max(0.3 * g * (1 - g) * (1 - 0.6 * u), jy - r * Math.cos(an) - 0.035 - 0.055 * c - 0.14 * sn); toWorld(f, ax - Math.sin(yaw) * back, az - Math.cos(yaw) * back);
  }
  /** Standing: feet stay put and take single steps when the stance asks for another place. hurry 0..1 shortens and overlaps the steps. */
  function stanceFoot(f, o, set, hurry, h) {
    const [sx, sz, sw] = set[f.s], tx = X0 + C * sx + SN * sz, tz = Z0 - SN * sx + C * sz, tw = root.rotation.y + sw; f.swing = false; f.wait = Math.max(0, f.wait - h); const err = Math.hypot(tx - f.x, tz - f.z), ew = Math.abs(wrapAngle(tw - f.w));
    if (f.step < 0) { if (!f.on && f.y < 0.03 && err < 0.06 && ew < 0.3) { plant(f, 0.9); return; } if (!f.on || err + 0.22 * ew > 0.16 && f.wait <= 0 && (o.on || o.step > 1 - 0.65 * hurry)) { f.step = 0; f.dur = clamp((0.13 + 0.13 * err) * lerp(1.15, 0.8, hurry), 0.1, 0.3); f.lift = f.on ? 0.05 + 0.13 * Math.min(1, err) : 0.03; f.x0 = f.x; f.y0 = f.y; f.z0 = f.z; f.w0 = f.w; f.p0 = f.p; f.k = 0.4 + 0.5 * Math.min(1, err); f.on = false; } }
    if (f.step >= 0) { f.step = Math.min(1, f.step + h / f.dur); const g = f.step, e = g * g * (3 - 2 * g); f.x = lerp(f.x0, tx, e); f.z = lerp(f.z0, tz, e); f.w = f.w0 + wrapAngle(tw - f.w0) * e; f.y = f.y0 * (1 - g) ** 1.5 + f.lift * 4 * g * (1 - g); f.p = f.p0 * (1 - g) ** 2 + STEP_PITCH(g) * Math.min(1, f.lift * 9); f.t = 0; if (g >= 1) plant(f, f.k); } else { f.p = damp(f.p, 0, 18, h); f.t = Math.max(0, f.p); f.y = 0; }
  }

  /** Upper body and pelvis of the run at phase ph. */
  function runPose(p, d, fwd) {
    const c = Math.cos(TAU * ph), b = TAU * (ph - d / 2), side = Math.cos(b), amp = smooth(0.8, 5.5, v), arm = Math.cos(TAU * (ph - 0.02)), sh = arm * (1.35 - 0.35 * arm * arm), late = Math.cos(TAU * (ph - 0.07)), lean = fwd > 0 ? lerp(0.62, 1, fwd) : lerp(0.62, 0.15, sat(-2 * fwd));
    copy(p, ZERO); p.hx = mz * 0.052 * side * amp; p.hz = 0.07 * lean - mx * 0.052 * side * amp; p.hy = 0.935 - 0.03 * Math.cos(2 * b) * amp - 0.008 * amp;
    p.hp = (0.1 + 0.14 * amp) * lean + 0.02 * Math.cos(2 * b + 0.8) * amp; p.hw = hipYaw - 0.17 * c * amp; p.hr = -0.06 * side * amp; const tw = 0.21 * late * amp - p.hw * 1 + hipYaw * 0.55; // the chest turns against the pelvis
    p.sp = (0.1 + 0.12 * amp) * lean; p.cp = (0.08 + 0.12 * amp) * lean - 0.015 * Math.cos(2 * b) * amp; p.sw = tw * 0.45; p.cw = tw * 0.55; p.sr = 0.05 * side * amp; p.cr = 0.05 * side * amp; p.lp = 0.34; p.lw = look; p.lr = 0;
    for (const s of SIDES) { const g = 0.5 + 0.5 * SG[s] * sh, l = 0.5 + 0.5 * SG[s] * late, w = lerp(0.35, 1, amp); p['af' + s] = 0.42 * lean + lerp(-0.62, 0.55, g) * w; p['aa' + s] = lerp(0.34, 0.24, g); p['at' + s] = lerp(0.05, 0.62, l * l) * w; p['el' + s] = lerp(0.42, 1.78, l * l * (3 - 2 * l)) * w + 0.35 * (1 - w); p['cf' + s] = lerp(-0.12, 0.16, g) * w; p['cu' + s] = 0.07 + 0.05 * (1 - g); p['pr' + s] = 0.25; p['fi' + s] = 1; p['wf' + s] = lerp(-0.05, 0.12, l); }
  }

  /** The right arm points at the target with an open palm; the body turns in for reach. */
  function aimTorso(p, w, yaw, pitch, rec) {
    const want = yaw < 0 ? 0.52 * yaw : 0.86 * yaw, d = clamp(want + 0.12 - (p.hw + p.sw + p.cw), -1.5, 1.5) * w, r = clamp(p.hw + 0.16 * d, -1.4, 1.4); p.sw += 0.4 * d; p.cw += 0.44 * d; p.hw = r; p.sp -= pitch * 0.25 * w; p.cp -= (pitch * 0.3 + 0.05 * rec) * w; p.cw -= 0.05 * rec * w; p.lw = lerp(p.lw, look, w); p.lp = lerp(p.lp, 0.16 - pitch * 0.8, w); p.cfR += (0.16 - 0.3 * rec) * w; p.cuR += 0.06 * w;
  }
  function aimArm(yaw, pitch, rec) {
    const cp = Math.cos(pitch), D = a1.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp), U = a2.set(0, 1, 0).addScaledVector(D, -D.y).normalize(), I = a3.crossVectors(U, D); const el = 0.16 + 0.42 * rec;
    // upper arm: along the target, a little low; the bend of the elbow brings the forearm back onto the line
    const dir = n1.copy(D).addScaledVector(U, -0.1 + 0.1 * rec - el * 0.25).addScaledVector(I, -el * 0.3).normalize(), front = PS.copy(U).multiplyScalar(0.62).addScaledVector(I, 0.78); front.addScaledVector(dir, -front.dot(dir)).normalize();
    const y = AN.copy(dir).negate(), x = HJ.crossVectors(y, front.negate()); basis(QT, x, y); q3.multiplyQuaternions(QT, FIX.foreR); B.armR.quaternion.copy(QK).invert().multiply(q3);
    front.negate(); dir.multiplyScalar(Math.cos(el)).addScaledVector(front, Math.sin(el)).normalize(); y.copy(dir).negate(); front.copy(I).addScaledVector(U, -0.12).addScaledVector(dir, -I.dot(dir)).normalize(); x.crossVectors(y, front.negate()); basis(QN, x, y); QN.multiply(FIX.handR); B.foreR.quaternion.copy(q3).invert().multiply(QN);
    const ta = 0.28 - 0.4 * rec, fing = dir.copy(U).multiplyScalar(Math.cos(ta)).addScaledVector(D, Math.sin(ta)); y.copy(fing).negate(); x.copy(D).multiplyScalar(-Math.cos(ta)).addScaledVector(U, Math.sin(ta)); basis(QF, x, y); B.handR.quaternion.copy(QN).invert().multiply(QF);
  }

  function solveArm(p, s) {
    const sg = SG[s]; clav(B['clav' + s].quaternion, p, s); B['arm' + s].quaternion.setFromEuler(_e.set(p['af' + s], sg * p['at' + s], sg * p['aa' + s], 'XZY')); B['fore' + s].quaternion.setFromEuler(_e.set(Math.max(0.02, p['el' + s]), sg * p['pr' + s], 0, 'XYZ')); B['hand' + s].quaternion.setFromEuler(_e.set(p['wd' + s], 0, -sg * p['wf' + s], 'XZY'));
  }
  function solveHand(s, fist, spread, thumb) {
    const sg = SG[s]; for (let i = 1; i < 5; i++) { const fan = (2.4 - i) * 0.15 * spread, c = fist * (1.42 + 0.05 * i) + 0.06; B['fa' + i + s].quaternion.setFromEuler(_e.set(fan, 0, -sg * c, 'XZY')); B['fb' + i + s].quaternion.setFromEuler(_e.set(0, 0, -sg * (fist * 1.62 + 0.1 * spread), 'XZY')); }
    B['ta' + s].quaternion.setFromEuler(_e.set(0.35 * spread * (1 - fist) - 0.75 * fist, sg * 0.5 * fist, -sg * (0.75 * fist - 0.3 * thumb), 'XZY')); B['tb' + s].quaternion.setFromEuler(_e.set(-0.5 * fist, 0, -sg * 0.85 * fist, 'XZY'));
  }
  function solveLeg(p, s) {
    const sg = SG[s]; HJ.copy(O['thigh' + s]).applyQuaternion(QH).add(PH); const fr = sat(p.fr), pit = p['fp' + s]; eul(QF, pit, p['fw' + s], 0); AN.set(p['fx' + s], p['fy' + s] + 0.035 + (pit < 0 ? -Math.sin(pit) * 0.18 : 0), p['fz' + s]); let toe = Math.max(p['ft' + s], pit + 0.371 - Math.asin(clamp((p['fy' + s] + 0.035 - ground) / 0.0966, -1, 1))), yaw = wrapAngle(p['fw' + s] - p.hw);
    if (fr > 0) { q1.multiplyQuaternions(QH, eul(q2, p['gp' + s], 0, 0)); QF.slerp(q1, fr); a1.set(p['gx' + s], p['gy' + s], p['gz' + s]).applyQuaternion(QH).add(PH); a1.y = Math.max(0.05 - ground, a1.y); AN.lerp(a1, fr); toe *= 1 - fr; yaw *= 1 - fr; }
    AN.add(a1.copy(BALL).applyQuaternion(QF)).sub(HJ); let l = AN.length(); AN.divideScalar(l || 1); const L1 = LEN['shin' + s], L2 = LEN['foot' + s], max = L1 + L2 - 0.003, soft = max - 0.03; if (l > soft) l = max - 0.03 * Math.exp(-(l - soft) / 0.03); l = Math.max(l, 0.2);
    // hinge of the knee = the pelvis' right, turned outwards with the foot. Bending always happens on its front side.
    const k = p['kn' + s] - sg * clamp(yaw, -1, 1) * 0.65; n1.set(Math.cos(k), 0, sg * Math.sin(k)).applyQuaternion(QH); n1.addScaledVector(AN, -n1.dot(AN)).normalize(); const c = clamp((L1 * L1 + l * l - L2 * L2) / (2 * L1 * l), -1, 1), sn = Math.sqrt(1 - c * c); a2.crossVectors(n1, AN);
    const low = ground + 0.075 - HJ.y - AN.y * c * L1; if (sn > 0.02 && a2.y * sn * L1 < low) { const R = Math.hypot(a2.y, n1.y) || 1, f0 = Math.atan2(n1.y, a2.y), f = f0 - Math.sign(f0) * Math.acos(clamp(low / (sn * L1 * R), -1, 1)), cf = Math.cos(f), sf = Math.sin(f); a3.copy(a2).multiplyScalar(cf).addScaledVector(n1, sf); n1.multiplyScalar(cf).addScaledVector(a2, -sf); a2.copy(a3); } // knee under the floor: swing it out sideways
    const u = a1.copy(AN).multiplyScalar(c).addScaledVector(a2, sn), w = a3.copy(AN).multiplyScalar(l).addScaledVector(u, -L1).normalize();
    basis(QT, n1, u.negate()).multiply(FIX['shin' + s]); basis(QN, n1, w.negate()).multiply(FIX['foot' + s]);
    B['thigh' + s].quaternion.copy(QH).invert().multiply(QT); B['shin' + s].quaternion.copy(QT).invert().multiply(QN); B['foot' + s].quaternion.copy(QN).invert().multiply(QF); B['toe' + s].quaternion.setFromAxisAngle(AX, clamp(toe, -0.3, 1.0));
  }
  function solve(p, aim, yaw, pitch, rec) {
    torso(p); B.hips.position.copy(PH); B.neck.position.set(O.neck.x, O.neck.y - 0.03 * sat(p.lk), O.neck.z - 0.022 * sat(p.lk)); B.hips.quaternion.copy(QH); eul(B.spine.quaternion, p.sp, p.sw, p.sr); eul(B.chest.quaternion, p.cp, p.cw, p.cr);
    // head: either held level towards the look direction or carried by the chest; neck and skull share the bend
    eul(q2, p.lp, p.lw, p.lr); q1.copy(QC).invert().multiply(q2); q2.slerp(q1, sat(p.lk)); const an = 2 * Math.acos(clamp(Math.abs(q2.w), 0, 1)); if (an > 1.35) q2.slerp(q1.identity(), 1 - 1.35 / an); B.neck.quaternion.identity().slerp(q2, 0.42); B.head.quaternion.copy(B.neck.quaternion).invert().multiply(q2);
    for (const s of SIDES) { solveArm(p, s); solveLeg(p, s); } if (armed) { shoulder(p, 'R'); aimArm(yaw, pitch + 0.1, rec); }
    if (armT < 0.6) { const w = armW * armT, k = (1 + w) * Math.exp(-w); for (const g of GUN) { const q = B[g.n].quaternion; if (!armT) g.o.copy(g.q).multiply(q1.copy(q).invert()); q.premultiply(q1.identity().slerp(g.o, k)); } } for (const g of GUN) g.q.copy(B[g.n].quaternion); const o = smooth(0.2, 0.85, aim); solveHand('L', sat(p.fiL), p.fsL, p.thL); solveHand('R', lerp(sat(p.fiR), 0.03 + 0.12 * rec, o), lerp(p.fsR, 1, o), lerp(p.thR, 1, o));
  }

  const feetAre = (st, t, ground) => (st === 'free' || st === 'stagger' ? (cyc ? 'cycle' : 'stance') : st === 'shield' || st === 'win' || st === 'vortex' && t < 0.15 && ground > -0.02 || st === 'dead' && t < 0.12 ? 'stance' : 'pose');

  function update(h, a) {
    if (!(h > 0)) return; const st = a.state || 'free', t = a.t || 0, sp = a.speed || 0; clock += h; X0 = root.position.x; Z0 = root.position.z; ground = -(a.airY || 0); const yaw = root.rotation.y; C = Math.cos(yaw); SN = Math.sin(yaw);
    if (!fresh && Math.hypot(X0 - px, Z0 - pz) > 1.6) fresh = true;
    if (fresh) { state = st; from = st; since = 9; copy(out, READY); copy(last, READY); for (const k of KEYS) off[k] = spd[k] = vel[k] = 0; for (const f of foot) { const g = GUARD[f.s]; toWorld(f, g[0], g[1]); f.w = yaw + g[2]; f.y = f.p = f.t = 0; f.on = true; f.swing = false; f.step = -1; } px = X0; pz = Z0; vx = vz = v = ox = oz = ux = uz = lx = lz = move = hipYaw = look = lookP = yo = yv = drop = hipVel = aimWas = blk = blkV = 0; backward = armed = false; armT = 9; pyaw = yaw; lastMode = 'stance'; cyc = fresh = false; }
    // --- how the root really moves (it can be stopped by the beast or the rim)
    const dx = X0 - px, dz = Z0 - pz, dist = Math.hypot(dx, dz), wx = a.vel ? a.vel.x : dx / h, wz = a.vel ? a.vel.z : dz / h, axw = clamp((wx - vx) / h, -80, 80), azw = clamp((wz - vz) / h, -80, 80); px = X0; pz = Z0; vx = wx; vz = wz; v = damp(v, sp, 22, h);
    const changed = st !== state; if (changed) { from = state; begin(st, a); state = st; since = 0; } since += h;
    // the game turns the root at once; the body follows like a sprung mass, head first. Pushed back by a hit he keeps facing where he faced
    const turn = wrapAngle(yaw - pyaw); pyaw = yaw; if (turn) { yo = wrapAngle(yo - turn); look = clamp(look - turn, yo - 1.25, yo + 1.25); reframe(last, turn); } { const w = st === 'dash' || st === 'down' ? 34 : st === 'shield' ? 26 : st === 'stagger' ? 2 : armed && armT < 0.16 ? 48 : 21, j = yv + w * yo, e = Math.exp(-w * h); yo = (yo + j * h) * e; yv = (yv - j * w * h) * e; }
    const quick = st === 'dash' || st === 'vortex' || st === 'down' ? 0.12 : 1;
    // the body lags behind sudden changes of speed: a sprung offset of the pelvis plus a lean into the acceleration
    const W = 13; ux += (-W * W * ox - 2 * W * ux - 0.72 * quick * axw) * h; uz += (-W * W * oz - 2 * W * uz - 0.72 * quick * azw) * h; ox = clamp(ox + ux * h, -0.17, 0.17); oz = clamp(oz + uz * h, -0.17, 0.17); const lk = Math.hypot(axw, azw) > 5 ? 11 : 7; lx = damp(lx, quick * axw, lk, h); lz = damp(lz, quick * azw, lk, h);
    // --- locomotion
    const going = sp > (cyc ? 1.4 : 0.6) || (a.wish || 0) > 0.1 && (cyc || sp > 0.25), legs = st === 'free' || st === 'stagger'; if (sp > 0.4) { const ix = (C * wx - SN * wz) / sp, iz = (SN * wx + C * wz) / sp, k = 1 - Math.exp(-20 * h); mx += (ix - mx) * k; mz += (iz - mz) * k; const l = Math.hypot(mx, mz); if (l < 0.05) { mx = ix; mz = iz; } else { mx /= l; mz /= l; } }
    // while he aims the pelvis turns towards the way he runs, or squarely away from it when he backs up; otherwise the whole body turns anyway
    let hy = Math.atan2(-mx, -mz); if (Math.abs(hy) > (backward ? 1.55 : 2.0)) { backward = true; hy = wrapAngle(hy + Math.PI); } else backward = false; { const w = 15, g = hipYaw - clamp(hy, -1.25, 1.25) * smooth(0, 1, a.aiming || 0) * (1 - smooth(3, 8, Math.abs(turn) / h)), j = hipVel + w * g, e = Math.exp(-w * h); hipYaw += (g + j * h) * e - g; hipVel = (hipVel - j * w * h) * e; } legYaw = hipYaw + yo; const fwd = -mx * Math.sin(legYaw) - mz * Math.cos(legYaw);
    const cad = lerp(1.75, 3.2, smooth(0.4, 5.4, v)) * (1 + 0.14 * sat(0.6 - fwd)), stride = Math.max(0.75, (2 * v) / cad), st2 = Math.min(fwd > 0 ? 0.94 : 0.8, 0.6 * stride), d = st2 / stride;
    if (legs && going && !cyc) { cyc = true; startCycle(d, st2); } else if (cyc && !(legs && going)) cyc = false; const adv = Math.max(dist, 0.45 * sp * h) / stride, rate = adv / h; if (cyc) ph = (ph + adv) % 1; const m0 = cyc ? 1 : 0; move += (m0 - move) * (1 - Math.exp(-(m0 ? 17 : 9) * h));

    { const w = 20, g = blk - (st === 'shield' ? sat(a.block || 0) : 0), j = blkV + w * g, e = Math.exp(-w * h); blk += (g + j * h) * e - g; blkV = (blkV - j * w * h) * e; }
    // --- target pose of the state
    const look0 = wrapAngle(a.aimYaw || 0), aim = smooth(0, 1, a.aiming || 0), seen = lerp(smooth(2.3, 1.3, Math.abs(look0)), 1, aim), lim = lerp(1.1, 1.7, aim), side = aim > 0 && Math.abs(look0) > 2 && look0 * look < 0 ? -1 : 1; // side: do not whip the head from one shoulder to the other when the target is right behind him
    look = damp(look, clamp(look0 * side, -lim, lim) * seen, lerp(7, 14, aim), h); lookP = damp(lookP, clamp(a.aimPitch || 0, -0.5, 0.5) * seen, 7, h);
    const breath = Math.sin(clock * 1.9), sway = Math.sin(clock * 0.83 + 1);
    switch (st) {
      case 'dash': DASH(T, t); break;
      case 'vortex': { VORTEX(T, t); const u = smooth(0.3, 0.6, t) * (1 - smooth(1.2, 1.4, t)); T.hy += 0.012 * Math.sin(t * 5.2) * u; T.hr += 0.03 * Math.sin(t * 3.7) * u; T.hp += 0.03 * Math.sin(t * 4.4 + 1) * u; break; }
      case 'down': downAs(T, t); break;
      case 'dead': DEAD(T, t); break;
      case 'win': { copy(T, WIN); const u = smooth(0.5, 1.6, t); T.lp = lerp(0.15, WIN.lp, u); T.cp += 0.012 * breath; T.cuL = T.cuR = 0.03 * breath; T.hy += 0.004 * breath; break; }
      case 'shield': {
        copy(T, BRACE); const k = blk, n = clock * 61, tr = 0.35 + 0.65 * k, shake = k * (0.6 + 0.4 * Math.sin(clock * 7.3)); T.lw += look * 0.8; T.lp += 0.06 * k - lookP * 0.5;
        T.hz += 0.07 * k; T.hx -= 0.03 * k; T.hy -= 0.02 * k; T.sp += 0.02 * k; T.cp += 0.02 * k + 0.012 * tr * breath; T.elR += 0.1 * k; T.afR -= 0.04 * k; // pushed back, digging in
        T.cw += 0.016 * shake * Math.sin(n) + 0.004 * Math.sin(n * 0.31); T.cp += 0.012 * shake * Math.sin(n * 0.83 + 1); T.afR += 0.03 * shake * Math.sin(n * 1.13 + 2) + 0.006 * Math.sin(n * 0.4); T.atR += 0.025 * shake * Math.sin(n * 0.91); T.lr += 0.01 * shake * Math.sin(n * 0.7); break; }
      default: {
        copy(idle, READY); idle.hy += 0.006 * breath; idle.cp += 0.018 * breath; idle.sp -= 0.006 * breath; idle.cuL += 0.028 * breath; idle.cuR += 0.024 * breath; idle.elR += 0.03 * Math.sin(clock * 1.9 - 0.7); idle.afR += 0.015 * sway; idle.hx += 0.012 * sway; idle.hz -= 0.008 * sway; idle.lw += look * 0.85; idle.lp -= lookP * 0.6; idle.hr += 0.01 * sway;
        if (from === 'vortex' && since < 0.6 && !cyc) { const q = since; idle.hy -= 0.1 * smooth(0, 0.1, q) * (1 - smooth(0.13, 0.38, q)) - 0.025 * smooth(0.2, 0.38, q) * (1 - smooth(0.4, 0.6, q)); idle.sp += 0.14 * smooth(0, 0.1, q) * (1 - smooth(0.14, 0.42, q)); } // landing: sink, small overshoot
        if (move < 0.999) copy(T, idle); if (move > 0.001) { if (move >= 0.999) runPose(T, d, fwd); else { runPose(run, d, fwd); mix(T, run, move); } }
        if (st === 'stagger') { const e = smooth(0, 0.05, t) * (1 - smooth(0.1, 0.36, t)), pf = Math.cos(a.hitDir || 0) * e, pr = -Math.sin(a.hitDir || 0) * e; T.hp += 0.14 * pf; T.sp += 0.3 * pf; T.cp += 0.3 * pf; T.sr -= 0.25 * pr; T.cr -= 0.25 * pr; T.lk -= 0.7 * e; T.lp -= 0.5 * pf; T.hy -= 0.09 * e; for (const s of SIDES) { T['af' + s] += -0.42 * pf + 0.1 * e; T['aa' + s] += 0.38 * e; T['el' + s] = lerp(T['el' + s], 0.8, 0.6 * e); T['fi' + s] = lerp(T['fi' + s], 0.3, e); } }
      }
    }
    const shot = a.shotT ?? 9, rec = shot < 0.3 ? Math.exp(-shot * 17) * sat(shot / 0.018 + 0.35) : 0, ay = clamp(look0, -2.2, 2.2), ap = clamp(a.aimPitch || 0, -0.9, 0.9);
    { const now = a.aiming || 0, on = now > 0.001 && (now > aimWas || now >= 1 || armed && now === aimWas); aimWas = now; armT += h; if (on !== armed) { armed = on; armT = 0; armW = on ? 46 : 13; } }
    if (aim > 0) { T.hw += yo; aimTorso(T, aim, ay, ap, rec); T.hw -= yo; }
    // lean into acceleration and turns, in the frame of the body
    const la = (SN * lx + C * lz) * -0.0115, ls = (C * lx - SN * lz) * 0.0085, lf = clamp(la, -0.55, 0.4), lr = clamp(ls, -0.34, 0.34); T.hp += 0.4 * lf; T.sp += 0.35 * lf; T.cp += 0.25 * lf; T.hr -= 0.45 * lr; T.sr -= 0.35 * lr; T.cr -= 0.2 * lr; T.hy -= 0.1 * Math.abs(lf) + 0.05 * Math.abs(lr);

    // --- inertialise: T + dying difference to what was shown before
    const mode = feetAre(st, t, ground); if (mode === 'pose' && yo) reframe(T, -yo); else T.hw += yo;
    if (changed) for (const k of KEYS) { const o = last[k] - T[k]; off[k] = ANGLES.has(k) ? wrapAngle(o) : o; spd[k] = clamp(vel[k], -14, 14) * 0.8; }
    else if (mode === 'pose' && lastMode !== 'pose') for (const k of FEET) { const o = last[k] - T[k]; off[k] = k[1] === 'w' ? wrapAngle(o) : o; spd[k] = clamp(vel[k], -9, 9); } // legs leave the ground in the middle of a state
    lastMode = mode;
    for (const k of KEYS) { const w = R_ARM.has(k) ? wArm : wBody, j = spd[k] + w * off[k], e = Math.exp(-w * h); off[k] = (off[k] + j * h) * e; spd[k] = (spd[k] - j * w * h) * e; out[k] = T[k] + off[k]; }
    out.hx += C * ox - SN * oz; out.hz += SN * ox + C * oz;
    // --- feet
    torso(out);
    if (mode !== 'pose') {
      for (let i = 0; i < 2; i++) { const f = foot[i]; HJ.copy(O['thigh' + f.s]).applyQuaternion(QH).add(PH); if (mode === 'cycle') cycleFoot(f, (ph + i * 0.5) % 1, d, st2, fwd, h, rate); else stanceFoot(f, foot[1 - i], st === 'win' ? STAND : GUARD, st === 'free' ? 0.35 : 1, h); }
      for (const f of foot) { const s = f.s; out['fx' + s] = mdx(f.x, f.z); out['fz' + s] = mdz(f.x, f.z); out['fy' + s] = f.y + ground; out['fw' + s] = wrapAngle(f.w - yaw); out['fp' + s] = f.p; out['ft' + s] = f.t; }
      for (const k of FEET) off[k] = spd[k] = 0; settle(h);
    } else for (const f of foot) { const s = f.s; toWorld(f, out['fx' + s], out['fz' + s]); f.y = Math.max(0, out['fy' + s] - ground); out['fy' + s] = Math.max(out['fy' + s], ground); f.w = yaw + out['fw' + s]; f.p = out['fp' + s]; f.t = out['ft' + s]; f.on = false; f.swing = false; f.step = -1; }
    for (const f of foot) { const s = f.s; HJ.copy(O['thigh' + s]).applyQuaternion(QH).add(a4.set(out.hx, out.hy, out.hz)); ankle(a1, out['fx' + s], out['fy' + s] - ground, out['fz' + s], out['fw' + s], f.p); f.vel.set(clamp((a1.x - f.rel.x) / h, -9, 9), clamp((a1.y - f.rel.y) / h, -6, 6), clamp((a1.z - f.rel.z) / h, -9, 9), clamp((f.p - (f.pp || 0)) / h, -25, 25)); f.rel.copy(a1); f.pp = f.p; }
    for (const k of KEYS) { vel[k] = (out[k] - last[k]) / h; last[k] = out[k]; }
    solve(out, aim, ay, ap, rec);
  }
  /** Express a shown pose in the frame of a root that has turned. */
  function turnXZ(p, x, z, c, sn) { const X = p[x], Z = p[z]; p[x] = c * X - sn * Z; p[z] = sn * X + c * Z; }
  function reframe(p, a) { const c = Math.cos(a), sn = Math.sin(a); turnXZ(p, 'hx', 'hz', c, sn); turnXZ(p, 'fxL', 'fzL', c, sn); turnXZ(p, 'fxR', 'fzR', c, sn); p.hw -= a; p.fwL -= a; p.fwR -= a; p.lw -= a * p.lk; }
  /** Never ask more of a planted leg than it can give: lower the pelvis instead. */
  function settle(h) {
    let want = 0; for (const f of foot) { if (!f.on) continue; HJ.copy(O['thigh' + f.s]).applyQuaternion(QH).add(PH); eul(QF, f.p, out['fw' + f.s], 0); a1.copy(BALL).applyQuaternion(QF); const ax = out['fx' + f.s] + a1.x - HJ.x, az = out['fz' + f.s] + a1.z - HJ.z, r2 = 0.852 * 0.852 - ax * ax - az * az, y = ground + 0.035 + a1.y + Math.sqrt(Math.max(0.09, r2)); want = Math.max(want, HJ.y - y); }
    drop = want > drop ? lerp(drop, want, 1 - Math.exp(-45 * h)) : damp(drop, want, 14, h); out.hy -= Math.min(0.22, drop);
  }
  /** Choose the phase so that the leading planted foot carries on and the other one swings. */
  function startCycle(d, st2) {
    const along = foot.map((f) => mdx(f.x, f.z) * mx + mdz(f.x, f.z) * mz), low = foot.map((f) => f.on || f.y < 0.05); let i = along[0] > along[1] ? 0 : 1; if (!low[i] && low[1 - i]) i = 1 - i; const q = low[i] ? d * clamp(0.5 - along[i] / st2, 0.02, 0.8) : 0.93; ph = (q + (i ? 0.5 : 0)) % 1; for (const f of foot) { f.swing = f.air = false; f.q = 0; }
  }
  function begin(st, a) {
    wBody = 14; wArm = 18; if (st === 'dash') { wBody = 34; wArm = 30; } else if (st === 'shield') { wBody = 17; wArm = 26; } else if (st === 'vortex') { wBody = 24; wArm = 24; } else if (st === 'stagger') { wBody = 40; wArm = 34; } else if (st === 'down') { wBody = 26; wArm = 22; } else if (st === 'dead') { wBody = 18; wArm = 16; } else if (st === 'win') { wBody = 5; wArm = 4.5; } else if (state === 'dash') { wBody = 13; wArm = 13; } else if (state === 'vortex') { wBody = 20; wArm = 12; } else if (state === 'down') { wBody = 10; wArm = 9; }
    if (st === 'down') downAs = Math.cos(a.hitDir || 0) > 0.2 ? DOWN_FRONT : DOWN_BACK;
  }

  function reset() { fresh = true; clock = 0; }
  return { update, reset, pose: out, feet: foot };
}
