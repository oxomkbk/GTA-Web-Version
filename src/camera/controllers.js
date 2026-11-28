import * as THREE from 'three';

// Rebindable actions (keyboard codes) shared by the controllers and menus.
export const DEFAULT_BINDINGS = {
  forward: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'], jump: ['Space'], crouch: ['KeyC'], walk: ['KeyZ'],
  interact: ['KeyE'], drive: ['KeyF'],
  aim: ['Mouse2'], fire: ['Mouse0'], reload: ['KeyR'], wheel: ['KeyQ'], inspect: ['KeyB'], drop: ['KeyX'],
  slot1: ['Digit1'], slot2: ['Digit2'], slot3: ['Digit3'], slot4: ['Digit4'], slot5: ['Digit5'],
  horn: ['KeyH'], lights: ['KeyL'], carCamera: ['KeyC'], handbrake: ['Space'],
  map: ['KeyM'], missions: ['KeyJ'], inventory: ['KeyI'],
  photo: ['KeyP'], fireworks: ['KeyG'], weather: ['KeyT'], hud: ['F9'], camera: ['KeyV'], control: ['Tab'], diagnostics: ['F3'],
  up: ['KeyE', 'Space'], down: ['KeyQ', 'ControlLeft'],
};
export const ACTION_GROUPS = {
  foot: ['forward', 'back', 'left', 'right', 'run', 'walk', 'jump', 'crouch', 'interact', 'drive'],
  combat: ['aim', 'fire', 'reload', 'wheel', 'inspect', 'drop', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5'],
  vehicle: ['handbrake', 'horn', 'lights', 'carCamera'],
  menus: ['map', 'missions', 'inventory', 'photo', 'camera', 'control', 'hud', 'diagnostics', 'fireworks', 'weather', 'up', 'down'],
};
export const ACTION_LABELS = Object.fromEntries(Object.keys(DEFAULT_BINDINGS).map((k) => [k, `actions.${k}`]));

// Shared input state (keyboard, mouse look via pointer lock or drag, touch, gamepad).
export class Input {
  constructor(dom) {
    this.dom = dom;
    this.keys = new Set();
    this.blockers = new Set(); // menus that currently own the input
    this.look = new THREE.Vector2();
    this.touchMove = new THREE.Vector2();
    this.wheel = 0;
    this.dragging = false;
    this.lookPointer = null;
    this.last = new THREE.Vector2();
    this.coarse = matchMedia('(pointer: coarse)').matches;
    this.bindings = JSON.parse(JSON.stringify(DEFAULT_BINDINGS));
    this.alwaysRun = false;
    this.invertY = false;
    this.pad = { move: new THREE.Vector2(), look: new THREE.Vector2(), buttons: [], prev: [], connected: false, run: false, jump: false, up: 0 };
    this.onAction = null; // edge-triggered gamepad actions -> game
    addEventListener('gamepadconnected', () => { this.pad.connected = true; this.onPadChange?.(true); });
    addEventListener('gamepaddisconnected', () => { this.pad.connected = false; this.onPadChange?.(false); });
    addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      this.keys.add(e.code);
      // only gameplay owns these keys; behind a menu they belong to the page
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code) && this.enabled && !this.blocked) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    dom.addEventListener('mousedown', (e) => { if (document.pointerLockElement === dom && this.enabled && !this.blocked) this.keys.add(`Mouse${e.button}`); });
    addEventListener('mouseup', (e) => this.keys.delete(`Mouse${e.button}`));
    dom.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('pointerlockchange', () => { if (!document.pointerLockElement) { this.keys.delete('Mouse0'); this.keys.delete('Mouse2'); } });
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement === dom) { this.look.x += e.movementX; this.look.y += e.movementY; }
    });
    dom.addEventListener('pointerdown', (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'touch') {
        if (e.clientX < innerWidth * 0.4) return;
        this.lookPointer = e.pointerId;
      } else if (!this.coarse && document.pointerLockElement !== dom && this.wantsLock) {
        dom.requestPointerLock?.()?.catch?.(() => {});
        return;
      } else {
        this.lookPointer = e.pointerId;
      }
      this.last.set(e.clientX, e.clientY);
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookPointer) return;
      this.look.x += (e.clientX - this.last.x) * 1.4;
      this.look.y += (e.clientY - this.last.y) * 1.4;
      this.last.set(e.clientX, e.clientY);
    });
    const end = (e) => { if (e.pointerId === this.lookPointer) this.lookPointer = null; };
    dom.addEventListener('pointerup', end);
    dom.addEventListener('pointercancel', end);
    dom.addEventListener('wheel', (e) => { if (this.enabled && !this.blocked) { this.wheel += e.deltaY; e.preventDefault(); } }, { passive: false });
    this.enabled = false;
    this.wantsLock = true;
  }
  k(code) { return this.keys.has(code) ? 1 : 0; }
  // several UIs can hold the input at once (modal over map, Control Center):
  // gameplay input resumes only when the last one lets go
  block(owner, on) {
    const was = this.blockers.size > 0;
    if (on) this.blockers.add(owner); else this.blockers.delete(owner);
    if (!was && this.blockers.size) { this.keys.clear(); this.look.set(0, 0); }
  }
  get blocked() { return this.blockers.size > 0; }
  set blocked(v) { this.block('legacy', v); }

  act(name) {
    if (this.blocked || (!this.enabled && name !== 'control')) return 0;
    for (const c of this.bindings[name] || []) if (this.keys.has(c)) return 1;
    if (name === 'jump' && this.pad.jump) return 1;
    if (name === 'aim' && this.pad.aim) return 1;
    if (name === 'fire' && this.pad.fire) return 1;
    if (name === 'handbrake' && this.pad.jump) return 1;
    return 0;
  }
  actionFor(code) {
    const out = [];
    for (const [a, codes] of Object.entries(this.bindings)) if (codes.includes(code)) out.push(a);
    return out;
  }
  // movement intent even while a sequence owns the controls (used to cancel it)
  rawAxis() {
    const k = (n) => ((this.bindings[n] || []).some((c) => this.keys.has(c)) ? 1 : 0);
    return { f: k('forward') - k('back') - this.pad.move.y, r: k('right') - k('left') + this.pad.move.x };
  }
  axis() {
    if (this.blocked) return { f: 0, r: 0, u: 0, boost: false };
    const f = this.act('forward') - this.act('back') - this.touchMove.y - this.pad.move.y;
    const r = this.act('right') - this.act('left') + this.touchMove.x + this.pad.move.x;
    const u = this.act('up') - this.act('down') + this.pad.up;
    const run = this.act('run') > 0 || this.pad.run;
    return { f, r, u, boost: this.alwaysRun ? !run : run };
  }
  // Standard-mapping gamepad: left stick move, right stick look, A jump, X interact,
  // Y drive, B photo, RB/LS run, LT/RT down/up (free camera), Start control center.
  pollGamepad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = [...pads].find((p) => p && p.connected);
    const P = this.pad;
    if (!gp) { P.move.set(0, 0); P.run = false; P.jump = false; P.up = 0; return; }
    P.connected = true;
    const dz = (v) => (Math.abs(v) < 0.16 ? 0 : (v - Math.sign(v) * 0.16) / 0.84);
    P.move.set(dz(gp.axes[0] || 0), dz(gp.axes[1] || 0));
    const lx = dz(gp.axes[2] || 0), ly = dz(gp.axes[3] || 0);
    if (this.enabled) { this.look.x += lx * Math.abs(lx) * 900 * dt; this.look.y += ly * Math.abs(ly) * 620 * dt; }
    const b = gp.buttons.map((x) => x.pressed);
    P.run = !!(b[10] || b[5] && !P.armed);
    P.jump = !!b[0];
    P.aim = (gp.buttons[6]?.value || 0) > 0.4;
    P.fire = (gp.buttons[7]?.value || 0) > 0.4;
    P.up = (gp.buttons[5]?.pressed ? 1 : 0) - (gp.buttons[4]?.pressed ? 1 : 0);
    // behind a menu the pad drives the menu: stick / d-pad scroll, A confirms,
    // B backs out, Start and Back toggle; nothing reaches the game
    P.uiScroll = this.blocked ? dz(gp.axes[1] || 0) + (b[13] ? 1 : 0) - (b[12] ? 1 : 0) : 0;
    P.uiX = this.blocked ? dz(gp.axes[0] || 0) + (b[15] ? 1 : 0) - (b[14] ? 1 : 0) : 0;
    const map = this.blocked
      ? { 0: 'uiConfirm', 1: 'back', 9: 'control', 8: 'map' }
      : { 0: 'jump', 2: 'interact', 3: 'drive', 1: 'crouch', 9: 'control', 8: 'map', 12: 'wheelNext', 13: 'reload', 14: 'lights', 15: 'horn', 11: 'camera' };
    for (const [i, a] of Object.entries(map)) if (b[i] && !P.prev[i]) this.onAction?.(a, 'pad');
    P.prev = b;
  }
  consumeLook() { if (this.blocked) { this.look.set(0, 0); return new THREE.Vector2(); } const l = this.look.clone(); this.look.set(0, 0); if (this.invertY) l.y = -l.y; return l; }
  consumeWheel() { const w = this.wheel; this.wheel = 0; return w; }
}

