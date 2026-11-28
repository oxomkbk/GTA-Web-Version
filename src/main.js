import * as THREE from 'three';
import { App, QUALITY } from './app.js';
import { Minimap, Compass, formatClock } from './ui/hud.js';
import { WEATHER, SKY_PRESETS } from './game/environment.js';
import { ControlCenter, Diagnostics, applyGraphics, GFX_DEFAULT } from './ui/control.js';
import { DEFAULT_BINDINGS } from './camera/controllers.js';
import { GameUI } from './ui/gameui.js';
import { t, setLang, getLang, applyDom, onLangChange, fmtClockHM, fmtMoney, keyLabel, langSwitchHTML, bindLangSwitches, missing } from './i18n/i18n.js';
import { WEAPON_ORDER } from './game/weapons.js';

applyDom();
document.querySelector('.title-lang').innerHTML = langSwitchHTML();
document.querySelector('.pause-lang').innerHTML = langSwitchHTML();
bindLangSwitches();

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const body = document.body;
let app, minimap, compass, gameUI;
let state = 'loading'; // loading | title | game | paused | menu
let timers = {};
let lastTitle = '';
let locTimer = 0;
const SETTINGS_KEY = 'solana-bay-settings-v1';
const SETTINGS_DEFAULT = { quality: null, master: 0.8, music: 0.6, ambient: 0.8, sfx: 0.9, mute: false, sens: 1, timescale: 1, weather: 'auto', fps: false, alwaysRun: false, invertY: false, camDist: 4.2, shoulder: 0.45, fov: 55, camSmooth: 1, firstPerson: true, fpFov: 85, sensY: 1, lookSmooth: 0, headBob: 1, settingsRev: 5, freeSpeed: 1, freeSens: 1, freeSmooth: 1, cruiseSpeed: 1, hud: true, minimap: true, hints: true, diag: false, gfx: { ...GFX_DEFAULT }, bindings: null };
const settings = Object.assign(JSON.parse(JSON.stringify(SETTINGS_DEFAULT)), (() => { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch { return {}; } })());
// Phase 5: first person becomes the default for everyone, once
if ((settings.settingsRev || 0) < 5) { settings.firstPerson = true; settings.settingsRev = 5; settings.gfx = { ...GFX_DEFAULT }; settings.quality = null; }
// automatic quality no longer drops below High: undo earlier automatic
// step-downs (a quality the player picked by hand is kept)
if (settings.autoStepped && (settings.quality === 'balanced' || settings.quality === 'low')) { settings.quality = 'high'; settings.autoStepped = false; }
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ } };

function show(el, on) { el.hidden = !on; }
function later(key, ms, fn) { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); }

// ---------------------------------------------------------------- UI surface used by the game
const ui = {
  toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); later('toast', 2600, () => t.classList.remove('show')); },
  objective(text) { const el = $('#objective'); if (el.textContent !== text) el.textContent = text || ''; },
  timer(sec) { const el = $('#timer'); el.textContent = sec == null ? '' : `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`; },
  subtitle(who, line) {
    const el = $('#subtitle');
    el.querySelector('.who').textContent = who || '';
    el.querySelector('.line').textContent = line;
    el.classList.add('show');
    later('sub', 5200, () => el.classList.remove('show'));
  },
  banner(main, sub) {
    const el = $('#banner');
    el.querySelector('.main').textContent = main;
    el.querySelector('.sub').textContent = sub || '';
    el.classList.add('show');
    later('banner', 4200, () => el.classList.remove('show'));
  },
  drift(score) { const el = $('#drift'); el.textContent = `${getLang() === 'zh-CN' ? '漂移' : 'DRIFT'}  +${score.toLocaleString()}`; el.classList.add('show'); later('drift', 1400, () => el.classList.remove('show')); },
  flash() { const el = $('#shutter-flash'); el.classList.add('on'); requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove('on'))); },
  // { action, text } → "Press [E] to talk" / "按 [E] 与人物交谈"
  prompt(p) {
    const el = $('#prompt');
    if (!p) { el.classList.remove('show'); el.dataset.k = ''; return; }
    const key = keyLabel(app.input.bindings[p.action]?.[0]);
    const sig = key + p.text + (p.kind || '');
    if (el.dataset.k !== sig) {
      el.dataset.k = sig;
      const [a, b] = t('prompt.fmt', { key: '\u0000', action: p.text }).split('\u0000');
      el.innerHTML = `<i class="pk pk-${p.kind || 'use'}"></i><span class="pa">${a}</span><kbd>${key}</kbd><span>${b}</span>`;
    }
    el.classList.add('show');
  },
  dialogue(who, line) {
    const el = $('#dialogue');
    if (!who) { el.classList.remove('show'); return; }
    el.querySelector('.who').textContent = who;
    el.querySelector('.line').textContent = line;
    el.classList.add('show');
  },
  waypoint(bearing, dist, color) {
    const el = $('#waypoint');
    compass?.setTarget(bearing, dist, color);
    if (bearing == null || !app) { el.classList.remove('on'); return; }
    el.classList.add('on');
    el.querySelector('svg').style.transform = `rotate(${-(bearing - app.cameraYaw())}rad)`;
    el.style.setProperty('--wp', color || '#ffcf7a');
    $('#wp-dist').textContent = dist > 1000 ? `${(dist / 1000).toFixed(1)} km` : `${Math.round(dist)} m`;
  },
};

// ---------------------------------------------------------------- screens
function setBodyMode(mode) {
  body.classList.remove('director', 'explore', 'play', 'finale', 'photo', 'drone', 'walk', 'drive', 'cruise');
  body.classList.add(mode);
}

// save summary on the Continue button (re-run on language change)
function titleTexts() {
  const has = app.game.hasSave();
  show($('#btn-continue'), has);
  if (has) {
    try {
      const p = JSON.parse(localStorage.getItem('solana-bay-lantern-night-v1'));
      $('#continue-meta').textContent = t('menu.continueMeta', { chapter: t(`story.chapterName.${p.stage || 1}`), money: fmtMoney(p.career?.money ?? 1500), views: p.views?.length || 0, vt: app.game.views.length });
    } catch { /* ignore */ }
  }
}

function toTitle() {
  if (app.auroraLake?.active) app.auroraLake.exit();
  if (app.cliffs?.active) app.cliffs.exit();
  if (app.neon?.active) { app.neon.exit(); const l = document.getElementById('district-label'); if (l) { l.dataset.i18n = 'pause.neon'; l.textContent = t('pause.neon'); } }
  state = 'title';
  body.classList.add('title');
  body.classList.remove('ingame', 'paused');
  show($('#pause-screen'), false);
  show($('#title-screen'), true);
  $('#title-screen').classList.remove('gone');
  show($('#main-menu'), true);
  titleTexts();
  if (document.pointerLockElement) document.exitPointerLock();
  app.paused = false;
  app.game.stage = 'title';
  // the title is a showcase: on the dynamic sky it opens at the warm end of golden hour
  // (New Game and Continue set their own clock)
  if (app.env.preset === 'dynamic' && !app.experiences?.cur) { app.env.clock = 18.5 * 60; app.env.hold = false; }
  app.setMode('director');
  setBodyMode('director');
  app.audio.music?.('golden');
}

function startGame(cont) {
  app.audio.start();
  app.audio.setVolumes({ master: settings.master, music: settings.music, ambient: settings.ambient, sfx: settings.sfx, mute: settings.mute });
  state = 'game';
  body.classList.remove('title', 'loading');
  body.classList.add('ingame');
  $('#title-screen').classList.add('gone');
  setTimeout(() => show($('#title-screen'), false), 1200);
  if (cont) app.game.continueGame(); else app.game.newGame();
  applySettings();
  app.setMode('explore');
  setBodyMode('explore');
  app.audio.music?.(app.env.hour > 20 ? 'night' : 'golden');
  app.renderer.domElement.requestPointerLock?.()?.catch?.(() => {});
  ui.toast(t('toast.lookAround'));
}

// ---------------------------------------------------------------- cinematic cruise
let cruiseFromTitle = false;
let cruiseIdle = 0;
function startCruise(fromTitle) {
  app.audio.start();
  app.audio.setVolumes({ master: settings.master, music: settings.music, ambient: settings.ambient });
  cruiseFromTitle = fromTitle;
  state = 'game';
  body.classList.remove('title', 'loading', 'paused');
  body.classList.add('ingame');
  show($('#pause-screen'), false);
  $('#title-screen').classList.add('gone');
  setTimeout(() => { if (state === 'game') show($('#title-screen'), false); }, 1200);
  app.paused = false;
  app.clock.getDelta();
  app.setMode('cruise');
  setBodyMode('cruise');
  cruiseIdle = 0;
  app.audio.music?.('golden');
  $('#cruise-esc').textContent = fromTitle ? t('cruiseHud.title') : t('cruiseHud.menu');
  $('#cruise-obs').textContent = t('cruiseHud.observe');
  app.cruise.rate = settings.cruiseSpeed ?? 1;
  // every (re)start of the tour (chapter jumps, restart, loop) repaints the bar
  app.cruise.onStart = () => { paintCruisePause(); paintCruiseSpeed(); };
  paintCruiseSpeed(); paintCruisePause();
}

