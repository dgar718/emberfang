// All motion of the beast, fully procedural. Every step runs these layers in order:
//   1 pose      each state is a set of timed curves for a few body channels (heights, pitches, jaw ...)
//   2 blend     at a state change the difference to the old pose is kept and dies away like a spring: timed moves keep their timing and nothing pops
//   3 paws      planted in world space; they step by themselves when the body has carried their home too far away
//   4 skeleton  spine forward from the hips, head aimed in root space (steady, like a stalking cat), legs by inverse kinematics
//   5 follow-through   tail, jaw, hit reactions and weight run on springs
// Root space = the space of rig.root: metres, feet on y = 0, facing -Z, right side at +X. Angles: pitch > 0 looks up, yaw > 0 turns left.
import * as THREE from 'three';
import { TAU, clamp, damp, lerp, sat, smooth, spring, wrapAngle } from '../lib/util.js';
import { TAIL_LINK } from './rigs.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion;
const PLANT = 0, STEP = 1, DROP = 2, FREE = 3;                     // what a paw is doing: standing, stepping, coming down out of the air, hanging
const SPINE = 3.3, RISE = 0.25, TOE = 0.2, ROLL = 0.6;             // hips to chest, chest above hips at pitch 0, height of the paw joint, joint to the claws it rolls over
const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _a = new V3(), _b = new V3(), _c = new V3(), _d = new V3(), _n = new V3(), _p = new V3(), _k = new V3(), _q = new Quat(), _r = new Quat(), _q1 = new Quat(), _q2 = new Quat(), _q3 = new Quat(), _q4 = new Quat(), Zp = new V3(0, 0, 1);
const ypr = (q, yaw, pitch, roll = 0) => q.setFromEuler(_e.set(pitch, yaw, roll, 'YXZ'));
/** Rotation whose x axis is d and whose y axis is n (n must be perpendicular to d). */
const frame = (q, d, n) => { _c.copy(d).normalize(); return q.setFromRotationMatrix(_m.makeBasis(_c, n, _d.crossVectors(_c, n))); };

/** Smooth curve through [time, value, time, value ...] that never overshoots a key. a, b = steepness at the two ends (0: eases, 1: keeps moving). */
function curve(k, a = 0, b = 0) {
  const n = k.length >> 1, x = [], y = [], d = [], m = []; for (let i = 0; i < n; i++) { x.push(k[2 * i]); y.push(k[2 * i + 1]); } for (let i = 0; i < n - 1; i++) d.push((y[i + 1] - y[i]) / (x[i + 1] - x[i]));
  for (let i = 0; i < n; i++) m.push(i === 0 ? d[0] * a : i === n - 1 ? d[n - 2] * b : d[i - 1] * d[i] <= 0 ? 0 : 2 / (1 / d[i - 1] + 1 / d[i]));
  return (t) => { if (t <= x[0]) return y[0]; if (t >= x[n - 1]) return y[n - 1]; let i = 0; while (t > x[i + 1]) i++; const h = x[i + 1] - x[i], s = (t - x[i]) / h, s2 = s * s, s3 = s2 * s; return y[i] * (2 * s3 - 3 * s2 + 1) + m[i] * h * (s3 - 2 * s2 + s) + y[i + 1] * (3 * s2 - 2 * s3) + m[i + 1] * h * (s3 - s2); };
}

