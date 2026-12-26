// Skeletons shared by the model, animation and game code.
// Rest pose: every bone has identity rotation, so its local axes equal the model axes. Models face -Z, +X is their right, +Y up.
// Positions are in metres in model space (feet on y = 0). Handy signs for authoring:
//   limb hanging down: rotation.x > 0 swings it forward.   Spine (pointing up): rotation.x < 0 leans forward.
//   rotation.y > 0 turns left (like the game's yaw).        rotation.z > 0 tips an upright bone to the left (-X).
import * as THREE from 'three';

const sides = (o) => { const r = {}; for (const [k, [p, x, y, z]] of Object.entries(o)) for (const [s, m] of [['L', -1], ['R', 1]]) r[k + s] = [p.endsWith('*') ? p.slice(0, -1) + s : p, x * m, y, z]; return r; };

/** name: [parent, x, y, z]. Hero stands 1.90 m to the top of the helmet, 2.08 m to the horn tips. The right hand carries the cyan gauntlet. */
export const HERO_RIG = {
  hips: [null, 0, 1.0, 0], spine: ['hips', 0, 1.13, 0], chest: ['spine', 0, 1.32, 0], neck: ['chest', 0, 1.55, 0], head: ['neck', 0, 1.64, -0.01],
  ...sides({
    clav: ['chest', 0.06, 1.48, 0], arm: ['clav*', 0.215, 1.48, 0], fore: ['arm*', 0.235, 1.19, 0], hand: ['fore*', 0.25, 0.93, -0.01],
    // four fingers (1 = index ... 4 = little) and a thumb, two joints each; hands hang down with the palm facing the thigh
    fa1: ['hand*', 0.252, 0.845, -0.045], fa2: ['hand*', 0.255, 0.84, -0.02], fa3: ['hand*', 0.255, 0.843, 0.005], fa4: ['hand*', 0.252, 0.85, 0.028],
    fb1: ['fa1*', 0.252, 0.805, -0.047], fb2: ['fa2*', 0.255, 0.795, -0.021], fb3: ['fa3*', 0.255, 0.8, 0.006], fb4: ['fa4*', 0.252, 0.815, 0.03],
    ta: ['hand*', 0.235, 0.895, -0.05], tb: ['ta*', 0.225, 0.86, -0.068],
    thigh: ['hips', 0.1, 0.95, 0], shin: ['thigh*', 0.105, 0.51, 0], foot: ['shin*', 0.105, 0.09, 0.01], toe: ['foot*', 0.105, 0.035, -0.13],
  }),
};

/** The beast: about 3.3 m at the shoulder plates, spikes to 3.9 m, about 7 m nose to rump, plus a 7 m tail of ten links. */
export const TAIL_LINK = 0.68;
export const BOSS_RIG = {
  hips: [null, 0, 2.45, 2.35], spine1: ['hips', 0, 2.5, 1.3], spine2: ['spine1', 0, 2.6, 0.2], chest: ['spine2', 0, 2.7, -0.95],
  neck: ['chest', 0, 2.85, -2.0], head: ['neck', 0, 2.95, -2.95], jaw: ['head', 0, 2.72, -3.1],
  ...sides({
    armf: ['chest', 0.95, 2.6, -1.25], foref: ['armf*', 1.1, 1.5, -0.85], wristf: ['foref*', 1.1, 0.48, -1.2], pawf: ['wristf*', 1.1, 0.2, -1.65],
    thighb: ['hips', 0.65, 2.35, 2.3], shinb: ['thighb*', 0.9, 1.35, 1.75], hockb: ['shinb*', 0.85, 0.72, 2.85], pawb: ['hockb*', 0.85, 0.2, 2.45],
  }),
  ...Object.fromEntries(Array.from({ length: 10 }, (_, i) => ['tail' + i, [i ? 'tail' + (i - 1) : 'hips', 0, 2.5, 3.15 + i * TAIL_LINK]])),
};
/** Fixed points on the bones, model space at rest: [bone, x, y, z] */
export const HERO_SOCKETS = { palmR: ['handR', 0.24, 0.85, -0.02], palmL: ['handL', -0.24, 0.85, -0.02], soleL: ['footL', -0.105, 0, -0.04], soleR: ['footR', 0.105, 0, -0.04], back: ['chest', 0, 1.45, 0.14], eye: ['head', 0, 1.77, -0.12] };
export const BOSS_SOCKETS = { mouth: ['head', 0, 2.62, -3.95], core: ['chest', 0, 2.0, -1.95], head: ['head', 0, 3.0, -3.3], back: ['chest', 0, 3.5, -0.8], soleFL: ['pawfL', -1.1, 0, -1.75], soleFR: ['pawfR', 1.1, 0, -1.75], soleBL: ['pawbL', -0.85, 0, 2.3], soleBR: ['pawbR', 0.85, 0, 2.3], tip: ['tail9', 0, 2.5, 9.95],
  clawFL: ['pawfL', -1.1, 0.18, -2.25], clawFR: ['pawfR', 1.1, 0.18, -2.25], clawBL: ['pawbL', -0.85, 0.18, 1.9], clawBR: ['pawbR', 0.85, 0.18, 1.9], belly: ['spine1', 0, 1.85, 1.2] };