// ---- cruise control bar: speed presets, pause, chapters, restart, exits
const CRUISE_SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];
function setCruiseSpeed(v, announce = false) {
  v = Math.min(3, Math.max(0.25, Math.round(v * 100) / 100));
  settings.cruiseSpeed = v; saveSettings();
  app.cruise.rate = v;
  paintCruiseSpeed();
  if (announce) ui.toast(t('cruiseHud.speedToast', { x: fmtSpeed(v) }));
}
const fmtSpeed = (v) => `${v % 1 ? v.toFixed(v * 100 % 10 ? 2 : 1) : v.toFixed(1)}×`;
function paintCruiseSpeed() {
  const v = settings.cruiseSpeed ?? 1;
  document.querySelectorAll('#cruise-hud [data-speed]').forEach((b) => { const on = Math.abs(+b.dataset.speed - v) < 0.01; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
}
function paintCruisePause() {
  const paused = !!app.cruise.observe;
  $('#cr-pause').classList.toggle('paused', paused);
  $('#cr-pause').title = t(paused ? 'cruiseHud.resume' : 'cruiseHud.pause');
  $('#cr-pause').setAttribute('aria-label', $('#cr-pause').title);
}
function cruiseStep(dir) {
  const v = settings.cruiseSpeed ?? 1;
  const i = CRUISE_SPEEDS.findIndex((x) => x >= v - 0.01);
  const j = Math.min(CRUISE_SPEEDS.length - 1, Math.max(0, (i < 0 ? CRUISE_SPEEDS.length - 1 : i) + dir));
  setCruiseSpeed(CRUISE_SPEEDS[j], true);
}
function cruiseCommand(c) {
  cruiseIdle = 0;
  const ch = Math.max(0, app.cruise.chapter);
  if (c === 'pause') { app.cruise.toggleObserve(); paintCruisePause(); ui.toast(app.cruise.observe ? t('cruiseHud.observing') : t('cruiseHud.resumed')); }
  else if (c === 'prev') actions.cruiseChapter(Math.max(0, ch - 1));
  else if (c === 'next') actions.cruiseChapter(Math.min(t('chapters').length - 1, ch + 1));
  else if (c === 'restart') actions.cruiseChapter(0);
  else if (c === 'explore') exploreFromCruise();
  else if (c === 'exit') dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' }));
}
{
  const box = $('#cruise-hud .cr-speed');
  for (const v of CRUISE_SPEEDS) {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.speed = v; b.setAttribute('role', 'radio'); b.textContent = fmtSpeed(v);
    b.addEventListener('click', () => { cruiseIdle = 0; setCruiseSpeed(v); });
    box.appendChild(b);
  }
  document.querySelectorAll('#cruise-hud [data-cr]').forEach((b) => b.addEventListener('click', () => cruiseCommand(b.dataset.cr)));
  // the bar fades while the film plays, and comes back as soon as the mouse moves
  addEventListener('pointermove', () => { if (app?.mode === 'cruise') { cruiseIdle = 0; body.classList.remove('cruise-quiet'); } });
}

// leave the cruise on foot, right where the camera is
function exploreFromCruise() {
  const spot = app.cruise.groundSpot();
  const clock = app.env.clock, weather = app.env.weatherKey;
  if (cruiseFromTitle) {
    app.blendFrom(2.2);
    const hold = app.camBlend;
    startGame(app.game.hasSave());
    app.camBlend = hold;
    app.env.clock = clock;
    app.env.setWeather(weather);
    cruiseFromTitle = false;
  } else {
    app.setMode('explore', { blend: 2.2 });
    setBodyMode('explore');
    applySettings();
  }
  const c = app.camera.position;
  app.hero.place(spot.x, spot.z, Math.atan2(c.x - spot.x, c.z - spot.z) + Math.PI);
  app.heroCam.reset(app.hero);
  app.renderer.domElement.requestPointerLock?.()?.catch?.(() => {});
}

// where the player (or the camera) is, in the current language
function locTexts() {
  const p = app.mode === 'play' ? app.player.pos : app.mode === 'explore' ? app.hero.pos : app.camera.position;
  const loc = app.layout.locationName(p.x, p.z);
  const high = p.y > 30 && !app.cliffs?.active && !app.auroraLake?.active && !app.neon?.active;
  const mins = Math.floor(app.env.clock) % 1440;
  return {
    district: high ? t('hud.skylineDeck') : t(`district.${loc.district}`),
    street: high ? t('hud.aboveBayside') : t(`streets.${loc.street}`),
    clock: fmtClockHM(Math.floor(mins / 60), mins % 60),
    weather: t(`weather.${app.env.weatherKey}`),
  };
}

// chapter heading and objective on the pause panel (re-run on language change)
function pauseTexts() {
  const lbl = $('#district-label');
  if (lbl) { lbl.dataset.i18n = (app.neon?.active || app.auroraLake?.active || app.cliffs?.active) ? 'pause.neonBack' : 'pause.neon'; lbl.textContent = t(lbl.dataset.i18n); }
  const st = app.game.progress.stage;
  const ch = st >= 1 && st <= 4 ? `${t('story.chapter', { n: st })} · ${t(`story.chapterName.${st}`)}` : t('story.chapterName.5');
  $('#pause-chapter').textContent = ch;
  $('#pause-objective').textContent = app.game.objective?.text || '';
  const L = locTexts();
  $('#ps-place').textContent = L.street;
  $('#ps-district').textContent = L.district;
  $('#ps-time').textContent = L.clock;
  $('#ps-weather').textContent = L.weather;
  $('#ps-views').textContent = `${app.game.progress.views.length} / ${app.game.views.length}`;
  $('#ps-lanterns').textContent = `${app.game.lanternCount} / 24`;
}

function pause(on) {
  if (state !== 'game' && state !== 'paused') return;
  if (on) {
    if (app.mode === 'finale') return;
    state = 'paused';
    body.classList.add('paused');
    pauseTexts();
    show($('#pause-screen'), true);
    app.game.save();
    app.paused = true;
    if (document.pointerLockElement) document.exitPointerLock();
  } else {
    state = 'game';
    body.classList.remove('paused');
    show($('#pause-screen'), false);
    app.paused = false;
    app.clock.getDelta();
    if (app.mode === 'director') { app.setMode('explore'); setBodyMode('explore'); }
    if (app.mode !== 'cruise') app.renderer.domElement.requestPointerLock?.()?.catch?.(() => {});
  }
}

function openPanel(id) {
  show($(id), true);
  if (id === '#journal-screen') fillJournal();
}
$$('[data-close]').forEach((b) => b.addEventListener('click', () => { show(b.closest('.panel'), false); }));

function fillJournal() {
  const g = app.game;
  $('#journal-views').innerHTML = g.views.map((v) => `<li class="${g.progress.views.includes(v.id) ? 'done' : ''}"><b>${v.name}</b><span>${g.progress.views.includes(v.id) ? v.note : t('journal.notYet')}</span></li>`).join('');
  $('#journal-lanterns').textContent = t('journal.lanternLine', { n: g.lanternCount, total: g.lanterns.length });
  const photos = g.progress.photos || [];
  $('#album').innerHTML = photos.length ? photos.map((p, i) => `<figure><img src="${p.url}" alt="${p.name}"><figcaption>${p.name}</figcaption><a download="solana-bay-${i}.jpg" href="${p.url}">${t('journal.save')}</a></figure>`).join('') : `<p class="empty">${t('journal.empty')}</p>`;
}

// ---------------------------------------------------------------- settings
let cc, diag, lastWeather = null;
function applySettings() {
  if (!app?.ready) return;
  if (settings.quality && QUALITY[settings.quality] && settings.quality !== app.qualityKey) { app.setQuality(settings.quality); applyGraphics(app, settings.gfx); }
  app.audio.setVolumes({ master: settings.master, music: settings.music, ambient: settings.ambient, sfx: settings.sfx, mute: settings.mute });
  const hc = app.heroCam;
  hc.sens = settings.sens; hc.distTarget = settings.camDist; hc.shoulder = settings.shoulder; hc.fovBase = settings.fov; hc.smooth = settings.camSmooth; hc.fpFov = settings.fpFov; hc.sensY = settings.sensY; hc.lookSmooth = settings.lookSmooth; hc.headBob = settings.headBob;
  app.input.alwaysRun = settings.alwaysRun;
  app.chase.view = settings.carView ?? app.chase.view;
  app.autoQuality = settings.autoQuality !== false;
  app.aqStepped = !!settings.autoStepped;
  // a quality the player picked is never overridden by auto quality
  app.aqLocked = !!settings.qualityChosen;
  app.input.invertY = settings.invertY;
  if (settings.bindings) app.input.bindings = { ...JSON.parse(JSON.stringify(DEFAULT_BINDINGS)), ...settings.bindings };
  const fc = app.freeCam; fc.speedMul = settings.freeSpeed; fc.sens = settings.freeSens; fc.smooth = settings.freeSmooth;
  app.cruise.rate = settings.cruiseSpeed;
  if (!app.cruise.active) app.env.rate = (1 / 4.5) * settings.timescale;
  if (settings.weather !== lastWeather) {
    lastWeather = settings.weather;
    if (settings.weather === 'auto') app.env.auto = true; else { app.env.auto = false; app.env.setWeather(settings.weather); }
  }
  $('#stats').style.display = settings.fps ? '' : 'none';
  body.classList.toggle('no-hud', !settings.hud);
  body.classList.toggle('no-minimap', !settings.minimap);
  body.classList.toggle('no-hints', !settings.hints);
  diag?.toggle(settings.diag);
}

// camera modes reachable from the Control Center and the camera key
function setCamera(kind) {
  if (state !== 'game') { if (kind === 'cruise') startCruise(true); return; }
  app.experiences.stop();
  if (kind === 'cruise') { startCruise(false); return; }
  if (kind === 'director') { app.setMode('director'); setBodyMode('director'); return; }
  if (kind === 'free') { app.setMode('drone', { blend: 0.8 }); setBodyMode('drone'); return; }
  const fp = kind === 'first';
  settings.firstPerson = fp; saveSettings();
  app.heroCam.firstPerson = fp;
  app.heroCam.init = false;
  if (app.mode !== 'explore') {
    if (app.mode === 'drone' || app.mode === 'director' || app.mode === 'cruise') {
      const spot = app.mode === 'cruise' ? app.cruise.groundSpot() : null;
      app.setMode('explore', { blend: 1.4 });
      setBodyMode('explore');
      if (spot) { app.hero.place(spot.x, spot.z, app.hero.yaw); app.heroCam.reset(app.hero); }
    }
  } else app.blendFrom(0.6);
  ui.toast(fp ? t('toast.firstPerson') : t('toast.thirdPerson'));
}

const actions = {
  camera: setCamera,
  cruise(at) { startCruise(state !== 'game'); app.cruiseStartAt = at; },
  cruiseChapter(ch) {
    const c = app.cruise;
    const k = c.keys.findIndex((x) => x.ch === ch);
    if (k < 0) return;
    const u = k / (c.keys.length - 1);
    let i = 0; while (i < c.N - 1 && c.tAt[i] < u) i++;
    if (app.mode !== 'cruise') { actions.cruise(i * c.step); return; }
    c.stop(); app.post.requestCapture(0.9); app.cruiseStartAt = i * c.step; app.pendingCruise = true;
  },
  exploreHere() { cc.toggle(false); exploreFromCruise(); },
  fireworks(dur) { app.fireworks.show(new THREE.Vector3(720, 2, 120), dur); app.audio.music?.('romance'); ui.toast(dur > 30 ? t('toast.fireworksShow') : t('toast.salvo')); },
  experience(key) {
    cc.toggle(false);
    if (state !== 'game') startGame(app.game.hasSave());
    if (app.mode !== 'explore') { app.setMode('explore'); setBodyMode('explore'); }
    if (settings.weather !== 'auto') { settings.weather = 'auto'; lastWeather = 'auto'; saveSettings(); }
    app.experiences.run(key);
  },
  pauseWorld(on) { app.paused = on; app.clock.getDelta(); },
  restart() { app.experiences.stop(); app.env.applyPreset('dynamic'); startGame(false); },
  quit() { app.game.save(); app.experiences.stop(); toTitle(); },
  resetPosition() {
    if (state !== 'game') return;
    app.experiences.stop();
    if (app.mode === 'play') app.exitCar();
    app.hero.place(426, -128, -Math.PI / 2);
    app.heroCam.reset(app.hero);
    if (app.mode !== 'explore') { app.setMode('explore'); setBodyMode('explore'); }
    ui.toast(t('toast.backMarina'));
  },
  resetSettings() {
    const keep = settings.bindings;
    Object.assign(settings, JSON.parse(JSON.stringify(SETTINGS_DEFAULT)));
    settings.bindings = keep; lastWeather = null;
    saveSettings();
    app.setQuality(app.autoQuality || 'high');
    applyGraphics(app, settings.gfx);
    applySettings();
  },
};

function toggleCC(on) {
  if (!cc || state === 'loading') return;
  const was = cc.open;
  cc.toggle(on);
  if (!cc.open && was && state === 'game' && (app.mode === 'explore' || app.mode === 'drone' || app.mode === 'photo')) app.renderer.domElement.requestPointerLock?.()?.catch?.(() => {});
}

// ---------------------------------------------------------------- frame hooks
// director captions are built from place names: translate each part
const placeName = (s) => (s || '').split(' & ').map((x) => { const k = t(`streets.${x}`); if (k !== `streets.${x}`) return k; const d = t(`district.${x}`); return d !== `district.${x}` ? d : x === 'Rooftops' ? (getLang() === 'zh-CN' ? '屋顶' : x) : x; }).join(getLang() === 'zh-CN' ? ' 与 ' : ' & ');
function showShotTitle() {
  const l = app.director.label();
  if (!l || state !== 'game') return;
  const key = l.title + l.sub + app.director.history.length;
  if (key === lastTitle) return;
  lastTitle = key;
  const el = $('#shot-title');
  el.classList.remove('show');
  later('shot', 900, () => { $('#shot-main').textContent = placeName(l.title); $('#shot-sub').textContent = placeName(l.sub); el.classList.add('show'); later('shot2', 4200, () => el.classList.remove('show')); });
}

function showCruiseTitle() {
  const l = app.cruise.label();
  if (!l) return;
  const key = 'c' + l.key;
  if (key === lastTitle) return;
  lastTitle = key;
  const el = $('#shot-title');
  el.classList.remove('show');
  later('shot', 1100, () => { const [m, sub] = t('chapters')[l.key] || [l.title, l.sub]; $('#shot-main').textContent = m; $('#shot-sub').textContent = sub; el.classList.add('show'); later('shot2', 5200, () => el.classList.remove('show')); });
}

function onFrame() {
  if (!app?.ready) return;
  diag?.update();
  gameUI?.frame();
  if (locTimer === 1) {
    $('#chip-cam').textContent = t(`hud.cam.${app.mode === 'explore' && app.heroCam.firstPerson ? 'first' : app.mode}`);
    $('#chip-sky').textContent = app.experiences.cur ? t(`exp.${app.experiences.cur.key}.title`) : t(`sky.${app.env.preset}`)[0];
  }
  if (app.mode === 'cruise') {
    showCruiseTitle();
    $('#cruise-bar i').style.width = `${(app.cruise.progress * 100).toFixed(2)}%`;
    if (locTimer === 2) {
      const C = app.cruise, ch = C.chapter >= 0 ? t('chapters')[C.chapter] : null;
      // the chapter name is already the big caption: the bar shows where in the film we are
      $('#cr-ch').textContent = ch ? t('cruiseHud.chapterN', { n: C.chapter + 1, of: t('chapters').length }) : '';
      const r = Math.round(C.remaining), m = Math.floor(r / 60), sec = String(r % 60).padStart(2, '0');
      $('#cr-time').textContent = C.observe ? t('cruiseHud.paused') : t('cruiseHud.left', { t: `${m}:${sec}` });
      if ($('#cr-pause').classList.contains('paused') !== !!C.observe) paintCruisePause();
    }
    cruiseIdle += 1 / 60;
    body.classList.toggle('cruise-quiet', cruiseIdle > 9 && !app.cruise.observe);
    if (app.cruise.finished && !app.post.pendingCapture) {
      app.cruise.finished = false;
      if (cruiseFromTitle) { app.cruise.stop(); app.cruiseStartAt = 0; app.mode = 'idle'; app.setMode('cruise'); }
      else { app.setMode('explore', { blend: 2.5 }); setBodyMode('explore'); applySettings(); }
    }
  }
  if (app.mode !== body.dataset.mode) { body.dataset.mode = app.mode; setBodyMode(app.mode); }
  if (app.mode === 'director') showShotTitle();
  body.classList.toggle('cine', !!app.game.photoView || app.game.stage === 'timelapse');
  if (state === 'game' && (app.mode === 'explore' || app.mode === 'play')) {
    const p = app.mode === 'play' ? app.player.pos : app.hero.pos;
    const zh = getLang() === 'zh-CN';
    minimap.north = zh ? '北' : 'N';
    minimap.draw(app.camera, app.traffic, app.ambient.heli.position, app.cameraYaw(), app.game.objective?.pos, p);
    if (compass) { compass.lang = zh ? 'zh' : 'en'; compass.draw(app.cameraYaw()); }
  }
  if (app.mode === 'play') {
    const mph = settings.units === 'mph';
    $('#spd').textContent = Math.round(app.player.speed * (mph ? 2.237 : 3.6));
    $('.speed span').textContent = mph ? 'mph' : t('hud.kmh');
    $('#nitro-fill').style.width = `${Math.round(app.player.nitro * 100)}%`;
  }
  if (--locTimer <= 0) {
    locTimer = 15;
    const L = locTexts();
    $('#loc-district').textContent = L.district;
    $('#loc-street').textContent = L.street;
    $('#clock').textContent = L.clock;
    $('#weather-label').textContent = L.weather;
    $('#chip-views').textContent = app.game.progress.views.length;
    $('#chip-lanterns').textContent = app.game.lanternCount;
    if (state === 'title') {
      // the title backdrop is the live city: name the place the camera is showing
      $('#ts-place').textContent = `${L.district} · ${L.street}`;
      $('#ts-time').textContent = `${L.clock} · ${L.weather}`;
    }
  }
}

// ---------------------------------------------------------------- menu navigation (arrows / d-pad / stick)
function menuRoot() {
  if (cc?.open || !$('#journal-screen').hidden || (gameUI && (!$('#modal').hidden || !$('#hub').hidden))) return null;
  if (state === 'paused' && !$('#pause-screen').hidden) return $('#pause-screen .mnav');
  const ts = $('#title-screen');
  if (state === 'title' && !ts.hidden && !ts.classList.contains('gone') && !$('#main-menu').hidden) return $('#main-menu');
  return null;
}
function menuMove(root, dir) {
  const items = [...root.querySelectorAll('button')].filter((b) => b.offsetParent !== null && !b.disabled);
  if (!items.length) return;
  body.classList.add('kbd-nav');
  const cur = document.activeElement;
  if (!items.includes(cur)) { items[0].focus(); return; }
  const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  const horiz = dir === 'left' || dir === 'right';
  let best = null, bs = Infinity;
  for (const b of items) {
    if (b === cur) continue;
    const r = b.getBoundingClientRect();
    const dx = r.left + r.width / 2 - ax, dy = r.top + r.height / 2 - ay;
    const main = dir === 'left' ? -dx : dir === 'right' ? dx : dir === 'up' ? -dy : dy;
    if (main <= 4) continue;
    // stay in the row / column when possible
    const cross = horiz ? Math.abs(dy) : Math.abs(dx);
    if (horiz && cross > Math.max(a.height, r.height) * 0.6) continue;
    const sc = main + cross * (horiz ? 4 : 1.6);
    if (sc < bs) { bs = sc; best = b; }
  }
  best?.focus();
}
let padNav = { dir: null, t: 0 };
function padMenuNav(root) {
  const P = app.input.pad;
  if (!P?.connected) return;
  const x = P.uiX || 0, y = P.uiScroll || 0;
  const dir = Math.abs(x) > 0.5 && Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'right' : 'left') : Math.abs(y) > 0.5 ? (y > 0 ? 'down' : 'up') : null;
  const now = performance.now();
  if (!dir) { padNav.dir = null; return; }
  if (dir !== padNav.dir || now > padNav.t) {
    padNav.t = now + (dir === padNav.dir ? 140 : 380);
    padNav.dir = dir;
    menuMove(root, dir);
  }
}
// menus own the arrows and the pad while they are up; runs on its own loop
// because the game loop stops while paused
(function menuLoop() {
  requestAnimationFrame(menuLoop);
  if (!app?.ready) return;
  const mr = menuRoot();
  app.input.block('menu', !!mr);
  if (mr) padMenuNav(mr);
})();
addEventListener('pointermove', () => body.classList.remove('kbd-nav'), { passive: true });
addEventListener('pointerdown', () => body.classList.remove('kbd-nav'), { passive: true });

// ---------------------------------------------------------------- boot
try {
  app = new App($('#viewport'), {
    ui,
    onProgress(p, label) {
      $('#bar-fill').style.width = `${Math.round(p * 100)}%`;
      $('#load-pct').textContent = `${Math.round(p * 100)}%`;
      $('#load-label').textContent = t(`loading.${label}`);
    },
    onReady() {
      show($('#progress'), false);
      minimap = new Minimap($('#minimap'), app.layout);
      compass = new Compass($('#compass-c'));
      app.autoQuality = app.qualityKey;
      diag = new Diagnostics(app);
      cc = new ControlCenter({ app, settings, save: saveSettings, applySettings, actions, onClose() {} });
      app.input.onAction = (a) => {
        // menu-side pad actions: B behaves like Escape, A clicks the focused control
        if (a === 'back') { dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape' })); return; }
        if (a === 'uiConfirm') { const f = document.activeElement; if (f && f !== document.body && f.click) f.click(); return; }
        doAction(a, null);
      };
      app.input.onPadChange = (on) => ui.toast(on ? t('toast.padOn') : t('toast.padOff'));
      gameUI = new GameUI(app, minimap);
      Object.assign(ui, gameUI.api());
      gameUI.onCloseModal = () => { if (state === 'game' && app.mode === 'explore') app.renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); };
      window.__i18nMissing = missing;
      if (settings.quality && QUALITY[settings.quality]) app.setQuality(settings.quality);
      applyGraphics(app, settings.gfx);
      app.heroCam.firstPerson = settings.firstPerson;
      body.classList.remove('loading');
      applySettings();
      toTitle();
      window.__SCENE_READY__ = true;
      const params = new URLSearchParams(location.search);
      if (params.get('start') === 'new') startGame(false);
      if (params.get('start') === 'continue') startGame(true);
    },
    onError() { show($('#progress'), false); show($('#load-error'), true); },
    onMode(mode) { setBodyMode(mode); },
    onStats({ fps, calls, tris }) { $('#stats').textContent = `${Math.round(fps)} fps · ${calls} draws · ${(tris / 1e6).toFixed(1)}M tris`; },
    onFrame,
    onAutoQuality(key) { settings.quality = key; settings.autoStepped = true; saveSettings(); app.setQuality(key); applyGraphics(app, settings.gfx); ui.notify?.(t('cc.autoQ'), t('toast.autoQuality', { q: t(`cc.q.${key}`) })); },
    onContextLost() { show($('#flash-error'), true); },
  });
  app.load();
} catch (err) {
  console.error(err);
  show($('#progress'), false);
  show($('#load-error'), true);
}

$('#btn-new').addEventListener('click', () => { if (!app.game.hasSave() || confirm(t('menu.confirmNew'))) startGame(false); });
$('#btn-continue').addEventListener('click', () => startGame(true));
$('#btn-settings').addEventListener('click', () => { cc.show('graphics'); toggleCC(true); });
$('#btn-settings2').addEventListener('click', () => { cc.show('play'); toggleCC(true); });
$('#btn-journal').addEventListener('click', () => openPanel('#journal-screen'));
$('#btn-journal2').addEventListener('click', () => openPanel('#journal-screen'));
$('#btn-map').addEventListener('click', () => { pause(false); gameUI.openHub('map'); });
$('#btn-resume').addEventListener('click', () => pause(false));
$('#btn-cinematic').addEventListener('click', () => startCruise(false));
$('#btn-cruise').addEventListener('click', () => startCruise(true));
// districts: Solana Bay <-> Neon Sky Dome
async function travelDistrict(toNeon) {
  ui.toast(t(toNeon ? 'toast.neonLoading' : 'toast.neonLeave'));
  if (toNeon) { await app.neon.enter(); ui.toast(t('toast.neonArrive')); } else app.neon.exit();
  const lbl = $('#district-label');
  if (lbl) { lbl.dataset.i18n = app.neon.active ? 'pause.neonBack' : 'pause.neon'; lbl.textContent = t(lbl.dataset.i18n); }
}
// title shortcuts into the game's hub: start (or continue) and open the tab
for (const [id, tab] of [['#btn-t-map', 'missions'], ['#btn-t-garage', 'garage'], ['#btn-t-records', 'records']]) {
  $(id).addEventListener('click', () => {
    startGame(app.game.hasSave());
    setTimeout(() => { document.exitPointerLock?.(); gameUI?.openHub(tab); }, 400);
  });
}
$('#btn-neon').addEventListener('click', async () => { startGame(app.game.hasSave()); await travelDistrict(true); });
$('#btn-district').addEventListener('click', async () => {
  pause(false);
  // from Aurora Lake the button brings you home
  if (app.auroraLake?.active || app.cliffs?.active) { app.experiences.stop(); app.auroraLake?.exit(); app.cliffs?.exit(); ui.toast(t('toast.neonLeave')); return; }
  await travelDistrict(!app.neon.active);
});
$('#btn-quit').addEventListener('click', () => { app.game.save(); toTitle(); });
$('#retry').addEventListener('click', () => location.reload());

document.addEventListener('pointerlockchange', () => {
  if (!document.pointerLockElement && state === 'game' && (app.mode === 'explore') && !app.game.dialogue && !cc?.open) {
    // releasing the mouse opens the menu, as in most PC games
    setTimeout(() => { if (!document.pointerLockElement && state === 'game' && app.mode === 'explore' && !cc?.open) pause(true); }, 60);
  }
});

function doAction(a, e) {
  if (!app?.ready) return;
  if (a === 'control') { if (gameUI && (!$('#modal').hidden || !$('#hub').hidden)) return; toggleCC(); return; }
  if (a === 'diagnostics') { settings.diag = !settings.diag; saveSettings(); applySettings(); return; }
  if (cc?.open || state !== 'game') return;
  if (a === 'map' || a === 'missions' || a === 'inventory') {
    if (app.mode === 'cruise') return;
    const tab = { map: 'map', missions: 'missions', inventory: 'inventory' }[a];
    if (!$('#hub').hidden && gameUI.hubTab === tab) { gameUI.openHub(null); gameUI.onCloseModal?.(); } else gameUI.openHub(tab);
    return;
  }
  if (!$('#modal').hidden || !$('#hub').hidden) return;
  const g = app.game, W = app.combat, H = app.hero;
  if (app.mode === 'cruise') {
    cruiseIdle = 0;
    if (a === 'interact') exploreFromCruise();
    if (a === 'jump' || a === 'photo') cruiseCommand('pause');
    if (a === 'hud') body.classList.toggle('hide-ui');
    return;
  }
  const foot = app.mode === 'explore', car = app.mode === 'play';
  if (a === 'interact') { if (g.dialogue) { g.interact('interact'); e?.preventDefault(); } else app.interaction.trigger('interact'); }
  if (a === 'jump' && g.dialogue) { g.interact('jump'); e?.preventDefault(); }
  if (a === 'drive') { if (car) app.exitCar(); else app.interaction.trigger('drive'); }
  // on foot
  if (foot && !g.dialogue) {
    if (a === 'crouch') { H.crouch = !H.crouch; }
    if (a === 'walk') { H.walkMode = !H.walkMode; ui.toast(H.walkMode ? t('toast.walk') : t('toast.jog')); }
    if (a === 'reload') W.reload();
    if (a === 'inspect' && W.armed && !W.reloading) { app.rig?.inspect(); app.fp?.inspect(); }
    if (a === 'drop') W.drop();
    if (a === 'wheel') gameUI.openWheel(true);
    if (a === 'wheelNext') { const owned = WEAPON_ORDER.filter((k) => W.owned[k]); W.equip(owned[(owned.indexOf(W.current) + 1) % owned.length]); }
    if (a.startsWith('slot')) { const k = WEAPON_ORDER[+a.slice(4) - 1]; if (k && W.owned[k]) W.equip(k); }
  }
  // in a vehicle
  if (car) {
    if (a === 'lights') { app.player.headOn = !app.player.headOn; ui.toast(t('toast.lights', { s: app.player.headOn ? t('toast.on') : t('toast.off') })); }
    if (a === 'carCamera') app.chase.cycle();
    if (a === 'reload') {
      const p = app.player.pos;
      const i = Math.round(p.x / 100), j = Math.round(p.z / 100);
      if (Math.abs(p.x - i * 100) < Math.abs(p.z - j * 100)) app.player.place(i * 100 - 5.6, p.z, 0); else app.player.place(p.x, j * 100 + 5.6, Math.PI / 2);
    }
  }
  if (a === 'fireworks' && (foot || car) && g.progress.stage >= 5) g.userFirework();
  if (a === 'fireworks' && e === null && g.progress.stage < 5) actions.fireworks(14);
  if (a === 'photo' && (foot || app.mode === 'photo') && !g.dialogue) {
    if (app.mode === 'photo') app.setMode('explore'); else { app.setMode('photo'); ui.toast(t('toast.photoMode')); }
  } else if (a === 'jump' && app.mode === 'photo') {
    e?.preventDefault();
    ui.flash();
    app.audio.shutter?.();
    app.thumbnail(480, 270).then((url) => { g.progress.photos.push({ id: 'free', name: `${$('#loc-district').textContent} · ${$('#clock').textContent}`, url }); g.save(); ui.toast(t('toast.savedAlbum')); });
  }
  if (a === 'weather') {
    const keys = ['clear', 'cloudy', 'rain', 'storm', 'fog'];
    const next = keys[(keys.indexOf(app.env.weatherKey) + 1) % keys.length];
    app.env.setWeather(next);
    ui.toast(t('toast.weather', { w: t(`weather.${next}`) }));
  }
  if (a === 'hud') body.classList.toggle('hide-ui');
  if (a === 'camera' && (foot || app.mode === 'drone')) setCamera(app.mode === 'drone' ? 'third' : app.heroCam.firstPerson ? 'free' : 'first');
}

addEventListener('keydown', (e) => {
  if (!app?.ready || e.repeat) return;
  if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement) return;
  const arrow = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' }[e.key];
  if (arrow) { const mr = menuRoot(); if (mr) { e.preventDefault(); menuMove(mr, arrow); return; } }
  if ((e.key === 'Enter' || e.key === ' ') && menuRoot()) return; // the focused menu button handles it natively
  const acts = app.input.actionFor(e.code);
  if (acts.includes('control') || acts.includes('diagnostics')) e.preventDefault();
  if (e.code === 'Escape') {
    if (cc?.open) { toggleCC(false); return; }
    if (gameUI && !$('#modal').hidden) { gameUI.closeModal(); return; }
    if (gameUI && !$('#hub').hidden) { gameUI.openHub(null); gameUI.onCloseModal?.(); return; }
    if (!$('#journal-screen').hidden) { show($('#journal-screen'), false); return; }
    if (state === 'paused') { pause(false); return; }
    if (state === 'game') {
      if (app.mode === 'cruise' && cruiseFromTitle) { app.cruise.stop(); toTitle(); return; }
      if (app.mode === 'photo') { app.setMode('explore'); return; }
      if (app.mode === 'director' || app.mode === 'drone') { setCamera('third'); return; }
      pause(true);
    }
    return;
  }
  if (app.mode === 'cruise' && (e.code === 'KeyO' || e.code === 'Enter')) { doAction(e.code === 'Enter' ? 'interact' : 'photo', e); return; }
  if (app.mode === 'cruise' && !cc?.open && ['BracketLeft', 'BracketRight', 'Minus', 'Equal', 'NumpadSubtract', 'NumpadAdd'].includes(e.code)) { cruiseStep(['BracketRight', 'Equal', 'NumpadAdd'].includes(e.code) ? 1 : -1); return; }
  // shared keys mean different things by context (C: crouch on foot, camera in a car)
  const flying = app.mode === 'drone', car = app.mode === 'play';
  // while a menu owns the input only menu toggles get through — gameplay
  // keys (E, F, R, 1-5, G, T...) must never act behind an open screen
  const menuOpen = app.input.blocked || !$('#modal').hidden || !$('#hub').hidden || cc?.open;
  for (const a of acts) {
    if (menuOpen && !['control', 'map', 'missions', 'inventory', 'diagnostics', 'hud'].includes(a)) continue;
    if (flying && (a === 'interact' || a === 'jump')) continue;
    if (['up', 'down', 'forward', 'back', 'left', 'right', 'run', 'aim', 'fire', 'horn', 'handbrake'].includes(a)) continue;
    if (car && a === 'crouch') continue;
    if (!car && a === 'carCamera') continue;
    doAction(a, e);
  }
  if (['Tab', 'F3'].includes(e.code) && state === 'game') e.preventDefault();
  if (e.code === 'Space' && state === 'game' && !menuOpen) e.preventDefault();
});

