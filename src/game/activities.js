import * as THREE from 'three';
import { t, fmtMoney } from '../i18n/i18n.js';
import { PIER, PROMENADE } from '../world/layout.js';
import { buildCar } from '../world/carModel.js';
import { VEHICLES } from './player.js';

// ----------------------------------------------------------------------------
// World activities: the small things that make the city worth wandering.
//   • Bay Postcards  — 16 hand-placed collectibles, one in every kind of
//                      place (pier end, canal quay, park, downtown plaza...)
//   • Sit down       — benches, street seating and picnic tables
//   • Coffee carts   — buy a coffee (stamina + a little health)
//   • Buskers        — tip the street musician
//   • Car meet       — a timed night gathering that leads into the drift job
//   • Celebrations   — lantern release + fireworks at the beach festival
// Everything registers with the shared InteractionSystem, so prompts are
// localised ("按 E 坐下" / "Press E to sit down") and appear only up close.
// ----------------------------------------------------------------------------

// postcard spots: [id, x, y, z]; chosen for a view or a story, never random
export const POSTCARDS = [
  ['pierEnd', PIER.x1 - 4, 1.9, (PIER.z0 + PIER.z1) / 2],
  ['lighthouse', 489, 0.4, -640],
  ['dunes', 468, 0.3, -520],
  ['festival', 470, 0.6, 158],
  ['cafe', 418, 1.0, -158],
  ['marinaNorth', 409, 1.0, 640],
  ['canalBridge', -250, 0.9, 336.6],
  ['canalQuay', -420, 0.9, 363],
  ['park', -30, 1.0, 150],
  ['tower', 10.5, 1.0, -10.5],
  ['downtown', 110.5, 1.0, 10.5],
  ['market', -189.5, 1.0, -89.5],
  ['westgate', -489.5, 1.0, -289.5],
  ['heights', -289.5, 1.0, 489.5],
  ['harbourLot', 110.5, 1.0, 410.5],
  ['southRow', -89.5, 1.0, -589.5],
];

function postcardTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 170;
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 170);
  grd.addColorStop(0, '#ff9a5c'); grd.addColorStop(0.55, '#ffcf7a'); grd.addColorStop(0.56, '#2a6f8f'); grd.addColorStop(1, '#123247');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 170);
  g.fillStyle = '#fff3d6'; g.beginPath(); g.arc(128, 92, 26, Math.PI, 0); g.fill();
  g.fillStyle = 'rgba(10,20,30,.85)';
  for (let i = 0; i < 9; i++) { const h = 20 + ((i * 37) % 50); g.fillRect(10 + i * 26, 94 - h, 18, h); }
  g.strokeStyle = '#fff'; g.lineWidth = 10; g.strokeRect(5, 5, 246, 160);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  return tx;
}

