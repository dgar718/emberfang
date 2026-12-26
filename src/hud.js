// Heads-up display: vector graphics redrawn from measurements of the reference. All sizes are pixels of a 1280x720 frame.
//   player bar bottom left, four diamond abilities bottom centre, thin cross reticle, and a small bar that floats over the beast.
import { glyph, shieldFill } from './glyphs.js';

// idle = interior when unused, on = interior while it is the active ability, hot = flat flash on use. fade = seconds the flash takes to die down.
const AB = [
  { name: 'dash', core: '#d6fffc', edge: '#28d7de', glow: '#0f93a0', idle: ['#0f2b31', '#060c0e'], on: ['#0f5a67', '#0a2f37'], band: '#46cdd4', hot: ['#8ce8e6', '#63cfd2'], gap: '#357c82', flash: '#92f1f4', fade: 0.46, keys: ['space', 'shift'] },
  { name: 'burst', core: '#ffd999', edge: '#f0913a', glow: '#c2560f', idle: ['#4a2611', '#1c0f08'], on: ['#f2a043', '#c26a22'], band: '#f3a53f', hot: ['#ffcf70', '#f2a541'], gap: '#8f5226', flash: '#ffc56a', fade: 0.3, keys: ['lmb', '2'] },
  { name: 'shield', core: '#a4f6f7', edge: '#3cc9d2', glow: '#0f8794', idle: ['#0f3a42', '#060e10'], on: ['#0f6470', '#0a323a'], band: '#3fc6cd', hot: ['#a3f3f0', '#62d8d6'], gap: '#3a9092', flash: '#86f0f2', fade: 0.6, keys: ['rmb', 'F'] },
  { name: 'vortex', core: '#f2bcff', edge: '#b86cf2', glow: '#6d1fd6', idle: ['#33106a', '#0d0618'], on: ['#8f2cc4', '#55148f'], band: '#b553ef', hot: ['#f8a4fb', '#d86cf2'], gap: '#9a48c6', flash: '#f49cfc', fade: 0.3, keys: ['Q', 'E'] },
];
const PEAK = 1.62, REST = 1.38, GROW = 0.2, SETTLE = 0.2, SHRINK = 0.17; // measured: pops in about 5 frames, settles, stays large until another ability is used
const D = (r) => `M0-${r} ${r} 0 0 ${r}-${r} 0Z`;
const MOUSE = (b) => `<path d="M-3.6-1.2V-2.2A3.6 3.4 0 0 1 3.6-2.2V2A3.6 3.4 0 0 1-3.6 2ZM-3.6-.8H3.6M0-.8V-5.4" fill="none"/><path d="${b ? 'M.5-1.3V-5A3.1 3 0 0 1 3.1-2.2V-1.3Z' : 'M-.5-1.3V-5A3.1 3 0 0 0-3.1-2.2V-1.3Z'}" stroke="none"/>`;
const KEY = { space: '<path d="M-4.6-1V2.4H4.6V-1" fill="none"/>', shift: '<path d="M0-4.8 4.6.1H2.1V4H-2.1V.1H-4.6Z" fill="none"/>', lmb: MOUSE(0), rmb: MOUSE(1) };
const mark = (k, side) => `<svg class="mk ${side}" viewBox="-10 -10 20 20"><circle r="8.5"/><g>${KEY[k] || `<text y="3.4">${k}</text>`}</g></svg>`;

