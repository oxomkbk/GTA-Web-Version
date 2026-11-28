import * as THREE from 'three';
import { instanceHeroCar } from '../world/heroCar.js';
import { buildCar, buildWheel } from '../world/carModel.js';
import { createLitMaterial } from '../render/materials.js';
import { TYPES } from '../world/vehicles.js';

// The player's car: a hero coupe with arcade handling tuned for a wet city.
const SPEC = { L: 4.55, W: 1.94, gc: 0.2, wr: 0.35, belt: 0.84, roof: 1.22, trunk: 0.86, hood: 0.72, bumpF: 0.48, cabR: -1.05, cabF: 0.6, roofR: -0.5, roofF: 0.02, wb: 1.38, weight: 8 };

// Drivable catalogue: body spec + handling. Names come from the locale files.
export const VEHICLES = {
  gt: { spec: SPEC, hero: true, vmax: 54, acc: 10.5, grip: 7.5, nitro: true, paint: '#8f0d1c', price: 0, cls: 'sports' },
  vespera: { spec: { L: 4.62, W: 2.02, gc: 0.15, wr: 0.36, belt: 0.76, roof: 1.12, trunk: 0.8, hood: 0.64, bumpF: 0.42, cabR: -0.95, cabF: 0.45, roofR: -0.45, roofF: 0.0, wb: 1.42 }, vmax: 72, acc: 15, grip: 9, nitro: true, paint: '#e8a013', price: 12000, cls: 'super' },
  coupe: { spec: TYPES.coupe, vmax: 47, acc: 9, grip: 7, nitro: false, paint: '#22303f', price: 4500, cls: 'sports' },
  sedan: { spec: TYPES.sedan, vmax: 41, acc: 7.6, grip: 6.6, nitro: false, paint: '#6b7782', price: 2500, cls: 'sedan' },
  taxi: { spec: TYPES.taxi, vmax: 41, acc: 7.6, grip: 6.6, nitro: false, paint: '#e8b400', price: 0, cls: 'sedan' },
  suv: { spec: TYPES.suv, vmax: 39, acc: 7.2, grip: 6.2, nitro: false, paint: '#1f2a24', price: 5200, cls: 'suv' },
  van: { spec: TYPES.van, vmax: 32, acc: 5.6, grip: 5.6, nitro: false, paint: '#e6e4de', price: 0, cls: 'work' },
  pickup: { spec: TYPES.pickup, vmax: 36, acc: 6.6, grip: 5.8, nitro: false, paint: '#7c2a1c', price: 3800, cls: 'work' },
  bus: { spec: TYPES.bus, vmax: 24, acc: 3.2, grip: 5, nitro: false, paint: '#1d5c8f', price: 0, cls: 'transit' },
};

export const PAINTS = [
  { name: 'Rosso', color: '#8f0d1c' },
  { name: 'Midnight', color: '#0d1d3a' },
  { name: 'Pearl', color: '#e9e7e1' },
  { name: 'Emerald', color: '#0c4a33' },
  { name: 'Sunset', color: '#d0581a' },
];

const _v = new THREE.Vector3();

