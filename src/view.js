// Presentation: owns the models, animators, world and effects, and translates game events into sight, sound and HUD.
import * as THREE from 'three';
import { CFG } from './config.js';
import { HERO_RIG, HERO_SOCKETS, BOSS_RIG, BOSS_SOCKETS, buildRig, resetPose } from './actors/rigs.js';
import { clamp, damp, sat, smooth } from './lib/util.js';

const V = THREE.Vector3, _v = new V(), _w = new V(), K = CFG.boss.scale;

export class View {
  /** parts: { heroModel, heroAnim, cape, bossModel, bossAnim, world: [], floor, water, bolts, shield, fire, vortex, audio } */
  constructor(ctx, game, hud, make) {
    this.ctx = ctx; this.g = game; this.hud = hud; this.hero = buildRig(HERO_RIG, HERO_SOCKETS); this.boss = buildRig(BOSS_RIG, BOSS_SOCKETS); // the beast's rig, model and animation keep their own metres inside a scaled group
    const den = new THREE.Group(); den.scale.setScalar(K); den.add(this.boss.root); den.updateMatrixWorld(true); ctx.scene.add(this.hero.root, den); this.make = make; this.t = 0; this.pt = 0; this.hurt = 0; this.heat = this.dusk = 0; this.tint = 0; this.ground = 0; this.seen = {}; this.taught = {}; this.frame = {}; this.last = new V();
    const h = this.frame.hero = { pos: new V(), vel: new V(), yaw: 0, state: 'free', t: 0, palm: new V(), chest: new V(), soleL: new V(), soleR: new V(), dash: false, block: 0 }; const b = this.frame.boss = { pos: new V(), yaw: 0, state: 'idle', t: 0, dur: 1, mouth: new V(), core: new V(), head: new V(), back: new V(), glow: 0, u: 0 }; void h; void b; this.frame.fire = { on: false, dir: new V(0, 0, -1), front: 0, touch: null };
    game.on((n, d) => this.event(n, d));
  }
  async build(progress) {
    const p = await this.make(this.ctx, this.hero, this.boss, { heroStep: (side, pos, k) => this._heroStep(side, pos, k), bossStep: (id, pos, k) => this._bossStep(id, pos, k) }, progress); Object.assign(this, { p }); this.look0 = { ...this.ctx.look }; return this;
  }
  // --- sockets in world space (valid after animate)
  heroSocket(name, out) { const s = this.hero.sockets[name] || this.hero.bones[name]; if (!s || !this.p) return null; return out.setFromMatrixPosition(s.matrixWorld); }
  bossSocket(name, out) { const s = this.boss.sockets[name] || this.boss.bones[name]; if (!s || !this.p) return null; return out.setFromMatrixPosition(s.matrixWorld); }
  /** The beast's highest point on screen without its tail, as y in -1..1. Every bone of the trunk knows its outermost points in a few directions. */
  bossTop(cam) {
    if (!this.p) return null;
    if (!this.crown) {
      this.crown = []; const dirs = []; for (const a of [-1, -0.5, 0, 0.5, 1, 1.5]) for (const r of [-0.5, 0, 0.5]) dirs.push(new V(Math.sin(r), Math.cos(a) * Math.cos(r), -Math.sin(a) * Math.cos(r)));
      this.boss.root.traverse((m) => {
        if (!m.isSkinnedMesh) return; const { position: P, skinIndex: I, skinWeight: W } = m.geometry.attributes, S = m.skeleton, best = new Map();
        for (let i = 0; i < P.count; i += 3) {
          let k = 0, w = -1; for (let j = 0; j < 4; j++) { const x = W.getComponent(i, j); if (x > w) { w = x; k = I.getComponent(i, j); } } if (!/^(head|neck|chest|spine)/.test(S.bones[k].name)) continue;
          let e = best.get(k); if (!e) best.set(k, (e = dirs.map(() => [-1e9, 0]))); _v.fromBufferAttribute(P, i); for (let n = 0; n < dirs.length; n++) { const s = dirs[n].dot(_v); if (s > e[n][0]) { e[n][0] = s; e[n][1] = i; } }
        }
        for (const [k, e] of best) for (const i of new Set(e.map((q) => q[1]))) this.crown.push([S.bones[k], new V().fromBufferAttribute(P, i).applyMatrix4(m.bindMatrix).applyMatrix4(S.boneInverses[k])]);
      });
    }
    let top = null; for (const [bone, at] of this.crown) { _v.copy(at).applyMatrix4(bone.matrixWorld).project(cam); if (_v.z < 1 && (top === null || _v.y > top)) top = _v.y; } return top;
  }
  boltFx(b) { return this.p?.bolts?.bolt(b) || { kill() {} }; }

