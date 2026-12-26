// The beast: it stalks, leaps and breathes fire on its own. Every attack has a clear tell, a counter and a punish window.
//   leap  -> dash out of the landing      -> long recovery with the core exposed
//   fire  -> hold the shield towards it   -> blocked fire burns the beast, then it is spent for a moment
import * as THREE from 'three';
import { CFG } from './config.js';
import { clamp, damp, forwardOf, lerp, rng, sat, wrapAngle, yawTo } from './lib/util.js';

const V = THREE.Vector3, B = CFG.boss, K = B.scale, _a = new V(), _b = new V();
const TICK = 0.15;

export class Boss {
  constructor(game) { this.g = game; this.pos = new V(); this.anim = { flinch: { t: 9, power: 0, side: 1 } }; this.corePos = new V(); this.bodyPos = new V(); this.reset(); }
  reset() {
    this.r = rng(this.g.seed ?? 7); this.pos.set(CFG.start.boss[0], 0, CFG.start.boss[1]); this.yaw = CFG.start.bossYaw; this.hp = B.hp; this.state = 'idle'; this.t = 0; this.dur = 9; this.speed = 0; this.turnV = 0; this.glow = 0; this.exposed = 0; this.gone = false; this.last = ''; this.repeat = 0; this.chain = 0; this.meter = 0; this.staggerRest = 0; this.front = 0; this.fireYaw = 0; this.tick = 0; this.from = new V(); this.to = new V(); this.fireDir = new V(0, 0, -1); this.lookYaw = 0; this.lookPitch = 0; Object.assign(this.anim, { state: 'idle', t: 0, dur: 9, speed: 0, turn: 0, lookYaw: 0, lookPitch: 0, airY: 0, u: 0, glow: 0, exposed: 0, hp: 1, rage: false }); this.anim.flinch.t = 9; this.attacks = { leap: 0, fire: 0 }; this.hits = 0; this._points();
  }
  get alive() { return this.hp > 0; }
  get solid() { return this.alive && this.pos.y < 1.2 && this.state !== 'leapAir'; }
  get breathing() { return this.state === 'fire'; }
  get rage() { return this.hp < B.hp * B.rageAt; }
  get open() { return this.exposed > 0.5; }
  set(state, dur = 9) { this.state = state; this.t = 0; this.dur = dur; }
  coreVisibleFrom(p) { return Math.abs(wrapAngle(yawTo(this.pos, p) - this.yaw)) < 1.55; }
  _points() { const g = this.g; if (g.bossSocket?.('core', this.corePos)) { g.bossSocket('chest', this.bodyPos); return; } forwardOf(this.yaw, _a); this.corePos.copy(this.pos).addScaledVector(_a, 1.95 * K); this.corePos.y += 2.0 * K; this.bodyPos.copy(this.pos).addScaledVector(_a, 0.6 * K); this.bodyPos.y += 2.4 * K; }