export class Activities {
  constructor(app) {
    this.app = app;
    const A = app;
    // ---- postcards
    const tex = postcardTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false, color: new THREE.Color(1.6, 1.6, 1.6) });
    const geo = new THREE.PlaneGeometry(0.42, 0.28);
    this.cards = POSTCARDS.map(([id, x, y, z]) => {
      const m = new THREE.Mesh(geo, mat);
      const gy = A.layout.groundY(x, z);
      m.position.set(x, Math.max(y, gy + 0.9), z);
      m.visible = false;
      A.scene.add(m);
      return { id, mesh: m, pos: m.position };
    });
    this.sitting = null;
    this.meet = null;
  }

  get unlockedCards() { return !!this.app.career.done.harbor; }
  foundCount() { return Object.keys(this.app.career.found || {}).length; }

  // interaction candidates near the player
  candidates(h, inCar) {
    const A = this.app, C = A.career, out = [];
    if (inCar) {
      if (this.meet && Math.hypot(h.x - this.meet.x, h.z - this.meet.z) < 14) out.push({ pos: this.meet, action: 'interact', kind: 'talk', inCar: true, label: t('act.joinMeet'), act: () => this.joinMeet() });
      return out;
    }
    // postcards (visible once the harbour job introduces the hunt)
    if (this.unlockedCards) {
      for (const c of this.cards) {
        if (C.found[c.id]) continue;
        if (Math.abs(c.pos.x - h.x) > 3 || Math.abs(c.pos.z - h.z) > 3) continue;
        out.push({ pos: c.pos, action: 'interact', kind: 'pickup', prio: 1, label: t('act.postcard'), act: () => this.collect(c) });
      }
    }
    // seats: scanned benches / street seating / picnic tables
    const S = A.scatter?.placements || {};
    if (!this.sitting) {
      for (const k of ['modular_street_seating', 'painted_wooden_bench', 'wooden_picnic_table']) {
        for (const p of S[k] || []) {
          if (Math.abs(p.x - h.x) > 2 || Math.abs(p.z - h.z) > 2) continue;
          if (Math.hypot(p.x - h.x, p.z - h.z) < 1.7) out.push({ pos: p, action: 'interact', kind: 'sit', label: t('act.sit'), act: () => this.sit(p) });
        }
      }
      // the original procedural benches across the city too
      for (const p of A.streets.benches || []) {
        if (p.prom || Math.abs(p.x - h.x) > 2 || Math.abs(p.z - h.z) > 2) continue;
        if (Math.hypot(p.x - h.x, p.z - h.z) < 1.7) out.push({ pos: p, action: 'interact', kind: 'sit', label: t('act.sit'), act: () => this.sit({ ...p, y: 0.15, ry: p.rot }) });
      }
    }
    for (const p of S.CoffeeCart_01 || []) {
      if (Math.hypot(p.x - h.x, p.z - h.z) < 2.6) out.push({ pos: p, action: 'interact', kind: 'shop', prio: 0.6, label: t('act.coffee', { price: fmtMoney(4) }), act: () => this.coffee() });
    }
    // tip the busker
    const B = A.worldEvents?.busker;
    if (B?.root.visible && Math.hypot(B.root.position.x - h.x, B.root.position.z - h.z) < 3) out.push({ pos: B.root.position, action: 'interact', kind: 'use', prio: 0.8, label: t('act.tip', { price: fmtMoney(5) }), act: () => this.tip(B) });
    if (this.meet && Math.hypot(h.x - this.meet.x, h.z - this.meet.z) < 6) out.push({ pos: this.meet, action: 'interact', kind: 'talk', prio: 1, label: t('act.talkMeet'), act: () => this.joinMeet() });
    return out;
  }

  collect(c) {
    const A = this.app, C = A.career;
    C.found[c.id] = true;
    c.mesh.visible = false;
    A.audio.cash?.(); A.fp?.interact();
    const n = this.foundCount();
    C.earn(150, t('act.postcardTitle'));
    A.ui.notify(t('act.postcardTitle'), `${t(`postcards.${c.id}`)} · ${n}/${POSTCARDS.length}`);
    if (n >= POSTCARDS.length) { C.unlock('postcards'); C.earn(2000, t('act.postcardTitle')); }
    A.game.save();
  }

  sit(p) {
    const A = this.app;
    // benches seat you facing out from the backrest (their placement rotation)
    const yaw = p.ry ?? 0;
    this.sitting = { x: p.x, z: p.z, y: (p.y ?? 0.15) + 0.0, yaw };
    A.hero.place(p.x, p.z, yaw, (p.y ?? 0.15));
    A.hero.sitting = true;
    A.ui.toast(t('act.sitHint'));
  }

  coffee() {
    const A = this.app;
    if (!A.career.spend(4)) return;
    A.hero.stamina = 1; A.hero.hp = Math.min(100, A.hero.hp + 8);
    A.audio.cash?.();
    A.ui.subtitle(t('act.barista'), t('act.coffeeLine'));
  }

  tip(B) {
    const A = this.app;
    if (!A.career.spend(5)) return;
    A.audio.cash?.();
    const p = B.root.position;
    [0, 4, 7, 12].forEach((s, i) => setTimeout(() => A.audio.tone?.(523 * Math.pow(2, s / 12), 0.5, 0.05, 'triangle'), i * 140));
    A.glowDyn.add(p.x, 2.4, p.z, 2, 1.6, 0.6, 0.8, 0);
    A.ui.subtitle(t('act.busker'), t('act.tipLine'));
  }

  // ---- car meet: a crowd of tuned cars with lights on, near the old lot
  startMeet() {
    const A = this.app;
    if (this.meet) return;
    const x = -356, z = -250;
    // make room: the lot's parked cars near the meet step aside for its duration
    this.cleared = [];
    for (const q of A.traffic.parked) {
      if (q.taken || Math.hypot(q.x - (x + 3.4), q.z - z) > 17) continue;
      q.taken = true;
      const col = q.collider ? { x0: q.collider.x0, x1: q.collider.x1 } : null;
      if (q.collider) q.collider.x0 = q.collider.x1 = 1e9;
      this.cleared.push({ q, col });
    }
    const grp = new THREE.Group();
    const ids = ['coupe', 'vespera', 'gt', 'pickup', 'coupe', 'suv'];
    const cols = ['#d0581a', '#e8a013', '#0d1d3a', '#7c2a1c', '#0c4a33', '#e9e7e1'];
    ids.forEach((id, i) => {
      const m = buildCar(VEHICLES[id].spec);
      const car = new THREE.Group();
      const paint = new THREE.MeshPhysicalMaterial({ color: cols[i], roughness: 0.3, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.05 });
      car.add(new THREE.Mesh(m.body, paint), new THREE.Mesh(m.glass, A.mats.carGlass), new THREE.Mesh(m.dark, A.mats.carDark), new THREE.Mesh(m.head, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.8, 2.4) })), new THREE.Mesh(m.tail, new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.1, 0.1) })));
      for (const w of m.wheels) { const wm = new THREE.Mesh(A.player.wheelGeo, A.mats.carDark); wm.scale.set(VEHICLES[id].spec.wr * 0.62, VEHICLES[id].spec.wr, VEHICLES[id].spec.wr); wm.position.set(w.x, w.y, w.z); car.add(wm); }
      const row = i % 3, side = Math.floor(i / 3);
      car.position.set(x + row * 3.4, 0.15, z + (side ? 7 : -7));
      car.rotation.y = side ? Math.PI : 0;
      car.traverse((o) => { if (o.isMesh) o.castShadow = true; });
      grp.add(car);
      const sp = VEHICLES[id].spec;
      A.layout.addCollider(car.position.x - sp.W / 2, car.position.z - sp.L / 2, car.position.x + sp.W / 2, car.position.z + sp.L / 2, 1.4);
      this.meetCols = this.meetCols || [];
      this.meetCols.push(A.layout.colliders[A.layout.colliders.length - 1]);
    });
    A.scene.add(grp);
    this.meet = { x: x + 3.4, z, grp, t: 0 };
    A.ui.notify(t('events.meet.title'), t('events.meet.desc'));
  }

  joinMeet() {
    const A = this.app;
    const d = A.missions.def('drift');
    A.ui.subtitle(t('npc.organiser'), t('act.meetLine'));
    A.career.meetBonus = true;
    if (d && A.missions.available(d)) A.ui.briefing(d, () => A.missions.start('drift'));
  }

  update(dt) {
    const A = this.app, C = A.career;
    const time = A.time;
    const h = A.hero.pos;
    // postcards spin & glint when near
    const on = this.unlockedCards;
    for (const c of this.cards) {
      const vis = on && !C.found[c.id] && Math.hypot(c.pos.x - A.camera.position.x, c.pos.z - A.camera.position.z) < 120;
      c.mesh.visible = vis;
      if (vis) { c.mesh.rotation.y = time * 1.4; c.mesh.position.y += Math.sin(time * 2 + c.pos.x) * 0.002; if (((time * 2) | 0) % 3 === 0) A.glowDyn.add(c.pos.x, c.pos.y, c.pos.z, 1.4, 1.1, 0.6, 0.6, 0); }
    }
    // sitting: any movement stands you up
    if (this.sitting) {
      const a = A.input.axis();
      if (Math.abs(a.f) + Math.abs(a.r) > 0.1 || A.mode !== 'explore') { this.sitting = null; A.hero.sitting = false; }
      else { A.hero.pos.set(this.sitting.x, this.sitting.y, this.sitting.z); A.hero.vel.set(0, 0, 0); A.hero.hp = Math.min(100, A.hero.hp + dt * 4); A.hero.stamina = Math.min(1, A.hero.stamina + dt * 0.4); }
    }
    // car meet lifetime: night only, 3 minutes
    if (this.meet) {
      const m = this.meet;
      m.t += dt;
      if (((time * 4) | 0) % 2 === 0) for (const car of m.grp.children) A.glowDyn.add(car.position.x, 0.7, car.position.z + (car.rotation.y ? -2.4 : 2.4), 2.2, 2.0, 1.6, 0.9, 0);
      for (const q of A.peds.peds) if (q.active && !q.flee && Math.hypot(q.x - m.x, q.z - m.z) < 14) A.peds.converse(q, m.x, m.z, time, 2);
      if (m.t > 180 && Math.hypot(h.x - m.x, h.z - m.z) > 60) {
        A.scene.remove(m.grp); this.meet = null;
        for (const c of this.meetCols || []) c.x0 = c.x1 = 1e9;
        this.meetCols = [];
        for (const { q, col } of this.cleared || []) { q.taken = false; if (col) { q.collider.x0 = col.x0; q.collider.x1 = col.x1; } }
      }
    }
  }
}
