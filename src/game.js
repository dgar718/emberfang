// Ties logic, camera, HUD and presentation together and owns the match: start, pause, win, lose, restart.
import * as THREE from 'three';
import { CFG } from './config.js';
import { Player } from './player.js';
import { Boss } from './boss.js';
import { CameraRig } from './core/camera.js';
import { BOSS_HULL } from './actors/rigs.js';
import { clamp, damp, yawTo } from './lib/util.js';

const V = THREE.Vector3, _a = new V(), _b = new V(), _c = new V(), K = CFG.boss.scale;

export class Game {
  constructor(ctx, input, hud) {
    this.ctx = ctx; this.input = input; this.hud = hud; this.view = null; this.listeners = []; this.events = []; this.bolts = []; this.phase = 'menu'; this.time = 0; this.clock = 0; this.scale = 1; this.stop = 0; this.wake = 9; this.tick = 0; this.slow = 0; this.endT = 0;
    this.cam = new CameraRig(ctx.camera); this.player = new Player(this); this.boss = new Boss(this); this.reset();
  }
  // --- positions supplied by the animated models, with plain fallbacks
  palm(out) { return this.view?.heroSocket('palmR', out) || out.set(Math.cos(this.player.yaw) * 0.35, 1.45, -Math.sin(this.player.yaw) * 0.35).add(this.player.pos); }
  bossSocket(name, out) { return this.view?.bossSocket(name, out) || null; }
  mouth(out) { return this.bossSocket('mouth', out) || out.set(-Math.sin(this.boss.yaw) * 3.9 * K, 2.6 * K, -Math.cos(this.boss.yaw) * 3.9 * K).add(this.boss.pos); }

  on(fn) { this.listeners.push(fn); }
  emit(name, data = {}) { this.events.push({ t: +this.time.toFixed(3), name, ...(data.amount !== undefined ? { amount: +data.amount.toFixed(2), kind: data.kind } : {}), ...(data.dmg !== undefined ? { dmg: data.dmg, core: data.core, open: data.open } : {}) }); if (this.events.length > 600) this.events.splice(0, 200); this._rules(name, data); for (const f of this.listeners) f(name, data); }

  reset() {
    this.time = 0; this.scale = 1; this.stop = 0; this.slow = 0; this.endT = 0; this.barAt = null; for (const b of this.bolts) b.fx?.kill?.(); this.bolts.length = 0; this.events.length = 0; this.player.reset(); this.boss.reset(); this.cam.reset(yawTo(this.player.pos, this.boss.pos) + this._openingTurn(), this.player.pos); this.input.flush(); this.hud.reset(); this.view?.reset?.(); this.emit('reset');
  }
  _openingTurn() { return -yawTo(this.player.pos, this.boss.pos); } // the opening shot looks straight down -Z, like the first frame of the clip
  start() { if (this.phase === 'menu' || this.phase === 'win' || this.phase === 'lose') { if (this.phase !== 'menu' || this.time > 0) this.reset(); } this.phase = 'play'; this.input.enabled = true; this.input.flush(); this.hud.screen(null); this.hud.live(true); this.emit('start'); }
  pause() { if (this.phase !== 'play') return; this.phase = 'pause'; this.input.enabled = false; this.input.flush(); this.hud.screen('pause'); this.emit('pause'); }
  resume() { if (this.phase !== 'pause') return; this.phase = 'play'; this.input.enabled = true; this.input.flush(); this.hud.screen(null); this.emit('resume'); }
  restart() { this.reset(); this.phase = 'play'; this.input.enabled = true; this.hud.screen(null); this.hud.live(true); this.emit('start'); }

