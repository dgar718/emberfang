// Over-the-shoulder follow camera: the hero sits in the left third, the beast near the middle, as in the reference.
// Measured from the clip: it closes in while firing and shielding, widens for a dash, eases back and up with the vortex,
// turns to the beast when it lands out of view, and jolts three times nose-down when the beast hits the ground.
import * as THREE from 'three';
import { CFG } from '../config.js';
import { LAYOUT, PILLARS } from '../world/layout.js';
import { clamp, damp, lerp, smooth, wrapAngle } from '../lib/util.js';
import { SolidMap } from './solid.js';

const V = THREE.Vector3, _a = new V(), _b = new V(), _c = new V(), DEG = Math.PI / 180;
const JOLT = [[0, 2.4], [0.146, 1.5], [0.29, 1.0]]; // seconds after the landing, degrees nose-down
// things the camera must not enter: ruined pillars (their real, turned footprint) and the giant tree
const TRUNK = [LAYOUT.tree.pos[0], LAYOUT.tree.pos[2], LAYOUT.tree.trunk + 1.6];
/** Distance along a level ray to a turned box, kept `gap` metres away from its sides. */
function rayBox(q, ox, oz, dx, dz, gap) {
  const ex = ox - q.x, ez = oz - q.z, x = ex * q.c - ez * q.s, z = ex * q.s + ez * q.c, u = dx * q.c - dz * q.s, v = dx * q.s + dz * q.c, away = Math.max(Math.abs(x) - q.hx, Math.abs(z) - q.hz); if (away <= 0) return Infinity;
  const g = Math.min(gap, away * 0.98), ax = (-Math.sign(u || 1) * (q.hx + g) - x) / (u || 1e-9), bx = (Math.sign(u || 1) * (q.hx + g) - x) / (u || 1e-9), az = (-Math.sign(v || 1) * (q.hz + g) - z) / (v || 1e-9), bz = (Math.sign(v || 1) * (q.hz + g) - z) / (v || 1e-9), a = Math.max(ax, az), b = Math.min(bx, bz); return a <= b && b > 0 ? Math.max(0, a) : Infinity;
}
// where the camera may go when the usual spot is taken: [metres to the right of the hero, metres higher]
const SPOTS = [0, 0.7, 1.5].flatMap((up) => [1, 0.55, 0.15, -0.55, -1].map((k) => [k * CFG.cam.side, up]));
const K = CFG.boss.scale, BODY = [[2.6, 1.15], [1.1, 1.6], [-0.6, 1.5], [-2.2, 1.45]].map((s) => s.map((v) => v * K)); // the beast from muzzle to hips: [metres ahead of its centre, radius]

export class CameraRig {
  constructor(camera) { this.cam = camera; this.solid = new SolidMap(); this.focus = new V(); this.sens = 1; try { this.sens = clamp(+localStorage.getItem('emberfang.sens') || 1, 0.2, 4); } catch { /* storage blocked */ } this.reset(0); }
  /** Mouse sensitivity in steps of about 12 %. Returns the new value. */
  setSens(step) { this.sens = clamp(this.sens * 1.12 ** step, 0.2, 4); if (Math.abs(this.sens - 1) < 0.05) this.sens = 1; try { localStorage.setItem('emberfang.sens', this.sens); } catch { /* storage blocked */ } return this.sens; }
  reset(yaw, at) {
    this.yaw = yaw; this.pitch = CFG.cam.basePitch; this.trauma = 0; this.kick = 0; this.seed = 0; this.swing = 0; this.idle = 9; this.locked = false; this.rumble = 0; this.side = CFG.cam.side; this.dist = this.room = this.free = this.back = CFG.cam.dist; this.wide = CFG.cam.side + 0.3; this.lift = 0; this.steer = 0; this.tilt = 0; this.joltT = 9; this.joltK = 0; this.bear = null; this.pick = SPOTS[0]; this.over = CFG.cam.side; this.up = 0; this.dwell = 0; this.dip = 0; this.stir = 0; this.keep = 0; this.early = false; this.turnV = 0;
    if (at) this.focus.copy(at);
  }
  shake(v) { this.trauma = Math.min(1, this.trauma + v); }
  jolt(k = 1) { this.joltT = 0; this.joltK = k; }
  /** Ask for an automatic turn towards the beast, used when it lands out of view or is caught by the vortex there. Moving the mouse cancels it. beyond: only if it is further off than this angle. */
  swingTo(beyond = 0) { if (Math.abs(this.off || 0) < beyond) return; if (this.swing <= 0) this.stir = 0; this.swing = 1.4; }

