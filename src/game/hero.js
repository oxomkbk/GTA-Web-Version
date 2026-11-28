import * as THREE from 'three';
import { Character } from './character.js';

// ----------------------------------------------------------------------------
// The playable protagonist on foot: camera-relative movement with inertia,
// walk / run / sprint, jumping with gravity, coyote time and landing, building
// collision, and walkable platforms (pier deck, rooftop observation deck).
// ----------------------------------------------------------------------------

export class Hero {
  constructor(app) {
    this.app = app;
    this.char = new Character(app.lights, { skin: '#d6a07c', top: '#e9e4dc', top2: '#2b3a52', bottom: '#1f2530', shoes: '#f1efe9', hair: '#2a1a10', jacket: true, sole: '#e8e2d6', iris: '#3b2a1c', seed: 11 });
    app.scene.add(this.char.root);
    this.pos = new THREE.Vector3(404, 0.25, -150);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.grounded = true;
    this.coyote = 0;
    this.jumpBuf = 0;
    this.platforms = []; // {x0,x1,z0,z1,y}
    this.visible = true;
    this.speed = 0;
    this.stepDist = 0;
    this.events = [];
    this.wave = 0;
    this.hp = 100;
    this.stamina = 1;
    this.crouch = false;
    this.walkMode = false;
    this.aiming = false;
    this.lastHit = -99;
    // soft contact shadow under the feet
    const sm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float r = length(vUv-0.5)*2.0; gl_FragColor = vec4(0.0,0.0,0.0, 0.5*(1.0-smoothstep(0.1,1.0,r))); }',
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0).rotateX(-Math.PI / 2), sm);
    this.shadow.renderOrder = 1;
    app.scene.add(this.shadow);
  }

  place(x, z, yaw = 0, y) {
    this.pos.set(x, y ?? this.groundAt(x, z, 999), z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
  }

  groundAt(x, z, fromY) {
    let g = this.app.layout.groundY(x, z);
    for (const p of this.platforms) {
      if (x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) {
        const y = p.ramp ? p.y0 + (x - p.x0) / (p.x1 - p.x0) * (p.y1 - p.y0) : p.y;
        if (fromY >= y - 0.6) g = Math.max(g, y);
      }
    }
    return g;
  }

  update(dt, input, camYaw, active) {
    const a = active ? input.axis() : { f: 0, r: 0, boost: false };
    const wantRun = active && a.boost && this.stamina > 0.05 && !this.crouch;
    if (wantRun && (Math.abs(a.f) + Math.abs(a.r)) > 0.1) this.stamina = Math.max(0, this.stamina - dt * 0.12);
    else this.stamina = Math.min(1, this.stamina + dt * 0.2);
    // camera-relative wish direction
    const fx = -Math.sin(camYaw), fz = -Math.cos(camYaw);
    const rx = -fz, rz = fx;
    let wx = fx * a.f + rx * a.r, wz = fz * a.f + rz * a.r;
    const wl = Math.hypot(wx, wz);
    if (wl > 1) { wx /= wl; wz /= wl; }
    const top = this.aiming ? 2.0 : this.crouch ? 1.5 : wantRun ? 6.6 : this.walkMode ? 1.6 : 3.3;
    const accel = this.grounded ? 14 : 3.5;
    this.vel.x = THREE.MathUtils.damp(this.vel.x, wx * top, accel * 0.6, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, wz * top, accel * 0.6, dt);
    // a scripted walk (walking up to a car door) drives the legs directly
    // ...but only while a vehicle sequence owns the body; a stale request is dropped
    if (this.autoMove && !this.app.vehicleEntry?.busy) this.autoMove = null;
    if (this.autoMove) { this.vel.x = this.autoMove.x; this.vel.z = this.autoMove.z; }
    // jump with buffer + coyote time
    if (active && input.act('jump') && !this.aiming) { if (this.crouch) this.crouch = false; }
    if (active && input.act('jump') && !this.crouch && !this.aiming) this.jumpBuf = 0.15; else this.jumpBuf -= dt;
    this.coyote = this.grounded ? 0.12 : this.coyote - dt;
    if (this.jumpBuf > 0 && this.coyote > 0) {
      this.vel.y = 4.6;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuf = 0;
      this.events.push({ type: 'jump' });
    }
    this.vel.y -= 14 * dt;
    const prevYaw = this.yaw;
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (this.aiming) {
      // face where the camera looks and strafe
      const target = camYaw + Math.PI;
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 16);
    } else if (hs > 0.15) {
      const target = Math.atan2(this.vel.x, this.vel.z);
      let d = target - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      // a scripted walk turns at a natural rate (the first-person view rides along)
      const step = d * Math.min(1, dt * 10);
      this.yaw += this.lockLook ? THREE.MathUtils.clamp(step, -3.2 * dt, 3.2 * dt) : step;
    }
    // integrate & collide
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vel.y * dt;
    const p = new THREE.Vector3(this.pos.x, this.pos.y + 0.9, this.pos.z);
    this.app.layout.resolve(p, 0.35);
    this.pos.x = p.x; this.pos.z = p.z;
    // cars: moving traffic, the parked fleet and the player's own car
    const bodies = this.app.traffic.cars;
    for (const c of bodies) {
      if (!c.active) continue;
      const dx = this.pos.x - c.x, dz = this.pos.z - c.z;
      if (dx * dx + dz * dz > 16) continue;
      // car-local box test
      const s = Math.sin(c.yaw), co = Math.cos(c.yaw);
      const lx = dx * co - dz * s, lz = dx * s + dz * co;
      const hw = 1.25, hl = c.len / 2 + 0.3;
      if (Math.abs(lx) < hw && Math.abs(lz) < hl && this.pos.y < 1.6) {
        const px = hw - Math.abs(lx), pz = hl - Math.abs(lz);
        let nlx = lx, nlz = lz;
        if (px < pz) nlx = Math.sign(lx) * hw; else nlz = Math.sign(lz) * hl;
        this.pos.x = c.x + nlx * co + nlz * s;
        this.pos.z = c.z - nlx * s + nlz * co;
      }
    }
    const pc = this.app.player;
    if (pc && this.app.mode !== 'play' && !this.ghost) {
      const dx = this.pos.x - pc.pos.x, dz = this.pos.z - pc.pos.z;
      const s = Math.sin(pc.yaw), co = Math.cos(pc.yaw);
      const lx = dx * co - dz * s, lz = dx * s + dz * co;
      if (Math.abs(lx) < 1.3 && Math.abs(lz) < 2.6) {
        if (1.3 - Math.abs(lx) < 2.6 - Math.abs(lz)) { const nlx = Math.sign(lx) * 1.3; this.pos.x = pc.pos.x + nlx * co + lz * s; this.pos.z = pc.pos.z - nlx * s + lz * co; }
        else { const nlz = Math.sign(lz) * 2.6; this.pos.x = pc.pos.x + lx * co + nlz * s; this.pos.z = pc.pos.z - lx * s + nlz * co; }
      }
    }
    // water: walk into the sea only up to the knees
    // world bounds: Solana Bay's, unless the current location sets its own
    const B = this.app.layout.bounds;
    if (!B && this.pos.x > 488 && !this.onPier()) this.pos.x = 488;
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, B ? B.x0 : -760, B ? B.x1 : 640);
    this.pos.z = THREE.MathUtils.clamp(this.pos.z, B ? B.z0 : -760, B ? B.z1 : 760);
    const g = this.groundAt(this.pos.x, this.pos.z, this.pos.y);
    if (this.pos.y <= g) {
      if (!this.grounded && this.vel.y < -4) { this.char.landed(Math.min(1, -this.vel.y / 12)); this.events.push({ type: 'land', v: -this.vel.y }); }
      this.pos.y = THREE.MathUtils.damp(this.pos.y, g, 30, dt);
      if (this.pos.y < g) this.pos.y = Math.max(this.pos.y, g - 0.02);
      this.vel.y = Math.max(0, this.vel.y);
      this.grounded = true;
    } else if (this.pos.y > g + 0.05) this.grounded = false;
    else this.grounded = true;
    if (this.grounded && this.pos.y < g + 0.3 && this.pos.y > g) this.pos.y = THREE.MathUtils.damp(this.pos.y, g, 20, dt);
    this.speed = hs;
    if (this.grounded && hs > 0.5) {
      this.stepDist += hs * dt;
      const stride = hs > 4 ? 1.2 : 0.75;
      if (this.stepDist > stride) { this.stepDist = 0; this.events.push({ type: 'step', run: hs > 4 }); }
    }
    const yawRate = (this.yaw - prevYaw) / Math.max(dt, 1e-4);
    this.wave = Math.max(0, this.wave - dt);
    let rel = camYaw + Math.PI - this.yaw;
    rel = Math.atan2(Math.sin(rel), Math.cos(rel));
    this.char.lookYaw = Math.abs(rel) < 1.7 ? rel : 0;
    this.char.lookPitch = -(this.app.heroCam.pitch - 0.18) * 0.6;
    this.char.crouch = this.crouch;
    this.char.animate(dt, this.aiming ? Math.min(hs, 1.4) : hs, this.grounded, this.vel.y, this.aiming ? 0 : yawRate, this.wave > 0 ? 1 : 0);
    if (this.hp < 100 && this.app.time - this.lastHit > 6) this.hp = Math.min(100, this.hp + dt * 9);
    this.char.root.position.copy(this.pos);
    this.char.root.rotation.y = this.yaw;
    this.char.root.visible = this.visible && !this.fpHidden;
    this.shadow.visible = this.visible;
    this.shadow.position.set(this.pos.x, g + 0.02, this.pos.z);
    const hgt = Math.max(0, this.pos.y - g);
    this.shadow.scale.setScalar(1 + hgt * 0.4);
    this.shadow.material.opacity = 1;
  }

  onPier() {
    const P = this.app.pier;
    return P && this.pos.x > P.x0 - 2 && this.pos.x < P.x1 && this.pos.z > P.z0 && this.pos.z < P.z1;
  }
}

