import * as THREE from 'three';
import { QUALITY } from '../app.js';
import { WEATHER, SKY_PRESETS } from '../game/environment.js';
import { EXPERIENCES } from '../game/experiences.js';
import { CHAPTERS } from '../camera/cruise.js';
import { DEFAULT_BINDINGS, ACTION_GROUPS } from '../camera/controllers.js';
import { t, fmtMoney, fmtClockHM, keyLabel, langSwitchHTML, bindLangSwitches } from '../i18n/i18n.js';

// ----------------------------------------------------------------------------
// Game Control Center: a schema-driven in-game console. Every row is bound to
// a real setter on the running game; values persist with the player's settings.
// ----------------------------------------------------------------------------

const ICONS = {
  play: '<path d="M12 4.5a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4ZM9 21l1.6-6.4L8.5 12l1.2-3.2h4.6l2.2 3.4 2.5.8M14 21l-1.2-5.5"/>',
  camera: '<path d="M4 8h3l1.6-2.2h6.8L17 8h3v11H4zM12 11.2a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"/>',
  world: '<path d="M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18ZM3.6 9h16.8M3.6 15h16.8M12 3c-2.6 2.6-3.6 5.6-3.6 9s1 6.4 3.6 9M12 3c2.6 2.6 3.6 5.6 3.6 9s-1 6.4-3.6 9"/>',
  events: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z"/>',
  graphics: '<path d="M3 5h18v12H3zM8 21h8M12 17v4M7 13l3-3 2.5 2.5L17 8"/>',
  audio: '<path d="M4 9.5h3.5L12 5v14l-4.5-4.5H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  game: '<path d="M7 9v4M5 11h4M15.5 10.5h.01M18 12.5h.01M6 6h12a4 4 0 0 1 4 4l-.6 5.6A3 3 0 0 1 16 17l-1.5-2h-5L8 17a3 3 0 0 1-5.4-1.4L2 10a4 4 0 0 1 4-4Z"/>',
  vehicles: '<path d="M4 15l1.6-5A2 2 0 0 1 7.5 8.6h9a2 2 0 0 1 1.9 1.4L20 15v3h-2.5M4 15v3h2.5M4 15h16M7.5 18a1.5 1.5 0 1 0 0 .1M16.5 18a1.5 1.5 0 1 0 0 .1"/>',
  gear: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8Z"/>',
  missions: '<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>',
  controls: '<path d="M3 7h18v10H3zM6.5 10.5h1M10 10.5h1M13.5 10.5h1M17 10.5h1M7 14h10"/>',
};
const TABS = [
  ['play', 'Character'], ['camera', 'Camera'], ['world', 'Sky & World'], ['events', 'Experiences'],
  ['vehicles', 'Vehicles'], ['gear', 'Gear'], ['missions', 'Missions'],
  ['graphics', 'Graphics'], ['audio', 'Audio'], ['game', 'System'], ['controls', 'Controls'],
];
const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;
const fmtHour = (h) => fmtClockHM(Math.floor(h) % 24, Math.floor((h % 1) * 60));
const keyName = (c) => keyLabel(c);

export const GFX_DEFAULT = { renderScale: 1, adaptive: false, shadow: 'auto', refl: 'auto', aa: 'auto', ao: 'auto', bloom: true, bloomStrength: 0.44, dof: true, film: false, aniso: 16, effects: 'auto', clouds: true, exposure: 1, traffic: 1, crowd: 1 };

// ---------------------------------------------------------------- graphics plumbing
export function applyGraphics(app, gfx) {
  const Q = QUALITY[app.qualityKey];
  const g = { ...GFX_DEFAULT, ...gfx };
  // render scale + adaptive bounds
  app.adaptive = !!g.adaptive;
  app.resMax = g.renderScale;
  app.resMin = Math.min(g.renderScale, 0.85);
  if (!g.adaptive || (app.resScale ?? 1) > g.renderScale) app.resScale = g.renderScale;
  app.applyResolution(false);
  // shadows
  const sh = g.shadow === 'auto' ? Q.shadow : Number(g.shadow);
  app.shadowsOn = sh > 0;
  app.sunLight.castShadow = true;
  if (sh > 0 && app.sunLight.shadow.mapSize.x !== sh) {
    app.sunLight.shadow.mapSize.set(sh, sh);
    app.sunLight.shadow.map?.dispose();
    app.sunLight.shadow.map = null;
  }
  if (!app.shadowsOn && app.sunLight.shadow.map) { app.renderer.shadowMap.needsUpdate = true; }
  // planar reflections
  const rs = g.refl === 'auto' ? Q.reflection : Number(g.refl);
  app.reflection.enabled = rs > 0;
  if (rs > 0) app.reflection.scale = rs;
  app.worldUniformsRefl(rs > 0);
  // anti-aliasing
  const aa = g.aa === 'auto' ? Q.aa : g.aa;
  const P = app.post;
  P.setAA(aa);
  // post
  P.gtao.enabled = g.ao === 'auto' ? !!Q.ao : g.ao === 'on';
  P.bloom.enabled = !!g.bloom;
  // 0.36 was the old default: saved settings that never changed it get the new look
  P.bloomUser = (g.bloomStrength === 0.36 || g.bloomStrength === 0.48) ? 0.44 : g.bloomStrength;
  P.allowDof = !!g.dof;
  // "film look" is opt-in: grain and lens fringing cost clarity
  P.grade.uniforms.uGrain.value = g.film ? 0.02 : 0;
  P.vignetteBase = g.film ? 0.32 : 0.18;
  P.grade.uniforms.uCA.value = g.film ? 0.0008 : 0;
  app.exposureMul = g.exposure;
  // detail view distance (scanned props / landscape detail) and texture quality
  if (app.scatter) app.scatter.viewScale = (Q.props ?? 1) * (g.viewDist ?? 1);
  const tq = g.texQ && g.texQ !== 'auto' ? g.texQ : Q.tex;
  if (app.assets && app.assets.texQ !== tq) { app.assets.texQ = tq; app.assets.loadSurfaces(tq).catch(() => {}); }
  // texture filtering
  const an = Math.min(app.renderer.capabilities.getMaxAnisotropy(), g.aniso);
  const seen = new Set();
  app.scene.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of ms) {
      if (!m) continue;
      for (const k of ['map', 'normalMap', 'roughnessMap']) {
        const t = m[k];
        if (t && !seen.has(t) && t.anisotropy !== an) { seen.add(t); t.anisotropy = an; t.needsUpdate = true; }
      }
    }
  });
  // effects (volumetrics, clouds, rain density)
  const fxLevel = g.effects === 'auto' ? app.qualityKey : g.effects;
  const FX = { ultra: [0.6, 80, 9000], high: [0.5, 60, 7500], balanced: [0.4, 36, 5500], low: [0.25, 0, 3000] }[fxLevel] || [0.5, 60, 7500];
  app.clouds.scale = FX[0];
  { const db = app.renderer.getDrawingBufferSize(new THREE.Vector2()); app.clouds.setSize(db.x, db.y); }
  app.volumeBudget = FX[1];
  app.weather.rainGeo.instanceCount = FX[2];
  app.cloudsOn = !!g.clouds;
  // population
  app.traffic.limit = Math.round(Q.cars * g.traffic);
  for (const c of app.traffic.cars) if (c.id >= app.traffic.limit) c.active = false;
  app.peds.limit = Math.round(Q.peds * g.crowd);
  for (const p of app.peds.peds) if (p.order >= app.peds.limit) p.active = false;
  app.resize();
}