/** Markup of one icon. Its still layers go into `art` as complete drawings; they are painted once into canvases, so that animating them is only opacity and scale. */
function icon(a, i, art) {
  const id = (n) => `${n}${i}`, body = (k) => (a.name === 'shield' ? `<path d="${shieldFill()}" fill="${k ? '#5fdcdc' : '#0f6e7c'}" opacity="${k ? 0.5 : 0.85}"/>` : a.name === 'vortex' && !k ? '<circle r="15" fill="#5a18b8" opacity=".85"/>' : '') + (a.name === 'burst' ? `<circle cx=".4" cy="12" r="3.6" fill="#fffbee" filter="url(#${id('s')})"/>` : '');
  const drawing = `<g filter="url(#${id('g')})" opacity=".95">${glyph(a.name, a.glow, 2.1)}</g>${body(0)}<g filter="url(#${id('s')})">${glyph(a.name, a.edge, 1.25)}</g>${glyph(a.name, a.core, 0.72)}`;
  const lively = a.name === 'burst' ? `<g filter="url(#${id('g')})">${glyph(a.name, '#ffe08a', 1.9)}</g><g filter="url(#${id('s')})">${glyph(a.name, '#fff0b0', 1.25)}</g>${body(0)}${glyph(a.name, '#fffef0', 0.85)}` : a.name === 'vortex' ? `<g filter="url(#${id('g')})">${glyph(a.name, '#c05cff', 2)}</g><g filter="url(#${id('s')})">${glyph(a.name, '#d98cff', 1.3)}</g>${glyph(a.name, '#fbe4ff', 0.8)}` : drawing;
  const frame = `<path d="${D(33.4)}" fill="none" stroke="#33322f" stroke-width="1.7"/><path d="${D(30.4)}" fill="none" stroke="url(#${id('m')})" stroke-width="2.6"/><path d="${D(29.9)}" fill="none" stroke="#b9b5ab" stroke-opacity=".5" stroke-width=".6"/>`;
  const defs = `<defs>
    ${['idle', 'on', 'hot'].map((k) => `<radialGradient id="${id(k)}"><stop offset="0" stop-color="${a[k][0]}"/><stop offset="1" stop-color="${a[k][1]}"/></radialGradient>`).join('')}
    <linearGradient id="${id('m')}" x2="0" y2="1"><stop offset="0" stop-color="#9d988d"/><stop offset=".5" stop-color="#77746d"/><stop offset="1" stop-color="#96918a"/></linearGradient>
    ${[['g', 2.6], ['s', 0.55], ['b', 1.1], ['h', 4.2]].map(([n, d]) => `<filter id="${id(n)}" x="-80%" y="-80%" width="260%" height="260%"><feGaussianBlur stdDeviation="${d}"/></filter>`).join('')}</defs>`;
  const pic = (cls, s) => { art.push([i, cls, (px) => `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="-60 -60 120 120">${defs}${s}</svg>`]); return `<canvas class="${cls}"></canvas>`; };
  return `<div class="ab" style="margin-left:calc(${(-107.8 + i * 71.7).toFixed(1)} * var(--u))"><div class="grow">${pic('back', `<path d="${D(33)}" fill="url(#${id('idle')})"/>`)}${pic('idle', drawing + frame)}${pic('on', `<path d="${D(38)}" fill="none" stroke="${a.band}" stroke-width="6" filter="url(#${id('h')})" opacity=".85"/><path d="${D(35.8)}" fill="none" stroke="${a.band}" stroke-width="3.4" filter="url(#${id('b')})"/><path d="${D(35.6)}" fill="none" stroke="${a.flash}" stroke-width="1.3" opacity=".75"/>
    <path d="${D(33)}" fill="url(#${id('on')})"/>${lively}${frame}`)}${pic('hot', `<path d="${D(42)}" fill="none" stroke="${a.band}" stroke-width="9" filter="url(#${id('h')})" opacity=".9"/><path d="${D(34)}" fill="${a.gap}"/><path d="${D(37.6)}" fill="none" stroke="${a.band}" stroke-width="5.6"/><path d="${D(37.4)}" fill="none" stroke="${a.flash}" stroke-width="3.4" filter="url(#${id('s')})"/><path d="${D(42.6)}" fill="none" stroke="${a.flash}" stroke-width="1.1" opacity=".5"/>
    <path d="${D(28.6)}" fill="url(#${id('hot')})" stroke="${a.flash}" stroke-width="1.5"/><g filter="url(#${id('g')})" opacity=".9">${glyph(a.name, a.flash, 1.6)}</g>${body(1)}${a.name === 'shield' ? glyph(a.name, '#d9fffd', 0.85) : glyph(a.name, '#fffef2', 1)}`)}
    <svg class="cool" viewBox="-60 -60 120 120"><defs><clipPath id="${id('c')}"><path d="${D(29)}"/></clipPath></defs><g clip-path="url(#${id('c')})"><rect class="shade" x="-32" y="-32" width="64" height="0" fill="#020506" fill-opacity=".62"/></g><path class="glint" d="${D(30)}" fill="#fff"/></svg></div>${mark(a.keys[0], 'l')}${mark(a.keys[1], 'r')}</div>`;
}
const PB = { outer: 'M12.5 1H222.5L209.5 18H.5Z', clip: 'M14.2 4.4H215L207.8 14.3H6.2Z', x: 10.4, w: 201 }, BB = { outer: 'M7.7.5H159.3L152.3 10.5H.7Z', clip: 'M8.2 2.6H155.8L151.8 8.4H4.2Z', x: 4.2, w: 151.6 };