export class PlayerCar {
  constructor(app) {
    this.app = app;
    const L = app.lights;
    this.bodyMat = createLitMaterial(L, { color: PAINTS[0].color, roughness: 0.38, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.0 }, { wet: 0.2, key: 'playerbody' });
    this.headMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(7, 6.8, 6.2) });
    this.tailMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.08, 0.04) });
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    this.wheels = [];
    this.wheelGeo = buildWheel();
    this.cache = {};
    this.setVehicle('gt');
    // contact shadow
    const shMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ vec2 d = abs(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.55, 1.0, d.x)) * (1.0 - smoothstep(0.75, 1.0, d.y)); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.75 * a); }',
    });
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), shMat);
    sh.position.y = 0.03;
    sh.renderOrder = 1;
    this.shadowPlane = sh;
    sh.scale.set(this.spec.W + 0.6, 1, this.spec.L + 0.7);
    this.root.add(sh);
    this.root.traverse((o) => { o.frustumCulled = false; });
    app.scene.add(this.root);

    this.pos = new THREE.Vector3(404, 0, -170);
    this.vel = new THREE.Vector2();
    this.yaw = Math.PI;
    this.yawRate = 0;
    this.steer = 0;
    this.spin = 0;
    this.nitro = 1;
    this.boosting = false;
    this.drift = 0;
    this.driftScore = 0;
    this.driftCombo = 0;
    this.shake = 0;
    this.speed = 0;
    this.topSpeed = 0;
    this.pitch = 0;
    this.roll = 0;
    this.lights = [
      { pos: new THREE.Vector3(), dir: new THREE.Vector3(), color: [1, 0.95, 0.88], cos: 0.8, intensity: 2600, priority: 8 },
      { pos: new THREE.Vector3(), dir: null, color: [1, 0.05, 0.02], cos: -2, intensity: 8, priority: 4 },
    ];
    this.events = [];
    this.horn = 0;
    this.condition = 100;
    this.headOn = true;
    this.gear = 'N';
  }

  // swap the body, wheels and handling for another vehicle from the catalogue
  setVehicle(id, paint) {
    const V = VEHICLES[id] || VEHICLES.gt;
    this.vid = id;
    this.stats = V;
    this.spec = V.spec;
    this.body.clear();
    for (const w of this.wheels) this.root.remove(w.pivot);
    this.hero = null;
    if (V.hero && this.app.heroCar) return this.setHeroVehicle(id, V, paint);
    const model = this.cache[id] || (this.cache[id] = buildCar(V.spec));
    this.model = model;
    this.body.add(new THREE.Mesh(model.body, this.bodyMat));
    this.body.add(new THREE.Mesh(model.glass, this.app.mats.carGlass));
    this.body.add(new THREE.Mesh(model.dark, this.app.mats.carDark));
    this.body.add(new THREE.Mesh(model.head, this.headMat));
    this.body.add(new THREE.Mesh(model.tail, this.tailMat));
    if (model.cabin) this.body.add(new THREE.Mesh(model.cabin, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.1, 0.95) })));
    this.body.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
    const wr = V.spec.wr;
    this.wheels = model.wheels.map((w) => {
      const pivot = new THREE.Group();
      pivot.position.set(w.x, w.y, w.z);
      const m = new THREE.Mesh(this.wheelGeo, this.app.mats.carDark);
      m.scale.set(wr * 0.62, wr, wr);
      if (w.x < 0) m.rotation.y = Math.PI;
      pivot.add(m);
      this.root.add(pivot);
      return { pivot, mesh: m, front: w.front, left: w.x < 0 };
    });
    this.bodyMat.color.set(paint || V.paint);
    this.shadowPlane?.scale.set(V.spec.W + 0.6, 1, V.spec.L + 0.7);
    this.condition = 100;
    this.nitro = V.nitro ? 1 : 0;
    this.app.chase?.reset(); // a new car never inherits the old camera state
  }

  // the scanned/modelled hero car: real body, interior and wheel assemblies
  setHeroVehicle(id, V, paint) {
    const H = this.heroInst || (this.heroInst = instanceHeroCar(this.app.heroCar));
    this.hero = H;
    this.model = null;
    this.body.add(H.body);
    this.wheels = H.wheels.map((w) => { this.root.add(w.pivot); return { pivot: w.pivot, mesh: w.spin, front: w.front, left: false }; });
    for (const m of H.paint) m.color.set(paint || V.paint);
    this.shadowPlane?.scale.set(V.spec.W + 0.5, 1, V.spec.L + 0.6);
    this.condition = 100;
    this.nitro = V.nitro ? 1 : 0;
    this.app.chase?.reset();
  }

  get name() { return this.vid; }

  setPaint(i) { this.bodyMat.color.set(PAINTS[i % PAINTS.length].color); if (this.hero) for (const m of this.hero.paint) m.color.set(PAINTS[i % PAINTS.length].color); }

  place(x, z, yaw) {
    this.pos.set(x, this.app.layout.groundY(x, z), z);
    this.yaw = yaw;
    this.vel.set(0, 0);
    this.yawRate = 0;
  }

  get forward() { return _v.set(Math.sin(this.yaw), 0, Math.cos(this.yaw)); }

  update(dt, input, active) {
    const layout = this.app.layout;
    const a = active ? input.axis() : { f: 0, r: 0, boost: false };
    const hand = active && input.act('handbrake');
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let vLong = this.vel.x * fx + this.vel.y * fz;
    let vLat = this.vel.x * rx + this.vel.y * rz;
    const wet = this.app.atmo.wetness;

    // ---- engine, brakes, nitro
    this.boosting = active && a.boost && this.nitro > 0.02 && a.f > 0;
    const S = this.stats;
    const dmg = this.condition < 25 ? 0.55 : 1;
    const dead = this.condition <= 0;
    this.boosting = this.boosting && S.nitro;
    const vmax = (this.boosting ? S.vmax * 1.37 : S.vmax) * dmg;
    let acc = 0;
    if (a.f > 0 && !dead) acc = (this.boosting ? S.acc * 1.6 : S.acc) * dmg * a.f * Math.max(0, 1 - vLong / vmax) + (vLong < 0 ? 14 : 0);
    else if (a.f < 0) acc = vLong > 0.5 ? 24 * a.f : 7 * a.f * Math.max(0, 1 + vLong / 14);
    if (this.boosting) this.nitro = Math.max(0, this.nitro - dt * 0.22);
    else this.nitro = Math.min(1, this.nitro + dt * (0.035 + Math.abs(this.drift) * 0.05));
    acc -= vLong * Math.abs(vLong) * 0.0028 + vLong * 0.08;
    if (hand) acc -= Math.sign(vLong) * 6;
    vLong += acc * dt;

    // ---- steering: speed-sensitive, self-centring
    const steerTarget = a.r * -1;
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * (Math.abs(steerTarget) > Math.abs(this.steer) ? 6 : 9));
    const maxSteer = 0.62 / (1 + Math.abs(vLong) / 20);
    const wantYawRate = (vLong / 2.6) * Math.tan(this.steer * maxSteer) * (hand ? 1.55 : 1);
    const yawResp = hand ? 5 : 9;
    this.yawRate += (wantYawRate - this.yawRate) * Math.min(1, dt * yawResp);
    this.yaw += this.yawRate * dt;
    // keep heading bounded so every consumer can compare angles safely
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2; else if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;

    // ---- lateral grip (lower on wet asphalt, handbrake lets the rear slide)
    // packed snow and ice: much less grip (and the handbrake slides further)
    const snow = this.app.atmo?.snow ?? 0;
    const grip = (hand ? 1.1 : this.stats.grip - wet * 2.2) * (1 - snow * 0.45);
    // velocity is rebuilt in the old heading while the body has already
    // rotated: the mismatch is slip, which grip then bleeds off
    vLat *= Math.exp(-grip * dt);
    this.vel.set(fx * vLong + rx * vLat, fz * vLong + rz * vLat);
    const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw), nrx = Math.cos(this.yaw), nrz = -Math.sin(this.yaw);
    vLat = this.vel.x * nrx + this.vel.y * nrz;
    vLong = this.vel.x * nfx + this.vel.y * nfz;
    this.vLong = vLong;
    this.drift = Math.abs(vLat) > 2.2 && Math.abs(vLong) > 8 ? vLat : 0;

    // ---- integrate & collide
    const prev = this.pos.clone();
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.y * dt;
    let hit = 0;
    const ext = Math.max(1.45, this.spec.L / 2 - 1.0);
    for (const off of [ext, -ext, 0]) {
      const px = this.pos.x + nfx * off, pz = this.pos.z + nfz * off;
      const p = new THREE.Vector3(px, this.pos.y + 0.5, pz);
      const before = p.clone();
      layout.resolve(p, 1.05);
      const dx = p.x - before.x, dz = p.z - before.z;
      if (dx || dz) {
        this.pos.x += dx; this.pos.z += dz;
        const n = new THREE.Vector2(dx, dz).normalize();
        const vn = this.vel.dot(n);
        if (vn < 0) {
          this.vel.addScaledVector(n, -vn * 1.35);
          this.vel.multiplyScalar(0.82);
          hit = Math.max(hit, -vn);
        }
      }
    }
    // traffic
    for (const c of this.app.traffic.cars) {
      if (!c.active) continue;
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 36) continue;
      // two-circle approximation for both bodies
      for (const o1 of [1.2, -1.2]) for (const o2 of [c.len * 0.3, -c.len * 0.3]) {
        const ax = this.pos.x + nfx * o1, az = this.pos.z + nfz * o1;
        const bx = c.x + Math.sin(c.yaw) * o2, bz = c.z + Math.cos(c.yaw) * o2;
        const ex = ax - bx, ez = az - bz;
        const d = Math.hypot(ex, ez);
        if (d < 2.0 && d > 1e-3) {
          const nx = ex / d, nz = ez / d;
          this.pos.x += nx * (2.0 - d); this.pos.z += nz * (2.0 - d);
          const cvx = Math.sin(c.yaw) * c.v, cvz = Math.cos(c.yaw) * c.v;
          const rel = (this.vel.x - cvx) * nx + (this.vel.y - cvz) * nz;
          if (rel < 0) {
            this.vel.x -= rel * 1.3 * nx; this.vel.y -= rel * 1.3 * nz;
            hit = Math.max(hit, -rel);
            c.v *= 0.3; c.acc = -9;
            c.bumped = this.app.time;
          }
        }
      }
    }
    // pedestrians leap out of the way
    for (const p of this.app.peds.peds) {
      if (!p.active) continue;
      const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 4.5 && this.speed > 2) {
        const s = (4.5 - d) * 0.35;
        p.x += (dx / (d + 1e-3)) * s; p.z += (dz / (d + 1e-3)) * s;
        p.startled = this.app.time;
      }
    }
    if (hit > 2) {
      this.condition = Math.max(0, this.condition - hit * 1.1);
      this.shake = Math.min(1, this.shake + hit * 0.06);
      this.events.push({ type: 'impact', strength: hit, x: this.pos.x, z: this.pos.z });
    }
    // ground following (curbs, promenade, sand)
    const gy = layout.groundY(this.pos.x, this.pos.z);
    const step = gy - this.pos.y;
    this.pos.y += step * Math.min(1, dt * 14);
    if (Math.abs(step) > 0.08 && this.speed > 4) this.pitch += step * 0.15;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -780, 488);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, -780, 780);
    if (this.pos.x > 486) { this.vel.x = Math.min(0, this.vel.x); }

    this.speed = this.vel.length();
    this.topSpeed = Math.max(this.topSpeed, this.speed);
    this.spin += (vLong / this.spec.wr) * dt;
    const kmh = Math.abs(vLong) * 3.6;
    this.gear = vLong < -0.5 ? 'R' : kmh < 1.5 ? 'N' : String(Math.min(6, 1 + Math.floor(kmh / (this.stats.vmax * 3.6 / 6.2))));
    // body dynamics: squat under throttle, dive under braking, roll in corners
    this.pitch = THREE.MathUtils.damp(this.pitch, THREE.MathUtils.clamp(-acc * 0.0045, -0.05, 0.05), 6, dt);
    this.roll = THREE.MathUtils.damp(this.roll, THREE.MathUtils.clamp(-this.yawRate * vLong * 0.0018, -0.06, 0.06), 6, dt);
    this.shake = Math.max(0, this.shake - dt * 1.8);

    // ---- drift scoring
    if (this.drift && this.speed > 10) {
      this.driftCombo += Math.abs(this.drift) * this.speed * dt * 0.8;
      this.driftTimer = 0.8;
    } else if (this.driftCombo > 0) {
      this.driftTimer -= dt;
      if (this.driftTimer <= 0) {
        if (this.driftCombo > 40) this.events.push({ type: 'drift', score: Math.round(this.driftCombo) });
        this.driftScore += Math.round(this.driftCombo);
        this.driftCombo = 0;
      }
    }
    this.braking = a.f < 0 && vLong > 0.5;
    this.reversing = vLong < -0.5;
    this.acc = acc;
    this.vLong = vLong;
    void prev;
  }

  render(dt, time, glows) {
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.yaw, 0);
    this.body.rotation.set(this.pitch, 0, this.roll, 'YXZ');
    for (const w of this.wheels) {
      w.pivot.rotation.y = w.front ? this.steer * 0.5 : 0;
      w.mesh.rotation.x = w.left ? -this.spin : this.spin;
    }
    this.tailMat.color.setRGB(this.braking ? 8 : 2.2, (this.braking ? 8 : 2.2) * 0.04, 0.03);
    if (this.hero) {
      if (this.hero.steerSpin) this.hero.steerSpin.rotation.z = -this.steer * 2.2;
      for (const m of this.hero.tail) { m.emissive?.setRGB(1, 0.03, 0.02); m.emissiveIntensity = this.braking ? 9 : 1.6; }
      for (const m of this.hero.head) { m.emissive?.setRGB(1, 0.97, 0.9); m.emissiveIntensity = this.headOn ? 6 : 0.0; }
    }
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const hl = this.spec.L / 2;
    const ho = this.headOn ? 1 : 0;
    const p = this.pos;
    for (const s of [-1, 1]) {
      if (ho) glows.add(p.x + fx * (hl + 0.05) + rx * s * 0.62, p.y + 0.62, p.z + fz * (hl + 0.05) + rz * s * 0.62, 1.1, 1.05, 0.95, 0.45, 0);
      const tk = this.braking ? 2.6 : 0.9;
      glows.add(p.x - fx * (hl + 0.03) + rx * s * 0.72, p.y + 0.7, p.z - fz * (hl + 0.03) + rz * s * 0.72, tk, 0.03, 0.02, 0.4, 0);
      if (this.reversing) glows.add(p.x - fx * (hl + 0.03) + rx * s * 0.4, p.y + 0.6, p.z - fz * (hl + 0.03) + rz * s * 0.4, 1.4, 1.4, 1.4, 0.3, 0);
      if (this.boosting) {
        const fl = 0.7 + 0.3 * Math.sin(time * 60 + s);
        glows.add(p.x - fx * (hl + 0.3 + fl * 0.3) + rx * s * 0.35, p.y + 0.32, p.z - fz * (hl + 0.3 + fl * 0.3) + rz * s * 0.35, 0.6 * fl, 1.2 * fl, 3.5 * fl, 0.5 + fl * 0.3, 0);
      }
      if (this.speed > 6) {
        const k = Math.min(0.35, this.speed / 120) + Math.abs(this.drift) * 0.03;
        glows.add(p.x - fx * (hl + 0.8) + rx * s * 0.8, p.y + 0.3, p.z - fz * (hl + 0.8) + rz * s * 0.8, k, k * 0.6, k * 0.55, 2.2, 0);
      }
    }
    const L0 = this.lights[0];
    L0.pos.set(p.x + fx * (hl + 0.2), p.y + 0.7, p.z + fz * (hl + 0.2));
    L0.dir.set(fx, -0.1, fz).normalize();
    L0.intensity = this.headOn ? 2600 : 0;
    this.headMat.color.setRGB(this.headOn ? 7 : 0.05, this.headOn ? 6.8 : 0.05, this.headOn ? 6.2 : 0.05);
    // a damaged engine smokes
    if (this.condition < 40) {
      const k = (40 - this.condition) / 40;
      for (let i = 0; i < 3; i++) {
        const ph = (time * 0.8 + i / 3) % 1;
        glows.add(p.x + fx * (hl - 0.6), p.y + 1.0 + ph * 2.2, p.z + fz * (hl - 0.6), 0.06 * k * (1 - ph), 0.06 * k * (1 - ph), 0.065 * k * (1 - ph), 1.2 + ph * 2, 0);
      }
    }
    const L1 = this.lights[1];
    L1.pos.set(p.x - fx * (hl + 0.5), p.y + 0.7, p.z - fz * (hl + 0.5));
    L1.intensity = this.braking ? 22 : 7;
  }
}