  reset() { resetPose(this.hero); resetPose(this.boss); this.hurt = 0; this.heat = this.dusk = 0; this.tint = 0; this.ctx.post.hurt = this.ctx.post.desaturate = 0; for (const k of ['heroAnim', 'cape', 'bossAnim', 'heroModel', 'bossModel', 'floor', 'water', 'bolts', 'shield', 'fire', 'vortex', 'audio']) this.p?.[k]?.reset?.(); if (this.p) { this.animate(1 / 60); this.p.cape?.reset?.(); } }

  /** Runs once per simulation step, so sockets are always in sync with the logic. */
  animate(h) {
    if (!this.p) return; const { player: p, boss: b } = this.g;
    // the hero steps up onto the raised slabs
    const up = this.p.floor?.heightAt?.(p.pos.x, p.pos.z) || 0; this.ground += (up - this.ground) * (1 - Math.exp(-16 * h)); this.hero.root.position.copy(p.pos); this.hero.root.position.y += this.ground; this.hero.root.rotation.y = p.yaw; this.boss.root.position.copy(b.pos).divideScalar(K); this.boss.root.rotation.y = b.yaw;
    p.anim.vel = p.vel; this.p.heroAnim.update(h, p.anim); this.p.bossAnim.update(h, b.anim); this.hero.root.updateMatrixWorld(true); this.boss.root.updateMatrixWorld(true);
  }
  _heroStep(side, pos, k = 1) { const p = this.g.player; if (this.g.phase !== 'play' || p.pos.y > 0.05) return; this.p.water?.step?.(pos, k); this.p.floor?.ripple?.(pos.x, pos.z, 0.5, 0.5 * k); this.p.audio?.play?.('step', { pos, gain: 0.55 * k }); }
  _bossStep(id, at, k = 1) { if (this.g.phase === 'menu') return; const pos = at.clone().multiplyScalar(K); this.p.water?.paw?.(pos, k); this.p.floor?.ripple?.(pos.x, pos.z, 1.2, k); this.p.audio?.play?.('paw', { pos, gain: 0.8 * k }); if (k > 0.8) this.g.cam.shake(0.05); }