addEventListener('keyup', (e) => {
  if (!app?.ready) return;
  if (app.input.actionFor(e.code).includes('wheel') && app.combat?.wheelOpen) gameUI.openWheel(false);
});

// language: everything re-renders live
onLangChange(() => {
  applyDom();
  if (app?.ready) {
    app.game.showLine?.();
    if (cc?.open) cc.render();
    if (state === 'paused') pauseTexts();
    if (state === 'title') titleTexts();
    $('#cruise-esc').textContent = cruiseFromTitle ? t('cruiseHud.title') : t('cruiseHud.menu');
    $('#cruise-obs').textContent = app.cruise?.observe ? t('cruiseHud.resume') : t('cruiseHud.observe');
    locTimer = 0;
    lastTitle = '';
    if (!$('#journal-screen').hidden) fillJournal();
    if (gameUI) gameUI.lastMoney = null;
    if (gameUI && !$('#hub').hidden) gameUI.renderHub();
    if (gameUI && !$('#modal').hidden) gameUI.modalRender?.();
    $('#subtitle').classList.remove('show');
    $('#banner').classList.remove('show');
    $('#prompt').dataset.k = '';
    ui.toast(t('toast.langChanged'));
  }
});

// touch joystick
const pad = $('#joystick'), knob = $('#joystick-knob');
let padId = null;
function movePad(e) {
  const r = pad.getBoundingClientRect();
  let x = (e.clientX - r.left - r.width / 2) / 40, y = (e.clientY - r.top - r.height / 2) / 40;
  const l = Math.hypot(x, y);
  if (l > 1) { x /= l; y /= l; }
  knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
  app?.input?.touchMove.set(x, y);
}
pad.addEventListener('pointerdown', (e) => { padId = e.pointerId; pad.setPointerCapture(e.pointerId); movePad(e); });
pad.addEventListener('pointermove', (e) => { if (e.pointerId === padId) movePad(e); });
const endPad = (e) => { if (e.pointerId !== padId) return; padId = null; knob.style.transform = ''; app?.input?.touchMove.set(0, 0); };
pad.addEventListener('pointerup', endPad);
pad.addEventListener('pointercancel', endPad);