// Driving camera. One owner of the camera while you drive, four views:
//   0 chase      — behind the car on its heading, spring-followed
//   1 far chase  — the same rig, wider and higher
//   2 cockpit    — driver's eye inside the cabin (dashboard drawn by the
//                  first-person viewmodel pass)
//   3 cinematic  — roadside "TV" cameras that leapfrog ahead of the car
// Heading is always the car's own yaw (wrapped), nudged a little toward the
// direction of travel in slides — never a raw lerp between angles, which is
// what used to flip the view at ±180°. Mouse look is an offset that
// re-centres by itself as soon as you stop moving the mouse, so it can never
// leave the camera pointing away from the road.
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const A_RATE = (v, carRate) => (carRate ?? v);

export class ChaseCam {
  constructor(camera, layout, input) {
    this.camera = camera;
    this.layout = layout;
    this.input = input;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.yaw = 0;
    this.yawVel = 0;
    this.height = 2;
    this.orbit = 0;
    this.orbitPitch = 0;
    this.lookIdle = 9;
    this.view = 0;
    this.init = false;
    this.cine = null;
    this._v = new THREE.Vector3(); this._f = new THREE.Vector3(); this._w = new THREE.Vector3();
  }

  static get VIEWS() { return 4; }
  cycle() { this.view = (this.view + 1) % ChaseCam.VIEWS; this.cine = null; this.orbit = 0; this.orbitPitch = 0; }
  reset() { this.init = false; this.orbit = 0; this.orbitPitch = 0; this.yawVel = 0; this.cine = null; }

