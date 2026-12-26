// The map. All world modules place things from here, so they agree with each other and with the opening shot of the reference.
// Metres, y up. North is -Z (where the opening camera looks), east is +X. The arena centre is the origin.
export const LAYOUT = {
  camera: { pos: [-1.93, 1.5, 21.0], pitch: -0.052, fov: 50 },       // opening shot
  arena: { radius: 18.3, edge: 19.2, ringOuter: 13.2 },              // walkable circle, end of the paved floor, outermost inlaid ring
  sun: { azimuth: 35, elevation: 21 },                               // degrees, azimuth clockwise from north: visible sun disc behind the cliff tree
  portal: { pos: [13.6, 31.5, -72.7], outer: 18.6, inner: 12.6 },    // the broken floating stone ring, faces the arena
  waterfall: { pos: [24.1, 0, -19.3], top: 12.8, width: 6.2 },       // foot of the falls; the cliff runs on to both sides
  cliffTree: { pos: [30.5, 12.8, -25.5], height: 13 },               // umbrella tree on the cliff with the sun behind it
  tree: { pos: [-21, 0, -14.8], trunk: 3.3, height: 34 },            // the giant buttress-rooted tree, trunk radius at 3 m height
  // ruined pillars: position, size (w, h, d), yaw in degrees (0 = front faces south), which glyph is inlaid on the side facing the arena
  pillars: [
    { id: 'P1', pos: [-19.6, -2.8], size: [3.3, 7.6, 2.6], yaw: 38, glyph: 'arcs', flowers: true, lean: 2 },
    { id: 'P2', pos: [-18.7, -7.8], size: [3.2, 4.5, 2.4], yaw: 28, glyph: null, flowers: false, lean: -1 },
    { id: 'P3', pos: [-12.1, -19.8], size: [2.7, 12.0, 2.4], yaw: 14, glyph: null, flowers: false, lean: 0 },
    { id: 'P4', pos: [-7.7, -20.8], size: [2.5, 9.2, 2.2], yaw: 8, glyph: 'arcs', flowers: false, lean: 1 },
    { id: 'P5', pos: [19.4, -5.7], size: [3.0, 6.9, 2.5], yaw: -40, glyph: 'circle', flowers: true, lean: -1 },
    { id: 'P6', pos: [-22.5, 6.5], size: [3.0, 5.6, 2.6], yaw: 70, glyph: 'circle', flowers: false, lean: 3 },
    { id: 'P7', pos: [-15.5, 15.6], size: [2.6, 3.4, 2.4], yaw: 130, glyph: null, flowers: true, lean: 0 },
    { id: 'P8', pos: [21.5, 7.2], size: [2.8, 8.4, 2.4], yaw: -75, glyph: 'arcs', flowers: false, lean: 2 },
    { id: 'P9', pos: [15.8, 15.4], size: [3.0, 4.2, 2.6], yaw: -132, glyph: null, flowers: true, lean: -2 },
    { id: 'P10', pos: [6.8, 22.4], size: [2.6, 10.2, 2.3], yaw: 164, glyph: 'arcs', flowers: false, lean: 0 },
    { id: 'P11', pos: [-6.6, 22.6], size: [2.7, 6.4, 2.3], yaw: 196, glyph: null, flowers: false, lean: 2 },
  ],
  // low broken blocks along the rim: [x, z, radius of the heap]
  rubble: [[6.5, -19.3, 1.2], [9.4, -18.6, 1.6], [13.4, -15.6, 1.4], [17.2, -11.6, 1.8], [18.8, -9.2, 1.2], [-3.2, -20.2, 1.3], [1.8, -20.6, 1.0], [-19.3, 1.8, 1.3], [19.7, 1.6, 1.5], [-20, 11, 1.4], [11.4, 18.4, 1.3], [-11.5, 18.8, 1.2]],
  // the leafy cluster with red lilies in the right foreground of the opening shot, just outside the walkable circle
  foreground: { pos: [-0.15, 0, 18.75], radius: 0.8 },
  start: { hero: [-3.2, 17.3], boss: [0, 0] },
};
/** The pillars' turned footprints for camera and movement: centre, half sizes, cosine and sine of the turn, height. */
export const PILLARS = LAYOUT.pillars.map((p) => { const a = (p.yaw * Math.PI) / 180; return { x: p.pos[0], z: p.pos[1], hx: p.size[0] / 2, hz: p.size[2] / 2, c: Math.cos(a), s: Math.sin(a), top: p.size[1] }; });
/** How far from the middle he can walk in the direction of (x, z). In front of the tree's roots with two pillars, and of the pillar in the east, he stops two metres earlier: the view behind him needs that room. */
export function walkable(x, z) {
  const a = (Math.atan2(x, z) * 180) / Math.PI, near = (mid, half) => { const u = Math.min(1, Math.max(0, (Math.abs(((a - mid + 540) % 360) - 180) - half) / 13)); return 1 - u * u * (3 - 2 * u); };
  return LAYOUT.arena.radius - 2.15 * Math.max(near(238, 34), near(105, 5));
}