export class Hud {
  constructor(root = document.body) {
    root.insertAdjacentHTML('beforeend', `<div id="hud"><svg id="pbar" viewBox="0 0 224 19"><defs><linearGradient id="pf" x2="0" y2="1"><stop offset="0" stop-color="#8cf2f8"/><stop offset=".22" stop-color="#55f2f4"/><stop offset=".45" stop-color="#1ae6e2"/><stop offset=".85" stop-color="#0dd7d1"/><stop offset="1" stop-color="#24c9c4"/></linearGradient><linearGradient id="pt" x2="0" y2="1"><stop offset="0" stop-color="#353835"/><stop offset="1" stop-color="#252725"/></linearGradient><clipPath id="pc"><path d="${PB.clip}"/></clipPath></defs>
      <path d="${PB.outer}" fill="url(#pt)" fill-opacity=".82" stroke="#1d1c19" stroke-opacity=".8" stroke-width="3.6"/><g clip-path="url(#pc)"><path class="ghost" d=""/><path class="fill" fill="url(#pf)" d=""/><path class="edge" d="" fill="none" stroke="#c8fffb" stroke-opacity=".75" stroke-width="1.6"/></g><path d="${PB.outer}" fill="none" stroke="#6f6d69" stroke-width="1.8"/><path d="M12.5 1 .5 18M222.5 1 209.5 18" stroke="#a3a19f" stroke-width="1.8" stroke-linecap="round"/></svg>
      <svg id="bbar" viewBox="0 0 160 11"><defs><linearGradient id="bf" x2="0" y2="1"><stop offset="0" stop-color="#f7a045"/><stop offset=".3" stop-color="#f98a14"/><stop offset=".75" stop-color="#ee7d10"/><stop offset="1" stop-color="#a85a1c"/></linearGradient><clipPath id="bc"><path d="${BB.clip}"/></clipPath></defs><path d="${BB.outer}" fill="#24130a" fill-opacity=".92"/><g clip-path="url(#bc)"><rect width="160" height="11" fill="#7a1814"/><rect class="bghost" height="11" fill="#eb130e"/><rect class="bfill" height="11" fill="url(#bf)"/><rect class="bred" height="11" fill="#e8260c"/></g><path d="${BB.outer}" fill="none" stroke="#c9bcae" stroke-opacity=".72" stroke-width="1"/></svg>
      ${AB.map((a, i) => icon(a, i, (this.art ||= []))).join('')}
      <svg id="ret" viewBox="-24 -24 48 48">${['sh', ''].map((k) => `<g class="${k}"><path d="M-19-0H-6M6 0H20M0-16V-6M0 6V16"/></g>`).join('')}<g class="lk"><path d="M0-10.5 10.5 0 0 10.5-10.5 0Z"/></g><g class="mark"><path d="M-11-11-5.5-5.5M11-11 5.5-5.5M-11 11-5.5 5.5M11 11 5.5 5.5"/></g></svg><div id="hint"></div></div><div id="screen" class="load show"><div class="card"></div></div><div id="dbg"></div>`);
    const $ = (s) => root.querySelector(s); this.el = $('#hud'); this.pbar = $('#pbar'); this.fill = $('#pbar .fill'); this.edge = $('#pbar .edge'); this.ghost = $('#pbar .ghost'); this.bbar = $('#bbar'); this.bfill = $('.bfill'); this.bred = $('.bred'); this.bghost = $('.bghost'); this.ret = $('#ret'); this.hintEl = $('#hint'); this.screenEl = $('#screen'); this.card = $('#screen .card'); this.dbg = $('#dbg');
    this.ab = [...root.querySelectorAll('.ab')].map((el) => ({ el, grow: el.querySelector('.grow'), idle: el.querySelector('.idle'), back: el.querySelector('.back'), on: el.querySelector('.on'), hot: el.querySelector('.hot'), shade: el.querySelector('.shade'), marks: [...el.querySelectorAll('.mk')] })); this.uses = [0, 0, 0, 0]; this.reset(); this._paint(); addEventListener('resize', () => this._paint());
  }
  /** Paint the icons at the size of the window; again when that changes. */
  async _paint() {
    const px = Math.max(48, Math.round(194.4 * this.unit() * Math.min(devicePixelRatio || 1, 2))); if (px === this.px) return; this.px = px;
    await Promise.all(this.art.map(async ([i, cls, draw]) => { const im = new Image(), c = this.ab[i][cls]; im.src = 'data:image/svg+xml,' + encodeURIComponent(draw(px)); await im.decode().catch(() => new Promise((ok) => { if (im.complete) ok(); else im.onload = im.onerror = ok; })); if (px !== this.px) return; c.width = c.height = px; c.getContext('2d').drawImage(im, 0, 0, px, px); }));
  }
  reset() {
    this.p = this.pt = 1; this.b = this.bg = this.bt = 1; this.bHold = 0; this.g0 = this.g1 = 0; this.gT = 9; this.active = -1; this.hintT = 0; this.ab.forEach((a) => { a.t = 9; a.from = 1; a.s = 1; a.peak = PEAK; a.flash = 0; a.left = 0; a.veil = a.glass = -1; a.key = ''; a.el.classList.remove('ready', 'deny'); a.shade.setAttribute('height', 0); }); this.ret.classList.remove('hot', 'hit', 'core', 'lock'); this._hot = this._lock = false; this.pbar.classList.remove('low', 'hit'); this.hintEl.classList.remove('show'); this._key = this._bkey = ''; this._bars(0); this._icons(0);
  }
  live(v) { this.el.classList.toggle('live', v); }
  _kick(el, cls) { el.classList.remove(cls); void el.getBoundingClientRect(); el.classList.add(cls); }