  update(dt) {
    const g = this.g, p = g.player; this.t += dt; this.anim.flinch.t += dt; this.staggerRest = Math.max(0, this.staggerRest - dt); this.meter = Math.max(0, this.meter - dt * 2.2);
    const d = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z), want = yawTo(this.pos, p.pos), ready = p.alive && p.state !== 'win'; const y0 = this.yaw; let speed = 0;
    switch (this.state) {
      case 'idle': this._turn(want, 0.75, dt); if (ready && (d < 11 || (this.t > 3.2 && g.time > 3.2) || this.hp < B.hp)) this._choose(d, 'leap'); break;
      case 'stalk': { const slow = this.rage ? 1.25 : 1; this._turn(want, B.turn * slow, dt); const off = Math.abs(wrapAngle(want - this.yaw)); if (d > B.far && off < 0.9) speed = B.walk * slow; else if (d < B.near) speed = -1.5; else if (off < 0.5) speed = 0.9 * Math.sin(this.t * 1.3); if (ready && this.t > this.dur && (off < 0.75 || this.t > this.dur + 1.5)) this._choose(d); break; }
      case 'leapWind': this._turn(want, B.turnAttack, dt); if (this.t >= this.dur) this._leap(p); break;
      case 'leapAir': {
        const u = sat(this.t / this.dur); if (p.state === 'dash') this.dodged = true; if (u < 0.3 && ready && !this.dodged) { this._goal(p.pos, _a); this.to.lerp(_a, 1 - Math.exp(-1.6 * dt)); }   // it commits early, and it cannot follow a dash at all
        const k = u * (1.18 - 0.18 * u); this.pos.x = lerp(this.from.x, this.to.x, k); this.pos.z = lerp(this.from.z, this.to.z, k); this.pos.y = this.apex * 4 * u * (1 - u); if (Math.hypot(this.to.x - this.from.x, this.to.z - this.from.z) > 1.5) this._turn(Math.atan2(-(this.to.x - this.from.x), -(this.to.z - this.from.z)), 5, dt);
        if (u >= 1) this._land(p); break; }
      case 'leapLand': if (this.dur > 1 && this.t > 0.45) this._turn(want, B.turn * sat((this.t - 0.45) / 0.5), dt);   // it lifts itself and turns to face him, core in view (clip: f110 to f134)
        if (this.t >= this.dur) { if (this.chain > 0) { this.chain--; this._choose(d, 'leap'); } else this._stalk(); } break;
      case 'fireWind': this._turn(want, B.turnAttack * 0.8, dt); if (this.t >= this.dur) { this.fireYaw = this.yaw; this.front = 0; this.tick = 0; this.blockT = 0; this.set('fire', B.fire.blow * (this.rage ? 1.15 : 1)); this.attacks.fire++; g.emit('fireStart', {}); } break;
      case 'fire': this._breathe(dt, p, d, ready); if (this.t >= this.dur) { this.set('fireEnd', B.fire.end); g.emit('fireStop', {}); } break;
      case 'fireEnd': case 'stagger': case 'dazed': if (this.t >= this.dur) this._stalk(); break;
      case 'vortex': { const u = sat(this.t / this.dur); this.pos.y = damp(this.pos.y, 0.35 * Math.sin(Math.PI * Math.min(1, u * 1.15)), 6, dt); this.yaw = wrapAngle(this.yaw + dt * 5.5 * Math.sin(Math.PI * u)); this.damage((B.vortexDamage / this.dur) * dt, 'vortex'); if (this.alive && u >= 1) { this.pos.y = 0; this.set('dazed', B.dazed); g.emit('vortexEnd', { pos: this.pos.clone() }); g.emit('bossDrop', { pos: this.pos.clone() }); } break; }
      case 'dead': this.pos.y = Math.max(0, this.pos.y - dt * 7); break;
    }
    if (speed) { forwardOf(this.yaw, _a); this.pos.addScaledVector(_a, speed * dt); this._arena(this.pos); } this.speed = damp(this.speed, speed, 6, dt); this.turnV = damp(this.turnV, wrapAngle(this.yaw - y0) / Math.max(dt, 1e-4), 10, dt);
    const ex = this.state === 'leapLand' && this.t > 0.12 && this.dur > 1 || this.state === 'fireEnd' || this.state === 'stagger' || this.state === 'dazed'; this.exposed = damp(this.exposed, ex ? 1 : 0, 12, dt);
    const heat = this.state === 'fireWind' ? sat(this.t / this.dur) : this.state === 'fire' ? 1 : this.state === 'leapWind' ? 0.3 : 0; this.glow = damp(this.glow, heat, heat > this.glow ? 7 : this.state === 'fireEnd' ? 8 : 2.4, dt); this._points();
    const track = this.alive && !['dead', 'vortex', 'leapAir', 'dazed'].includes(this.state); const ly = track ? clamp(wrapAngle((this.state === 'fire' ? this.fireYaw : want) - this.yaw), -0.95, 0.95) : 0, lp = track ? clamp(Math.atan2(p.pos.y + 1.2 - 2.7 * K, Math.max(2.5, d - 2.8 * K)), -0.6, 0.35) : 0; this.lookYaw = damp(this.lookYaw, ly, 7, dt); this.lookPitch = damp(this.lookPitch, lp, 7, dt);
    const a = this.anim; a.state = this.state; a.t = this.t; a.dur = this.dur; a.speed = this.speed; a.turn = this.turnV; a.lookYaw = this.lookYaw; a.lookPitch = this.lookPitch; a.airY = this.pos.y; a.u = this.state === 'leapAir' ? sat(this.t / this.dur) : 0; a.glow = this.glow; a.exposed = this.exposed; a.hp = this.hp / B.hp; a.rage = this.rage;
  }
  _turn(want, rate, dt) { const e = wrapAngle(want - this.yaw); this.yaw = wrapAngle(this.yaw + clamp(e * 5, -rate, rate) * dt); }
  _arena(p) { const r = Math.hypot(p.x, p.z), R = CFG.arena.bossRadius; if (r > R) { p.x *= R / r; p.z *= R / r; } return p; }
  _stalk() { const [a, b] = B.think; this.set('stalk', (a + this.r() * (b - a)) * (this.rage ? 0.55 : 1)); }
  _choose(d, force) {
    let next = force; if (!next) { let leap = d > 14 || d < 4.6 ? 0.85 : 0.5; if (this.last === 'leap') leap *= 0.42; else if (this.last === 'fire') leap = Math.max(leap, 0.68); if (this.repeat >= 2) leap = this.last === 'leap' ? 0 : 1; next = this.r() < leap ? 'leap' : 'fire'; }
    this.repeat = next === this.last ? this.repeat + 1 : 1; this.last = next; const q = this.rage ? 0.84 : 1;
    if (next === 'leap') { this.set('leapWind', B.leap.wind * q); this.g.emit('leapWind', { pos: this.pos.clone() }); } else { this.set('fireWind', B.fire.wind * q); this.g.emit('fireWind', { pos: this.pos.clone() }); }
  }
  _leap(p) {
    const L = B.leap; this.from.copy(this.pos); this.dodged = p.state === 'dash'; this._goal(this.dodged ? p.dashFrom : _b.copy(p.vel).clampLength(0, CFG.player.run).multiplyScalar(L.lead).add(p.pos), this.to); const d = Math.hypot(this.to.x - this.from.x, this.to.z - this.from.z); this.apex = L.height * clamp(0.75 + d / 40, 0.75, 1.1); this.attacks.leap++; this.set('leapAir', L.air * clamp(0.86 + d / 60, 0.86, 1.12)); this.g.emit('leap', { pos: this.pos.clone() });
    const pd = Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z); if (pd < L.burstRadius) p.hurt(L.burst, 'burst', this.pos);
  }
  /** Where to land: short of the place it aims at, so that the paws come down there (clip: 1.0 to 1.3 hero heights short). The aim is where a running hero will be in a moment, or the spot he has just left with a dash. */
  _goal(at, out) {
    const f = this.from; out.set(at.x - f.x, 0, at.z - f.z); const d = out.length(); if (d > 0.01) out.multiplyScalar(Math.max(Math.min(d, 0.6), d - B.leap.stop) / d);
    return this._arena(out.add(f).setY(0));
  }
  /** Slam centre: where the front paws come down. */
  _paws(out = new V()) { return forwardOf(this.yaw, out).multiplyScalar(1.7 * K).add(this.pos).setY(0); }
  _land(p) {
    const L = B.leap; this.pos.copy(this.to).setY(0); const c = this._paws(_b), d = Math.min(Math.hypot(p.pos.x - c.x, p.pos.z - c.z), Math.hypot(p.pos.x - this.pos.x, p.pos.z - this.pos.z) + L.rear); let hit = false;   // the blow comes from the front paws, behind them it reaches less far
    if (d < L.outer && p.pos.y < 0.6) hit = p.hurt(d < L.inner ? L.hit : lerp(L.hit, L.edge, (d - L.inner) / (L.outer - L.inner)), 'slam', this.pos);
    if (this.rage && this.chain === 0 && !hit && this.r() < 0.45 && !this.chained) { this.chain = 1; this.chained = true; this.set('leapLand', 0.62); } else { this.chain = 0; this.chained = false; this.set('leapLand', hit ? 1.15 : L.land * (this.rage ? 0.86 : 1)); }
    this.g.emit('land', { pos: c.clone(), hit });
  }
  _breathe(dt, p, d, ready) {
    const F = B.fire, g = this.g, mouth = g.mouth(_a); this.front = Math.min(F.range, this.front + F.front * dt); const dx = p.pos.x - mouth.x, dz = p.pos.z - mouth.z, md = Math.hypot(dx, dz), to = Math.atan2(-dx, -dz);
    if (ready) this.fireYaw = wrapAngle(this.fireYaw + clamp(wrapAngle(to - this.fireYaw) * 6, -F.track, F.track) * dt); this.fireYaw = this.yaw + clamp(wrapAngle(this.fireYaw - this.yaw), -0.8, 0.8); this._turn(this.fireYaw, F.track, dt);
    const aimY = clamp(p.pos.y + 1.05 - mouth.y, -3.4 * K, 1), h = Math.max(4, md); this.fireDir.set(-Math.sin(this.fireYaw), aimY / h, -Math.cos(this.fireYaw)).normalize(); this.touch = null; this.tick += dt;
    const inFire = ready && md < this.front && Math.abs(wrapAngle(to - this.fireYaw)) < F.cone + Math.atan2(0.75, Math.max(md, 0.8));
    if (inFire && p.blocking && Math.abs(wrapAngle(yawTo(p.pos, mouth) - p.yaw)) < CFG.player.shield.arc) { this.touch = 'shield'; p.blocked = 0.2; p.absorb = Math.min(1, p.absorb + dt * 4.5); this.blockT += dt; p.cd.vortex = Math.max(0, p.cd.vortex - (CFG.player.vortex.blockRefund * dt) / F.blow); this.damage(F.reflect * dt, 'reflect'); if (this.tick >= TICK) { this.tick = 0; p.hurt(F.chip * TICK, 'chip', mouth); g.emit('shieldHit', { t: this.blockT }); } }
    else if (inFire) { this.touch = 'player'; if (this.tick >= TICK) { this.tick = 0; p.hurt(F.dps * TICK, 'fire', mouth); } } else if (this.tick > TICK) this.tick = TICK;
  }
  /** A bolt arrived. core = it was on line for the glowing chest core. */
  takeBolt(core, point) {
    if (!this.alive) return; const D = B.bolt, open = this.open, dmg = open ? (core ? D.core : D.body) : core ? D.armouredCore : D.armoured; const f = this.anim.flinch; f.t = 0; f.power = open ? 1 : 0.45; f.side = wrapAngle(yawTo(this.pos, this.g.player.pos) - this.yaw) > 0 ? 1 : -1; this.hits++;
    this.g.emit('boltHit', { point: point.clone(), core, open, dmg }); this.damage(dmg, 'bolt');
  }
  /** Lose life. Once the hero has fallen, bolts still in the air change nothing: a lost fight stays lost. */
  damage(n, source) {
    if (!this.alive || !this.g.player.alive) return; this.hp = Math.max(0, this.hp - n); if (this.hp <= 0) { const y = this.pos.y; this.set('dead'); this.pos.y = y; this.g.emit('bossDead', { pos: this.pos.clone(), source }); return; }
    if (source !== 'bolt') return; this.meter += n; if (this.meter > B.stagger.need && this.staggerRest <= 0 && !this.open && ['stalk', 'fireWind', 'leapWind'].includes(this.state)) { this.meter = 0; this.staggerRest = B.stagger.rest; this.set('stagger', B.stagger.time); this.g.emit('bossStagger', { pos: this.pos.clone() }); }
  }
  catchInVortex() { if (!this.alive) return; if (this.state === 'fire') this.g.emit('fireStop', {}); this.chain = 0; this.set('vortex', CFG.player.vortex.life); }
}
