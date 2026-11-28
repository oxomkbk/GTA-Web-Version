import * as THREE from 'three';

// ----------------------------------------------------------------------------
// VehicleEntry: getting in and out of the player's car as one continuous
// action instead of a teleport.
//
//   enter: walk to the driver's door (around the car if needed) → reach for
//          the handle → the door swings open on its hinge → step in and sit
//          → the door closes → driving.
//   exit:  door opens → step out beside the sill → door closes → on foot.
//
// The sequence owns input while it runs (moving during the walk cancels it),
// keeps the hero out of the car's collision only while stepping through the
// door, and hands the camera over with the usual mode blend. While driving
// the hero stays visible in the seat: HumanRig poses the body (pelvis on the
// cushion, feet in the footwell, hands on the wheel).
//
// Car geometry comes from the car itself: the modelled hero car's door meshes
// get a hinge pivot at their front edge; procedural cars use their spec
// (cabin front, belt line, width) and simply have no swinging door.
// ----------------------------------------------------------------------------

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export class VehicleEntry {
  constructor(app) {
    this.app = app;
    this.seq = null;      // running sequence
    this.seated = false;  // hero sitting in the player's car
    this.door = 0;        // driver's door opening 0..1
  }

  get busy() { return !!this.seq; }

  // ------------------------------------------------------------ car geometry (car-body local space)
  layout() {
    const P = this.app.player;
    const key = P.hero ? 'hero' : P.vid;
    if (this.geo?.key === key && this.geo.inst === (P.hero || P.model)) return this.geo;
    let g;
    if (P.hero) {
      const H = P.hero;
      const eye = H.eye.clone();
      const side = Math.sign(eye.x) || 1;
      if (!H.doorPivot) this.rigDoor(H, side);
      const steer = H.body.getObjectByName('InteriorSteeringCylinder');
      g = {
        side,
        seat: V3(eye.x, eye.y - 0.62, eye.z - 0.14),
        eye,
        // ankles just behind the real pedals: right foot on the accelerator
        feet: H.pedals || [V3(eye.x - 0.11, eye.y - 0.85, eye.z + 0.72), V3(eye.x + 0.11, eye.y - 0.85, eye.z + 0.72)],
        wheel: H.wheelCenter || eye.clone().add(V3(0, -0.36, 0.36)),
        wheelR: H.wheelR || 0.17,
        steerObj: steer,
        door: H.doorPivot, doorHinge: H.doorHinge, handle: H.doorHandle, doors: H.doors || {},
        halfW: (this.app.heroCar?.size.x || 2) / 2 - 0.1, halfL: (this.app.heroCar?.size.z || 4.4) / 2,
      };
    } else {
      const S = P.spec, W = S.W || 1.9, belt = S.belt ?? 0.8, cabF = S.cabF ?? 0.4;
      const ex = -0.36 * W / 2, side = Math.sign(ex);
      const eye = V3(ex, belt + 0.66, cabF - 0.35);
      g = {
        side, eye,
        seat: V3(ex, belt - 0.02, cabF - 0.85),
        feet: [V3(ex - 0.11, belt - 0.42, cabF - 0.02), V3(ex + 0.11, belt - 0.42, cabF - 0.02)],
        wheel: V3(ex, belt + 0.28, cabF - 0.45), wheelR: 0.17,
        door: null, doors: {}, doorHinge: V3(side * W / 2, belt - 0.2, cabF - 0.1), handle: V3(side * (W / 2 + 0.02), belt - 0.12, cabF - 0.55),
        halfW: W / 2, halfL: (S.L || 4.4) / 2,
      };
    }
    g.key = key; g.inst = P.hero || P.model;
    // where the hero stands to open the door: outside the sill, behind the hinge
    g.standFor = (sd) => V3(sd * (g.halfW + 0.55), 0, g.seat.z + 0.05);
    g.stand = g.standFor(g.side);
    this.geo = g;
    if (!this.useSide) this.useSide = g.side;
    return g;
  }

  // is a world point a place a person can stand (no building, no other car, same ground level)?
  standable(p) {
    const A = this.app, L = A.layout;
    const q = V3(p.x, 0.9, p.z);
    L.resolve(q, 0.34);
    if (Math.hypot(q.x - p.x, q.z - p.z) > 0.04) return false;
    const gy = L.groundY(p.x, p.z), cy = L.groundY(A.player.pos.x, A.player.pos.z);
    if (Math.abs(gy - cy) > 0.45 || gy < -0.3) return false;
    const inCar = (c, x, z, yaw, len, hw) => {
      const dx = p.x - x, dz = p.z - z, s = Math.sin(yaw), co = Math.cos(yaw);
      const lx = dx * co - dz * s, lz = dx * s + dz * co;
      return Math.abs(lx) < hw + 0.3 && Math.abs(lz) < len / 2 + 0.3;
    };
    for (const c of A.traffic.cars) if (c.active && Math.abs(c.x - p.x) < 6 && Math.abs(c.z - p.z) < 6 && inCar(c, c.x, c.z, c.yaw, c.len, 1.0)) return false;
    for (const c of A.traffic.parked) if (!c.taken && Math.abs(c.x - p.x) < 6 && Math.abs(c.z - p.z) < 6 && inCar(c, c.x, c.z, c.yaw, c.len || 4.4, 1.0)) return false;
    return true;
  }

  // the door to use: a clear side with a short walk (the driver's side preferred)
  chooseSide(from) {
    const A = this.app, P = A.player, g = this.geo;
    P.root.updateMatrixWorld(true);
    const opts = [];
    for (const sd of [g.side, -g.side]) {
      const w = g.standFor(sd).applyMatrix4(P.root.matrixWorld);
      if (!this.standable(w)) continue;
      const inv = new THREE.Matrix4().copy(P.root.matrixWorld).invert();
      const local = from.clone().applyMatrix4(inv);
      const sameSide = Math.sign(local.x) === sd && Math.abs(local.x) > g.halfW * 0.8;
      const cost = from.distanceTo(w) + (sameSide ? 0 : g.halfL * 1.4) + (sd === g.side ? 0 : 0.8);
      opts.push({ sd, w, cost, sameSide });
    }
    opts.sort((a, b) => a.cost - b.cost);
    return opts[0] || null;
  }

  // give the hero car's driver door a hinge: every door part swings together
  rigDoor(H, side) {
    const body = H.body;
    body.updateMatrixWorld(true);
    const parts = [];
    body.traverse((o) => { if (o.isMesh && /^(Body|Interior)Door[LR]/.test(o.name)) parts.push(o); });
    const inv = new THREE.Matrix4().copy(body.matrixWorld).invert();
    const groups = { L: [], R: [] };
    for (const o of parts) groups[/Door([LR])/.exec(o.name)[1]].push(o);
    const centre = (list) => { const b = new THREE.Box3(); for (const o of list) b.union(new THREE.Box3().setFromObject(o)); return b.applyMatrix4(inv); };
    // pick the door on the driver's side (same sign of x as the seat)
    const bl = groups.L.length ? centre(groups.L) : null, br = groups.R.length ? centre(groups.R) : null;
    const cx = (b) => (b ? b.getCenter(V3()).x : 0);
    const pick = bl && Math.sign(cx(bl)) === side ? 'L' : br && Math.sign(cx(br)) === side ? 'R' : null;
    // steering wheel rim (for the hands)
    const sw = body.getObjectByName('InteriorSteeringWheel01') || body.getObjectByName('InteriorSteeringCylinder');
    if (sw) {
      const b = new THREE.Box3().setFromObject(sw).applyMatrix4(inv);
      H.wheelCenter = b.getCenter(V3());
      const s = b.getSize(V3());
      H.wheelR = Math.max(0.12, Math.min(0.2, Math.max(s.x, s.y) / 2 - 0.01));
    }
    // pedals: the right foot on the accelerator, the left beside the brake
    const pa = body.getObjectByName('InteriorPedalAccel'), pb = body.getObjectByName('InteriorPedalBrake');
    if (pa && pb) {
      const ca = new THREE.Box3().setFromObject(pa).applyMatrix4(inv).getCenter(V3());
      const cb = new THREE.Box3().setFromObject(pb).applyMatrix4(inv).getCenter(V3());
      const r = ca.x < cb.x ? ca : cb, l = ca.x < cb.x ? cb : ca; // the hero's right is −x
      H.pedals = [r.clone().add(V3(0, 0.06, -0.14)), l.clone().add(V3(0.06, 0.04, -0.2))];
    }
    // both doors get a hinge: the hero uses whichever side is clear
    H.doors = {};
    for (const [key, box] of [['L', bl], ['R', br]]) {
      if (!box || !groups[key].length) continue;
      const sx = Math.sign(cx(box)) || (key === 'L' ? 1 : -1);
      const hinge = V3(sx > 0 ? box.max.x : box.min.x, (box.min.y + box.max.y) / 2, box.max.z - 0.04);
      const pivot = new THREE.Group();
      pivot.position.copy(hinge);
      body.add(pivot);
      pivot.updateMatrixWorld(true);
      for (const o of groups[key]) pivot.attach(o);
      H.doors[sx] = { pivot, hinge };
    }
    H.doorPivot = H.doors[side]?.pivot || null;
    H.doorHinge = H.doors[side]?.hinge || null;
    void pick;
  }

  // car-body local → world
  toWorld(v, out = V3()) { return out.copy(v).applyMatrix4(this.app.player.body.matrixWorld); }

  setDoor(k) {
    this.door = k;
    const g = this.geo;
    const sd = this.useSide || g?.side || 1;
    const d = g?.doors?.[sd]?.pivot;
    if (!d) return;
    // the rear edge swings outward: the angle's sign follows the side
    d.rotation.y = -sd * 1.08 * sstep(0, 1, k);
  }

  // ------------------------------------------------------------ sequences
  enter(onDone) {
    const A = this.app, P = A.player, h = A.hero;
    if (this.seq) return;
    P.root.updateMatrixWorld(true);
    const g = this.layout();
    const pick = this.chooseSide(h.pos);
    this.useSide = pick ? pick.sd : g.side;
    // path: round the nose or tail only when the chosen door is on the far side,
    // and only through clear ground; otherwise blend straight to the door
    const inv = new THREE.Matrix4().copy(P.root.matrixWorld).invert();
    const local = h.pos.clone().applyMatrix4(inv);
    const sd = this.useSide;
    const pts = [];
    let walk = !!pick;
    if (pick && !pick.sameSide) {
      const endZ = local.z > 0 ? g.halfL + 0.9 : -g.halfL - 0.9;
      const corner = [];
      if (Math.sign(local.x) !== sd) corner.push(V3(-sd * (g.halfW + 0.8), 0, endZ));
      corner.push(V3(sd * (g.halfW + 0.8), 0, endZ));
      const cw = corner.map((p) => p.applyMatrix4(P.root.matrixWorld));
      if (cw.every((p) => this.standable(p))) pts.push(...cw); else walk = false;
    }
    if (pick) pts.push(pick.w.clone());
    const len = pts.reduce((acc, p, i) => acc + p.distanceTo(i ? pts[i - 1] : h.pos), 0);
    if (len > 9) walk = false; // never a long detour: step straight to the door instead
    this.seq = walk
      ? { kind: 'enter', t: 0, phase: 'walk', path: pts, i: 0, onDone, start: h.pos.clone(), timeout: 0, best: Infinity, still: 0 }
      : { kind: 'enter', t: 0, phase: 'blend', onDone, from: h.pos.clone() };
    A.input.block('vehicle', true);
    h.crouch = false;
    A.combat.equip?.('unarmed');
  }

  exit(onDone) {
    const A = this.app;
    if (this.seq) return;
    const g = this.layout();
    A.player.root.updateMatrixWorld(true);
    // step out where there is room: the driver's side, else the other door
    const clear = (sd) => this.standable(g.standFor(sd).applyMatrix4(A.player.root.matrixWorld));
    this.useSide = clear(g.side) ? g.side : clear(-g.side) ? -g.side : g.side;
    this.seq = { kind: 'exit', t: 0, phase: 'open', onDone };
    A.input.block('vehicle', true);
  }

  cancel() {
    const A = this.app, s = this.seq;
    if (!s) return;
    this.seq = null;
    A.hero.autoMove = null; A.hero.ghost = false; A.hero.sitting = false;
    A.input.block('vehicle', false);
    this.setDoor(0);
  }

  // ------------------------------------------------------------ per frame
  update(dt) {
    const A = this.app, s = this.seq;
    // the door closes on its own once nothing holds it open
    if (!s && this.door > 0) this.setDoor(Math.max(0, this.door - dt / 0.35));
    if (!s) return;
    const P = A.player, h = A.hero, g = this.geo;
    P.root.updateMatrixWorld(true);
    s.t += dt;
    const face = (yaw, k) => { const d = wrap(yaw - h.yaw) * Math.min(1, dt * k); h.yaw += THREE.MathUtils.clamp(d, -3.2 * dt, 3.2 * dt); };
    const carYaw = P.yaw;
    if (s.kind === 'enter') {
      if (s.phase === 'walk') {
        s.timeout += dt;
        // pressing a movement key gives control back
        const ax = A.input.rawAxis?.();
        if (ax && (Math.abs(ax.f) + Math.abs(ax.r)) > 0.5 && s.t > 0.25) { this.cancel(); return; }
        const tgt = s.path[s.i];
        const dx = tgt.x - h.pos.x, dz = tgt.z - h.pos.z, d = Math.hypot(dx, dz);
        // watchdog: no progress for 0.6 s (something in the way) - stop walking, step to the door
        if (d < s.best - 0.05) { s.best = d; s.still = 0; } else s.still += dt;
        if (s.still > 0.6 || s.timeout > 6) { h.autoMove = null; h.vel.set(0, 0, 0); s.phase = 'blend'; s.t = 0; s.from = h.pos.clone(); return; }
        if (d < 0.18) {
          if (s.i < s.path.length - 1) { s.i++; s.best = Infinity; s.still = 0; }
          else { s.phase = 'open'; s.t = 0; h.autoMove = null; h.vel.set(0, 0, 0); s.from = h.pos.clone(); }
        } else {
          // ease off while the body is still turning toward the next leg
          const turn = Math.abs(wrap(Math.atan2(dx, dz) - h.yaw));
          const sp = Math.min(2.2, d * 4) * (turn > 1.2 ? 0.35 : 1);
          h.autoMove = { x: (dx / d) * sp, z: (dz / d) * sp };
        }
        return;
      }
      if (s.phase === 'blend') {
        // no clear walk: glide to the door (ghosted) instead of fighting obstacles
        h.ghost = true; h.autoMove = null; h.vel.set(0, 0, 0);
        const want = this.toWorld(g.standFor(this.useSide));
        const k = sstep(0, 0.45, s.t);
        h.pos.x = s.from.x + (want.x - s.from.x) * k; h.pos.z = s.from.z + (want.z - s.from.z) * k;
        face(carYaw + (this.useSide > 0 ? -Math.PI / 2 : Math.PI / 2) * 0.55, 8);
        if (s.t > 0.45) { s.phase = 'open'; s.t = 0; }
        return;
      }
      if (s.phase === 'open') {
        // square up to the door and pull it open (the right hand reaches the handle)
        const want = this.toWorld(g.standFor(this.useSide));
        h.pos.x += (want.x - h.pos.x) * Math.min(1, dt * 8); h.pos.z += (want.z - h.pos.z) * Math.min(1, dt * 8);
        face(carYaw + (this.useSide > 0 ? -Math.PI / 2 : Math.PI / 2) * 0.55, 8);
        if (s.t < 0.05) A.rig?.reach?.();
        this.setDoor(sstep(0.2, 0.75, s.t));
        if (s.t > 0.75) { s.phase = 'sit'; s.t = 0; s.from = h.pos.clone(); s.fromYaw = h.yaw; h.ghost = true; }
        return;
      }
      if (s.phase === 'sit') {
        // step in: through the opening, turning to face forward, down onto the seat
        const k = sstep(0, 0.85, s.t);
        const seatW = this.toWorld(g.seat);
        const mid = this.toWorld(V3(this.useSide * (g.halfW - 0.1), 0, g.seat.z));
        const a = k < 0.5 ? s.from.clone().lerp(mid, k * 2) : mid.clone().lerp(seatW, (k - 0.5) * 2);
        h.pos.x = a.x; h.pos.z = a.z;
        h.yaw = s.fromYaw + wrap(carYaw - s.fromYaw) * k;
        h.sitting = k > 0.5;
        this.seatK = k;
        if (s.t > 0.85) { s.phase = 'close'; s.t = 0; this.seated = true; }
        return;
      }
      if (s.phase === 'close') {
        this.setDoor(1 - sstep(0, 0.4, s.t));
        if (s.t > 0.4) this.finish();
      }
      return;
    }
    // exit
    if (s.phase === 'open') {
      this.setDoor(sstep(0, 0.45, s.t));
      if (s.t > 0.45) { s.phase = 'out'; s.t = 0; this.seated = false; s.fromYaw = carYaw; h.ghost = true; }
      return;
    }
    if (s.phase === 'out') {
      const k = sstep(0, 0.8, s.t);
      const seatW = this.toWorld(g.seat), mid = this.toWorld(V3(this.useSide * (g.halfW - 0.1), 0, g.seat.z)), out = this.toWorld(g.standFor(this.useSide));
      const a = k < 0.5 ? seatW.lerp(mid, k * 2) : mid.lerp(out, (k - 0.5) * 2);
      h.pos.x = a.x; h.pos.z = a.z; h.pos.y = A.layout.groundY(a.x, a.z);
      h.yaw = s.fromYaw + (this.useSide > 0 ? -1 : 1) * 1.1 * Math.sin(k * Math.PI * 0.5) * (1 - k * 0.6);
      h.sitting = k < 0.4;
      this.seatK = 1 - k;
      if (s.t > 0.8) { s.phase = 'close'; s.t = 0; h.ghost = false; }
      return;
    }
    if (s.phase === 'close') {
      // step clear, push the door shut behind
      const f = V3(Math.sin(h.yaw), 0, Math.cos(h.yaw));
      h.pos.addScaledVector(f, dt * 0.6);
      this.setDoor(1 - sstep(0, 0.4, s.t));
      if (s.t > 0.4) this.finish();
    }
  }

  finish() {
    const A = this.app, s = this.seq;
    this.seq = null;
    A.hero.autoMove = null; A.hero.ghost = false;
    A.hero.sitting = false;
    A.input.block('vehicle', false);
    this.setDoor(0);
    s.onDone?.();
  }
}