  /** The beast's outline in world space, refreshed once per simulation step. */
  _outline() {
    if (this.hullT === this.time && this.hull) return this.hull; this.hullT = this.time; this.hull ||= BOSS_HULL.map(() => ({ a: new V(), b: new V(), ra: 0, rb: 0 }));
    for (let i = 0; i < BOSS_HULL.length; i++) { const [from, to, ra, rb] = BOSS_HULL[i], h = this.hull[i]; if (!this.bossSocket(from, h.a) || !this.bossSocket(to, h.b)) return (this.hull = null); h.ra = ra * K; h.rb = rb * K; } return this.hull;
  }
  /** What a ray meets on the beast: { t, part, u, gap }. gap <= 0 is a hit after t metres, otherwise the angle by which the nearest part is missed. */
  probe(o, d, len, thick = 0, from = 0) {
    const hull = this.boss.gone ? null : this._outline(); let best = null; if (!hull) return null;
    for (let i = 0; i < hull.length; i++) {
      // closest points of the ray and the axis of this part
      const h = hull[i], ex = h.b.x - h.a.x, ey = h.b.y - h.a.y, ez = h.b.z - h.a.z, wx = o.x - h.a.x, wy = o.y - h.a.y, wz = o.z - h.a.z, e = ex * ex + ey * ey + ez * ez, q = ex * d.x + ey * d.y + ez * d.z, f = wx * d.x + wy * d.y + wz * d.z, g = wx * ex + wy * ey + wz * ez, den = e - q * q;
      let u = den > 1e-6 ? clamp((g - q * f) / den, 0, 1) : 0, t = clamp(u * q - f, from, len); u = clamp((g + t * q) / e, 0, 1); t = clamp(u * q - f, from, len);
      const dx = wx + d.x * t - ex * u, dy = wy + d.y * t - ey * u, dz = wz + d.z * t - ez * u, off = Math.hypot(dx, dy, dz), rad = h.ra + (h.rb - h.ra) * u + thick;
      if (off <= rad) { const hit = Math.max(0, t - Math.sqrt(rad * rad - off * off)); if (!best || best.gap > 0 || hit < best.t) best = { t: hit, part: i, u, gap: 0 }; } else { const gap = Math.atan2(off - rad, Math.max(t, 0.5)); if (!best || best.gap > gap) best = { t, part: i, u, gap }; }
    }
    return best;
  }
  /** A fixed spot on the beast, wherever the pose has carried it. */
  spot(part, u, out) { const h = this._outline()?.[part]; return h ? out.lerpVectors(h.a, h.b, u) : out.copy(this.boss.bodyPos); }