// ---------------------------------------------------------------- the panel
export class ControlCenter {
  constructor(ctx) {
    this.ctx = ctx; // { app, settings, save, applySettings, actions }
    this.tab = 'play';
    this.open = false;
    this.root = document.getElementById('control-center');
    this.root.innerHTML = `
      <div class="cc-shell" role="dialog">
        <nav class="cc-rail">${TABS.map(([k]) => `<button type="button" data-tab="${k}">${svg(k)}<span></span></button>`).join('')}</nav>
        <div class="cc-main">
          <header class="cc-head">
            <div><p class="cc-eyebrow"></p><h2 class="cc-title"></h2></div>
            <div class="cc-status"><span class="cc-chip" data-s="cam"></span><span class="cc-chip" data-s="sky"></span><span class="cc-chip" data-s="fps"></span></div>
            <div class="cc-lang"></div>
            <button type="button" class="cc-close">×</button>
          </header>
          <div class="cc-body"></div>
          <footer class="cc-foot"><span><kbd>Tab</kbd> <i data-f="close"></i></span><span><kbd>Esc</kbd> <i data-f="back"></i></span><span class="cc-pad"></span></footer>
        </div>
      </div>`;
    this.body = this.root.querySelector('.cc-body');
    // the scroll container takes focus when the Control Center opens, so the
    // wheel, trackpad, Page Up/Down, Home/End, arrows and Space all scroll it
    this.body.tabIndex = -1;
    addEventListener('keydown', (e) => {
      if (!this.open || this.capture) return;
      const tg = e.target, form = tg instanceof HTMLInputElement || tg instanceof HTMLSelectElement || tg instanceof HTMLTextAreaElement;
      const B = this.body, page = B.clientHeight * 0.85;
      // key names first (some input methods leave e.code empty), then codes
      const k = { ' ': 'Space', Spacebar: 'Space' }[e.key] || (['PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key) ? e.key : e.code);
      const d = { PageDown: page, PageUp: -page, ArrowDown: 60, ArrowUp: -60, Space: e.shiftKey ? -page : page }[k];
      if (k === 'Home' || k === 'End') { if (form) return; B.scrollTo({ top: k === 'Home' ? 0 : B.scrollHeight }); }
      else if (d != null) { if (form || (k.startsWith('Arrow') && tg instanceof HTMLButtonElement && tg.closest('.cc-rail'))) return; B.scrollBy({ top: d }); }
      else return;
      e.preventDefault(); e.stopImmediatePropagation();
    }, true);
    // gamepad: left stick / d-pad scrolls while the Control Center is open
    let lastT = 0;
    const padLoop = (t) => {
      if (this.open) {
        const dt = Math.min(0.05, (t - lastT) / 1000 || 0); lastT = t;
        const v = this.ctx.app.input?.pad?.uiScroll || 0;
        if (v) this.body.scrollTop += v * 1100 * dt;
        requestAnimationFrame(padLoop);
      }
    };
    this.startPad = () => { lastT = performance.now(); requestAnimationFrame(padLoop); };
    this.root.querySelector('.cc-close').addEventListener('click', () => this.toggle(false));
    this.root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => this.show(b.dataset.tab)));
    this.root.addEventListener('pointerdown', (e) => { if (e.target === this.root) this.toggle(false); });
    this.capture = null;
    addEventListener('keydown', (e) => {
      if (!this.capture) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const { action, slot } = this.capture;
      this.capture = null;
      if (e.code !== 'Escape') {
        const B = this.ctx.app.input.bindings;
        B[action] = [...(B[action] || [])];
        B[action][slot] = e.code;
        this.ctx.settings.bindings = B;
        this.ctx.save();
      }
      this.render();
    }, true);
    setInterval(() => { if (this.open) this.status(); }, 500);
  }