  /** Player bar 0..1. A sudden loss is cut away at once and its ghost fades in place; a slow drain just follows. */
  setPlayer(f) { if (f < this.pt - 0.03) { this.g1 = this.p; this.g0 = f; this.gT = 0; this.p = f; this._kick(this.pbar, 'hit'); } this.pt = f; const low = f < 0.25 && f > 0; if (low !== this._low) this.pbar.classList.toggle('low', (this._low = low)); }
  /** Beast's bar 0..1. The part just lost stays bright red for a moment, then drains away. */
  setBoss(f) { if (f < this.bt - 1e-4) this.bHold = Math.max(this.bHold, this.bg - f > 0.02 ? 0.12 : 0); else if (f > this.bt) this.bg = f; this.bt = f; }
  /** Position of the beast's bar in CSS pixels (its centre). It is not held inside the frame: it leaves with the beast. */
  placeBoss(x, y, visible) { const u = this.unit(); this.bbar.style.transform = `translate(${(x - 80 * u).toFixed(1)}px,${(y - 5.5 * u).toFixed(1)}px)`; const o = visible ? 1 : 0; if (o !== this._bo) this.bbar.style.opacity = this._bo = o; }
  unit() { return Math.min(innerWidth / 1280, innerHeight / 720); }

  _bars(dt) {
    const follow = (a, b, r) => (Math.abs(a - b) < 4e-4 ? b : a + (b - a) * (1 - Math.exp(-r * dt))); this.p = follow(this.p, this.pt, 18); this.b = follow(this.b, this.bt, 26); if ((this.bHold -= dt) < 0) this.bg = Math.max(this.b, this.bg - dt * Math.max(0.2, (this.bg - this.b) * 1.6)); this.gT += dt;
    const g = this.gT < 0.25 ? 1 - this.gT / 0.25 : 0, key = `${(this.p * 2000) | 0},${(g * 40) | 0}`, x = (f) => PB.x + PB.w * f, cut = (f) => `L${(x(f) + 1.3).toFixed(2)} 2L${(x(f) - 1.3).toFixed(2)} 17`;
    if (key !== this._key) { this._key = key; const on = this.p > 0.002, full = this.p > 0.995; this.fill.setAttribute('d', on ? `M0 2${full ? 'L224 2L224 17' : cut(this.p)}L0 17Z` : ''); this.edge.setAttribute('d', on && !full ? 'M' + cut(this.p).slice(1) : ''); this.ghost.setAttribute('d', g > 0 ? `M${x(this.g0).toFixed(2)} 2${this.g1 > 0.995 ? 'L224 2L224 17' : cut(this.g1)}L${x(this.g0).toFixed(2)} 17Z` : ''); const m = (a, b) => Math.round(b + (a - b) * g * g); this.ghost.setAttribute('fill', `rgb(${m(19, 45)},${m(131, 62)},${m(158, 67)})`); this.ghost.setAttribute('opacity', Math.min(1, g * 2.2).toFixed(2)); }
    const bkey = `${(this.b * 1200) | 0},${(this.bg * 1200) | 0}`; if (bkey !== this._bkey) { this._bkey = bkey; const w = (f) => (f <= 0 ? 0 : BB.x + BB.w * f).toFixed(2); this.bfill.setAttribute('width', w(this.b)); this.bred.setAttribute('width', w(this.b)); this.bred.setAttribute('opacity', (0.62 * Math.max(0, 0.75 - this.b) / 0.75).toFixed(2)); this.bghost.setAttribute('width', w(this.bg)); }
  }
  _icons(dt) {
    const u = this.unit(); this.ab.forEach((a, i) => {
      a.t += dt; const veil = a.left > 0 ? Math.min(1, Math.max(0, (i === this.active ? a.t - [0.3, 0.9, 0.9, 2.3][i] : 1) / [0.15, 0.5, 0.5, 0.5][i])) : 0; if (veil !== a.veil) a.shade.style.opacity = (a.veil = veil).toFixed(2);
      const pop = this.active >= 0 && Math.abs(i - this.active) === 1 && this.uses[this.active] > 0 ? this.ab[this.active].t : 9, glass = pop < 0.65 ? Math.min(1, pop / 0.1, (0.65 - pop) / 0.2) : 0; if (glass !== a.glass) a.back.style.opacity = (1 - 0.72 * (a.glass = glass)).toFixed(2);
      const act = i === this.active, k = Math.min(1, a.t / GROW); a.s = act ? (a.t < GROW ? a.from + (a.peak - a.from) * (1 - (1 - k) ** 2) : REST + (a.peak - REST) * Math.exp(-(a.t - GROW) / SETTLE)) : 1 + (a.from - 1) * Math.max(0, 1 - a.t / SHRINK);
      const lit = act ? (a.t < 0.1 && a.from < 1.05 ? a.t / 0.1 : 1) : Math.max(0, 1 - a.t / SHRINK) * (a.from > 1.02 ? 1 : 0), hot = act && a.flash > 0 ? a.flash * (a.t < 0.12 ? a.t / 0.12 : a.t < 0.3 ? 1 : Math.exp(-(a.t - 0.3) / AB[i].fade)) : 0, key = `${a.s.toFixed(3)},${lit.toFixed(2)},${hot.toFixed(2)},${u.toFixed(3)},${this.uses[i] < 2 ? 1 : 0}`; if (key === a.key) return; a.key = key;
      a.grow.style.transform = `scale(${(a.s / PEAK).toFixed(4)})`; a.on.style.opacity = lit.toFixed(2); a.hot.style.opacity = hot < 0.01 ? 0 : hot.toFixed(2); a.el.style.zIndex = act ? 3 : lit > 0 ? 2 : 1;
      // button marks: under the active icon as in the reference; also under the others until they have been used twice, so the controls can be learnt in play
      const e = Math.min(1, Math.max(0, (a.s - 1) / (REST - 1))), o = Math.max(lit, this.uses[i] < 2 ? 0.8 : 0), dx = 11.5 + 10 * e, dy = 40.5 + 5.5 * e; a.marks.forEach((m, j) => { m.style.transform = `translate(${((j ? dx : -dx) * u).toFixed(1)}px,${(dy * u).toFixed(1)}px)`; m.style.opacity = o.toFixed(2); });
    });
  }
  update(dt) { this._bars(dt); this._icons(dt); if (this.hintT > 0 && (this.hintT -= dt) <= 0) this.hintEl.classList.remove('show'); }