  /** target: null for a free shot, { core: true } or { part, u } for a shot that was on line for the beast and follows that spot. */
  spawnBolt(pos, dir, target) { const b = { pos, dir, vel: dir.clone().multiplyScalar(CFG.player.bolt.speed), age: 0, target, travelled: 0 }; b.fx = this.view?.boltFx?.(b); this.bolts.push(b); }
  _bolts(dt) {
    const B = this.boss; for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i], core = b.target?.core, step = CFG.player.bolt.speed * dt; b.age += dt; let hit = null; const live = B.alive && !B.gone;
      if (live && b.target) { const goal = core ? B.corePos : this.spot(b.target.part, b.target.u, _b); _a.copy(goal).sub(b.pos); const l = _a.length(); if (l > 0.01) b.dir.lerp(_a.divideScalar(l), 1 - Math.exp(-14 * dt)).normalize(); if (core && l < step + 0.35 * K) hit = B.corePos; else if (!core && l > (b.near = Math.min(b.near ?? 1e9, l)) + 0.5) b.target = null; } // slipped past a moving limb: it flies on straight
      // a shot at the core flies past chin and paws and always reaches it; every other shot stops at the first part in its way
      if (live && !hit && !core) { const q = this.probe(b.pos, b.dir, step, 0.08); if (q && q.gap <= 0) hit = _c.copy(b.pos).addScaledVector(b.dir, q.t); }
      if (hit) { const gem = core || (hit.distanceTo(B.corePos) < 0.62 * K && B.coreVisibleFrom(b.pos)); B.takeBolt(gem, gem ? B.corePos : hit); b.fx?.kill?.(true); this.bolts.splice(i, 1); continue; }
      const stone = this._stone(b.pos, b.dir, step); if (stone) { this.emit('boltStone', { pos: stone, dir: b.dir.clone() }); b.fx?.kill?.(true); this.bolts.splice(i, 1); continue; }
      b.pos.addScaledVector(b.dir, step); b.travelled += step; if (b.pos.y < 0.05 || b.travelled > CFG.player.bolt.range) { if (b.pos.y < 0.05) this.emit('boltFloor', { pos: b.pos.clone().setY(0) }); b.fx?.kill?.(false); this.bolts.splice(i, 1); }
    }
  }
  /** Where a bolt meets pillars, blocks, the tree or the cliff during this step, or null. */
  _stone(p, d, step) {
    const m = this.cam.solid; if (Math.hypot(p.x + d.x * step, p.z + d.z * step) < 14) return null;
    for (let t = 0; t < step + 0.08; t += 0.08) if (m.height(p.x + d.x * t, p.z + d.z * t, m.raw) > p.y + d.y * t) return p.clone().addScaledVector(d, Math.max(0, t - 0.08)); return null;
  }
  /** Rules that belong to the match rather than to one fighter: hit-stop, slow motion, end of the fight. */
  _rules(name, d) {
    if (name === 'boltHit' && d.core && d.open) { this.stop = Math.max(this.stop, 0.035); this.wake = 22; } else if (name === 'playerHit' && d.kind === 'slam') { this.stop = Math.max(this.stop, 0.09); this.wake = 9; }
    if (name === 'bossDead') { this.slow = 1.1; this.endT = 3.4; this.player.inv = 99; } if (name === 'playerDead') { this.slow = 0.8; this.endT = 2.4; }
  }
  _finish() { this.endedAt = this.clock; const won = !this.boss.alive; this.phase = won ? 'win' : 'lose'; this.input.enabled = false; this.input.flush(); const m = Math.floor(this.time / 60), s = Math.floor(this.time % 60); this.hud.screen(won ? 'win' : 'lose', { line: won ? `Time ${m}:${String(s).padStart(2, '0')}. Life left ${Math.round(this.player.hp)}%.` : `The beast had ${Math.max(1, Math.round(this.boss.hp))}% left.` }); this.emit(won ? 'win' : 'lose'); }

  /** One rendered frame of simulation. raw = real seconds since the last frame. */
  frame(raw) {
    const real = Math.min(raw, 0.1); this.clock += real; this.input.tick(this.clock); const look = this.input.look(); let dt = 0;
    if (this.phase === 'play' || this.phase === 'win' || this.phase === 'lose') {
      if (this.stop > 0) { this.stop -= real; this.scale = 0.06; } else if (this.slow > 0) { this.slow -= real; this.scale = damp(this.scale, 0.3, 14, real); } else this.scale = damp(this.scale, 1, this.wake, real); if (this.scale > 0.995) this.scale = 1; dt = real * this.scale; const n = Math.max(1, Math.ceil(dt / 0.0171)), h = dt / n; this.tick = this.slow > 0 ? 0 : real / n;
      for (let i = 0; i < n; i++) this._sim(h);
      if (this.phase === 'play' && this.input.take('lock')) { this.cam.locked = !this.cam.locked; this.emit('lock', { on: this.cam.locked }); }
      if (this.endT > 0 && this.phase === 'play' && (this.endT -= real) <= 0) this._finish();
    }
    this.cam.update(real, this.player, this.boss, this.phase === 'play' ? look : [0, 0], dt); this.view?.update(dt, real, this.phase); this._hud(real); return dt;
  }
  _sim(h) { this.time += h; const inp = this.phase === 'play' && this.player.alive && this.boss.alive ? this.input : IDLE; 
    // while the camera turns by itself the hero keeps his course, until other movement keys are pressed
    const m = inp.move(), key = Math.round(m.x * 8) * 32 + Math.round(m.z * 8); if (key !== this.moveKey) { this.moveKey = key; this.cam.steer = 0; }
    this.player.update(h, inp, this.cam.yaw + this.cam.steer); this.boss.update(h); this.view?.animate(h); this.hullT = -1; this._bolts(h); if (!this.boss.alive && this.player.state === 'free' && this.boss.t > 1.2) this.player.set('win'); }
  _hud(dt) {
    const h = this.hud, p = this.player, b = this.boss, D = CFG.player; h.setPlayer(p.hp / D.hp); h.setBoss(b.hp / CFG.boss.hp); h.cooldown(0, p.state === 'dash' ? 0 : p.cd.dash / D.dash.cooldown); h.cooldown(2, p.guardBroken > 0 ? p.guardBroken / D.shield.broken : Math.max(0, 1 - p.guard * 2)); h.cooldown(3, p.cd.vortex / D.vortex.cooldown); h.aim(p.aim.hot, this.cam.locked);
    // the bar floats a little above the beast's highest point on screen, as in the reference. It leaves the frame with the head and keeps its height while the funnel hides the beast
    const cam = this.ctx.camera, H = innerHeight, u = h.unit(), top = this.bossSocket('back', _a) || _a.copy(b.pos).setY(b.pos.y + 3.5 * K); top.sub(b.pos); if (!this.barAt) { this.barAt = top.clone(); this.barRate = 30; this.barRise = null; }
    this.barRate = b.state === 'vortex' ? 0 : damp(this.barRate, 30, 2.5, dt); this.barAt.lerp(top, 1 - Math.exp(-this.barRate * dt)); _b.copy(this.barAt).add(b.pos).project(cam); let y = (-_b.y * 0.5 + 0.5) * H;
    const c = this.view?.bossTop(cam) ?? null, rise = c === null ? 40 * u : y - (-c * 0.5 + 0.5) * H; this.barRise = this.barRise === null ? rise : damp(this.barRise, rise, this.barRate, dt); y -= this.barRise + 12 * u;
    const hd = this.bossSocket('head', _c); if (hd && hd.project(cam).z < 1) y = Math.max(y, Math.min(14 * u, (-hd.y * 0.5 + 0.5) * H - 36 * u));   // reared up close to him: held at the edge while the head is in view
    h.placeBoss((_b.x * 0.5 + 0.5) * innerWidth, y, _b.z < 1 && Math.abs(_b.x) < 1.3 && Math.abs(y / H - 0.5) < 0.65 && !b.gone && (b.alive || b.t < 1.2)); h.update(dt);
  }
  /** Plain snapshot for tests. */
  state() { const p = this.player, b = this.boss, r = (v) => +v.toFixed(3); return { phase: this.phase, time: r(this.time), player: { hp: r(p.hp), state: p.state, t: r(p.t), pos: p.pos.toArray().map(r), yaw: r(p.yaw), speed: r(p.speed), cd: { dash: r(p.cd.dash), vortex: r(p.cd.vortex) }, guard: r(p.guard), inv: r(p.inv), aimHot: p.aim.hot, aimCore: p.aim.core }, boss: { hp: r(b.hp), state: b.state, t: r(b.t), dur: r(b.dur), pos: b.pos.toArray().map(r), yaw: r(b.yaw), exposed: r(b.exposed), attacks: { ...b.attacks } }, cam: { yaw: r(this.cam.yaw), pitch: r(this.cam.pitch), locked: this.cam.locked, pos: this.ctx.camera.position.toArray().map(r) }, bolts: this.bolts.length, dist: r(p.pos.distanceTo(b.pos)) }; }
}
const IDLE = { move: () => ({ x: 0, z: 0 }), down: () => false, peek: () => false, take: () => false, age: () => -1, wait() {}, keep() {}, clear() {} };
