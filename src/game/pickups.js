import * as THREE from 'three';
import { t, fmtMoney } from '../i18n/i18n.js';
import { WEAPONS } from './weapons.js';
import { vmGunGeometry } from './firstperson.js';
import { createLitMaterial } from '../render/materials.js';

// ----------------------------------------------------------------------------
// World items and street amenities, all served through the InteractionSystem.
//
// Pickups: ammunition cases, cash, first-aid kits and a few weapons placed on
// the city's sidewalks (validated against building colliders), each with a
// soft beacon glow, a slow turn and a respawn timer. Weapons the player drops
// become pickups too (with the rounds they carried) and stay until collected.
//
// Vending machines: lit drink machines along the shopping streets - buy a
// drink to refill stamina and a little health.
// ----------------------------------------------------------------------------

const RESPAWN = 150;
const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Pickups {
  constructor(app) {
    this.app = app;
    this.items = [];
    this.vending = [];
    const L = app.lights;
    this.mats = {
      olive: createLitMaterial(L, { color: 0x3d4630, roughness: 0.7, metalness: 0.1, clearcoat: 0 }, { key: 'pk-olive' }),
      metal: createLitMaterial(L, { color: 0x1b1d21, roughness: 0.34, metalness: 0.82, clearcoat: 0 }, { key: 'gun' }),
      white: createLitMaterial(L, { color: 0xe9ecef, roughness: 0.45, metalness: 0.05, clearcoat: 0 }, { key: 'pk-white' }),
      red: createLitMaterial(L, { color: 0xc8262b, roughness: 0.5, metalness: 0.0, clearcoat: 0 }, { key: 'pk-red' }),
      cash: createLitMaterial(L, { color: 0x6f9a6a, roughness: 0.8, metalness: 0.0, clearcoat: 0 }, { key: 'pk-cash' }),
      band: createLitMaterial(L, { color: 0xd8c08a, roughness: 0.6, metalness: 0.0, clearcoat: 0 }, { key: 'pk-band' }),
    };
    this.place();
  }

  // ------------------------------------------------------------ placement
  free(x, z, r = 0.6) {
    const L = this.app.layout;
    const p = V3(x, 0.9, z);
    L.resolve(p, r);
    return Math.hypot(p.x - x, p.z - z) < 0.05;
  }

  place() {
    const A = this.app;
    const spots = [];
    // sidewalks outside each place, both directions along the street
    for (const pl of A.places?.list || []) {
      const out = V3(Math.sin(pl.yaw), 0, Math.cos(pl.yaw));
      const along = V3(out.z, 0, -out.x);
      for (const [o, s] of [[3, 9], [3, -11], [2.5, 17]]) spots.push(pl.pos.clone().addScaledVector(out, o).addScaledVector(along, s));
    }
    const kinds = ['ammo', 'cash', 'health', 'ammo', 'cash', 'weapon:smg', 'ammo', 'health', 'cash', 'weapon:shotgun', 'ammo', 'cash', 'health', 'weapon:rifle', 'ammo', 'cash', 'health', 'ammo', 'cash', 'ammo', 'cash'];
    let k = 0;
    for (const s of spots) {
      if (!this.free(s.x, s.z)) continue;
      // every third spot is a vending machine against the building line
      if (k % 3 === 2 && this.vending.length < 7) { this.addVending(s); k++; continue; }
      this.add(kinds[k % kinds.length], s.x, s.z);
      k++;
    }
  }

  meshFor(kind) {
    const M = this.mats, g = new THREE.Group();
    const box = (sx, sy, sz, m, x = 0, y = 0, z = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
    if (kind === 'ammo') {
      box(0.36, 0.2, 0.22, M.olive, 0, 0.1);
      box(0.37, 0.03, 0.06, M.metal, 0, 0.21);                          // handle
      box(0.12, 0.05, 0.005, M.band, 0, 0.12, 0.111);                    // stencil plate
    } else if (kind === 'cash') {
      for (let i = 0; i < 3; i++) { box(0.16, 0.022, 0.075, M.cash, (i - 1) * 0.04, 0.012 + i * 0.023, (i % 2) * 0.02); box(0.03, 0.024, 0.077, M.band, (i - 1) * 0.04, 0.012 + i * 0.023, (i % 2) * 0.02); }
    } else if (kind === 'health') {
      box(0.3, 0.18, 0.12, M.white, 0, 0.09);
      box(0.1, 0.03, 0.005, M.red, 0, 0.1, 0.061); box(0.03, 0.1, 0.005, M.red, 0, 0.1, 0.061);
    } else {
      const w = kind.split(':')[1];
      const m = new THREE.Mesh(vmGunGeometry(w).rotateY(Math.PI), M.metal);
      m.rotation.z = Math.PI / 2; m.position.y = 0.04; m.castShadow = true; g.add(m);
      box(w === 'smg' ? 0.5 : 0.95, 0.06, 0.24, M.olive, 0, 0.0); // a padded case under it
    }
    return g;
  }

  add(kind, x, z, extra = {}) {
    const A = this.app;
    const y = A.layout.groundY(x, z) + 0.02;
    const mesh = this.meshFor(kind);
    mesh.position.set(x, y, z);
    mesh.rotation.y = Math.random() * Math.PI * 2;
    A.scene.add(mesh);
    const it = { kind, pos: V3(x, y, z), mesh, live: true, t: 0, ...extra };
    this.items.push(it);
    return it;
  }

  addVending(at) {
    const A = this.app, L = A.lights;
    const g = new THREE.Group();
    const shell = createLitMaterial(L, { color: 0xb3242a, roughness: 0.4, metalness: 0.3, clearcoat: 0 }, { key: 'vend' });
    const dark = createLitMaterial(L, { color: 0x15161a, roughness: 0.3, metalness: 0.5, clearcoat: 0 }, { key: 'vend2' });
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.85, 0.75), shell); body.position.y = 0.925; body.castShadow = true; g.add(body);
    // lit front: rows of bottles behind glass
    const cv = document.createElement('canvas'); cv.width = 128; cv.height = 256;
    const c = cv.getContext('2d');
    const grd = c.createLinearGradient(0, 0, 0, 256); grd.addColorStop(0, '#fdf6e6'); grd.addColorStop(1, '#e6eef8'); c.fillStyle = grd; c.fillRect(0, 0, 128, 256);
    const cols = ['#d8353c', '#2f7fd1', '#f2b631', '#3aa86b', '#e86f2c'];
    for (let r = 0; r < 5; r++) for (let i = 0; i < 4; i++) { c.fillStyle = cols[(r + i) % cols.length]; c.fillRect(10 + i * 29, 14 + r * 44, 16, 32); c.fillStyle = '#ffffff88'; c.fillRect(12 + i * 29, 16 + r * 44, 4, 26); c.fillStyle = '#9aa4b0'; c.fillRect(6, 48 + r * 44, 116, 3); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.25), new THREE.MeshBasicMaterial({ map: tex, toneMapped: true, color: new THREE.Color(1.6, 1.6, 1.6) }));
    face.position.set(-0.08, 1.12, 0.376); g.add(face);
    const pad = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.02), dark); pad.position.set(0.33, 1.15, 0.38); g.add(pad);
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.04), dark); slot.position.set(-0.05, 0.3, 0.38); g.add(slot);
    // stand against the building: face the street
    const pl = (A.places?.list || []).reduce((b, p) => (!b || p.pos.distanceTo(at) < b.pos.distanceTo(at) ? p : b), null);
    const yaw = pl ? pl.yaw : 0;
    const out = V3(Math.sin(yaw), 0, Math.cos(yaw));
    const pos = at.clone().addScaledVector(out, -1.6);
    if (!this.free(pos.x, pos.z, 0.5)) pos.copy(at);
    g.position.set(pos.x, A.layout.groundY(pos.x, pos.z), pos.z);
    g.rotation.y = yaw;
    A.scene.add(g);
    this.vending.push({ g, pos: g.position.clone().addScaledVector(out, 0.8), glow: g.position.clone().addScaledVector(out, 0.45).setY(g.position.y + 1.1), out });
  }

  // a weapon the player put down: keeps its rounds, stays until collected
  drop(kind, rounds) {
    const h = this.app.hero;
    const f = V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
    const p = h.pos.clone().addScaledVector(f, 0.8);
    if (!this.free(p.x, p.z, 0.3)) p.copy(h.pos);
    this.add(`weapon:${kind}`, p.x, p.z, { rounds, dropped: true });
  }

  // ------------------------------------------------------------ interaction
  candidates(h, inCar) {
    if (inCar) return [];
    const out = [];
    for (const it of this.items) {
      if (!it.live || Math.abs(it.pos.x - h.x) > 3 || Math.abs(it.pos.z - h.z) > 3) continue;
      if (Math.hypot(it.pos.x - h.x, it.pos.z - h.z) > 2.2 || Math.abs(it.pos.y - h.y) > 2) continue;
      out.push({ id: `pickup:${this.items.indexOf(it)}`, pos: it.pos, kind: 'pickup', prio: 0.7, cooldown: 0.4, label: t('prompt.pickUp', { item: this.label(it) }), act: () => this.collect(it) });
    }
    for (const v of this.vending) {
      if (Math.hypot(v.pos.x - h.x, v.pos.z - h.z) > 1.8) continue;
      out.push({ id: `vend:${this.vending.indexOf(v)}`, pos: v.pos, kind: 'shop', prio: 0.6, cooldown: 1.2, label: t('prompt.vending', { price: fmtMoney(3) }), act: () => this.buyDrink() });
    }
    return out;
  }

  label(it) {
    if (it.kind.startsWith('weapon:')) return t(`weapons.${it.kind.split(':')[1]}.name`);
    return t(`items.${it.kind}`);
  }

  collect(it) {
    const A = this.app, C = A.combat, h = A.hero;
    if (!it.live) return;
    let msg;
    if (it.kind === 'ammo') {
      // rounds for what you carry (the current weapon first)
      const owned = Object.keys(WEAPONS).filter((k) => C.owned[k]);
      const k = WEAPONS[C.current] ? C.current : owned[0];
      if (!k) { A.ui.toast(t('items.noWeapon')); return; }
      const n = WEAPONS[k].mag * 2;
      C.ammo[k].reserve += n;
      msg = t('items.gotAmmo', { n, weapon: t(`weapons.${k}.name`) });
    } else if (it.kind === 'cash') {
      const n = 40 + Math.round(Math.random() * 12) * 10;
      A.career?.earn(n);
      msg = t('items.gotCash', { amount: fmtMoney(n) });
    } else if (it.kind === 'health') {
      if (h.hp >= 100) { A.ui.toast(t('items.fullHealth')); return; }
      h.hp = Math.min(100, h.hp + 50);
      msg = t('items.gotHealth');
    } else {
      const k = it.kind.split(':')[1];
      const had = !!C.owned[k];
      C.give(k, it.rounds ?? WEAPONS[k].mag * 2);
      // a picked-up weapon comes loaded
      const a = C.ammo[k], fill = Math.min(WEAPONS[k].mag - a.mag, a.reserve);
      if (fill > 0) { a.mag += fill; a.reserve -= fill; }
      if (!had) C.equip(k);
      msg = had ? t('items.gotAmmo', { n: it.rounds ?? WEAPONS[k].mag * 2, weapon: t(`weapons.${k}.name`) }) : t('items.gotWeapon', { weapon: t(`weapons.${k}.name`) });
    }
    it.live = false;
    it.mesh.visible = false;
    it.t = it.dropped ? -1 : RESPAWN;
    A.audio.click?.(); A.audio.cash?.();
    A.ui.toast(msg);
    A.interaction?.busy(0.35);
  }

  buyDrink() {
    const A = this.app, h = A.hero;
    if (!A.career?.spend(3)) return;
    h.stamina = 1;
    h.hp = Math.min(100, h.hp + 15);
    A.ui.toast(t('items.drink'));
    A.interaction?.busy(0.6);
  }

  // ------------------------------------------------------------ per frame
  update(dt, time) {
    const A = this.app, G = A.glowDyn, cam = A.camera.position;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      if (!it.live) {
        if (it.t < 0) { A.scene.remove(it.mesh); this.items.splice(i, 1); continue; } // dropped weapons do not respawn
        it.t -= dt;
        if (it.t <= 0) { it.live = true; it.mesh.visible = true; }
        continue;
      }
      const dx = it.pos.x - cam.x, dz = it.pos.z - cam.z, d2 = dx * dx + dz * dz;
      it.mesh.visible = d2 < 160 * 160;
      if (d2 > 90 * 90) continue;
      it.mesh.rotation.y += dt * 0.6;
      // a soft beacon so items read at a glance (warm for cash, cool for kits)
      const pulse = 0.6 + 0.4 * Math.sin(time * 2.4 + i);
      const c = it.kind === 'cash' ? [1.2, 1.0, 0.45] : it.kind === 'health' ? [0.5, 1.1, 0.9] : [1.1, 0.85, 0.5];
      G?.add(it.pos.x, it.pos.y + 0.25, it.pos.z, c[0] * pulse, c[1] * pulse, c[2] * pulse, 0.35, 0);
    }
    // vending machines are solid: push the player out of their footprint
    const h = A.hero.pos;
    for (const v of this.vending) {
      const g = v.g, s = Math.sin(g.rotation.y), c = Math.cos(g.rotation.y);
      const dx = h.x - g.position.x, dz = h.z - g.position.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      const hx = 0.45 + 0.32, hz = 0.375 + 0.32;
      if (Math.abs(lx) < hx && Math.abs(lz) < hz && h.y < g.position.y + 1.9) {
        let nx = lx, nz = lz;
        if (hx - Math.abs(lx) < hz - Math.abs(lz)) nx = Math.sign(lx || 1) * hx; else nz = Math.sign(lz || 1) * hz;
        h.x = g.position.x + nx * c + nz * s; h.z = g.position.z - nx * s + nz * c;
      }
    }
    for (const v of this.vending) {
      const dx = v.glow.x - cam.x, dz = v.glow.z - cam.z;
      if (dx * dx + dz * dz < 120 * 120) G?.add(v.glow.x, v.glow.y, v.glow.z, 1.1, 1.05, 1.0, 0.9, 0);
    }
  }
}