  /** An ability fired: its icon grows, flashes and stays enlarged until another one is used. pop = false keeps a held ability quiet. */
  ability(i, pop = true) {
    if (this.active !== i) { this.ab.forEach((a, k) => { if (k === i || k === this.active) { a.from = a.s; a.t = 0; } }); this.active = i; const a = this.ab[i]; a.peak = PEAK; a.flash = 1; } else if (pop) { const a = this.ab[i]; a.from = a.s; a.t = 0; a.peak = 1.5; a.flash = 0.75; } else return; this.uses[i]++;
  }
  deny(i) { this._kick(this.ab[i].el, 'deny'); }
  /** left = remaining fraction of the cooldown, 0 = ready. The reference shows none, so the shade stays soft and waits until the flash is over. */
  cooldown(i, left) { const q = Math.round(left * 60), a = this.ab[i]; if (q === a.left) return; if (q === 0 && a.left > 0) this._kick(a.el, 'ready'); a.left = q; a.shade.setAttribute('height', (64 * left).toFixed(1)); }
  aim(hot, locked) { if (hot !== this._hot) this.ret.classList.toggle('hot', (this._hot = hot)); if (locked !== this._lock) this.ret.classList.toggle('lock', (this._lock = locked)); }
  hitMark(core) { this.ret.classList.toggle('core', !!core); this._kick(this.ret, 'hit'); }
  hint(text, t = 2.5) { this.hintEl.textContent = text; this.hintEl.classList.add('show'); this.hintT = t; }