  update(dt, car, time) {
    // free look (mouse / right stick): an offset that springs back to centre
    const lookIn = this.input.consumeLook();
    const moved = Math.abs(lookIn.x) + Math.abs(lookIn.y) > 0.5;
    if (moved && (this.input.lookPointer != null || document.pointerLockElement === this.input.dom)) {
      this.orbit = THREE.MathUtils.clamp(this.orbit - lookIn.x * 0.004, -2.6, 2.6);
      this.orbitPitch = THREE.MathUtils.clamp(this.orbitPitch + lookIn.y * 0.003, -0.25, 0.8);
      this.lookIdle = 0;
    } else this.lookIdle += dt;
    const back = this.lookIdle > 0.9 || car.speed > 12 && this.lookIdle > 0.4 ? 3.5 : 0;
    this.orbit = THREE.MathUtils.damp(this.orbit, 0, back, dt);
    this.orbitPitch = THREE.MathUtils.damp(this.orbitPitch, 0, back, dt);

    const sp = car.speed, vLong = car.vLong ?? sp;
    // heading target: car yaw (+ small slide look-in when travelling forward)
    let target = car.yaw;
    if (vLong > 5) {
      const travel = Math.atan2(car.vel.x, car.vel.y);
      target += THREE.MathUtils.clamp(wrap(travel - car.yaw), -0.45, 0.45) * 0.5;
    }
    if (!this.init) { this.yaw = target; this.yawVel = 0; }
    // critically damped angular spring; stiffer at speed so it never lags far
    const w = 7 + Math.min(9, sp * 0.3);
    const err = wrap(target - this.yaw);
    this.yawVel += (err * w * w - this.yawVel * 2 * w) * dt;
    this.yaw = wrap(this.yaw + this.yawVel * dt);
    // never trail the car by more than ~25°, whatever happens (spins, hits)
    const lag = wrap(target - this.yaw);
    if (Math.abs(lag) > 0.44) { this.yaw = wrap(target - Math.sign(lag) * 0.44); this.yawVel = A_RATE(this.yawVel, car.yawRate); }
    if (this.view === 2) return this.cockpit(dt, car, time);
    if (this.view === 3) return this.cinematic(dt, car, time);

    const far = this.view === 1;
    const ang = this.yaw + this.orbit;
    const dist = (far ? 9.5 : 6.2) + Math.min(2.2, sp * 0.04) - (vLong < -1 ? 0.6 : 0);
    const hTarget = (far ? 3.4 : 2.05) + this.orbitPitch * 4;
    this.height = this.init ? THREE.MathUtils.damp(this.height, hTarget, 6, dt) : hTarget;
    const focus = this._f.set(car.pos.x, car.pos.y + 1.1, car.pos.z);
    const want = this._w.set(car.pos.x - Math.sin(ang) * dist, car.pos.y + this.height, car.pos.z - Math.cos(ang) * dist);
    // spring arm: pull in rather than pass through buildings; stay above road
    const t = this.layout.segmentBlocked(focus, want);
    if (t < 1) want.lerpVectors(focus, want, Math.max(0.22, t - 0.06));
    want.y = Math.max(want.y, this.layout.groundY(want.x, want.z) + 0.6);
    if (!this.init) this.pos.copy(want);
    // the arm is rigid around the car (no lateral lag): smoothing lives in
    // the heading spring above; only a short vertical/positional ease here
    this.pos.lerp(want, 1 - Math.exp(-dt * 18));
    const ahead = 3 + Math.min(12, Math.max(0, vLong) * 0.22);
    const lk = this._v.set(car.pos.x + Math.sin(ang) * ahead, car.pos.y + 1.0 + this.orbitPitch * 1.5, car.pos.z + Math.cos(ang) * ahead);
    if (!this.init) this.look.copy(lk); else this.look.lerp(lk, 1 - Math.exp(-dt * 20));
    this.init = true;
    this.apply(dt, car, time, 58 + Math.min(14, sp * 0.2) + (car.boosting ? 8 : 0), true);
  }

