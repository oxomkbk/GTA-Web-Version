import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Character } from './character.js';
import { createLitMaterial } from '../render/materials.js';
import { t } from '../i18n/i18n.js';

// ----------------------------------------------------------------------------
// WeaponController + EnemyManager. Fictional game weapons with arcade
// handling: hitscan rays from the camera through the crosshair, spread that
// grows with movement and sustained fire, recoil kick, magazines and reserve
// ammo, muzzle flash light, tracers and spark impacts. Civilians who are shot
// at or hit duck and run; enemies (mission-only) take damage, react and go
// down without any gore.
// ----------------------------------------------------------------------------

export const WEAPONS = {
  pistol: { slot: 1, auto: false, rpm: 330, dmg: 26, pellets: 1, mag: 12, spread: 0.006, range: 130, reload: 1.25, recoil: 0.02, price: 0, ammoPack: 36, ammoPrice: 60, two: false, len: 0.2 },
  smg: { slot: 2, auto: true, rpm: 760, dmg: 13, pellets: 1, mag: 32, spread: 0.02, range: 90, reload: 1.6, recoil: 0.011, price: 1800, ammoPack: 96, ammoPrice: 90, two: false, len: 0.34 },
  shotgun: { slot: 3, auto: false, rpm: 72, dmg: 12, pellets: 9, mag: 6, spread: 0.055, range: 42, reload: 2.3, recoil: 0.07, price: 2600, ammoPack: 24, ammoPrice: 110, two: true, len: 0.78 },
  rifle: { slot: 4, auto: true, rpm: 600, dmg: 22, pellets: 1, mag: 30, spread: 0.009, range: 220, reload: 2.0, recoil: 0.015, price: 4200, ammoPack: 90, ammoPrice: 140, two: true, len: 0.86 },
};
export const WEAPON_ORDER = ['unarmed', 'pistol', 'smg', 'shotgun', 'rifle'];

function gunGeometry(kind) {
  const parts = [];
  const box = (sx, sy, sz, x, y, z) => parts.push(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z));
  const cyl = (r, l, x, y, z) => parts.push(new THREE.CylinderGeometry(r, r, l, 10).rotateX(Math.PI / 2).translate(x, y, z));
  if (kind === 'pistol') { box(0.032, 0.035, 0.19, 0, 0.02, 0.07); box(0.03, 0.1, 0.045, 0, -0.035, -0.0); cyl(0.008, 0.03, 0, 0.022, 0.175); }
  if (kind === 'smg') { box(0.04, 0.05, 0.3, 0, 0.02, 0.1); box(0.03, 0.12, 0.04, 0, -0.05, 0.02); box(0.026, 0.14, 0.035, 0, -0.06, 0.12); cyl(0.011, 0.08, 0, 0.025, 0.28); box(0.03, 0.03, 0.12, 0, 0.03, -0.1); }
  if (kind === 'shotgun') { box(0.045, 0.06, 0.5, 0, 0.02, 0.18); cyl(0.016, 0.36, 0, 0.035, 0.5); cyl(0.013, 0.28, 0, 0.0, 0.44); box(0.03, 0.12, 0.04, 0, -0.05, -0.02); box(0.04, 0.09, 0.26, 0, -0.01, -0.2); }
  if (kind === 'rifle') { box(0.045, 0.07, 0.48, 0, 0.02, 0.14); cyl(0.012, 0.32, 0, 0.03, 0.52); box(0.03, 0.13, 0.05, 0, -0.06, 0.0); box(0.03, 0.17, 0.06, 0, -0.07, 0.16); box(0.04, 0.08, 0.24, 0, 0.0, -0.22); box(0.03, 0.04, 0.12, 0, 0.08, 0.12); }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()));
}

const _v = new THREE.Vector3(), _d = new THREE.Vector3(), _o = new THREE.Vector3(), _q = new THREE.Vector3();

