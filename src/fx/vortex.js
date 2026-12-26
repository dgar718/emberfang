// The hero's ultimate: a violet tornado that swallows the beast.
//   const v = await createVortex(ctx, floor);  v.cast({pos}); v.open({pos}); v.end({pos}); v.update(dt, t, frame); v.reset();
// cast = arm drops and the hero springs up, open = the beast is caught (+0.29 s), end = it is free again (+2.0 s).
// As in the clip the funnel is gone by then: it starts to tear 0.33 s earlier, on its own clock. An early end() tears it at once.
import * as THREE from 'three';
import { CFG } from '../config.js';
import { damp, lerp, sat, smooth, TAU } from '../lib/util.js';
import { createFunnel } from './vortexFunnel.js';
import { createBank } from './vortexBank.js';
import { createBeads, createFlare, createShards } from './vortexBits.js';
import { createPass, warmUp } from './vortexPass.js';

const V = THREE.Vector3, _a = new V(), _b = new V();
const HOLD = CFG.player.vortex.life - 0.33, COLLAPSE = 0.36, FLARE = 0.205, AFTER = 3;

export async function createVortex(ctx, floor) {
  const res = new THREE.Vector2(4, 4), funnel = createFunnel(ctx, res), F = funnel.u, bank = createBank(ctx, res), K = bank.u, smoke = createPass(ctx, [bank.mesh, funnel.mesh], res), flare = createFlare(ctx), beads = createBeads(ctx), shards = createShards(ctx), base = F.uBase.value;
  // broad soft haze around and behind the bank; the shared mist also covers the hero and the foreground when it reaches the camera
  const mist = [0, 1].map((i) => ctx.mist.add({ radius: 5, height: 1.6, density: 0, color: [0x7a6088, 0x6c5a78][i], glow: [0x8a64b6, 0x866ea8][i], noise: [0.7, 0.55][i], priority: 5 - i }));
  let on = false, age = 0, turn = 0, castAge = -1, endAge = -1, wave = 0; const palm = new V(0, 1.4, 0);

  const side = () => _a.set(1, 0, 0).transformDirection(ctx.camera.matrixWorld).setY(0).normalize();
  const ride = (o, a, e) => { o.uBase.value.copy(base); o.uAge.value = a; o.uEnd.value = e; o.uSpin.value = F.uSpin.value; };
  const tearApart = () => { endAge = 0; F.uSide.value.copy(side()); };
  const hide = () => { on = false; smoke.visible = funnel.mesh.visible = bank.mesh.visible = beads.mesh.visible = shards.mesh.visible = false; for (const m of mist) m.density = 0; };
  const api = {
    cast() { castAge = 0; },
    open({ pos }) { on = true; age = turn = 0; endAge = -1; base.set(pos.x, 0, pos.z); F.uSide.value.copy(side()); K.uAxis.value.set(-_a.z, _a.x); smoke.visible = funnel.mesh.visible = bank.mesh.visible = beads.mesh.visible = shards.mesh.visible = true; wave = 0; floor?.ripple?.(pos.x, pos.z, 9, 2.4); },
    end() { if (!on) return; if (endAge < 0) tearApart(); floor?.ripple?.(base.x, base.z, 8, 2); },
    reset() { age = turn = 0; castAge = endAge = -1; flare.mesh.visible = false; hide(); },
    update(dt, t, frame) {
      if (castAge >= 0) castAge += dt; const b = frame?.boss, h = frame?.hero;
      // cyan burst at the hand, blown towards the beast
      const f = (castAge - FLARE) / 0.52; flare.mesh.visible = castAge >= 0 && f > 0 && f < 1;
      if (flare.mesh.visible) {
        if (h?.palm) palm.copy(h.palm); _a.copy(b?.pos || base).sub(palm).setY(0).normalize(); flare.mesh.position.copy(palm).addScaledVector(_a, 0.16); flare.u.uK.value = f; flare.u.uT.value = castAge; flare.u.uSize.value = 0.92 * (0.55 + 0.45 * smooth(0, 0.14, f)) * (1 + 0.12 * f);
        _b.copy(_a).transformDirection(ctx.camera.matrixWorldInverse); const l = Math.hypot(_b.x, _b.y) || 1; flare.u.uDir.value.set(_b.x / l, _b.y / l).multiplyScalar(Math.min(1, l * 3)); ctx.lights.glow('cast', flare.mesh.position, 0x59d8ff, 26 * (1 - f) * smooth(0, 0.1, f), 8, 0.5);
      } else if (f >= 1) castAge = -1;
      if (!on) return; age += dt; if (endAge >= 0) endAge += dt; else if (age > HOLD) tearApart();
      const a = age, e = Math.max(endAge, 0), tear = sat(e / COLLAPSE);
      if (b?.pos && endAge < 0) { base.x = damp(base.x, b.pos.x, 10, dt); base.z = damp(base.z, b.pos.z, 10, dt); }
      if (h?.pos) { K.uHero.value.copy(F.uHero.value.copy(h.pos).sub(base)); F.uClear.value = K.uClear.value = 0.9 * (1 - smooth(8, 12, Math.hypot(F.uHero.value.x, F.uHero.value.z))); } F.uVeil.value = b?.state === 'dead' ? 0.3 : 0.86; // a beast that died in there lies on the floor, its tail outside the smoke
      if (b?.pos) { const s = Math.sin(b.yaw || 0), c = Math.cos(b.yaw || 0); F.uBeastA.value.set(b.pos.x - s * 4.2, b.pos.y, b.pos.z - c * 4.2).sub(base); F.uBeastB.value.set(b.pos.x + s * 8.2, b.pos.y, b.pos.z + c * 8.2).sub(base); }
      // funnel: sheet -> lobes -> cloud -> hourglass within 0.3 s
      F.uAge.value = K.uAge.value = a; F.uTopY.value = a < 0.13 ? 0.5 + 34 * (a / 0.13) ** 1.8 : 34; F.uForm.value = smooth(0.09, 0.27, a); F.uLobes.value = 0.95 * (1 - smooth(0.045, 0.12, a)); F.uCloud.value = lerp(4.6, 6.2, smooth(0, 0.09, a));
      F.uContrast.value = smooth(0.08, 0.27, a); F.uPale.value = 1 - smooth(0.1, 0.28, a); F.uSkirt.value = smooth(0.24, 0.6, a); F.uDens.value = a < 0.08 ? lerp(0.32, 0.1, (a / 0.08) ** 1.5) : a < 0.24 ? 0.1 * (1 / 0.1) ** ((a - 0.08) / 0.16) : 1; F.uTear.value = tear; // thin and see-through at first
      F.uSpin.value = 8.5 * (0.55 + 0.45 * smooth(0.05, 0.3, a)); turn += (F.uSpin.value * dt) / TAU; F.uTurn.value = turn; K.uTurn.value = turn;
      if (b?.core) F.uCorePos.value.copy(b.core).sub(base); F.uCoreK.value = 0.75 * smooth(0, 0.08, a) * (1 - smooth(0.14, 0.34, a)); // seen through the smoke until the funnel is dense
      // fog bank: a flat ellipse. Sideways it shoots out to the walls, towards the camera it holds while the funnel forms and passes it a second later
      const g = Math.max(0, a - 0.24), front = lerp(3, 14, smooth(0, 0.22, a)) + g * 22, near = Math.min(34, lerp(3, 6.5, smooth(0, 0.1, a)) + g * 2 + g * g * 11.5), x = Math.max(0, e - 0.16), out = (x * x) / (x + 0.07), gone = 1 - smooth(0.32, 0.68, e), clear = Math.exp(-out / 0.1) * gone, clearNear = Math.exp(-out / 0.085) * gone;
      K.uCrisp.value = 1 - smooth(0.4, 0.75, a); K.uLate.value = smooth(1.0, 1.4, a); K.uFill.value = smooth(0.05, 0.28, e); K.uHigh.value = 2.9 + 3.6 * K.uFill.value; K.uDens.value = lerp(0.85, 0.6, smooth(0.6, 1.2, a)) * smooth(0, 0.1, a) * clear; K.uCore.value = 5.2 * smooth(0.12, 0.25, a) * (1 - smooth(0.05, 0.2, e)); K.uSquash.value = Math.min(front, 30) / near - 1; bank.set(base, Math.min(front, 30)); funnel.mesh.position.copy(base); funnel.mesh.updateMatrixWorld();
      mist[0].position.copy(base); mist[0].radius = Math.min(near * 1.05, 26); mist[0].height = 2.1; mist[0].density = 0.06 * smooth(0.25, 0.8, a) * clearNear + 0.007 * smooth(0.2, 0.6, e) * (1 - smooth(0.9, AFTER, e)); // a last low haze
      const R = 24, back = Math.max(0, R - near * 0.8); mist[1].position.set(base.x - K.uAxis.value.x * back, 0, base.z - K.uAxis.value.y * back); mist[1].radius = R; mist[1].height = lerp(6.5, 12, smooth(0, 0.16, e)); mist[1].density = (0.045 * smooth(0.12, 0.5, a) - 0.028 * smooth(0, 0.16, e)) * clearNear; // the torn funnel leaves a tall thin haze
      const k = smooth(0.02, 0.33, a) * (0.93 * (1 - smooth(0.1, 0.45, e)) + 0.07 * (1 - smooth(0.6, AFTER, e))); if (k > 0.001) { ctx.lights.glow('vortex', _b.copy(base).setY(-11), 0xbe6cff, 14500 * k, 60, 1, { plants: 0.3 }); ctx.lights.glow('vortexGlint', _b.setY(0.9), 0xf0b8ff, 120 * k, 30, 0.9, { plants: 0.3 }); } // the strong one sits below the floor: it tints upright stone and wood but leaves the water to its reflections; the weak one glitters on it
      ride(beads.u, a, e); ride(shards.u, a, e); beads.u.uFade.value = smooth(0.0, 0.25, a) * (1 - smooth(0.25, 0.7, e)); shards.u.uFade.value = 1 - smooth(0.55, 0.95, e); shards.u.uHaze.value = 0.35 * clear;
      if ((wave += dt) > 0.22 && endAge < 0) { wave = 0; const q = turn * TAU * 1.7, d = 7 + 5 * Math.abs(Math.sin(a * 9)); floor?.ripple?.(base.x + Math.cos(q) * d, base.z + Math.sin(q) * d, 2.2, 0.9); }
      funnel.mesh.visible = tear < 1; bank.mesh.visible = K.uDens.value > 0; smoke.visible = funnel.mesh.visible || bank.mesh.visible; if (e > 1.05) beads.mesh.visible = shards.mesh.visible = bank.mesh.visible = smoke.visible = false; if (e > AFTER) hide(); // the violet light lingers for a while, as in the clip
    },
  };
  warmUp(ctx, smoke, [funnel.mesh, bank.mesh, flare.mesh, beads.mesh, shards.mesh]); return api;
}