window.__CITY__ = { get app() { return app; }, start: startGame, get ui() { return gameUI; }, get cc() { return cc; }, pause: (v) => pause(v), toTitle: () => toTitle() };

// ?debug: deterministic still-frame helpers used for visual QA
if (new URLSearchParams(location.search).has('debug')) {
  // contact sheet: render each sky preset from one fixed viewpoint into a grid
  // (used for before/after comparisons of the sky system)
  window.__sheet = async ({ presets, view = { x: 436, z: 118, yaw: -Math.PI / 2 + 0.35, pitch: -0.32 }, W = 400, H = 300, cols = 3, steps = 45 } = {}) => {
    const { SKY_PRESETS } = await import('./game/environment.js');
    presets = presets || Object.keys(SKY_PRESETS);
    const rows = Math.ceil(presets.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows;
    const g = c.getContext('2d'); g.font = 'bold 16px sans-serif';
    for (let i = 0; i < presets.length; i++) {
      const k = presets[i], x = (i % cols) * W, y = Math.floor(i / cols) * H;
      app.env.applyPreset(k, true);
      app.hero.place(view.x, view.z, 0, view.y); app.heroCam.init = false; window.__snap(2, 1 / 30);
      app.heroCam.fpYaw = view.yaw; app.heroCam.fpPitch = view.pitch;
      window.__snap(steps, 1 / 15);
      const img = document.getElementById('__dbg'); await img.decode();
      g.drawImage(img, x, y, W, H);
      g.fillStyle = '#000a'; g.fillRect(x, y, 130, 24); g.fillStyle = '#fff'; g.fillText(k, x + 6, y + 17);
    }
    const img = document.getElementById('__dbg'); img.src = c.toDataURL('image/jpeg', 0.9); img.style.objectFit = 'contain'; await img.decode();
    return presets;
  };
  // hero contact sheet: runs the real explore frame (hero, combat, rigs), then
  // frames the protagonist from orbit angles. poses: [{ name, az, el, dist, h, steps, setup }]
  window.__heroSheet = async (poses, { W = 480, H = 480, cols = 3 } = {}) => {
    const rows = Math.ceil(poses.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows;
    const g = c.getContext('2d'); g.font = 'bold 16px sans-serif';
    app.paused = true;
    for (let i = 0; i < poses.length; i++) {
      const v = poses[i], x = (i % cols) * W, y = Math.floor(i / cols) * H;
      v.setup?.();
      const dt = 1 / 30;
      for (let k = 0; k < (v.steps ?? 20); k++) { app.time += dt; v.each?.(k); app.updateFrame(dt); }
      const h = app.hero, a = h.yaw + (v.az ?? 0), el = v.el ?? 0.15, d = v.dist ?? 2.6;
      const tgt = new THREE.Vector3(h.pos.x, h.pos.y + (v.h ?? 1.2), h.pos.z);
      app.camera.position.set(tgt.x + Math.sin(a) * Math.cos(el) * d, tgt.y + Math.sin(el) * d, tgt.z + Math.cos(a) * Math.cos(el) * d);
      app.camera.up.set(0, 1, 0); app.camera.lookAt(tgt); app.camera.fov = v.fov ?? 40; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld();
      h.char.root.visible = true; h.fpHidden = false;
      app.fp && (app.fp.pass.enabled = false);
      app.renderReflection(); app.post.dissolve = 0; app.post.render(dt, app.time);
      const img = new Image(); img.src = app.renderer.domElement.toDataURL('image/jpeg', 0.9); await img.decode();
      const sw = img.width, sh = img.height, s = Math.min(sw, sh);
      g.drawImage(img, (sw - s) / 2, (sh - s) / 2, s, s, x, y, W, H);
      g.fillStyle = '#000a'; g.fillRect(x, y, 200, 24); g.fillStyle = '#fff'; g.fillText(v.name || String(i), x + 6, y + 17);
    }
    let img = document.getElementById('__dbg');
    if (!img) { img = document.createElement('img'); img.id = '__dbg'; img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:60;pointer-events:none;object-fit:contain;background:#000'; document.body.appendChild(img); }
    img.src = c.toDataURL('image/jpeg', 0.9); await img.decode();
    return c.toDataURL('image/jpeg', 0.88);
  };
  // weapon-pose QA: rows of { label, weapon, aim, move:[x,z] (m/s, hero-relative), fire, reload, steps }
  // rendered from four sides and saved to qa/<name>.jpg
  window.__rigSheet = async (name, rows, { angles = [0, 0.9, -1.4, Math.PI], dist = 2.3, h = 1.25, W = 400 } = {}) => {
    const C = app.combat;
    if (document.pointerLockElement) document.exitPointerLock();
    app.heroCam.firstPerson = false;
    for (const k of ['smg', 'shotgun', 'rifle']) if (!C.owned[k]) C.give(k, 90);
    const poses = [];
    for (const r of rows) for (const az of angles) poses.push({
      name: `${r.label} ${az.toFixed(1)}`, az, el: r.el ?? 0.12, dist: r.dist ?? dist, h: r.h ?? h, steps: r.steps ?? 30,
      setup: () => { C.equip(r.weapon || 'unarmed'); if (r.aim) app.input.keys.add('Mouse2'); else app.input.keys.delete('Mouse2'); app.hero.vel.set(0, 0, 0); app.hero.crouch = !!r.crouch; if (r.reload) { C.ammo[C.current].mag = 0; C.reload(); } },
      each: (k) => {
        if (r.move) { const y = app.hero.yaw; const f = [Math.sin(y), Math.cos(y)], rt = [-Math.cos(y), Math.sin(y)]; app.hero.vel.x = f[0] * r.move[1] + rt[0] * r.move[0]; app.hero.vel.z = f[1] * r.move[1] + rt[1] * r.move[0]; }
        if (r.jumpAt === k) { app.hero.vel.y = 4.6; app.hero.grounded = false; app.hero.pos.y += 0.05; }
        if (r.fire && k % 6 === 0 && C.armed) { C.cool = 0; C.ammo[C.current].mag = Math.max(1, C.ammo[C.current].mag); C.fire(); }
      },
    });
    const url = await window.__heroSheet(poses, { W, H: W, cols: angles.length });
    app.input.keys.delete('Mouse2');
    const b = await (await fetch(url)).blob();
    return (await fetch(`/__dev/qa?name=${name}`, { method: 'POST', body: b })).status;
  };
  // timeline sheet: run real frames, capture from a camera fixed relative to the
  // player's car (car-local offset + look) at the listed frame counts
  window.__carSheet = async (name, { start, marks, cam = [5, 2.2, 3.5], look = [0, 0.9, 0], W = 420, cols = 4, fov = 45, each } = {}) => {
    const rows = Math.ceil(marks.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = W * rows * 0.75;
    const g = c.getContext('2d'); g.font = 'bold 15px sans-serif';
    app.paused = true;
    start?.();
    let f = 0;
    for (let i = 0; i < marks.length; i++) {
      while (f < marks[i].f) { app.time += 1 / 30; each?.(f); app.updateFrame(1 / 30); f++; }
      const P = app.player; P.root.updateMatrixWorld(true);
      const cp = new THREE.Vector3(...cam).applyMatrix4(P.root.matrixWorld), lp = new THREE.Vector3(...look).applyMatrix4(P.root.matrixWorld);
      app.camera.position.copy(cp); app.camera.up.set(0, 1, 0); app.camera.lookAt(lp); app.camera.fov = fov; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld();
      if (app.fp) app.fp.pass.enabled = false;
      app.renderReflection(); app.post.dissolve = 0; app.post.render(1 / 30, app.time);
      const img = new Image(); img.src = app.renderer.domElement.toDataURL('image/jpeg', 0.9); await img.decode();
      const sw = img.width, sh = img.height, tw = sw, th = sw * 0.75;
      const x = (i % cols) * W, y = Math.floor(i / cols) * W * 0.75;
      g.drawImage(img, 0, (sh - th) / 2, tw, th, x, y, W, W * 0.75);
      g.fillStyle = '#000a'; g.fillRect(x, y, 230, 22); g.fillStyle = '#fff'; g.fillText(marks[i].label || String(marks[i].f), x + 6, y + 16);
    }
    app.paused = false;
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    return (await fetch(`/__dev/qa?name=${name}`, { method: 'POST', body: b })).status;
  };
  // sky audit: every listed preset from one fixed camera, settled, saved to qa/<name>.jpg
  window.__skyAudit = async (name, keys, view, { W = 400, H = 225, cols = 4, steps = 60, before } = {}) => {
    if (!keys) { const { SKY_PRESETS } = await import('./game/environment.js'); keys = Object.keys(SKY_PRESETS); }
    const rows = Math.ceil(keys.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows;
    const g = c.getContext('2d'); g.font = 'bold 14px sans-serif';
    app.paused = true; app.setMode('still');
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      app.env.applyPreset(k, true); before?.(k); app.applyColorScript?.(1);
      { const a0 = app.env.compute(); if (app.seaMist) app.seaMist.amount = a0.seaMist ?? 0; if (app.birds) app.birds.uniforms.uBirdAmount.value = a0.birds ?? 0; app.skyDecor?.snap(a0, app.camera, app.pxScale()); if (app.lightShow && !app.lightShow.active) app.lightShow.update(60); }
      const put = () => { app.camera.position.set(...view.pos); app.camera.up.set(0, 1, 0); app.camera.lookAt(...view.look); app.camera.fov = view.fov || 60; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld(); };
      put();
      for (let s = 0; s < steps; s++) { app.time += 1 / 30; app.updateFrame(1 / 30); }
      put();
      app.renderReflection(); app.post.dissolve = 0; app.post.render(1 / 30, app.time);
      const img = new Image(); img.src = app.renderer.domElement.toDataURL('image/jpeg', 0.9); await img.decode();
      const sw = img.width, sh = Math.round(sw * H / W);
      g.drawImage(img, 0, (img.height - sh) / 2, sw, sh, (i % cols) * W, Math.floor(i / cols) * H, W, H);
      g.fillStyle = '#000a'; g.fillRect((i % cols) * W, Math.floor(i / cols) * H, 130, 20); g.fillStyle = '#fff'; g.fillText(k, (i % cols) * W + 5, Math.floor(i / cols) * H + 15);
    }
    app.paused = false;
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
    return (await fetch(`/__dev/qa?name=${name}`, { method: 'POST', body: b })).status;
  };
  // a view aimed at the sun (sign 1) or away from it (-1), or at the moon by night
  window.__mk = (sign, up, pos = [1000, 30, 260], fov = 65) => {
    const v = { pos, look: [0, 0, 0], fov };
    return [v, () => { const a = app.env.compute(); let d = a.sunDir; if (d[1] < -0.04 && a.moonDir) d = a.moonDir; const L = Math.hypot(d[0], d[2]) || 1; v.look = [pos[0] + sign * d[0] / L * 1000, pos[1] + up * 1000, pos[2] + sign * d[2] / L * 1000]; }];
  };
  // fireworks strip: a show from a fixed camera at several moments, with a
  // 1:1 native-pixel crop under each frame (to judge aliasing)
  window.__fwShot = async (name, { preset = 'starry', style = 'city', times = [4, 9, 15], pos = [900, 12, 250], look = [700, 150, 120], fov = 55, crop = [0.35, 0.15], seed } = {}) => {
    app.paused = true; app.setMode('still'); app.env.applyPreset(preset, true); app.applyColorScript?.(1);
    const put = () => { app.camera.position.set(...pos); app.camera.up.set(0, 1, 0); app.camera.lookAt(...look); app.camera.fov = fov; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld(); };
    { const a0 = app.env.compute(); if (app.seaMist) app.seaMist.amount = a0.seaMist ?? 0; if (app.birds) { app.birds.uniforms.uBirdAmount.value = a0.birds ?? 0; app.birds.uniforms.uMurmur.value = 0; } app.skyDecor?.snap({ ...a0, lanterns: 0, fireflies: 0, motes: 0, balloons: 0 }, app.camera, app.pxScale()); }
    put(); for (let s = 0; s < 30; s++) { app.time += 1 / 30; app.updateFrame(1 / 30); }
    const F = app.fireworks; F.queue.length = 0; F.flashes.length = 0;
    if (seed != null) { const { mulberry32 } = await import('./core/util.js'); F.rand = mulberry32(seed); }
    F.show(new THREE.Vector3(720, 2, 120), 60, style);
    const W = 640, H = 360; const c = document.createElement('canvas'); c.width = W * times.length; c.height = H * (crop ? 2 : 1); const g = c.getContext('2d');
    let last = 0;
    for (let i = 0; i < times.length; i++) {
      const n = Math.round((times[i] - last) * 30); last = times[i];
      for (let s = 0; s < n; s++) { app.time += 1 / 30; put(); app.updateFrame(1 / 30); }
      put(); app.renderReflection(); app.post.dissolve = 0; app.post.render(1 / 30, app.time);
      const src = app.renderer.domElement, sh = Math.round(src.width * H / W);
      g.imageSmoothingEnabled = true; g.drawImage(src, 0, (src.height - sh) / 2, src.width, sh, i * W, 0, W, H);
      if (crop) { g.imageSmoothingEnabled = false; g.drawImage(src, src.width * crop[0], src.height * crop[1], W / 2, H / 2, i * W, H, W, H); }
    }
    app.paused = false;
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    return (await fetch(`/__dev/qa?name=${name}`, { method: 'POST', body: b })).status;
  };
  // one shell of each type fired in front of a fixed camera, frames at `at`
  // seconds after the break (light show off) -> qa/<name>.jpg
  window.__fwTypes = async (name, { types = ['peony', 'chrys', 'willow', 'kamuro', 'ring', 'heart', 'palm', 'crossette', 'strobe', 'change', 'multi', 'comet'], at = [0.6, 1.6], dist = 520, cal = 1.4, preset = 'starry', cols = 4, fov = 55 } = {}) => {
    const F = app.fireworks; app.paused = true; app.setMode('still'); app.env.applyPreset(preset, true); app.applyColorScript?.(1);
    if (app.birds) { app.birds.uniforms.uBirdAmount.value = 0; app.birds.uniforms.uMurmur.value = 0; }
    const pos = [470, 10, 150], look = [470 + dist, 160, 150];
    const put = () => { app.camera.position.set(...pos); app.camera.up.set(0, 1, 0); app.camera.lookAt(...look); app.camera.fov = fov; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld(); };
    const W = 480, H = 360, rows = Math.ceil(types.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols * at.length; c.height = H * rows; const g = c.getContext('2d'); g.font = 'bold 16px sans-serif';
    for (let i = 0; i < types.length; i++) {
      F.queue.length = 0; F.flashes.length = 0;
      for (let s = 0; s < 200; s++) { app.time += 1 / 30; app.updateFrame(1 / 30); }
      app.lightShow?.stop();
      const ft = F.launch(new THREE.Vector3(470 + dist, 0, 150), { type: types[i], height: 150, caliber: cal });
      for (let j = 0; j < at.length; j++) {
        while (F.time < ft + at[j]) { app.time += 1 / 60; put(); app.updateFrame(1 / 60); }
        put(); app.renderReflection(); app.post.dissolve = 0; app.post.render(1 / 60, app.time);
        const src = app.renderer.domElement, sw = src.height * W / H, x = ((i % cols) * at.length + j) * W, y = Math.floor(i / cols) * H;
        g.drawImage(src, (src.width - sw) / 2, 0, sw, src.height, x, y, W, H);
        g.fillStyle = '#ff0'; g.fillText(`${types[i]} +${at[j]}s`, x + 5, y + 18);
      }
    }
    app.paused = false;
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.88));
    return (await fetch(`/__dev/qa?name=${name}`, { method: 'POST', body: b })).status;
  };
  // NaN/Inf hunter: renders the raw scene into a half-float target, counts
  // non-finite pixels, and narrows them to the meshes that produce them
  // (non-finite pixels become black spots after the post chain sanitizes them)
  window.__nanHunt = (maxReport = 12) => {
    const R = app.renderer, W = 512, H = Math.round(512 * innerHeight / innerWidth);
    const rt = window.__nanRT || (window.__nanRT = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType }));
    const buf = new Uint16Array(W * H * 4);
    const count = () => {
      R.setRenderTarget(rt); R.setClearColor(0, 0); R.clear(); R.render(app.scene, app.camera); R.setRenderTarget(null);
      R.readRenderTargetPixels(rt, 0, 0, W, H, buf);
      let n = 0; for (let i = 0; i < buf.length; i++) { if ((i & 3) !== 3 && (buf[i] & 0x7c00) === 0x7c00) n++; }
      return n;
    };
    app.renderReflection();
    const base = count();
    if (!base) return { base };
    // hierarchical: hide a node; if the count drops, descend into its children
    const hits = [];
    const visit = (node, path, depth) => {
      for (const o of node.children) {
        if (!o.visible) continue;
        o.visible = false; const n = count(); o.visible = true;
        if (n >= base) continue;
        const p = `${path}/${o.name || o.type}`;
        const kids = o.children.filter((c) => c.visible);
        if (kids.length && depth < 6) {
          const before = hits.length; visit(o, p, depth + 1);
          if (hits.length === before || o.isMesh) hits.push([p, o.material?.type, o.material?.name, base - n]);
        } else hits.push([p, o.material?.type, o.material?.name, base - n]);
      }
    };
    visit(app.scene, '', 0);
    hits.sort((a, b) => b[3] - a[3]);
    return { base, hits: hits.slice(0, maxReport) };
  };
  // free-camera contact sheet: fixed world camera poses (position + look target)
  window.__views = async (views, { W = 400, H = 300, cols = 2, steps = 30, before } = {}) => {
    const rows = Math.ceil(views.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows;
    const g = c.getContext('2d'); g.font = 'bold 16px sans-serif';
    app.setMode('still');
    for (let i = 0; i < views.length; i++) {
      const v = views[i], x = (i % cols) * W, y = Math.floor(i / cols) * H;
      before?.(v);
      app.camera.position.set(...v.pos); app.camera.up.set(0, 1, 0); app.camera.lookAt(...v.look);
      app.camera.fov = v.fov || 60; app.camera.updateProjectionMatrix();
      window.__snap(v.steps ?? steps, 1 / 30);
      const img = document.getElementById('__dbg'); await img.decode();
      g.drawImage(img, x, y, W, H);
      g.fillStyle = '#000a'; g.fillRect(x, y, 170, 24); g.fillStyle = '#fff'; g.fillText(v.name, x + 6, y + 17);
    }
    const img = document.getElementById('__dbg'); img.src = c.toDataURL('image/jpeg', 0.9); img.style.objectFit = 'contain'; await img.decode();
  };
  // experience contact sheet: run each special experience through the real
  // runner and game camera, settle `steps` frames, optionally pin the clock
  window.__expSheet = async ({ keys, W = 640, H = 480, cols = 3, steps = 60, clock = {} } = {}) => {
    const { EXPERIENCES } = await import('./game/experiences.js');
    keys = keys || EXPERIENCES.map((e) => e.key);
    const rows = Math.ceil(keys.length / cols);
    const c = document.createElement('canvas'); c.width = W * cols; c.height = H * rows;
    const g = c.getContext('2d'); g.font = 'bold 18px sans-serif';
    const banner = app.ui.banner; app.ui.banner = () => {};
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i], x = (i % cols) * W, y = Math.floor(i / cols) * H;
      app.experiences.run(k);
      window.__snap(3, 1 / 30);
      if (clock[k] != null) { app.env.clock = clock[k] * 60; app.env.hold = true; }
      window.__snap(steps, 1 / 30);
      const img = document.getElementById('__dbg'); await img.decode();
      g.drawImage(img, x, y, W, H);
      g.fillStyle = '#000a'; g.fillRect(x, y, 170, 26); g.fillStyle = '#fff'; g.fillText(k, x + 7, y + 19);
    }
    app.experiences.stop(); app.ui.banner = banner;
    const img = document.getElementById('__dbg'); img.src = c.toDataURL('image/jpeg', 0.9); img.style.objectFit = 'contain'; await img.decode();
    for (const e of document.body.children) if (e.id !== '__dbg') e.style.visibility = 'hidden';
    return keys;
  };
  // destination previews for the selector: renders every experience at its
  // real stage (after it has settled) and every sky preset over the bay, and
  // saves 16:9 JPEGs through the dev server (public/assets/previews/)
  window.__previews = async ({ only, W = 640, H = 360, steps = 600, exps = true, skies = true } = {}) => {
    const { EXPERIENCES } = await import('./game/experiences.js');
    const { SKY_PRESETS } = await import('./game/environment.js');
    const save = async (name) => {
      const src = app.renderer.domElement, sw = src.width, sh = Math.round(sw * H / W);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      c.getContext('2d').drawImage(src, 0, Math.round((src.height - sh) / 2), sw, sh, 0, 0, W, H);
      const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
      await fetch(`/__dev/preview?name=${name}`, { method: 'POST', body: blob });
      return name;
    };
    const done = [];
    const banner = app.ui.banner; app.ui.banner = () => {};
    app.setMode('explore'); // experiences frame through the game camera
    for (const X of EXPERIENCES) {
      if (!exps || (only && !only.includes(X.key))) continue;
      app.experiences.run(X.key);
      window.__snap(3, 1 / 30); window.__snap(steps, 1 / 30);
      done.push(await save(`exp_${X.key}`));
    }
    app.experiences.stop(); app.auroraLake?.exit(); app.cliffs?.exit(); app.ui.banner = banner;
    for (const k of Object.keys(SKY_PRESETS)) {
      if (!skies || (only && !only.includes(k))) continue;
      app.env.applyPreset(k, true);
      app.setMode('still');
      // from the bay toward the skyline: sky and city together, horizon low in the frame
      const put = () => { app.camera.position.set(1000, 14, 260); app.camera.up.set(0, 1, 0); app.camera.lookAt(300, 110, 60); app.camera.fov = 55; app.camera.updateProjectionMatrix(); app.camera.updateMatrixWorld(); };
      put();
      for (let s = 0; s < 120; s++) { app.time += 1 / 30; app.updateFrame(1 / 30); }
      put();
      window.__snap(1, 1 / 30); put(); window.__snap(1, 1 / 30);
      done.push(await save(`sky_${k}`));
    }
    return done;
  };
  // inspect native pixels: zoom the last snapshot around (cx, cy) in 0..1
  window.__zoom = (cx = 0.5, cy = 0.5, k = 2.6) => {
    const img = document.getElementById('__dbg');
    if (!img) return;
    img.style.transformOrigin = `${cx * 100}% ${cy * 100}%`;
    img.style.transform = k === 1 ? '' : `scale(${k})`;
    img.style.imageRendering = 'pixelated';
  };
  window.__snap = (steps = 1, dt = 1 / 30) => {
    app.paused = true;
    for (let i = 0; i < steps; i++) { app.time += dt; app.updateFrame(dt); }
    app.renderer.info.reset();
    app.renderReflection();
    app.post.dissolve = 0;
    app.post.render(dt, app.time);
    const url = app.renderer.domElement.toDataURL('image/png');
    let img = document.getElementById('__dbg');
    if (!img) {
      img = document.createElement('img');
      img.id = '__dbg';
      img.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:2;pointer-events:none;object-fit:cover';
      document.body.appendChild(img);
    }
    img.src = url;
    return { calls: app.renderer.info.render.calls, tris: app.renderer.info.render.triangles, pos: app.camera.position.toArray().map((v) => +v.toFixed(1)) };
  };
}

