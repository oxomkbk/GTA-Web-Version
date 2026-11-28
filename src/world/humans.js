import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

// ----------------------------------------------------------------------------
// Real people: Microsoft Rocketbox avatars (MIT licence, see CREDITS.md).
// Professionally modelled, fully rigged humans (3ds Max Biped skeleton) with
// motion-captured walk / run / idle / talk clips shared across every avatar.
//
// Textures were converted from the 2K TGA sources to 1K WebP at build time
// and are assigned here by material role (body / head / opacity: hair,
// lashes). Every avatar shares the same skeleton, so any clip plays on any
// body; female and male avatars use the matching mocap set.
//
// HumanActor exposes the small interface the game already used for its
// procedural characters (root, arms[0].hand, animate(), lookYaw...), so
// shopkeepers, story characters, the player body, buskers and crowds can all
// switch to real people without touching gameplay code.
// ----------------------------------------------------------------------------

const BASE = `${import.meta.env.BASE_URL || '/'}assets/people/`;

export const AVATARS = {
  Business_Female_01: 'f', Business_Male_02: 'm', Female_Adult_03: 'f', Female_Adult_08: 'f', Female_Adult_12: 'f',
  Male_Adult_05: 'm', Male_Adult_09: 'm', Sports_Female_01: 'f', Chef_Female_01: 'f', Police_Male_01: 'm',
  Security_Male_01: 'm', Delivery_Male_01: 'm',
};
// pedestrians: the everyday wardrobe (uniforms are reserved for roles)
export const CIVILIANS = ['Business_Female_01', 'Business_Male_02', 'Female_Adult_03', 'Female_Adult_08', 'Female_Adult_12', 'Male_Adult_05', 'Male_Adult_09', 'Delivery_Male_01'];
// beachwear: only on the sand and the promenade
export const BEACH = ['Sports_Female_01'];
const CLIPS = ['walk_neutral_01', 'walk_cool_01', 'run_neutral', 'idle_breathe_01', 'idle_look_around_01', 'gestic_talk_neutral_01'];

function loadTex(loader, url, srgb) {
  return new Promise((res) => loader.load(url, (t) => { t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.flipY = true; res(t); }, undefined, () => res(null)));
}

export class HumanLibrary {
  constructor(app) {
    this.app = app;
    this.avatars = {};
    this.clips = { f: {}, m: {} };
    this.ready = false;
  }

