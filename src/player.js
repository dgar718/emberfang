// The hero: movement, dash, blast, shield, vortex, damage. Pure game logic; visuals and sound react to emitted events.
import * as THREE from 'three';
import { CFG } from './config.js';
import { walkable } from './world/layout.js';
import { approach, clamp, damp, dampAngle, ease, forwardOf, smooth, wrapAngle, yawTo, sat } from './lib/util.js';

const V = THREE.Vector3, P = CFG.player, K = CFG.boss.scale, _d = new V(), _a = new V(), _b = new V(), _p = new V();
const ABILITY = ['dash', 'fire', 'shield', 'vortex'];   // in the order of the icons
const BUSY = { dash: P.dash.time - 0.06, vortex: P.vortex.cast, down: P.down.time, stagger: 0.18 };   // seconds in which each state keeps him from starting something else

export class Player {
  constructor(game) { this.g = game; this.pos = new V(); this.vel = new V(); this.dir = new V(); this.aim = { yaw: 0, pitch: 0, point: new V(), hot: false, core: false }; this.anim = {}; this.reset(); }
  reset() {
    this.pos.set(CFG.start.hero[0], 0, CFG.start.hero[1]); this.vel.set(0, 0, 0); this.yaw = 0; this.hp = P.hp; this.state = 'free'; this.t = 0; this.inv = 0; this.cd = { dash: 0, vortex: 0 }; this.guard = 1; this.guardBroken = 0; this.shotT = 9; this.shotWait = 0; this.firing = 0; this.wind = 0; this.dash = null; this.speed = 0; this.dashes = 0; this.blocked = 0; this.stepSide = 0; this.hitDir = 0; this.fireWait = 0; this.absorb = 0;
    Object.assign(this.anim, { state: 'free', t: 0, speed: 0, moveYaw: 0, bodyYaw: 0, aimYaw: 0, aimPitch: 0, aiming: 0, shotT: 9, airY: 0, hitDir: 0, block: 0, wish: 0 });   // a restart is a clean cut, he does not get up from where he fell
  }
  get alive() { return this.state !== 'dead'; }
  get blocking() { return this.state === 'shield' && this.t >= P.shield.active; }
  set(state, data) { this.state = state; this.t = 0; Object.assign(this, data); }