/** The beast's outline for shots: tapered capsules between two bones or sockets, [from, to, radius at from, radius at to] in model metres. They follow every pose. */
export const BOSS_HULL = [
  ['hips', 'spine2', 0.85, 0.95], ['spine2', 'chest', 0.95, 1.1], ['chest', 'neck', 1.1, 0.8], ['neck', 'head', 0.7, 0.55], ['head', 'mouth', 0.55, 0.28],
  ['core', 'belly', 0.72, 0.55],
  ...['L', 'R'].flatMap((s) => [['pawf' + s, 'clawF' + s, 0.42, 0.3], ['pawb' + s, 'clawB' + s, 0.4, 0.28], ['armf' + s, 'foref' + s, 0.55, 0.4], ['foref' + s, 'wristf' + s, 0.4, 0.32], ['wristf' + s, 'pawf' + s, 0.32, 0.45], ['thighb' + s, 'shinb' + s, 0.65, 0.42], ['shinb' + s, 'hockb' + s, 0.4, 0.26], ['hockb' + s, 'pawb' + s, 0.26, 0.42]]),
  ['tail0', 'tail2', 0.46, 0.38], ['tail2', 'tail4', 0.38, 0.29], ['tail4', 'tail6', 0.29, 0.22], ['tail6', 'tail8', 0.22, 0.16], ['tail8', 'tip', 0.16, 0.1],
];

/** Build the bones of a rig. Returns { root, bones, names, rest (absolute rest positions), index, sockets }. root sits on the ground. */
export function buildRig(def, socketDef = {}) {
  const root = new THREE.Group(), bones = {}, rest = {}, names = Object.keys(def), index = {}, sockets = {};
  names.forEach((n, i) => { const b = new THREE.Bone(); b.name = n; bones[n] = b; rest[n] = new THREE.Vector3(def[n][1], def[n][2], def[n][3]); index[n] = i; });
  for (const n of names) { const p = def[n][0]; if (p) { bones[p].add(bones[n]); bones[n].position.copy(rest[n]).sub(rest[p]); } else { root.add(bones[n]); bones[n].position.copy(rest[n]); } }
  for (const [n, [b, x, y, z]] of Object.entries(socketDef)) { const o = new THREE.Object3D(); o.name = n; o.position.set(x, y, z).sub(rest[b]); bones[b].add(o); sockets[n] = o; }
  root.updateMatrixWorld(true); return { root, bones, names, rest, index, sockets, def };
}
/** Skeleton for SkinnedMesh geometry modelled in rest-pose model space. Bone order equals rig.names, so skinIndex = rig.index[name]. */
export function skeletonOf(rig) { return new THREE.Skeleton(rig.names.map((n) => rig.bones[n]), rig.names.map((n) => new THREE.Matrix4().makeTranslation(-rig.rest[n].x, -rig.rest[n].y, -rig.rest[n].z))); }
/** Put every bone back to its rest transform. */
export function resetPose(rig) { for (const n of rig.names) { const p = rig.def[n][0]; rig.bones[n].quaternion.identity(); rig.bones[n].position.copy(rig.rest[n]); if (p) rig.bones[n].position.sub(rig.rest[p]); } }