// ray vs vertical cylinder (x, z, y0..y1, radius): entry distance or Infinity
function rayCapsule(o, d, x, z, y0, y1, r) {
  const wx = o.x - x, wz = o.z - z;
  const hh = d.x * d.x + d.z * d.z;
  if (hh < 1e-8) return Infinity;
  const sc = -(wx * d.x + wz * d.z) / hh;
  if (sc < 0) return Infinity;
  const cx = wx + d.x * sc, cz = wz + d.z * sc;
  const m2 = cx * cx + cz * cz;
  if (m2 > r * r) return Infinity;
  const s = Math.max(0, sc - Math.sqrt((r * r - m2) / hh));
  const yEnter = o.y + d.y * s, yMid = o.y + d.y * sc;
  if ((yEnter < y0 || yEnter > y1) && (yMid < y0 || yMid > y1)) return Infinity;
  return s;
}

export class Combat {
  constructor(app) {
    this.app = app;
    this.owned = { unarmed: true, pistol: true };
    this.ammo = { pistol: { mag: 12, reserve: 48 }, smg: { mag: 0, reserve: 0 }, shotgun: { mag: 0, reserve: 0 }, rifle: { mag: 0, reserve: 0 } };
    this.current = 'unarmed';
    this.cool = 0;
    this.reloading = 0;
    this.bloom = 0;
    this.kick = 0;
    this.aimBlend = 0;
    this.wheelOpen = false;
    this.wheelVec = new THREE.Vector2();
    this.tracers = [];
    this.sparks = [];
    this.flash = 0;
    this.flashLight = { pos: new THREE.Vector3(), dir: null, color: [1, 0.75, 0.4], cos: -3, intensity: 0, priority: 9 };
    this.enemies = [];
    this.noise = 0; // how loud the last shots were (civilians react)
    // gun meshes in the hero's right hand
    const L = app.lights;
    const metal = createLitMaterial(L, { color: 0x1b1d21, roughness: 0.35, metalness: 0.8, clearcoat: 0 }, { key: 'gun' });
    const grip = createLitMaterial(L, { color: 0x2b2622, roughness: 0.7, metalness: 0.1, clearcoat: 0 }, { key: 'gun2' });
    this.guns = {};
    const hand = app.hero.char.arms[0].hand;
    for (const k of Object.keys(WEAPONS)) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(gunGeometry(k), k === 'shotgun' ? grip : metal);
      m.castShadow = true;
      g.add(m);
      g.rotation.x = Math.PI / 2;
      g.position.set(0, -0.08, 0.02);
      g.visible = false;
      hand.add(g);
      this.guns[k] = g;
    }
  }

  get weapon() { return WEAPONS[this.current]; }
  get armed() { return this.current !== 'unarmed'; }

  equip(k) {
    if (!this.owned[k] || this.current === k) return;
    this.current = k;
    this.reloading = 0;
    for (const [n, g] of Object.entries(this.guns)) g.visible = n === k;
    this.app.audio.click?.();
  }

  // put the weapon in your hands down on the street (it keeps its rounds)
  drop() {
    if (!this.armed || this.reloading > 0) return false;
    const k = this.current, a = this.ammo[k];
    const rounds = a.mag + a.reserve;
    this.owned[k] = false; a.mag = 0; a.reserve = 0;
    this.current = 'unarmed';
    this.app.pickups?.drop(k, rounds);
    this.app.ui.toast(t('items.dropped', { weapon: t(`weapons.${k}.name`) }));
    return true;
  }

  give(k, rounds = 0) {
    this.owned[k] = true;
    if (WEAPONS[k]) this.ammo[k].reserve += rounds;
  }

  reload() {
    const w = this.weapon;
    if (!w || this.reloading > 0) return;
    const a = this.ammo[this.current];
    if (a.mag >= w.mag || a.reserve <= 0) return;
    this.reloading = w.reload;
    this.app.audio.reload?.();
  }

  // ------------------------------------------------------------ per frame
  update(dt, input, onFoot) {
    const A = this.app, hero = A.hero;
    const w = this.weapon;
    this.cool = Math.max(0, this.cool - dt);
    this.bloom = Math.max(0, this.bloom - dt * 2.2);
    this.kick = Math.max(0, this.kick - dt * 8);
    this.flash = Math.max(0, this.flash - dt * 18);
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) {
        const a = this.ammo[this.current];
        const n = Math.min(w.mag - a.mag, a.reserve);
        a.mag += n; a.reserve -= n;
      }
    }
    const canUse = onFoot && A.mode === 'explore' && !A.game.dialogue && !A.game.photoView && !this.wheelOpen;
    const aiming = canUse && this.armed && input.act('aim') > 0;
    this.aimBlend = THREE.MathUtils.damp(this.aimBlend, aiming ? 1 : 0, 12, dt);
    hero.aiming = aiming;
    hero.char.aim = this.armed && onFoot ? Math.max(this.aimBlend, this.cool > 0 ? 1 : 0.0) : 0;
    hero.char.twoHanded = !!w?.two;
    // a rigged body draws its weapon through HumanRig; the hand-parented meshes serve the procedural fallback
    for (const [n, g] of Object.entries(this.guns)) g.visible = !A.rig?.active && n === this.current && hero.visible && !hero.fpHidden && onFoot;
    if (canUse && this.armed) {
      const firing = input.act('fire') > 0;
      if (firing && this.cool <= 0 && this.reloading <= 0) {
        const a = this.ammo[this.current];
        if (a.mag > 0) { this.fire(); if (!w.auto) input.keys.delete('Mouse0'); }
        else { this.reload(); if (a.reserve <= 0) { A.audio.click?.(); this.cool = 0.3; A.ui.toast(t('weapons.empty')); } }
      }
    }
    this.updateEffects(dt);
    this.updateEnemies(dt);
  }

  fire() {
    const A = this.app, w = this.weapon, cam = A.camera;
    const a = this.ammo[this.current];
    a.mag--;
    this.cool = 60 / w.rpm;
    const hero = A.hero;
    const moving = Math.min(1, hero.speed / 4);
    const spread = w.spread * (1 + moving * 1.5 + this.bloom * 2) * (this.aimBlend > 0.5 ? 0.6 : 1.4) * (hero.crouch ? 0.7 : 1);
    this.bloom = Math.min(1, this.bloom + 0.18);
    this.kick = 1;
    const hc = A.heroCam;
    if (hc.firstPerson && hc.fpPitch != null) { hc.fpPitch = Math.max(-1.3, hc.fpPitch - w.recoil * 0.8); hc.fpYaw += (Math.random() - 0.5) * w.recoil * 0.35; }
    else { hc.pitch = Math.max(-0.5, hc.pitch - w.recoil); hc.yaw += (Math.random() - 0.5) * w.recoil * 0.4; }
    const muzzle = (A.fp?.enabled && A.fp.muzzleWorld(_o)) || (A.rig?.active && A.rig.muzzleWorld(_o)) || this.guns[this.current].localToWorld(_o.set(0, 0, w.len));
    A.fp?.fired(); A.rig?.fired();
    this.flash = 1;
    this.flashLight.pos.copy(muzzle);
    cam.getWorldDirection(_d);
    const camToHero = cam.position.distanceTo(hero.pos) + 0.5;
    for (let p = 0; p < w.pellets; p++) {
      const dir = _v.copy(_d).add(new THREE.Vector3((Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread)).normalize();
      const hit = this.raycast(cam.position, dir, w.range + camToHero, camToHero);
      const end = cam.position.clone().addScaledVector(dir, hit.dist);
      this.tracers.push({ a: muzzle.clone(), b: end, t: 0.06 });
      if (hit.kind !== 'none') this.impact(end, hit, w.dmg, dir);
    }
    this.noise = 1;
    A.audio.gunshot?.(this.current, 0);
    // civilians nearby hear the shot
    for (const p of A.peds.peds) {
      if (!p.active) continue;
      const dx = p.x - hero.pos.x, dz = p.z - hero.pos.z, d2 = dx * dx + dz * dz;
      if (d2 < 45 * 45 && !p.flee) A.peds.panic(p, hero.pos, A.time);
    }
  }

  // nearest hit among enemies, pedestrians, cars, buildings and ground
  raycast(o, d, range, minDist = 0, ignoreEnemy = null) {
    const A = this.app;
    let best = { dist: range, kind: 'none' };
    for (const e of this.enemies) {
      if (e.dead || e === ignoreEnemy) continue;
      const s = rayCapsule(o, d, e.pos.x, e.pos.z, e.pos.y + 0.1, e.pos.y + 1.7, 0.36);
      if (s > minDist && s < best.dist) best = { dist: s, kind: 'enemy', target: e, head: o.y + d.y * s > e.pos.y + 1.5 };
    }
    for (const p of A.peds.peds) {
      if (!p.active) continue;
      if (Math.abs(p.x - o.x) > range || Math.abs(p.z - o.z) > range) continue;
      const s = rayCapsule(o, d, p.x, p.z, (p.y || 0.15), (p.y || 0.15) + 1.7, 0.32);
      if (s > minDist && s < best.dist) best = { dist: s, kind: 'ped', target: p };
    }
    for (const c of A.traffic.cars) {
      if (!c.active) continue;
      const dx = c.x - o.x, dz = c.z - o.z;
      if (dx * dx + dz * dz > range * range) continue;
      const s = rayCapsule(o, d, c.x, c.z, 0.2, 1.3, 1.25);
      if (s > minDist && s < best.dist) best = { dist: s, kind: 'car', target: c };
    }
    // buildings: march the ray against the collider grid
    const steps = Math.ceil(best.dist / 1.5);
    for (let i = 1; i <= steps; i++) {
      const s = (i / steps) * best.dist;
      if (s < minDist) continue;
      const x = o.x + d.x * s, y = o.y + d.y * s, z = o.z + d.z * s;
      if (y <= A.layout.groundY(x, z)) { best = { dist: s, kind: 'ground' }; break; }
      let inside = false;
      for (const c of A.layout.collidersNear(x, z)) if (y < c.h && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) { inside = true; break; }
      if (inside) { best = { dist: s, kind: 'wall' }; break; }
    }
    return best;
  }

  impact(p, hit, dmg, dir) {
    const A = this.app;
    const sparks = hit.kind === 'car' || hit.kind === 'wall' ? 8 : 4;
    for (let i = 0; i < sparks; i++) this.sparks.push({ p: p.clone(), v: new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 5, (Math.random() - 0.5) * 6).addScaledVector(dir, -3), t: 0.25 + Math.random() * 0.25, kind: hit.kind });
    if (hit.kind === 'enemy') this.damageEnemy(hit.target, dmg * (hit.head ? 1.8 : 1), dir);
    else if (hit.kind === 'ped') { A.peds.panic(hit.target, A.hero.pos, A.time, true); A.events?.emit('civilianHit'); }
    else if (hit.kind === 'car') { const c = hit.target; c.v *= 0.6; c.bumped = A.time; c.alarm = A.time; A.audio.ping?.(); }
  }

  // ------------------------------------------------------------ effects
  updateEffects(dt) {
    const G = this.app.glowDyn;
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.t -= dt;
      if (tr.t <= 0) { this.tracers.splice(i, 1); continue; }
      const len = tr.a.distanceTo(tr.b);
      const n = Math.min(24, Math.ceil(len / 1.2));
      const k = tr.t / 0.06;
      for (let j = 0; j <= n; j++) {
        _v.lerpVectors(tr.a, tr.b, j / n);
        G.add(_v.x, _v.y, _v.z, 2.2 * k, 1.6 * k, 0.8 * k, 0.12, 0);
      }
    }
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.t -= dt;
      if (s.t <= 0) { this.sparks.splice(i, 1); continue; }
      s.v.y -= 14 * dt;
      s.p.addScaledVector(s.v, dt);
      const c = s.kind === 'enemy' ? [1.2, 1.0, 0.8] : s.kind === 'ped' ? [0.8, 0.8, 0.8] : [3, 1.8, 0.6];
      G.add(s.p.x, s.p.y, s.p.z, c[0] * s.t * 3, c[1] * s.t * 3, c[2] * s.t * 3, 0.12, 0);
    }
    if (this.flash > 0.05) {
      const p = this.flashLight.pos;
      G.add(p.x, p.y, p.z, 2.2 * this.flash, 1.5 * this.flash, 0.6 * this.flash, 0.22 * this.flash, 0);
      this.flashLight.intensity = 140 * this.flash;
    } else this.flashLight.intensity = 0;
    this.noise = Math.max(0, this.noise - dt);
  }

  // ------------------------------------------------------------ enemies
  spawnEnemies(points, opts = {}) {
    this.clearEnemies();
    const L = this.app.lights;
    for (const [i, pt] of points.entries()) {
      const ch = this.app.crowd?.makeSoldier(L) || new Character(L, { skin: ['#8d5b3d', '#c99272', '#6a4632', '#e0b090'][i % 4], top: '#1d2026', top2: '#2a2f38', bottom: '#15171b', shoes: '#0d0d0f', sole: '#2a2a2a', hair: '#0d0b09', jacket: true, seed: 30 + i });
      this.app.scene.add(ch.root);
      const gun = new THREE.Mesh(gunGeometry(i % 2 ? 'smg' : 'pistol'), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.4, metalness: 0.7 }));
      if (ch.model) { gun.rotation.set(0, Math.PI / 2, 0); gun.position.set(0.02, 0.03, 0.0); } else { gun.rotation.x = Math.PI / 2; gun.position.set(0, -0.08, 0.02); }
      ch.arms[0].hand.add(gun);
      const pos = new THREE.Vector3(pt.x, this.app.hero.groundAt(pt.x, pt.z, 5), pt.z);
      this.enemies.push({ ch, pos, bounds: opts.bounds || null, yaw: pt.yaw ?? 0, hp: opts.hp ?? 100, state: 'idle', cool: 1 + Math.random() * 2, strafe: Math.random() < 0.5 ? 1 : -1, strafeT: 0, flinch: 0, dead: false, deadT: 0, home: pos.clone(), muzzle: 0, alertT: 0 });
    }
  }

  clearEnemies() {
    for (const e of this.enemies) { this.app.scene.remove(e.ch.root); }
    this.enemies = [];
  }

  get enemiesLeft() { return this.enemies.filter((e) => !e.dead).length; }

  damageEnemy(e, dmg, dir) {
    if (e.dead) return;
    e.hp -= dmg;
    e.flinch = 0.25;
    e.state = 'engage';
    e.pos.addScaledVector(_v.set(dir.x, 0, dir.z).normalize(), 0.08);
    this.app.audio.hit?.();
    const C = this.app.career; if (C && ++C.stats.hits >= 50) C.unlock('sharpshooter');
    this.app.ui.hitmarker?.(e.hp <= 0);
    if (e.hp <= 0) { e.dead = true; e.deadT = 0; this.app.events?.emit('enemyDown', e); }
  }

  updateEnemies(dt) {
    const A = this.app, hero = A.hero, L = A.layout;
    const target = A.mode === 'play' ? A.player.pos : hero.pos;
    for (const e of this.enemies) {
      const ch = e.ch;
      if (e.dead) {
        // drop to the ground, then fade away
        e.deadT += dt;
        const k = Math.min(1, e.deadT / 0.7);
        ch.root.rotation.set(-k * k * 1.45, e.yaw, 0);
        ch.root.position.copy(e.pos).setY(e.pos.y + Math.sin(k * Math.PI) * 0.15 - (e.deadT > 4 ? (e.deadT - 4) * 0.5 : 0));
        ch.animate(dt, 0, true, 0, 0, 0);
        if (e.deadT > 6) ch.root.visible = false;
        continue;
      }
      const dx = target.x - e.pos.x, dz = target.z - e.pos.z, dist = Math.hypot(dx, dz);
      const eye = _o.set(e.pos.x, e.pos.y + 1.6, e.pos.z);
      const sees = dist < 55 && L.segmentBlocked(eye, _v.set(target.x, target.y + 1.3, target.z)) >= 0.999;
      if (e.state === 'idle' && (sees && dist < 35 || this.noise > 0.5 && dist < 70)) { e.state = 'engage'; e.alertT = 0.6; }
      let speed = 0;
      if (e.state === 'engage' && !A.player.dead && !hero.down) {
        e.alertT -= dt;
        const want = Math.atan2(dx, dz);
        let dy = want - e.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        e.yaw += dy * Math.min(1, dt * 6);
        // keep a fighting distance and side-step (evasion)
        e.strafeT -= dt;
        if (e.strafeT <= 0) { e.strafe = -e.strafe; e.strafeT = 1.2 + Math.random() * 2; }
        const fx = dx / (dist || 1), fz = dz / (dist || 1);
        const approach = dist > 18 ? 1 : dist < 9 ? -0.7 : 0;
        const mvx = fx * approach + -fz * e.strafe * 0.8, mvz = fz * approach + fx * e.strafe * 0.8;
        speed = sees ? 2.6 : 3.8;
        const ml = Math.hypot(mvx, mvz) || 1;
        e.pos.x += (mvx / ml) * speed * dt * (e.flinch > 0 ? 0.2 : 1);
        e.pos.z += (mvz / ml) * speed * dt * (e.flinch > 0 ? 0.2 : 1);
        const p = _q.set(e.pos.x, e.pos.y + 0.9, e.pos.z);
        L.resolve(p, 0.4);
        e.pos.x = p.x; e.pos.z = p.z;
        if (e.bounds) { e.pos.x = THREE.MathUtils.clamp(e.pos.x, e.bounds.x0, e.bounds.x1); e.pos.z = THREE.MathUtils.clamp(e.pos.z, e.bounds.z0, e.bounds.z1); }
        e.pos.y = hero.groundAt(e.pos.x, e.pos.z, e.pos.y + 0.6);
        // fire in short bursts with a hit chance shaped by distance, motion and cover
        e.cool -= dt;
        if (sees && e.cool <= 0 && e.alertT <= 0) {
          e.cool = 1.6 + Math.random() * 1.6;
          e.burst = 2 + Math.floor(Math.random() * 3);
        }
        if (e.burst > 0 && (e.burstT = (e.burstT || 0) - dt) <= 0) {
          e.burst--; e.burstT = 0.14;
          const tv = A.mode === 'play' ? A.player.speed : hero.speed;
          const chance = THREE.MathUtils.clamp(0.34 - dist * 0.006 - tv * 0.04 - (hero.crouch ? 0.12 : 0) - (A.mode === 'play' ? 0.12 : 0), 0.04, 0.32);
          const hitP = Math.random() < chance;
          const muzzle = ch.arms[0].hand.localToWorld(_v.set(0, -0.3, 0.05)).clone();
          const aimAt = new THREE.Vector3(target.x + (hitP ? 0 : (Math.random() - 0.5) * 3), target.y + 1.2 + (hitP ? 0 : Math.random() * 1.5), target.z + (hitP ? 0 : (Math.random() - 0.5) * 3));
          this.tracers.push({ a: muzzle, b: aimAt, t: 0.06 });
          A.glowDyn.add(muzzle.x, muzzle.y, muzzle.z, 3, 2, 0.8, 0.3, 0);
          A.audio.gunshot?.('enemy', dist);
          this.noise = Math.max(this.noise, 0.7);
          if (hitP) A.damagePlayer?.(4 + Math.random() * 3, e.pos);
        }
      }
      e.flinch = Math.max(0, e.flinch - dt);
      ch.aim = e.state === 'engage' ? 1 : 0;
      ch.root.position.copy(e.pos);
      ch.root.rotation.set(-e.flinch * 0.4, e.yaw, 0);
      ch.animate(dt, speed, true, 0, 0, 0);
    }
  }

  // ------------------------------------------------------------ wheel
  openWheel(on) {
    this.wheelOpen = on;
    if (on) this.wheelVec.set(0, 0);
  }
  wheelChoice() {
    const v = this.wheelVec;
    if (v.length() < 20) return null;
    const owned = WEAPON_ORDER.filter((k) => this.owned[k]);
    const a = (Math.atan2(v.x, -v.y) + Math.PI * 2) % (Math.PI * 2);
    return owned[Math.floor(a / (Math.PI * 2 / owned.length) + 0.5) % owned.length];
  }

  serialize() { return { owned: this.owned, ammo: this.ammo, current: this.current }; }
  restore(s) {
    if (!s) return;
    Object.assign(this.owned, s.owned || {});
    for (const k of Object.keys(this.ammo)) if (s.ammo?.[k]) this.ammo[k] = { ...s.ammo[k] };
    this.equip(s.current && this.owned[s.current] ? s.current : 'unarmed');
  }
}
