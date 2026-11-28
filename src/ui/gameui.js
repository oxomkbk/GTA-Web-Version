import { t, fmtMoney, fmtNum, keyLabel, fmtTime, onLangChange, langSwitchHTML, bindLangSwitches } from '../i18n/i18n.js';
import { WEAPONS, WEAPON_ORDER } from '../game/weapons.js';
import { ACHIEVEMENTS } from '../game/career.js';
import { VEHICLES } from '../game/player.js';

// ----------------------------------------------------------------------------
// GameUI: health / weapon / money / vehicle HUD, crosshair and hit markers,
// weapon wheel, notifications, achievements, knock-out screen, mission
// briefing, shop counters and the hub (map · missions · inventory · records).
// Every string comes from the locale files and re-renders on language change.
// ----------------------------------------------------------------------------

const $ = (s, r = document) => r.querySelector(s);
const later = (() => { const m = {}; return (k, ms, f) => { clearTimeout(m[k]); m[k] = setTimeout(f, ms); }; })();

import { Garage } from './garage.js';

export class GameUI {
  constructor(app, minimap) {
    this.app = app;
    this.minimap = minimap;
    const hud = $('#game-hud');
    hud.insertAdjacentHTML('beforeend', `
      <div id="hud-vitals"><div class="bar hp"><i></i></div><div class="bar st"><i></i></div></div>
      <div id="hud-money"><b></b><em></em></div>
      <div id="hud-weapon"><span class="wname"></span><span class="ammo"><b></b><small></small></span><span class="reload"></span></div>
      <div id="crosshair"><i></i><i></i><i></i><i></i><b></b></div>
      <div id="hud-vehicle"><span class="vname"></span><span class="gear"></span><div class="cond"><i></i></div><span class="vflags"></span></div>
      <div id="notify"><b></b><span></span></div>
      <div id="achv"><i>★</i><div><small></small><b></b><span></span></div></div>
      <div id="dmg-dir"></div>`);
    document.body.insertAdjacentHTML('beforeend', `
      <div id="wheel" hidden><div class="ring"></div><div class="center"><b></b><span></span></div></div>
      <div id="down-screen" hidden><div><p class="eyebrow"></p><h2></h2><p class="sub"></p></div></div>
      <section id="modal" hidden><div class="m-shell"></div></section>
      <section id="hub" hidden><div class="hub-shell"><nav class="hub-tabs"></nav><button class="hub-close" type="button">×</button><div class="hub-body"></div></div></section>`);
    this.modal = $('#modal');
    this.hub = $('#hub');
    $('.hub-close').addEventListener('click', () => this.openHub(null));
    this.hub.addEventListener('pointerdown', (e) => { if (e.target === this.hub) this.openHub(null); });
    this.modal.addEventListener('pointerdown', (e) => { if (e.target === this.modal) this.closeModal(); });
    this.hubTab = 'map';
    this.lastMoney = null;
    onLangChange(() => { if (!this.hub.hidden) this.renderHub(); if (!this.modal.hidden && this.modalRender) this.modalRender(); });
    this.mapView = { cx: 0, cz: 0, zoom: 1 };
  }

  // ------------------------------------------------------------ api used by systems
  api() {
    return {
      money: (m, d) => this.money(m, d),
      achievement: (n, d) => this.achievement(n, d),
      notify: (a, b) => this.notify(a, b),
      damage: (ang, amt) => this.damage(ang, amt),
      down: (on) => this.down(on),
      hitmarker: (kill) => this.hitmarker(kill),
      briefing: (d, ok) => this.briefing(d, ok),
      shop: (pl) => this.shop(pl),
      openHub: (tab) => { this.openHub(tab); if (!tab) this.onCloseModal?.(); },
      modalOpen: () => !this.modal.hidden || !this.hub.hidden,
      street: (s) => t(`streets.${s}`),
    };
  }

  money(m, delta) {
    const el = $('#hud-money');
    el.querySelector('b').textContent = fmtMoney(m);
    if (delta) {
      const e = el.querySelector('em');
      e.textContent = `${delta > 0 ? '+' : '−'}${fmtMoney(Math.abs(delta))}`;
      e.className = delta > 0 ? 'up show' : 'down show';
      later('money', 2200, () => { e.className = ''; });
    }
  }