  update(dt, real, phase) {
    if (!this.p) return; const { player: p, boss: b, cam } = this.g, P = this.p, ctx = this.ctx, F = this.frame; this.t += phase === 'pause' ? 0 : dt || (phase === 'menu' ? real : 0); const step = phase === 'menu' ? real : dt, t = this.t;
    if (phase === 'menu') { this.idleT = (this.idleT || 0) + real; p.anim.t += real; b.anim.t += real; this.animate(real); }
    const h = F.hero; h.pos.copy(p.pos); h.vel.copy(p.vel); h.yaw = p.yaw; h.state = p.state; h.t = p.t; h.dash = p.state === 'dash'; h.block = p.anim.block || 0; h.shotT = p.shotT; h.aimYaw = p.aim.yaw; h.aiming = p.firing; this.heroSocket('palmR', h.palm); this.heroSocket('chest', h.chest); this.heroSocket('soleL', h.soleL); this.heroSocket('soleR', h.soleR);
    const o = F.boss; o.pos.copy(b.pos); o.yaw = b.yaw; o.state = b.state; o.t = b.t; o.dur = b.dur; o.glow = b.glow; o.u = b.anim.u || 0; o.exposed = b.exposed; for (const k of ['mouth', 'core', 'head', 'back']) this.bossSocket(k, o[k]);
    const f = F.fire; f.on = b.state === 'fire'; f.dir.copy(b.fireDir); f.front = b.front; f.touch = f.on ? b.touch : null; f.t = b.t; F.camera = ctx.camera; F.time = t;
    P.heroModel?.update?.(step, t, h); P.cape?.update?.(step, t, h); P.bossModel?.update?.(step, t, b.anim); for (const w of P.world) w?.update?.(step, t, F); P.floor?.update?.(step, t, F); P.water?.update?.(step, t, F); P.bolts?.update?.(step, t, F); P.shield?.update?.(step, t, F); P.fire?.update?.(step, t, F); P.vortex?.update?.(step, t, F); P.audio?.update?.(real, F, this.g);
    if (b.state === 'leapWind' && b.dur - b.t < 0.5) this._teach('leap', 'It leaps! Dash aside: A or D + SPACE', 2);   // from this moment on a dash gets him away
    // screen-wide responses
    this.hurt = Math.max(0, this.hurt - real * 1.9); const low = p.alive ? sat((0.28 - p.hp / CFG.player.hp) / 0.28) : 1; ctx.post.hurt = clamp(this.hurt + low * (0.22 + 0.1 * Math.sin(t * 6)), 0, 0.9); ctx.post.desaturate = damp(ctx.post.desaturate, p.alive ? 0 : 0.55, 2, real);
    this.heat = damp(this.heat, f.on ? 1 : 0, f.on ? 1.6 : 2.6, step); this.dusk = damp(this.dusk, b.state === 'vortex' ? 1 : 0, b.state === 'vortex' ? 5 : 0.45, step); ctx.look.exposure = this.look0.exposure * (1 - 0.2 * this.heat) * (1 - 0.18 * this.dusk); if (this.p?.floor) this.p.floor.day = 1 - 0.85 * this.dusk; cam.rumble = Math.max(f.on ? 0.55 : 0, b.state === 'vortex' ? 0.6 : 0, b.state === 'fireWind' ? 0.25 * sat(b.t / b.dur) : 0);
    // the core's light hangs a little in front of the chest, so that it lights the jaw and forelegs instead of burning out the hide around it
    _v.set(-Math.sin(b.yaw), -0.15, -Math.cos(b.yaw)).multiplyScalar(1.15).add(o.core); ctx.lights.glow('core', _v, 0xff8a2a, 5 + 9 * b.glow, 9, 0.2); ctx.lights.glow('gauntlet', h.palm, 0x35d0ff, 2.2 + 5 * (p.shotT < 0.12 ? 1 - p.shotT / 0.12 : 0), 4.5, 0.1, { floor: 0.1 });
    _v.copy(p.pos).lerp(b.pos, 0.5); const span = Math.hypot(p.pos.x - b.pos.x, p.pos.z - b.pos.z) * 0.5 + 6.5; ctx.focusShadow(_v.setY(1), clamp(span, 9, 17));
  }

  /** A short tip, shown only the first time something happens in a session. */
  _teach(key, text, t) { if (this.g.phase !== 'play' || this.taught[key]) return; this.taught[key] = true; this.hud.hint(text, t); }