// Third-person camera: shoulder offset, mouse/drag orbit, auto-follow when
// moving, collision-aware spring arm and speed-based framing.
export class HeroCam {
  constructor(camera, input, layout) {
    this.camera = camera;
    this.input = input;
    this.layout = layout;
    this.yaw = 0;
    this.pitch = 0.18;
    this.dist = 4.2;
    this.cur = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.init = false;
    this.sens = 1;
    this.shoulder = 0.45;
    this.smooth = 1;      // 1 = default spring; higher = softer
    this.fovBase = 55;
    this.firstPerson = false;
    this.distTarget = 4.2;
  }

  reset(hero) {
    this.yaw = hero.yaw + Math.PI;
    this.init = false;
  }

  update(dt, hero) {
    if (this.firstPerson) return this.updateFirstPerson(dt, hero);
    hero.fpHidden = false;
    const l = this.input.consumeLook();
    const locked = document.pointerLockElement === this.input.dom || this.input.lookPointer != null;
    if (locked) {
      this.yaw -= l.x * 0.0026 * this.sens;
      this.pitch = THREE.MathUtils.clamp(this.pitch + l.y * 0.0022 * this.sens, -0.55, 1.2);
      this.idle = 0;
    } else {
      this.idle = (this.idle || 0) + dt;
    }
    // gently swing behind the hero while moving and the player is not steering
    if (hero.speed > 1.2 && this.idle > 1.2) {
      let d = (hero.yaw + Math.PI) - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.yaw += d * Math.min(1, dt * 1.2);
    }
    const w = this.input.consumeWheel();
    this.distTarget = THREE.MathUtils.clamp(this.distTarget + w * 0.004, 1.8, 12);
    this.dist = THREE.MathUtils.damp(this.dist, this.distTarget, 8, dt);
    const run = THREE.MathUtils.clamp((hero.speed - 3.6) / 3, 0, 1);
    this.aimK = THREE.MathUtils.damp(this.aimK || 0, hero.aiming ? 1 : 0, 10, dt);
    const ak = this.aimK;
    const dist = THREE.MathUtils.lerp(this.dist + run * 0.8, 1.9, ak) - (hero.crouch ? 0.4 : 0);
    const head = new THREE.Vector3(hero.pos.x, hero.pos.y + 1.55 - (hero.crouch ? 0.38 : 0), hero.pos.z);
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    const right = new THREE.Vector3(cosY, 0, -sinY);
    const offset = new THREE.Vector3(sinY * Math.cos(this.pitch), Math.sin(this.pitch), cosY * Math.cos(this.pitch)).multiplyScalar(dist);
    const pivot = head.clone().addScaledVector(right, THREE.MathUtils.lerp(this.shoulder, 0.62, ak));
    const want = pivot.clone().add(offset);
    const t = this.layout.segmentBlocked(pivot, want);
    if (t < 1) want.lerpVectors(pivot, want, Math.max(0.15, t - 0.05));
    want.y = Math.max(want.y, this.layout.groundY(want.x, want.z) + 0.3);
    if (!this.init) { this.cur.copy(want); this.look.copy(pivot); this.init = true; }
    this.cur.lerp(want, 1 - Math.exp(-dt * 14 / this.smooth));
    const lookAt = pivot.clone().addScaledVector(offset, THREE.MathUtils.lerp(-0.6, -8, ak)).add(new THREE.Vector3(0, -0.15 * (1 - ak), 0));
    this.look.lerp(lookAt, ak > 0.05 ? 1 : 1 - Math.exp(-dt * 16 / this.smooth));
    this.camera.position.copy(this.cur);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.look);
    const fov = this.fovBase + run * 7 - ak * 14;
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, fov, ak > 0.05 ? 10 : 4, dt);
    this.camera.updateProjectionMatrix();
  }

  // First-person view from the protagonist's eyes. Mouse look with separate
  // horizontal / vertical sensitivity and optional smoothing; eye height
  // follows stance (stand / crouch) and is spring-filtered so kerbs, steps
  // and landings move the view like legs absorbing them rather than snapping.
  // Head motion is a restrained vertical bob plus a tiny lateral sway; no
  // camera roll. FOV is set horizontally (like most PC games) and converted.
  updateFirstPerson(dt, hero) {
    const l = this.input.consumeLook();
    const sx = 0.0022 * this.sens, sy = 0.0022 * this.sens * (this.sensY ?? 1);
    if (this.fpYaw == null || !this.init) { this.fpYaw = this.yaw; this.fpPitch = THREE.MathUtils.clamp(this.pitch, -0.6, 0.6); }
    if (hero.lockLook) { this.fpYaw = hero.yaw - Math.PI; this.fpPitch = THREE.MathUtils.damp(this.fpPitch, 0.05, 4, dt); }
    this.fpYaw -= l.x * sx;
    this.fpPitch = THREE.MathUtils.clamp(this.fpPitch + l.y * sy, -1.35, 1.4);
    const sm = this.lookSmooth || 0;
    if (sm > 0) {
      const k = 1 - Math.exp(-dt * (60 / (1 + sm * 12)));
      let dy = this.fpYaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.yaw += dy * k; this.pitch += (this.fpPitch - this.pitch) * k;
    } else {
      this.yaw = this.fpYaw; this.pitch = this.fpPitch;
    }
    hero.fpHidden = true;
    if (hero.lockLook) { this.yaw = this.fpYaw; this.pitch = this.fpPitch; }
    // the body faces where you look, so NPCs, shots and prompts agree with the view
    hero.yaw = this.yaw + Math.PI;
    const g = hero.grounded;
    const speed = g ? hero.speed : 0;
    // stance height with a spring that also absorbs landings
    const stance = hero.sitting ? 1.16 : hero.crouch ? 1.14 : 1.64;
    this.eyeH = this.eyeH == null ? stance : THREE.MathUtils.damp(this.eyeH, stance, 9, dt);
    if (this.lastGround === false && g) this.dipV = (this.dipV || 0) - Math.min(1.6, Math.abs(this.lastVy || 0) * 0.12);
    this.lastGround = g; this.lastVy = hero.vel.y;
    this.dipV = (this.dipV || 0) + (-(this.dip || 0) * 90 - (this.dipV || 0) * 14) * dt;
    this.dip = (this.dip || 0) + this.dipV * dt;
    // footfall-synchronised bob: one vertical dip per step, lateral per stride
    const bobAmt = this.headBob ?? 1;
    this.bob = (this.bob || 0) + speed * dt * (speed > 4.2 ? 2.35 : 2.6);
    const mv = Math.min(1, speed / 3.3) * bobAmt;
    const bobY = (-Math.abs(Math.sin(this.bob)) * 0.022 + 0.011) * mv * (speed > 4.2 ? 1.35 : 1);
    const bobX = Math.sin(this.bob * 0.5) * 0.012 * mv;
    // smooth the floor height (kerbs/steps) but never sink through it
    const fy = hero.pos.y;
    this.floorY = this.floorY == null || !this.init ? fy : (fy > this.floorY ? THREE.MathUtils.damp(this.floorY, fy, 16, dt) : THREE.MathUtils.damp(this.floorY, fy, 24, dt));
    if (!g) this.floorY = fy;
    const sinY = Math.sin(this.yaw), cosY = Math.cos(this.yaw);
    const eye = this._eye || (this._eye = new THREE.Vector3());
    eye.set(hero.pos.x + cosY * bobX, this.floorY + this.eyeH + bobY + this.dip * 0.06, hero.pos.z - sinY * bobX);
    // keep the eye out of walls when pressed against them
    eye.x -= sinY * 0.06; eye.z -= cosY * 0.06;
    this.cur.copy(eye);
    this.init = true;
    this.camera.position.copy(this.cur);
    this.camera.rotation.set(-this.pitch, this.yaw, 0, 'YXZ');
    // horizontal FOV setting -> vertical; slight widening when sprinting,
    // narrowing when aiming down sights
    const run = THREE.MathUtils.clamp((speed - 4.2) / 2.4, 0, 1);
    const ads = this.app?.combat?.aimBlend ?? (hero.aiming ? 1 : 0);
    const hfov = (this.fpFov || 85) + run * 5 - ads * 22;
    const vfov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(hfov) / 2) / this.camera.aspect));
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, vfov, 10, dt);
    this.camera.updateProjectionMatrix();
  }
}
