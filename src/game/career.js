import * as THREE from 'three';
import { Character } from './character.js';
import { t, fmtMoney } from '../i18n/i18n.js';
import { VEHICLES } from './player.js';
import { WEAPONS } from './weapons.js';

// ----------------------------------------------------------------------------
// Events: a tiny bus so systems talk without importing each other.
// Career: money, owned vehicles, outfits, discoveries and achievements.
// Places: the city's interactive locations with their resident characters.
// ----------------------------------------------------------------------------

export class Events {
  constructor() { this.map = new Map(); }
  on(type, f) { if (!this.map.has(type)) this.map.set(type, new Set()); this.map.get(type).add(f); return () => this.map.get(type).delete(f); }
  emit(type, data) { for (const f of this.map.get(type) || []) f(data); }
}

export const ACHIEVEMENTS = ['first_drive', 'first_mission', 'sharpshooter', 'collector', 'globetrotter', 'speed_demon', 'garage_3', 'aurora', 'big_spender', 'all_missions', 'postcards'];

export const OUTFITS = [
  { id: 'harbor', top: '#e9e4dc', top2: '#2b3a52', bottom: '#1f2530', price: 0 },
  { id: 'sunset', top: '#f3ede2', top2: '#b4562c', bottom: '#2a2420', price: 350 },
  { id: 'midnight', top: '#1b1c22', top2: '#101116', bottom: '#14151a', price: 500 },
  { id: 'coastal', top: '#dfe8ea', top2: '#5f8aa0', bottom: '#d9d2c0', price: 420 },
  { id: 'festival', top: '#f6d7de', top2: '#9b1d3a', bottom: '#24212a', price: 650 },
];

export class Career {
  constructor(app) {
    this.app = app;
    this.money = 1500;
    this.vehicles = ['gt'];
    this.selected = 'gt';
    this.paints = {};
    this.found = {};
    this.outfit = 'harbor';
    this.done = {};          // mission id -> best result
    this.achievements = {};
    this.discovered = {};    // place ids
    this.stats = { shots: 0, hits: 0, distance: 0, topSpeed: 0, spent: 0 };
  }

  earn(n, why) {
    this.money += n;
    this.app.audio.cash?.();
    this.app.ui.money?.(this.money, n);
    if (why) this.app.ui.toast(t('career.earned', { amount: fmtMoney(n), why }));
  }

  spend(n) {
    if (this.money < n) { this.app.ui.toast(t('career.noMoney')); return false; }
    this.money -= n;
    this.stats.spent += n;
    this.app.audio.cash?.();
    this.app.ui.money?.(this.money, -n);
    if (this.stats.spent >= 10000) this.unlock('big_spender');
    return true;
  }

  unlock(id) {
    if (this.achievements[id]) return;
    this.achievements[id] = Date.now();
    this.app.ui.achievement?.(t(`ach.${id}.name`), t(`ach.${id}.desc`));
    this.app.audio.chime?.();
  }

  discover(id) {
    if (this.discovered[id]) return false;
    this.discovered[id] = true;
    if (Object.keys(this.discovered).length >= 8) this.unlock('globetrotter');
    return true;
  }

  applyOutfit(id) {
    const o = OUTFITS.find((x) => x.id === id) || OUTFITS[0];
    this.outfit = o.id;
    const M = this.app.hero.char.mats;
    // real-people body: each outfit is a different wardrobe on the player
    if (!M) { this.app.setPlayerOutfit?.(o.id); return; }
    M.top.color.set(o.top); M.top2.color.set(o.top2); M.bottom.color.set(o.bottom);
    M.top.sheenColor?.set(o.top).lerp(new THREE.Color('#fff'), 0.35);
    M.top2.sheenColor?.set(o.top2).lerp(new THREE.Color('#fff'), 0.35);
  }

  serialize() { return { money: this.money, vehicles: this.vehicles, outfit: this.outfit, done: this.done, achievements: this.achievements, discovered: this.discovered, stats: this.stats, selected: this.selected, paints: this.paints, outfitsOwned: this.outfitsOwned, found: this.found }; }
  restore(s) {
    if (!s) return;
    Object.assign(this, { money: s.money ?? this.money, vehicles: s.vehicles || this.vehicles, outfit: s.outfit || this.outfit, done: s.done || {}, achievements: s.achievements || {}, discovered: s.discovered || {}, stats: { ...this.stats, ...(s.stats || {}) }, selected: s.selected || this.selected, paints: s.paints || {}, outfitsOwned: s.outfitsOwned || this.outfitsOwned, found: s.found || {} });
    this.applyOutfit(this.outfit);
  }
}

