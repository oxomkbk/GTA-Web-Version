import * as THREE from 'three';
import { inCanal, CANAL, P } from '../world/layout.js';

// The Grand Tour: one continuous, directed camera journey through Solana Bay.
// A centripetal Catmull-Rom spline carries the camera; a second spline carries
// the look target with the same parameterisation. Speed is an arc-length
// profile eased between keyframes, the heading is critically damped, and a
// pre-computed clearance profile lifts the path over anything solid, so the
// camera never clips, jumps or shakes. Time of day, weather and the fireworks
// are cued from the path itself.

const ss = (t) => t * t * (3 - 2 * t);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export const CHAPTERS = [
  { title: 'Solana Bay', sub: 'Golden hour over the water' },
  { title: 'Rain on Marina Drive', sub: 'A sun shower sweeps the avenue' },
  { title: 'The Solana Tower', sub: 'And a rainbow over the bay' },
  { title: 'Canal Quarter', sub: 'Pink twilight, lanterns on the water' },
  { title: 'Aurora over the City', sub: 'The northern sky catches fire' },
  { title: 'Lantern Night', sub: 'Stars, meteors and midnight on Solana Beach' },
  { title: 'Every Year', sub: 'Solana Bay · Lantern Night' },
];

// p: camera, l: look target, v: speed (m/s), fov, h: hour, ch: chapter start,
// w: weather cue, fx: sky phenomena cue, ev: event cue
const KEYS = [
  { p: V(1500, 70, -380), l: V(60, 140, -50), v: 24, fov: 36, h: 18.2, ch: 0, w: 'clear', fx: {} },
  { p: V(1150, 55, -250), l: V(50, 150, -50), v: 30, fov: 37 },
  { p: V(800, 40, -70), l: V(100, 90, -50), v: 27, fov: 40 },
  { p: V(570, 24, -60), l: V(390, 14, -80), v: 17, fov: 42, h: 18.3, w: 'rain' },
  { p: V(475, 24, -100), l: V(300, 10, -100), v: 15, fov: 44, ch: 1 },
  { p: V(395, 10, -100), l: V(260, 8, -100), v: 13, fov: 46 },
  { p: V(260, 10, -100), l: V(150, 9, -100), v: 13, fov: 46, h: 18.4 },
  { p: V(155, 9, -101), l: V(60, 40, -60), v: 10, fov: 46, w: 'scattered' },
  { p: V(106, 6, -106), l: V(50, 120, -50), v: 6, fov: 48, ch: 2 },
  { p: V(104, 60, -104), l: V(50, 230, -50), v: 9, fov: 46 },
  { p: V(106, 150, -106), l: V(50, 300, -50), v: 13, fov: 44, h: 18.5 },
  { p: V(190, 232, -160), l: V(50, 250, -50), v: 18, fov: 42 },
  { p: V(245, 236, -20), l: V(745, 400, -520), v: 11, fov: 62 },
  { p: V(230, 238, 90), l: V(760, 380, -400), v: 11, fov: 62 },
  { p: V(80, 225, 175), l: V(50, 200, -50), v: 20, fov: 42, h: 18.9, w: 'clear' },
  { p: V(-20, 80, 160), l: V(-110, 20, 300), v: 20, fov: 44, ch: 3, h: 19.15 },
  { p: V(-100, 28, 240), l: V(-110, 8, 340), v: 14, fov: 46 },
  { p: V(-100, 9.5, 343), l: V(-180, 6, 347), v: 9, fov: 48, h: 19.35 },
  { p: V(-132, 4.8, 346), l: V(-220, 6.2, 348), v: 7.5, fov: 50, fx: { twilight: 1 } },
  { p: V(-250, 4.6, 345.5), l: V(-340, 6, 350), v: 7, fov: 50, h: 19.6 },
  { p: V(-370, 4.8, 347), l: V(-460, 6, 350), v: 7, fov: 50 },
  { p: V(-468, 9, 350), l: V(-420, 30, 200), v: 8, fov: 50, ch: 4, h: 20.6, fx: { aurora: 1, milky: 1.3 } },
  { p: V(-500, 42, 330), l: V(-420, 140, -300), v: 11, fov: 56 },
  { p: V(-420, 100, 150), l: V(-250, 190, -600), v: 14, fov: 58, h: 21.4 },
  { p: V(-200, 125, -40), l: V(-60, 210, -700), v: 18, fov: 56 },
  { p: V(-40, 195, -250), l: V(400, 40, -100), v: 28, fov: 46, h: 22.4 },
  { p: V(250, 150, -300), l: V(600, 30, -100), v: 26, fov: 42, h: 23.2, fx: { milky: 1.5, meteors: 0.7, stars: 1.2 } },
  { p: V(440, 42, -40), l: V(475, 6, 150), v: 15, fov: 44, ch: 5, h: 23.55 },
  { p: V(500, 15, 88), l: V(476, 4, 150), v: 7, fov: 46, h: 23.9 },
  { p: V(520, 9, 172), l: V(720, 88, 125), v: 4, fov: 62, h: 23.99, ev: 'show' },
  { p: V(540, 8, 205), l: V(720, 94, 120), v: 3.4, fov: 62, h: 24.02 },
  { p: V(565, 12, 245), l: V(715, 96, 115), v: 3.6, fov: 62, ch: 6, h: 24.05 },
  { p: V(700, 30, 330), l: V(560, 95, 90), v: 6, fov: 54 },
  { p: V(950, 70, 380), l: V(420, 100, 40), v: 10, fov: 48 },
  { p: V(1250, 120, 300), l: V(250, 100, -20), v: 11, fov: 42, h: 24.25, ev: 'end' },
];