  event(n, d) {
    const { hud, g, p: P } = this, cam = g.cam; if (!P) return; const near = (pos, r) => 1 - smooth(r * 0.35, r, _w.copy(pos).sub(g.player.pos).length()), snd = (name, o) => P.audio?.play?.(name, o); P.audio?.event?.(n, d, this.frame, g);
    switch (n) {
      case 'dash': hud.ability(0); P.water?.dash?.(d); snd('dash', { pos: d.pos }); break;
      case 'dashEnd': P.water?.dashEnd?.(d); snd('slide', { pos: d.pos, gain: 0.6 }); break;
      case 'bolt': hud.ability(1, g.time - (this.seen.bolt ?? -9) > 0.8); this.seen.bolt = g.time; P.bolts?.muzzle?.(d.pos, d.dir); snd('bolt', { pos: d.pos }); break;
      case 'boltHit': hud.hitMark(d.core && d.open); P.bolts?.hit?.(d); snd(d.core && d.open ? 'hitCore' : 'hit', { pos: d.point }); if (d.open && d.core) cam.shake(0.06); break;
      case 'boltFloor': P.bolts?.floor?.(d); P.water?.splash?.(d.pos, 0.5); P.floor?.ripple?.(d.pos.x, d.pos.z, 0.8, 0.8); break;
      case 'boltStone': P.bolts?.hit?.({ point: d.pos, core: false, open: false }); snd('fizz', { pos: d.pos }); break;
      case 'shieldUp': hud.ability(2); P.shield?.up?.(); snd('shieldUp'); break;
      case 'shieldDown': P.shield?.down?.(d); snd(d.broken ? 'shieldBreak' : 'shieldDown'); if (d.broken) cam.shake(0.3); break;
      case 'shieldHit': P.shield?.hit?.(d.t); break;
      case 'vortexCast': hud.ability(3); P.vortex?.cast?.(d); P.water?.lift?.(d.pos); P.floor?.ripple?.(d.pos.x, d.pos.z, 1.2, 1); snd('vortexCast', { pos: d.pos }); cam.swingTo(0.62); break;
      case 'vortexOpen': P.vortex?.open?.(d); cam.shake(0.32); snd('vortex', { pos: d.pos }); break;
      case 'vortexEnd': P.vortex?.end?.(d); snd('vortexEnd', { pos: d.pos }); break;
      case 'bossDrop': P.water?.land?.({ pos: d.pos, k: 0.7 }); cam.shake(0.35 * near(d.pos, 24)); snd('land', { pos: d.pos, gain: 0.7 }); break;
      case 'heroLand': P.water?.splash?.(d.pos, 1.1); P.floor?.ripple?.(d.pos.x, d.pos.z, 1.8, 1.2); snd('heroLand', { pos: d.pos }); break;
      case 'leapWind': snd('growl', { pos: d.pos }); break;
      case 'leap': P.water?.takeoff?.(d); P.floor?.ripple?.(d.pos.x, d.pos.z, 3, 1.5); snd('roar', { pos: d.pos }); cam.shake(0.22 * near(d.pos, 22)); break;
      case 'land': P.water?.land?.({ pos: d.pos, k: 1 }); P.floor?.ripple?.(d.pos.x, d.pos.z, 7, 1.2); snd('land', { pos: d.pos }); if (!d.hit) this._teach('core', 'The core is exposed: strike with the LEFT MOUSE BUTTON', 2.2); cam.jolt(0.35 + 0.65 * near(d.pos, 20)); cam.shake(0.12 + 0.3 * near(d.pos, 16)); cam.swingTo(); break;
      case 'fireWind': snd('charge', { pos: d.pos }); this._teach('fire', 'Fire is coming: hold the RIGHT MOUSE BUTTON to shield', 2.4); break;
      case 'fireStart': P.fire?.start?.(); snd('fire'); cam.shake(0.18); break;
      case 'fireStop': P.fire?.stop?.(); snd('fireEnd'); break;
      case 'bossStagger': snd('stagger', { pos: d.pos }); cam.shake(0.2); break;
      case 'playerHit': if (d.kind === 'chip') { this.hurt = Math.max(this.hurt, 0.1); break; } this.hurt = Math.max(this.hurt, d.kind === 'fire' ? 0.42 : 0.75); if (d.kind === 'slam') { cam.shake(0.65); P.water?.splash?.(d.pos, 1.5); } snd(d.kind === 'fire' ? 'burn' : 'hurt', { pos: d.pos }); break;
      case 'playerDead': this.hurt = 0.9; snd('death', { pos: d.pos }); break;
      case 'bossDead': P.fire?.stop?.(); P.bossModel?.die?.(); cam.shake(0.8); snd('bossDead', { pos: d.pos }); break;
      case 'deny': hud.deny(d.i); snd('deny', { gain: d.i ? 1 : 0.45 }); break;
      case 'lock': hud.hint(d.on ? 'Locked on' : 'Free look', 1.1); break;
      case 'win': snd('win'); break; case 'lose': snd('lose'); break;
    }
  }
}