// ---------------------------------------------------------------- places
// pos: where the player stands; npc: resident character (look); yaw faces the walk
export const PLACES = [
  { id: 'cafe', kind: 'cafe', pos: [420.5, 0.25, -150], yaw: Math.PI / 2, npc: { skin: '#c48a68', top: '#f2ece2', top2: '#5a3a28', bottom: '#2a2522', hair: '#1a110b', jacket: true, seed: 41 }, color: '#ffb35c' },
  { id: 'guns', kind: 'guns', pos: [110.5, 0.15, -150], yaw: Math.PI / 2, npc: { skin: '#8e5d42', top: '#2f3a2c', top2: '#3d4a36', bottom: '#1d211b', hair: '#0e0c0a', jacket: true, seed: 43 }, color: '#ff6b5c' },
  { id: 'dealer', kind: 'dealer', pos: [110.5, 0.15, 450], yaw: Math.PI / 2, npc: { skin: '#d9a888', top: '#ffffff', top2: '#1c2a44', bottom: '#1c2a44', hair: '#3a2a1c', jacket: true, seed: 45 }, color: '#7fd3ff' },
  { id: 'garage', kind: 'garage', pos: [-389.5, 0.15, -250], yaw: Math.PI / 2, npc: { skin: '#b07a58', top: '#3c4f6a', top2: '#3c4f6a', bottom: '#2d3a4e', hair: '#15100c', seed: 47 }, color: '#9fe3ff', spawn: [-350, -262, Math.PI / 2] },
  { id: 'tailor', kind: 'tailor', pos: [-189.5, 0.15, -50], yaw: Math.PI / 2, npc: { skin: '#e2b49a', top: '#1f1f26', top2: '#c9a36a', bottom: '#1f1f26', hair: '#2a1a12', dress: true, hairLong: true, seed: 49 }, color: '#ff9ec0' },
  { id: 'clinic', kind: 'clinic', pos: [210.5, 0.15, 150], yaw: Math.PI / 2, npc: { skin: '#e4c0a2', top: '#eef3f6', top2: '#eef3f6', bottom: '#cfd9e0', hair: '#1b1410', jacket: true, seed: 51 }, color: '#7dffb0' },
  { id: 'loft', kind: 'safehouse', pos: [389.5, 0.15, -150], yaw: -Math.PI / 2, color: '#ffd27a' },
];