  async load() {
    let man;
    try { const r = await fetch(BASE + 'manifest.json'); if (!r.ok) return false; man = await r.json(); } catch { return false; }
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    // the FBX files reference TGA textures; we assign converted ones ourselves
    const mgr = new THREE.LoadingManager();
    mgr.setURLModifier((u) => (/\.(tga|png|jpg|jpeg)$/i.test(u) ? 'data:,' : u));
    const fbx = new FBXLoader(mgr);
    const tl = new THREE.TextureLoader();
    await Promise.all(Object.entries(man.avatars).map(async ([id, A]) => {
      try {
        const obj = await fbx.loadAsync(BASE + A.fbx);
        const [bc, bn, hc, hn, op] = await Promise.all([A.body, A.bodyN, A.head, A.headN, A.opacity].map((f, i) => (f ? loadTex(tl, BASE + f, i % 2 === 0) : null)));
        const mk = (role) => {
          const m = new THREE.MeshStandardMaterial({ roughness: role === 'head' ? 0.55 : 0.8, metalness: 0, envMapIntensity: 0.6 });
          // albedo scans are bright; keep whites (chef coats, shirts) off the clip point
          if (role === 'body') { m.map = bc; m.normalMap = bn; m.color.setScalar(0.86); }
          else if (role === 'head') { m.map = hc; m.normalMap = hn; }
          else { m.map = op; m.alphaTest = 0.45; m.transparent = false; m.side = THREE.DoubleSide; m.roughness = 0.65; }
          if (m.normalMap) m.normalScale.set(1, -1);
          return m;
        };
        const mats = { body: mk('body'), head: mk('head'), opacity: mk('opacity'),
          // duty belts / holsters on the uniformed roles: dark leather and metal
          equipment: new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.55, metalness: 0.15 }),
          pistol: new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.35, metalness: 0.8 }) };
        // the FBX exports carry their own scene lights (a grey ambient):
        // strip them, or every person on screen floods the city with light
        const strays = [];
        obj.traverse((o) => { if (o.isLight || o.isCamera) strays.push(o); });
        for (const o of strays) o.parent?.remove(o);
        const seen = [];
        obj.traverse((o) => {
          if (!o.isMesh) return;
          // role from the material name or the texture it referenced
          const pick = (m) => {
            const n = `${m?.name || ''} ${m?.map?.name || ''} ${m?.map?.userData?.name || ''}`.toLowerCase();
            seen.push(n.trim());
            return n.includes('opacity') ? mats.opacity : n.includes('head') ? mats.head : n.includes('equipment') ? mats.equipment : n.includes('pistol') ? mats.pistol : mats.body;
          };
          o.material = Array.isArray(o.material) ? o.material.map(pick) : pick(o.material);
          o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        });
        obj.updateMatrixWorld(true);
        const h = new THREE.Box3().setFromObject(obj).getSize(new THREE.Vector3()).y;
        this.avatars[id] = { scene: obj, h: Math.max(0.1, h), g: AVATARS[id] || A.g || 'm', matNames: seen };
      } catch (e) { console.warn('avatar', id, e); }
    }));
    for (const g of ['f', 'm']) {
      await Promise.all(CLIPS.map(async (c) => {
        const f = man.anims?.[`${g}_${c}`];
        if (!f) return;
        try {
          const a = await fbx.loadAsync(BASE + f);
          const clip = a.animations[0];
          if (!clip) return;
          // in place: the simulation moves people, so hips keep their rest x/z
          for (const tr of clip.tracks) if (/(Bip01|Pelvis)[^.]*\.position$/.test(tr.name)) for (let q = 0; q < tr.values.length; q += 3) { tr.values[q] = tr.values[0]; tr.values[q + 2] = tr.values[2]; }
          clip.name = c;
          this.clips[g][c] = clip;
        } catch (e) { console.warn('clip', f, e); }
      }));
    }
    this.ready = Object.keys(this.avatars).length > 0 && !!(this.clips.f.walk_neutral_01 || this.clips.m.walk_neutral_01);
    return this.ready;
  }

  has(id) { return !!this.avatars[id]; }

  actor(id, opts = {}) {
    const A = this.avatars[id] || Object.values(this.avatars)[0];
    if (!A) return null;
    return new HumanActor(A, this.clips[A.g], opts);
  }
}

// A rigged, animated person with the procedural Character's interface.
export class HumanActor {
  constructor(A, clips, { height = 1.72, style = 0, shadow = true } = {}) {
    this.root = new THREE.Group();
    this.model = cloneSkinned(A.scene);
    this.model.scale.setScalar(height / A.h);
    this.model.traverse((o) => { if (o.isMesh) { o.castShadow = shadow; o.receiveShadow = true; o.frustumCulled = false; } });
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = {};
    const pick = { idle: style % 2 ? 'idle_look_around_01' : 'idle_breathe_01', walk: style % 3 === 1 ? 'walk_cool_01' : 'walk_neutral_01', run: 'run_neutral', talk: 'gestic_talk_neutral_01' };
    for (const [k, c] of Object.entries(pick)) {
      const clip = clips[c] || clips.idle_breathe_01 || clips.walk_neutral_01;
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.play(); a.setEffectiveWeight(k === 'idle' ? 1 : 0); a.time = Math.random() * clip.duration;
      this.acts[k] = a;
    }
    this.w = { idle: 1, walk: 0, run: 0, talk: 0 };
    let hand = null;
    this.model.traverse((o) => {
      if (!o.isBone) return;
      if (/R[ _]?Hand$/i.test(o.name) && !hand) hand = o;
      if (/_Head$/.test(o.name)) this.headBone = o;
      if (/_Neck$/.test(o.name)) this.neckBone = o;
    });
    this.lookW = 0; this.lookYawCur = 0; this.lookPitchCur = 0;
    this.handSocket = new THREE.Group();
    (hand || this.root).add(this.handSocket);
    this.arms = [{ hand: this.handSocket }];
    this.fixed = false;
    // fields the procedural character exposed
    this.aim = 0; this.lookYaw = 0; this.lookPitch = 0; this.crouch = false; this.twoHanded = false; this.talking = false;
  }

