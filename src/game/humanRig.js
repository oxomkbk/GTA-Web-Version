import * as THREE from 'three';
import { vmGunGeometry } from './firstperson.js';
import { createLitMaterial } from '../render/materials.js';

// ----------------------------------------------------------------------------
// HumanRig: the equipment layer on top of a motion-captured HumanActor.
//
// Pipeline, every frame after the mixer has posed the skeleton:
//   1. lower body  - while aiming, the hips turn toward the direction of travel
//                    (strafe / backpedal) and the spine counter-turns, so the
//                    legs never moonwalk under a forward-facing torso
//   2. upper body  - the chest pitches with the aim, long guns blade the torso
//   3. weapon      - placed from the stance of its category (pistol, SMG,
//                    rifle, shotgun, phone) in an aim frame anchored on the
//                    shoulders: holstered → drawn → low ready → aimed, plus
//                    recoil and reload layers
//   4. hands       - two-bone IK puts each wrist where the weapon's grip frame
//                    wants it; elbows follow pole hints; the forearm takes part
//                    of the wrist twist; fingers curl around the grip
//
// Nothing here is a per-pose offset on one skeleton: hand axes, palm
// direction and bone lengths are measured from the avatar's own bind pose, so
// any Rocketbox (Biped) body - and any outfit swap - uses the same data.
// The weapon is driven by the stance, the hands follow the weapon (not the
// other way round), so the gun always sits in the hands and points at the aim.
// ----------------------------------------------------------------------------

const V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _e = V3(), _t = V3(), _p = V3(), _f = V3(), _u = V3(), _r = V3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _pq = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4();
const UP = V3(0, 1, 0);
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// Weapon data in gun space: +Z along the barrel, +Y up (sights), +X the gun's
// left side. Grips are palm centres (p) with finger direction (f) and palm
// normal (n). curl = per-finger curl (index..pinky), trig = trigger finger.
export const KINDS = {
  pistol: {
    cat: 'pistol', muzzle: 0.19, mag: [0, -0.1, -0.005], drawTime: 0.5,
    right: { p: [-0.021, -0.046, -0.014], f: [0, -0.3, 1], n: [1, 0, 0], curl: [0.55, 1.45, 1.5, 1.55], thumb: 0.5 },
    left: { p: [0.024, -0.072, 0.004], f: [0.25, -0.7, 0.67], n: [-1, 0, 0], curl: [1.2, 1.25, 1.3, 1.35], thumb: 0.3 },
  },
  smg: {
    cat: 'long', muzzle: 0.33, butt: -0.17, mag: [0, -0.1, 0.12], drawTime: 0.55,
    right: { p: [-0.022, -0.05, -0.016], f: [0, -0.35, 1], n: [1, 0, 0], curl: [0.55, 1.45, 1.5, 1.55], thumb: 0.5 },
    left: { p: [0.0, -0.022, 0.2], f: [-0.45, 0, 0.89], n: [0, 1, 0], curl: [1.15, 1.2, 1.25, 1.3], thumb: 0.6 },
  },
  shotgun: {
    cat: 'long', muzzle: 0.71, butt: -0.33, mag: [0, -0.04, 0.3], drawTime: 0.6,
    right: { p: [-0.022, -0.05, -0.034], f: [0, -0.35, 1], n: [1, 0, 0], curl: [0.55, 1.45, 1.5, 1.55], thumb: 0.5 },
    left: { p: [0.0, -0.043, 0.32], f: [-0.45, 0, 0.89], n: [0, 1, 0], curl: [1.1, 1.15, 1.2, 1.25], thumb: 0.6 },
  },
  rifle: {
    cat: 'long', muzzle: 0.69, butt: -0.34, mag: [0, -0.12, 0.16], drawTime: 0.6,
    right: { p: [-0.022, -0.06, -0.016], f: [0, -0.35, 1], n: [1, 0, 0], curl: [0.55, 1.45, 1.5, 1.55], thumb: 0.5 },
    left: { p: [0.0, -0.022, 0.26], f: [-0.45, 0, 0.89], n: [0, 1, 0], curl: [1.1, 1.15, 1.2, 1.25], thumb: 0.6 },
  },
  // a phone held up in both hands to frame a photo (photo mode, selfies of the city)
  phone: {
    cat: 'phone', muzzle: 0, drawTime: 0.4,
    right: { p: [-0.045, -0.03, 0.0], f: [0, 1, 0], n: [1, 0, 0], curl: [0.25, 0.45, 0.55, 0.65], thumb: 0.1 },
    left: { p: [0.045, -0.03, 0.0], f: [0, 1, 0], n: [-1, 0, 0], curl: [0.25, 0.45, 0.55, 0.65], thumb: 0.1 },
  },
};
for (const K of Object.values(KINDS)) for (const h of [K.right, K.left]) {
  h.p = V3(...h.p); h.n = V3(...h.n).normalize();
  h.f = V3(...h.f); h.f.addScaledVector(h.n, -h.f.dot(h.n)).normalize();
}

// gun-space basis of a grip as a rotation (columns: finger, side, normal)
function gripMatrix(g, right, out) {
  // right hand: N = S × F  →  S = F × N ;  left hand: N = F × S  →  S = N × F
  const s = right ? _a.crossVectors(g.f, g.n) : _a.crossVectors(g.n, g.f);
  return out.makeBasis(g.f, s.normalize(), g.n);
}