  toggle(on = !this.open) {
    const A = this.ctx.app;
    this.open = on;
    this.root.hidden = !on;
    document.body.classList.toggle('cc-open', on);
    A.input.block('cc', on);
    if (on) {
      if (document.pointerLockElement) document.exitPointerLock();
      this.render();
      this.body.focus({ preventScroll: true });
      this.startPad?.();
    } else {
      this.capture = null;
      this.ctx.onClose?.();
    }
  }

  show(tab) {
    const changed = tab !== this.tab;
    this.tab = tab;
    this.render();
    if (changed) { this.body.style.scrollBehavior = 'auto'; this.body.scrollTop = 0; this.body.style.scrollBehavior = ''; }
  }

  status() {
    const A = this.ctx.app;
    const cam = t(`hud.cam.${A.mode === 'explore' && A.heroCam.firstPerson ? 'first' : A.mode}`);
    const q = this.root.querySelector.bind(this.root);
    q('[data-s="cam"]').textContent = cam;
    q('[data-s="sky"]').textContent = `${t(`sky.${A.env.preset}`)[0]} · ${fmtHour(A.env.clock / 60)}`;
    q('[data-s="fps"]').textContent = t('cc.status.fps', { n: Math.round(A.fps || 0) });
    q('.cc-pad').textContent = A.input.pad.connected ? t('cc.pad') : '';
  }