// ?debug: synchronous frame-time profiler (CPU + GPU, gl.finish per frame)
if (new URLSearchParams(location.search).has('debug')) {
  window.__perf = (n = 30, dt = 1 / 60) => {
    const gl = app.renderer.getContext();
    const px = new Uint8Array(4);
    const times = [];
    app.paused = true;
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      app.time += dt;
      app.renderer.info.reset();
      app.updateFrame(dt);
      app.renderReflection();
      app.post.render(dt, app.time);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // forces GPU completion
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const avg = times.reduce((a, b) => a + b, 0) / n;
    return { avg: +avg.toFixed(1), p50: +times[n >> 1].toFixed(1), p95: +times[Math.floor(n * 0.95)].toFixed(1), max: +times[n - 1].toFixed(1), calls: app.renderer.info.render.calls, tris: +(app.renderer.info.render.triangles / 1e6).toFixed(1) };
  };
}

// ?debug: fixed-pose GPU benchmark. Freezes the world after settling, then
// times whole frames (reflection + shadows + post) on identical content.
if (new URLSearchParams(location.search).has('debug')) {
  window.__bench = (poses = [
    { name: 'street', pos: [300, 1.7, -100], look: [600, 20, -100] },
    { name: 'promenade', pos: [440, 2, 60], look: [430, 8, -200] },
    { name: 'elevated', pos: [520, 60, 300], look: [200, 30, -100] },
  ], n = 15) => {
    const R = app.renderer, gl = R.getContext(), px = new Uint8Array(4);
    app.setMode('still'); app.paused = true;
    const out = {};
    for (const p of poses) {
      app.camera.position.set(...p.pos); app.camera.lookAt(...p.look);
      for (let i = 0; i < 4; i++) { app.time += 1 / 60; app.updateFrame(1 / 60); }
      app.scatter && (app.scatter._last = null, app.scatter.update(app.camera.position));
      const t = []; let calls = 0, tris = 0;
      R.info.autoReset = false;
      for (let i = 0; i < n; i++) {
        R.info.reset();
        const t0 = performance.now();
        // shadows refresh every third frame in the game: do the same here
        app.renderReflection(); R.shadowMap.needsUpdate = i % 3 === 0; app.post.render(1 / 60, app.time);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        t.push(performance.now() - t0); calls = R.info.render.calls; tris = R.info.render.triangles;
      }
      R.info.autoReset = true;
      t.sort((a, b) => a - b);
      out[p.name] = { ms: +t[n >> 1].toFixed(1), calls, mtris: +(tris / 1e6).toFixed(1) };
    }
    return out;
  };
}

