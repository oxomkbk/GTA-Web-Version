import * as THREE from 'three';
import { buildCar, buildWheel } from './carModel.js';
import { mulberry32 } from '../core/util.js';
import { P, LANES, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, AVE_EXTENT, ST_WEST, ST_EAST, signalState, PROMENADE } from './layout.js';
import { worldUniforms } from '../render/materials.js';

// ----------------------------------------------------------------------------
// Vehicle models
// ----------------------------------------------------------------------------
const TYPES = {
  sedan: { L: 4.8, W: 1.86, gc: 0.27, wr: 0.34, belt: 0.98, roof: 1.45, trunk: 0.95, hood: 0.84, bumpF: 0.62, cabR: -1.3, cabF: 0.85, roofR: -0.85, roofF: 0.18, wb: 1.42, weight: 34 },
  suv: { L: 4.9, W: 1.96, gc: 0.36, wr: 0.38, belt: 1.18, roof: 1.82, trunk: 1.15, hood: 1.08, bumpF: 0.8, cabR: -2.15, cabF: 0.78, roofR: -2.05, roofF: 0.05, wb: 1.45, weight: 26 },
  coupe: { L: 4.55, W: 1.9, gc: 0.2, wr: 0.34, belt: 0.86, roof: 1.24, trunk: 0.86, hood: 0.72, bumpF: 0.5, cabR: -1.05, cabF: 0.55, roofR: -0.55, roofF: 0.0, wb: 1.35, weight: 8 },
  taxi: { L: 4.85, W: 1.86, gc: 0.27, wr: 0.34, belt: 0.98, roof: 1.46, trunk: 0.95, hood: 0.84, bumpF: 0.62, cabR: -1.3, cabF: 0.85, roofR: -0.85, roofF: 0.18, wb: 1.45, weight: 9, taxi: true },
  van: { L: 5.3, W: 2.0, gc: 0.3, wr: 0.36, belt: 1.15, roof: 2.2, trunk: 2.1, hood: 1.0, bumpF: 0.75, cabR: -2.62, cabF: 1.35, roofR: -2.62, roofF: 0.95, wb: 1.75, weight: 9 },
  pickup: { L: 5.6, W: 2.0, gc: 0.38, wr: 0.39, belt: 1.12, roof: 1.88, trunk: 1.1, hood: 1.08, bumpF: 0.8, cabR: -0.75, cabF: 1.0, roofR: -0.65, roofF: 0.3, wb: 1.85, weight: 9 },
  bus: { L: 12.0, W: 2.55, gc: 0.32, wr: 0.5, belt: 1.25, roof: 3.15, trunk: 3.1, hood: 3.05, bumpF: 0.9, cabR: -5.85, cabF: 5.85, roofR: -5.85, roofF: 5.75, wb: 3.6, weight: 2.5, bus: true },
};
export const TYPE_NAMES = Object.keys(TYPES);
export { TYPES };

export const PAINT_LIST = [['#e9e9e6', 22], ['#111214', 20], ['#5d6166', 15], ['#a9adb1', 14], ['#1d3d6b', 7], ['#8c1616', 7], ['#3c4a3a', 3], ['#6b5236', 3], ['#2d6e8f', 3], ['#c49a2a', 2], ['#4a1f4f', 1.5], ['#d35400', 1]];

// ----------------------------------------------------------------------------
// Traffic
// ----------------------------------------------------------------------------
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const _c = new THREE.Color();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const _sh = new THREE.Vector3();