  update(dt, input, camYaw) {
    const g = this.g; this.t += dt; this.inv = Math.max(0, this.inv - dt); this.shotT += dt; this.cd.dash = Math.max(0, this.cd.dash - dt); this.cd.vortex = Math.max(0, this.cd.vortex - dt); this.guardBroken = Math.max(0, this.guardBroken - dt); this.absorb = Math.max(0, this.absorb - dt * 1.4);
    this.shotWait = Math.max(0, this.shotWait - Math.max(dt, g.tick));   // pause between two bolts. Runs in real time (hit-stop does not stretch the rhythm) and in every state, so a click during a dash is never lost
    if (this.state !== 'shield') this.guard = Math.min(1, this.guard + P.shield.regen * dt);
    const m = input.move(), wish = _d.set(Math.cos(camYaw) * m.x - Math.sin(camYaw) * m.z, 0, -Math.sin(camYaw) * m.x - Math.cos(camYaw) * m.z), wl = wish.length(); this.wish = wl;
    this._aim(camYaw); const active = this.state === 'free' || this.state === 'shield' || (this.state === 'stagger' || this.state === 'dash') && this.t > BUSY[this.state], left = active ? 0 : Math.max(0, (BUSY[this.state] ?? 99) - this.t);
    // --- ability presses. Every one gets exactly one answer: it is carried out, or the icon shakes. A press that comes while he is busy waits for him;
    // it is refused at once if he stays busy for too long (hovering, knocked down) or the ability will not be ready by then, and at the latest when it has grown old (another ability was faster)
    if (!active) input.wait(); else if (this.guard <= P.shield.least && this.guardBroken <= 0 && input.down('shield')) input.keep('shield');
    for (let i = 0; i < 4; i++) {
      const name = ABILITY[i], age = input.age(name); if (age < 0) continue;
      const never = left > 0.6 || (i === 0 ? this.cd.dash > left + 0.16 : i === 3 ? this.cd.vortex > left + 0.16 : i === 2 && this.guardBroken > left);
      if (never || age > (i !== 1 ? 0.18 : this.state === 'shield' ? 0.12 : 0.36)) { input.clear(name); g.emit('deny', { i }); }
    }
    if (active) {   // most urgent first
      if (input.peek('dash') && this.cd.dash <= 0) { input.clear('dash'); this._startDash(wl > 0.1 ? wish.clone().normalize() : this._away()); }
      else if (input.peek('vortex') && this.cd.vortex <= 0 && g.boss.alive) { input.clear('vortex'); this._startVortex(); }
      else if ((input.down('shield') || input.peek('shield')) && this.state !== 'shield' && this.guardBroken <= 0 && this.guard > P.shield.least) { if (this.state === 'dash') this._endDash(); this.set('shield'); this.firing = 0; g.emit('shieldUp'); }
    }
    switch (this.state) {
      case 'free': this._run(dt, wish, wl, P.run); this._fire(dt, input); break;
      case 'dash': this._dash(dt); break;
      case 'shield': {
        input.clear('shield'); this._run(dt, wish, 0, 0); this.yaw = dampAngle(this.yaw, this.aim.yaw, 14, dt); const hot = g.boss.breathing && this.blocked > 0; this.guard -= dt * (hot ? P.shield.drainHot : P.shield.drain); this.blocked = Math.max(0, this.blocked - dt);
        if (this.guard <= 0) { this.guard = 0; this.guardBroken = P.shield.broken; this.set('free'); g.emit('shieldDown', { broken: true }); } else if (!input.down('shield') && this.t > 0.22) { this.set('free'); g.emit('shieldDown', {}); } break; }
      case 'vortex': { this._run(dt, wish, 0, 0); this.yaw = dampAngle(this.yaw, yawTo(this.pos, g.boss.pos), 12, dt); const u = this.t / P.vortex.cast; this.pos.y = P.vortex.lift * (0.62 * ease.outCubic(sat((this.t - 0.15) / 0.12)) + 0.38 * ease.outQuad(sat((this.t - 0.2) / 0.85))) * (1 - ease.inQuad(sat((this.t - P.vortex.cast + 0.21) / 0.21))); if (!this.opened && this.t > P.vortex.open) { this.opened = true; g.boss.catchInVortex(); g.emit('vortexOpen', { pos: g.boss.pos.clone() }); } if (u >= 1) { this.pos.y = 0; this.set('free'); g.emit('heroLand', { pos: this.pos.clone() }); } break; }
      case 'stagger': this._run(dt, wish, wl * 0.5, P.run * 0.5); if (this.t > P.stagger) this.set('free'); break;
      case 'down': this.vel.multiplyScalar(Math.exp(-4.2 * dt)); if (this.t > P.down.time) { this.set('free'); this.inv = P.down.safe; } break;
      case 'dead': case 'win': this.vel.multiplyScalar(Math.exp(-6 * dt)); this.pos.y = damp(this.pos.y, 0, 9, dt); break;
    }
    if (this.state !== 'free') { this.firing = damp(this.firing, 0, 12, dt); this.wind = 0; }
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt; this._collide(); this.speed = Math.hypot(this.vel.x, this.vel.z);
    // everything the animator needs
    const a = this.anim; a.state = this.state; a.t = this.t; a.speed = this.speed; a.moveYaw = this.speed > 0.2 ? wrapAngle(Math.atan2(-this.vel.x, -this.vel.z) - this.yaw) : 0; a.bodyYaw = this.yaw; a.aimYaw = wrapAngle(this.aim.yaw - this.yaw); a.aimPitch = this.aim.pitch; a.aiming = this.firing; a.shotT = this.shotT; a.airY = this.pos.y; a.hitDir = this.hitDir; a.block = this.absorb; a.wish = wl;
  }