export class HumanRig {
  constructor(app) {
    this.app = app;
    this.actor = null;
    this.active = false;
    // weapons live in the world, placed by the stance; the hands follow them
    this.root = new THREE.Group();
    this.root.name = 'heroEquipment';
    app.scene.add(this.root);
    const L = app.lights;
    const metal = createLitMaterial(L, { color: 0x1b1d21, roughness: 0.34, metalness: 0.82, clearcoat: 0 }, { key: 'gun' });
    const poly = createLitMaterial(L, { color: 0x24231f, roughness: 0.66, metalness: 0.05, clearcoat: 0 }, { key: 'gun2' });
    this.guns = {};
    for (const k of ['pistol', 'smg', 'shotgun', 'rifle']) {
      // the first-person models, turned to barrel +Z
      const m = new THREE.Mesh(vmGunGeometry(k).rotateY(Math.PI), k === 'shotgun' ? poly : metal);
      m.castShadow = true;
      const g = new THREE.Group(); g.add(m); g.visible = false;
      this.root.add(g); this.guns[k] = g;
    }
    const phone = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.15, 0.009), createLitMaterial(L, { color: 0x141518, roughness: 0.3, metalness: 0.6, clearcoat: 0 }, { key: 'phone' }));
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.138), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.5, 0.62, 0.75), toneMapped: true }));
    screen.position.z = -0.0047; screen.rotation.y = Math.PI;
    phone.add(body, screen); phone.visible = false;
    this.root.add(phone); this.guns.phone = phone;
    // state
    this.kind = null;      // what is in (or being put into) the hands
    this.draw = 0;         // 0 holstered .. 1 in hand
    this.want = null;      // what the player has selected
    this.lastPistol = false;
    this.aimW = 0; this.longW = 0;
    this.legYaw = 0;
    this.kick = 0; this.kickV = 0;
    this.gunQ = new THREE.Quaternion(); this.gunP = V3();
    this._fwd = V3(); this._right = V3(); this._c = V3();
    this.crouchW = 0; this.landK = 0; this.airW = 0;
    this.inspectT = 0; this.reachT = 0;
    this._feet = [V3(), V3()];
  }

  // ------------------------------------------------------------ calibration
  attach(actor) {
    this.actor = actor;
    this.active = false;
    if (!actor?.model) return;
    const B = {};
    actor.model.traverse((o) => { if (o.isBone) B[o.name.replace(/^Bip01_?/, '')] = o; });
    const need = ['Pelvis', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'R_Thigh', 'R_Calf', 'R_Foot', 'L_Thigh', 'L_Calf', 'L_Foot', 'R_Clavicle', 'L_Clavicle', 'R_UpperArm', 'R_Forearm', 'R_Hand', 'L_UpperArm', 'L_Forearm', 'L_Hand'];
    if (need.some((n) => !B[n])) return;
    this.B = B;
    // bind-pose local rotations come from the skeleton's inverse bind matrices
    // (the live bones are never touched: the clip owns them)
    let skel = null;
    actor.model.traverse((o) => { if (o.isSkinnedMesh && !skel) skel = o.skeleton; });
    const bindQ = (bone) => {
      const i = skel ? skel.bones.indexOf(bone) : -1;
      const pi = skel && bone.parent?.isBone ? skel.bones.indexOf(bone.parent) : -1;
      if (i < 0 || pi < 0) return bone.quaternion.clone();
      const bw = _m.copy(skel.boneInverses[i]).invert();
      const pw = _m2.copy(skel.boneInverses[pi]); // = inverse of the parent bind world
      const local = pw.multiply(bw);
      const q = new THREE.Quaternion(); local.decompose(_a, q, _b);
      return q;
    };
    actor.model.updateMatrixWorld(true);
    const side = (s) => {
      const hand = B[`${s}_Hand`];
      const f2 = B[`${s}_Finger2`], f1 = B[`${s}_Finger1`], f4 = B[`${s}_Finger4`];
      const right = s === 'R';
      const F = f2.position.clone().normalize();
      const S = f1.position.clone().sub(f4.position);
      S.addScaledVector(F, -S.dot(F)).normalize();
      const N = right ? V3().crossVectors(S, F) : V3().crossVectors(F, S);
      // inverse of the bone-local basis (columns F, S, N)
      const inv = new THREE.Matrix4().makeBasis(F, S, N).invert();
      const palm = hand.getWorldPosition(V3()).distanceTo(f2.getWorldPosition(V3())) * 0.55;
      const fingers = [];
      for (const i of [1, 2, 3, 4]) {
        const chain = [B[`${s}_Finger${i}`], B[`${s}_Finger${i}1`], B[`${s}_Finger${i}2`]].filter(Boolean);
        fingers.push(chain.map((b) => ({ b, rest: bindQ(b) })));
      }
      const thumb = [B[`${s}_Finger0`], B[`${s}_Finger01`], B[`${s}_Finger02`]].filter(Boolean).map((b) => ({ b, rest: bindQ(b) }));
      const up = B[`${s}_UpperArm`], fo = B[`${s}_Forearm`];
      return { right, hand, up, fo, inv, palm, fingers, thumb, twistAxis: hand.position.clone().normalize(), handRest: bindQ(hand) };
    };
    this.R = side('R'); this.L = side('L');
    this.active = true;
  }

  setPistolModel(object) {
    const g = this.guns.pistol;
    g.clear();
    object.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    g.add(object);
  }

  fired() { this.kickV += 9; this.inspectT = 0; }
  inspect() { if (this.kind && this.kind !== 'phone' && this.draw > 0.95) this.inspectT = 1.9; }
  reach() { this.reachT = 0.55; }

  muzzleWorld(out) {
    const k = this.kind, K = KINDS[k];
    if (!K || !this.active) return null;
    return out.set(0, 0.024, K.muzzle).applyQuaternion(this.gunQ).add(this.gunP);
  }

  // ------------------------------------------------------------ per frame
  update(dt) {
    const A = this.app, hero = A.hero, C = A.combat;
    if (hero.char !== this.actor) this.attach(hero.char);
    if (!this.active) { for (const g of Object.values(this.guns)) g.visible = false; return; }
    const ch = this.actor;
    const visible = ch.root.visible && hero.visible;
    // what should be in the hands
    const photoPhone = A.mode === 'photo' || (A.game.photoView && !A.heroCam.firstPerson);
    const sel = photoPhone ? 'phone' : C.armed && !hero.sitting && !hero.down && !A.game.dialogue ? C.current : null;
    if (sel !== this.kind) {
      // put the old item away before drawing the new one
      if (this.kind && this.draw > 0) this.draw = Math.max(0, this.draw - dt / ((KINDS[this.kind].drawTime || 0.5) * 0.8));
      if (!this.kind || this.draw <= 0) { this.kind = sel; this.draw = 0; }
    } else if (this.kind) this.draw = Math.min(1, this.draw + dt / (KINDS[this.kind].drawTime || 0.5));
    if (C.owned?.pistol) this.lastPistol = true;
    const K = this.kind ? KINDS[this.kind] : null;
    for (const [k, g] of Object.entries(this.guns)) g.visible = false;
    if (!visible) return;

    this.inspectT = Math.max(0, this.inspectT - dt);
    if (ch.aim > 0.5) this.inspectT = 0;
    this.reachT = Math.max(0, this.reachT - dt);
    const aimTarget = K && K.cat !== 'phone' ? (ch.aim > 0.5 ? 1 : 0) : K?.cat === 'phone' ? 1 : 0;
    this.aimW = THREE.MathUtils.damp(this.aimW, aimTarget * sstep(0.55, 1, this.draw), 12, dt);
    this.longW = THREE.MathUtils.damp(this.longW, K?.cat === 'long' ? 1 : 0, 10, dt);
    // recoil spring
    this.kickV += (-this.kick * 300 - this.kickV * 24) * dt;
    this.kick += this.kickV * dt;

    // 1. lower body: hips toward travel while aiming, spine counter-turns
    const sp = Math.hypot(hero.vel.x, hero.vel.z);
    let want = 0; let reverse = false;
    if (this.aimW > 0.3 && sp > 0.35 && K?.cat !== 'phone') {
      const mv = wrap(Math.atan2(hero.vel.x, hero.vel.z) - hero.yaw);
      if (Math.abs(mv) <= 1.75) want = THREE.MathUtils.clamp(mv, -1.15, 1.15);
      else { want = THREE.MathUtils.clamp(wrap(mv - Math.PI), -1.15, 1.15); reverse = true; }
    }
    this.legYaw = THREE.MathUtils.damp(this.legYaw, want, 8, dt);
    ch.reverse = reverse;
    ch.root.rotation.y = hero.yaw + this.legYaw;
    ch.model.position.y = 0;
    ch.root.updateMatrixWorld(true);
    this.legs(dt, hero, ch);

    const B = this.B;
    // 2. upper body: counter the hip turn, pitch with the aim, blade for long guns
    const cam = A.camera;
    cam.getWorldDirection(_f);
    const aimPitch = Math.asin(THREE.MathUtils.clamp(_f.y, -1, 1));
    const fwd = this._fwd.set(Math.sin(hero.yaw), 0, Math.cos(hero.yaw));
    const right = this._right.crossVectors(fwd, UP).normalize(); // character's right
    const blade = -0.55 * this.longW * this.aimW;
    const yawTot = -this.legYaw + blade;
    const pitchTot = aimPitch * 0.75 * this.aimW;
    const spineSet = [[B.Spine, 0.25], [B.Spine1, 0.35], [B.Spine2, 0.4]];
    if (Math.abs(yawTot) + Math.abs(pitchTot) > 1e-4) {
      for (const [bone, k] of spineSet) {
        _q.setFromAxisAngle(UP, yawTot * k);
        _q2.setFromAxisAngle(right, pitchTot * k);
        this.rotateWorld(bone, _q2.multiply(_q));
      }
      // keep the eyes on the aim: undo the blade at the neck, finish the pitch at the head
      if (Math.abs(blade) > 1e-4) this.rotateWorld(B.Neck, _q.setFromAxisAngle(UP, -blade * 0.8));
      this.rotateWorld(B.Head, _q.setFromAxisAngle(right, aimPitch * 0.25 * this.aimW));
    }
    // shoulders: protract toward the weapon (the support side most on long guns)
    const held = K && K.cat !== 'phone' ? sstep(0.3, 1, this.draw) : 0;
    if (held > 0 && B.L_Clavicle && B.R_Clavicle) {
      const aim = Math.max(this.aimW, 0.35);
      const lp = (this.longW * 0.55 + (1 - this.longW) * 0.22) * aim * held;
      const rp = (this.longW * 0.05 + (1 - this.longW) * 0.18) * aim * held;
      this.rotateWorld(B.L_Clavicle, _q.setFromAxisAngle(UP, -lp));
      this.rotateWorld(B.R_Clavicle, _q.setFromAxisAngle(UP, rp));
    }
    // stepping in or out of the car: blend toward the seated pose
    const E = A.vehicleEntry;
    if (E?.busy && (E.seatK || 0) > 0.001) this.seatPose(ch, E, E.seatK, dt);
    // sitting on a bench: the shared seated pose
    const bench = hero.sitting && !E?.busy ? A.activities?.sitting : null;
    this.benchW = THREE.MathUtils.damp(this.benchW || 0, bench ? 1 : 0, 5, dt);
    if (bench) this.lastBench = bench;
    if (this.benchW > 0.01 && this.lastBench) {
      if (!this.heroIK || this.heroIK.actor !== ch) this.heroIK = new ActorIK(ch);
      const b = this.lastBench;
      this.heroIK.sit(V3(b.x, b.y + 0.45, b.z), b.yaw, this.benchW);
    }
    if (!K) {
      // empty-handed interaction: the right hand reaches out and back
      if (this.reachT > 0) {
        const k = Math.sin((1 - this.reachT / 0.55) * Math.PI);
        const shR = B.R_UpperArm.getWorldPosition(V3());
        const tgt = shR.clone().addScaledVector(fwd, 0.5).addScaledVector(UP, -0.18).addScaledVector(right, -0.08);
        const flat = { p: V3(), f: V3(0, 0, 1), n: V3(0, -1, 0), curl: [0.25, 0.3, 0.35, 0.4], thumb: 0.2 };
        const q = new THREE.Quaternion().setFromRotationMatrix(_m.lookAt(V3(), fwd.clone().negate(), UP));
        this.solveArm(this.R, flat, tgt, q, k * 0.85, fwd, right, { cat: 'pistol' });
      }
      return;
    }

    // 3. weapon transform
    const shR = B.R_UpperArm.getWorldPosition(_a), shL = B.L_UpperArm.getWorldPosition(_b);
    const chest = _c.addVectors(shR, shL).multiplyScalar(0.5);
    const aimPoint = _p.copy(cam.position).addScaledVector(_f, 40);
    const draw = this.draw;
    // stance transforms (aim and ready) for the category
    const aimed = this.stance(K, 'aim', chest, shR, aimPoint, fwd, right);
    const ready = this.stance(K, 'ready', chest, shR, aimPoint, fwd, right);
    const gp = V3().lerpVectors(ready.p, aimed.p, this.aimW);
    const gq = ready.q.clone().slerp(aimed.q, this.aimW);
    // reload: tip the weapon toward the chest and roll it
    const C0 = A.combat, w = C0.weapon;
    const rl = this.kind !== 'phone' && C0.reloading > 0 && w ? 1 - C0.reloading / w.reload : 0;
    const rk = rl > 0 ? Math.sin(Math.min(1, rl) * Math.PI) : 0;
    if (rk > 0) {
      gq.multiply(_q.setFromEuler(new THREE.Euler(-0.35 * rk, 0, (K.cat === 'pistol' ? 0.5 : 0.7) * rk)));
      gp.addScaledVector(UP, -0.06 * rk).addScaledVector(fwd, -0.08 * rk);
    }
    // recoil: back along the bore and muzzle up
    if (Math.abs(this.kick) > 1e-4) {
      const k = this.kick * (K.cat === 'long' ? 0.6 : 1);
      gp.add(_e.set(0, 0, -0.035 * k).applyQuaternion(gq));
      gq.multiply(_q.setFromAxisAngle(_u.set(1, 0, 0), -0.12 * k));
    }
    // inspect: bring the weapon in, turn it to show one side then the other
    if (this.inspectT > 0) {
      const u = 1 - this.inspectT / 1.9, wgt = sstep(0, 0.18, u) * (1 - sstep(0.82, 1, u));
      const ip = this._c.copy(chest).addScaledVector(fwd, 0.36).addScaledVector(UP, -0.12).addScaledVector(right, 0.06);
      const sweep = Math.sin(u * Math.PI * 2) * 0.9;
      const dir = _t.copy(fwd).applyAxisAngle(UP, 0.7 + sweep).addScaledVector(UP, 0.15).normalize();
      const iq = new THREE.Quaternion().setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), dir, UP)).multiply(_q3.setFromAxisAngle(UP, Math.PI));
      iq.multiply(_q.setFromAxisAngle(_u.set(0, 0, 1), Math.sin(u * Math.PI * 2) * 0.35));
      gp.lerp(ip, wgt); gq.slerp(iq, wgt);
      // eyes on the weapon
      this.rotateWorld(B.Head, _q.setFromAxisAngle(right, -0.45 * wgt));
      this.rotateWorld(B.Neck, _q.setFromAxisAngle(right, -0.15 * wgt));
    }
    // draw / holster: the hand goes to the holster, then the gun travels with it
    let handW = 1;
    if (draw < 1) {
      const h = this.holster(K, fwd, right);
      const reach = K.cat === 'pistol' ? 0.35 : 0.25;
      handW = sstep(0, reach, draw);
      const travel = sstep(reach, 1, draw);
      gp.lerpVectors(h.p, gp, travel);
      gq.copy(h.q).slerp(gq, travel);
      if (K.cat !== 'pistol' && draw < reach) handW = 0;
    }
    this.gunP.copy(gp); this.gunQ.copy(gq);
    const gun = this.guns[this.kind];
    gun.position.copy(gp); gun.quaternion.copy(gq);
    gun.visible = K.cat === 'pistol' || draw > 0.22;
    // a holstered pistol rides on the hip when the hands are empty
    // 4. hands
    const supW = handW * (K.cat === 'pistol' ? sstep(0.55, 0.9, draw) : sstep(0.4, 0.85, draw));
    let left = K.left;
    if (rk > 0 && K.mag) left = this.reloadGrip(K, rk);
    this.solveArm(this.R, K.right, gp, gq, handW, fwd, right, K);
    this.solveArm(this.L, left, gp, gq, supW, fwd, right, K);
  }

  // where a category holds its weapon: aim = on target, ready = low ready
  stance(K, mode, chest, shR, aimPoint, fwd, right) {
    const p = V3(), q = new THREE.Quaternion();
    if (K.cat === 'phone') {
      // held up at chest height, screen toward the face
      p.copy(chest).addScaledVector(fwd, 0.36).addScaledVector(UP, 0.0);
      // lookAt toward −fwd puts +Z along fwd: the screen (−Z) faces the body
      q.setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), _e.copy(fwd).negate(), UP));
      return { p, q };
    }
    if (mode === 'aim') {
      if (K.cat === 'pistol') {
        // isosceles: arms extended, gun on the centre line just under the eyes
        p.copy(chest).addScaledVector(fwd, 0.44).addScaledVector(UP, 0.03).addScaledVector(right, 0.02);
      } else {
        // stock in the right shoulder pocket
        const pocket = _e.copy(shR).addScaledVector(right, -0.095).addScaledVector(UP, 0.02).addScaledVector(fwd, 0.0);
        const dir = _t.subVectors(aimPoint, pocket).normalize();
        p.copy(pocket).addScaledVector(dir, -K.butt);
      }
      const dir = _t.subVectors(aimPoint, p).normalize();
      q.setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), dir, UP)).multiply(_q3.setFromAxisAngle(UP, Math.PI));
      return { p, q };
    }
    // low ready: muzzle down and slightly across the body
    if (K.cat === 'pistol') {
      p.copy(chest).addScaledVector(fwd, 0.3).addScaledVector(UP, -0.3).addScaledVector(right, 0.02);
      const dir = _t.copy(fwd).multiplyScalar(Math.cos(0.75)).addScaledVector(UP, -Math.sin(0.75)).normalize();
      q.setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), dir, UP)).multiply(_q3.setFromAxisAngle(UP, Math.PI));
    } else {
      const pocket = _e.copy(shR).addScaledVector(right, -0.04).addScaledVector(UP, -0.06).addScaledVector(fwd, 0.06);
      const dir = _t.copy(fwd).multiplyScalar(Math.cos(0.6)).addScaledVector(UP, -Math.sin(0.6)).addScaledVector(right, -0.25).normalize();
      p.copy(pocket).addScaledVector(dir, -K.butt);
      q.setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), dir, UP)).multiply(_q3.setFromAxisAngle(UP, Math.PI));
    }
    return { p, q };
  }

  // holster pose: pistol on the right hip, barrel down; long guns rise from the hip
  holster(K, fwd, right) {
    const pel = this.B.Pelvis.getWorldPosition(V3());
    const q = new THREE.Quaternion();
    if (K.cat === 'pistol') {
      const p = pel.addScaledVector(right, 0.2).addScaledVector(UP, -0.08).addScaledVector(fwd, -0.03);
      // barrel down, slide forward, grip up and back
      q.setFromRotationMatrix(_m.makeBasis(_e.crossVectors(fwd, _t.copy(UP).negate()).normalize(), fwd, _u.copy(UP).negate()));
      return { p, q };
    }
    const p = pel.addScaledVector(right, 0.18).addScaledVector(fwd, 0.15).addScaledVector(UP, 0.05);
    const dir = _t.copy(fwd).multiplyScalar(0.5).addScaledVector(UP, -0.85).normalize();
    q.setFromRotationMatrix(_m.lookAt(V3(0, 0, 0), dir, UP)).multiply(_q3.setFromAxisAngle(UP, Math.PI));
    return { p, q };
  }

  // the support hand drops to the magazine and back during a reload
  reloadGrip(K, rk) {
    const g = { ...K.left };
    g.p = K.left.p.clone().lerp(V3(...K.mag).add(V3(0, -0.04, 0)), rk);
    g.n = K.left.n.clone().lerp(V3(0, 1, 0), rk).normalize();
    g.f = K.left.f.clone().lerp(V3(-0.3, 0, 1), rk);
    g.f.addScaledVector(g.n, -g.f.dot(g.n)).normalize();
    g.curl = K.left.curl.map((c) => c * (1 - 0.4 * rk));
    return g;
  }

  // crouch, landing compression and the jump tuck: the pelvis drops (or the
  // feet lift) and leg IK keeps the soles where the clip planted them
  legs(dt, hero, ch) {
    const B = this.B;
    if (ch.land > 0) { this.landK = Math.max(this.landK, Math.min(1, ch.land)); ch.land = 0; }
    this.landK = Math.max(0, this.landK - dt * 3.2);
    this.crouchW = THREE.MathUtils.damp(this.crouchW, hero.crouch && !hero.sitting ? 1 : 0, 9, dt);
    this.airW = THREE.MathUtils.damp(this.airW, hero.grounded ? 0 : 1, hero.grounded ? 16 : 7, dt);
    const land = Math.sin(Math.min(1, 1 - this.landK) * Math.PI) * this.landK;
    const drop = 0.36 * this.crouchW + 0.11 * land;
    const tuck = 0.16 * this.airW;
    if (drop < 0.002 && tuck < 0.002) return;
    const feet = this._feet;
    B.R_Foot.getWorldPosition(feet[0]); B.L_Foot.getWorldPosition(feet[1]);
    // lower the whole body in its own (scaled) space
    ch.model.position.y = -drop / Math.max(1e-6, ch.root.scale.y || 1);
    ch.root.updateMatrixWorld(true);
    const fwd = this._fwd.set(Math.sin(hero.yaw), 0, Math.cos(hero.yaw));
    const right = this._right.crossVectors(fwd, UP).normalize();
    // lean the torso forward over the knees
    if (this.crouchW > 0.01) this.rotateWorld(B.Spine, _q.setFromAxisAngle(right, -0.32 * this.crouchW));
    const sides = [[B.R_Thigh, B.R_Calf, B.R_Foot, 1], [B.L_Thigh, B.L_Calf, B.L_Foot, -1]];
    sides.forEach(([th, ca, fo, sx], i) => {
      const T = feet[i].clone().addScaledVector(UP, tuck * (i ? 0.8 : 1));
      if (this.crouchW > 0.01) T.addScaledVector(right, sx * 0.04 * this.crouchW);
      const hip = th.getWorldPosition(V3());
      const pole = hip.clone().addScaledVector(fwd, 1).addScaledVector(right, sx * 0.15);
      const footQ = fo.getWorldQuaternion(new THREE.Quaternion());
      this.twoBone({ up: th, fo: ca, hand: fo }, T, pole);
      this.setWorldQuat(fo, footQ); // soles stay flat
    });
  }

  hide() { for (const g of Object.values(this.guns)) g.visible = false; }

  // ------------------------------------------------------------ driving
  // the hero rides in the driver's seat: idle clip for breathing and head
  // motion, pelvis on the cushion, feet in the footwell, hands on the wheel
  driving(dt) {
    const A = this.app, hero = A.hero, E = A.vehicleEntry, P = A.player;
    if (hero.char !== this.actor) this.attach(hero.char);
    if (!this.active) return;
    const ch = this.actor;
    this.hide();
    // the cockpit view is from the driver's eyes: no body in the way
    ch.root.visible = A.chase?.view !== 2;
    if (!ch.root.visible) return;
    ch.animate(dt, 0, true, 0, 0, 0);
    P.root.updateMatrixWorld(true);
    ch.root.position.copy(P.root.position);
    ch.root.rotation.set(0, P.yaw, 0);
    ch.model.position.y = 0;
    ch.root.updateMatrixWorld(true);
    this.seatPose(ch, E, 1, dt);
  }

  seatPose(ch, E, w, dt) {
    const g = E.geo || E.layout();
    const B = this.B, A = this.app, P = A.player;
    P.body.updateMatrixWorld(true);
    const M = P.body.matrixWorld;
    const carQ = P.body.getWorldQuaternion(new THREE.Quaternion());
    const seat = g.seat.clone().applyMatrix4(M);
    // pelvis onto the cushion (the pelvis bone sits a little above it)
    const pel = B.Pelvis.getWorldPosition(V3());
    const want = seat.clone().add(V3(0, 0.1, 0));
    const delta = want.sub(pel).multiplyScalar(w);
    ch.root.position.add(delta);
    ch.root.updateMatrixWorld(true);
    const fwd = V3(0, 0, 1).applyQuaternion(carQ).setY(0).normalize();
    const right = V3().crossVectors(fwd, UP).normalize();
    // recline into the seat back
    this.rotateWorld(B.Spine, _q.setFromAxisAngle(right, 0.16 * w));
    this.rotateWorld(B.Spine1, _q.setFromAxisAngle(right, -0.06 * w));
    // legs: knees up and forward, feet on the floor of the footwell
    const legs = [[B.R_Thigh, B.R_Calf, B.R_Foot, g.feet[0]], [B.L_Thigh, B.L_Calf, B.L_Foot, g.feet[1]]];
    for (const [th, ca, fo, fl] of legs) {
      const cur = fo.getWorldPosition(V3());
      const T = cur.lerp(fl.clone().applyMatrix4(M), w);
      const hip = th.getWorldPosition(V3());
      const pole = hip.clone().addScaledVector(fwd, 0.8).addScaledVector(UP, 0.6);
      const fq = fo.getWorldQuaternion(new THREE.Quaternion());
      this.twoBone({ up: th, fo: ca, hand: fo }, T, pole);
      this.setWorldQuat(fo, fq.slerp(_q2.setFromAxisAngle(right, 0).multiply(carQ), 0));
    }
    // hands on the wheel rim at a quarter to three, turning with the steering
    if (w > 0.55) {
      const hw = sstep(0.55, 1, w);
      const steer = (P.steer || 0) * 1.6;
      const wc = g.wheel.clone();
      for (const [S, sx] of [[this.R, -1], [this.L, 1]]) {
        const a = steer + (sx > 0 ? 0.25 : -0.25);
        // rim point in car space: the wheel plane leans back ~0.45 rad
        const o = V3(sx * Math.cos(a) * g.wheelR, -sx * Math.sin(a) * g.wheelR * 0.1 + Math.sin(Math.abs(a)) * 0.02, 0);
        o.applyAxisAngle(V3(1, 0, 0), -0.45);
        const p = wc.clone().add(o).applyMatrix4(M);
        const n = V3(-sx, 0, 0.35).normalize();
        const grip = { p: V3(), f: V3(0, 1, 0).addScaledVector(n, -n.y).normalize(), n, curl: [1.2, 1.25, 1.3, 1.35], thumb: 0.6 };
        grip.f.addScaledVector(n, -grip.f.dot(n)).normalize();
        this.solveArm(S, grip, p, carQ, hw, fwd, right, { cat: 'pistol' });
      }
    }
  }

  // ------------------------------------------------------------ IK
  solveArm(S, grip, gp, gq, w, fwd, right, K) {
    if (w <= 0.001) { this.restFingers(S); return; }
    // desired hand world rotation from the grip frame
    const gm = gripMatrix(grip, S.right, _m);
    const handWorld = _m2.makeRotationFromQuaternion(gq).multiply(gm).multiply(S.inv);
    const qHand = new THREE.Quaternion().setFromRotationMatrix(handWorld);
    // wrist target: back from the palm centre along the fingers, off the palm
    const palmW = _e.copy(grip.p).applyQuaternion(gq).add(gp);
    const fW = _t.copy(grip.f).applyQuaternion(gq);
    const nW = _u.copy(grip.n).applyQuaternion(gq);
    const target = palmW.addScaledVector(fW, -S.palm).addScaledVector(nW, -0.018);
    // blend from the animated wrist
    const cur = S.hand.getWorldPosition(V3());
    const T = cur.lerp(target, w);
    // pole: elbows down and out; the right elbow lifts a little on long guns
    const shoulder = S.up.getWorldPosition(V3());
    const out = S.right ? right : _a.copy(right).negate();
    const lift = S.right && K.cat === 'long' ? 0.35 : 0;
    const pole = shoulder.clone().addScaledVector(out, 0.45).addScaledVector(UP, -0.8 + lift).addScaledVector(fwd, -0.15);
    this.twoBone(S, T, pole);
    // wrist: blend toward the grip rotation; give the forearm part of the twist
    S.fo.getWorldQuaternion(_q);
    const want = _q2.copy(S.hand.getWorldQuaternion(_q3)).slerp(qHand, w);
    // hand rotation in forearm space, relative to its rest orientation
    const rel = _pq.copy(_q).invert().multiply(want).multiply(_q3.copy(S.handRest).invert());
    const ax = S.twistAxis;
    const proj = ax.dot(_a.set(rel.x, rel.y, rel.z));
    const twist = new THREE.Quaternion(ax.x * proj, ax.y * proj, ax.z * proj, rel.w).normalize();
    S.fo.quaternion.multiply(new THREE.Quaternion().slerp(twist, 0.5 * w));
    S.fo.updateMatrixWorld(true);
    this.setWorldQuat(S.hand, want);
    // fingers around the grip
    this.curlFingers(S, grip, w);
  }

  twoBone(S, T, pole) {
    const A = S.up.getWorldPosition(_a), Bp = S.fo.getWorldPosition(_b), Cp = S.hand.getWorldPosition(_c);
    const l1 = A.distanceTo(Bp), l2 = Bp.distanceTo(Cp);
    const toT = _d.subVectors(T, A);
    const d = THREE.MathUtils.clamp(toT.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const dir = toT.normalize();
    const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const pp = _e.subVectors(pole, A);
    pp.addScaledVector(dir, -pp.dot(dir)).normalize();
    const E = V3().copy(A).addScaledVector(dir, a).addScaledVector(pp, h);
    // upper arm: aim its bone at the elbow
    this.aimBone(S.up, Bp.clone(), E, A);
    // forearm: aim at the wrist target
    const Bn = S.fo.getWorldPosition(V3()), Cn = S.hand.getWorldPosition(V3());
    const Tw = V3().copy(A).addScaledVector(dir, d);
    this.aimBone(S.fo, Cn, Tw, Bn);
  }

  // rotate `bone` (world pivot at `pivot`) so that child point `from` moves toward `to`
  aimBone(bone, from, to, pivot) {
    const v1 = _t.subVectors(from, pivot).normalize();
    const v2 = _u.subVectors(to, pivot).normalize();
    if (v1.lengthSq() < 1e-8 || v2.lengthSq() < 1e-8) return;
    this.rotateWorld(bone, _q3.setFromUnitVectors(v1, v2));
  }

  rotateWorld(bone, qd) {
    bone.getWorldQuaternion(_pq);
    this.setWorldQuat(bone, _q3.copy(qd).multiply(_pq));
  }

  setWorldQuat(bone, qw) {
    bone.parent.getWorldQuaternion(_pq);
    bone.quaternion.copy(_pq.invert().multiply(qw));
    bone.updateMatrixWorld(true);
  }

  curlFingers(S, grip, w) {
    const hq = S.hand.getWorldQuaternion(new THREE.Quaternion());
    // curl axis: the hand's side axis (points to the index on the right hand, so +S curls toward the palm)
    const sideL = V3(0, 1, 0).applyMatrix4(_m.copy(S.inv).invert()); // S column in bone space
    const axisW = sideL.applyQuaternion(hq).normalize().multiplyScalar(S.right ? 1 : -1);
    const curls = grip.curl || [1, 1, 1, 1];
    S.fingers.forEach((chain, i) => {
      let parentQ = hq.clone();
      chain.forEach(({ b }, j) => {
        const c = curls[i] * (j === 0 ? 0.85 : j === 1 ? 1.0 : 0.7) * w;
        // world = R(axis, c) * parent * restLocal  →  local = parent⁻¹ * world
        const worldRest = parentQ.clone().multiply(this.restOf(chain, j));
        const world = _q.setFromAxisAngle(axisW, c).multiply(worldRest);
        const local = parentQ.clone().invert().multiply(world);
        b.quaternion.slerp(local, Math.min(1, w * 1.5));
        parentQ = parentQ.multiply(b.quaternion);
      });
    });
    // thumb: fold across toward the palm
    const tc = (grip.thumb ?? 0.4) * w;
    let parentQ = hq.clone();
    const nAxis = V3(1, 0, 0).applyMatrix4(_m.copy(S.inv).invert()).applyQuaternion(hq).normalize().multiplyScalar(S.right ? -1 : 1);
    S.thumb.forEach(({ b, rest }, j) => {
      const worldRest = parentQ.clone().multiply(rest);
      const world = _q.setFromAxisAngle(nAxis, tc * (j === 0 ? 0.4 : 0.5)).multiply(worldRest);
      b.quaternion.slerp(parentQ.clone().invert().multiply(world), Math.min(1, w * 1.5));
      parentQ = parentQ.multiply(b.quaternion);
    });
    S.hand.updateMatrixWorld(true);
  }

  restOf(chain, j) { return chain[j].rest; }

  restFingers() { /* the mocap clip owns the fingers when nothing is held */ }
}

