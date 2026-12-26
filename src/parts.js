// Builds every presentation module and reports loading progress. The heavy sculpting runs in worker threads, so those modules start together.
import { createFloor } from './world/floor.js';
import { createJungle } from './world/jungle.js';
import { createRuins } from './world/ruins.js';
import { createBackdrop } from './world/backdrop.js';
import { createHeroModel } from './actors/heroModel.js';
import { createHeroAnimator } from './actors/heroAnim.js';
import { createCape } from './actors/cape.js';
import { createBossModel } from './actors/bossModel.js';
import { createBossAnimator } from './actors/bossAnim.js';
import { createWaterFx } from './fx/water.js';
import { createBolts } from './fx/bolts.js';
import { createShield } from './fx/shield.js';
import { createFire } from './fx/fire.js';
import { createVortex } from './fx/vortex.js';
import { createAudio } from './audio.js';
import { endSculpting } from './lib/sculpt.js';

export async function makeParts(ctx, hero, boss, cb, progress) {
  const total = 13; let done = 0; const times = (ctx.buildTimes = {});
  const step = async (key, text, make) => { const t = performance.now(), r = await make(); times[key] = Math.round(performance.now() - t); await progress(++done / total, text); return r; };
  await progress(0, 'Flooding the arena'); const floor = await step('floor', 'Growing the jungle', () => createFloor(ctx));
  const [jungle, heroModel, bossModel, ruins] = await Promise.all([
    step('jungle', 'Raising the ruins', () => createJungle(ctx)), step('heroModel', 'Forging the armour', () => createHeroModel(ctx, hero)), step('bossModel', 'Waking the beast', () => createBossModel(ctx, boss)), step('ruins', 'Letting the falls run', () => createRuins(ctx)),
  ]);
  const backdrop = await step('backdrop', 'Hanging the broken ring', () => createBackdrop(ctx)), cape = await step('cape', 'Weaving the cape', () => createCape(ctx, hero));
  ctx.castDynamic(hero.root); ctx.castDynamic(boss.root); ctx.nearFade(boss.root, 2.8); ctx.nearFade(hero.root, 1.1);
  const water = await step('water', 'Stirring the water', () => createWaterFx(ctx, floor)), bolts = await step('bolts', 'Charging the gauntlet', () => createBolts(ctx)), shield = await step('shield', 'Raising the shield', () => createShield(ctx)), fire = await step('fire', 'Lighting the fire', () => createFire(ctx, floor)), vortex = await step('vortex', 'Winding up the storm', () => createVortex(ctx, floor)), audio = await step('audio', 'Listening', () => createAudio());
  endSculpting();
  return { heroModel, bossModel, cape, heroAnim: createHeroAnimator(hero, { onStep: cb.heroStep }), bossAnim: createBossAnimator(boss, { onStep: cb.bossStep }), world: [jungle, ruins, backdrop], floor, water, bolts, shield, fire, vortex, audio };
}