  // ------------------------------------------------------------ schema
  sections() {
    const { app: A, settings: S, save, applySettings, actions } = this.ctx;
    const set = (k, v) => { S[k] = v; save(); applySettings(); };
    const gset = (k, v) => { S.gfx = { ...GFX_DEFAULT, ...S.gfx, [k]: v }; save(); applyGraphics(A, S.gfx); };
    const G = () => ({ ...GFX_DEFAULT, ...S.gfx });
    const B = A.input.bindings;
    const T = (k, v) => t(`cc.${k}`, v);
    const pct = (v) => `${Math.round(v * 100)}%`;
    const H = A.hero;
    const where = () => { const l = A.layout.locationName(H.pos.x, H.pos.z); return `${t(`district.${l.district}`) || l.district} · ${t(`streets.${l.street}`) || l.street}`; };
    const camMode = A.mode === 'drone' ? 'free' : A.mode === 'cruise' ? 'cruise' : A.mode === 'play' ? 'car' : A.heroCam.firstPerson ? 'first' : 'third';
    const done = (r, okKey) => { if (r) { A.ui.toast(T(okKey)); this.toggle(false); } else A.ui.toast(T('tp.none')); };
    const tabs = {
      play: [
        { title: T('sec.player'), note: A.mode === 'drone' ? T('tp.noteFree') : T('tp.note'), rows: [
          { type: 'info', label: T('tp.where'), value: `${where()} · ${Math.round(H.pos.x)}, ${Math.round(H.pos.z)} · ${T(`tp.cam.${camMode}`)} · ${T('tp.health')} ${Math.round(H.hp)}%` },
          { type: 'buttons', label: T('tp.teleport'), buttons: [
            A.mode === 'drone'
              ? [T('tp.toView'), () => done(A.teleportToView(), 'tp.done')]
              : [T('tp.enterFree'), () => { actions.camera('free'); this.toggle(false); A.ui.toast(T('tp.freeHint')); }],
            [T('tp.back'), () => { const b = A.lastTeleportFrom; if (!b || b.loc !== A.locationKey()) { A.ui.toast(T('tp.noBack')); return; } done(A.teleportPlayer(b.x, b.z, b.yaw, { maxR: 12 }), 'tp.doneBack'); }],
          ] },
          { type: 'buttons', label: T('tp.recover'), buttons: [
            [T('tp.safe'), () => { const s = A.lastSafe; if (!s || s.loc !== A.locationKey()) { A.ui.toast(T('tp.noSafe')); return; } done(A.teleportPlayer(s.x, s.z, s.yaw, { maxR: 8 }), 'tp.doneSafe'); }],
            [T('tp.unstuck'), () => done(A.teleportPlayer(H.pos.x, H.pos.z, H.yaw, { maxR: 30 }), 'tp.doneUnstuck')],
            [T('tp.respawn'), () => { const r = A.respawnPoint(); done(A.teleportPlayer(r.x, r.z, r.yaw, { maxR: 40 }), 'tp.doneRespawn'); }],
          ] },
        ] },
        { title: T('sec.movement'), rows: [
          { type: 'toggle', label: T('alwaysRun'), hint: T('alwaysRunHint'), get: () => S.alwaysRun, set: (v) => set('alwaysRun', v) },
          { type: 'info', label: T('controlsInfo'), value: [['forward', 'back', 'left', 'right'], ['run'], ['jump'], ['crouch'], ['interact'], ['drive'], ['aim'], ['fire'], ['wheel']].map((g) => `${g.map((a) => keyName(B[a][0])).join('')} ${g.length > 1 ? T('sec.movement') : t(`actions.${g[0]}`)}`).join(' · ') },
        ] },
        { title: T('sec.view'), rows: [
          { type: 'seg', label: T('perspective'), options: [['third', T('third')], ['first', T('first')]], get: () => (A.heroCam.firstPerson ? 'first' : 'third'), set: (v) => { set('firstPerson', v === 'first'); actions.camera(v); } },
          { type: 'range', label: T('fpFov'), min: 65, max: 110, step: 1, unit: '°', get: () => S.fpFov, set: (v) => set('fpFov', v) },
          { type: 'range', label: T('sens'), min: 0.3, max: 2.5, step: 0.05, get: () => S.sens, set: (v) => set('sens', v) },
          { type: 'range', label: T('sensY'), min: 0.3, max: 2, step: 0.05, unit: '×', get: () => S.sensY, set: (v) => set('sensY', v) },
          { type: 'range', label: T('lookSmooth'), min: 0, max: 1, step: 0.05, fmt: pct, get: () => S.lookSmooth, set: (v) => set('lookSmooth', v) },
          { type: 'range', label: T('headBob'), min: 0, max: 1, step: 0.05, fmt: pct, get: () => S.headBob, set: (v) => set('headBob', v) },
          { type: 'toggle', label: T('invert'), get: () => S.invertY, set: (v) => set('invertY', v) },
        ] },
        { title: T('fpNote'), rows: [
          { type: 'range', label: T('camDist'), min: 1.8, max: 10, step: 0.1, unit: ' m', get: () => S.camDist, set: (v) => set('camDist', v) },
          { type: 'range', label: T('shoulder'), min: -0.8, max: 0.8, step: 0.05, unit: ' m', get: () => S.shoulder, set: (v) => set('shoulder', v) },
          { type: 'range', label: T('fov'), min: 45, max: 75, step: 1, unit: '°', get: () => S.fov, set: (v) => set('fov', v) },
          { type: 'range', label: T('smooth'), min: 0.5, max: 3, step: 0.1, get: () => S.camSmooth, set: (v) => set('camSmooth', v) },
        ] },
      ],
      camera: [
        { title: T('sec.mode'), rows: [
          { type: 'cards', cols: 3, options: ['third', 'first', 'free', 'cruise', 'director'].map((k) => [k, ...T(`modes.${k}`), { third: '◉', first: '◎', free: '✧', cruise: '▶', director: '⌘' }[k]]),
            get: () => (A.mode === 'cruise' ? 'cruise' : A.mode === 'drone' ? 'free' : A.mode === 'director' ? 'director' : A.heroCam.firstPerson ? 'first' : 'third'), set: (v) => { actions.camera(v); this.render(); } },
        ] },
        { title: T('sec.free'), rows: [
          { type: 'range', label: T('flySpeed'), min: 0.25, max: 4, step: 0.05, unit: '×', get: () => S.freeSpeed, set: (v) => set('freeSpeed', v) },
          { type: 'range', label: T('sens'), min: 0.3, max: 2.5, step: 0.05, get: () => S.freeSens, set: (v) => set('freeSens', v) },
          { type: 'range', label: T('smooth'), min: 0.5, max: 3, step: 0.1, get: () => S.freeSmooth, set: (v) => set('freeSmooth', v) },
        ] },
        { title: T('sec.cruise'), rows: [
          { type: 'buttons', label: T('tour'), buttons: [
            [T('tourStart'), () => actions.cruise(0)],
            [A.cruise.observe ? T('tourResume') : T('tourHover'), () => { if (A.mode === 'cruise') { A.cruise.toggleObserve(); this.render(); } }],
            [T('tourTake'), () => { if (A.mode === 'cruise') actions.exploreHere(); }],
          ] },
          { type: 'select', label: T('chapter'), options: t('chapters').map((c, i) => [String(i), `${i + 1}. ${c[0]}`]), get: () => String(Math.max(0, A.cruise.chapter)), set: (v) => actions.cruiseChapter(Number(v)) },
          { type: 'range', label: T('tourSpeed'), min: 0.5, max: 3, step: 0.05, unit: '×', get: () => S.cruiseSpeed, set: (v) => set('cruiseSpeed', v) },
        ] },
      ],
      world: [
        { title: T('sec.sky'), rows: [
          { type: 'cards', cols: 3, thumbs: true, options: Object.entries(SKY_PRESETS).map(([k, p]) => [k, ...t(`sky.${k}`), p.icon, `assets/previews/sky_${k}.jpg`]), get: () => A.env.preset, set: (v) => { A.env.applyPreset(v); S.skyPreset = v; save(); if (v === 'aurora') A.career.unlock('aurora'); this.render(); } },
        ] },
        { title: T('sec.time'), rows: [
          { type: 'range', label: T('timeOfDay'), min: 17, max: 26, step: 0.05, fmt: (v) => fmtHour(v), get: () => A.env.clock / 60, set: (v) => { A.env.clock = v * 60; if (A.env.preset !== 'dynamic') { A.env.preset = 'dynamic'; A.env.hold = S.timescale === 0; A.env.locked = false; } }, live: true },
          { type: 'seg', label: T('timeFlow'), options: ['0', '0.5', '1', '2.5', '8'].map((k) => [k, T(`flow.p${k.replace('.', '')}`)]), get: () => String(S.timescale), set: (v) => { set('timescale', Number(v)); A.env.hold = Number(v) === 0; } },
          { type: 'seg', label: T('weather'), options: [['auto', t('weather.auto')], ...Object.keys(WEATHER).map((k) => [k, t(`weather.${k}`)])], get: () => S.weather, set: (v) => { set('weather', v); } },
        ] },
        { title: T('sec.festival'), rows: [
          { type: 'buttons', label: T('fwStyle'), buttons: ['city', 'waterfront', 'night', 'golden', 'holiday'].map((k) => [T(`fwS.${k}`), () => { A.fireworks.show(A.camera.position, 75, k); }]) },
          { type: 'buttons', label: T('fireworks'), buttons: [
            [T('fwShow'), () => actions.fireworks(60)],
            [T('fwSalvo'), () => actions.fireworks(14)],
            [T('fwLanterns'), () => A.fireworks.releaseLanterns(new THREE.Vector3(470, 1, 150), 60)],
          ] },
        ] },
      ],
      events: [
        { title: T('sec.exp'), note: T('note.exp'), rows: [
          { type: 'cards', cols: 2, big: true, thumbs: true, options: EXPERIENCES.map((x) => [x.key, t(`exp.${x.key}.title`), t(`exp.${x.key}.blurb`), x.icon, `assets/previews/exp_${x.key}.jpg`, t(`exp.${x.key}.where`)]), get: () => A.experiences.cur?.key, set: (v) => { actions.experience(v); } },
        ] },
      ],
      vehicles: [
        { title: T('sec.myCar'), rows: [
          { type: 'info', label: T('curCar'), value: `${t(`vehicles.${A.player.vid}`)} · ${t(`vehicleClass.${A.player.stats.cls}`)} · ${t('car.condition')} ${Math.round(A.player.condition)}%` },
          { type: 'info', label: T('collection'), value: A.career.vehicles.map((k) => t(`vehicles.${k}`)).join(' · ') },
          { type: 'buttons', label: t('garage.title'), buttons: [
            [T('openGarage'), () => { this.toggle(false); A.ui.openHub('garage'); }],
            [t('garage.deliver', { price: fmtMoney(80) }), () => { if (A.mode !== 'explore') return; if (A.career.spend(80)) { A.deliverCar(A.career.selected || 'gt', A.career.paints?.[A.career.selected]); this.toggle(false); } }],
          ] },
        ] },
        { title: T('sec.driving'), rows: [
          { type: 'seg', label: T('units'), options: [['kmh', 'km/h'], ['mph', 'mph']], get: () => S.units || 'kmh', set: (v) => set('units', v) },
          { type: 'seg', label: T('carView'), options: [['0', T('carChase')], ['1', T('carFar')], ['2', T('carBumper')], ['3', T('carCine')]], get: () => String(S.carView ?? 0), set: (v) => { set('carView', Number(v)); A.chase.view = Number(v); } },
          { type: 'info', label: T('carKeys'), value: ['drive', 'handbrake', 'horn', 'lights', 'carCamera'].map((a) => `${keyName(B[a][0])} ${t(`actions.${a}`)}`).join(' · ') },
        ] },
      ],
      gear: [
        { title: t('hub.weapons'), rows: ['pistol', 'smg', 'shotgun', 'rifle'].map((k) => {
          const W = A.combat, own = W.owned[k];
          return { type: 'buttons', label: `${t(`weapons.${k}.name`)}${own ? ` · ${W.ammo[k].mag}/${W.ammo[k].reserve}` : ''}`, hint: own ? t(`weapons.${k}.desc`) : t('hub.notOwned'), buttons: own ? [[W.current === k ? t('hub.equipped') : t('hub.equip'), () => { W.equip(k); this.render(); }]] : [] };
        }).concat([{ type: 'buttons', label: T('unarmed'), buttons: [[T('holster'), () => { A.combat.equip('unarmed'); this.render(); }]] }]) },
        { title: t('hub.outfit'), rows: [{ type: 'info', label: t('hub.outfit'), value: t(`outfits.${A.career.outfit}`) }, { type: 'info', label: t('hub.wallet'), value: fmtMoney(A.career.money) }] },
      ],
      missions: [
        { title: t('hub.active'), rows: A.missions.active ? [
          { type: 'info', label: t(`missions.${A.missions.active.d.id}.title`), value: A.missions.objective()?.text || '' },
          { type: 'buttons', label: '', buttons: [[t('missions.abandon'), () => { A.missions.fail('missions.abandoned'); this.render(); }]] },
        ] : [{ type: 'info', label: '', value: t('hub.noActive') }] },
        { title: t('hub.side'), rows: A.missions.defs.map((d) => ({ type: 'buttons', label: t(`missions.${d.id}.title`), hint: `${t(`missionType.${d.type}`)}${A.career.done[d.id] ? ' · ✓ ' + t('missions.completedOnce') : ''}${d.requires && !d.requires() ? ' · ' + t('missions.locked') : ''}`, buttons: [[t('hub.setRoute'), () => { A.userWaypoint = { x: d.giver.x, z: d.giver.z }; A.ui.toast(t('hub.waypointSet')); }]] })) },
        { title: T('sec.progress'), rows: [
          { type: 'info', label: t('hub.achievements'), value: `${Object.keys(A.career.achievements).length}` },
          { type: 'info', label: t('act.postcardTitle'), value: A.activities.unlockedCards ? `${A.activities.foundCount()} / 16` : T('lockedHarbor') },
          { type: 'buttons', label: '', buttons: [[T('openJournal'), () => { this.toggle(false); A.ui.openHub('missions'); }], [t('hub.map'), () => { this.toggle(false); A.ui.openHub('map'); }]] },
        ] },
      ],
      graphics: [
        { title: T('sec.preset'), rows: [
          { type: 'seg', label: T('quality'), options: ['ultra', 'high', 'balanced', 'low'].map((k) => [k, T(`q.${k}`)]), get: () => A.qualityKey, set: (v) => { S.quality = v; S.autoStepped = true; S.qualityChosen = true; A.aqLocked = true; S.gfx = { ...GFX_DEFAULT, renderScale: G().renderScale, adaptive: G().adaptive, exposure: G().exposure }; save(); A.setQuality(v); applyGraphics(A, S.gfx); this.render(); } },
          { type: 'range', label: T('scale'), min: 0.5, max: 1, step: 0.05, fmt: pct, get: () => G().renderScale, set: (v) => gset('renderScale', v) },
          { type: 'toggle', label: T('adaptive'), hint: T('adaptiveHint'), get: () => G().adaptive, set: (v) => gset('adaptive', v) },
          { type: 'toggle', label: T('autoQ'), hint: T('autoQHint'), get: () => S.autoQuality !== false, set: (v) => set('autoQuality', v) },
          { type: 'range', label: T('exposure'), min: 0.6, max: 1.6, step: 0.02, unit: '×', get: () => G().exposure, set: (v) => gset('exposure', v) },
        ] },
        { title: T('sec.light'), rows: [
          { type: 'seg', label: T('shadows'), options: [['auto', T('presetOpt')], ['0', T('off')], ['1024', T('low')], ['2048', T('high')], ['4096', T('ultra')]], get: () => String(G().shadow), set: (v) => gset('shadow', v) },
          { type: 'seg', label: T('reflections'), options: [['auto', T('presetOpt')], ['0', T('off')], ['0.25', T('low')], ['0.42', T('high')], ['0.6', T('ultra')]], get: () => String(G().refl), set: (v) => gset('refl', v) },
          { type: 'seg', label: T('ao'), options: [['auto', T('presetOpt')], ['off', T('off')], ['on', T('on')]], get: () => G().ao, set: (v) => gset('ao', v) },
          { type: 'seg', label: T('texQ'), options: [['auto', T('presetOpt')], ['low', T('low')], ['high', T('high')]], get: () => G().texQ || 'auto', set: (v) => gset('texQ', v) },
          { type: 'range', label: T('viewDist'), min: 0.4, max: 1.4, step: 0.05, fmt: pct, get: () => G().viewDist ?? 1, set: (v) => gset('viewDist', v) },
          { type: 'seg', label: T('filtering'), options: [['1', T('bilinear')], ['4', '4×'], ['8', '8×'], ['16', '16×']], get: () => String(G().aniso), set: (v) => gset('aniso', Number(v)) },
        ] },
        { title: T('sec.image'), rows: [
          { type: 'seg', label: T('aa'), options: [['auto', T('presetOpt')], ['off', T('off')], ['fxaa', 'FXAA'], ['msaa', 'MSAA 4×'], ['smaa', 'SMAA'], ['msaa+smaa', 'MSAA + SMAA']], get: () => G().aa, set: (v) => gset('aa', v) },
          { type: 'toggle', label: T('bloom'), get: () => G().bloom, set: (v) => gset('bloom', v) },
          { type: 'range', label: T('bloomStrength'), min: 0, max: 0.8, step: 0.02, get: () => G().bloomStrength, set: (v) => gset('bloomStrength', v) },
          { type: 'toggle', label: T('dof'), hint: T('dofHint'), get: () => G().dof, set: (v) => gset('dof', v) },
          { type: 'toggle', label: T('film'), get: () => G().film, set: (v) => gset('film', v) },
        ] },
        { title: T('sec.fx'), rows: [
          { type: 'seg', label: T('effects'), options: [['auto', T('presetOpt')], ['low', T('low')], ['balanced', T('medium')], ['high', T('high')], ['ultra', T('ultra')]], get: () => G().effects, set: (v) => gset('effects', v) },
          { type: 'toggle', label: T('clouds'), get: () => G().clouds, set: (v) => gset('clouds', v) },
          { type: 'range', label: T('traffic'), min: 0.2, max: 1, step: 0.05, fmt: pct, get: () => G().traffic, set: (v) => gset('traffic', v) },
          { type: 'range', label: T('crowd'), min: 0.2, max: 1, step: 0.05, fmt: pct, get: () => G().crowd, set: (v) => gset('crowd', v) },
        ] },
      ],
      audio: [
        { title: T('sec.mix'), rows: [
          ...['master', 'music', 'ambient', 'sfx'].map((k) => ({ type: 'range', label: T(k === 'ambient' ? 'environment' : k), min: 0, max: 1, step: 0.01, fmt: (v) => `${Math.round(v * 100)}`, get: () => S[k], set: (v) => set(k, v) })),
          { type: 'toggle', label: T('mute'), get: () => S.mute, set: (v) => set('mute', v) },
        ] },
      ],
      game: [
        { title: T('sec.lang'), rows: [{ type: 'lang', label: T('langLabel') }] },
        { title: T('sec.session'), rows: [
          { type: 'buttons', label: T('game'), buttons: [
            [A.paused ? T('resumeWorld') : T('pauseWorld'), () => { actions.pauseWorld(!A.paused); this.render(); }],
            [T('saveNow'), () => { A.game.save(); A.ui.toast(t('toast.saved')); }],
            [T('restart'), () => { if (confirm(T('restartConfirm'))) { this.toggle(false); actions.restart(); } }],
          ] },
          { type: 'buttons', label: T('player'), buttons: [
            [T('resetPos'), () => actions.resetPosition()],
            [T('quit'), () => { this.toggle(false); actions.quit(); }],
          ] },
        ] },
        { title: T('sec.display'), rows: [
          { type: 'buttons', label: T('window'), buttons: [[document.fullscreenElement ? T('exitFullscreen') : T('fullscreen'), () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.().catch(() => {}); setTimeout(() => this.render(), 300); }]] },
          { type: 'toggle', label: T('showUi'), get: () => S.hud, set: (v) => set('hud', v) },
          { type: 'toggle', label: T('showMap'), get: () => S.minimap, set: (v) => set('minimap', v) },
          { type: 'toggle', label: T('showHints'), get: () => S.hints, set: (v) => set('hints', v) },
          { type: 'toggle', label: T('diag'), hint: T('diagHint', { key: keyName(B.diagnostics[0]) }), get: () => S.diag, set: (v) => set('diag', v) },
          { type: 'buttons', label: T('settings'), buttons: [[T('restore'), () => { if (confirm(T('restoreConfirm'))) { actions.resetSettings(); this.render(); } }]] },
        ] },
      ],
      controls: [
        ...Object.entries(ACTION_GROUPS).map(([g, list], i) => ({ title: t(`actionGroups.${g}`), note: i === 0 ? T('note.bindings') : '', rows: list.map((a) => ({ type: 'bind', action: a, label: t(`actions.${a}`) })) })),
        { title: T('sec.pad'), rows: [
          { type: 'info', label: T('padLayout'), value: T('padLayoutText') },
          { type: 'info', label: T('padStatus'), value: A.input.pad.connected ? T('padOn') : T('padOff') },
        ] },
        { title: '', rows: [{ type: 'buttons', label: T('sec.bindings'), buttons: [[T('resetBindings'), () => { A.input.bindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS)); S.bindings = A.input.bindings; save(); this.render(); }]] }] },
      ],
    };
    return tabs[this.tab];
  }

  render() {
    if (!this.open) return;
    this.root.querySelectorAll('[data-tab]').forEach((b) => { b.classList.toggle('on', b.dataset.tab === this.tab); b.querySelector('span').textContent = t(`cc.tabs.${b.dataset.tab}`); b.title = t(`cc.tabs.${b.dataset.tab}`); });
    this.root.querySelector('.cc-title').textContent = t(`cc.tabs.${this.tab}`);
    this.root.querySelector('.cc-eyebrow').textContent = t('cc.title');
    this.root.querySelector('[data-f="close"]').textContent = t('cc.close');
    this.root.querySelector('[data-f="back"]').textContent = t('cc.back');
    const lang = this.root.querySelector('.cc-lang');
    lang.innerHTML = langSwitchHTML();
    bindLangSwitches(lang);
    this.status();
    const secs = this.sections();
    // a settings change re-renders the tab: keep the reader where they were
    const keepTop = this.body.scrollTop, hadFocus = this.body.contains(document.activeElement);
    const focusKey = document.activeElement?.dataset?.v ?? null;
    this.body.innerHTML = '';
    for (const sec of secs) {
      const el = document.createElement('section');
      el.className = 'cc-sec';
      if (sec.title) el.innerHTML = `<h3>${sec.title}</h3>${sec.note ? `<p class="cc-note">${sec.note}</p>` : ''}`;
      for (const row of sec.rows) el.appendChild(this.row(row));
      this.body.appendChild(el);
    }
    this.body.style.scrollBehavior = 'auto';
    this.body.scrollTop = keepTop;
    this.body.style.scrollBehavior = '';
    if (hadFocus) {
      const again = focusKey != null ? this.body.querySelector(`[data-v="${CSS.escape(focusKey)}"]`) : null;
      (again || this.body).focus({ preventScroll: true });
    }
  }

  row(r) {
    const el = document.createElement('div');
    el.className = `cc-row t-${r.type}`;
    const label = r.label ? `<div class="cc-label"><span>${r.label}</span>${r.hint ? `<small>${r.hint}</small>` : ''}</div>` : '';
    if (r.type === 'toggle') {
      el.innerHTML = `${label}<button type="button" class="cc-switch" role="switch"><i></i></button>`;
      const b = el.querySelector('button');
      const paint = () => { const v = !!r.get(); b.classList.toggle('on', v); b.setAttribute('aria-checked', v); };
      paint();
      b.addEventListener('click', () => { r.set(!r.get()); paint(); });
    } else if (r.type === 'range') {
      const v = r.get();
      const fmt = r.fmt || ((x) => `${(+x).toFixed(r.step < 0.1 ? 2 : 1).replace(/\.0+$/, '')}${r.unit || ''}`);
      el.innerHTML = `${label}<div class="cc-range"><input type="range" min="${r.min}" max="${r.max}" step="${r.step}" value="${v}"><output>${fmt(v)}</output></div>`;
      const inp = el.querySelector('input'), out = el.querySelector('output');
      const fill = () => inp.style.setProperty('--p', `${((inp.value - r.min) / (r.max - r.min)) * 100}%`);
      fill();
      inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); fill(); r.set(+inp.value); });
      if (r.live) { const id = setInterval(() => { if (!el.isConnected) return clearInterval(id); if (document.activeElement !== inp) { inp.value = r.get(); out.textContent = fmt(+inp.value); fill(); } }, 500); }
    } else if (r.type === 'seg') {
      el.innerHTML = `${label}<div class="cc-seg">${r.options.map(([k, n]) => `<button type="button" data-v="${k}">${n}</button>`).join('')}</div>`;
      const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(r.get())));
      paint();
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { r.set(b.dataset.v); paint(); }));
    } else if (r.type === 'select') {
      el.innerHTML = `${label}<select>${r.options.map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select>`;
      const s = el.querySelector('select');
      s.value = r.get();
      s.addEventListener('change', () => r.set(s.value));
    } else if (r.type === 'cards') {
      // destination cards: a real render of the place as the backdrop
      const card = ([k, n, sub, ic, img, where]) => (r.thumbs && img
        ? `<button type="button" data-v="${k}" class="thumb"><span class="ph" style="background-image:url('${img}')"></span><span class="sh"></span>${where ? `<em>${where}</em>` : ''}<b><i>${ic || ''}</i>${n}</b><small>${sub || ''}</small></button>`
        : `<button type="button" data-v="${k}"><i>${ic || ''}</i><b>${n}</b><small>${sub || ''}</small></button>`);
      el.innerHTML = `<div class="cc-cards c${r.cols}${r.big ? ' big' : ''}${r.thumbs ? ' thumbs' : ''}">${r.options.map(card).join('')}</div>`;
      const paint = () => el.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(r.get())));
      paint();
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { r.set(b.dataset.v); paint(); }));
    } else if (r.type === 'buttons') {
      el.innerHTML = `${label}<div class="cc-btns">${r.buttons.map(([n], i) => `<button type="button" data-i="${i}">${n}</button>`).join('')}</div>`;
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => r.buttons[+b.dataset.i][1]()));
    } else if (r.type === 'info') {
      el.innerHTML = `${label}<p class="cc-info">${r.value}</p>`;
    } else if (r.type === 'lang') {
      el.innerHTML = `${label}${langSwitchHTML()}`;
      bindLangSwitches(el);
    } else if (r.type === 'bind') {
      const B = this.ctx.app.input.bindings[r.action] || [];
      el.innerHTML = `${label}<div class="cc-keys">${[0, 1].map((i) => `<button type="button" data-i="${i}" class="${this.capture && this.capture.action === r.action && this.capture.slot === i ? 'wait' : ''}">${this.capture && this.capture.action === r.action && this.capture.slot === i ? t('cc.pressKey') : keyName(B[i])}</button>`).join('')}</div>`;
      el.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { this.capture = { action: r.action, slot: +b.dataset.i }; this.render(); }));
    }
    return el;
  }
}