  // driver's eye: rigidly attached to the cabin, small head motion only
  cockpit(dt, car, time) {
    const S = car.spec;
    const c = Math.cos(car.yaw), s = Math.sin(car.yaw);
    let side = -0.36 * S.W / 2.0, fwd = (S.cabF ?? 0.4) - 0.35, up = (S.belt ?? 0.8) + 0.66;
    // real interior: sit at the modelled driver's seat (car-local x = right)
    if (car.hero) { side = car.hero.eye.x; fwd = car.hero.eye.z; up = car.hero.eye.y; }
    // local (right, up, forward) -> world; right = (cos, 0, -sin)
    this.pos.set(car.pos.x + c * side + s * fwd, car.pos.y + up, car.pos.z - s * side + c * fwd);
    const ang = car.yaw + this.orbit;
    this.look.set(this.pos.x + Math.sin(ang) * 20, this.pos.y - 0.9 + this.orbitPitch * 6, this.pos.z + Math.cos(ang) * 20);
    this.init = true;
    this.apply(dt, car, time, 68, false);
  }

  // roadside cameras: place one ahead along the road, hold until the car has
  // passed and moved away, then cut to the next — like a race broadcast
  cinematic(dt, car, time) {
    const C = this.cine;
    const d = C ? Math.hypot(car.pos.x - C.x, car.pos.z - C.z) : Infinity;
    const behind = C ? ((car.pos.x - C.x) * Math.sin(car.yaw) + (car.pos.z - C.z) * Math.cos(car.yaw)) > 0 : true;
    if (!C || (behind && d > 22) || d > 90) {
      const lead = 26 + car.speed * 1.2;
      const side = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 4);
      const x = car.pos.x + Math.sin(car.yaw) * lead + Math.cos(car.yaw) * side;
      const z = car.pos.z + Math.cos(car.yaw) * lead - Math.sin(car.yaw) * side;
      this.cine = { x, z, y: this.layout.groundY(x, z) + 0.9 + Math.random() * 2.2 };
      this.pos.set(this.cine.x, this.cine.y, this.cine.z);
      this.look.set(car.pos.x, car.pos.y + 0.8, car.pos.z);
    }
    this.look.lerp(this._v.set(car.pos.x, car.pos.y + 0.8, car.pos.z), 1 - Math.exp(-dt * 8));
    this.init = true;
    this.apply(dt, car, time, 40, false);
  }

  apply(dt, car, time, fov, shake) {
    const sh = shake ? car.shake * car.shake : 0;
    const n = (f) => Math.sin(time * f) * Math.sin(time * f * 1.7 + 1.3);
    this.camera.position.copy(this.pos);
    if (sh > 0) this.camera.position.add(this._v.set(n(37) * sh * 0.3, n(41) * sh * 0.25, n(29) * sh * 0.3));
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, fov, 4, dt);
    this.camera.updateProjectionMatrix();
  }
}