export class CinematicCruise {
  constructor(app) {
    this.app = app;
    this.keys = KEYS;
    this.pos = new THREE.CatmullRomCurve3(KEYS.map((k) => k.p), false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3(KEYS.map((k) => k.l), false, 'centripetal');
    this.pos.arcLengthDivisions = 4000;
    this.length = this.pos.getLength();
    this.buildProfiles();
    this.active = false;
    this.s = 0;
    this.speedScale = 1;
    this.speedTarget = 1;
    this.observe = false;
    this.yawOff = 0; this.pitchOff = 0;
    this.camPos = new THREE.Vector3();
    this.fwd = new THREE.Vector3(0, 0, -1);
    this.tmp = new THREE.Vector3();
    this.m = new THREE.Matrix4();
    this.fired = new Set();
    this.chapter = -1;
    this.chapterAt = 0;
  }

  // per 2 m of arc length: keyframe index t, clearance lift and speed
  buildProfiles() {
    const L = this.app.layout;
    const step = 2;
    const n = Math.ceil(this.length / step) + 1;
    this.N = n;
    this.step = this.length / (n - 1);
    this.tAt = new Float32Array(n);
    const lift = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1);
      this.tAt[i] = this.pos.getUtoTmapping(u);
      const p = this.pos.getPoint(this.tAt[i]);
      const H = L.heightAt(p.x, p.z, 6);
      const need = Math.max(H > 3 ? H + 6 : 0, L.groundY(p.x, p.z) + 1.6);
      lift[i] = Math.max(0, need - p.y);
    }
    // dilate then blur, so any lift is eased in over ~60 m instead of popping
    const dil = new Float32Array(n);
    const R = 20;
    for (let i = 0; i < n; i++) { let m = 0; for (let k = Math.max(0, i - R); k <= Math.min(n - 1, i + R); k++) m = Math.max(m, lift[k]); dil[i] = m; }
    let a = dil;
    for (let pass = 0; pass < 3; pass++) {
      const b = new Float32Array(n);
      for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - 12); k <= Math.min(n - 1, i + 12); k++) { s += a[k]; c++; } b[i] = s / c; }
      a = b;
    }
    this.lift = a;
    this.maxLift = Math.max(...lift);
    // speed profile + cumulative time
    this.speed = new Float32Array(n);
    this.time = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const f = this.tAt[i] * (KEYS.length - 1);
      const k = Math.min(KEYS.length - 2, Math.floor(f));
      this.speed[i] = THREE.MathUtils.lerp(KEYS[k].v, KEYS[k + 1].v, ss(f - k));
      if (i) this.time[i] = this.time[i - 1] + this.step / ((this.speed[i] + this.speed[i - 1]) / 2);
    }
    this.duration = this.time[n - 1];
  }

  sample(arr, s) {
    const f = THREE.MathUtils.clamp(s / this.step, 0, this.N - 1);
    const i = Math.min(this.N - 2, Math.floor(f));
    return arr[i] + (arr[i + 1] - arr[i]) * (f - i);
  }

  keyLerp(t, field, fallback) {
    // value of a sparse keyframe field (hour), eased between the keys that set it
    let a = null, b = null;
    const f = t * (KEYS.length - 1);
    for (let k = 0; k < KEYS.length; k++) {
      if (KEYS[k][field] === undefined) continue;
      if (k <= f) a = k; else { b = k; break; }
    }
    if (a === null) return b === null ? fallback : KEYS[b][field];
    if (b === null) return KEYS[a][field];
    return THREE.MathUtils.lerp(KEYS[a][field], KEYS[b][field], ss((f - a) / (b - a)));
  }

  start(camera, at = 0) {
    this.active = true;
    this.s = at;
    this.speedScale = this.speedTarget = 1;
    this.rateNow = this.rate ?? 1;
    this.observe = false;
    this.yawOff = this.pitchOff = 0;
    this.fired.clear();
    this.chapter = -1;
    this.finished = false;
    const env = this.app.env;
    // a restart begins clean: no show or swarm left over from the finale
    const A = this.app;
    A.lightShow?.stop();
    if (A.lightShow?.droneU) A.lightShow.droneU.uI.value = 0;
    if (A.fireworks) { A.fireworks.queue.length = 0; A.fireworks.showUntil = 0; A.fireworks.lastEmit = -1e9; }
    this.savedEnv = { rate: env.rate, auto: env.auto, fogMul: env.fogMul };
    // the tour is filmed in clear air: the skyline must read from the water
    env.fogMul = 0.7;
    env.rate = 0;
    env.auto = false;
    env.applyPreset('dynamic');
    env.fxEvent = {};
    // fire the cues that lie before the start point
    const t0 = this.sample(this.tAt, at) * (KEYS.length - 1);
    for (let k = 0; k <= t0; k++) { if (KEYS[k].w) env.setWeather(KEYS[k].w, true); if (KEYS[k].fx) env.fxEvent = { ...KEYS[k].fx }; }
    this.pose(0, camera, true);
    this.onStart?.();
  }

  stop() {
    if (!this.active) return;
    this.active = false;
    const env = this.app.env;
    if (this.savedEnv) { env.rate = this.savedEnv.rate; env.auto = this.savedEnv.auto; env.fogMul = this.savedEnv.fogMul ?? 1; }
    env.fxEvent = {};
    this.app.post.focusDistance = 0;
  }

  toggleObserve() {
    this.observe = !this.observe;
    this.speedTarget = this.observe ? 0 : 1;
    if (!this.observe) { this.yawOff *= 1; }
  }

  label() {
    return this.chapter >= 0 ? { ...CHAPTERS[this.chapter], key: this.chapter } : null;
  }

  get progress() { return this.sample(this.time, this.s) / this.duration; }
  // seconds of tour left at the current speed
  get remaining() { return Math.max(0, (this.duration - this.sample(this.time, this.s)) / Math.max(0.05, this.rateNow ?? this.rate ?? 1)); }

  update(dt, camera) {
    if (!this.active) return;
    const A = this.app;
    // speed ramps (observation eases to a hover, and back)
    this.speedScale += (this.speedTarget - this.speedScale) * (1 - Math.exp(-dt / 0.9));
    // the player's speed multiplier eases in (no lurch when it changes);
    // cues, the clock and the show all follow the path, so every section of
    // the tour scales together
    this.rateNow = this.rateNow ?? (this.rate ?? 1);
    this.rateNow += ((this.rate ?? 1) - this.rateNow) * (1 - Math.exp(-dt / 1.1));
    const v = this.sample(this.speed, this.s) * this.speedScale * this.rateNow;
    this.s = Math.min(this.length, this.s + v * dt);
    const t = this.sample(this.tAt, this.s);
    // cues
    const f = t * (KEYS.length - 1);
    for (let k = 0; k < KEYS.length; k++) {
      if (k > f + 1e-6 || this.fired.has(k)) continue;
      this.fired.add(k);
      const key = KEYS[k];
      if (key.ch !== undefined && key.ch !== this.chapter) { this.chapter = key.ch; this.chapterAt = performance.now(); }
      if (key.w) A.env.setWeather(key.w);
      if (key.fx) A.env.fxEvent = { ...key.fx };
      if (key.ev === 'show') {
        A.fireworks.show(new THREE.Vector3(720, 2, 120), 80);
        A.fireworks.releaseLanterns?.(new THREE.Vector3(470, 1, 150), 70);
      }
      if (key.ev === 'end') this.finished = true;
    }
    // the clock follows the journey (golden hour → midnight)
    const hour = this.keyLerp(t, 'h', 18.2);
    A.env.clock = hour * 60;
    this.pose(dt, camera, false);
  }

  pose(dt, camera, snap) {
    const t = this.sample(this.tAt, this.s);
    const p = this.pos.getPoint(t, this.tmp);
    p.y += this.sample(this.lift, this.s);
    // slow breathing drift (sub-degree, < 0.3 Hz): alive, never shaky
    const T = this.app.time;
    // smoothing scales with speed: tighter when fast (no lag behind the path
    // or late corners), a touch softer and calmer when slow
    const r = Math.max(0.25, this.rateNow ?? 1);
    const k = snap ? 1 : 1 - Math.exp(-dt / (0.12 / Math.max(1, r)));
    this.camPos.lerp(p, snap ? 1 : k);
    if (snap) this.camPos.copy(p);
    camera.position.copy(this.camPos);
    camera.position.y += Math.sin(T * 0.37) * 0.06 + Math.sin(T * 0.23 + 1.3) * 0.04;
    const look = this.look.getPoint(t);
    const want = look.sub(camera.position).normalize();
    // critically damped heading
    const kd = snap ? 1 : 1 - Math.exp(-dt / (0.55 / Math.pow(r, r > 1 ? 0.6 : 0.3)));
    // ...with a ceiling on turn rate: where the look target swings past the
    // camera (a 180° pan between two keys) the heading sweeps round as a
    // smooth pan instead of whipping
    const prevFwd = this._pf || (this._pf = new THREE.Vector3());
    prevFwd.copy(this.fwd);
    this.fwd.lerp(want, kd).normalize();
    if (snap) this._w = 0;
    if (!snap) {
      // turn speed may only build up / die down gradually (eased pans)
      const wMax = THREE.MathUtils.degToRad(35) * Math.sqrt(r), aMax = THREE.MathUtils.degToRad(70) * r;
      const w0 = this._w || 0;
      const maxStep = Math.min(wMax, w0 + aMax * dt) * dt;
      const ang = prevFwd.angleTo(this.fwd);
      this._w = Math.min(ang, maxStep) / Math.max(dt, 1e-4);
      if (ang > maxStep) {
        const axis = this._ax || (this._ax = new THREE.Vector3());
        axis.crossVectors(prevFwd, this.fwd);
        if (axis.lengthSq() > 1e-10) this.fwd.copy(prevFwd).applyAxisAngle(axis.normalize(), maxStep).normalize();
      }
    }
    // observation: free look offsets, eased back when the cruise resumes
    const inp = this.app.input;
    if (this.observe) {
      this.yawOff -= inp.look.x * 0.0022;
      this.pitchOff = THREE.MathUtils.clamp(this.pitchOff - inp.look.y * 0.0022, -1.1, 1.1);
    } else {
      this.yawOff *= Math.exp(-dt / 1.2);
      this.pitchOff *= Math.exp(-dt / 1.2);
    }
    inp.look.set(0, 0);
    const dir = this.fwd.clone();
    if (this.yawOff || this.pitchOff) {
      dir.applyAxisAngle(V(0, 1, 0), this.yawOff);
      const side = V(0, 1, 0).cross(dir).normalize();
      dir.applyAxisAngle(side, -this.pitchOff);
    }
    camera.up.set(0, 1, 0);
    camera.lookAt(this.tmp.copy(camera.position).add(dir));
    camera.rotateZ(Math.sin(T * 0.19) * 0.0025);
    const fov = this.keyLerp(t, 'fov', 45);
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); }
    const dist = this.look.getPoint(t).distanceTo(camera.position);
    this.app.post.focusDistance = dist < 45 ? dist : 0;
  }

  // hand-off point for exploring on foot from wherever the camera is
  groundSpot() {
    const L = this.app.layout;
    const c = this.app.camera.position;
    const p = new THREE.Vector3(THREE.MathUtils.clamp(c.x, -690, 470), 0, THREE.MathUtils.clamp(c.z, -690, 690));
    L.resolve(p.setY(0), 0.6);
    if (inCanal(p.x, p.z)) { const cz = CANAL.j * P + 50; p.z = cz + (p.z < cz ? -1 : 1) * (CANAL.half + 2.4); }
    p.y = L.groundY(p.x, p.z);
    return p;
  }
}