// ---------------------------------------------------------------- diagnostics overlay
export class Diagnostics {
  constructor(app) {
    this.app = app;
    this.el = document.getElementById('diag');
    this.on = false;
    this.acc = 0;
  }

  toggle(on) { this.on = on; this.el.hidden = !on; }

  update() {
    if (!this.on) return;
    const A = this.app, D = A.diag;
    if (!D || ++this.acc % 15) return;
    const fr = Array.from(D.frames).filter((x) => x > 0).sort((a, b) => a - b);
    const avg = fr.reduce((a, b) => a + b, 0) / Math.max(1, fr.length);
    const p95 = fr[Math.floor(fr.length * 0.95)] || 0, p99 = fr[Math.floor(fr.length * 0.99)] || 0, mx = fr[fr.length - 1] || 0;
    const info = A.renderer.info;
    const cpu = D.update + D.submit;
    const gpuBound = avg > cpu * 1.4 && avg > 17;
    const db = A.renderer.getDrawingBufferSize(new THREE.Vector2());
    const bottleneck = avg < 17.5 ? t('diag.ok') : gpuBound ? t('diag.gpu') : t('diag.cpuB');
    const bar = (ms) => `<i style="width:${Math.min(100, (ms / 33.3) * 100)}%" class="${ms > 33.3 ? 'bad' : ms > 16.7 ? 'warn' : ''}"></i>`;
    this.el.innerHTML = `
      <b>${t('diag.title')}</b>
      <div><span>${t('diag.fps')}</span><em>${(1000 / avg).toFixed(0)}</em></div>
      <div><span>${t('diag.frame')}</span><em>${avg.toFixed(1)} / ${p95.toFixed(1)} / ${p99.toFixed(1)} / ${mx.toFixed(1)} ms</em></div>
      <div class="bar">${bar(avg)}</div>
      <div><span>${t('diag.cpu')}</span><em>${D.update.toFixed(1)} / ${D.submit.toFixed(1)} ms</em></div>
      <div><span>${t('diag.draws')}</span><em>${info.render.calls} · ${(info.render.triangles / 1e6).toFixed(2)} M</em></div>
      <div><span>${t('diag.mem')}</span><em>${info.programs?.length ?? 0} · ${info.memory.geometries} · ${info.memory.textures}</em></div>
      <div><span>${t('diag.res')}</span><em>${db.x}×${db.y} · ${Math.round((A.resScale ?? 1) * 100)}%${A.adaptive !== false ? ' ' + t('diag.adaptive') : ''}</em></div>
      <div><span>${t('diag.qm')}</span><em>${t(`cc.q.${A.qualityKey}`)} · ${t(`hud.cam.${A.mode}`)}</em></div>
      <div><span>${t('diag.pop')}</span><em>${A.traffic.cars.filter((c) => c.active).length} · ${A.peds.peds.filter((p) => p.active).length}</em></div>
      <div><span>${t('diag.gpuT')}</span><em>${A.gpuMs != null ? A.gpuMs.toFixed(1) + ' ms' : t('diag.na')}</em></div>
      <div><span>${t('diag.texMem')}</span><em>${Math.round(((A.assets?.surfaceBytes || 0) + info.memory.textures * 1.2e6) / 1e6)} MB</em></div>
      <div><span>${t('diag.props')}</span><em>${A.scatter ? A.scatter.cells.filter((c) => c.mesh.visible).length + ' · ' + (A.scatter.triangles / 1e6).toFixed(2) + ' M' : '—'}</em></div>
      <div><span>${t('diag.assets')}</span><em>${A.assets ? A.assets.models.size + ' · ' + (A.assets.texQ || '') : '—'}</em></div>
      <div><span>${t('diag.loading')}</span><em>${t('diag.resident')}</em></div>
      <div class="hint">${bottleneck}</div>`;
  }
}
