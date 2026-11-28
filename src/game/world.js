import * as THREE from 'three';
import { t, tPick } from '../i18n/i18n.js';
import { Character } from './character.js';

// ----------------------------------------------------------------------------
// InteractionSystem: one resolver for everything the player can use.
//
// Providers return candidates { pos, action ('interact' | 'drive'), label,
// act, kind?, prio?, id?, inCar?, los? }. Each frame the resolver scores them
// by distance, by how squarely the player faces them (camera forward), by
// priority, and keeps the current target sticky so two close candidates do
// not flicker. The best few are checked for line of sight (no prompts through
// walls). Triggering is debounced globally and cooled down per target, and a
// target that has gone stale (walked away, consumed) can never fire.
// ----------------------------------------------------------------------------
const _iv = new THREE.Vector3(), _iw = new THREE.Vector3();
export class InteractionSystem {
  constructor(app) {
    this.app = app; this.providers = []; this.current = null;
    this.cool = new Map(); this.lastFire = -1e9; this.busyUntil = 0;
  }
  add(f) { this.providers.push(f); }

  idOf(c) { return c.id || `${c.kind || c.action || 'i'}:${Math.round(c.pos.x * 2)}:${Math.round(c.pos.z * 2)}`; }

  update() {
    const A = this.app;
    const inCar = A.mode === 'play';
    const onFoot = A.mode === 'explore';
    const g = A.game;
    if ((!onFoot && !inCar) || g.dialogue || g.photoView || A.ui.modalOpen?.() || A.hero.down || g.stage !== 'play' || A.combat?.wheelOpen || A.vehicleEntry?.busy || A.time < this.busyUntil) { this.current = null; A.ui.prompt(null); return; }
    const who = inCar ? A.player.pos : A.hero.pos;
    A.camera.getWorldDirection(_iv); _iv.y = 0; _iv.normalize();
    const now = A.time;
    const list = [];
    for (const p of this.providers) {
      for (const c of p(who, inCar) || []) {
        if (inCar && !c.inCar) continue;
        if (!inCar && c.inCar === 'only') continue;
        const id = this.idOf(c);
        if ((this.cool.get(id) || 0) > now) continue;
        const dx = c.pos.x - who.x, dz = c.pos.z - who.z, d = Math.hypot(dx, dz);
        // facing: 1 straight ahead .. -1 behind (close targets matter less)
        const face = d > 0.05 ? (dx * _iv.x + dz * _iv.z) / d : 1;
        let score = d * (1.35 - 0.55 * face) - (c.prio || 0) * 0.8;
        if (face < -0.25 && d > 1.3) score += 2.5;
        if (this.current && this.current.id === id) score -= 0.4; // sticky
        list.push({ c, id, score, d });
      }
    }
    list.sort((a, b) => a.score - b.score);
    let best = null;
    // line of sight for the leading candidates only (on foot)
    for (let i = 0; i < Math.min(4, list.length); i++) {
      const it = list[i];
      if (!inCar && it.c.los !== false && it.d > 1.2) {
        _iw.set(who.x, who.y + 1.4, who.z);
        const t = A.layout.segmentBlocked(_iw, new THREE.Vector3(it.c.pos.x, (it.c.pos.y ?? who.y) + 1.0, it.c.pos.z));
        if (t < 0.92) continue;
      }
      best = it; break;
    }
    this.current = best ? { ...best.c, id: best.id } : null;
    A.ui.prompt(best ? { action: best.c.action || 'interact', text: best.c.label, kind: best.c.kind || (best.c.action === 'drive' ? 'vehicle' : 'use') } : null);
  }

  // one interaction at a time: debounce, per-target cooldown, no stale targets
  trigger(action) {
    const A = this.app, c = this.current;
    if (!c || (c.action || 'interact') !== action) return false;
    if (A.time - this.lastFire < 0.3) return false;
    this.lastFire = A.time;
    this.cool.set(c.id, A.time + (c.cooldown ?? 0.8));
    if (this.cool.size > 64) for (const [k, v] of this.cool) if (v < A.time) this.cool.delete(k);
    if (action === 'interact') { A.fp?.interact(); A.rig?.reach?.(); }
    this.current = null;
    A.ui.prompt(null);
    c.act();
    return true;
  }

