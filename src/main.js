// Boot: build everything behind a loading screen, then run the loop. window.__game is a small hook for automated tests.
import * as THREE from 'three';
import { createContext } from './core/context.js';
import { Input } from './core/input.js';
import { Hud } from './hud.js';
import { Game } from './game.js';
import { View } from './view.js';
import { makeParts } from './parts.js';
import { SolidMap } from './core/solid.js';

const canvas = document.getElementById('view'), hud = new Hud(), api = (window.__game = { ready: false, auto: true, errors: [] });
const fail = (e, final, advice) => { api.errors.push(String(e?.stack || e)); hud.error(String(e?.message || e), final, advice); };
// Errors of browser extensions arrive here too. All are noted, but only the game's own ones are shown.
const here = new URL('.', import.meta.url).href, stray = (e, where) => { if (String(where).includes(here)) fail(e); else api.errors.push(String(e?.stack || e)); };
addEventListener('error', (e) => stray(e.error || e.message, e.error?.stack || e.filename)); addEventListener('unhandledrejection', (e) => stray(e.reason, e.reason?.stack));

async function boot() {
  hud.progress(0.03, 'Waking the ruins'); document.getElementById('boot')?.remove();
  const ctx = createContext(canvas), input = new Input(canvas); const fit = () => ctx.resize(innerWidth, innerHeight, Math.min(devicePixelRatio || 1, 1920 / innerWidth, 1.5)); fit(); addEventListener('resize', fit);
  const game = new Game(ctx, input, hud), view = new View(ctx, game, hud, makeParts); const paint = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
  await view.build(async (f, text) => { hud.progress(0.05 + 0.8 * f, text); await paint(); });
  hud.progress(0.88, 'Letting the light in'); await paint(); game.view = view; game.reset(); ctx.refreshStaticShadow(); ctx.bakeEnvironment(); game.cam.solid = SolidMap.from(ctx.scene);
  hud.progress(0.92, 'Rehearsing the fight'); await paint(); await rehearse(ctx, view, game, paint);
  // The fight starts or goes on once the mouse is captured. Chrome refuses for about 1.3 s after Esc, so where it has worked before, keep asking until it agrees.
  // Where the mouse is never handed over, for example inside a restricted frame, he plays with plain mouse movement instead, and each click asks again.
  let asking = 0; const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  const enter = async (go) => {
    const id = ++asking, t0 = performance.now(); view.p.audio?.unlock?.();
    while (!(await input.capture())) {
      if (id !== asking) return; const why = input.refusal, limit = input.had ? 3000 : why === 'SecurityError' ? 0 : 600;
      if (performance.now() - t0 > limit) { if (!document.hasFocus()) { hud.wait(false); return; } input.locked = input.plain = true; break; }
      hud.wait(true); await nap(100);
    }
    if (id !== asking) return; hud.wait(false); if (document.hidden) input.release(); else go();
  };
  const start = () => enter(() => { if (game.phase === 'pause') game.resume(); else if (game.phase !== 'play') game.start(); });
  // On the whole window: after a fight the mouse is still captured, so clicks never reach the end screen itself.
  addEventListener('mousedown', (e) => { if (game.phase === 'play' && (!input.locked || input.plain && (input.had || input.refusal !== 'SecurityError'))) input.capture(); if (e.button !== 0 || !api.ready || game.phase === 'play' || game.clock - (game.endedAt ?? -9) < 0.8) return; e.preventDefault(); e.stopPropagation(); canvas.focus(); start(); }, true);
  input.onLockChange = (on) => { if (!on && game.phase === 'play') game.pause(); };
  addEventListener('visibilitychange', () => { if (document.hidden) game.pause(); });
  const keys = () => {
    if (input.take('mute', 1)) { const m = view.p.audio?.toggleMute?.(); hud.hint(m ? 'Sound off' : 'Sound on', 1.2); }
    for (const [a, d] of [['slower', -1], ['faster', 1]]) if (input.take(a, 1)) hud.hint(`Mouse speed ${Math.round(game.cam.setSens(d) * 100)} %`, 1.2);
    if (input.take('escape', 1)) { asking++; hud.wait(false); if (game.phase === 'play') { game.pause(); input.release(); } } // on the pause screen Esc does nothing
    if (input.take('pause', 1)) { if (game.phase === 'play') { game.pause(); input.release(); } else if (game.phase === 'pause') start(); }
    if (input.take('confirm', 1) && game.phase !== 'play') start();
    if (input.take('restart', 1) && (game.phase === 'pause' || game.phase === 'win' || game.phase === 'lose')) enter(() => game.restart());
  };
  // Lower the internal resolution if the machine cannot hold 60 fps, and go back up after 15 good seconds unless that failed twice. The HUD always stays sharp.
  const scales = [1, 0.85, 0.72, 0.6]; let level = 0, slow = 0, good = 0, warm = 0, sinceUp = 1e9, failed = 0; const setLevel = (l) => { level = l; slow = good = 0; warm = 1000; ctx.pipeline.setScale(scales[l]); };
  const adapt = (ms) => {
    if ((warm += ms) < 2500 || ms > 250) return; sinceUp += ms; slow = ms > 19.5 ? slow + ms : Math.max(0, slow - ms * 1.5); good = ms < 18 ? good + ms : Math.max(0, good - ms * 8);
    if (slow > 1400 && level < scales.length - 1) { if (sinceUp < 8000) failed++; setLevel(level + 1); } else if (good > 15000 && level > 0 && failed < 2) { sinceUp = 0; setLevel(level - 1); }
  };
  let last = performance.now(), fps = 60; const loop = (now) => {
    requestAnimationFrame(loop); const ms = now - last; last = now; if (!api.auto) return; fps += (1000 / Math.max(1, ms) - fps) * 0.05; api.fps = fps; if (api.adapt) adapt(ms); keys(); game.frame(ms / 1000); ctx.render(view.t);
  };
  Object.assign(api, {
    ctx, game, view, input, hud, THREE, ready: true, adapt: true, state: () => ({ ...game.state(), fps: +fps.toFixed(1), scale: ctx.pipeline.scale, errors: api.errors.length }), events: game.events,
    /** Deterministic stepping: set auto = false first. Advances n frames of dt seconds and renders the last one. */
    step(dt = 1 / 60, n = 1) { for (let i = 0; i < n; i++) { keys(); game.frame(dt); } ctx.render(view.t); return game.state(); },
    /** Start or restart without pointer lock, for scripted runs. */
    begin(seed) { if (seed !== undefined) game.seed = seed; game.phase === 'menu' ? game.start() : game.restart(); input.locked = true; return game.state(); },
  });
  hud.progress(1, ''); hud.screen('start'); requestAnimationFrame((n) => { last = n; loop(n); });
}
/** Play every ability and attack once behind the loading screen, so no shader compiles and no texture uploads during the fight. */
async function rehearse(ctx, view, game, paint) {
  const p = game.player, b = game.boss, held = game.input.held, face = () => { p.pos.set(0, 0, 6); p.vel.set(0, 0, 0); p.set('free'); b.pos.set(0, 0, -5); b.yaw = Math.PI; game.cam.reset(0, p.pos); };
  const run = async (n) => { for (let i = 0; i < n; i++) { game.frame(1 / 30); if (i % 3 === 0) ctx.render(view.t); } await paint(); };
  game.phase = 'play'; face(); b.set('stalk', 99); p.cd.dash = 0; p._startDash(new THREE.Vector3(1, 0, 0)); await run(12);
  face(); held.add('fire'); await run(18); held.delete('fire'); held.add('shield'); b.set('fireWind', 0.1); await run(24); held.delete('shield'); await run(12);
  face(); p.inv = 9; b.set('leapWind', 0.05); await run(45); face(); b.set('stalk', 99); p.cd.vortex = 0; p._startVortex(); await run(60);
  p.hurt(1, 'slam', b.pos); b.hp = 0.1; b.damage(1, 'bolt'); await run(18); game.phase = 'menu'; view.taught = {}; view.seen = {}; game.reset();
}

boot().catch((e) => {
  console.error(e); const why = String(e?.message || e);
  if (/did not arrive|import/i.test(why) && performance.getEntriesByType('navigation')[0]?.type === 'navigate') location.reload(); // a lost file gets a second try
  else if (/WebGL context/i.test(why)) fail('This browser cannot show the 3D graphics of the game (WebGL 2).', true, 'Please turn on graphics acceleration in the browser settings, or try another browser.');
  else fail(e, true);
});
