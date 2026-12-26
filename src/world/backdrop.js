// Everything far away and the light in the air: sky, clouds, sun, the broken floating ring, the misty valley and the god rays.
import { createSky } from './backdropSky.js';
import { createRing } from './backdropRing.js';
import { createValley } from './backdropValley.js';
import { createLight } from './backdropLight.js';
import { syncAir } from './backdropAir.js';

export async function createBackdrop(ctx) {
  syncAir(ctx); const sky = createSky(ctx), ring = createRing(ctx), valley = createValley(ctx), light = createLight(ctx), parts = [sky, ring, valley, light];
  return { sky, ring, valley, light, update(dt, t, frame) { syncAir(ctx); for (const p of parts) p.update(dt, t, frame); } };
}