// ?debug: jump into the cruise at a fraction of its running time
if (new URLSearchParams(location.search).has('debug')) {
  window.__cruiseAt = (frac = 0) => {
    state = 'game';
    body.classList.remove('title'); body.classList.add('ingame');
    show($('#title-screen'), false);
    cruiseFromTitle = true;
    if (app.mode === 'cruise') app.cruise.stop();
    app.mode = 'cruise';
    setBodyMode('cruise');
    app.pendingCruise = false;
    const c = app.cruise;
    const T = frac * c.duration;
    let i = 0;
    while (i < c.N - 1 && c.time[i] < T) i++;
    c.start(app.camera, i * c.step);
    return { dur: +c.duration.toFixed(1), len: Math.round(c.length), maxLift: +c.maxLift.toFixed(1) };
  };
}

if (new URLSearchParams(location.search).has('debug')) {
  window.__app = app;
  window.__view = (pos, look, fov = 50) => {
    state = 'game';
    body.classList.remove('title'); body.classList.add('ingame');
    show($('#title-screen'), false);
    if (app.mode === 'cruise') app.cruise.stop();
    app.mode = 'still';
    setBodyMode('director');
    app.camera.position.set(...pos);
    app.camera.lookAt(...look);
    app.camera.fov = fov; app.camera.updateProjectionMatrix();
  };
}