// Body channels. y = height of the hips above the floor, p = pitch of the trunk, dh / dc = extra pitch of hips / chest, a = arched back,
// w. = yaw, r. = roll, n. = neck, h. = head, look = how much the head follows the hero, br bf = breathing depth and rate, sh sf = trembling, sup = leaning over the standing paws,
// t. = tail: p base pitch, c curl of the outer half, s swing, f swings per second, b sideways bias.
const NEUTRAL = { x: 0, y: 2.28, z: 0, p: -0.03, dh: 0, dc: 0.06, a: 0.03, wh: 0, wc: 0.15, rh: 0, rc: 0, np: -0.2, nw: -0.66, hp: 0, hw: 0, hr: 0, jaw: 0.56, look: 1, br: 0.035, bf: 0.32, sh: 0, sf: 11, sup: 0.42, tp: -0.3, tc: 0.62, ts: 1.15, tf: 0.55, tb: -0.1 };
const KEYS = Object.keys(NEUTRAL);
// Poses. cy (height of the chest joint) may stand in for p. The belly touches the floor at cy = 1.6.
const c = curve;
const POSE = {
  idle: { y: 2.02, cy: 2.04, dc: 0.12, wc: 0.22, np: -0.56, nw: -0.98, jaw: 0.5, br: 0.045, bf: 0.3, tp: -0.4, tc: 0.72, ts: 0.5, tf: 0.5, tb: -0.85 },
  stalk: { y: 2.36, cy: 2.52 },
  // time 0..1. Sinks, coils back over the haunches, holds and trembles; head and jaw snap up at the very end.
  leapWind: {
    y: c([0, 2.24, 0.3, 1.88, 0.55, 1.66, 0.84, 1.6, 1, 1.72]), cy: c([0, 2.36, 0.3, 1.95, 0.55, 1.74, 0.82, 1.7, 0.92, 1.86, 1, 2.12]), z: c([0, 0, 0.3, 0.28, 0.6, 0.48, 0.84, 0.54, 1, 0.4]), dh: c([0, 0, 0.5, 0.1, 0.84, 0.12, 1, 0.15]), dc: c([0, 0.05, 0.5, -0.04, 0.82, -0.04, 1, 0.26]), a: c([0, 0.03, 0.55, 0.13, 0.84, 0.15, 1, 0.02]),
    wc: c([0, 0.15, 0.6, 0.24, 0.85, 0.2, 1, 0.1]), np: c([0, -0.2, 0.5, -0.3, 0.8, -0.3, 0.92, 0.2, 1, 0.45]), nw: c([0, -0.66, 0.5, -0.86, 0.82, -0.8, 1, -0.4]), hp: c([0, 0, 0.8, 0.06, 0.92, 0.3, 1, 0.46]), jaw: c([0, 0.56, 0.3, 0.4, 0.81, 0.36, 0.92, 0.85, 1, 1]), br: 0.012, bf: 0.5, sh: c([0, 0, 0.45, 0.25, 0.7, 0.9, 0.84, 1, 1, 0.5]), sf: 9, sup: 0.2,
    tp: c([0, -0.3, 0.6, 0.12, 1, 0.3]), tc: c([0, 0.5, 0.6, 0.3, 1, 0.12]), ts: c([0, 0.9, 0.5, 0.35, 1, 0.15]), tf: c([0, 0.55, 0.6, 1.6, 1, 1.6]),
  },
  // time = u. The torso shoots upright while the hind legs stretch, hangs huge in the air, then folds forward onto the forelegs.
  leapAir: {
    y: c([0, 1.72, 0.07, 1.98, 0.15, 2.5, 0.25, 3.2, 0.38, 4.1, 0.52, 4.6, 0.66, 4.45, 0.8, 3.8, 0.91, 3.0, 1, 2.3], 1, 1.1), p: c([0, 0.05, 0.06, 0.34, 0.13, 0.74, 0.22, 0.92, 0.36, 1.08, 0.5, 1.03, 0.68, 0.72, 0.84, 0.36, 1, 0.12], 1, 0.6), z: c([0, 0.4, 0.1, 0.05, 0.25, -0.4, 0.5, -0.8, 0.75, -0.55, 1, -0.05]), dh: c([0, 0.1, 0.2, -0.16, 0.5, -0.12, 0.8, -0.1, 1, 0]), dc: c([0, 0.2, 0.1, 0.12, 0.22, -0.06, 0.45, 0.02, 0.7, 0.12, 1, 0.1]), a: c([0, 0, 0.1, -0.03, 0.22, 0.05, 0.6, 0.04, 1, 0.05]),
    wc: 0, np: c([0, 0.45, 0.1, 0.8, 0.22, 0.72, 0.45, 0.5, 0.7, 0, 1, -0.15]), nw: c([0, -0.4, 0.2, -0.3, 0.6, -0.25, 1, -0.4]), hp: c([0, 0.46, 0.12, 0.5, 0.3, 0.05, 0.5, -0.4, 0.75, -0.45, 1, -0.12]), jaw: c([0, 1, 0.2, 1, 0.4, 0.5, 0.65, 0.55, 0.85, 1, 1, 1]), look: 0.4, br: 0, sup: 0,
    tp: c([0, 0.2, 0.2, 0.3, 0.5, 0.42, 0.8, 0.45, 1, 0.35]), tc: c([0, 0.1, 0.3, 0.55, 0.7, 0.7, 1, 0.6]), tb: c([0, 0, 0.15, 0.8, 0.5, 0.7, 1, -0.7]), ts: 0.25, tf: 0.8,
  },
  // seconds. Deep compression with the head swung aside, slow rise, then heavy breathing with the chest open to the hero.
  leapLand: {
    y: c([0, 2.3, 0.07, 1.98, 0.17, 1.55, 0.34, 1.46, 0.6, 1.54, 1.15, 1.98, 1.6, 2.16, 2.3, 2.2], 1), cy: c([0, 2.95, 0.06, 2.4, 0.13, 1.75, 0.24, 1.64, 0.5, 1.7, 1.1, 2.05, 1.6, 2.24, 2.3, 2.26], 1), z: c([0, -0.05, 0.16, -0.16, 0.4, -0.22, 1.1, 0]), dc: c([0, 0.1, 0.15, -0.1, 0.5, -0.04, 1.15, 0.16, 1.7, 0.2]), dh: c([0, 0, 0.15, 0.08, 1, 0]), a: c([0, 0.05, 0.15, 0.1, 1, 0.03]),
    wc: c([0, 0, 0.2, 0.16, 2.3, 0.14]), np: c([0, -0.15, 0.17, -0.5, 0.5, -0.5, 1.15, -0.24, 2.3, -0.2]), nw: c([0, -0.3, 0.2, -0.8, 0.6, -0.8, 1.2, -0.74, 2.3, -0.7]), hw: c([0, 0, 0.2, -0.45, 0.6, -0.42, 1.25, 0]), hr: c([0, 0, 0.2, 0.26, 0.6, 0.22, 1.2, 0]), hp: c([0, -0.1, 0.17, -0.26, 0.5, -0.2, 1.1, 0]), jaw: c([0, 1, 0.14, 0.8, 0.35, 0.7, 0.85, 0.7, 1.4, 0.7]), look: c([0, 0.2, 0.6, 0.35, 1.2, 0.9]),
    br: c([0, 0, 0.6, 0.03, 1.25, 0.095]), bf: c([0, 1, 1.2, 0.8, 2.3, 0.7]), sup: c([0, 0, 1, 0.4]), tp: c([0, 0.35, 0.1, 0.42, 0.34, 0, 0.6, -0.5, 1.2, -0.25]), tc: c([0, 0.6, 0.12, 0.95, 0.4, 0.2, 0.9, 0.5, 1.4, 0.65]), tb: c([0, -0.7, 0.3, -0.9, 1.4, 0]), ts: c([0, 0.2, 0.6, 0.7, 1.2, 0.9]), tf: 0.55,
  },
  // time 0..1. Dips, rears up like a bear, holds, leans back a little further and slams down.
  fireWind: {
    y: c([0, 2.24, 0.1, 1.95, 0.3, 2.04, 0.55, 2.08, 0.83, 2.05, 0.92, 2.12, 1, 2.2], 0, 0.5), p: c([0, -0.03, 0.09, -0.08, 0.24, 0.32, 0.4, 0.68, 0.55, 0.78, 0.7, 0.76, 0.83, 0.84, 0.9, 0.66, 0.955, 0.22, 1, -0.03], 0, 0.35), z: c([0, 0, 0.12, 0.16, 0.4, 0.08, 0.55, -0.05, 0.83, 0.12, 1, -0.05]), dh: c([0, 0, 0.4, -0.1, 0.55, -0.08, 0.83, -0.14, 1, 0]), dc: c([0, 0.05, 0.36, -0.04, 0.55, -0.22, 0.72, -0.22, 0.85, 0.08, 0.93, 0, 1, -0.05]), a: c([0, 0.03, 0.12, 0.12, 0.4, 0.04, 0.6, 0.08, 0.85, -0.03, 1, 0.08]),
    wc: c([0, 0.15, 0.5, 0.05]), np: c([0, -0.2, 0.1, -0.36, 0.3, 0.02, 0.55, -0.24, 0.79, -0.26, 0.88, 0.3, 0.94, 0.22, 1, -0.1]), nw: c([0, -0.66, 0.4, -0.3, 0.83, -0.2, 1, -0.3]), hp: c([0, 0, 0.3, -0.12, 0.55, -0.16, 0.83, 0.12, 1, 0.16]), jaw: c([0, 0.56, 0.12, 0.3, 0.55, 0.36, 0.83, 0.42, 0.93, 0.85, 1, 1]), br: c([0, 0.02, 0.55, 0.05, 1, 0]), bf: 0.8, sh: c([0, 0, 0.5, 0.1, 0.83, 0.8, 1, 0.2]), sf: 13, sup: c([0, 0.3, 0.2, 0]),
    tp: c([0, -0.3, 0.14, -0.35, 0.45, 0.4, 0.83, 0.42, 1, 0.05]), tc: c([0, 0.5, 0.45, 0.42, 1, 0.4]), tb: c([0, 0, 0.42, -1.45, 0.83, -1.6, 1, -0.9]), ts: c([0, 0.9, 0.3, 0.25, 1, 0.3]), tf: 0.55,
  },
  // seconds. Forelegs braced, chest low, neck stretched at the target; the jet shakes the whole body.
  fire: {
    y: c([0, 2.2, 0.1, 2.08, 0.4, 2.26, 2, 2.28], 0.4), cy: c([0, 2.0, 0.1, 1.78, 0.35, 1.96, 2, 2.02], 0.4), z: c([0, -0.05, 0.1, 0.12, 0.35, 0.06, 2, -0.02]), dc: 0.12, np: c([0, -0.1, 0.18, 0.12, 2, 0.14]), nw: c([0, -0.24, 0.3, -0.2]), hp: c([0, 0.16, 0.2, 0.14]), jaw: 1, br: 0, sh: c([0, 1.4, 0.3, 1]), sf: 16, sup: 0.25, tp: 0.15, tc: 0.34, ts: 0.6, tf: 0.5,
  },
  // seconds. Spent: jaw closes, head sinks, panting.
  fireEnd: {
    y: c([0, 2.26, 0.5, 2.06, 1.45, 2.14]), cy: c([0, 2.0, 0.5, 1.88, 1, 1.94, 1.45, 2.16]), dc: c([0, 0.12, 0.6, 0.14, 1.45, 0.1]), np: c([0, 0.12, 0.5, -0.45, 1.05, -0.45, 1.45, -0.28]), nw: c([0, -0.2, 0.42, -0.98, 1.0, -0.92, 1.45, -0.76]), wc: c([0, 0.05, 0.45, 0.26, 1.45, 0.18]), hp: c([0, 0.12, 0.5, -0.28, 1.05, -0.24, 1.45, 0]), hr: c([0, 0, 0.6, 0.12, 1.45, 0]), jaw: c([0, 1, 0.16, 0.62, 0.4, 0.34, 1.45, 0.34]), look: c([0, 1, 0.5, 0.6, 1.45, 1]), br: c([0, 0, 0.4, 0.075, 1.45, 0.06]), bf: 1.4, sh: c([0, 0.7, 0.25, 0]), sf: 15, tp: c([0, 0.1, 0.8, -0.4]), tc: c([0, 0.35, 0.8, 0.55]), ts: 0.7, tf: 0.5,
  },
  // seconds. Knocked back, stumbles, sways. The sideways parts are added in extras().
  stagger: {
    y: c([0, 2.26, 0.1, 2.34, 0.4, 2.0, 0.9, 2.1, 1.5, 2.2], 1), cy: c([0, 2.36, 0.1, 2.62, 0.4, 1.95, 0.85, 2.1, 1.5, 2.22], 1), z: c([0, 0, 0.15, 0.4, 0.65, 0.16, 1.5, 0]), dc: c([0, 0.1, 0.12, 0.3, 0.45, 0.06, 1.5, 0.12]), np: c([0, -0.2, 0.12, 0.3, 0.45, -0.25, 1.5, -0.24]), nw: c([0, -0.4, 0.6, -0.5, 1.5, -0.68]), wc: 0.14, jaw: c([0, 0.4, 0.1, 0.9, 0.5, 0.5, 1, 0.34, 1.5, 0.26]), look: c([0, 0.3, 0.7, 0.4, 1.4, 1]), br: c([0, 0, 0.6, 0.07]), bf: 0.95, sup: 0.5, tp: c([0, 0.3, 0.5, -0.4]), tc: 0.35, ts: 1, tf: 0.75,
  },
  dazed: {
    y: c([0, 2.3, 0.1, 2.0, 0.24, 1.62, 0.6, 1.78, 1.1, 2.04, 1.5, 2.16], 1), cy: c([0, 2.5, 0.1, 2.1, 0.24, 1.68, 0.6, 1.85, 1.1, 2.1, 1.5, 2.2], 1), dc: c([0, 0, 0.6, 0.14, 1.5, 0.12]), np: c([0, 0.1, 0.24, -0.5, 0.7, -0.3, 1.5, -0.24]), nw: c([0, -0.35, 0.18, -0.95, 0.6, -0.9, 1.5, -0.7]), wc: c([0, 0, 0.2, 0.24, 1.5, 0.16]), jaw: c([0, 0.8, 0.3, 0.55, 1.5, 0.28]), look: c([0, 0, 0.8, 0.2, 1.5, 1]), br: c([0, 0, 0.6, 0.075]), bf: 1, sup: 0.45, tp: c([0, 0.4, 0.4, -0.4]), tc: 0.4, ts: 0.9, tf: 0.7,
  },
  // time 0..1, heights above the lifted root. Hollow back, head thrown up, everything flails (see extras).
  vortex: { y: c([0, 2.2, 0.15, 2.45, 0.85, 2.4, 1, 2.25]), p: c([0, 0, 0.2, 0.2, 0.8, 0.12, 1, 0]), dh: c([0, 0, 0.2, -0.32, 0.85, -0.26, 1, 0]), dc: c([0, 0.05, 0.2, 0.42, 0.85, 0.34, 1, 0]), a: c([0, 0.03, 0.2, -0.12, 0.85, -0.1, 1, 0]), wc: 0, np: c([0, -0.2, 0.18, 0.75, 0.8, 0.5, 1, 0.1]), nw: 0, hp: c([0, 0, 0.2, 0.3, 1, 0]), jaw: c([0, 0.3, 0.12, 1, 0.8, 0.8, 1, 0.7]), look: 0, br: 0, sup: 0, tp: 0.1, tc: 0.12, ts: 0.5, tf: 1.1 },
  // seconds. Legs give way one after another, the chest hits, then the rump, the head falls last.
  dead: {
    y: c([0, 2.2, 0.2, 2.24, 0.5, 1.95, 0.85, 1.05, 1.0, 0.74, 1.1, 0.8, 1.24, 0.74], 1), cy: c([0, 2.4, 0.16, 2.6, 0.4, 2.2, 0.62, 1.62, 0.7, 1.5, 0.82, 1.6, 0.98, 1.52, 1.2, 1.52], 1), z: c([0, 0, 0.2, 0.2, 1, -0.1]), dc: c([0, 0.1, 0.16, 0.25, 0.7, -0.05, 1.2, -0.04]), a: c([0, 0, 1, 0.02]), np: c([0, 0, 0.18, 0.5, 0.6, 0.35, 0.95, 0.12, 1.12, -0.05, 1.36, -0.86, 1.46, -0.78, 1.6, -0.86]), nw: c([0, -0.3, 0.2, -0.1, 0.9, -0.2, 1.4, -0.5]), hp: c([0, 0, 0.2, 0.3, 0.7, 0, 1.1, 0.1, 1.36, -0.1, 1.6, -0.06]), hr: c([0, 0, 0.9, 0, 1.4, 0.32]), jaw: c([0, 0.7, 0.16, 1, 0.7, 0.6, 1.2, 0.3, 1.38, 0.5, 1.6, 0.4]), look: 0, br: 0, sup: 0, rh: c([0, 0, 0.55, -0.05, 1.05, 0.34, 1.2, 0.3]), rc: c([0, 0, 0.42, 0.14, 0.66, 0.04, 1.02, 0.3, 1.16, 0.26]), tp: c([0, 0.3, 0.5, 0, 1.2, -0.3]), tc: c([0, 0.4, 1.3, 0.02]), tb: c([0, 0, 1.2, 0.5]), ts: c([0, 0.6, 1.2, 0]), tf: c([0, 0.5, 1.3, 0]),
  },
};
const UNIT = { leapWind: 1, leapAir: 1, fireWind: 1, vortex: 1 };  // these run 0..1 over their planned length
const BLEND = { idle: 0.9, stalk: 0.95, leapWind: 2, leapAir: 7, leapLand: 8, fireWind: 2.2, fire: 7, fireEnd: 2, stagger: 4, dazed: 5, vortex: 3, dead: 3 };   // how fast the old pose dies away, Hz
// Where the paws want to stand, root space: x, z for FL, FR, BL, BR. A little uneven, like a real animal.
const HOME = {
  idle: [-1.55, -1.5, 2.0, -2.3, -1.3, 2.75, 1.3, 2.12], stalk: [-1.24, -1.68, 1.3, -1.8, -1.14, 2.5, 1.12, 2.42], leapWind: [-1.45, -1.72, 1.5, -1.84, -1.24, 2.42, 1.24, 2.42], leapLand: [-1.72, -1.62, 1.82, -1.86, -1.2, 2.32, 1.2, 2.5],
  fireWind: [-1.72, -1.62, 1.76, -1.7, -1.72, 2.26, 1.72, 2.26], fire: [-1.72, -1.62, 1.76, -1.7, -1.36, 2.36, 1.36, 2.36], stagger: [-1.5, -1.66, 1.5, -1.72, -1.15, 2.5, 1.15, 2.4], dazed: [-1.8, -1.6, 1.8, -1.75, -1.3, 2.4, 1.3, 2.55], dead: [-1.7, -3.0, 2.35, -1.95, -2.15, 1.75, 1.45, 3.5],
};
HOME.leapAir = HOME.leapLand; HOME.fireEnd = HOME.fire; HOME.vortex = HOME.dazed;
const SLACK = { idle: 0.42, stalk: 0.36, leapWind: 0.95, leapLand: 0.9, fireWind: 0.9, fire: 0.9, fireEnd: 0.9, stagger: 0.7, dazed: 0.7 };   // how far a paw may stand from home before it corrects itself
const NEXT = [3, 2, 0, 1];                                        // order of the walk: BL, FL, BR, FR
const LIFT = [0.06, 0.02, 0.15, 0.1], GIVE = [0.12, 0.34, 0.62, 0.44];   // seconds: when each paw leaves the floor in the vortex, when each leg gives way at the end
const STIFF = { fire: 0.35, leapWind: 0.45, fireWind: 0.6, leapAir: 0.6 }, SIDED = ['nw', 'hr', 'rh', 'rc', 'tb'];   // how much a hit moves the head in the middle of an attack; channels mirrored by the side of the last hit
// Hanging limbs: ankle relative to shoulder or hip (x outwards), pitch of the hand and of the paw. Curves over u (leap) or 0..1 (rearing up).
const HANG = {
  leapF: { x: c([0, 0.2, 0.18, 0.46, 0.36, 0.4, 0.5, 0.48, 0.72, 0.8, 0.86, 0.8, 1, 0.65]), y: c([0, -2.05, 0.2, -2.1, 0.36, -1.85, 0.55, -1.55, 0.72, -1.3, 0.86, -1.35, 1, -1.7]), z: c([0, -0.1, 0.2, -0.2, 0.36, -0.6, 0.55, -0.95, 0.72, -1.15, 0.86, -1.15, 1, -0.9]), l: c([0, -0.6, 0.15, -1.1, 0.5, -1.05, 0.74, -0.75, 0.9, -0.35]), t: c([0, -0.5, 0.15, -1.15, 0.5, -1.2, 0.74, -1.05, 0.9, -0.7]) },
  leapB: { x: c([0.2, 0.12, 0.7, 0.3, 1, 0.3]), y: c([0.2, -2.2, 0.34, -2.25, 0.5, -1.8, 0.7, -1.3, 0.88, -1.4, 1, -1.65]), z: c([0.2, 0.35, 0.34, 0.45, 0.5, 0.15, 0.7, -0.2, 0.88, 0.1, 1, 0.45]), l: c([0.2, -0.8, 0.34, -0.9, 0.5, -0.5, 0.7, -0.2, 1, 0]), t: c([0.2, -0.9, 0.34, -1.2, 0.6, -0.8, 0.85, -0.4, 1, -0.1]) },
  rear: { x: c([0.1, 0.12, 0.35, 0.2, 0.55, 0.32, 0.83, 0.2]), y: c([0.1, -1.6, 0.28, -1.92, 0.42, -1.86, 0.58, -1.66, 0.83, -1.28]), z: c([0.1, -0.35, 0.28, -0.5, 0.42, -0.62, 0.55, -0.8, 0.83, -1.08]), l: c([0.1, -0.7, 0.3, -1.1, 0.55, -1.35, 0.83, -1.45]), t: c([0.1, -0.6, 0.3, -1.2, 0.55, -1.5, 0.83, -1.65]) },
};
// A step: the first PEEL part rolls the paw over its claws, then it hangs limp, swings through, opens and slaps down flat.
const HAND = c([0, -1.1, 0.3, -1, 0.68, -0.3, 0.9, 0.08, 1, 0]), PAW = c([0, -0.48, 0.28, -1, 0.64, -0.3, 0.86, 0.2, 1, 0]), PEEL = 0.2;