  progress(f, text) { if (this.failed) return; clearTimeout(this.slow); this.slow = setTimeout(() => { this.card.querySelector('p').textContent = 'This is taking long. You can wait or reload the page.'; }, 30000); const i = this.card.querySelector('.bar i'); if (!i) { this.card.className = 'card'; this.card.innerHTML = '<h1>EMBERFANG</h1><div class="rule"></div><p></p><div class="bar"><i></i></div>'; return this.progress(f, text); } i.style.transform = `scaleX(${f})`; if (text) this.card.querySelector('p').textContent = text; }
  screen(name, d = {}) {
    clearTimeout(this.slow); const s = this.screenEl; s.classList.remove('load'); if (!name) { s.classList.remove('show'); return; } s.classList.add('show'); this.card.className = 'card ' + name; const rule = '<div class="rule"></div>';
    const keys = '<div class="keys"><div><b>W A S D</b>Move</div><div><b>Mouse</b>Look and aim</div><div><b>Space / Shift</b>Dash aside from the leap</div><div><b>Left button</b>Blast, hold to keep firing</div><div><b>Right button / F</b>Shield, hold to block fire</div><div><b>Q / E</b>Vortex</div><div><b>1 2 3 4</b>The same four abilities</div><div><b>Tab</b>Lock on to the beast</div><div><b>Esc</b>Pause</div><div><b>R</b>Restart, when paused</div><div><b>M</b>Sound on / off</div><div><b>- &nbsp;+</b>Mouse speed</div></div>';
    this.card.innerHTML = { start: `<h1>EMBERFANG</h1>${rule}<p>Dash the leap. Shield the fire. Strike the burning core while it is exposed.</p>${keys}<div class="go">CLICK TO FIGHT</div>`, pause: `<h1>PAUSED</h1>${rule}${keys}<div class="go">CLICK TO RESUME</div><p>Press R to restart the fight</p>`,
      win: `<h1>VICTORY</h1>${rule}<p>The beast has gone cold. ${d.line || ''}</p><div class="go">PRESS R OR CLICK TO FIGHT AGAIN</div>`, lose: `<h1>DEFEATED</h1>${rule}<p>${d.line || ''}</p><div class="go">PRESS R OR CLICK TO TRY AGAIN</div>` }[name] || '';
  }
  /** The line that asks for a click, while the browser has not handed over the mouse yet. */
  wait(on) { const g = this.card.querySelector('.go'); if (!g || !!g.dataset.text === on) return; if (on) { g.dataset.text = g.textContent; g.textContent = 'ONE MOMENT'; } else { g.textContent = g.dataset.text; delete g.dataset.text; } }
  /** final: the start has failed. Parts that are still building must not write over the message. */
  error(msg, final, advice = 'Please reload the page.') { if (this.failed) return; this.failed = !!final; clearTimeout(this.slow); this.screenEl.classList.add('show'); this.card.innerHTML = '<h1>ERROR</h1><div class="rule"></div><div class="err"></div><p></p>'; this.card.querySelector('.err').textContent = msg; this.card.querySelector('p').textContent = advice; }
}