  // block prompts briefly (an interaction animation is playing)
  busy(sec) { this.busyUntil = this.app.time + sec; }
}

// ----------------------------------------------------------------------------
// WorldEvents: the city keeps happening without the player. Events are spaced
// with jitter, never repeat back to back, and announce themselves on the HUD.
// ----------------------------------------------------------------------------
export class WorldEvents {
  constructor(app) {
    this.app = app;
    this.next = 50 + Math.random() * 40;
    this.last = null;
    this.active = [];
    this.busker = null;
  }

  update(dt) {
    const A = this.app;
    if (A.game.stage !== 'play' || A.cruise.active) return;
    this.next -= dt;
    if (this.next <= 0 && !A.missions.active) {
      const hr = (A.env.clock / 60) % 24, night = hr > 19.5 || hr < 5;
      const pool = ['chase', 'busker', 'salvo', 'shower', 'chase', 'busker', ...(night ? ['meet', 'celebration'] : [])].filter((k) => k !== this.last);
      const k = pool[Math.floor(Math.random() * pool.length)];
      this.last = k;
      this.start(k);
      this.next = 80 + Math.random() * 90;
    }
    for (let i = this.active.length - 1; i >= 0; i--) if (this.active[i].update(dt) === false) this.active.splice(i, 1);
  }

  start(k) {
    const A = this.app;
    const who = A.mode === 'play' ? A.player.pos : A.hero.pos;
    if (k === 'chase') {
      // a speeding car with a patrol car on its tail
      const cars = A.traffic.cars.filter((c) => c.active && Math.hypot(c.x - who.x, c.z - who.z) < 220 && Math.hypot(c.x - who.x, c.z - who.z) > 60 && c.type !== 'bus');
      if (cars.length < 2) return;
      const suspect = cars[0];
      const cop = cars.slice(1).sort((a, b) => Math.hypot(a.x - suspect.x, a.z - suspect.z) - Math.hypot(b.x - suspect.x, b.z - suspect.z))[0];
      suspect.wild = true; cop.police = true; cop.paint = new THREE.Color('#eef0f2');
      let tt = 0;
      const loc = A.layout.locationName(suspect.x, suspect.z);
      A.ui.notify(t('events.chase.title'), t('events.chase.desc', { street: A.ui.street(loc.street) }));
      this.active.push({ update: (dt) => {
        tt += dt;
        if (!suspect.active || !cop.active || tt > 60) { suspect.wild = false; cop.police = false; A.audio.siren(0); return false; }
        const d = Math.hypot(cop.x - who.x, cop.z - who.z);
        A.audio.siren(Math.max(0, 1 - d / 160));
        const ph = Math.floor(A.time * 6) % 2;
        A.glowDyn.add(cop.x, 1.75, cop.z, ph ? 6 : 0.2, 0.2, ph ? 0.2 : 6, 1.4, 0);
        for (const p of A.peds.peds) if (p.active && !p.flee && Math.hypot(p.x - suspect.x, p.z - suspect.z) < 9) A.peds.panic(p, { x: suspect.x, z: suspect.z }, A.time);
        return true;
      } });
    } else if (k === 'busker') {
      // a street musician draws a small crowd for a while
      const L = A.layout;
      const p = new THREE.Vector3(who.x + (Math.random() - 0.5) * 50, 0, who.z + (Math.random() - 0.5) * 50);
      L.resolve(p.setY(0.5), 0.6);
      const ch = this.busker || (this.busker = this.buskerFactory?.() || new Character(A.lights, { skin: '#9c6a4c', top: '#e0b44a', top2: '#7a3b1e', bottom: '#2a2a33', hair: '#120c08', seed: 61 }));
      ch.talking = true;
      A.scene.add(ch.root);
      ch.root.position.set(p.x, L.groundY(p.x, p.z), p.z);
      ch.root.visible = true;
      let tt = 0;
      A.ui.notify(t('events.busker.title'), t('events.busker.desc'));
      this.active.push({ update: (dt) => {
        tt += dt;
        ch.root.rotation.y += dt * 0.2;
        ch.animate(dt, 0, true, 0, 0, 0.6);
        if (Math.floor(tt * 2) !== Math.floor((tt - dt) * 2)) {
          const n = 520 * Math.pow(2, [0, 3, 5, 7, 10, 12][Math.floor(Math.random() * 6)] / 12);
          if (Math.hypot(A.hero.pos.x - p.x, A.hero.pos.z - p.z) < 60) A.audio.tone?.(n, 0.5, 0.04, 'triangle');
          A.glowDyn.add(p.x, 2.2 + Math.random(), p.z, 1.6, 1.2, 0.4, 0.4, 0);
        }
        for (const q of A.peds.peds) if (q.active && !q.flee && Math.hypot(q.x - p.x, q.z - p.z) < 8) A.peds.converse(q, p.x, p.z, A.time, 2);
        if (tt > 90) { ch.root.visible = false; return false; }
        return true;
      } });
    } else if (k === 'meet') {
      A.activities.startMeet();
    } else if (k === 'celebration') {
      const F = A.landscape.festival;
      A.fireworks.releaseLanterns(new THREE.Vector3(F.x + 8, 1, F.z), 50);
      setTimeout(() => A.fireworks.show(new THREE.Vector3(700, 2, F.z), 35), 9000);
      A.ui.notify(t('events.celebration.title'), t('events.celebration.desc'));
      A.userWaypoint = A.userWaypoint || { x: F.x, z: F.z };
    } else if (k === 'salvo') {
      A.fireworks.show(new THREE.Vector3(720, 2, -40 + Math.random() * 300), 22);
      A.ui.notify(t('events.salvo.title'), t('events.salvo.desc'));
    } else if (k === 'shower') {
      if (A.env.preset !== 'dynamic' || A.env.locked) return;
      const before = A.env.weatherKey;
      A.env.setWeather('rain');
      A.ui.notify(t('events.shower.title'), t('events.shower.desc'));
      let tt = 0;
      this.active.push({ update: (dt) => { tt += dt; if (tt > 55) { A.env.setWeather(before === 'rain' ? 'cloudy' : 'scattered'); return false; } return true; } });
    }
  }
}