  achievement(name, desc) {
    const el = $('#achv');
    el.querySelector('small').textContent = t('ach.unlocked');
    el.querySelector('b').textContent = name;
    el.querySelector('span').textContent = desc;
    el.classList.add('show');
    later('achv', 5200, () => el.classList.remove('show'));
  }

  notify(title, desc) {
    const el = $('#notify');
    el.querySelector('b').textContent = title;
    el.querySelector('span').textContent = desc;
    el.classList.add('show');
    later('notify', 5500, () => el.classList.remove('show'));
  }

  damage(ang, amt) {
    const el = $('#dmg-dir');
    el.style.setProperty('--a', `${ang}rad`);
    el.style.setProperty('--k', Math.min(1, 0.35 + amt / 20));
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    const f = $('#impact-flash'); f.classList.add('on'); later('imp', 120, () => f.classList.remove('on'));
  }

  down(on) {
    const el = $('#down-screen');
    el.hidden = !on;
    if (on) {
      el.querySelector('.eyebrow').textContent = t('down.eyebrow');
      el.querySelector('h2').textContent = t('down.title');
      el.querySelector('.sub').textContent = t('down.sub');
    }
  }

  hitmarker(kill) {
    const el = $('#crosshair');
    el.classList.remove('hit', 'kill'); void el.offsetWidth;
    el.classList.add(kill ? 'kill' : 'hit');
  }

  // ------------------------------------------------------------ per frame HUD
  frame() {
    const A = this.app;
    const H = A.hero, W = A.combat, P = A.player;
    const play = A.mode === 'play', foot = A.mode === 'explore';
    // vitals
    const v = $('#hud-vitals');
    v.querySelector('.hp i').style.width = `${Math.max(0, H.hp)}%`;
    v.querySelector('.hp').classList.toggle('low', H.hp < 30);
    v.querySelector('.st i').style.width = `${H.stamina * 100}%`;
    v.classList.toggle('show', (foot || play) && (H.hp < 99 || H.stamina < 0.98 || W.armed));
    if (this.lastMoney !== A.career.money) { this.lastMoney = A.career.money; this.money(A.career.money); }
    // weapon
    const wEl = $('#hud-weapon');
    const show = foot && W.armed;
    wEl.classList.toggle('show', show);
    if (show) {
      const a = W.ammo[W.current];
      wEl.querySelector('.wname').textContent = t(`weapons.${W.current}.name`);
      wEl.querySelector('.ammo b').textContent = a.mag;
      wEl.querySelector('.ammo small').textContent = `/ ${a.reserve}`;
      wEl.querySelector('.reload').textContent = W.reloading > 0 ? t('weapons.reloading') : a.mag === 0 ? t('weapons.pressReload', { key: keyLabel(A.input.bindings.reload[0]) }) : '';
    }
    const ch = $('#crosshair');
    ch.classList.toggle('show', show && (W.aimBlend > 0.3 || W.cool > 0));
    const spread = 6 + (W.bloom * 14) + (H.speed > 1 ? 6 : 0) + (W.aimBlend > 0.5 ? 0 : 8);
    ch.style.setProperty('--s', `${spread}px`);
    // vehicle
    const vh = $('#hud-vehicle');
    vh.classList.toggle('show', play);
    if (play) {
      vh.querySelector('.vname').textContent = t(`vehicles.${P.vid}`);
      vh.querySelector('.gear').textContent = P.gear === 'R' ? t('car.reverse') : P.gear === 'N' ? t('car.neutral') : t('car.gear', { g: P.gear });
      const c = vh.querySelector('.cond i');
      c.style.width = `${P.condition}%`;
      c.className = P.condition < 30 ? 'bad' : P.condition < 60 ? 'warn' : '';
      vh.querySelector('.vflags').textContent = `${P.headOn ? t('car.lightsOn') : t('car.lightsOff')}${P.condition <= 0 ? ' · ' + t('car.wrecked') : ''}`;
      $('#nitro-fill').parentElement.style.visibility = VEHICLES[P.vid]?.nitro ? 'visible' : 'hidden';
    }
    if (W.wheelOpen) this.renderWheel();
  }

  // ------------------------------------------------------------ weapon wheel
  openWheel(on) {
    const W = this.app.combat;
    W.openWheel(on);
    $('#wheel').hidden = !on;
    if (on) this.renderWheel(true);
    else { const k = this.wheelPick; if (k) W.equip(k); }
  }