  landed(strength = 0.5) { this.land = strength; }

  // speed in m/s drives the walk / run blend; wave = 1 greets the player
  animate(dt, speed = 0, grounded = true, vy = 0, yawRate = 0, wave = 0) {
    if (!this.fixed) {
      this.root.updateMatrixWorld(true);
      const ws = new THREE.Vector3();
      this.handSocket.parent.getWorldScale(ws);
      this.handSocket.scale.setScalar(1 / Math.max(1e-4, ws.x));
      this.fixed = true;
    }
    const talk = this.talking || wave > 0.5;
    const tw = { idle: speed < 0.25 && !talk ? 1 : 0, walk: speed >= 0.25 && speed < 3.2 ? 1 : 0, run: speed >= 3.2 ? 1 : 0, talk: speed < 0.25 && talk ? 1 : 0 };
    for (const k of Object.keys(this.acts)) {
      this.w[k] = THREE.MathUtils.damp(this.w[k] ?? 0, tw[k] ?? 0, 6, dt);
      this.acts[k].setEffectiveWeight(this.w[k]);
    }
    // stride-matched playback (mocap walk ≈ 1.35 m/s, run ≈ 3.9 m/s)
    if (this.acts.walk) this.acts.walk.timeScale = THREE.MathUtils.clamp(speed / 1.35, 0.55, 1.9) * (this.reverse ? -1 : 1); // backpedal while aiming
    if (this.acts.run) this.acts.run.timeScale = THREE.MathUtils.clamp(speed / 3.9, 0.7, 1.5);
    this.mixer.update(dt);
    this.headLook(dt);
  }

  // turn the head (and a little of the neck) toward lookTarget (world point)
  // within natural limits; eases in and out
  headLook(dt) {
    const T = this.lookTarget;
    this.lookW = THREE.MathUtils.damp(this.lookW, T ? 1 : 0, 4, dt);
    if (this.lookW < 0.01 || !this.headBone) return;
    if (T) {
      // the head sits ~1.6 m above the feet: no skeleton refresh needed for a glance
      const hp = _hv.copy(this.root.position); hp.y += 1.6;
      const dx = T.x - hp.x, dy = T.y - hp.y, dz = T.z - hp.z;
      let yaw = Math.atan2(dx, dz) - this.root.rotation.y;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      // beyond ~100° the person would have to turn round: let the look fade instead
      const yawC = Math.abs(yaw) > 1.75 ? 0 : THREE.MathUtils.clamp(yaw, -1.1, 1.1);
      const pitch = THREE.MathUtils.clamp(Math.atan2(dy, Math.hypot(dx, dz)), -0.5, 0.4);
      this.lookYawCur = THREE.MathUtils.damp(this.lookYawCur, yawC, 6, dt);
      this.lookPitchCur = THREE.MathUtils.damp(this.lookPitchCur, pitch, 6, dt);
    }
    const w = this.lookW;
    const yawQ = _hq.setFromAxisAngle(_up, this.lookYawCur * w);
    const right = _hr.set(Math.cos(this.root.rotation.y), 0, -Math.sin(this.root.rotation.y)); // character's left (+x local)
    const pitchQ = _hq2.setFromAxisAngle(right, -this.lookPitchCur * w);
    const turn = (bone, k) => {
      if (!bone) return;
      bone.getWorldQuaternion(_hq3);
      const qd = new THREE.Quaternion().slerp(yawQ, k).multiply(new THREE.Quaternion().slerp(pitchQ, k));
      const wq = qd.multiply(_hq3);
      bone.parent.getWorldQuaternion(_hq3);
      bone.quaternion.copy(_hq3.invert().multiply(wq));
      bone.updateMatrixWorld(true);
    };
    turn(this.neckBone, 0.35);
    turn(this.headBone, 0.65);
  }
}
const _hv = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0), _hr = new THREE.Vector3();
const _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _hq3 = new THREE.Quaternion();