// Free flight (drone) and grounded first-person walking, with inertia and
// building collision.
export class FreeCam {
  constructor(camera, input, layout) {
    this.camera = camera;
    this.input = input;
    this.layout = layout;
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.mode = 'drone';
    this.bob = 0;
    this.speedMul = 1;
    this.sens = 1;
    this.smooth = 1;
  }

  enter(mode, from) {
    this.mode = mode;
    const e = new THREE.Euler().setFromQuaternion(from.quaternion, 'YXZ');
    this.yaw = e.y;
    this.pitch = THREE.MathUtils.clamp(e.x, -1.4, 1.4);
    this.vel.set(0, 0, 0);
    this.camera.position.copy(from.position);
    if (mode === 'walk') {
      const p = this.camera.position;
      // land on the nearest walkable spot
      if (p.y > 30) p.set(p.x, 0, p.z);
      this.layout.resolve(p, 0.4);
      p.y = this.layout.groundY(p.x, p.z) + 1.7;
      this.pitch = THREE.MathUtils.clamp(this.pitch, -0.4, 0.4);
    }
  }

  update(dt) {
    const look = this.input.consumeLook();
    const sens = 0.0022 * this.sens;
    this.yaw -= look.x * sens;
    this.pitch = THREE.MathUtils.clamp(this.pitch - look.y * sens, -1.45, 1.45);
    const a = this.input.axis();
    const walking = this.mode === 'walk';
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const wish = new THREE.Vector3();
    wish.addScaledVector(fwd, a.f).addScaledVector(right, a.r);
    if (!walking) {
      // drone flies along the view direction
      const vf = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ'));
      wish.set(0, 0, 0).addScaledVector(vf, a.f).addScaledVector(right, a.r);
      wish.y += a.u;
    }
    if (wish.lengthSq() > 1) wish.normalize();
    const wheel = this.input.consumeWheel();
    if (!walking && wheel) this.vel.addScaledVector(new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(this.pitch, this.yaw, 0, 'YXZ')), -wheel * 0.05);
    const speed = walking ? (a.boost ? 6.5 : 2.2) : (a.boost ? 70 : 22) * this.speedMul * (1 + Math.max(0, this.camera.position.y - 40) / 120);
    const target = wish.multiplyScalar(speed);
    const resp = walking ? 9 : 2.6 / this.smooth;
    this.vel.x = THREE.MathUtils.damp(this.vel.x, target.x, resp, dt);
    this.vel.z = THREE.MathUtils.damp(this.vel.z, target.z, resp, dt);
    this.vel.y = walking ? 0 : THREE.MathUtils.damp(this.vel.y, target.y, resp, dt);
    const p = this.camera.position;
    p.addScaledVector(this.vel, dt);
    const r = walking ? 0.35 : 1.5;
    this.layout.resolve(p, r);
    const g = this.layout.groundY(p.x, p.z);
    if (walking) {
      const moving = Math.hypot(this.vel.x, this.vel.z);
      this.bob += moving * dt * 2.1;
      const target = g + 1.7 + Math.sin(this.bob * 2) * 0.03 * Math.min(1, moving / 2);
      p.y = THREE.MathUtils.damp(p.y, target, 14, dt);
      const B = this.layout.bounds;
      p.x = THREE.MathUtils.clamp(p.x, B ? B.x0 : -720, B ? B.x1 : 640);
      p.z = THREE.MathUtils.clamp(p.z, B ? B.z0 : -720, B ? B.z1 : 720);
      if (!B && p.x > 492 && !(p.z > 96 && p.z < 112 && p.x < 640)) p.x = 492;
    } else {
      p.y = THREE.MathUtils.clamp(p.y, g + 1.0, 900);
    }
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    const fov = walking ? 62 : 58;
    if (this.camera.fov !== fov) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
  }
}