  renderWheel(build) {
    const W = this.app.combat, el = $('#wheel');
    const owned = WEAPON_ORDER.filter((k) => W.owned[k]);
    const ring = el.querySelector('.ring');
    if (build || ring.childElementCount !== owned.length) {
      ring.innerHTML = owned.map((k, i) => {
        const a = (i / owned.length) * Math.PI * 2;
        return `<div class="slot" data-k="${k}" style="--x:${Math.sin(a) * 150}px;--y:${-Math.cos(a) * 150}px"><b>${t(`weapons.${k}.name`)}</b><small>${k === 'unarmed' ? '' : `${W.ammo[k].mag} / ${W.ammo[k].reserve}`}</small></div>`;
      }).join('');
    }
    const look = this.app.input.look;
    W.wheelVec.x += look.x; W.wheelVec.y += look.y;
    look.set(0, 0);
    if (W.wheelVec.length() > 160) W.wheelVec.setLength(160);
    const pick = W.wheelChoice() || W.current;
    this.wheelPick = pick;
    ring.querySelectorAll('.slot').forEach((s) => s.classList.toggle('on', s.dataset.k === pick));
    el.querySelector('.center b').textContent = t(`weapons.${pick}.name`);
    el.querySelector('.center span').textContent = pick === 'unarmed' ? t('weapons.unarmed.desc') : t(`weapons.${pick}.desc`);
  }

  // ------------------------------------------------------------ modal (briefing / shop)
  openModal(render) {
    this.modalRender = render;
    this.modal.hidden = false;
    this.app.input.block('modal', true);
    if (document.pointerLockElement) document.exitPointerLock();
    render();
  }

  closeModal() {
    this.modal.hidden = true;
    this.modalRender = null;
    this.app.input.block('modal', false);
    this.onCloseModal?.();
  }

