// The flooded arena floor: paving with carved rings under a thin mirror of water, raised slabs, broken curb, interactive ripples.
import * as THREE from 'three';
import { matSet } from './materials.js';
import { bakeFloorMaps } from './floorMaps.js';
import { floorMaterial } from './floorMaterial.js';
import { buildStones } from './floorSlabs.js';
import { Ripples } from './floorWater.js';

/**
 * createFloor(ctx) -> { update(dt, t, frame), ripple(x, z, radius, strength), heightAt(x, z), reset() }
 *   ripple: rings on the water. Radius from 2.5 m up also sends a fast ring across the arena and roughens the water for a few seconds.
 *   heightAt: height of the stone to stand on, 0 on the flat, up to 0.12 m on raised slabs.
 */
export async function createFloor(ctx) {
  const maps = bakeFloorMaps(ctx); maps.moss = matSet(ctx, 'moss').map; const sim = new Ripples(ctx);
  const shock = [0, 1, 2].map(() => new THREE.Vector4()), age = [9, 9, 9], power = [0, 0, 0], chop = new THREE.Vector4(0, 0, 8, 0); let nextShock = 0;
  const shared = { tSim: sim.uTex, uLevel: { value: 0.0165 }, uShock: { value: shock }, uChop: { value: chop }, uStone: { value: 1.6 }, uSheen: { value: new THREE.Vector4(0.40, 0.32, 0.255, 2.5) }, /* glare of the low sun on the wet stone: colour, how narrow */ uOuter: { value: new THREE.Vector3(0.5, 0.3, 0.7) }, /* outside the rings: darker stone, less veil, stronger mirror */ uVeil: { value: new THREE.Vector4(0.30, 0.268, 0.24, 0.45) }, /* brightness of the paving; the mist that lies in the mirror, last number its strength */ uTune: { value: new THREE.Vector4(0.42, 2.4, 1.12, 0.7) } /* relief of the slabs, falloff of the mirror (lower = more mirror from above), its strength, wind ripples */ };
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.001, 19.95, 96, 6).rotateX(-Math.PI / 2), floorMaterial(ctx, maps, shared)); disc.name = 'floor'; disc.receiveShadow = true; disc.renderOrder = 900; /* last of the solid things, only the sky comes later: no pixel is shaded under a slab, a plant or the hero */ ctx.noReflect(disc); ctx.scene.add(disc);
  const st = buildStones(), stones = new THREE.Mesh(st.geometry, floorMaterial(ctx, maps, shared, { stones: true })); stones.name = 'floorStones'; ctx.castStatic(stones); ctx.scene.add(stones);
  return {
    disc, stones, sim, shared, heightAt: st.heightAt, day: 1, // day: how much of the sun's glare lies on the stone, less while the vortex darkens the sky
    ripple(x, z, radius = 0.5, strength = 0.5) {
      sim.add(x, z, radius, strength);
      if (radius >= 2.5) { const i = nextShock; nextShock = (i + 1) % 3; shock[i].set(x, z, 0, 0); age[i] = 0; power[i] = strength; const k = strength * 0.33; if (k >= chop.w * 0.6) { chop.x = x; chop.y = z; chop.z = radius * 1.3; } chop.w = Math.min(1.2, chop.w + k); }
    },
    update(dt) {
      const k = 0.40 * this.day; shared.uSheen.value.set(k, k * 0.80, k * 0.64, 2.5); if (dt <= 0) return; sim.update(dt); chop.w *= Math.exp(-dt * 0.75); if (chop.w < 0.004) chop.w = 0; chop.z = Math.min(22, chop.z + dt * 3.2);
      for (let i = 0; i < 3; i++) { if (age[i] > 5) { shock[i].w = 0; continue; } age[i] += dt; shock[i].z = 0.8 + 8.5 * age[i]; shock[i].w = 0.15 * power[i] * Math.exp(-age[i] * 0.5) * Math.min(1, age[i] * 8); }
    },
    reset() { sim.reset(); chop.w = 0; for (let i = 0; i < 3; i++) { age[i] = 9; shock[i].w = 0; } },
  };
}
