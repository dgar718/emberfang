// Keyboard and mouse. Actions are read by meaning, never by key, and short presses are buffered so nothing is swallowed.
// What is held is tracked all the time, also while a screen is open, and forgotten only when the window loses focus.
const MAP = {
  KeyW: 'fwd', ArrowUp: 'fwd', KeyS: 'back', ArrowDown: 'back', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
  Space: 'dash', ShiftLeft: 'dash', ShiftRight: 'dash', Digit1: 'dash', Digit2: 'fire', KeyF: 'shield', Digit3: 'shield', KeyQ: 'vortex', KeyE: 'vortex', Digit4: 'vortex',
  Tab: 'lock', KeyR: 'restart', Enter: 'confirm', Escape: 'escape', KeyP: 'pause', KeyM: 'mute', Minus: 'slower', NumpadSubtract: 'slower', Equal: 'faster', NumpadAdd: 'faster',
};
// - + and M sit somewhere else on many keyboards, so these three also count by the sign they print.
const SIGN = { '-': 'slower', '+': 'faster', m: 'mute', M: 'mute' }, action = (e) => MAP[e.code] || SIGN[e.key];
const BUTTON = { 0: 'fire', 1: 'lock', 2: 'shield' }, ABILITIES = ['dash', 'fire', 'shield', 'vortex'];

/** Browsers sometimes report one huge jump against the direction the mouse is moving in. Only that is dropped: real flicks are just as large. */
const steady = (m, prev) => (Math.abs(m) > 200 && m * prev < 0 && Math.abs(m) > 4 * Math.abs(prev) ? 0 : Math.max(-1500, Math.min(1500, m)));

export class Input {
  constructor(el) {
    this.el = el; this.held = new Set(); this.pressed = new Map(); this.now = 0; this.dx = 0; this.dy = 0; this.locked = false; this.enabled = false; this.lastLook = -10; this.last = { t: -1e3, x: 0, y: 0 }; this.sources = new Map(); this.onLockChange = null; this.refusal = ''; this.plain = false; this.had = false;
    addEventListener('keydown', (e) => { const a = action(e); if (!a) return; if (e.code === 'Tab' || e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault(); if (e.repeat) this._hold(a, e.code); else this._down(a, e.code); });
    addEventListener('keyup', (e) => { const a = action(e); if (a) this._up(a, e.code); });
    addEventListener('mousedown', (e) => { const a = BUTTON[e.button]; if (a) { e.preventDefault(); this._down(a, 'm' + e.button); } });
    addEventListener('mouseup', (e) => { const a = BUTTON[e.button]; if (a) this._up(a, 'm' + e.button); });
    addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => { if (!this.enabled) return; if (!this.locked && document.pointerLockElement !== el) return; const p = e.timeStamp - this.last.t < 100 ? this.last : { x: 0, y: 0 }, x = steady(e.movementX, p.x), y = steady(e.movementY, p.y); this.last = { t: e.timeStamp, x: x || p.x, y: y || p.y }; this.dx += x; this.dy += y; if (x || y) this.lastLook = this.now; });
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; if (this.locked) { this.had = true; this.plain = false; } this.onLockChange?.(this.locked); });
    addEventListener('blur', () => this.releaseAll());
  }
  _hold(a, src) { let s = this.sources.get(a); if (!s) this.sources.set(a, (s = new Set())); s.add(src); this.held.add(a); }
  _down(a, src) { this._hold(a, src); this.pressed.set(a, { at: this.now, t: this.now }); }   // at: when it happened, t: from when its short memory counts
  _up(a, src) { const s = this.sources.get(a); if (!s) return; s.delete(src); if (!s.size) this.held.delete(a); }
  /** Forget unread presses and mouse movement, but not what is held down. */
  flush() { this.pressed.clear(); this.dx = this.dy = 0; }
  releaseAll() { this.held.clear(); this.sources.clear(); this.pressed.clear(); this.dx = this.dy = 0; }
  /** Ask for the mouse. Resolves to true once it is really captured and to false if the browser refuses; `refusal` then holds the name of the reason. */
  capture() {
    const el = this.el; if (document.pointerLockElement === el) return Promise.resolve(true); if (!el.requestPointerLock) return Promise.resolve((this.locked = true));
    const ask = (opt) => new Promise((done) => {
      const got = () => document.pointerLockElement === el, end = (ok) => { clearTimeout(timer); document.removeEventListener('pointerlockchange', change); document.removeEventListener('pointerlockerror', refuse); done(ok); }, change = () => { if (got()) end(true); }, refuse = () => end(got()), timer = setTimeout(refuse, 700);
      document.addEventListener('pointerlockchange', change);
      try { const p = el.requestPointerLock(opt); if (p?.then) p.then(change, (e) => { this.refusal = e?.name || ''; if (opt && e?.name === 'NotSupportedError') this.raw = false; refuse(); }); else document.addEventListener('pointerlockerror', refuse); } catch { refuse(); }
    });
    return this.raw === false ? ask() : ask({ unadjustedMovement: true }).then((ok) => ok || ask()); // raw movement first, not every system has it
  }
  release() { if (document.pointerLockElement) document.exitPointerLock(); }
  /** Call once per rendered frame before the simulation. */
  tick(t) { this.now = t; }
  down(a) { return this.held.has(a); }
  /** True once if the action was pressed within the last `window` seconds. */
  take(a, window = 0.18) { const ok = this.peek(a, window); this.pressed.delete(a); return ok; }
  /** Same check without consuming the press. */
  peek(a, window = 0.18) { const p = this.pressed.get(a); return p !== undefined && this.now - p.t <= window; }
  /** Call while the hero cannot act: ability presses of the last `limit` seconds wait with him, so a tap in the middle of a dash is carried out right after it. */
  wait(limit = 0.5) { for (const a of ABILITIES) { const p = this.pressed.get(a); if (p && this.now - p.at <= limit) p.t = this.now; } }
  /** Seconds a press has been waiting for an answer, -1 if there is none. It is only forgotten by clear(): once it was carried out or refused. */
  age(a) { const p = this.pressed.get(a); return p ? this.now - p.t : -1; }
  /** Do not let a waiting press grow old. */
  keep(a) { const p = this.pressed.get(a); if (p) p.t = this.now; }
  clear(a) { this.pressed.delete(a); }
  look() { const r = [this.dx, this.dy]; this.dx = this.dy = 0; return r; }
  /** Wanted move direction in camera space: x right, z forward, length 0..1. */
  move() { let x = (this.held.has('right') ? 1 : 0) - (this.held.has('left') ? 1 : 0), z = (this.held.has('fwd') ? 1 : 0) - (this.held.has('back') ? 1 : 0); const l = Math.hypot(x, z); if (l > 1) { x /= l; z /= l; } return { x, z }; }
}
