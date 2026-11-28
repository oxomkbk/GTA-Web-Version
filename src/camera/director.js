import * as THREE from 'three';
import { mulberry32, clamp } from '../core/util.js';
import { P, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, HERO_TOWER, PIER, WHEEL, avenueName, streetName, SHORE_X } from '../world/layout.js';
import { BRIDGE } from '../world/ambient.js';

// ----------------------------------------------------------------------------
// Virtual cinematographer.
// Each shot generator inspects the live city (layout, traffic, helicopter) and
// proposes a camera move. Proposals are validated against building volumes and
// line of sight, then sequenced so scale and rhythm keep changing: wide
// establishing -> street level -> detail -> aerial, never the same type twice.
// ----------------------------------------------------------------------------

const ease = (u) => u * u * u * (u * (u * 6 - 15) + 10);
const easeInOut = (u) => u * u * (3 - 2 * u);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Director {
  constructor(ctx) {
    this.ctx = ctx; // { layout, traffic, ambient, city }
    this.rand = mulberry32(19);
    this.shot = null;
    this.elapsed = 0;
    this.history = [];
    this.pos = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.fov = 45;
    this.roll = 0;
    this.generators = {
      establishing: { scale: 'wide', fn: () => this.aerialFlyover(), w: 1.2 },
      orbit: { scale: 'wide', fn: () => this.orbitHero(), w: 1.2 },
      crane: { scale: 'mid', fn: () => this.craneReveal(), w: 1.4 },
      dolly: { scale: 'street', fn: () => this.streetDolly(), w: 1.4 },
      track: { scale: 'street', fn: () => this.carTrack(), w: 1.6 },
      chase: { scale: 'street', fn: () => this.carChase(), w: 1.1 },
      driveby: { scale: 'street', fn: () => this.driveBy(), w: 1.2 },
      corner: { scale: 'mid', fn: () => this.intersection(), w: 1.0 },
      shore: { scale: 'street', fn: () => this.oceanDrive(), w: 1.4 },
      pier: { scale: 'wide', fn: () => this.pierView(), w: 1.0 },
      wheel: { scale: 'mid', fn: () => this.wheelView(), w: 0.8 },
      rooftop: { scale: 'mid', fn: () => this.rooftop(), w: 1.0 },
      heli: { scale: 'wide', fn: () => this.heliFollow(), w: 0.9 },
      park: { scale: 'street', fn: () => this.parkView(), w: 0.6 },
    };
    this.sequence = ['establishing', 'dolly', 'crane', 'track', 'shore', 'orbit', 'driveby', 'heli', 'corner', 'chase', 'pier', 'rooftop', 'wheel', 'park'];
    this.seqIndex = 0;
  }

  // ------------------------------------------------------------ validation
  inside(p, r = 1.2) {
    const L = this.ctx.layout;
    for (const c of L.collidersNear(p.x, p.z)) {
      if (p.y < c.h + r && p.x > c.x0 - r && p.x < c.x1 + r && p.z > c.z0 - r && p.z < c.z1 + r) return true;
    }
    return p.y < L.groundY(p.x, p.z) + 0.35;
  }

  validate(shot, samples = 10) {
    let hidden = 0;
    for (let k = 0; k <= samples; k++) {
      const u = k / samples;
      const s = shot.sample(u, 0);
      if (this.inside(s.pos)) return false;
      if (shot.los !== false) {
        const t = this.ctx.layout.segmentBlocked(s.pos, s.target);
        if (t < 0.5) hidden++;
      }
    }
    return hidden <= samples * 0.3;
  }

  // ------------------------------------------------------------ sequencing
  next() {
    for (let attempt = 0; attempt < 40; attempt++) {
      let key = this.sequence[this.seqIndex % this.sequence.length];
      this.seqIndex++;
      if (attempt > 12) key = this.rand.pick(Object.keys(this.generators));
      const shot = this.generators[key].fn();
      if (!shot) continue;
      if (shot.dynamic || this.validate(shot)) {
        shot.key = key;
        return shot;
      }
    }
    return this.orbitHero(true);
  }

  start() {
    this.seqIndex = 0;
    this.activate(this.next());
  }

  activate(shot) {
    this.shot = shot;
    this.elapsed = 0;
    shot.begin?.();
    this.history.push(shot.key);
  }

  get shotEnding() { return this.shot && this.elapsed >= this.shot.duration; }

  update(dt, time) {
    if (!this.shot) return;
    this.elapsed += dt;
    const u = clamp(this.elapsed / this.shot.duration, 0, 1);
    const s = this.shot.sample(u, dt, time);
    // handheld: low-frequency drift, stronger at street level
    const hh = this.shot.handheld ?? 0.5;
    const n1 = Math.sin(time * 0.71) * 0.6 + Math.sin(time * 1.37 + 1.3) * 0.4;
    const n2 = Math.sin(time * 0.53 + 2.1) * 0.6 + Math.sin(time * 1.11 + 0.4) * 0.4;
    this.pos.copy(s.pos);
    this.pos.y += n2 * 0.03 * hh;
    this.target.copy(s.target);
    this.target.x += n1 * 0.12 * hh * (s.pos.distanceTo(s.target) / 40);
    this.target.y += n2 * 0.08 * hh * (s.pos.distanceTo(s.target) / 40);
    this.fov = s.fov ?? this.shot.fov ?? 45;
    this.roll = (s.roll ?? 0) + n1 * 0.004 * hh;
    if (this.shot.dynamic) {
      const L = this.ctx.layout;
      L.resolve(this.pos, 1.0);
      this.pos.y = Math.max(this.pos.y, L.groundY(this.pos.x, this.pos.z) + 0.5);
    }
  }

  apply(camera) {
    camera.position.copy(this.pos);
    camera.up.set(0, 1, 0);
    camera.lookAt(this.target);
    camera.rotateZ(this.roll);
    if (Math.abs(camera.fov - this.fov) > 0.01) { camera.fov = this.fov; camera.updateProjectionMatrix(); }
  }

  label() { return this.shot ? { title: this.shot.title, sub: this.shot.sub } : null; }

  // ------------------------------------------------------------ helpers
  districtOf(x, z) {
    const b = this.ctx.layout.blocks.find((bb) => x >= bb.x0 && x < bb.x1 && z >= bb.z0 && z < bb.z1);
    return b ? b.district : 'outskirts';
  }

  loc(x, z) { return this.ctx.layout.locationName(x, z); }

  // ------------------------------------------------------------ shots
  aerialFlyover() {
    const r = this.rand;
    const zc = r.pick([-260, -170, 130, 220, 330, -360]);
    const dir = r() < 0.7 ? 1 : -1;
    const a = V(dir > 0 ? -520 : 560, 0, zc + r.range(-30, 30));
    const b = V(dir > 0 ? 260 : -160, 0, zc + r.range(-60, 60));
    let maxH = 0;
    for (let k = 0; k <= 12; k++) {
      const p = a.clone().lerp(b, k / 12);
      maxH = Math.max(maxH, this.ctx.layout.heightAt(p.x, p.z, 60));
    }
    const alt = Math.max(170, maxH + 55);
    const look = V(dir * 420, -alt * 0.85, (HERO_TOWER.z - zc) * 0.25);
    return {
      title: dir > 0 ? 'Solana Bay' : 'Westgate Skyline', sub: 'Aerial · 11:42 PM', duration: 15, fov: 50, handheld: 0.15, los: false,
      sample: (u) => {
        const e = easeInOut(u);
        const pos = a.clone().lerp(b, e);
        pos.y = alt - e * 25;
        return { pos, target: pos.clone().add(look).add(V(0, e * 60, 0)), roll: Math.sin(u * Math.PI) * 0.03 * dir };
      },
    };
  }

  orbitHero(force) {
    const r = this.rand;
    const H = this.ctx.city.heroInfo;
    if (!H) return null;
    for (let k = 0; k < 8; k++) {
      const a0 = r() * Math.PI * 2;
      const sweep = (r() < 0.5 ? 1 : -1) * r.range(0.45, 0.7);
      const radius = r.range(210, 280);
      const y0 = r.range(110, 160), y1 = y0 + r.range(30, 70);
      const shot = {
        title: 'Solana Tower', sub: 'Downtown · 330 m', duration: 15, fov: 42, handheld: 0.2,
        sample: (u) => {
          const e = easeInOut(u);
          const a = a0 + sweep * e;
          const pos = V(H.x + Math.cos(a) * radius, y0 + (y1 - y0) * e, H.z + Math.sin(a) * radius);
          return { pos, target: V(H.x, H.crown * 0.62 + e * 40, H.z) };
        },
      };
      if (force || this.validate(shot)) return shot;
    }
    return null;
  }

  craneReveal() {
    const r = this.rand;
    for (let k = 0; k < 10; k++) {
      const i = r.int(-3, 3), j = r.int(-4, 4);
      const sx = r() < 0.5 ? -1 : 1, sz = r() < 0.5 ? -1 : 1;
      const X = i * P, Z = j * P;
      const start = V(X + sx * 12.6, 1.9, Z + sz * 12.6);
      const end = V(X + sx * 3, r.range(48, 75), Z + sz * 3);
      const H = this.ctx.city.heroInfo;
      const lookEnd = H && Math.hypot(H.x - X, H.z - Z) < 500 ? V(H.x, H.crown * 0.7, H.z) : V(X - sx * 300, 60, Z - sz * 300);
      const lookStart = V(X - sx * 2, 1.6, Z - sz * 2);
      const name = this.loc(X, Z);
      const shot = {
        title: name.district, sub: `${avenueName(i)} & ${streetName(j)}`, duration: 14, fov: 48, handheld: 0.35,
        sample: (u) => {
          const e = ease(u);
          const pos = start.clone();
          pos.y = start.y + (end.y - start.y) * e;
          const h = THREE.MathUtils.smoothstep(e, 0.18, 1);
          pos.x += (end.x - start.x) * h;
          pos.z += (end.z - start.z) * h;
          const t = lookStart.clone().lerp(lookEnd, THREE.MathUtils.smoothstep(u, 0.15, 0.95));
          return { pos, target: t };
        },
        los: false,
      };
      if (this.validate(shot)) return shot;
    }
    return null;
  }

  streetDolly() {
    const r = this.rand;
    for (let k = 0; k < 12; k++) {
      const i = r.int(-5, 3);
      const j = r.int(-5, 4);
      const d = this.districtOf(i * P + 50, j * P + 50);
      if (!['residential', 'commercial', 'downtown', 'condo', 'waterfront'].includes(d)) continue;
      const s = r() < 0.5 ? -1 : 1;
      const dir = r() < 0.5 ? 1 : -1;
      const x = i * P + s * 10.1;
      const z0 = j * P + (dir > 0 ? 24 : 76);
      const travel = r.range(18, 28) * dir;
      const lookY = r.range(14, 30);
      const name = this.loc(x, z0);
      const shot = {
        title: name.district, sub: avenueName(i), duration: 13, fov: 46, handheld: 0.8,
        sample: (u) => {
          const e = easeInOut(u);
          const pos = V(x, 1.75 + e * 0.6, z0 + travel * e);
          return { pos, target: V(i * P - s * 1.5, lookY, pos.z + dir * 320), roll: -s * 0.01 };
        },
        los: false,
      };
      if (this.validate(shot)) return shot;
    }
    return null;
  }

  carTrack() {
    const T = this.ctx.traffic;
    const r = this.rand;
    const car = T.pickCar(this.ctx.focus, (c) => c.state === 'drive' && c.v > 6 && c.type !== 'bus' && Math.abs(c.x) < 380 && Math.abs(c.z) < 480);
    if (!car) return null;
    const axis = car.axis, dir = car.dir, c0 = car.c;
    const side = r() < 0.5 ? 1 : -1;
    const right = axis === 'z' ? V(-dir, 0, 0) : V(0, 0, dir);
    const lat = side * 10.6;
    const height = r.range(4.8, 6.0);
    const loc = this.loc(car.x, car.z);
    let along = axis === 'z' ? car.z : car.x;
    return {
      title: loc.district, sub: loc.street, duration: 11, fov: 40, handheld: 0.5, dynamic: true,
      sample: (u, dt) => {
        const ca = axis === 'z' ? car.z : car.x;
        along = THREE.MathUtils.damp(along, ca - dir * 6, 2.5, dt || 0.016);
        const base = axis === 'z' ? V(c0, height, along) : V(along, height, c0);
        const pos = base.add(right.clone().multiplyScalar(lat));
        return { pos, target: V(car.x, 0.9, car.z) };
      },
    };
  }

  carChase() {
    const T = this.ctx.traffic;
    const car = T.pickCar(this.ctx.focus, (c) => c.state === 'drive' && c.v > 7 && Math.abs(c.x) < 380);
    if (!car) return null;
    const cam = V(car.x - Math.sin(car.yaw) * 10, 3.2, car.z - Math.cos(car.yaw) * 10);
    let yaw = car.yaw;
    const loc = this.loc(car.x, car.z);
    return {
      title: loc.district, sub: loc.street, duration: 11, fov: 52, handheld: 0.6, dynamic: true,
      sample: (u, dt) => {
        const d = dt || 0.016;
        let dy = car.yaw - yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        yaw += dy * (1 - Math.exp(-d * 2.2));
        const want = V(car.x - Math.sin(yaw) * 9.5, 3.0, car.z - Math.cos(yaw) * 9.5);
        cam.x = THREE.MathUtils.damp(cam.x, want.x, 4, d);
        cam.z = THREE.MathUtils.damp(cam.z, want.z, 4, d);
        cam.y = THREE.MathUtils.damp(cam.y, want.y, 4, d);
        return { pos: cam.clone(), target: V(car.x + Math.sin(yaw) * 8, 1.2, car.z + Math.cos(yaw) * 8), roll: -dy * 0.1 };
      },
    };
  }

  driveBy() {
    const r = this.rand;
    for (let k = 0; k < 10; k++) {
      const i = r.int(-4, 3), j = r.int(-5, 4);
      const s = r() < 0.5 ? -1 : 1;
      const x = i * P + s * 9.3;
      const z = j * P + r.pick([35, 65]);
      const dir = r() < 0.5 ? 1 : -1;
      const loc = this.loc(x, z);
      const shot = {
        title: loc.district, sub: avenueName(i), duration: 10, fov: 34, handheld: 0.3, los: false,
        sample: (u) => {
          const e = easeInOut(u);
          return { pos: V(x, 0.75 + e * 0.15, z - dir * e * 1.5), target: V(i * P - s * 3.5 + s * e * 2, 1.4, z + dir * 140) };
        },
      };
      if (this.validate(shot)) return shot;
    }
    return null;
  }

  intersection() {
    const r = this.rand;
    for (let k = 0; k < 10; k++) {
      const i = r.int(-2, 2), j = r.int(-3, 2);
      const sx = r() < 0.5 ? -1 : 1, sz = r() < 0.5 ? -1 : 1;
      const X = i * P, Z = j * P;
      const p0 = V(X + sx * 12.4, 3.2, Z + sz * 12.4);
      const tgt = V(X - sx * 18, 9, Z - sz * 18);
      const shot = {
        title: 'Downtown', sub: `${avenueName(i)} & ${streetName(j)}`, duration: 11, fov: 38, handheld: 0.25, los: false,
        sample: (u) => {
          const e = easeInOut(u);
          const pos = p0.clone().lerp(V(X + sx * 9.5, 2.6, Z + sz * 9.5), e * 0.5);
          return { pos, target: tgt.clone().add(V(0, e * 4, 0)) };
        },
      };
      if (this.validate(shot)) return shot;
    }
    return null;
  }

  oceanDrive() {
    const r = this.rand;
    const z0 = Math.round(r.range(-5.5, 4.5)) * P + r.range(22, 50);
    const dir = r() < 0.5 ? 1 : -1;
    return {
      title: 'South Shore', sub: 'Marina Drive', duration: 14, fov: 44, handheld: 0.7, los: false,
      sample: (u) => {
        const e = easeInOut(u);
        const pos = V(414.6, 2.2, z0 + dir * 22 * e);
        return { pos, target: V(372, 11 + e * 3, pos.z + dir * 46) };
      },
    };
  }

  pierView() {
    return {
      title: 'Solana Pier', sub: 'Looking back at the city', duration: 13, fov: 40, handheld: 0.35, los: false,
      sample: (u) => {
        const e = easeInOut(u);
        const pos = V(PIER.x1 - 70 - e * 25, 3.6, (PIER.z0 + PIER.z1) / 2 + 2.5);
        return { pos, target: V(150, 70 + e * 15, -40 + e * 30) };
      },
    };
  }

  wheelView() {
    return {
      title: 'Solana Beach', sub: 'The Pier Wheel', duration: 12, fov: 46, handheld: 0.4, los: false,
      sample: (u) => {
        const e = easeInOut(u);
        const pos = V(474 + e * 6, 1.5, 22 - e * 10);
        return { pos, target: V(WHEEL.x, WHEEL.hub * 0.8, WHEEL.z + 10) };
      },
    };
  }

  rooftop() {
    const r = this.rand;
    const L = this.ctx.layout;
    const H = this.ctx.city.heroInfo;
    const candidates = L.colliders.filter((c) => c.h > 22 && c.h < 55 && (c.x1 - c.x0) > 14 && (c.z1 - c.z0) > 14 && Math.hypot((c.x0 + c.x1) / 2 - H.x, (c.z0 + c.z1) / 2 - H.z) < 420 && Math.hypot((c.x0 + c.x1) / 2 - H.x, (c.z0 + c.z1) / 2 - H.z) > 160);
    for (let k = 0; k < 10 && candidates.length; k++) {
      const c = r.pick(candidates);
      const cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
      const base = Math.atan2(H.z - cz, H.x - cx);
      const sweep = r.range(0.35, 0.55) * (r() < 0.5 ? 1 : -1);
      const pos = V(cx, c.h + 2.4, cz);
      const shot = {
        title: this.loc(cx, cz).district, sub: 'Rooftops', duration: 13, fov: 50, handheld: 0.45,
        sample: (u) => {
          const e = easeInOut(u);
          const a = base - sweep / 2 + sweep * e;
          return { pos: pos.clone().add(V(Math.cos(a) * e * 2, 0, Math.sin(a) * e * 2)), target: V(cx + Math.cos(a) * 300, c.h + 60, cz + Math.sin(a) * 300) };
        },
        los: false,
      };
      if (this.validate(shot)) return shot;
    }
    return null;
  }

  heliFollow() {
    const A = this.ctx.ambient;
    const off = V(-28, 14, 22);
    return {
      title: 'Downtown', sub: 'Searchlight', duration: 12, fov: 48, handheld: 0.5, dynamic: true,
      sample: (u) => {
        const h = A.heli.position;
        const ang = -A.heli.rotation.y;
        const c = Math.cos(ang), s = Math.sin(ang);
        const pos = V(h.x + off.x * c - off.z * s, h.y + off.y - u * 6, h.z + off.x * s + off.z * c);
        const t = h.clone().lerp(A.searchTarget, 0.55 + u * 0.15);
        return { pos, target: t };
      },
    };
  }

  parkView() {
    const L = this.ctx.layout;
    const b = L.blocks.find((bb) => bb.district === 'park');
    if (!b) return null;
    const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
    const a0 = this.rand() * Math.PI * 2;
    return {
      title: 'Flores Park', sub: 'Old Town', duration: 12, fov: 44, handheld: 0.7, los: false,
      sample: (u) => {
        const e = easeInOut(u);
        const a = a0 + e * 0.5;
        return { pos: V(cx + Math.cos(a) * 17, 1.8, cz + Math.sin(a) * 17), target: V(cx - Math.cos(a) * 40, 6 + e * 6, cz - Math.sin(a) * 40) };
      },
    };
  }
}

void AVE_MIN; void AVE_MAX; void ST_MIN; void ST_MAX; void SHORE_X; void BRIDGE;