  briefing(d, onAccept) {
    const A = this.app;
    this.openModal(() => {
      const shell = this.modal.querySelector('.m-shell');
      const reward = d.reward ? fmtMoney(d.reward) : t('missions.rewardVaries');
      shell.innerHTML = `
        <p class="m-eyebrow">${t(`missionType.${d.type}`)}</p>
        <h2>${t(`missions.${d.id}.title`)}</h2>
        <p class="m-desc">${t(`missions.${d.id}.desc`)}</p>
        <dl class="m-facts"><div><dt>${t('missions.reward')}</dt><dd>${reward}</dd></div>${d.timer ? `<div><dt>${t('missions.timeLimit')}</dt><dd>${fmtTime(d.timer)}</dd></div>` : ''}${d.needsCar ? `<div><dt>${t('missions.needs')}</dt><dd>${t('missions.vehicle')}</dd></div>` : ''}${A.career.done[d.id] ? `<div><dt>${t('missions.status')}</dt><dd>${t('missions.completedOnce')}</dd></div>` : ''}</dl>
        <div class="m-actions"><button type="button" class="primary" data-a="ok">${t('missions.accept')}</button><button type="button" data-a="no">${t('missions.decline')}</button></div>`;
      shell.querySelector('[data-a="ok"]').onclick = () => { this.closeModal(); onAccept(); A.renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); };
      shell.querySelector('[data-a="no"]').onclick = () => this.closeModal();
    });
  }

  shop(place) {
    const A = this.app;
    const render = () => {
      const shell = this.modal.querySelector('.m-shell');
      const items = A.places.catalog(place.kind);
      shell.innerHTML = `
        <p class="m-eyebrow">${t(`placeKind.${place.kind}`)}</p>
        <h2>${t(`places.${place.id}.name`)}</h2>
        <p class="m-desc">${place.npc ? `<b>${t(`places.${place.id}.owner`)}:</b> ` : ''}${t(`places.${place.id}.greet`)}</p>
        <div class="m-wallet">${t('shop.wallet')} <b>${fmtMoney(A.career.money)}</b></div>
        <ul class="m-items">${items.map((it, i) => `<li class="${it.locked ? 'locked' : ''}"><div><b>${it.name}</b><small>${it.desc || ''}</small></div><button type="button" data-i="${i}" ${it.locked ? 'disabled' : ''}>${it.price ? fmtMoney(it.price) : t('shop.free')}</button></li>`).join('')}</ul>
        <div class="m-actions"><button type="button" data-a="close">${t('shop.leave')}</button></div>`;
      shell.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => {
        const r = A.places.buy(items[+b.dataset.i], place);
        if (r === 'close') this.closeModal(); else if (r) render();
      });
      shell.querySelector('[data-a="close"]').onclick = () => this.closeModal();
    };
    this.openModal(render);
  }

  // ------------------------------------------------------------ hub: map · missions · inventory · records
  openHub(tab) {
    const A = this.app;
    if (!tab) { this.hub.hidden = true; A.input.block('hub', false); return; }
    this.hubTab = tab;
    this.hub.hidden = false;
    A.input.block('hub', true);
    if (document.pointerLockElement) document.exitPointerLock();
    const p = A.mode === 'play' ? A.player.pos : A.hero.pos;
    this.mapView = { cx: p.x, cz: p.z, zoom: 1 };
    this.renderHub();
  }

  renderHub() {
    const tabs = ['map', 'missions', 'garage', 'inventory', 'records'];
    this.hub.querySelector('.hub-tabs').innerHTML = tabs.map((k) => `<button type="button" data-t="${k}" class="${k === this.hubTab ? 'on' : ''}">${t(`hub.${k}`)}</button>`).join('') + langSwitchHTML();
    bindLangSwitches(this.hub);
    this.hub.querySelectorAll('[data-t]').forEach((b) => b.onclick = () => { this.hubTab = b.dataset.t; this.renderHub(); });
    const body = this.hub.querySelector('.hub-body');
    if (this.hubTab === 'map') this.renderMap(body);
    if (this.hubTab === 'missions') this.renderMissions(body);
    if (this.hubTab === 'inventory') this.renderInventory(body);
    if (this.hubTab === 'records') this.renderRecords(body);
    if (this.hubTab === 'garage') (this.garage || (this.garage = new Garage(this.app))).render(body);
  }

  mapPoints() {
    const A = this.app, C = A.career;
    const pts = [];
    const G = { cafe: '☕', guns: '◎', dealer: '$', garage: '⚙', tailor: '✂', clinic: '✚', safehouse: '⌂' };
    for (const pl of A.places.list) pts.push({ x: pl.pos.x, z: pl.pos.z, c: pl.color, label: t(`places.${pl.id}.name`), kind: 'place', g: G[pl.kind] || '•' });
    for (const d of A.missions.defs) if (A.missions.available(d)) pts.push({ x: d.giver.x, z: d.giver.z, c: '#ffd23f', label: t(`missions.${d.id}.title`), kind: 'mission', g: d.npc ? '★' : '!' });
    for (const v of A.game.views) pts.push({ x: v.pos.x, z: v.pos.z, c: A.game.progress.views.includes(v.id) ? '#4a6b7a' : '#9fe3ff', label: v.name, kind: 'view', g: '◉' });
    if (C.discovered.cape) pts.push({ x: 404, z: 652, c: '#c9a6ff', label: t('missions.harbor.capeName'), kind: 'view', g: '★' });
    if (A.activities?.unlockedCards) for (const c of A.activities.cards) if (C.found[c.id]) pts.push({ x: c.pos.x, z: c.pos.z, c: '#8a7a5a', label: t(`postcards.${c.id}`), kind: 'card', g: '✉' });
    if (A.activities?.meet) pts.push({ x: A.activities.meet.x, z: A.activities.meet.z, c: '#ff7ad9', label: t('events.meet.title'), kind: 'event', g: '⚑' });
    const F = A.landscape.festival; if (F) pts.push({ x: F.x, z: F.z, c: '#ff9a5c', label: t('hub.festival'), kind: 'event', g: '✺' });
    const mo = A.missions.objective?.();
    if (mo?.pos) pts.push({ x: mo.pos.x, z: mo.pos.z, c: '#ffffff', label: t('hub.objective'), kind: 'obj', g: '◆' });
    return pts;
  }

  renderMap(body) {
    const A = this.app;
    const F = this.mapFilter || (this.mapFilter = { mission: true, place: true, view: true, card: true, event: true });
    const filt = [['mission', '#ffd23f', t('hub.lMission')], ['place', '#ffb35c', t('hub.lShop')], ['view', '#9fe3ff', t('hub.lView')], ['card', '#8a7a5a', t('act.postcardTitle')], ['event', '#ff7ad9', t('hub.lEvent')]];
    body.innerHTML = `<div class="map-wrap"><canvas width="900" height="620"></canvas><aside class="legend"><h3>${t('hub.legend')}</h3>
      ${filt.map(([k, c, n]) => `<label class="mf"><input type="checkbox" data-f="${k}" ${F[k] ? 'checked' : ''}><i style="background:${c}"></i>${n}</label>`).join('')}
      <p><i style="background:#c9a6ff"></i>${t('hub.lWaypoint')}</p>
      <p class="hint">${t('hub.mapHint')}</p>${A.activities?.unlockedCards ? `<p class="hint">${t('act.postcardTitle')} · ${A.activities.foundCount()}/16</p>` : ''}<ul class="places">${A.places.list.map((p) => `<li data-x="${p.pos.x}" data-z="${p.pos.z}"><i style="background:${p.color}"></i>${t(`places.${p.id}.name`)}${A.career.discovered[p.id] ? '' : ' · ' + t('hub.undiscovered')}</li>`).join('')}</ul></aside></div>`;
    const cv = body.querySelector('canvas');
    const ctx = cv.getContext('2d');
    const mm = this.minimap;
    const draw = () => {
      const V = this.mapView;
      const s = 0.62 * V.zoom; // px per metre
      ctx.fillStyle = '#0a1016'; ctx.fillRect(0, 0, cv.width, cv.height);
      const sx = (x) => cv.width / 2 + (x - V.cx) * s, sz = (z) => cv.height / 2 + (z - V.cz) * s;
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(mm.base, sx(mm.x0), sz(mm.z0), mm.W * s, mm.H * s);
      const me = A.mode === 'play' ? A.player.pos : A.hero.pos;
      // guide line from you to your waypoint (or the active objective)
      const tgt = A.userWaypoint || A.missions.objective?.()?.pos || A.game.objective?.pos;
      if (tgt) {
        ctx.save(); ctx.setLineDash([8, 7]); ctx.lineWidth = 2.5; ctx.strokeStyle = A.userWaypoint ? 'rgba(201,166,255,.9)' : 'rgba(255,210,63,.9)';
        ctx.beginPath(); ctx.moveTo(sx(me.x), sz(me.z)); ctx.lineTo(sx(tgt.x), sz(tgt.z)); ctx.stroke(); ctx.restore();
        ctx.fillStyle = 'rgba(240,235,225,.9)'; ctx.font = '600 12px var(--sans), "PingFang SC", sans-serif';
        ctx.fillText(`${Math.round(Math.hypot(tgt.x - me.x, tgt.z - me.z))} m`, (sx(me.x) + sx(tgt.x)) / 2 + 8, (sz(me.z) + sz(tgt.z)) / 2);
      }
      ctx.font = '600 12px var(--sans), "PingFang SC", "Microsoft YaHei", sans-serif';
      // markers first, then labels placed where they don't collide (right,
      // left, above, below; skipped if no spot is free), each on a dark plate
      const pts = this.mapPoints().filter((p) => p.kind === 'obj' || F[p.kind]);
      const boxes = [];
      for (const p of pts) {
        const r = p.kind === 'view' || p.kind === 'card' ? 7 : 9;
        const x = sx(p.x), y = sz(p.z);
        ctx.fillStyle = 'rgba(8,12,18,.85)'; ctx.beginPath(); ctx.arc(x, y, r + 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = p.c; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0a0d12'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${r + 2}px sans-serif`;
        ctx.fillText(p.g, x, y + 0.5);
        boxes.push([x - r - 2, y - r - 2, x + r + 2, y + r + 2]);
      }
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = '600 12px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
      const hit = (b) => boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
      for (const p of pts) {
        if (!((p.kind !== 'view' && p.kind !== 'card') || V.zoom > 1.4)) continue;
        const r = p.kind === 'view' || p.kind === 'card' ? 7 : 9;
        const x = sx(p.x), y = sz(p.z), w = ctx.measureText(p.label).width + 10, h = 18;
        const spots = [[x + r + 5, y - h / 2], [x - r - 5 - w, y - h / 2], [x - w / 2, y - r - 6 - h], [x - w / 2, y + r + 6]];
        const at = spots.map(([bx, by]) => [bx, by, bx + w, by + h]).find((b) => !hit(b));
        if (!at) continue;
        boxes.push(at);
        ctx.fillStyle = 'rgba(8,12,18,.72)';
        ctx.beginPath(); ctx.roundRect ? ctx.roundRect(at[0], at[1], w, h, 6) : ctx.rect(at[0], at[1], w, h); ctx.fill();
        ctx.fillStyle = 'rgba(244,237,226,.94)'; ctx.fillText(p.label, at[0] + 5, at[1] + h / 2 + 0.5);
      }
      ctx.textBaseline = 'alphabetic';
      if (A.userWaypoint) { ctx.strokeStyle = '#c9a6ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(sx(A.userWaypoint.x), sz(A.userWaypoint.z), 9, 0, Math.PI * 2); ctx.stroke(); }
      const yaw = A.mode === 'play' ? A.player.yaw : A.hero.yaw;
      ctx.save(); ctx.translate(sx(me.x), sz(me.z)); ctx.rotate(-yaw + Math.PI);
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill(); ctx.restore();
    };
    draw();
    body.querySelectorAll('[data-f]').forEach((cb) => cb.onchange = () => { F[cb.dataset.f] = cb.checked; draw(); });
    let drag = null;
    cv.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, cx: this.mapView.cx, cz: this.mapView.cz, moved: false }; cv.setPointerCapture(e.pointerId); };
    cv.onpointermove = (e) => { if (!drag) return; const r = cv.getBoundingClientRect(); const k = cv.width / r.width / (0.62 * this.mapView.zoom); const dx = (e.clientX - drag.x) * k, dz = (e.clientY - drag.y) * k; if (Math.abs(dx) + Math.abs(dz) > 3) drag.moved = true; this.mapView.cx = drag.cx - dx; this.mapView.cz = drag.cz - dz; draw(); };
    cv.onpointerup = (e) => {
      if (drag && !drag.moved) {
        const r = cv.getBoundingClientRect();
        const s = 0.62 * this.mapView.zoom;
        const x = this.mapView.cx + ((e.clientX - r.left) * cv.width / r.width - cv.width / 2) / s;
        const z = this.mapView.cz + ((e.clientY - r.top) * cv.height / r.height - cv.height / 2) / s;
        // clicking an icon routes to it exactly
        const hit = this.mapPoints().find((p) => Math.hypot(p.x - x, p.z - z) * s < 12);
        const w = hit ? { x: hit.x, z: hit.z } : { x, z };
        A.userWaypoint = A.userWaypoint && Math.hypot(A.userWaypoint.x - w.x, A.userWaypoint.z - w.z) < 20 ? null : w;
        this.app.ui.toast(A.userWaypoint ? (hit ? t('hub.routeTo', { name: hit.label }) : t('hub.waypointSet')) : t('hub.waypointCleared'));
        draw();
      }
      drag = null;
    };
    cv.onwheel = (e) => { e.preventDefault(); this.mapView.zoom = Math.min(4, Math.max(0.5, this.mapView.zoom * (e.deltaY > 0 ? 0.88 : 1.14))); draw(); };
    body.querySelectorAll('.places li').forEach((li) => li.onclick = () => { this.mapView.cx = +li.dataset.x; this.mapView.cz = +li.dataset.z; this.mapView.zoom = 2; draw(); });
  }

  renderMissions(body) {
    const A = this.app, M = A.missions, C = A.career;
    const act = M.active;
    const story = A.game.progress.stage;
    body.innerHTML = `<div class="mlist">
      <section><h3>${t('hub.active')}</h3>${act ? `<article class="on"><b>${t(`missions.${act.d.id}.title`)}</b><p>${M.objective().text}</p><button type="button" data-abandon>${t('missions.abandon')}</button></article>` : `<p class="empty">${t('hub.noActive')}</p>`}</section>
      <section><h3>${t('hub.story')}</h3><article><b>${t('story.title')}</b><p>${t(`story.chapterName.${Math.max(1, story)}`)} · ${A.game.objective?.text || ''}</p></article></section>
      <section><h3>${t('hub.side')}</h3>${M.defs.map((d) => `<article class="${C.done[d.id] ? 'done' : ''}"><b>${t(`missions.${d.id}.title`)}</b><small>${t(`missionType.${d.type}`)} · ${d.reward ? fmtMoney(d.reward) : t('missions.rewardVaries')}${C.done[d.id] ? ' · ' + t('missions.completedOnce') : ''}${d.requires && !d.requires() ? ' · ' + t('missions.locked') : ''}</small><p>${t(`missions.${d.id}.desc`)}</p><button type="button" data-route="${d.id}">${t('hub.setRoute')}</button></article>`).join('')}</section></div>`;
    body.querySelector('[data-abandon]')?.addEventListener('click', () => { M.fail('missions.abandoned'); this.renderHub(); });
    body.querySelectorAll('[data-route]').forEach((b) => b.onclick = () => { const d = M.def(b.dataset.route); A.userWaypoint = { x: d.giver.x, z: d.giver.z }; this.app.ui.toast(t('hub.waypointSet')); });
  }

  renderInventory(body) {
    const A = this.app, W = A.combat, C = A.career;
    body.innerHTML = `<div class="inv">
      <section><h3>${t('hub.wallet')}</h3><p class="big">${fmtMoney(C.money)}</p></section>
      <section><h3>${t('hub.weapons')}</h3><ul>${WEAPON_ORDER.filter((k) => k !== 'unarmed').map((k) => `<li class="${W.owned[k] ? '' : 'locked'}"><b>${t(`weapons.${k}.name`)}</b><small>${W.owned[k] ? t('hub.ammoLine', { mag: W.ammo[k].mag, res: W.ammo[k].reserve }) : t('hub.notOwned')}</small>${W.owned[k] ? `<button type="button" data-eq="${k}" class="${W.current === k ? 'on' : ''}">${W.current === k ? t('hub.equipped') : t('hub.equip')}</button>` : ''}</li>`).join('')}</ul></section>
      <section><h3>${t('hub.garage')}</h3><ul>${C.vehicles.map((k) => `<li><b>${t(`vehicles.${k}`)}</b><small>${t(`vehicleClass.${VEHICLES[k].cls}`)} · ${t('shop.topSpeed', { v: Math.round(VEHICLES[k].vmax * 3.6) })}</small></li>`).join('')}</ul><p class="hint">${t('hub.garageHint')}</p></section>
      <section><h3>${t('hub.outfit')}</h3><p>${t(`outfits.${C.outfit}`)}</p></section></div>`;
    body.querySelectorAll('[data-eq]').forEach((b) => b.onclick = () => { W.equip(b.dataset.eq); this.renderHub(); });
  }

  renderRecords(body) {
    const A = this.app, C = A.career;
    const got = ACHIEVEMENTS.filter((k) => C.achievements[k]).length;
    body.innerHTML = `<div class="rec">
      <section><h3>${t('hub.achievements')} · ${got}/${ACHIEVEMENTS.length}</h3><ul>${ACHIEVEMENTS.map((k) => `<li class="${C.achievements[k] ? 'got' : ''}"><i>${C.achievements[k] ? '★' : '☆'}</i><div><b>${t(`ach.${k}.name`)}</b><small>${t(`ach.${k}.desc`)}</small></div></li>`).join('')}</ul></section>
      <section><h3>${t('hub.stats')}</h3><dl>
        <div><dt>${t('hub.sMissions')}</dt><dd>${fmtNum(Object.keys(C.done).length)} / ${A.missions.defs.length}</dd></div>
        <div><dt>${t('hub.sViews')}</dt><dd>${A.game.progress.views.length} / ${A.game.views.length}</dd></div>
        <div><dt>${t('hub.sLanterns')}</dt><dd>${A.game.lanternCount} / ${A.game.lanterns.length}</dd></div>
        <div><dt>${t('hub.sPlaces')}</dt><dd>${Object.keys(C.discovered).length} / ${A.places.list.length}</dd></div>
        <div><dt>${t('hub.sTop')}</dt><dd>${Math.round(C.stats.topSpeed * 3.6)} km/h</dd></div>
        <div><dt>${t('hub.sSpent')}</dt><dd>${fmtMoney(C.stats.spent)}</dd></div>
        <div><dt>${t('hub.sSprint')}</dt><dd>${C.done.sprint?.time ? fmtTime(C.done.sprint.time) : '—'}</dd></div>
      </dl></section></div>`;
  }
}