export class Places {
  constructor(app, beacon) {
    this.app = app;
    this.list = PLACES.map((p) => {
      const pos = new THREE.Vector3(...p.pos);
      const marker = beacon(p.color, 0.6, 6);
      marker.position.copy(pos);
      app.scene.add(marker);
      let npc = null;
      if (p.npc) {
        npc = new Character(app.lights, p.npc);
        // the resident stands by the door, facing the street
        const off = new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)).multiplyScalar(1.9);
        npc.root.position.copy(pos).add(off);
        npc.root.rotation.y = p.yaw + Math.PI;
        npc.home = npc.root.position.clone();
        npc.baseYaw = p.yaw + Math.PI;
        npc.curYaw = p.yaw + Math.PI;
        app.scene.add(npc.root);
      }
      return { ...p, pos, marker, npc };
    });
  }

  get(id) { return this.list.find((p) => p.id === id); }

  update(dt, time) {
    const h = this.app.hero.pos;
    const cam = this.app.camera.position;
    for (const p of this.list) {
      p.marker.material.uniforms.uTime.value = time;
      const dc = Math.hypot(cam.x - p.pos.x, cam.z - p.pos.z);
      p.marker.material.uniforms.uAlpha.value = THREE.MathUtils.smoothstep(dc, 4, 14);
      if (!p.npc) continue;
      const near = dc < 70;
      p.npc.root.visible = near;
      if (!near) continue;
      const d = Math.hypot(h.x - p.npc.home.x, h.z - p.npc.home.z);
      const want = d < 8 ? Math.atan2(h.x - p.npc.home.x, h.z - p.npc.home.z) : p.npc.baseYaw;
      let dy = want - p.npc.curYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      p.npc.curYaw += dy * Math.min(1, dt * 3);
      p.npc.root.rotation.y = p.npc.curYaw;
      p.npc.animate(dt, 0, true, 0, dy * 2, d < 6 && d > 2.5 && !p.waved ? 1 : 0);
      if (d < 2.5) p.waved = true; else if (d > 12) p.waved = false;
    }
  }

  // shop catalogues for the UI
  catalog(kind) {
    const C = this.app.career, W = this.app.combat;
    if (kind === 'guns') {
      const out = [];
      for (const [k, w] of Object.entries(WEAPONS)) {
        const locked = (k === 'shotgun' || k === 'rifle') && !C.done.pier;
        if (!W.owned[k]) out.push({ id: `buy:${k}`, name: t(`weapons.${k}.name`), desc: locked ? t('shop.lockedPier') : t(`weapons.${k}.desc`), price: w.price, locked });
        else out.push({ id: `ammo:${k}`, name: t('shop.ammoFor', { w: t(`weapons.${k}.name`), n: w.ammoPack }), desc: t('shop.ammoHave', { n: W.ammo[k].mag + W.ammo[k].reserve }), price: w.ammoPrice });
      }
      return out;
    }
    if (kind === 'cafe') return [
      { id: 'eat:espresso', name: t('shop.espresso'), desc: t('shop.espressoDesc'), price: 6 },
      { id: 'eat:bowl', name: t('shop.bowl'), desc: t('shop.bowlDesc'), price: 18 },
      { id: 'eat:feast', name: t('shop.feast'), desc: t('shop.feastDesc'), price: 45 },
    ];
    if (kind === 'dealer') return Object.entries(VEHICLES).filter(([, v]) => v.price > 0).map(([k, v]) => { const locked = k === 'vespera' && !C.done.sprint && !C.vehicles.includes(k); return { id: `car:${k}`, name: t(`vehicles.${k}`), desc: C.vehicles.includes(k) ? t('shop.owned') : locked ? t('garage.viaJob', { job: t('missions.sprint.title') }) : t(`vehicleClass.${v.cls}`) + ' · ' + t('shop.topSpeed', { v: Math.round(v.vmax * 3.6) }), price: v.price, owned: C.vehicles.includes(k), locked }; });
    if (kind === 'garage') return [
      ...C.vehicles.map((k) => ({ id: `take:${k}`, name: t(`vehicles.${k}`), desc: t('shop.deliver'), price: 0 })),
      { id: 'repair', name: t('shop.repair'), desc: t('shop.repairDesc', { c: Math.round(this.app.player.condition) }), price: 150 },
    ];
    if (kind === 'tailor') return OUTFITS.map((o) => ({ id: `wear:${o.id}`, name: t(`outfits.${o.id}`), desc: C.outfit === o.id ? t('shop.wearing') : '', price: o.price, owned: C.outfitsOwned?.includes(o.id) || o.price === 0 }));
    if (kind === 'clinic') return [{ id: 'heal', name: t('shop.heal'), desc: t('shop.healDesc'), price: 80 }];
    if (kind === 'safehouse') return [
      { id: 'save', name: t('shop.save'), desc: t('shop.saveDesc'), price: 0 },
      { id: 'rest', name: t('shop.rest'), desc: t('shop.restDesc'), price: 0 },
    ];
    return [];
  }

  // perform a purchase / action; returns true if the UI should refresh
  buy(item, place) {
    const A = this.app, C = A.career, W = A.combat;
    const [verb, arg] = item.id.split(':');
    if (item.locked) { A.ui.toast(item.id.startsWith('car:') ? item.desc : t('shop.lockedPier')); return false; }
    if (verb === 'buy') { if (!C.spend(item.price)) return false; W.give(arg, WEAPONS[arg].mag * 2); W.ammo[arg].mag = WEAPONS[arg].mag; W.equip(arg); A.ui.toast(t('shop.bought', { item: item.name })); }
    else if (verb === 'ammo') { if (!C.spend(item.price)) return false; W.ammo[arg].reserve += WEAPONS[arg].ammoPack; A.ui.toast(t('shop.bought', { item: item.name })); }
    else if (verb === 'eat') { if (!C.spend(item.price)) return false; const heal = { espresso: 15, bowl: 45, feast: 100 }[arg]; A.hero.hp = Math.min(100, A.hero.hp + heal); A.hero.stamina = 1; A.ui.toast(t('shop.ate', { item: item.name })); }
    else if (verb === 'car') { if (item.owned) { A.ui.toast(t('shop.alreadyOwned')); return false; } if (!C.spend(item.price)) return false; C.vehicles.push(arg); A.ui.toast(t('shop.carBought', { car: item.name })); if (C.vehicles.length >= 3) C.unlock('garage_3'); }
    else if (verb === 'take') { A.spawnOwnedCar?.(arg, this.get('garage')); return 'close'; }
    else if (verb === 'repair') { if (A.player.condition >= 99) { A.ui.toast(t('shop.noRepair')); return false; } if (!C.spend(item.price)) return false; A.player.condition = 100; A.ui.toast(t('shop.repaired')); }
    else if (verb === 'wear') {
      C.outfitsOwned = C.outfitsOwned || ['harbor'];
      if (!C.outfitsOwned.includes(arg)) { if (!C.spend(item.price)) return false; C.outfitsOwned.push(arg); }
      C.applyOutfit(arg); A.ui.toast(t('shop.wearNow', { item: item.name }));
    }
    else if (verb === 'heal') { if (A.hero.hp >= 99) { A.ui.toast(t('shop.healthy')); return false; } if (!C.spend(item.price)) return false; A.hero.hp = 100; A.ui.toast(t('shop.healed')); }
    else if (verb === 'save') { A.game.save(); A.ui.toast(t('shop.saved')); }
    else if (verb === 'rest') { A.hero.hp = 100; A.env.clock += 90; A.post.requestCapture(1.6); A.game.save(); A.ui.toast(t('shop.rested')); return 'close'; }
    A.game.save();
    return true;
  }
}