// ----------------------------------------------------------------------------
// ActorIK: the same solvers for any HumanActor (pedestrians, the hero on a
// bench): find the Biped bones once, then pose a seated body - pelvis on a
// seat, feet on the ground ahead, a slight recline, hands resting on the
// thighs. Shares HumanRig's two-bone IK and world-rotation helpers.
// ----------------------------------------------------------------------------
export class ActorIK {
  constructor(actor) {
    this.actor = actor;
    const B = {};
    actor.model?.traverse((o) => { if (o.isBone) B[o.name.replace(/^Bip01_?/, '')] = o; });
    this.B = B;
    this.ok = ['Pelvis', 'Spine', 'Spine1', 'R_Thigh', 'R_Calf', 'R_Foot', 'L_Thigh', 'L_Calf', 'L_Foot', 'R_UpperArm', 'R_Forearm', 'R_Hand', 'L_UpperArm', 'L_Forearm', 'L_Hand'].every((n) => B[n]);
  }

  // seat: world point on the cushion; yaw: the direction the sitter faces
  sit(seat, yaw, w = 1, { recline = 0.12, knee = 0.46, height = 0.1 } = {}) {
    if (!this.ok || w <= 0.001) return;
    const B = this.B, ch = this.actor;
    ch.root.updateMatrixWorld(true);
    const fwd = V3(Math.sin(yaw), 0, Math.cos(yaw)), right = V3().crossVectors(fwd, UP).normalize();
    const pel = B.Pelvis.getWorldPosition(V3());
    ch.root.position.add(seat.clone().add(V3(0, height, 0)).sub(pel).multiplyScalar(w));
    ch.root.updateMatrixWorld(true);
    this.rotateWorld(B.Spine, _q.setFromAxisAngle(right, recline * w));
    const ground = seat.y - 0.42;
    for (const [th, ca, fo, sx] of [[B.R_Thigh, B.R_Calf, B.R_Foot, -1], [B.L_Thigh, B.L_Calf, B.L_Foot, 1]]) {
      const hip = th.getWorldPosition(V3());
      const foot = hip.clone().addScaledVector(fwd, knee).addScaledVector(right, -sx * 0.05);
      foot.y = ground + 0.08;
      const T = fo.getWorldPosition(V3()).lerp(foot, w);
      const pole = hip.clone().addScaledVector(fwd, 0.9).addScaledVector(UP, 0.5);
      const fq = fo.getWorldQuaternion(new THREE.Quaternion());
      this.twoBone({ up: th, fo: ca, hand: fo }, T, pole);
      this.setWorldQuat(fo, fq);
    }
    // hands rest on the thighs
    for (const [up, fo, hand, th, ca, sx] of [[B.R_UpperArm, B.R_Forearm, B.R_Hand, B.R_Thigh, B.R_Calf, -1], [B.L_UpperArm, B.L_Forearm, B.L_Hand, B.L_Thigh, B.L_Calf, 1]]) {
      const mid = th.getWorldPosition(V3()).lerp(ca.getWorldPosition(V3()), 0.55).add(V3(0, 0.07, 0)).addScaledVector(right, -sx * 0.02);
      const T = hand.getWorldPosition(V3()).lerp(mid, w * 0.9);
      const sh = up.getWorldPosition(V3());
      const pole = sh.clone().addScaledVector(right, -sx * 0.4).addScaledVector(UP, -0.6).addScaledVector(fwd, -0.3);
      this.twoBone({ up, fo, hand }, T, pole);
    }
  }
}
for (const k of ['twoBone', 'aimBone', 'rotateWorld', 'setWorldQuat']) ActorIK.prototype[k] = HumanRig.prototype[k];
