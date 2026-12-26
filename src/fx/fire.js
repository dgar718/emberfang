// The beast's fire breath: wind-up glow, jet, burning floor, embers, smoke, shimmer and light.
// createFire(ctx, floor) -> { start(), stop(), update(dt, t, frame), reset() }
import * as THREE from 'three';
import { clamp, damp, lerp, sat, smooth } from '../lib/util.js';
import { bakeFireTile } from './fireTile.js';
import { FireVolume, RAMP } from './fireVolume.js';
import { FireCards } from './fireCards.js';
import { Particles } from './particles.js';

const V = THREE.Vector3, UP = new V(0, 1, 0), rnd = (a, b) => a + (b - a) * Math.random();
// embers: a hot point with a short tail that flickers and dies red
const EMBER = `vec4 shade(vec2 p, float k, float seed, vec4 c){ float d = max(0.0, 1.0 - dot(p, p)); float f = 0.55 + 0.45*sin(uTime*(17.0 + seed*23.0) + seed*40.0); return vec4(mix(c.rgb, c.rgb*vec3(0.8, 0.3, 0.12), k), c.a*d*d*f*smoothstep(0.0, 0.06, k)*(1.0 - k*k)); }`;

export async function createFire(ctx) {
  const tile = bakeFireTile(ctx.renderer), vol = new FireVolume(ctx, tile), cards = new FireCards(ctx, tile, RAMP), u = vol.u;
  const embers = new Particles(ctx, { max: 420, add: 1, soft: 0.1, floor: 0.03, order: -9, shade: EMBER });
  const foot = new V(), flat = new V(0, 0, 1), tmp = new V();                       // where the jet meets the floor, its direction over the floor
  let on = false, age = 0, off = 9, hitT = -1;                                      // burning, seconds since start / stop, when the jet touched the floor
  let clock = 0, burn = 0, haze = 0, shield = 0, stopAt = 99, reachHero = 19;       // burn: strength of the floor fire; haze: amount of smoke
  let tearT = 0, turn = 1, emb = 0;

  const E = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 1, size: 0.01, size2: 0.005, gravity: -0.35, drag: 0.9, stretch: 0.02, color: 0xffa24a, gain: 8 };
  const ember = (x, y, z, vx, vy, vz, life, size, rise) => { E.x = x; E.y = y; E.z = z; E.vx = vx; E.vy = vy; E.vz = vz; E.life = life; E.size = size; E.gravity = -rise; E.gain = rnd(5, 13); embers.emit(E); };
  /** A flame that tears off the rolling fire at the jet's foot and drifts up and away. s = -1 or 1: which side. */
  const tear = (s) => {
    const a = rnd(-1.2, 1.6), o = rnd(1.6, 3.0) * s, v = rnd(1.8, 3.2) * s, w = rnd(0, 1.0), sd = u.uSide.value;
    cards.emit(foot.x + flat.x * a + sd.x * o, rnd(0.5, 0.9), foot.z + flat.z * a + sd.z * o, sd.x * v + flat.x * w, rnd(0.9, 1.7), sd.z * v + flat.z * w, rnd(0.6, 0.95), rnd(0.4, 0.55), rnd(0.8, 1.05), rnd(0.06, 0.16), rnd(1.05, 1.25));
  };

  const api = {
    vol, cards, embers,
    /** For tests: hide everything until the next update. */
    hide(h) { vol.visible = cards.mesh.visible = embers.mesh.visible = !h; },
    start() { on = true; age = 0; off = 0; hitT = -1; shield = 0; burn = 0; stopAt = 99; },
    stop() { if (on) { on = false; off = 0; } },
    reset() { on = false; age = 0; off = 9; hitT = -1; shield = 0; burn = 0; haze = 0; vol.visible = embers.mesh.visible = false; cards.clear(); embers.clear(); },

    update(dt, t, f) {
      const { fire, boss, hero } = f;
      if (on && !fire.on && age > 0.1) api.stop();
      clock += dt; if (on) age += dt; else off += dt;
      cards.update(on ? dt : dt * 2.6); embers.update(dt);   // torn flames burn out quickly once the breath has stopped
      embers.mesh.visible = embers.geometry.instanceCount > 0;
      const wind = boss.state === 'fireWind' ? sat(boss.t / boss.dur) : 0;
      haze = on ? damp(haze, 1, 4, dt) : Math.max(0, damp(haze, 0, 1.5, dt) - dt * 0.1);
      const live = on || off < 0.6 || haze > 0 || wind > 0; vol.visible = live;
      if (!live) { clock %= 64; return; }

      // --- the jet: direction, how far it reaches, where it meets the floor
      if (on) {
        flat.set(fire.dir.x, 0, fire.dir.z).normalize(); u.uDir.value.copy(flat); u.uSide.value.crossVectors(flat, UP);
        tmp.copy(hero.pos).sub(boss.mouth).setY(0); const far = Math.max(2.5, tmp.dot(flat)), aimed = Math.abs(tmp.dot(u.uSide.value)) < 1.6, bend = Math.min(5, far * 0.8), reach = bend * 0.9; reachHero = far - 0.5;
        // it breaks up where it hits somebody (already on the way there), so the view from behind the hero stays open; a miss runs on
        stopAt = fire.touch || aimed ? damp(Math.min(stopAt, far + 1.5), far + (fire.touch === 'shield' ? -0.75 : fire.touch ? 0.6 : 1.5), 16, dt) : damp(stopAt, 99, 5, dt);
        u.uFlow.value.x = bend; u.uFlow.value.y = stopAt;
        u.uJet.value.w = clamp(boss.mouth.y + fire.dir.y / Math.hypot(fire.dir.x, fire.dir.z) * Math.max(4, far), 0.55, 2.2) * 0.86;
        // the flame shoots out faster than the game's front, but never passes the hero before that front does
        const rush = fire.front + 3 * sat(age / 0.1) * (1 - smooth(0.1, 0.7, age)); u.uJet.value.x = Math.min(Math.max(fire.front, Math.min(rush, reachHero)), 19);
        if (hitT < 0 && fire.front > reach * 0.36) hitT = age;
        foot.copy(boss.mouth).addScaledVector(flat, reach).setY(0); if (hitT < 0) u.uFoot.value.set(foot.x, foot.z, 18.6, 0);
      }
      const die = on ? 0 : sat(off / 0.32) * 1.35;
      u.uT.value = clock; u.uMouth.value.copy(boss.mouth); u.uCore.value.copy(boss.core); u.uHero.value.copy(hero.chest); u.uJet.value.y = on || (off < 0.4 && die < 1.3) ? 1 : 0; u.uJet.value.z = die;
      shield = damp(shield, fire.touch === 'shield' ? 1 : 0, fire.touch === 'shield' ? 20 : 8, dt); u.uShield.value.set(hero.palm.x, hero.palm.y, hero.palm.z, shield < 0.01 ? 0 : shield);

      // --- the floor: h = seconds since the jet touched it. Spread as measured in the clip: about 13 m/s sideways, 20 m/s towards the hero
      const h = hitT < 0 ? 0 : age - hitT + (on ? 0 : off); burn = on ? damp(burn, h > 0 ? 1 : 0, 12, dt) : sat(1 - off / 0.34);
      u.uFoot.value.x = damp(u.uFoot.value.x, foot.x, 8, dt); u.uFoot.value.y = damp(u.uFoot.value.y, foot.z, 8, dt); u.uFoot.value.w = burn;
      u.uFlow.value.z = 1 + 3.5 * (1 - Math.exp(-h / 0.22)); u.uFlow.value.w = h > 0 ? burn * (on ? 1 : 1 - 0.3 * sat(off / 0.3)) : 0;
      u.uSpread.value.set(1.2 + 17 * (1 - Math.exp(-h / 0.56)), 1.2 + 21 * (1 - Math.exp(-((h / 0.62) ** 1.5))), 1 + 7 * (1 - Math.exp(-h / 0.6)), lerp(0.5, 0.42, smooth(0, 1, h)));
      u.uHaze.value.set(lerp(0.5, 5.4, smooth(0.14, 1.0, h)), 0.26 * haze * smooth(0, 0.12, h), on ? sat(burn) : sat(1 - off / 0.32), 1 - smooth(0.3, 0.95, h));

      // --- hot air round the chest and the ball of light in the mouth
      u.uWind.value.set(boss.core.x, boss.core.y + 0.45, boss.core.z, on || off < 0.4 ? 0.5 * sat(1 - off / 0.4) : boss.glow * wind);
      u.uFlare.value.set(on ? lerp(1.5, 0.12, smooth(0.05, 0.3, age)) : off < 0.5 ? 0.3 * sat(1 - off / 0.45) : smooth(0.84, 1, wind) * 1.2, on ? 0.42 : 0.34, 0, 0);

      if (dt > 0) {
        // now and then a piece tears off, mostly on the side the camera sees best
        if (on && burn > 0.4 && (tearT -= dt) <= 0) { const cam = f.camera, open = cam ? Math.sign(tmp.copy(cam.position).sub(boss.mouth).dot(u.uSide.value)) || 1 : 1; tear(turn++ % 3 === 2 ? -open : open); tearT = rnd(0.22, 0.4); }
        if (on ? burn > 0.3 : off < 0.25) for (emb += dt * 190; emb >= 1; emb--) { const r = 1 + 9 * Math.sqrt(Math.random()) * sat(h * 2), a = Math.random() * 6.283, c = Math.cos(a), s = Math.sin(a); ember(foot.x + c * r, rnd(0.05, 0.9), foot.z + s * r, c * rnd(0.5, 3) + flat.x, rnd(0.3, 2.4), s * rnd(0.5, 3) + flat.z, rnd(0.7, 2.1), rnd(0.007, 0.018), 0.35); }
        if (wind > 0.1) for (emb += dt * 70 * wind; emb >= 1; emb--) ember(boss.core.x + rnd(-1.5, 1.5), boss.core.y + rnd(-1.2, 0.9), boss.core.z + rnd(-1.5, 1.5), rnd(-0.5, 0.5), rnd(0.8, 2.4), rnd(-0.5, 0.5), rnd(0.5, 1.2), rnd(0.009, 0.022), 0.8);
      }

      // --- light on the arena: one strong lamp at the jet's foot, a small one at the mouth
      const flick = 0.85 + 0.15 * Math.sin(clock * 41) * Math.sin(clock * 27.3), k = (on ? sat(age / 0.1) : sat(1 - off / 0.35)) * flick; if (k <= 0) return;
      ctx.lights.glow('fireFoot', tmp.copy(foot).addScaledVector(flat, clamp(reachHero - u.uFlow.value.x * 0.9 - 1, 0, 1.2)).setY(1.9), 0xff661c, 95 * k * sat(burn + 0.2), 30, 1, { floor: 0.4 });
      ctx.lights.glow('fireMouth', tmp.copy(boss.mouth).addScaledVector(flat, 0.7), 0xff8c30, 26 * k, 12, 1);
    },
  };

  // compile everything and allocate the small targets now, so the first breath does not stutter
  const r = ctx.renderer, U = ctx.uniforms, R = U.uResolution.value, keep = R.clone(), prev = r.getRenderTarget(), size = ctx.pipeline.size;
  const rt = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false }); if (size.x > 8) R.copy(size); else R.set(1280, 720);
  for (const refl of [1, 0]) {
    U.uIsReflection.value = refl; if (refl) R.multiplyScalar(ctx.quality.reflection); else R.multiplyScalar(1 / ctx.quality.reflection);
    for (const m of [vol.shade, vol.mesh, vol.air, cards.mesh, embers.mesh]) { m.visible = true; r.setRenderTarget(rt); r.render(m, ctx.camera); m.visible = false; }
  }
  r.setRenderTarget(prev); R.copy(keep); rt.dispose();
  return api;
}