// Third-person chase camera locked onto a vehicle, with a spring arm that
// shortens instead of clipping through buildings.
export class FollowCam {
  constructor(camera, input, layout, traffic) {
    this.camera = camera;
    this.input = input;
    this.layout = layout;
    this.traffic = traffic;
    this.car = null;
    this.yaw = 0;
    this.orbit = 0;
    this.pitch = 0.18;
    this.dist = 8.5;
    this.pos = new THREE.Vector3();
  }

  pick(near) {
    this.car = this.traffic.pickCar(near, (c) => c.type !== 'bus' || Math.random() < 0.3);
    if (this.car) {
      this.yaw = this.car.yaw;
      this.pos.set(this.car.x - Math.sin(this.yaw) * this.dist, 3, this.car.z - Math.cos(this.yaw) * this.dist);
    }
    return this.car;
  }

  next() {
    if (!this.car) return this.pick(this.camera.position);
    const cur = this.car;
    const list = this.traffic.cars.filter((c) => c.active && c !== cur).sort((a, b) => Math.hypot(a.x - cur.x, a.z - cur.z) - Math.hypot(b.x - cur.x, b.z - cur.z));
    this.car = list[Math.floor(Math.random() * Math.min(6, list.length))] || cur;
    return this.car;
  }

  update(dt) {
    if (!this.car || !this.car.active) { if (!this.pick(this.camera.position)) return; }
    const c = this.car;
    const look = this.input.consumeLook();
    this.orbit -= look.x * 0.004;
    this.pitch = THREE.MathUtils.clamp(this.pitch + look.y * 0.003, -0.05, 1.1);
    if (!this.input.lookPointer && document.pointerLockElement !== this.input.dom) this.orbit = THREE.MathUtils.damp(this.orbit, 0, 0.6, dt);
    const wheel = this.input.consumeWheel();
    this.dist = THREE.MathUtils.clamp(this.dist + wheel * 0.01, 5, 30);
    let dy = c.yaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * (1 - Math.exp(-dt * 2.4));
    const ang = this.yaw + this.orbit;
    const focus = new THREE.Vector3(c.x, 1.3, c.z);
    const want = new THREE.Vector3(c.x - Math.sin(ang) * this.dist * Math.cos(this.pitch), 1.3 + this.dist * Math.sin(this.pitch) + 1.2, c.z - Math.cos(ang) * this.dist * Math.cos(this.pitch));
    const t = this.layout.segmentBlocked(focus, want);
    if (t < 1) want.lerpVectors(focus, want, Math.max(0.2, t - 0.08));
    this.pos.x = THREE.MathUtils.damp(this.pos.x, want.x, 6, dt);
    this.pos.y = THREE.MathUtils.damp(this.pos.y, want.y, 6, dt);
    this.pos.z = THREE.MathUtils.damp(this.pos.z, want.z, 6, dt);
    this.camera.position.copy(this.pos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(c.x + Math.sin(this.yaw) * 4, 1.2, c.z + Math.cos(this.yaw) * 4);
    this.camera.rotateZ(-dy * 0.06);
    const fov = 56 + Math.min(10, c.v * 0.5);
    this.camera.fov = THREE.MathUtils.damp(this.camera.fov, fov, 2, dt);
    this.camera.updateProjectionMatrix();
  }
}