// small talk for passers-by, varied by time and weather, never repeating soon
export class Chatter {
  constructor(app) { this.app = app; this.recent = []; }
  line() {
    const A = this.app;
    const h = A.env.hour, wet = A.atmo.rain > 0.2;
    const pool = wet ? 'npcTalk.rain' : h > 22 || h < 4 ? 'npcTalk.late' : h < 19 ? 'npcTalk.golden' : 'npcTalk.night';
    for (let i = 0; i < 6; i++) {
      const key = Math.random() < 0.55 ? pool : 'npcTalk.any';
      const s = tPick(key);
      if (!this.recent.includes(s)) { this.recent.push(s); if (this.recent.length > 8) this.recent.shift(); return s; }
    }
    return tPick('npcTalk.any');
  }

  bumped() { return tPick('npcTalk.bump'); }

  // directions to the nearest place the player has not found yet, in words
  directions(from) {
    const A = this.app;
    const list = (A.places?.list || []).filter((p) => !A.career?.discovered?.[p.id]);
    if (!list.length) return null;
    let best = null, bd = Infinity;
    for (const p of list) { const d = Math.hypot(p.pos.x - from.x, p.pos.z - from.z); if (d < bd) { bd = d; best = p; } }
    // compass: north is −z on the city map
    const ang = Math.atan2(best.pos.x - from.x, -(best.pos.z - from.z));
    const dir = t('compass')[((Math.round(ang / (Math.PI / 4)) % 8) + 8) % 8];
    const dist = `${bd > 600 ? Math.round(bd / 100) * 100 : Math.round(bd / 50) * 50 || 50}`;
    return tPick('npcTalk.directions').replace('{place}', t(`places.${best.id}.name`)).replace('{dist}', dist).replace('{dir}', dir);
  }
}