  _run(dt, wish, amount, top) {
    const tx = amount > 0.01 ? wish.x * top : 0, tz = amount > 0.01 ? wish.z * top : 0, k = this.firing > 0.4 ? P.fireMove : 1, rate = (amount > 0.01 ? P.accel : P.brake) * dt, dx = tx * k - this.vel.x, dz = tz * k - this.vel.z, l = Math.hypot(dx, dz);
    if (l > rate) { this.vel.x += (dx / l) * rate; this.vel.z += (dz / l) * rate; } else { this.vel.x += dx; this.vel.z += dz; }
    if (this.state !== 'free') return;
    // face the run direction; while firing keep the target within reach of the right arm (twist), else backpedal
    const moving = Math.hypot(this.vel.x, this.vel.z) > 0.6; let want = moving ? Math.atan2(-this.vel.x, -this.vel.z) : this.yaw;
    if (this.firing > 0.05) { const off = wrapAngle(this.aim.yaw - want), lim = moving ? 1.75 : 0.35; if (Math.abs(off) > lim) want = moving && Math.abs(off) > 2.25 ? this.aim.yaw : this.aim.yaw - Math.sign(off) * lim; }
    // the first shot: he comes round fast enough for the hand to point at the target when the bolt leaves
    const snap = this.wind > 0 && this.wind < 0.13 ? 1 + 2.2 * smooth(0.4, 1.4, Math.abs(wrapAngle(want - this.yaw))) : 1; this.yaw = dampAngle(this.yaw, want, P.turn * snap, dt);
  }

  /** Which way a dash without a direction key goes: where he faces, or sideways out of a leap, to the side with more room. */
  _away() {
    const b = this.g.boss, dx = this.pos.x - b.pos.x, dz = this.pos.z - b.pos.z, d = Math.hypot(dx, dz); if (d < 0.5 || (b.state !== 'leapWind' && b.state !== 'leapAir')) return forwardOf(this.yaw);
    const side = new V(-dz / d, 0, dx / d), room = (s) => Math.hypot(this.pos.x + side.x * s * P.dash.dist, this.pos.z + side.z * s * P.dash.dist); return side.multiplyScalar(room(1) <= room(-1) ? 1 : -1);
  }
  _startDash(dir) { if (this.state === 'shield') this.g.emit('shieldDown', { cancel: true }); this.dash = dir; this.set('dash'); this.inv = Math.max(this.inv, P.dash.iframes); this.cd.dash = P.dash.cooldown; this.dashes++; this.yaw = Math.atan2(-dir.x, -dir.z); this.dashFrom = this.pos.clone(); this.g.emit('dash', { pos: this.pos.clone(), dir: dir.clone(), yaw: this.yaw }); }
  _dash(dt) {
    // speed curve: instant launch, long ease into a low slide. Its integral over the dash is exactly dist.
    const D = P.dash, u = this.t / D.time; if (u >= 1) { this._endDash(); return; }
    const sp = (D.dist / D.time) * 2.4 * (1 - u) ** 1.4; this.vel.set(this.dash.x * sp, 0, this.dash.z * sp);
  }
  _endDash() { const d = this.dash; this.dash = null; this.vel.set(d.x * P.run * 0.75, 0, d.z * P.run * 0.75); this.set('free'); this.g.emit('dashEnd', { pos: this.pos.clone() }); }

  _startVortex() { if (this.state === 'shield') this.g.emit('shieldDown', { cancel: true }); this.set('vortex'); this.opened = false; this.cd.vortex = P.vortex.cooldown; this.inv = Math.max(this.inv, P.vortex.cast + 0.1); this.g.emit('vortexCast', { pos: this.pos.clone() }); }

