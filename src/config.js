// Every gameplay number in one place. Times in seconds, distances in metres, health in points (both bars are 100).
// "clip" notes give the value measured in the reference video.
export const CFG = {
  arena: { radius: 18.3, bossRadius: 13.5 },
  start: { hero: [-3.31, 17.3], boss: [0, 0], bossYaw: Math.PI - 0.62 },
  player: {
    hp: 100, radius: 0.45, run: 6.4, accel: 58, brake: 70, turn: 15, fireMove: 0.86,
    dash: { time: 0.44, dist: 6.4, iframes: 0.36, cooldown: 1.05, exit: 0.1 },              // clip: 0.33 s of travel plus a low slide
    bolt: { interval: 0.33, first: 0.07, speed: 34, range: 60, assist: 0.17, lockAssist: 0.5 }, // clip: one bolt every 8 frames
    shield: { up: 0.17, active: 0.07, drain: 0.1, drainHot: 0.2, regen: 0.34, broken: 2.6, least: 0.12, arc: 1.35, reach: 1.05, radius: 1.35 },
    vortex: { cooldown: 15, cast: 1.5, open: 0.29, life: 1.71, lift: 0.95, blockRefund: 6 }, // clip: smoke at +0.29 s, hero lands at +1.50 s, funnel gone at +2.0 s
    down: { time: 1.0, safe: 0.55 }, stagger: 0.32,
  },
  boss: {
    scale: 1.3,             // the model is built 3.5 m high at the back spikes; everything that depends on its size follows this number (clip: 2.5 hero heights)
    hp: 100, walk: 2.3, turn: 1.7, turnAttack: 2.6, near: 5.2, far: 9,
    leap: { wind: 0.86, air: 1.0, height: 5.4, land: 2.3, hit: 24, edge: 14, inner: 2.9, outer: 5.0, burst: 12, burstRadius: 4.6, lead: 0.28, stop: 2.2, rear: 1.2 }, // clip: sinks 0.96 s before the jump, 1.0 s from push-off to contact
    fire: { wind: 0.98, blow: 1.85, end: 1.45, range: 19, front: 22, cone: 0.23, track: 0.85, dps: 21, chip: 6, reflect: 4.2 },   // clip: 47% to 38% while blocking
    stagger: { need: 6, time: 1.5, rest: 9 }, vortexDamage: 8.5, dazed: 1.5,
    // damage per bolt. "exposed" = recovering from a leap, spent after breathing fire, staggered or dropped by the vortex
    bolt: { core: 1.42, body: 0.72, armoured: 0.3, armouredCore: 0.5 },
    think: [0.7, 1.35], rageAt: 0.45,
  },
  cam: { fov: 50, dist: 3.75, side: 1.38, height: 1.305, close: 0.36, basePitch: -0.052, minPitch: -0.62, maxPitch: 0.72, sens: 0.0021 },
};