export class Traffic {
  constructor(layout, materials, { maxCars = 200, parked = true } = {}) {
    this.layout = layout;
    this.rand = mulberry32(8080);
    this.group = new THREE.Group();
    this.group.name = 'traffic';
    this.maxCars = maxCars;
    this.models = {};
    this.meshes = {};
    this.cars = [];
    this.parked = [];
    this.dynLights = [];
    this.focus = new THREE.Vector3(0, 0, 0);
    this.focusRadius = 330;

    // decide types for the moving fleet + parked cars
    const fleetTypes = [];
    for (let i = 0; i < maxCars; i++) fleetTypes.push(this.rand.weighted(TYPE_NAMES.map((n) => [n, TYPES[n].weight])));
    const parkedSpots = parked ? this.parkingSpots() : [];
    for (const s of parkedSpots) s.type = this.rand.weighted(TYPE_NAMES.filter((n) => n !== 'bus').map((n) => [n, TYPES[n].weight]));
    const counts = {};
    for (const n of TYPE_NAMES) counts[n] = 0;
    fleetTypes.forEach((t) => counts[t]++);
    parkedSpots.forEach((s) => counts[s.type]++);

    for (const n of TYPE_NAMES) {
      const model = buildCar(TYPES[n]);
      this.models[n] = model;
      const cnt = Math.max(1, counts[n]);
      const mk = (geo, mat, name) => {
        if (!geo) return null;
        const m = new THREE.InstancedMesh(geo, mat, cnt);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        m.frustumCulled = false;
        m.name = `car-${n}-${name}`;
        for (let i = 0; i < cnt; i++) m.setMatrixAt(i, ZERO);
        this.group.add(m);
        return m;
      };
      this.meshes[n] = {
        body: mk(model.body, materials.carBody, 'body'),
        glass: mk(model.glass, materials.carGlass, 'glass'),
        dark: mk(model.dark, materials.carDark, 'dark'),
        head: mk(model.head, materials.carLight, 'head'),
        tail: mk(model.tail, materials.carLight, 'tail'),
        cabin: mk(model.cabin, materials.carCabin, 'cabin'),
        used: 0,
      };
    }
    this.wheelGeo = buildWheel();
    this.wheels = new THREE.InstancedMesh(this.wheelGeo, materials.carDark, maxCars * 4 + 4);
    this.wheels.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheels.frustumCulled = false;
    this.wheels.name = 'carWheels';
    this.group.add(this.wheels);

    for (const s of parkedSpots) {
      const m = this.meshes[s.type];
      const idx = m.used++;
      _c.set(this.rand.weighted(PAINT_LIST));
      if (s.type === 'taxi') _c.set('#e8b400');
      m.body.setColorAt(idx, _c);
      _e.set(0, s.yaw, 0);
      _q.setFromEuler(_e);
      _p.set(s.x, s.y, s.z);
      _m.compose(_p, _q, _s);
      for (const part of ['body', 'glass', 'dark', 'head', 'tail', 'cabin']) if (m[part]) m[part].setMatrixAt(idx, _m);
      this.parkedWheelList = this.parkedWheelList || [];
      for (const w of this.models[s.type].wheels) this.parkedWheelList.push({ m: _m.clone(), w, r: this.models[s.type].wr });
      m.head.setColorAt(idx, _c.setRGB(0.02, 0.02, 0.02));
      m.tail.setColorAt(idx, _c.setRGB(0.06, 0.0, 0.0));
      this.parked.push({ ...s, slot: idx, matrix: _m.clone(), paint: new THREE.Color().copy(m.body.instanceColor ? new THREE.Color(m.body.instanceColor.getX(idx), m.body.instanceColor.getY(idx), m.body.instanceColor.getZ(idx)) : _c) });
    }
    for (const n of TYPE_NAMES) this.meshes[n].parkedCount = this.meshes[n].used;
    for (let i = 0; i < maxCars; i++) {
      const type = fleetTypes[i];
      const t = TYPES[type];
      const paint = type === 'taxi' ? '#e8b400' : type === 'bus' ? this.rand.pick(['#e9e9e6', '#1d5c8f', '#c0392b']) : this.rand.weighted(PAINT_LIST);
      const car = {
        id: i, type, slot: 0, len: t.L, active: false, paint: new THREE.Color(paint),
        axis: 'z', c: 0, dir: 1, lane: 0, s: 0, v: 0, acc: 0,
        vmax: type === 'bus' ? 10 : 11 + this.rand() * 6 + (type === 'coupe' ? 3 : 0),
        state: 'drive', decided: null, turn: null, x: 0, z: 0, yaw: 0, pitch: 0, brake: false,
        led: this.rand() < 0.45, blinkPhase: this.rand(),
      };
      this.cars.push(car);
    }
    for (const n of TYPE_NAMES) {
      const m = this.meshes[n];
      for (const part of ['body', 'head', 'tail', 'cabin']) if (m[part]?.instanceColor) m[part].instanceColor.needsUpdate = true;
    }
    // soft contact shadows (moving fleet + parked)
    const sg = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ vec2 d = abs(vUv - 0.5) * 2.0; float a = (1.0 - smoothstep(0.55, 1.0, d.x)) * (1.0 - smoothstep(0.75, 1.0, d.y)); gl_FragColor = vec4(0.0, 0.0, 0.0, 0.72 * a); }',
    });
    this.shadows = new THREE.InstancedMesh(sg, this.shadowMat, maxCars + parkedSpots.length);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;
    this.shadows.name = 'carShadows';
    this.parked.forEach((s, k) => {
      const t = TYPES[s.type];
      _e.set(0, s.yaw, 0); _q.setFromEuler(_e); _p.set(s.x, s.y + 0.02, s.z);
      _m.compose(_p, _q, new THREE.Vector3(t.W + 0.5, 1, t.L + 0.6));
      this.shadows.setMatrixAt(k, _m);
    });
    this.group.add(this.shadows);
    const pw = this.parkedWheelList || [];
    this.parkedWheels = new THREE.InstancedMesh(this.wheelGeo, materials.carDark, Math.max(1, pw.length));
    pw.forEach((e, k) => this.parkedWheels.setMatrixAt(k, wheelMatrix(e.m, e.w, e.r, 0, 0)));
    this.parkedWheels.count = pw.length;
    this.parkedWheels.computeBoundingSphere();
    this.group.add(this.parkedWheels);
    this.laneMap = new Map();
    this.farStreams = this.buildFarStreams();
    this.group.add(this.farStreams);
  }

  parkingSpots() {
    const spots = [];
    // diagonal parking along the sea side of Marina Drive
    for (let z = -680; z < 680; z += 3.4) {
      if (((z % 100) + 100) % 100 < 16 || ((z % 100) + 100) % 100 > 84) continue;
      if (this.rand() < 0.22) continue;
      spots.push({ x: 410.2, y: 0, z, yaw: Math.PI / 4 + Math.PI / 2 * 0 + Math.PI / 2 });
    }
    // surface parking lots
    for (const b of this.layout.blocks) {
      if (b.district !== 'parking') continue;
      for (let z = b.lz0 + 4; z < b.lz1 - 3; z += 14) {
        for (let x = b.lx0 + 2; x < b.lx1 - 2; x += 2.7) {
          if (this.rand() < 0.3) continue;
          spots.push({ x: x + 1.35, y: 0.155, z: z + 2.6, yaw: this.rand() < 0.5 ? 0 : Math.PI });
          if (this.rand() < 0.7) spots.push({ x: x + 1.35, y: 0.155, z: z + 8.4, yaw: this.rand() < 0.5 ? 0 : Math.PI });
        }
      }
    }
    return spots;
  }

  // GPU-only far traffic: headlight/taillight pairs streaming along every lane,
  // faded out where the simulated traffic takes over.
  buildFarStreams() {
    const rand = mulberry32(31337);
    const items = [];
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (const dir of [1, -1]) for (const lane of [0, 1]) {
        const n = 26;
        for (let k = 0; k < n; k++) items.push([0, i * P, dir, LANES[lane], rand() * 1400, 9 + rand() * 7, -AVE_EXTENT, AVE_EXTENT]);
      }
    }
    for (let j = ST_MIN; j <= ST_MAX; j++) {
      for (const dir of [1, -1]) for (const lane of [0, 1]) {
        const n = 18;
        for (let k = 0; k < n; k++) items.push([1, j * P, dir, LANES[lane], rand() * 1100, 9 + rand() * 6, ST_WEST, ST_EAST]);
      }
    }
    const count = items.length * 2;
    const a = new Float32Array(count * 4), b = new Float32Array(count * 4);
    items.forEach((it, k) => {
      for (const side of [0, 1]) {
        const o = (k * 2 + side) * 4;
        a[o] = it[0]; a[o + 1] = it[1]; a[o + 2] = it[2]; a[o + 3] = side ? it[3] : -it[3];
        b[o] = it[4]; b[o + 1] = it[5]; b[o + 2] = it[6]; b[o + 3] = it[7];
      }
    });
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = count;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime, uFocus: { value: new THREE.Vector3() }, uRadius: { value: 300 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 iA; attribute vec4 iB;
        uniform float uTime; uniform vec3 uFocus; uniform float uRadius;
        varying vec2 vUv; varying vec3 vCol;
        void main() {
          float axisX = iA.x; float c = iA.y; float dir = iA.z; float off = iA.w;
          float span = iB.w - iB.z;
          float s = iB.z + mod(iB.x + uTime * iB.y * dir, span);
          float lateral = axisX < 0.5 ? -dir * abs(off) : dir * abs(off);
          float lampSide = sign(off) * 0.72;
          vec3 fwd = axisX < 0.5 ? vec3(0.0, 0.0, dir) : vec3(dir, 0.0, 0.0);
          vec3 right = axisX < 0.5 ? vec3(-dir, 0.0, 0.0) : vec3(0.0, 0.0, dir);
          vec3 p = axisX < 0.5 ? vec3(c + lateral, 0.7, s) : vec3(s, 0.7, c + lateral);
          vec3 toCam = cameraPosition - p;
          float facing = dot(normalize(toCam.xz), fwd.xz);
          vec3 lampPos = p + fwd * (facing > 0.0 ? 2.3 : -2.3) + right * lampSide;
          float fd = length(lampPos.xz - uFocus.xz);
          float fade = smoothstep(uRadius * 0.85, uRadius * 1.1, fd);
          vCol = facing > 0.0 ? vec3(2.4, 2.2, 1.9) : vec3(2.2, 0.08, 0.04);
          vCol *= fade * (0.6 + 0.4 * abs(facing));
          vec4 mv = viewMatrix * vec4(lampPos, 1.0);
          float dist = -mv.z;
          float sz = max(0.6, dist * 0.0035);
          vCol *= mix(1.0, 0.6 / sz, 0.5) * exp(-0.0016 * dist);
          mv.xy += position.xy * sz;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
          if (fade < 0.01) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vCol;
        void main() { float r = length(vUv - 0.5) * 2.0; float a = exp(-r * r * 9.0) * (1.0 - smoothstep(0.8, 1.0, r)); gl_FragColor = vec4(vCol * a, 1.0); }`,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    mesh.name = 'farTraffic';
    this.farMat = mat;
    return mesh;
  }

  // ---------------------------------------------------------------- geometry of lanes
  lanePos(axis, c, dir, lane, s, out) {
    const off = LANES[lane];
    if (axis === 'z') { out.x = c - dir * off; out.z = s; } else { out.x = s; out.z = c + dir * off; }
    return out;
  }

  roadValid(axis, s) {
    return axis === 'z' ? Math.abs(s) <= AVE_EXTENT : s >= ST_WEST && s <= ST_EAST + 1;
  }

  spawn(car, near) {
    const rand = this.rand;
    for (let tries = 0; tries < 30; tries++) {
      const axis = rand() < 0.55 ? 'z' : 'x';
      let c, s;
      if (axis === 'z') {
        const i = THREE.MathUtils.clamp(Math.round(this.focus.x / P + (rand() - 0.5) * 6.5), AVE_MIN, AVE_MAX);
        c = i * P;
        s = this.focus.z + (rand() - 0.5) * 2 * this.focusRadius;
      } else {
        const j = THREE.MathUtils.clamp(Math.round(this.focus.z / P + (rand() - 0.5) * 6.5), ST_MIN, ST_MAX);
        c = j * P;
        s = this.focus.x + (rand() - 0.5) * 2 * this.focusRadius;
      }
      if (!this.roadValid(axis, s)) continue;
      const local = ((s % P) + P) % P;
      if (local < 16 || local > P - 16) continue;
      const dir = rand() < 0.5 ? 1 : -1;
      let lane = car.type === 'bus' ? 1 : rand() < 0.5 ? 0 : 1;
      if (this.closedLane(axis, c, dir)) lane = 0;
      const pos = this.lanePos(axis, c, dir, lane, s, { x: 0, z: 0 });
      const dFocus = Math.hypot(pos.x - this.focus.x, pos.z - this.focus.z);
      if (near && dFocus > this.focusRadius) continue;
      if (!near && dFocus < 120 && tries < 25) continue;
      // keep clear of other cars
      let blocked = false;
      for (const o of this.cars) {
        if (!o.active || o === car) continue;
        if (Math.abs(o.x - pos.x) < 14 && Math.abs(o.z - pos.z) < 14) { blocked = true; break; }
      }
      if (this.obstacles) for (const ob of this.obstacles) if (Math.abs(ob.x - pos.x) < 30 && Math.abs(ob.z - pos.z) < 30) blocked = true;
      if (blocked) continue;
      Object.assign(car, { axis, c, dir, lane, s, v: car.vmax * (0.5 + rand() * 0.4), acc: 0, state: 'drive', decided: null, turn: null, active: true, x: pos.x, z: pos.z });
      car.yaw = axis === 'z' ? (dir > 0 ? 0 : Math.PI) : (dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      return true;
    }
    car.active = false;
    return false;
  }

  setFocus(p) { this.focus.copy(p); }

  init() {
    for (const car of this.cars) if (car.id < (this.limit ?? Infinity)) this.spawn(car, true);
  }

  nextIntersection(car) {
    const { axis, s, dir } = car;
    const eps = 0.5;
    const I = dir > 0 ? Math.ceil((s + 13 + eps) / P) * P : Math.floor((s - 13 - eps) / P) * P;
    if (axis === 'z') { const j = I / P; if (j < ST_MIN || j > ST_MAX) return null; return { I, i: Math.round(car.c / P), j }; }
    const i = I / P; if (i < AVE_MIN || i > AVE_MAX) return null; return { I, i, j: Math.round(car.c / P) };
  }

  decide(car, inter) {
    const rand = this.rand;
    const opts = [];
    const canStraight = !(car.axis === 'x' && car.dir > 0 && inter.i === AVE_MAX);
    if (canStraight) opts.push(['straight', car.type === 'bus' ? 10 : 6]);
    // right turn from the outer lane, left from the inner lane
    const rightDir = car.axis === 'z' ? { axis: 'x', dir: -car.dir } : { axis: 'z', dir: car.dir };
    const leftDir = car.axis === 'z' ? { axis: 'x', dir: car.dir } : { axis: 'z', dir: -car.dir };
    const ok = (nd) => (nd.axis === 'x' ? !(nd.dir > 0 && inter.i >= AVE_MAX) : true);
    if (car.lane === 1 && ok(rightDir)) opts.push(['right', canStraight ? 2.2 : 5]);
    if (car.lane === 0 && ok(leftDir) && car.type !== 'bus') opts.push(['left', canStraight ? 1.6 : 5]);
    if (!opts.length) {
      // forced turn but wrong lane: use whichever turn is possible
      if (ok(rightDir)) opts.push(['right', 1]); else opts.push(['left', 1]);
    }
    const action = rand.weighted(opts);
    car.decided = { ...inter, action, nd: action === 'right' ? rightDir : action === 'left' ? leftDir : null };
  }

  startTurn(car) {
    const d = car.decided;
    const nd = d.nd;
    const newC0 = car.axis === 'z' ? d.j * P : d.i * P;
    const newLane = d.action === 'right' && !this.closedLane(nd.axis, newC0, nd.dir) ? 1 : 0;
    const p0 = this.lanePos(car.axis, car.c, car.dir, car.lane, car.s, { x: 0, z: 0 });
    const newC = car.axis === 'z' ? d.j * P : d.i * P;
    const Inew = car.axis === 'z' ? d.i * P : d.j * P;
    const exitS = Inew + nd.dir * 10;
    const p2 = this.lanePos(nd.axis, newC, nd.dir, newLane, exitS, { x: 0, z: 0 });
    const p1 = car.axis === 'z' ? { x: p0.x, z: p2.z } : { x: p2.x, z: p0.z };
    let len = 0, prev = p0;
    for (let k = 1; k <= 10; k++) {
      const t = k / 10;
      const q = { x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, z: (1 - t) * (1 - t) * p0.z + 2 * (1 - t) * t * p1.z + t * t * p2.z };
      len += Math.hypot(q.x - prev.x, q.z - prev.z);
      prev = q;
    }
    car.turn = { p0, p1, p2, len, d: 0, nd, newC, newLane, exitS, entryS: car.s };
    car.state = 'turn';
  }

  // outer westbound lane of Bay St is closed for road works
  closedLane(axis, c, dir) { return axis === 'x' && c === 0 && dir === -1; }

  laneKey(axis, c, dir, lane) { return `${axis}${c}:${dir}:${lane}`; }

  update(dt, time) {
    if (dt <= 0) return;
    const lanes = this.laneMap;
    for (const list of lanes.values()) list.length = 0;
    const push = (key, car, s) => {
      let l = lanes.get(key);
      if (!l) { l = []; lanes.set(key, l); }
      l.push({ car, s });
    };
    for (const car of this.cars) {
      if (!car.active) continue;
      if (car.state === 'drive') push(this.laneKey(car.axis, car.c, car.dir, car.lane), car, car.s);
      else {
        const t = car.turn;
        push(this.laneKey(car.axis, car.c, car.dir, car.lane), car, t.entryS + car.dir * t.d);
        push(this.laneKey(t.nd.axis, t.newC, t.nd.dir, t.newLane), car, t.exitS - t.nd.dir * (t.len - t.d));
      }
    }
    for (const [key, list] of lanes) {
      const dir = key.includes(':1:') && !key.includes(':-1:') ? 1 : -1;
      list.sort((a, b) => (a.s - b.s) * dir);
    }

    const despawnR = this.focusRadius * 1.25;
    for (const car of this.cars) {
      if (!car.active) { if (car.id < (this.limit ?? Infinity) && this.rand() < 0.05) this.spawn(car, false); continue; }
      const fd = Math.hypot(car.x - this.focus.x, car.z - this.focus.z);
      if (fd > despawnR) { this.spawn(car, false); continue; }

      // ---- leader in own (or target) lane
      let gap = 999, vLead = car.vmax;
      const key = car.state === 'drive' ? this.laneKey(car.axis, car.c, car.dir, car.lane) : this.laneKey(car.turn.nd.axis, car.turn.newC, car.turn.nd.dir, car.turn.newLane);
      const myS = car.state === 'drive' ? car.s : car.turn.exitS - car.turn.nd.dir * (car.turn.len - car.turn.d);
      const dirL = car.state === 'drive' ? car.dir : car.turn.nd.dir;
      const list = lanes.get(key);
      if (list) {
        for (let k = 0; k < list.length; k++) {
          const e = list[k];
          if (e.car === car) continue;
          const ds = (e.s - myS) * dirL;
          if (ds > 0 && ds < gap + (car.len + e.car.len) / 2) { gap = ds - (car.len + e.car.len) / 2; vLead = e.car.v; }
        }
      }
      // ---- player / scripted obstacles in the lane ahead
      if (this.obstacles) for (const ob of this.obstacles) {
        const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw);
        const dx = ob.x - car.x, dz = ob.z - car.z;
        const ahead = dx * fx + dz * fz;
        const lat = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 45 && lat < 2.4) {
          const g = ahead - car.len / 2 - 2.8;
          if (g < gap) { gap = Math.max(0.01, g); vLead = ob.v; }
        }
      }
      // ---- intersection logic
      let v0 = car.vmax * (car.axis === 'z' && car.c === AVE_MAX * P ? 0.7 : 1);
      if (car.wild || car.police) v0 = 21;
      if (car.state === 'drive') {
        const inter = this.nextIntersection(car);
        if (inter) {
          const dCenter = (inter.I - car.s) * car.dir;
          if (!car.decided && dCenter < 60) this.decide(car, inter);
          const stopLine = dCenter - 13.6;
          if (car.decided && stopLine > -0.5) {
            const st = signalState(inter.i, inter.j, time, car.axis);
            const comfortable = stopLine > (car.v * car.v) / (2 * 3.5);
            if (!car.wild && !car.police && (st === 2 || (st === 1 && comfortable))) {
              const g = stopLine - car.len / 2;
              if (g < gap) { gap = Math.max(0.01, g); vLead = 0; }
            }
          }
          if (car.decided && car.decided.action !== 'straight') {
            v0 = Math.min(v0, Math.max(5.5, 5.5 + (dCenter - 14) * 0.25));
            if (dCenter <= 10.2) this.startTurn(car);
          }
          if (car.decided && dCenter < -13) car.decided = null;
        } else if (!this.roadValid(car.axis, car.s + car.dir * 5)) {
          this.spawn(car, false);
          continue;
        }
      } else {
        v0 = Math.min(v0, car.decided?.action === 'right' ? 5.5 : 7.5);
      }
      // ---- IDM
      const a = 1.8, b = 3.2, T = 1.15, s0 = 2.4;
      const v = car.v;
      const sStar = s0 + Math.max(0, v * T + (v * (v - vLead)) / (2 * Math.sqrt(a * b)));
      let acc = a * (1 - Math.pow(v / v0, 4) - Math.pow(sStar / Math.max(gap, 0.01), 2));
      if (gap < 0.3) acc = -9;
      acc = THREE.MathUtils.clamp(acc, -9, a);
      car.acc = THREE.MathUtils.lerp(car.acc, acc, 0.25);
      car.v = Math.max(0, v + acc * dt);
      const ds = car.v * dt;

      if (car.state === 'drive') {
        car.s += car.dir * ds;
        this.lanePos(car.axis, car.c, car.dir, car.lane, car.s, car);
        const targetYaw = car.axis === 'z' ? (car.dir > 0 ? 0 : Math.PI) : (car.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
        car.yaw = targetYaw;
      } else {
        const t = car.turn;
        t.d += ds;
        const u = Math.min(1, t.d / t.len);
        const { p0, p1, p2 } = t;
        const x = (1 - u) * (1 - u) * p0.x + 2 * (1 - u) * u * p1.x + u * u * p2.x;
        const z = (1 - u) * (1 - u) * p0.z + 2 * (1 - u) * u * p1.z + u * u * p2.z;
        const tx = 2 * (1 - u) * (p1.x - p0.x) + 2 * u * (p2.x - p1.x);
        const tz = 2 * (1 - u) * (p1.z - p0.z) + 2 * u * (p2.z - p1.z);
        car.x = x; car.z = z;
        car.yaw = Math.atan2(tx, tz);
        if (u >= 1) {
          car.axis = t.nd.axis; car.dir = t.nd.dir; car.c = t.newC; car.lane = t.newLane;
          car.s = t.exitS + car.dir * (t.d - t.len);
          car.state = 'drive';
          car.turn = null;
          car.decided = null;
        }
      }
      car.brake = car.acc < -0.6 || car.v < 0.3;
      car.pitch = THREE.MathUtils.lerp(car.pitch, THREE.MathUtils.clamp(-car.acc * 0.006, -0.03, 0.03), 0.1);
    }
  }

  // Upload transforms, light states, glows and light-rig entries.
  render(time, glows, camera) {
    const cam = camera.position;
    this.dynLights.length = 0;
    this.farMat.uniforms.uFocus.value.copy(this.focus);
    this.farMat.uniforms.uRadius.value = this.focusRadius;
    let li = 0, ti = 0;
    const pool = this.lightPool || (this.lightPool = []);
    const tpool = this.tailPool || (this.tailPool = []);
    // Compact visible cars into contiguous instance slots so the GPU only
    // draws what exists; far cars are handed over to the GPU light streams.
    for (const n of TYPE_NAMES) this.meshes[n].next = 0;
    let wi = 0, si = 0, pw = 0;
    const off = _c.setRGB(0.02, 0.02, 0.02).clone(), offTail = new THREE.Color(0.06, 0, 0);
    for (const s of this.parked) {
      const dx = s.x - cam.x, dz = s.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 260 * 260 || s.taken) continue;
      const m = this.meshes[s.type];
      const k = m.next++;
      for (const part of ['body', 'glass', 'dark', 'head', 'tail', 'cabin']) if (m[part]) m[part].setMatrixAt(k, s.matrix);
      m.body.setColorAt(k, s.paint);
      m.head.setColorAt(k, off);
      m.tail.setColorAt(k, offTail);
      _e.set(0, s.yaw, 0); _q.setFromEuler(_e); _p.set(s.x, s.y + 0.02, s.z);
      const t = TYPES[s.type];
      _m.compose(_p, _q, _sh.set(t.W + 0.5, 1, t.L + 0.6));
      this.shadows.setMatrixAt(si++, _m);
      if (d2 < 110 * 110) for (const w of this.models[s.type].wheels) this.parkedWheels.setMatrixAt(pw++, wheelMatrix(s.matrix, w, this.models[s.type].wr, 0, 0));
    }
    this.parkedWheels.count = pw;
    this.parkedWheels.instanceMatrix.needsUpdate = true;
    for (const car of this.cars) {
      const m = this.meshes[car.type];
      if (!car.active) continue;
      const cdx = car.x - cam.x, cdz = car.z - cam.z;
      if (cdx * cdx + cdz * cdz > 400 * 400) continue;
      car.slot = m.next++;
      m.body.setColorAt(car.slot, car.paint);
      if (m.cabin) m.cabin.setColorAt(car.slot, _c.setRGB(1.3, 1.25, 1.1));
      _e.set(0, car.yaw, 0);
      _q.setFromEuler(_e);
      _p.set(car.x, this.groundAt(car) + 0.02, car.z);
      _m.compose(_p, _q, _sh.set(this.models[car.type].W + 0.5, 1, car.len + 0.6));
      this.shadows.setMatrixAt(si++, _m);
      _e.set(car.pitch, car.yaw, 0, 'YXZ');
      _q.setFromEuler(_e);
      _p.set(car.x, 0.0, car.z);
      _m.compose(_p, _q, _s);
      for (const part of ['body', 'glass', 'dark', 'head', 'tail', 'cabin']) if (m[part]) m[part].setMatrixAt(car.slot, _m);
      const model = this.models[car.type];
      car.spin = ((car.spin || 0) + (car.v * (time - (car.lastT ?? time))) / model.wr) % (Math.PI * 2);
      car.lastT = time;
      const steer = car.state === 'turn' ? (car.decided?.action === 'left' ? 0.42 : -0.5) : 0;
      car.steer = THREE.MathUtils.lerp(car.steer || 0, steer, 0.12);
      if (cdx * cdx + cdz * cdz < 160 * 160) for (const w of model.wheels) this.wheels.setMatrixAt(wi++, wheelMatrix(_m, w, model.wr, car.spin, w.front ? car.steer : 0));
      const hi = car.led ? 7 : 5.5;
      m.head.setColorAt(car.slot, car.led ? _c.setRGB(hi * 0.9, hi * 0.95, hi) : _c.setRGB(hi, hi * 0.9, hi * 0.7));
      const tk = car.brake ? 7 : 2.2;
      m.tail.setColorAt(car.slot, _c.setRGB(tk, tk * 0.04, tk * 0.02));

      const sy = Math.sin(car.yaw), cy = Math.cos(car.yaw);
      const hl = car.len / 2;
      const W = this.models[car.type].W;
      const dx = car.x - cam.x, dz = car.z - cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < 420 * 420) {
        // daylight: headlights are small points and light no road; tails stay visible
        const nk = this.lightsOn ?? 1, hk = 0.18 + 0.82 * nk, tkk = 0.55 + 0.45 * nk;
        // glows: headlights, tail lights, blinkers
        const hy = car.type === 'bus' ? 0.95 : car.type === 'suv' || car.type === 'pickup' ? 0.95 : 0.75;
        for (const s of [-1, 1]) {
          const ox = cy * s * (W / 2 - 0.3), oz = -sy * s * (W / 2 - 0.3);
          glows.add(car.x + sy * (hl + 0.1) + ox, hy, car.z + cy * (hl + 0.1) + oz, (car.led ? 0.9 : 1.0) * hk, (car.led ? 0.95 : 0.88) * hk, (car.led ? 1.1 : 0.7) * hk, 0.42 * (0.5 + 0.5 * nk), 0);
          glows.add(car.x - sy * (hl + 0.05) + ox, hy + 0.1, car.z - cy * (hl + 0.05) + oz, (car.brake ? 2.2 : 0.8) * tkk, 0.02, 0.01, car.brake ? 0.5 : 0.35, 0);
        }
        // tyre spray off the wet road, lit faintly by the car's own lamps
        if (car.v > 7 && d2 < 160 * 160) {
          const k = Math.min(1, (car.v - 7) / 8) * 0.22 * nk;
          for (const s of [-1, 1]) {
            const ox = cy * s * (W / 2 - 0.2), oz = -sy * s * (W / 2 - 0.2);
            glows.add(car.x - sy * (hl + 0.6) + ox, 0.35, car.z - cy * (hl + 0.6) + oz, k * 1.1, k * 0.55, k * 0.5, 1.6, 0);
          }
        }
        const blinking = (car.decided && car.decided.action !== 'straight') || car.state === 'turn';
        if (blinking && ((time + car.blinkPhase) % 0.8) < 0.4) {
          const s = car.decided?.action === 'left' ? 1 : -1;
          const ox = cy * s * (W / 2), oz = -sy * s * (W / 2);
          glows.add(car.x + sy * hl + ox, hy, car.z + cy * hl + oz, 2.2, 1.0, 0.05, 0.4, 0);
          glows.add(car.x - sy * hl + ox, hy + 0.1, car.z - cy * hl + oz, 2.2, 1.0, 0.05, 0.4, 0);
        }
        // light rig: headlight beam (spot) + tail glow (point)
        const e = pool[li] || (pool[li] = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), color: [1, 0.92, 0.8], cos: 0.86, intensity: 0, priority: 1.4 });
        li++;
        e.pos.set(car.x + sy * (hl + 0.2), hy, car.z + cy * (hl + 0.2));
        e.dir.set(sy, -0.12, cy).normalize();
        e.intensity = (car.led ? 1700 : 1300) * nk * nk;
        e.color = car.led ? LED_COL : HAL_COL;
        e.cos = 0.84;
        e.priority = 1.4;
        this.dynLights.push(e);
        if (d2 < 120 * 120) {
          const t = tpool[ti] || (tpool[ti] = { pos: new THREE.Vector3(), dir: null, color: TAIL_COL, cos: -2, intensity: 0, priority: 0.5 });
          ti++;
          t.pos.set(car.x - sy * (hl + 0.4), 0.8, car.z - cy * (hl + 0.4));
          t.intensity = car.brake ? 14 : 5;
          t.priority = 0.5;
          this.dynLights.push(t);
        }
      }
    }
    this.shadows.count = si;
    this.wheels.count = wi;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.wheels.instanceMatrix.needsUpdate = true;
    for (const n of TYPE_NAMES) {
      const m = this.meshes[n];
      for (const part of ['body', 'glass', 'dark', 'head', 'tail', 'cabin']) if (m[part]) { m[part].count = m.next; m[part].instanceMatrix.needsUpdate = true; }
      if (m.body.instanceColor) m.body.instanceColor.needsUpdate = true;
      if (m.cabin?.instanceColor) m.cabin.instanceColor.needsUpdate = true;
      if (m.head.instanceColor) m.head.instanceColor.needsUpdate = true;
      if (m.tail.instanceColor) m.tail.instanceColor.needsUpdate = true;
    }
  }

  groundAt() { return 0; }

  // Nearest active car to a point, optionally with a preferred heading.
  pickCar(near, filter) {
    let best = null, bd = Infinity;
    for (const c of this.cars) {
      if (!c.active || (filter && !filter(c))) continue;
      const d = Math.hypot(c.x - near.x, c.z - near.z);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
}

const _wm = new THREE.Matrix4();
const _wq = new THREE.Quaternion();
const _we = new THREE.Euler();
const _wp = new THREE.Vector3();
const _ws = new THREE.Vector3();
function wheelMatrix(carM, w, r, spin, steer) {
  const left = w.x < 0;
  _we.set(left ? -spin : spin, (left ? Math.PI : 0) + steer, 0, 'YXZ');
  _wq.setFromEuler(_we);
  _wp.set(w.x, w.y, w.z);
  _ws.set(r * 0.62, r, r);
  _wm.compose(_wp, _wq, _ws);
  return _wm.premultiply(carM);
}

const LED_COL = [0.9, 0.95, 1.0];
const HAL_COL = [1.0, 0.86, 0.66];
const TAIL_COL = [1.0, 0.05, 0.02];
void PROMENADE;