  /** Where the shots go: the reticle ray, pulled gently onto the beast when it is close to the line of sight. */
  _aim() {
    const cam = this.g.cam.cam, o = _a.setFromMatrixPosition(cam.matrixWorld), f = _b.set(0, 0, -1).transformDirection(cam.matrixWorld), A = this.aim, boss = this.g.boss; let point = null; A.hot = A.core = false;
    A.part = -1; if (boss.alive && !boss.gone) {
      const x = boss.corePos.x - o.x, y = boss.corePos.y - o.y, z = boss.corePos.z - o.z, l = Math.hypot(x, y, z), off = Math.acos(clamp((x * f.x + y * f.y + z * f.z) / l, -1, 1)), cone = this.g.cam.locked ? P.bolt.lockAssist : P.bolt.assist, wide = Math.max(cone, Math.min(cone + Math.atan2(0.9 * K, l), 0.27));
      if (boss.coreVisibleFrom(this.pos) && off < wide) { point = boss.corePos; A.core = true; }
      else { const q = this.g.probe(o, f, 60, 0, Math.max(0, this.g.cam.back - 0.4)); if (q && q.gap < cone * 0.6) { point = q.gap > 0 ? this.g.spot(q.part, q.u, _p) : _p.copy(o).addScaledVector(f, q.t); A.part = q.part; A.u = q.u; } }
      A.hot = !!point;
    }
    if (point) A.point.copy(point); else { let t = 40; if (f.y < -0.01) t = Math.min(t, -o.y / f.y); t = this.g.cam.solid.ray(o, f, this.g.cam.back + 0.6, t); A.point.copy(o).addScaledVector(f, Math.max(t, 6)); }
    A.yaw = yawTo(this.pos, A.point); A.pitch = Math.atan2(A.point.y - (this.pos.y + 1.4), Math.hypot(A.point.x - this.pos.x, A.point.z - this.pos.z));
  }
  _fire(dt, input) {
    const B = P.bolt, want = input.down('fire') || input.peek('fire', 0.36); this.firing = approach(this.firing, want || this.shotT < 0.38 ? 1 : 0, dt * (want ? 9 : 4.5));
   
    if (!want) { this.wind = 0; return; } if ((this.wind += dt) < B.first || this.shotWait > 0) return; input.clear('fire');
    this.shotWait = B.interval; this.shotT = 0; const from = this.g.palm(_a), to = this.aim.point; const dir = to.clone().sub(from).normalize();
    this.g.spawnBolt(from.clone(), dir, this.aim.core ? { core: true } : this.aim.part >= 0 ? { part: this.aim.part, u: this.aim.u } : null); this.g.emit('bolt', { pos: from.clone(), dir });
  }

  /** kind: 'slam' | 'burst' | 'fire'. Returns true if it hurt. */
  hurt(amount, kind, from) {
    if (!this.alive || this.state === 'win') return false; if (kind !== 'chip' && this.inv > 0) return false;
    this.hp = Math.max(0, this.hp - amount); const away = _d.copy(this.pos).sub(from).setY(0); if (away.lengthSq() < 0.01) away.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); away.normalize(); this.hitDir = wrapAngle(Math.atan2(-away.x, -away.z) - this.yaw);
    if (this.hp <= 0) { if (this.state === 'shield') this.g.emit('shieldDown', { broken: true }); this.vel.copy(away).multiplyScalar(5); this.set('dead'); this.g.emit('playerDead', { pos: this.pos.clone() }); return true; }
    if (kind === 'slam') { if (this.state === 'shield') { this.guard = 0; this.guardBroken = P.shield.broken; this.g.emit('shieldDown', { broken: true }); } this.pos.y = 0; this.vel.copy(away).multiplyScalar(16); this.yaw = Math.atan2(away.x, away.z); this.hitDir = Math.PI; this.set('down'); this.inv = P.down.time + P.down.safe; }
    else if (kind === 'burst') { this.vel.copy(away).multiplyScalar(7); if (this.state === 'free' || this.state === 'stagger') this.set('stagger'); this.inv = 0.5; }
    this.g.emit('playerHit', { amount, kind, pos: this.pos.clone() }); return true;
  }
  _collide() {
    const rim = () => { const R = walkable(this.pos.x, this.pos.z), r = Math.hypot(this.pos.x, this.pos.z); if (r > R) { this.pos.x *= R / r; this.pos.z *= R / r; const nx = this.pos.x / R, nz = this.pos.z / R, vn = this.vel.x * nx + this.vel.z * nz; if (vn > 0) { this.vel.x -= nx * vn; this.vel.z -= nz * vn; } } };
    rim(); const b = this.g.boss; if (!b.solid) return; const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
    for (let k = 0; k < 2; k++, rim()) for (const [o, rad] of [[1.7, 1.25], [0.1, 1.35], [-1.8, 1.25]]) { const bx = b.pos.x - s * o * K, bz = b.pos.z - c * o * K, dx = this.pos.x - bx, dz = this.pos.z - bz, d = Math.hypot(dx, dz) || 1e-3, min = rad * K + P.radius; if (d < min) { this.pos.x = bx + (dx / d) * min; this.pos.z = bz + (dz / d) * min; } }
  }
}
