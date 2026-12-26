// Everything the flooded floor does when somebody moves on it: footstep crowns, the wake of light behind a dash, the beast's landing and its fog.
// At most five draws in the view (spray, rings, three for the dash) and three in the mirror; nothing is drawn while the water is calm.
import * as THREE from 'three';
import { sat, smooth, rng } from '../lib/util.js';
import { CFG } from '../config.js';
import { Splash, sprayTexture } from './waterSplash.js';
import { splashAtlas } from './waterSprite.js';
import { Trail, wakeTexture } from './waterTrail.js';
import { Rings } from './waterRings.js';
import { Veil } from './waterVeil.js';

const V = THREE.Vector3, _v = new V(), _w = new V(), _f = new V(), TAU = Math.PI * 2, K = CFG.boss.scale; // K: size of the beast, its rig is built in its own metres

export async function createWaterFx(ctx, floor) {
  const R = ctx.renderer, spray = sprayTexture(R), wake = wakeTexture(R), splash = new Splash(ctx, { spray, atlas: splashAtlas(R) }), trail = new Trail(ctx, wake), rings = new Rings(ctx, spray, splash.uniforms), rnd = rng(77), veil = new Veil(ctx, spray, rnd, splash.uniforms.uCore);
  const hero = { pos: new V(), vel: new V(), yaw: 0 }, boss = { pos: new V(), yaw: 0 }, glowPos = new V(); let slide = 0, glow = 0, seen = false;
  const landing = { t: 99, k: 1, room: 3, pos: new V(), shift: new V(), pending: false }, drip = { t: 99, next: 0, i: 0, down: 0 }; // down: bits of the feet that have not left the water yet
  // fog of the landing: a rolling ring, the body of the cloud and a thin high plume
  const mist = (o) => ctx.mist.add({ density: 0, ...o }), fog = { ring: mist({ radius: 4, inner: 2, height: 1.4, color: 0xdadbea, noise: 1, priority: 3 }), body: mist({ radius: 4, height: 1.8, color: 0xd2d3e2, noise: 0.9, priority: 3 }), plume: mist({ radius: 3.5, height: 4.2, color: 0xc6c9da, noise: 1, priority: 2 }) };

  /** World position of a paw from the beast's position and yaw: fwd and right in metres of its rig. */
  const paw = (c, yaw, fwd, right, out) => { const s = Math.sin(yaw), k = Math.cos(yaw); fwd *= K; right *= K; return out.set(c.x - s * fwd + k * right, 0, c.z - k * fwd - s * right); };
  const FEET = [['soleFL', 1.75, -1.1], ['soleFR', 1.75, 1.1], ['soleBL', -2.3, -0.85], ['soleBR', -2.3, 0.85]]; let feet = null;
  /** Where a foot of the beast is (0, 1: forepaws left and right, 2, 3: hind feet): read from its rig in the scene, estimated from its position if there is none. */
  const foot = (i, out) => { feet ??= FEET.map((f) => ctx.scene.getObjectByName(f[0])); return feet[i] ? out.setFromMatrixPosition(feet[i].matrixWorld) : paw(boss.pos, boss.yaw, FEET[i][1], FEET[i][2], out).setY(boss.pos.y); };
  const awayYaw = (x, z) => Math.atan2(-x, -z), high = (p) => floor?.heightAt?.(p.x, p.z) || 0; // raised slabs

  const api = {
    /** A foot of the hero comes down (k 0.4 to 1.2): a crown on contact, then the kick-off throws water up and back. */
    step(pos, k = 1) {
      const sp = Math.hypot(hero.vel.x, hero.vel.z), run = sat(sp / 6), back = sp > 0.5 ? awayYaw(-hero.vel.x, -hero.vel.z) : rnd() * TAU, q = 0.55 + 0.45 * k;
      const y = high(pos); splash.emit({ x: pos.x, y, z: pos.z, size: 0.66 * q, up: 8.2 * q, out: 3.2 * q, drag: 8, life: 0.36, ring: 0.07, dir: back, cards: 3, puffs: 0, px: -hero.vel.x * 0.08, pz: -hero.vel.z * 0.08, amount: 0.8 });
      if (run > 0.2) splash.emit({ x: pos.x, y, z: pos.z, size: 0.95 * q, up: 11.6 * q, out: 3.6 * q, drag: 7.5, life: 0.5, ring: 0.09, dir: back, sector: 1.25, cards: 5, body: run, puffs: 0, amount: run, delay: 0.07, px: hero.vel.x * 0.05, pz: hero.vel.z * 0.05 });
      rings.emit({ x: pos.x, z: pos.z, r0: 0.1, r1: 0.7 * q, life: 0.6, strength: 0.16 * k, width: 0.045 });
    },
    /** A paw of the beast comes down while it walks: low and wide. */
    paw(pos, k = 1) {
      splash.emit({ x: pos.x, z: pos.z, size: 0.95 * k, up: 5.2 * k, out: 6.2 * k, drag: 6, life: 0.4, ring: 0.42, puffs: 0.5 }); rings.emit({ x: pos.x, z: pos.z, r0: 0.4, r1: 1.9 * k, life: 1.1, strength: 0.25 * k, width: 0.08 }); rings.emit({ x: pos.x, z: pos.z, r0: 0.4, r1: 1.2 * k, life: 0.8, strength: 0.5 * k, foam: 1, width: 0.16 });
    },
    splash(pos, size = 1) {
      const y = high(pos); splash.emit({ x: pos.x, y, z: pos.z, size: 0.75 * size, up: 8 * Math.sqrt(size), out: 4.8 * Math.sqrt(size), drag: 5.5, life: 0.46, ring: 0.1 * size, puffs: 0.4 }); if (size > 0.9) splash.emit({ x: pos.x, y, z: pos.z, size: 0.9 * size, up: 6 * Math.sqrt(size), out: 7 * Math.sqrt(size), drag: 6, life: 0.5, ring: 0.2 * size, puffs: 0.6, amount: 0.7, delay: 0.03 });
      rings.emit({ x: pos.x, z: pos.z, r0: 0.1, r1: 1.4 * size, life: 1.0, strength: 0.25, width: 0.06 });
    },
    dash({ pos, dir, yaw }) {
      trail.start(pos, dir); slide = 0; glow = 1; const back = dir ? awayYaw(-dir.x, -dir.z) : yaw + Math.PI, dx = dir ? dir.x : -Math.sin(yaw), dz = dir ? dir.z : -Math.cos(yaw);
      const y = high(pos); for (const s of [-1, 1]) splash.emit({ x: pos.x - dz * 0.22 * s - dx * 0.2, y, z: pos.z + dx * 0.22 * s - dz * 0.2, size: 0.85, up: 8.2, out: 7.5, drag: 6, life: 0.44, ring: 0.1, dir: back + 0.35 * s, sector: 0.95, puffs: 0.5 });
      splash.emit({ x: pos.x, y, z: pos.z, size: 0.8, up: 9, out: 7, drag: 9, life: 0.24, ring: 0.2, dir: back, sector: 1.6, cards: 4, puffs: 0, cyan: 1, amount: 0.75 }); rings.emit({ x: pos.x, z: pos.z, r0: 0.2, r1: 1.8, life: 0.8, strength: 0.3, width: 0.08, cyan: 0.5 });
    },
    dashEnd({ pos }) {
      trail.stop(); const sp = Math.hypot(hero.vel.x, hero.vel.z) || 1, d = Math.atan2(-hero.vel.x, -hero.vel.z); splash.emit({ x: pos.x + (hero.vel.x / sp) * 0.3, y: high(pos), z: pos.z + (hero.vel.z / sp) * 0.3, size: 0.75, up: 8.5, out: 6.5, drag: 8, life: 0.42, ring: 0.1, dir: d, sector: 1.2, cards: 3, puffs: 0, amount: 0.9 });
    },
    lift(pos) { splash.emit({ x: pos.x, y: high(pos), z: pos.z, size: 0.5, up: 4.6, out: 2.2, drag: 5, life: 0.4, ring: 0.14, cards: 2, body: 0.6, puffs: 0, amount: 0.25 }); for (let i = 0; i < 3; i++) rings.emit({ x: pos.x, z: pos.z, r0: 0.08, r1: 0.95, life: 1.0, strength: 0.34 - i * 0.07, width: 0.045, delay: 0.12 + i * 0.17 }); },
    takeoff() {
      drip.t = 0; drip.next = 0; drip.down = 15; // every foot throws its water up when it lets go, the hind feet last
    },
    land({ pos, k = 1 }) { landing.pos.copy(pos).setY(0); landing.k = k; landing.pending = true; },

    update(dt, t, frame) {
      const h = frame?.hero, b = frame?.boss; if (h) { hero.pos.copy(h.pos); hero.vel.copy(h.vel); hero.yaw = h.yaw; seen = true; } if (b) { boss.pos.copy(b.pos); boss.yaw = b.yaw; }
      if (landing.pending) { landing.pending = false; land(); }
      if (b?.core) splash.uniforms.uCore.value.set(b.core.x, b.core.y, b.core.z, 0.55 + 0.6 * (b.glow || 0));
      // --- dash
      if (trail.on) { if (h) trail.follow(h.pos); if (trail.age > 0.05 && h && !h.dash) trail.stop(); slide -= dt; const sp = Math.hypot(hero.vel.x, hero.vel.z); if (slide <= 0 && sp > 1.5) { slide = 0.035; const d = awayYaw(-hero.vel.x, -hero.vel.z), s = rnd() < 0.5 ? -1 : 1, f = 0.6 + 0.4 * sat(sp / 20); splash.emit({ x: hero.pos.x - (hero.vel.x / sp) * 0.5 + (hero.vel.z / sp) * 0.3 * s, y: high(hero.pos), z: hero.pos.z - (hero.vel.z / sp) * 0.5 - (hero.vel.x / sp) * 0.3 * s, size: 0.5, up: 5.5 * f * (0.6 + 0.6 * rnd()), out: 6 * f, drag: 9, life: 0.36, ring: 0.06, dir: d + 0.6 * s, sector: 0.7, cards: 1, body: 0.75, puffs: 0, amount: 0.6, cyan: 0.3, px: hero.vel.x * 0.06, pz: hero.vel.z * 0.06 }); } }
      splash.update(dt); rings.update(dt); trail.update(dt); veil.update(dt); glow = trail.on ? 1 : Math.max(0, glow - dt * 2.6);
      if (glow > 0.01 && seen) { // the wake shines on him from below, on the side that is seen; the lamp sits under the surface, because above it the wet floor would show its mirror image as a white spot
        _w.copy(trail.tail).sub(trail.head); const l = _w.length() || 1e-3; glowPos.copy(trail.head).addScaledVector(_w, Math.min(0.4, l * 0.3) / l); _w.copy(ctx.uniforms.uCamPos.value).sub(trail.head).setY(0).normalize(); glowPos.addScaledVector(_w, 0.6).setY(-0.12);
        ctx.lights.glow('dash', glowPos, 0x2fb4ff, 14 * glow * glow * (0.35 + 0.65 * sat(l / 1.5)), 6, 0.6, { hero: 0.12 });
      }
      // --- water running off the beast in the air
      if (drip.t < 0.9) {
        drip.t += dt; for (let i = 0; i < 4; i++) if (drip.down & (1 << i)) { foot(i, _v); if (_v.y < 0.14 && drip.t < 0.6) continue; drip.down &= ~(1 << i); peel(i, _v); }
        if ((drip.next -= dt) <= 0 && dt > 0) { drip.next = 0.028; foot(drip.i = (drip.i + 1) % 4, _v); if (_v.y > 0.3) splash.emit({ x: _v.x, y: _v.y + 0.12, z: _v.z, size: 3.4, up: 0.9, out: 0.8, drag: 1.2, life: 0.55, ring: 0.2, puffs: 0, cards: 0, amount: 0.3 * (1 - drip.t) }); }
      }
      // --- fog
      const L = landing; if (L.t < 3) {
        L.t += dt; const T = L.t, k = L.k, up = smooth(0.16, 0.55, T), out = 1 - smooth(0.95, 1.9, T), reach = (3.0 * (1 - Math.exp(-T * 12)) + 3.6 * Math.min(T, 0.95) + 0.5 * Math.max(0, T - 0.95)) * (0.55 + 0.45 * k); for (const n in fog) fog[n].position.copy(L.pos).addScaledVector(L.shift, Math.min(reach * 0.9, Math.max(3.2 * k * smooth(0, 0.7, T), reach - L.room)));
        const g = fog.ring; g.radius = reach; g.inner = Math.max(0, reach - 3.4); g.height = 1.35 - 0.5 * smooth(0.5, 1.3, T); g.density = 0.6 * up * out * k; const c = fog.body; c.radius = Math.max(1, reach - 1.2); c.height = 1.7 - 0.7 * smooth(0.5, 1.4, T); c.density = 0.32 * up * out * k; const p = fog.plume; p.radius = 2.8 + 1.6 * sat(T); p.height = 4.2; p.density = 0.17 * smooth(0.14, 0.4, T) * (1 - smooth(0.55, 1.4, T)) * k;
        if (T >= 3) for (const n in fog) fog[n].density = 0;
      }
    },
    reset() { splash.clear(); rings.clear(); veil.clear(); trail.clear(); landing.t = 99; landing.pending = false; drip.t = 99; drip.down = 0; glow = 0; for (const n in fog) fog[n].density = 0; },
    parts: { splash, trail, rings, fog },
  };

  /** The water a foot pulls up when it leaves the floor. */
  function peel(i, p) {
    const f = i < 2; splash.emit({ x: p.x, z: p.z, size: f ? 1.0 : 1.3, up: f ? 7 : 11, out: f ? 3.6 : 5, drag: 5.5, life: 0.5, ring: 0.36, cards: f ? 4 : 6, puffs: 0.3 }); if (!f) rings.emit({ x: p.x, z: p.z, r0: 0.4, r1: 2.6, life: 1.1, strength: 0.42, foam: 1, width: 0.25 });
  }

  /** The big moment. Runs in the first update after the event, when the beast's final yaw is known. */
  function land() {
    const k = landing.k, c = landing.pos, y = boss.yaw, front = _f.copy(c); landing.t = 0;
    // the event gives the middle of the forepaws for a leap, but the body's position when it drops out of the vortex
    const atBody = Math.hypot(c.x - boss.pos.x, c.z - boss.pos.z) < 0.9; if (atBody) paw(c, y, 1.7, 0, front); c.copy(front);
    // the cloud spreads to the sides and to the back of the beast, but leaves the hero in front of it free
    const sh = landing.shift.copy(front).sub(hero.pos).setY(0); if (!seen || sh.lengthSq() < 0.01) sh.set(Math.sin(y), 0, Math.cos(y)); const room = landing.room = Math.max(1.4, sh.length() - 1.6); sh.normalize(); const open = Math.atan2(sh.x, sh.z); veil.burst(front, k, open); // room: metres the cloud may come towards him
    for (const s of [-1, 1]) {
      foot(s < 0 ? 0 : 1, _v); if (_v.y > 1 || Math.hypot(_v.x - front.x, _v.z - front.z) > 3.6) paw(front, y, 0.05, 1.12 * s, _v); const outw = awayYaw(_v.x - front.x, _v.z - front.z); // yaw pointing away from the body on this side
      splash.emit({ x: _v.x, z: _v.z, size: 1.4 * k, up: 34 * k, out: 9 * k, drag: 13, life: 0.72, ring: 0.45, cards: 3, fine: true, puffs: 0, amount: 0.35 });
      for (const [a, u, o, dl, f] of [[0, 20, 28, 0, 0], [0, 33, 17, 0.01, 0.6], [0.95 * s, 31, 17, 0.01, 0.6], [-1.0 * s, 31, 15, 0.015, 0.6]]) splash.emit({ x: _v.x, z: _v.z, size: 1.7 * k, up: u * k, out: o * k, drag: 13, life: 0.85, ring: 0.5, dir: outw + a, sector: 0.55, cards: 2, fine: true, puffs: f, amount: 0.3, delay: dl });
      paw(front, y, -4.0, 0.85 * s, _w); splash.emit({ x: _w.x, z: _w.z, size: 1.3 * k, up: 13 * k, out: 9 * k, drag: 7.5, life: 0.55, ring: 0.4, cards: 3, fine: true, puffs: 0.6, amount: 0.5, delay: 0.05 });
    }
    // the wall closes round the forepaws and runs outwards; on the hero's side it stays low, so that the glowing core is seen over it
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + rnd() * 0.4, r = 1.9 + rnd() * 0.6, c = Math.max(0, Math.cos(a - open)); splash.emit({ x: front.x - Math.sin(a) * r, z: front.z - Math.cos(a) * r, size: 1.8 * k, up: (25 + 9 * rnd()) * k * (1 - 0.5 * c), out: 10 * k * (1 - 0.6 * c), drag: 9.5, life: 0.85, ring: 0.5, dir: a, sector: 0.6, cards: 2, body: 1 - 0.5 * c * c, fine: true, puffs: 0.75, amount: 0.3, delay: 0.05 + 0.07 * rnd() }); }
    for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + 0.3 * rnd(), c = smooth(0, 0.8, Math.cos(a - open)), r = 7.4 * k * (1 - c) + Math.min(7.4 * k, room) * c, r0 = Math.min(1.8, r * 0.4); splash.emit({ x: front.x, z: front.z, size: (4.2 - 1.6 * c) * k, up: 9, out: (r - r0) * 3.2, drag: 3, life: 0.8, ring: r0, dir: a, sector: 0.4, cards: 0, amount: 0, puffs: 0.62, delay: 0.1 + 0.05 * rnd() }); }
    for (let i = 0; i < 4; i++) splash.emit({ x: front.x + sh.x, z: front.z + sh.z, size: 5.5 * k, up: 8, out: 3.6 * k, drag: 1.2, life: 1.1, ring: 1.5 + i * 0.9, dir: i * 1.3, cards: 0, amount: 0, puffs: 0.34, delay: 0.3 + 0.08 * i }); // slow wisps that stay behind
    for (let i = 0; i < 5; i++) splash.emit({ x: front.x + sh.x * (0.4 + 0.7 * i) * k, z: front.z + sh.z * (0.4 + 0.7 * i) * k, size: 3.4, up: (24 + 5 * rnd()) * k, out: 9 * k, drag: 2.6, life: 0.8, ring: 1.5 * k, cards: 0, puffs: 0, amount: 1, delay: 0.02 * i }); // fine drops thrown up past its back
    rings.emit({ x: front.x, z: front.z, r0: 0.5, r1: 7 * k, life: 1.6, strength: 0.28, width: 0.16, curve: 1.4, delay: 0.05 });
  }
  return api;
}