/** onStep(id, worldPosition, strength) is called when a paw comes down. */
export function createBossAnimator(rig, { onStep } = {}) {
  const { root, bones, rest } = rig, off = (a, b) => rest[a].clone().sub(rest[b]);
  const J = { s1: off('spine1', 'hips'), s2: off('spine2', 'spine1'), chest: off('chest', 'spine2'), neck: off('neck', 'chest'), head: off('head', 'neck'), tail: off('tail0', 'hips') }, TRUNK = ['hips', 's1', 's2', 'chest', 'neck', 'head'];
  const q = {}, p = {}; for (const k of TRUNK) { q[k] = new Quat(); p[k] = new V3(); }          // root-space rotation and position of the trunk joints
  const zero = () => Object.fromEntries(KEYS.map((k) => [k, 0])), T = { ...NEUTRAL }, T1 = { ...NEUTRAL }, C = { ...NEUTRAL }, vel = zero(), ofs = zero(), ofsV = zero();
  const sp = () => ({ x: 0, v: 0 }), S = { hx: sp(), cx: sp(), bf: sp(), bb: sp(), ly: sp(), lp: sp(), nk: sp(), jaw: sp(), fl: sp(), turn: sp(), air: sp() };   // air: height of the root, smoothed: a vortex or death in mid-leap must not jerk the body
  const legs = [['FL', -1, 1], ['FR', 1, 1], ['BL', -1, 0], ['BR', 1, 0]].map(([id, side, front], i) => {
    const n = (front ? ['armf', 'foref', 'wristf', 'pawf'] : ['thighb', 'shinb', 'hockb', 'pawb']).map((k) => k + id[1]), [s, k, a, t] = n.map((b) => rest[b]), up = k.clone().sub(s), lo = a.clone().sub(k), ax = a.clone().sub(s).normalize();
    const pole = up.clone().addScaledVector(ax, -up.dot(ax)).normalize(), n0 = pole.clone().cross(ax).normalize(), inv = (d) => frame(new Quat(), d, n0).invert();
    return { id, i, side, front, bones: n.map((b) => bones[b]), base: s.clone().sub(rest[front ? 'chest' : 'hips']), l1: up.length(), l2: lo.length(), max: up.length() + lo.length(), heel: a.clone().sub(t), inv1: inv(up), inv2: inv(lo),
      mode: PLANT, s: 0, dur: 1, lift: 0.5, k: 0.5, wx: 0, wz: 0, wy: 0, tx: 0, tz: 0, ty: 0, from: new V3(), f: [0, 0, 0], // wx wz wy: where it stands (world), tx tz ty: where it is going
      hx: 0, hz: 0, need: 0, err: 0, vx: 0, vz: 0, v: 0, load: 1, over: 0, peel: 0, strain: 0, T: new V3(), r: new V3(), rv: new V3(), S: new V3(), A: new V3(), psi: 0, lam: 0, tau: 0, stepPos: new V3() };
  });
  const tail = Array.from({ length: 10 }, (_, i) => ({ bone: bones['tail' + i], q: new Quat(), w: new V3(), curl: [0, 0, 0.1, 0.35, 0.6, 0.85, 1, 1, 0.9, 0.7][i], sw: [0.42, 0.28, 0.18, 0.1, 0.06, 0.04, 0.04, 0.04, 0.04, 0.04][i] }));
  const now = { state: 'idle', old: '', t: 0, dur: 1, u: 0, rage: false, flinch: null, lookYaw: 0, lookPitch: 0 };   // what the game wants, cleaned up
  const lag = new V3(), lagV = new V3(), carry = new V3(), guard = new V3(), vRoot = new V3(), vBody = new V3(), hipsW = new V3(), hipsWp = new V3(), qw = new Quat();
  let rx = 0, ry = 0, rz = 0, yaw = 0, cy = 1, sy = 0, pyaw = 0, px = 0, pz = 0, omega = 0, time = 0, state = '', lastT = 0, blendW = 6, breath = 0, swing = 0, fresh = true, stale = false, staleT = 0, last = 1, sinceLift = 9, fromX = 0, fromZ = 0, landX = 0, landZ = 0, flT = 9, flA = 0, flDir = 1, flAge = 9, sd = 1, thump = false, loose = 0, limp = 0;

  const wx = (x, z) => rx + x * cy + z * sy, wz = (x, z) => rz - x * sy + z * cy;              // root space -> world
  const lx = (x, z) => (x - rx) * cy - (z - rz) * sy, lz = (x, z) => (x - rx) * sy + (z - rz) * cy;  // world -> root space
  const noise = (k, f) => 0.6 * Math.sin(time * TAU * f + k * 1.7) + 0.4 * Math.sin(time * TAU * f * 1.73 + k * 4.1);

  // ------------------------------------------------------------------ 1 pose
  function pose(P, a, t, eps = 0) {
    const set = POSE[a.state] || POSE.stalk, dur = Math.max(0.2, a.dur || 1), x = a.state === 'leapAir' ? sat(a.u + eps / dur) : UNIT[a.state] ? sat((t + eps) / dur) : t + eps;
    for (const k of KEYS) P[k] = NEUTRAL[k]; P.cy = 0; for (const k in set) { const v = set[k]; P[k] = typeof v === 'function' ? v(x) : v; }
    if (P.cy) P.p = Math.asin(clamp((P.cy - P.y - RISE) / SPINE, -0.95, 0.95));
    extras(P, a, t + eps, x); return x;
  }
  function extras(P, a, t, x) {
    const s = a.state;
    if (s === 'stagger') { const f = Math.exp(-t * 1.5) * sat(1.6 - t), w = Math.sin(TAU * 0.95 * t); P.x += sd * 0.42 * f * w; P.nw += sd * -1.05 * f * Math.sin(TAU * 0.95 * t + 0.35); P.hw += sd * -0.8 * f * Math.sin(TAU * 0.95 * t + 0.1); P.hr += sd * 0.5 * f * w; P.rh += sd * -0.12 * f * w; P.rc += sd * -0.16 * f * w; P.wc = -0.28 * Math.tanh(P.nw * 2); }   // the chest turns away from the head, so the core stays in view
    else if (s === 'dazed') { const f = smooth(0.1, 0.4, t) * (1 - smooth(1.05, 1.5, t)), w = TAU * 0.85 * t; P.nw += 0.3 * f * Math.sin(w); P.np += 0.16 * f * Math.cos(w); P.hr += 0.34 * f * Math.sin(w + 0.7); P.hw += 0.25 * f * Math.sin(w - 0.5); P.x += 0.24 * f * Math.sin(w + 0.4); P.rc += -0.08 * f * Math.sin(w); P.wc = -0.28 * Math.tanh(P.nw * 2); }
    else if (s === 'vortex') { const f = smooth(0, 0.2, x) * (1 - smooth(0.85, 1, x)); P.y += S.air.x; P.p += 0.28 * f * Math.sin(t * 5.1); P.rh += 0.42 * f * Math.sin(t * 3.7 + 0.6); P.rc += 0.42 * f * Math.sin(t * 3.7); P.nw += 0.45 * f * Math.sin(t * 6.3); P.hr += 0.4 * f * Math.sin(t * 5.2 + 1); P.z += -1.1 * f; P.tb = -0.42 * f * omega; P.tc += 0.42 * f; }   // the tail trails the spin and wraps round the body
    else if (s === 'dead') { P.y += S.air.x; for (const k of SIDED) P[k] *= sd; }
    if (a.rage && s !== 'dead') { P.bf *= 1.25; P.tf *= 1.2; P.jaw = Math.max(P.jaw, 0.5); }
  }

  // ------------------------------------------------------------------ 3 paws
  const plantAt = (L, x, z, y) => { L.mode = PLANT; L.wx = x; L.wz = z; L.wy = y; };
  function land(L) { plantAt(L, L.tx, L.tz, L.ty); L.s = 0; const b = L.front ? S.bf : S.bb; b.v -= 0.75 * L.k; if (onStep && L.k > 0) onStep(L.id, L.stepPos.set(L.wx, ry, L.wz), L.k); }
  function release(L) { L.mode = FREE; L.s = 0; }
  /** Lift a standing paw and set it down again. The target is refined while it is in the air. */
  function step(L, dur, lift, k) { L.mode = STEP; L.s = 0; L.dur = dur; L.lift = lift; L.k = k; L.peel0 = L.peel; L.wait = 0; L.tx = L.wx; L.tz = L.wz; L.ty = L.wy; L.own = false; last = L.i; sinceLift = 0; }
  /** A step of the walk: quick ones stay lower, fast ones land harder. */
  function go(L, dur, D) { step(L, dur, (L.front ? 0.5 : 0.36) * lerp(0.6, 1, sat((dur - 0.2) / 0.25)), (L.front ? 0.5 : 0.4) + 0.08 * Math.min(2, D)); }
  /** Bring a hanging paw to the floor in dur seconds. */
  function drop(L, dur, x, z, y, k) { L.mode = DROP; L.s = 0; L.wait = 0; L.dur = Math.max(0.02, dur); L.k = k; L.tx = x; L.tz = z; L.ty = y; L.from.copy(L.r); L.f[0] = L.psi; L.f[1] = L.lam; L.f[2] = L.tau; }
  /** Where home will be in `lead` seconds: keeps a paw half a stride ahead of the body. */
  function aim(L, lead) {
    const th = clamp(omega * lead, -0.9, 0.9), y = yaw + th, cc = Math.cos(y), ss = Math.sin(y), k = Math.min(lead, 0.9); let x = L.hx, z = L.hz;
    _a.set(rx + vRoot.x * k + x * cc + z * ss, 0, rz + vRoot.z * k - x * ss + z * cc); L.gy = y - L.side * (L.front ? 0.1 : 0.14); return _a;
  }
  function walk(h, a) {
    const s = a.state, moving = s === 'idle' || s === 'stalk' || s === 'leapWind' || s === 'fireWind' || s === 'fire' || s === 'fireEnd' || s === 'leapLand' && a.t > 0.4, slack = SLACK[s] ?? 9; let D = 0, air = 0; sinceLift += h;
    const vx = lx(rx + vRoot.x, rz + vRoot.z), vz = lz(rx + vRoot.x, rz + vRoot.z), home = HOME[s] || HOME.stalk;
    for (const L of legs) { L.hx = home[L.i * 2]; L.hz = home[L.i * 2 + 1]; L.vx = vx + omega * L.hz; L.vz = vz - omega * L.hx; L.v = Math.hypot(L.vx, L.vz); D = Math.max(D, L.v); if (L.mode === STEP) air++; else if (L.mode !== PLANT) air += 0.5; }
    const lin = Math.hypot(vx, vz), W = lerp(1.2, 2.0, sat(D / 3)) * (s === 'fire' ? 1.1 : 1), duty = Math.max(lerp(0.27, 0.44, smooth(1.4, 4.2, D)), 0.36 * sat(lin / 1.2)); let stance = 9;
    for (const L of legs) { L.W = lerp(W, Math.min(W, 1.4), L.v > 0.1 ? Math.abs(L.vx) / L.v : 0); stance = Math.min(stance, L.W / Math.max(L.v, 0.35)); }   // sideways strides are shorter: the other paw is in the way
    const cycle = clamp(stance / (1 - duty), 0.42, 1.9), swingT = clamp(cycle * duty, 0.18, 0.56);
    let worst = null, far = null, urgent = null;
    for (const L of legs) {
      if (L.mode !== PLANT) continue; const ex = lx(L.wx, L.wz) - L.hx, ez = lz(L.wx, L.wz) - L.hz; L.err = Math.hypot(ex, ez) + 0.5 * Math.abs(wrapAngle(L.wy - yaw)); L.need = L.v > 0.25 ? -(ex * L.vx + ez * L.vz) / (L.v * L.W * 0.5) : 0; if (L.err > 0.4) L.need = Math.max(L.need, L.strain);
      if (!worst || L.need > worst.need) worst = L; if (!far || L.err > far.err) far = L; if ((L.need > 1 || L.over > 0.02) && (!urgent || L.need + L.over * 4 > urgent.need + urgent.over * 4)) urgent = L;
    }
    if (!moving || !worst) { if (moving || !far) return; }
    if (moving && legs[0].mode > STEP && legs[1].mode > STEP) { if (urgent && urgent.need > 1.35 && air < 1.5 && s === 'fireWind') step(urgent, 0.26, 0.16, 0.45); }   // reared up: only short shuffles, and only if the turn asks for them
    else if (moving && D > 0.3) {
      const n = legs[NEXT[last]], max = duty < 0.3 ? 1 : 2;
      if (urgent && air < (urgent.need > 1.25 ? 3 : 2) && sinceLift > cycle * 0.1) go(urgent, swingT, D); else if (sinceLift >= cycle / 4 && air < max) { if (n.mode === PLANT && n.need > -0.15) go(n, swingT, D); else if (worst.need > 0.4) go(worst, swingT, D); }
    } else if (urgent && urgent.need > 1.1 && air === 0 && sinceLift > 0.2 && moving) go(urgent, swingT, D);
    else if (far && far.err > slack && air === 0 && sinceLift > 0.62) step(far, 0.52, far.front ? 0.52 : 0.36, far.front ? 0.6 : 0.45);   // settle: one slow deliberate step at a time
    // steer the paws that are in the air
    for (const L of legs) if (L.mode === STEP && !L.own) {
      const w = aim(L, (1 - L.s) * L.dur + (D > 0.3 ? stance * 0.5 : 0)), k = L.s < 0.02 ? 1 : 1 - Math.exp(-14 * h), O = legs[L.i ^ 1], st = O.mode === PLANT, gap = 0.85 - L.side * ((w.x - (st ? O.wx : O.tx)) * cy - (w.z - (st ? O.wz : O.tz)) * sy);
      if (gap > 0) { w.x += L.side * gap * cy; w.z -= L.side * gap * sy; }   // never across the other paw
      if (L.s < 0.75) { L.tx = lerp(L.tx, w.x, k); L.tz = lerp(L.tz, w.z, k); L.ty += wrapAngle(L.gy - L.ty) * k; } }
  }
  /** What each state asks of the paws beyond walking. */
  function paws(h, a, t, x) {
    const s = a.state, F = legs[0], R = legs[1], left = Math.max(0, (a.dur || 1) - t); for (const L of legs) { const H = HOME[s] || HOME.stalk; L.hx = H[L.i * 2]; L.hz = H[L.i * 2 + 1]; }
    if (s === 'leapAir') {
      for (const L of legs) { if (L.mode === PLANT || L.mode === STEP) { if (L.over > 0.005 || x > (L.front ? (L.side > 0 ? 0.09 : 0.055) : 0.36)) release(L); } if (L.mode === FREE && x > (L === R ? 0.82 : L === F ? 0.88 : 0.86)) { const w = landing(L); drop(L, left + (L === R ? 0 : L === F ? 0.035 : L.side > 0 ? 0.07 : 0.095), w.x, w.z, yaw - L.side * 0.14, L.front ? 1.2 : 0.95); } }
    } else if (s === 'fireWind') {
      for (const L of legs) if (!L.front) { if (!L.wide && L.mode === PLANT && x > (L.side < 0 ? 0.14 : 0.36) && x < 0.62) { L.wide = true; const e = 0.22 * (a.dur || 1), w = aim(L, e); if (Math.hypot(w.x - L.wx, w.z - L.wz) > 0.2) { step(L, e, 0.17, 0.5); L.own = true; L.tx = w.x; L.tz = w.z; L.ty = L.gy; } } } else {   // two short steps to a wide stance while the body rises
        if (L.mode !== FREE && L.mode !== DROP && (x > (L === F ? 0.09 : 0.14) || L.over > 0.01) && x < 0.7) release(L); if (L.mode === FREE && x > 0.85) { const e = left + (L === F ? 0.025 : 0), w = aim(L, e); drop(L, e, w.x, w.z, L.gy, 1.2); } }
    } else if (s === 'vortex') { for (const L of legs) if (L.mode !== FREE && t > LIFT[L.i]) release(L); }
    else if (s === 'dead') {
      for (const L of legs) { const t0 = GIVE[L.i]; if (L.mode === FREE && ry < 0.25) drop(L, 0.2 + 0.05 * L.i, wx(L.hx, L.hz), wz(L.hx, L.hz), yaw - L.side * 0.3, 0.6); else if (L.mode === PLANT && t > t0 && !L.gone) { L.gone = true; step(L, 0.42, 0.02, 0.35); L.own = true; L.slide = true; L.tx = wx(L.hx, L.hz); L.tz = wz(L.hx, L.hz); L.ty = yaw - L.side * (L.front ? 0.5 : 0.4); } }
    } else {
      let k = 0; for (const L of legs) if (L.mode === FREE) { const e = (L.front ? 0.24 : 0.2) + 0.05 * k++, w = aim(L, e); drop(L, e, w.x, w.z, L.gy, s === 'leapLand' || s === 'dazed' ? 1 : 0.7); }
      if (s === 'stagger') { const A = sd > 0 ? F : R, B = sd > 0 ? R : F; if (t < 0.05 && A.mode === PLANT && !A.hit) replant(A, -0.35, 0.25, 0.3); else if (t > 0.42 && t < 0.5 && B.mode === PLANT && !B.hit) replant(B, 0.25, -0.15, 0.3); } else F.hit = R.hit = false;
    }
    if (s !== 'dead') for (const L of legs) L.gone = L.slide = false; if (s !== 'fireWind') F.wide = R.wide = legs[2].wide = legs[3].wide = false;
  }
  function replant(L, dx, dz, dur) { L.hit = true; step(L, dur, 0.42, 0.75); L.own = true; const X = L.side * Math.max(0.9, Math.abs(L.hx) + dx), Z = L.hz + dz; L.tx = wx(X, Z); L.tz = wz(X, Z); L.ty = yaw - L.side * 0.12; }
  /** Landing spot of a paw while the leap is still under way. */
  function landing(L) { const X = L.hx, Z = L.hz; return _a.set(landX + X * cy + Z * sy, 0, landZ - X * sy + Z * cy); }

  /** A standing paw that peels off the floor: first the heel, then it rolls over its claws, which stay where they are. r = 0 flat, 1 only the claws touch. */
  function peel(L, r) {
    const tau = -0.55 * sat(r * 2 - 1), fw = TOE * Math.sin(tau) + ROLL * (Math.cos(tau) - 1), X = L.wx + Math.sin(L.wy) * fw, Z = L.wz + Math.cos(L.wy) * fw;
    L.peel = r; L.lam = -1.1 * sat(r * 1.7); L.tau = tau; L.psi = wrapAngle(L.wy - yaw); L.T.set(lx(X, Z), TOE - ry + TOE * (Math.cos(tau) - 1) - ROLL * Math.sin(tau), lz(X, Z));
  }
  /** The paw has arrived: it stands as soon as the leg is long enough to put weight on it, so a landing never yanks the body. */
  function touch(L, h) {
    _p.set(lx(L.tx, L.tz), TOE - ry, lz(L.tx, L.tz)); _b.copy(L.heel).applyQuaternion(ypr(_q, wrapAngle(L.ty - yaw), -1.05)).add(_p); L.wait += h;
    if (_b.distanceTo(L.S) < L.max * 0.98 || L.wait > 0.3) { land(L); peel(L, 0); } else L.s = 1;
  }
  /** Position and angles of one paw for this step, root space. p.hips and L.S must be up to date. */
  function placePaw(L, h, a, x) {
    const fl = TOE - ry;                                           // height of the paw joint when standing
    if (L.mode === PLANT) peel(L, 0);
    else if (L.mode === STEP) {
      L.s += h / L.dur; const s = Math.min(1, L.s), c0 = Math.cos(L.wy), s0 = Math.sin(L.wy);
      if (L.slide) { const e = smooth(0, 1, s); L.T.set(lx(lerp(L.wx, L.tx, e), lerp(L.wz, L.tz, e)), fl + 0.05 * Math.sin(Math.PI * s), lz(lerp(L.wx, L.tx, e), lerp(L.wz, L.tz, e))); L.psi = wrapAngle(L.wy + wrapAngle(L.ty - L.wy) * e - yaw); L.lam = L.tau = 0; }
      else {
        peel(L, lerp(L.peel0, 0.936, smooth(0, PEEL, s)));
        if (s > PEEL) { const g = (s - PEEL) / (1 - PEEL), m = smooth(0, 0.94, g), k = lerp(1, lerp(0.6, 1, sat(L.lift / 0.5)), smooth(0, 0.25, g)), up = L.T.y - fl, fw = -0.152, gx = lerp(L.wx + s0 * fw, L.tx, m), gz = lerp(L.wz + c0 * fw, L.tz, m); L.T.set(lx(gx, gz), fl + up * (1 - smooth(0, 1, g)) + L.lift * Math.sin(Math.PI * g ** 0.82), lz(gx, gz)); L.lam = HAND(g) * k; L.tau = PAW(g) * k; L.psi = wrapAngle(L.wy + wrapAngle(L.ty - L.wy) * m - yaw); }
      }
      if (L.s >= 1) touch(L, h);
    } else if (L.mode === DROP) {
      L.s += h / L.dur; const s = Math.min(1, L.s), e = smooth(0, 1, s), v = s * s * (0.6 + 0.4 * s); _a.copy(p.hips).add(L.from); L.T.set(lerp(_a.x, lx(L.tx, L.tz), e), lerp(_a.y, fl, v), lerp(_a.z, lz(L.tx, L.tz), e));
      L.psi = L.f[0] + wrapAngle(wrapAngle(L.ty - yaw) - L.f[0]) * e; L.lam = lerp(L.f[1], 0, smooth(0.25, 1, s)); L.tau = lerp(L.f[2], 0, smooth(0.15, 0.95, s)) + 0.22 * Math.sin(Math.PI * s) * s; if (L.s >= 1) touch(L, h);
    } else hang(L, h, a, x);
    _a.copy(L.T).sub(p.hips); if (L.mode !== FREE) { L.rv.copy(_a).sub(L.r).multiplyScalar(1 / h).clampLength(0, 30); L.r.copy(_a); }
  }
  /** A limb that carries no weight: a soft spring towards the hanging pose, dragged by the motion of the body. */
  function hang(L, h, a, x) {
    let X = L.side * 0.15, Y = -1.7, Z = L.front ? -0.4 : 0.2, l = -0.9, t = -1, f = 3.6, psi = 0; const g = a.state === 'leapAir' ? (L.front ? HANG.leapF : HANG.leapB) : a.state === 'fireWind' ? HANG.rear : null;
    if (g) { X = L.side * g.x(x); Y = g.y(x); Z = g.z(x); l = g.l(x); t = g.t(x); f = a.state === 'leapAir' ? 4.2 : 3.2; if (a.state === 'fireWind') { X += 0.05 * noise(L.i * 3, 0.9); Y += 0.05 * noise(L.i * 5 + 1, 1.1); psi = -L.side * -0.18; } else if (L.front) { Y += L.side * 0.12 * smooth(0.4, 0.7, x); psi = -L.side * 0.2; } }
    else if (a.state === 'vortex') { const k = L.i * 2.1; X = L.side * (0.55 + 0.35 * noise(k, 1.5)) - 0.16 * omega * (L.front ? -0.5 : 0.5); Y = (L.front ? -1.55 : -1.75) + 0.4 * noise(k + 1, 1.9); Z = (L.front ? -0.7 : 0.6) + 0.65 * noise(k + 2, 1.3); l = -0.7 + 0.5 * noise(k + 3, 1.7); t = l - 0.1; psi = 0.4 * noise(k, 1.2); f = 2.6; }
    L.lam = damp(L.lam, l, 13, h); L.tau = damp(L.tau, t, 11, h); L.psi += wrapAngle(psi - L.psi) * (1 - Math.exp(-10 * h));
    ypr(_q, L.psi, L.lam); _b.copy(L.heel).applyQuaternion(_q); _a.set(X, Y, Z).add(L.S).sub(_b).sub(p.hips).addScaledVector(vBody, -0.035);
    const w = f * TAU, zeta = 0.72; _c.copy(_a).sub(L.r).multiplyScalar(w * w).addScaledVector(L.rv, -2 * zeta * w); L.rv.addScaledVector(_c, h); L.r.addScaledVector(L.rv, h);
    // stay on the leash of the limb, and above the floor
    _c.copy(p.hips).add(L.r).add(_b).sub(L.S); const d = _c.length(), m = L.max * 0.985; if (d > m) L.r.addScaledVector(_c, (m - d) / d); L.T.copy(p.hips).add(L.r); const lo = TOE - ry + Math.max(0, -ROLL * 1.15 * Math.sin(L.tau)); if (L.T.y < lo) { L.T.y = lo; L.r.y = lo - p.hips.y; if (L.rv.y < 0) L.rv.y = 0; }
  }

  // ------------------------------------------------------------------ 4 skeleton
  function trunk(h, a) {
    // the body hangs over the paws that carry it: lateral springs for the front and the rear half; low = what the chest must be raised to keep the belly off the floor
    let fx = 0, fw = 0, bx = 0, bw = 0, zf = 0, zb = 0; for (const L of legs) { const on = L.mode === PLANT || L.mode === STEP && L.s < 0.08 ? 1 : L.mode === STEP && L.s > 0.9 ? 0.6 : 0; L.load = damp(L.load, on, on ? 11 : 16, h); if (L.front) { fx += L.T.x * L.load; fw += L.load; zf -= L.side * L.T.z; } else { bx += L.T.x * L.load; bw += L.load; zb -= L.side * L.T.z; } }
    const cx = spring(S.cx, clamp(fw > 0.05 ? (fx / fw) * C.sup : 0, -0.6, 0.6), 1.5, h), hx = spring(S.hx, clamp(bw > 0.05 ? (bx / bw) * C.sup : 0, -0.5, 0.5), 1.4, h), bb = spring(S.bb, 0, 2.3, h, 0.5), low = (a.state === 'dead' ? 1.5 : 1.66) - C.y - RISE - SPINE * Math.sin(C.p), bf = Math.max(spring(S.bf, 0, 2.3, h, 0.5), low), tn = spring(S.turn, clamp(omega, -2.6, 2.6), 1.6, h);
    const calm = C.sup / 0.42, br = Math.sin(breath * TAU) + 0.22 * Math.sin(breath * 2 * TAU), side = -(cx - hx) / SPINE + 0.0, sh = C.sh * 0.011, tw = clamp((zf) * 0.055, -0.16, 0.16) * calm, th = clamp((zb) * 0.06, -0.16, 0.16) * calm, roll = 0.055 * (legs[1].load - legs[0].load) * calm, fly = clamp(S.fl.x, -1.4, 1.4);
    const ph = C.p + C.dh + (bf - bb) / SPINE, pc = C.p + C.dc + br * C.br * 0.75 + sh * noise(2, C.sf) * 0.7, wh = C.wh + th - tn * 0.05, wc = C.wc + tw + S.ly.x * 0.12 + tn * 0.04 - fly * 0.1, rh = C.rh - 0.05 * hx + 0.03 * (legs[3].load - legs[2].load) * calm, rc = C.rc + roll + sh * noise(5, C.sf * 0.9) * 0.6 + fly * 0.06, ps = (bf - bb) / SPINE;
    ypr(q.hips, wh + side, ph, rh); ypr(q.s1, lerp(wh, wc, 0.33) + side, lerp(ph, pc - ps, 0.33) + C.a + ps * 0.4, lerp(rh, rc, 0.33)); ypr(q.s2, lerp(wh, wc, 0.7) + side, lerp(ph, pc, 0.7) - C.a, lerp(rh, rc, 0.7)); ypr(q.chest, wc, pc, rc);
    p.hips.set(C.x + hx + sh * noise(1, C.sf), C.y - ry + bb + br * C.br * 0.35 + sh * noise(3, C.sf * 1.1), rest.hips.z + C.z + sh * noise(4, C.sf)).add(lag).add(guard);
    p.s1.copy(J.s1).applyQuaternion(q.hips).add(p.hips); p.s2.copy(J.s2).applyQuaternion(q.s1).add(p.s1); p.chest.copy(J.chest).applyQuaternion(q.s2).add(p.s2); for (const L of legs) L.S.copy(L.base).applyQuaternion(L.front ? q.chest : q.hips).add(L.front ? p.chest : p.hips);
  }
  const ankle = (L, lam) => L.A.copy(L.heel).applyQuaternion(ypr(_q, L.psi, lam)).add(L.T);
  // Ways to win reach, r = 0..1; each returns the distance from ankle to shoulder: heel up and over the claws (the body is ahead of the paw), ankle leaning back (the body is behind it), paw in the air hanging lower.
  const span = (L) => ankle(L, L.lam).distanceTo(L.S), heelUp = (L, r) => { peel(L, r); return span(L); }, leanBack = (L, r) => { peel(L, 0); L.lam = 0.6 * r; return span(L); }, dangle = (L, r) => { L.lam = lerp(L.lam0, Math.min(L.lam0, -1.05), r); return span(L); };
  /** The smallest r that brings the leg down to length lim, or the best there is. */
  function seek(L, f, lim) {
    let bd = f(L, 0), best = 0, a = 0; if (bd <= lim) return bd;
    for (let i = 1; i <= 8; i++) { const r = i / 8, d = f(L, r); if (d <= lim) { let lo = a, hi = r; for (let j = 0; j < 6; j++) { const m = (lo + hi) / 2; if (f(L, m) > lim) lo = m; else hi = m; } return f(L, hi); } if (d < bd) { bd = d; best = r; } a = r; }
    return f(L, best);
  }
  /** Legs that get too long: a standing paw peels off the floor, a paw in the air is pulled in; the body is held back only when that is not enough. */
  function reach() {
    for (const L of legs) { L.over = 0; L.lam0 = L.lam; L.strain = L.mode === PLANT ? (span(L) / L.max - 0.93) * 8 : 0; }
    for (let k = 0; k < 3; k++) for (const L of legs) {
      if (L.mode === FREE) { span(L); continue; } const lim = L.max * 0.955, max = L.max * 0.985;
      if (L.mode === PLANT) {
        peel(L, 0); let d = span(L); if (d > lim) { const ahead = (L.S.y - L.A.y) * L.heel.z > ((L.S.x - L.A.x) * Math.sin(L.psi) + (L.S.z - L.A.z) * Math.cos(L.psi)) * L.heel.y; d = seek(L, ahead ? heelUp : leanBack, lim); }
        if (d > max && loose && (L.front || loose > 1)) { L.over = d - max; _a.copy(L.S).sub(L.A).multiplyScalar(1 - max / d); L.T.add(_a); L.A.add(_a); }   // pushing off: this paw lets go now
        else if (d > max) { L.over = Math.max(L.over, d - max); _a.copy(L.A).sub(L.S).multiplyScalar((1 - max / d) * 0.6); shift(_a); guard.add(_a); }
      } else {
        const d = seek(L, dangle, lim); if (d > max) { _a.copy(L.S).sub(L.A).multiplyScalar(1 - max / d); if (_a.y < 0) _a.y = 0; L.T.add(_a); L.A.add(_a); if (L.mode === STEP) { L.tx += (_a.x * cy + _a.z * sy) * 0.5; L.tz += (_a.z * cy - _a.x * sy) * 0.5; } }
      }
    }
  }
  const shift = (v) => { p.hips.add(v); p.s1.add(v); p.s2.add(v); p.chest.add(v); for (const L of legs) L.S.add(v); };
  function limb(L) {
    _a.copy(L.A).sub(L.S); let d = _a.length(); _a.divideScalar(d || 1); d = clamp(d, Math.abs(L.l1 - L.l2) + 0.12, L.max * 0.9985); const bent = 1 - d / L.max, m = L.front ? 1 : -1;
    // elbows point back and out, knees forward and out; the deeper the crouch, the wider they open
    _p.set(L.side * (L.front ? 0.2 + 1.7 * bent : 0.25 + 0.7 * bent) + L.side * 0.9 * limp, lerp(L.front ? -0.3 + 1.2 * bent : 0.25, -0.35, limp), m); const yw = L.psi * 0.5, cc = Math.cos(yw), ss = Math.sin(yw), X = _p.x * cc + _p.z * ss; _p.z = -_p.x * ss + _p.z * cc; _p.x = X; _p.addScaledVector(_a, -_p.dot(_a)).normalize();
    const u = (L.l1 * L.l1 - L.l2 * L.l2 + d * d) / (2 * d), v = Math.sqrt(Math.max(0, L.l1 * L.l1 - u * u)); _n.crossVectors(_p, _a).normalize(); _k.copy(_a).multiplyScalar(u).addScaledVector(_p, v); _b.copy(_a).multiplyScalar(d).sub(_k);
    _r.copy(L.front ? q.chest : q.hips).invert(); frame(_q1, _k, _n).multiply(L.inv1); frame(_q2, _b, _n).multiply(L.inv2); ypr(_q3, L.psi, L.lam); ypr(_q4, L.psi, L.tau); const b = L.bones;
    b[0].quaternion.copy(_r).multiply(_q1); b[1].quaternion.copy(_q1.invert()).multiply(_q2); b[2].quaternion.copy(_q2.invert()).multiply(_q3); b[3].quaternion.copy(_q3.invert()).multiply(_q4);
  }
  function headAndNeck(h, a) {
    const f = S.fl.x, af = Math.min(1, Math.abs(f)), k = C.look * (1 - 0.6 * af); const y = spring(S.ly, clamp(a.lookYaw * 1.1, -1.1, 1.1) * k, 3.2, h), low = 1.2 / (root.parent?.scale.x || 1), headY = p.head.y + ry || 2.4, lp = Math.atan((Math.max(0.2, headY - low) * Math.tan(clamp(a.lookPitch, -0.7, 0.5))) / (2.7 - low)),   /* the game aims from a head 2.7 m up at the chest of the hero, 1.2 m up; correct it for where the head really is */ pt = spring(S.lp, clamp(lp, -0.75, 0.4) * k, 3, h), nk = spring(S.nk, y, 1.9, h), sh = C.sh * 0.012, br = Math.sin(breath * TAU - 0.9);
    ypr(q.neck, C.nw + nk * 0.5 + f * 0.62, C.np + pt * 0.45 + af * 0.16 + br * C.br * 0.8, C.hr * 0.5 + f * 0.12); ypr(q.head, C.hw + y + f * 1.15, C.hp + pt + af * 0.2 + br * C.br * 0.5 + sh * noise(7, C.sf * 1.2), C.hr - f * 0.34 + sh * noise(8, C.sf));
    p.neck.copy(J.neck).applyQuaternion(q.chest).add(p.chest); p.head.copy(J.head).applyQuaternion(q.neck).add(p.neck);
    const j = spring(S.jaw, clamp(C.jaw + af * 0.65 + br * C.br * 1.1 + (C.jaw > 0.9 ? 0.03 * noise(9, 13) : 0), 0.02, 1.08), 7, h, 0.8); bones.jaw.quaternion.setFromAxisAngle(_a.set(1, 0, 0), -0.95 * j);
  }

  // ------------------------------------------------------------------ 5 follow-through
  function hit(h, a) {
    const F = a.flinch; flAge += h; if (!F) return; if (F.t < flT - 1e-6 && F.power > 0 && a.state !== 'dead') {   // a new hit: the head whips aside, repeated hits alternate sides
      flDir = flAge < 0.95 ? -flDir : -F.side || 1; flAge = 0; const scale = STIFF[a.state] ?? 1; flA = flDir * (0.18 + 0.82 * F.power) * scale; S.bf.v -= 0.5 * F.power;
      if (F.power > 0.8 && scale === 1 && legs.every((L) => L.mode === PLANT) && sinceLift > 0.3 && a.state !== 'vortex') { const L = legs[flDir > 0 ? 1 : 0], n = Math.sin(time * 37); replant(L, -0.12 + 0.22 * n, 0.16 * n, 0.24); }
    }
    flT = F.t; spring(S.fl, flAge < 0.17 ? flA : flA * Math.exp(-(flAge - 0.17) / 0.26), 3.3, h, 0.62);
  }
  function tailChain(h, a, settle) {
    swing += h * C.tf; const w0 = swing * TAU, y0 = C.tb + C.ts * Math.sin(w0), curl = C.tc * (0.86 + 0.14 * Math.cos(w0 - 1.9)); qw.setFromAxisAngle(_a.set(0, 1, 0), yaw).multiply(q.hips); let par = qw; _b.copy(J.tail).applyQuaternion(q.hips).add(p.hips); let y = _b.y + ry;
    for (let i = 0; i < 10; i++) {
      const b = tail[i], up = (i === 0 ? C.tp : i === 1 ? C.tp * 0.4 : i === 2 ? 0.04 : 0.05) + curl * b.curl + 0.03 * Math.sin(w0 * 1.7 - i * 0.5), yw = y0 * b.sw + 0.1 * C.ts * Math.sin(w0 - 0.55 * i); _q.copy(par).multiply(ypr(_r, yw, -up));
      if (!settle) { _a.copy(Zp).applyQuaternion(_q); _c.copy(_a).addScaledVector(vBody, -0.02 * (0.3 + i * 0.09)).normalize(); _q.premultiply(_r.setFromUnitVectors(_a, _c)); }
      if (settle) { b.q.copy(_q); b.w.set(0, 0, 0); }
      else { // each link chases its parent on a damped spring in world space, so waves run down to the tip
        _r.copy(b.q).invert().premultiply(_q); if (_r.w < 0) _r.set(-_r.x, -_r.y, -_r.z, -_r.w); const s = Math.hypot(_r.x, _r.y, _r.z), g = s > 1e-6 ? (2 * Math.atan2(s, _r.w)) / s : 2, w = TAU * lerp(5.2, 4.2, i / 9), kk = w * w * g, dd = 1.5 * w;
        b.w.x += (kk * _r.x - dd * b.w.x) * h; b.w.y += (kk * _r.y - dd * b.w.y) * h; b.w.z += (kk * _r.z - dd * b.w.z) * h; const l = b.w.length(), an = l * h * 0.5, m = l > 1e-6 ? Math.sin(an) / l : 0; _r.set(b.w.x * m, b.w.y * m, b.w.z * m, Math.cos(an)); b.q.premultiply(_r).normalize();
      }
      // never through the floor
      _a.copy(Zp).applyQuaternion(b.q); const lo = lerp(0.3, 0.1, i / 9), e = y + TAIL_LINK * _a.y; if (e < lo) { const ny = clamp((lo - y) / TAIL_LINK, -1, 1), n = Math.hypot(_a.x, _a.z) || 1, k = Math.sqrt(1 - ny * ny) / n; _c.set(_a.x * k, ny, _a.z * k); b.q.premultiply(_r.setFromUnitVectors(_a, _c)); _a.copy(_c); } y += TAIL_LINK * _a.y;
      b.bone.quaternion.copy(par).invert().multiply(b.q); par = b.q;
    }
  }

  // ------------------------------------------------------------------ main
  function init(a) {
    fresh = false; state = a.state; lastT = a.t; const x = pose(T, a, a.t); for (const k of KEYS) { C[k] = T[k]; vel[k] = ofs[k] = ofsV[k] = 0; } void x; for (const k in S) S[k].x = S[k].v = 0; flT = a.flinch ? a.flinch.t : 9; flA = 0; flAge = 9; lag.set(0, 0, 0); lagV.set(0, 0, 0); guard.set(0, 0, 0); vRoot.set(0, 0, 0); vBody.set(0, 0, 0); omega = 0; sinceLift = 9; px = rx; pz = rz; pyaw = yaw; landX = fromX = rx; landZ = fromZ = rz;
    const H = HOME[a.state] || HOME.stalk; for (const L of legs) { L.hx = H[L.i * 2]; L.hz = H[L.i * 2 + 1]; plantAt(L, wx(L.hx, L.hz), wz(L.hx, L.hz), yaw - L.side * 0.12); L.load = 1; L.T.set(L.hx, TOE - ry, L.hz); L.gone = L.slide = L.hit = false; L.r.set(0, 0, 0); L.rv.set(0, 0, 0); }
    trunk(1e-4, a); headAndNeck(1e-4, a); S.jaw.x = C.jaw; tailChain(0, a, true); hipsWp.copy(p.hips);
  }
  function enter(a, t, h) {
    if (a.state === 'stagger' || a.state === 'dead') { sd = flAge < 0.5 ? Math.sign(flA) || 1 : a.flinch?.side || 1; for (const L of legs) L.hit = false; } if (a.state === 'leapAir') { fromX = rx; fromZ = rz; landX = rx; landZ = rz; carry.set(rx, 0, rz); } if (a.state !== 'leapAir' && state === 'leapAir') { vRoot.set(0, 0, 0); omega = 0; }
    pose(T, a, t); pose(T1, a, t, 0.008); for (const k of KEYS) { ofs[k] = C[k] + vel[k] * h - T[k]; ofsV[k] = vel[k] - (T1[k] - T[k]) / 0.008; } blendW = TAU * (BLEND[a.state] ?? 1.5); state = a.state; thump = false;
  }
  function advance(h, a, t) {
    time += h; rx = root.position.x; ry = root.position.y; rz = root.position.z; yaw = root.rotation.y; cy = Math.cos(yaw); sy = Math.sin(yaw);
    if (fresh || (a.state !== 'leapAir' && Math.hypot(rx - px, rz - pz) > 25 * h + 0.05) || Math.abs(wrapAngle(yaw - pyaw)) > 14 * h + 0.05) init(a);   // start over after a reset or a teleport
    const isNew = a.state !== state || t < lastT - 1e-3; if (isNew) enter(a, t, h); lastT = t;
    spring(S.air, ry, a.state === 'leapAir' ? 30 : 2.6, h); const k = 1 - Math.exp(-18 * h); vRoot.x += ((rx - px) / h - vRoot.x) * k; vRoot.z += ((rz - pz) / h - vRoot.z) * k; omega += (wrapAngle(yaw - pyaw) / h - omega) * k; px = rx; pz = rz; pyaw = yaw;
    const x = pose(T, a, t), e = Math.exp(-blendW * h); for (const n of KEYS) { if (!isNew) { const g = (ofsV[n] + blendW * ofs[n]) * h; ofs[n] = (ofs[n] + g) * e; ofsV[n] = (ofsV[n] - blendW * g) * e; } const v = T[n] + ofs[n]; vel[n] = (v - C[n]) / h; C[n] = v; }
    // The game moves the root at full speed from the first instant of a leap and stops it dead at the end. The body has to push off first, so it lags behind and catches up in the air; at the landing its momentum carries it forward over the paws.
    if (a.state === 'leapAir') { const u = a.u, A = 0.36, V = 1 / (1 - A / 2), kr = u * (1.18 - 0.18 * u), w = u < A ? (V * u * u) / (2 * A) : V * (u - A / 2), r = kr > 1e-4 ? w / kr : 0; if (kr > 0.02) { landX = fromX + (rx - fromX) / kr; landZ = fromZ + (rz - fromZ) / kr; } const dx = (rx - fromX) * (r - 1), dz = (rz - fromZ) * (r - 1); lag.set(dx * cy - dz * sy, 0, dx * sy + dz * cy); _a.set(fromX + (rx - fromX) * r, 0, fromZ + (rz - fromZ) * r); _b.copy(_a).sub(carry).multiplyScalar(1 / h).clampLength(0, 18); carry.copy(_a); lagV.set(_b.x * cy - _b.z * sy, 0, _b.x * sy + _b.z * cy); }
    else { const w = TAU * 2.3, g = Math.exp(-w * h); _a.copy(lag).multiplyScalar(w).add(lagV).multiplyScalar(h); lag.add(_a).multiplyScalar(g); lagV.addScaledVector(_a, -w).multiplyScalar(g); }
    breath += h * C.bf; hit(h, a); loose = a.state === 'leapAir' || a.state === 'vortex' ? 2 : a.state === 'fireWind' && x < 0.7 ? 1 : 0; if (a.state !== 'leapAir' && a.state !== 'vortex' && a.state !== 'dead') walk(h, a); paws(h, a, t, x); guard.multiplyScalar(Math.exp(-5 * h));
    limp = damp(limp, a.state === 'dead' && t > 0.4 ? 1 : 0, 6, h);   // dead legs: elbows and knees fall outwards
    trunk(h, a); hipsW.set(wx(p.hips.x, p.hips.z), p.hips.y + ry, wz(p.hips.x, p.hips.z)); _a.copy(hipsW).sub(hipsWp).multiplyScalar(1 / h).clampLength(0, 25); hipsWp.copy(hipsW); _b.set(_a.x * cy - _a.z * sy, _a.y, _a.x * sy + _a.z * cy); vBody.lerp(_b, 1 - Math.exp(-20 * h));
    for (const L of legs) placePaw(L, h, a, x); reach(); for (const L of legs) limb(L); headAndNeck(h, a); tailChain(h, a, false);
    bones.hips.position.copy(p.hips); bones.hips.quaternion.copy(q.hips); local('spine1', 's1', 'hips'); local('spine2', 's2', 's1'); local('chest', 'chest', 's2'); local('neck', 'neck', 'chest'); local('head', 'head', 'neck');
    if (a.state === 'dead' && !thump && t > 0.66 && ry < 0.2) { thump = true; if (onStep) onStep('FL', legs[0].stepPos.set(wx(p.chest.x, p.chest.z - 0.6), 0, wz(p.chest.x, p.chest.z - 0.6)), 1.2); }   // the chest hits the water
  }
  const local = (bone, k, parent) => bones[bone].quaternion.copy(q[parent]).invert().multiply(q[k]);
  return {
    legs, inspect: { C, S, p, guard, lag },                        // for the bench
    reset() { fresh = true; stale = false; state = ''; time = 0; breath = 0; swing = 0.625; last = 1; },
    update(h, a) {
      if (!(h > 1e-6)) return; const t0 = a.t || 0;
      // Right after reset() the game may still hand over the last state of the previous fight (dead, usually) until its first step, in the menu for minutes: stand idle until something new comes in.
      if (fresh && t0 > 1.5 * h) { stale = true; staleT = t0; now.t = 0; } else if (stale && (t0 < staleT || a.state !== now.old)) stale = false; now.old = a.state; staleT = t0;
      now.state = stale || !a.state ? 'idle' : a.state; now.t = stale ? now.t + h : t0; now.dur = a.dur; now.u = a.u || 0; now.rage = !stale && a.rage; now.flinch = a.flinch; now.lookYaw = stale ? 0 : a.lookYaw || 0; now.lookPitch = stale ? 0 : a.lookPitch || 0;
      const n = Math.min(8, Math.ceil(h / 0.0176)); for (let i = 1; i <= n; i++) advance(h / n, now, Math.max(0, now.t - h + (h * i) / n));
    },
  };
}