  update(dt, p, boss, look) {
    const C = CFG.cam, moved = look[0] || look[1], here = boss && !boss.gone; this.idle = moved ? 0 : this.idle + dt;
    const sens = C.sens * this.sens; this.yaw -= look[0] * sens; this.pitch = clamp(this.pitch - look[1] * sens, C.minPitch, C.maxPitch); if (moved && (this.stir += Math.abs(look[0]) + Math.abs(look[1])) > 24) this.swing = 0;
    // follow: tight sideways, a little slack during a dash so the burst reads on screen, but less the closer he gets to the edge of the picture; about three quarters of the vortex lift
    const dx = p.pos.x - this.focus.x, dz = p.pos.z - this.focus.z, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), edge = Math.abs(dx * cy - dz * sy - this.side) / (Math.max(0.5, this.back - dx * sy - dz * cy) * this.cam.aspect * Math.tan((this.cam.fov * DEG) / 2));
    const rate = p.state === 'dash' ? lerp(7.5, 24, smooth(0.62, 0.98, edge)) : 13; this.focus.x = damp(this.focus.x, p.pos.x, rate, dt); this.focus.z = damp(this.focus.z, p.pos.z, rate, dt); this.focus.y = damp(this.focus.y, p.pos.y * 0.75, 5.5, dt);
    if (here) this._assist(dt, boss, C, p); else this.bear = null;
    this.yaw = wrapAngle(this.yaw);
    const zoom = p.state === 'shield' ? -0.5 : p.firing > 0.5 ? -0.3 : 0; this.dist = damp(this.dist, C.dist + zoom, p.state === 'dash' ? 6 : 3.6, dt); this.tilt = damp(this.tilt, p.state === 'vortex' ? -1.5 * DEG : 0, 4, dt); this.kick = damp(this.kick, p.state === 'dash' && p.t < 0.3 ? C.fov * 0.11 : 0, p.state === 'dash' ? 18 : 5, dt);
    // shake: smooth noise driven by trauma, plus the measured landing jolt
    this.trauma = Math.max(0, this.trauma - dt * 1.55); this.seed += dt * 31; this.joltT += dt; const amp = Math.min(1, this.trauma * this.trauma + this.rumble * 0.12), n = (k) => Math.sin(this.seed * 1.13 + k * 17.1) * 0.6 + Math.sin(this.seed * 2.37 + k * 5.7) * 0.4;
    let jolt = 0; if (this.joltT < 0.8) for (const [at, deg] of JOLT) { const t = this.joltT - at; if (t > 0) jolt += deg * DEG * (t < 0.042 ? t / 0.042 : Math.exp(-(t - 0.042) / 0.05)); }
    const yaw = this.yaw + n(1) * amp * 0.028, pitch = this.pitch + this.tilt - jolt * this.joltK + n(2) * amp * 0.024, cp = Math.cos(pitch), f = _a.set(-Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp), r = _b.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    // close to the beast the camera rises a little to look past the hero (clip: 0.70 to 0.90 hero heights), behind the shield it sinks; with little room behind him it looks over his shoulder
    const nearBy = here && boss.alive ? 1 - smooth(7.5, 13.5, Math.hypot(boss.pos.x - p.pos.x, boss.pos.z - p.pos.z)) : 0, tight = 1 - smooth(0.7, 2.4, this.back); this.lift = damp(this.lift, (p.state === 'shield' ? -0.1 : C.close * nearBy) + 0.4 * tight, tight > 0.3 ? 6 : 2.2, dt);
    // looking up lowers the camera: stay above the water by moving closer
    const low = this.focus.y + C.height + this.lift; let back = this.dist; if (low - f.y * back < 0.38 && f.y > 0) back = Math.max(1.6, (low - 0.38) / f.y);
    // room to the side and to the back. Both come in with a quick ease; the camera always stays between the beast and the hero
    const beast = here ? boss : null, l = Math.hypot(f.x, f.z) || 1, bx = -f.x / l, bz = -f.z / l, rise = -f.y / l; this._spot(low, r, bx, bz, rise, back * l, dt);
    this.over = damp(this.over, this.pick[0], 4.5, dt); this.up = damp(this.up, this.pick[1], this.pick[1] > this.up ? 7 : 3, dt); const h = low + this.up, sign = this.over < 0 ? -1 : 1, reach = Math.abs(this.over), sx = r.x * sign, sz = r.z * sign;
    this.wide = this._ease(this.wide, this._cast(this.focus.x, h, this.focus.z, sx, sz, reach + 0.3), dt);
    const to = sign * clamp(Math.min(this.wide, this._beastCast(beast, this.focus.x, h, this.focus.z, sx, sz, reach + 0.3)) - 0.3, Math.min(reach, 0.2), Math.min(reach, this.back * (0.42 + 0.2 * smooth(1, 2.2, this.back)))); this.side = damp(this.side, to, Math.abs(to) < Math.abs(this.side) && to * this.side >= 0 ? 15 : 4.5, dt);
    const eye = _c.set(this.focus.x, h, this.focus.z).addScaledVector(r, this.side); this.room = this._ease(this.room, this._cast(eye.x, h, eye.z, bx, bz, back * l, rise) / l, dt);
    this.free = this._ease(this.free, Math.max(1.2, this._beastCast(beast, eye.x, h, eye.z, bx, bz, back * l + 0.35) / l - 0.35 / l), dt); this.back = back = Math.max(0.3, Math.min(back, this.room, this.free));
    const pos = this.cam.position.copy(eye).addScaledVector(f, -back); pos.y = Math.max(0.38, pos.y);
    // whenever stones or the beast push the camera up or close to him, look down just far enough to keep him in the picture
    const drop = Math.atan2(p.pos.y + (p.state === 'down' || p.state === 'dead' ? 0.5 : 1.2) - pos.y, Math.max(0.3, (this.focus.x - pos.x) * f.x / l + (this.focus.z - pos.z) * f.z / l)); this.dip = damp(this.dip, clamp(pitch - C.fov * DEG * 0.3 - drop, 0, 0.75), 9, dt);
    pos.x += n(3) * amp * 0.09; pos.y += n(4) * amp * 0.08; this.cam.rotation.set(pitch - this.dip, yaw, n(5) * amp * 0.02, 'YXZ'); const fov = C.fov + this.kick; if (Math.abs(fov - this.cam.fov) > 0.01) { this.cam.fov = fov; this.cam.updateProjectionMatrix(); } this.cam.updateMatrixWorld();
  }
  /** Lock-on, the short automatic turn after a landing, and going along with the beast while he aims at it. */
  _assist(dt, boss, C, p) {
    _a.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); const eye = _c.copy(this.focus).addScaledVector(_b.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), this.side).addScaledVector(_a, -this.dist);
    const dx = boss.pos.x - eye.x, dz = boss.pos.z - eye.z, d = Math.hypot(dx, dz), want = Math.atan2(-dx, -dz) + 0.075, err = wrapAngle(want - this.yaw); this.off = err;
    // clip 5.7-7.6 s: while he fires on the run or holds the shield the beast stays in the picture. The view turns as fast as the beast's bearing does, never towards it, and the mouse adds to that
    const bear = Math.atan2(this.focus.x - boss.pos.x, this.focus.z - boss.pos.z), turn = this.bear == null ? 0 : wrapAngle(bear - this.bear); this.bear = bear;
    if (!this.locked && this.swing <= 0 && boss.alive && (p.firing > 0.5 || p.state === 'shield')) this.yaw += clamp(turn * (this.idle > 0.12 ? 0.9 : 0.6), -1.4 * dt, 1.4 * dt) * smooth(3.5, 7, d - this.dist) * (1 - smooth(0.4, 0.7, Math.abs(wrapAngle(bear - this.yaw))));
    // it will come down out of his view: begin to turn while it is still in the air, so that the landing is in the picture
    const air = boss.state === 'leapAir', left = air ? boss.dur - boss.t : 0; if (!air) this.early = false; else if (!this.early && left < 0.5) { this.early = true; if (Math.abs(wrapAngle(Math.atan2(p.pos.x + p.vel.x * left - boss.to.x, p.pos.z + p.vel.z * left - boss.to.z) - this.yaw)) > 1.05) this.swingTo(); }
    const yaw0 = this.yaw; if (this.locked) {
      const w = this.idle < 0.12 ? 1.5 : 6.5; this.yaw += clamp(err * (1 - Math.exp(-w * dt)), -3.4 * dt, 3.4 * dt);
      const up = Math.atan2(boss.pos.y + 1.7 * K - this.focus.y - C.height, Math.max(d, 4)); this.pitch = damp(this.pitch, clamp(C.basePitch + Math.max(0, up) * 0.42, C.minPitch, 0.5), this.idle < 0.12 ? 0.6 : 3.2, dt);
    } else if (this.swing > 0) {
      const e = air ? wrapAngle(Math.atan2(this.focus.x - boss.to.x, this.focus.z - boss.to.z) - this.yaw) : err; this.swing -= dt;
      if (Math.abs(e) > 0.1) { this.turnV = damp(this.turnV, clamp(e * 4.2, -3.3, 3.3), 16, dt); this.yaw += Math.sign(e) * Math.min(Math.abs(e), Math.max(0.35, Math.abs(this.turnV)) * dt); } else if (!air) this.swing = 0;
      this.steer -= this.yaw - yaw0; this.keep = 0.3;
    } else this.turnV = 0;
    // while the view turns by itself he keeps his course (steer = the angle between the two). A moment later, or as soon as the mouse moves, W means "where the camera looks" again
    if (p.state !== 'free' && p.state !== 'dash') this.steer = 0; else if (this.steer && this.swing <= 0 && ((this.keep -= dt) <= 0 || this.stir > 24)) { const e = wrapAngle(this.steer); this.steer = Math.sign(e) * Math.max(0, Math.abs(e) - Math.max(10 * Math.abs(e), 2.5) * dt); }
  }
  /** How much of the beast is in the way: all of it on the ground, nothing high in the air, growing smoothly while it comes down. */
  _bulk(boss) { return (1 - smooth(0.3, 3.2, boss.pos.y)) * (boss.state === 'vortex' ? 0.6 : 1); }
  /** When stones take the place behind him or stand right in front of the lens: look over the other shoulder or from higher up, wherever there is most room and he stays in sight. The usual spot wins whenever it is free. */
  _spot(y, r, bx, bz, rise, want, dt) {
    const F = this.focus, rate = ([s, up]) => {
      const h = y + up, k = s < 0 ? -1 : 1, a = Math.abs(s); if (this._cast(F.x, h, F.z, r.x * k, r.z * k, a + 0.3) < a + 0.25) return -1; const x = F.x + r.x * s, z = F.z + r.z * s, d = this._cast(x, h, z, bx, bz, want, rise), cx = x + bx * d, cz = z + bz * d, ch = h + rise * d;
      let v = d / want - (this.solid.sees(F.x, F.y + 1.25, F.z, cx, ch, cz) ? 0 : 0.6) - 0.045 * Math.abs(s - CFG.cam.side) - 0.12 * up - (a < 0.4 ? 0.3 - 0.2 * up : 0); // straight behind him he hides the beast
      for (const w of [-1, 1]) v -= 0.3 * (1 - this._cast(cx, ch, cz, r.x * w * 0.56 - bx * 0.83, r.z * w * 0.56 - bz * 0.83, 2.2) / 2.2); return v; // stones at the left or right edge of the picture
    };
    this.dwell -= dt; let top = rate(SPOTS[0]); if (top > 0.93) { if (this.pick !== SPOTS[0] && this.dwell <= 0) { this.pick = SPOTS[0]; this.dwell = 0.5; } if (this.pick === SPOTS[0]) return; }
    const held = this.pick, was = rate(held); if (this.dwell > 0 && was > 0.5) return; let best = SPOTS[0]; for (const q of SPOTS) { const v = (q === held ? was + 0.09 : rate(q)); if (v > top + 1e-6) { top = v; best = q; } } if (best !== held) { this.pick = best; this.dwell = 0.5; }
  }
  /** Free distance (level) from a point in one direction, up to max, before stone or the edge of the clearing. rise: metres the ray climbs per metre. */
  _cast(ox, oy, oz, dx, dz, max, rise = 0) {
    let free = this.solid.free(ox, oy, oz, dx, dz, max, rise); for (const q of PILLARS) if (oy < q.top) free = Math.min(free, rayBox(q, ox, oz, dx, dz, 0.3));
    const [tx, tz, tr] = TRUNK, ex = tx - ox, ez = tz - oz, along = ex * dx + ez * dz, off = Math.abs(ex * dz - ez * dx), r = Math.min(tr, Math.hypot(ex, ez) * 0.98); if (off < r && along > 0) free = Math.min(free, Math.max(0, along - Math.sqrt(r * r - off * off)));
    const b = ox * dx + oz * dz, o2 = ox * ox + oz * oz, out = (R) => Math.max(0, -b + Math.sqrt(Math.max(0, b * b - o2 + R * R))), far = out(22.6), az = Math.atan2(ox + dx * far, -(oz + dz * far)) / DEG;
    return Math.min(free, out(22.6 - 2.4 * smooth(-72, -64, az) * (1 - smooth(-27, -19, az)))); // the terrace, the old wall and the tree's roots reach further in
  }
  /** The same for the beast. Its body gets in the way gradually, from 0.9 m beside the ray on, so the camera never jumps. */
  _beastCast(boss, ox, oy, oz, dx, dz, max) {
    let free = max; if (!boss || oy > boss.pos.y + 3.6 * K) return free; const bulk = this._bulk(boss); if (bulk < 0.03) return free;
    for (const [o, rad] of BODY) {
      const ex = boss.pos.x - Math.sin(boss.yaw) * o - ox, ez = boss.pos.z - Math.cos(boss.yaw) * o - oz, along = ex * dx + ez * dz; if (along <= 0) continue;
      const off = Math.abs(ex * dz - ez * dx), r = Math.min(rad * bulk, Math.hypot(ex, ez) * 0.98), k = (1 - smooth(r, r + 0.9, off)) * smooth(0, 0.35, bulk) * smooth(0, 0.8, along); if (k > 0) free = Math.min(free, max + (Math.min(max, Math.max(0, along - Math.sqrt(Math.max(0, r * r - off * off)))) - max) * k);
    }
    return free;
  }
  /** Moves in quickly when something is in the way, eases out again. */
  _ease(now, free, dt) { return free < now ? Math.max(free, damp(now, free, 15, dt)) : damp(now, free, 4, dt); }
}
