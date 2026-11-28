import * as THREE from 'three';
import { ActorIK } from '../game/humanRig.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { CIVILIANS } from './humans.js';

// ----------------------------------------------------------------------------
// Crowd LOD. The simulation (world/people.js) keeps moving hundreds of
// pedestrians cheaply; the ones closest to the camera are drawn as fully
// rigged, skinned and animated human models instead of the distant stand-ins.
// A fixed pool of actors is handed to the nearest people each frame with
// hysteresis so nobody visibly swaps.
//
// Animation: walk / idle / run clips recorded on one Mixamo rig are
// retargeted to the civilian rig by applying each bone's rotation *relative
// to its rest pose*, and the hip translation scaled by leg length. Playback
// rate follows the person's real ground speed (no foot sliding), with random
// phase so nobody marches in step.
// ----------------------------------------------------------------------------

export function retargetClip(clip, srcRoot, dstRoot, name) {
  const rest = (root) => {
    const m = new Map();
    root.traverse((o) => { if (o.isBone) m.set(o.name, { q: o.quaternion.clone(), p: o.position.clone() }); });
    return m;
  };
  const S = rest(srcRoot), D = rest(dstRoot);
  const sh = S.get('mixamorigHips'), dh = D.get('mixamorigHips');
  const scale = sh && dh ? Math.abs(dh.p.y / (sh.p.y || 1)) : 1;
  const tracks = [];
  const q = new THREE.Quaternion(), qs = new THREE.Quaternion(), qd = new THREE.Quaternion();
  for (const tr of clip.tracks) {
    const [bone, prop] = tr.name.split('.');
    const s = S.get(bone), d = D.get(bone);
    if (!s || !d) continue;
    if (prop === 'quaternion') {
      const v = tr.values.slice();
      const sInv = s.q.clone().invert();
      for (let i = 0; i < v.length; i += 4) {
        q.fromArray(v, i);
        qs.copy(sInv).multiply(q);          // delta from source rest
        qd.copy(d.q).multiply(qs);          // applied on destination rest
        qd.toArray(v, i);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, tr.times, v));
    } else if (prop === 'position' && bone === 'mixamorigHips') {
      const v = tr.values.slice();
      for (let i = 0; i < v.length; i += 3) {
        v[i] = d.p.x + (v[i] - s.p.x) * scale;
        v[i + 1] = d.p.y + (v[i + 1] - s.p.y) * scale;
        v[i + 2] = d.p.z; // in place: the simulation moves the person
      }
      tracks.push(new THREE.VectorKeyframeTrack(tr.name, tr.times, v));
    }
  }
  return new THREE.AnimationClip(name, clip.duration, tracks);
}

// Recolour clothing per person without touching skin: pixels whose hue and
// saturation look like skin keep their colour, everything else is hue-rotated
// and re-tinted. Gives the pool visibly different outfits from one scan.
function outfitMaterial(base, hue, val) {
  const m = base.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHue = { value: hue };
    sh.uniforms.uVal = { value: val };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uHue; uniform float uVal;
        vec3 rgb2hsv(vec3 c){ vec4 K = vec4(0.0, -1.0/3.0, 2.0/3.0, -1.0); vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g)); vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r)); float d = q.x - min(q.w, q.y); float e = 1.0e-10; return vec3(abs(q.z + (q.w - q.y) / (6.0 * d + e)), d / (q.x + e), q.x); }
        vec3 hsv2rgb(vec3 c){ vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0/3.0, 1.0/3.0)) * 6.0 - 3.0); return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y); }`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          vec3 hsv = rgb2hsv(diffuseColor.rgb);
          float skin = smoothstep(0.12, 0.04, abs(hsv.x - 0.05)) * smoothstep(0.15, 0.3, hsv.y) * smoothstep(0.75, 0.55, hsv.y) * smoothstep(0.12, 0.3, hsv.z);
          vec3 alt = hsv2rgb(vec3(fract(hsv.x + uHue), hsv.y, clamp(hsv.z * uVal, 0.0, 1.0)));
          diffuseColor.rgb = mix(alt, diffuseColor.rgb, skin);
        }`);
  };
  m.customProgramCacheKey = () => 'outfit';
  return m;
}

export class Crowd {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'crowdActors';
    this.actors = [];
    this.byPed = new Map();
    this.ready = false;
    this.radius = 42;
    this.max = 22;
  }

  // the rigged armed figure (Mixamo "Vanguard", see CREDITS) used for mission
  // enemies; it carries its own idle / walk / run clips
  async loadSoldier(lib) {
    this.mo = await lib.model('Soldier.glb');
    this.mo.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(this.mo.scene);
    this.soldierScale = 1.8 / Math.max(0.5, box.max.y - box.min.y);
    this.mo.scene.traverse((o) => { if (o.isMesh) { o.material.envMapIntensity = 0.8; } });
    return this.mo;
  }

  makeSoldier(lights) { return this.mo ? new RiggedFigure(this.mo, this.soldierScale) : null; }

  // Rigged civilians from Mixamo (downloaded by the player/developer with an
  // Adobe account — Mixamo assets may not be redistributed as raw files, so
  // they are not bundled). Drop FBX files into public/assets/people/ and
  // list them in manifest.json:
  //   { "characters": ["Remy.fbx", ...],
  //     "animations": { "idle": "Idle.fbx", "walk": "Walking.fbx", "run": "Running.fbx", "talk": "Talking.fbx" } }
  // Animations must be exported "In Place" from the same Mixamo skeleton.
  async build(lib, count = 22) {
    const base = `${import.meta.env.BASE_URL || '/'}assets/people/`;
    let man;
    try { const r = await fetch(base + 'manifest.json'); if (!r.ok) return false; man = await r.json(); } catch { return false; }
    if (!man?.characters?.length || !man.animations?.walk) return false;
    const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
    const fbx = new FBXLoader();
    const models = (await Promise.all(man.characters.map((f) => fbx.loadAsync(base + f).catch((e) => { console.warn('character', f, e); return null; })))).filter(Boolean);
    if (!models.length) return false;
    const clips = {};
    for (const [k, f] of Object.entries(man.animations)) {
      try {
        const a = await fbx.loadAsync(base + f);
        const c = a.animations[0];
        if (!c) continue;
        // in place: drop horizontal hip travel, the simulation moves people
        for (const tr of c.tracks) if (/Hips\.position$/.test(tr.name)) for (let q = 0; q < tr.values.length; q += 3) { tr.values[q] = tr.values[0]; tr.values[q + 2] = tr.values[2]; }
        c.name = k;
        clips[k] = c;
      } catch (e) { console.warn('animation', f, e); }
    }
    if (!clips.walk || !clips.idle) return false;
    if (!clips.run) clips.run = clips.walk;
    this.clips = clips;
    // PBR-consistent materials; Mixamo FBX ships Phong
    const toPBR = (m) => {
      const n = new THREE.MeshStandardMaterial({ map: m.map || null, normalMap: m.normalMap || null, color: m.map ? 0xffffff : (m.color || new THREE.Color(0.6, 0.6, 0.6)), roughness: 0.78, metalness: 0, transparent: !!m.transparent, alphaTest: m.transparent ? 0.4 : 0, side: m.side });
      if (n.map) { n.map.colorSpace = THREE.SRGBColorSpace; n.map.anisotropy = 8; }
      n.envMapIntensity = 0.7;
      return n;
    };
    const prepared = models.map((m) => {
      m.traverse((o) => { if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(toPBR) : toPBR(o.material); });
      m.updateMatrixWorld(true);
      const h = new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).y;
      return { scene: m, h: Math.max(0.1, h) };
    });
    this.max = count;
    for (let i = 0; i < count; i++) {
      const P = prepared[i % prepared.length];
      const root = cloneSkinned(P.scene);
      // culled like everything else: a padded bind-pose sphere covers any
      // walk or talk pose (unculled, every actor was skinned and drawn even
      // behind the camera)
      root.traverse((o) => {
        if (!o.isSkinnedMesh) return;
        o.castShadow = false; o.receiveShadow = true; o.frustumCulled = true;
        if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
        o.boundingSphere = o.geometry.boundingSphere.clone(); o.boundingSphere.radius *= 1.6;
      });
      root.visible = false;
      const mixer = new THREE.AnimationMixer(root);
      const acts = {};
      for (const [k, c] of Object.entries(clips)) { acts[k] = mixer.clipAction(c); acts[k].play(); acts[k].setEffectiveWeight(0); acts[k].time = Math.random() * c.duration; }
      this.group.add(root);
      // natural height spread 1.58–1.88 m
      const scale = (1.58 + ((i * 37) % 31) / 100) / P.h;
      this.actors.push({ root, mixer, acts, ped: null, scale, w: { walk: 0, idle: 1, run: 0, talk: 0 } });
    }
    this.app.scene.add(this.group);
    this.ready = true;
    return true;
  }

  // real people (Rocketbox) for the pedestrians nearest the camera: every
  // civilian avatar in rotation, different walk/idle styles and heights
  buildHumans(lib, count = 26) {
    this.max = count;
    this.radius = 55;
    for (let i = 0; i < count; i++) {
      const id = CIVILIANS[i % CIVILIANS.length];
      if (!lib.has(id)) continue;
      const g = lib.avatars[id].g;
      const height = g === 'f' ? 1.6 + ((i * 37) % 13) / 100 : 1.72 + ((i * 53) % 15) / 100;
      const actor = lib.actor(id, { height, style: i, shadow: false });
      actor.root.visible = false;
      this.group.add(actor.root);
      this.actors.push({ root: actor.root, actor, ped: null, scale: 1 });
    }
    if (!this.group.parent) this.app.scene.add(this.group);
    this.ready = this.actors.length > 0;
    return this.ready;
  }

  // choose who gets an actor; returns the set of ped indices drawn as actors
  assign(peds, cam) {
    const R = this.radius, R2 = R * R, keep2 = (R + 6) * (R + 6);
    // release actors whose person walked away or despawned
    for (const a of this.actors) {
      if (!a.ped) continue;
      const p = a.ped;
      const dx = p.x - cam.x, dz = p.z - cam.z;
      if (!p.active || dx * dx + dz * dz > keep2) { this.byPed.delete(p.i); a.ped = null; a.root.visible = false; }
    }
    let free = this.actors.filter((a) => !a.ped);
    if (free.length) {
      const cands = [];
      for (const p of peds) {
        if (!p.active || this.byPed.has(p.i)) continue;
        const dx = p.x - cam.x, dz = p.z - cam.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < R2) cands.push([d2, p]);
      }
      cands.sort((a, b) => a[0] - b[0]);
      for (const [, p] of cands) {
        const a = free.pop();
        if (!a) break;
        a.ped = p; this.byPed.set(p.i, a);
        a.root.visible = true;
        a.lastWalk = p.walkDist;
      }
    }
    // a much nearer person takes a rigged body from the farthest one, and
    // nobody close to the camera is ever drawn as a procedural figure
    const NEAR2 = 25 * 25;
    this.drawn = this.drawn || new Map();
    this.drawn.clear();
    const d2of = (p) => (p.x - cam.x) * (p.x - cam.x) + (p.z - cam.z) * (p.z - cam.z);
    for (const p of peds) {
      if (!p.active || this.byPed.has(p.i)) continue;
      const d2 = d2of(p);
      if (d2 > NEAR2) continue;
      let far = null, farD2 = 0;
      for (const a of this.actors) { if (!a.ped) continue; const ad2 = d2of(a.ped); if (ad2 > farD2) { farD2 = ad2; far = a; } }
      if (far && farD2 > d2 * 2.5 && farD2 > NEAR2) {
        this.byPed.delete(far.ped.i);
        far.ped = p; this.byPed.set(p.i, far); far.lastWalk = p.walkDist;
      } else this.drawn.set(p.i, null); // no body free: hide rather than show a crude figure
    }
    for (const [k, v] of this.byPed) this.drawn.set(k, v);
    return this.drawn;
  }

  update(dt) {
    if (!this.ready) return;
    for (const a of this.actors) {
      const p = a.ped;
      if (!p) continue;
      a.root.position.set(p.x, p.y, p.z);
      a.root.rotation.y = p.yaw;
      if (!a.actor) a.root.scale.setScalar((a.scale ?? this.baseScale) * (0.97 + (p.scale - 1) * 0.3));
      // ground speed from the simulation's own odometer
      const v = Math.max(0, (p.walkDist - (a.lastWalk ?? p.walkDist)) / Math.max(dt, 1e-3));
      a.lastWalk = p.walkDist;
      a.speed = THREE.MathUtils.damp(a.speed ?? v, v, 8, dt);
      const s = a.speed;
      if (a.actor) {
        const A = this.app, act = a.actor;
        act.talking = p.talkUntil > A.time;
        // eyes on the player when close (sooner if they are armed); not while fleeing
        const h = A.hero, dh = Math.hypot(h.pos.x - p.x, h.pos.z - p.z);
        const curious = !p.flee && h.visible && A.mode === 'explore' && (dh < 4.5 || (dh < 10 && A.combat?.armed));
        act.lookTarget = curious ? (a.look || (a.look = new THREE.Vector3())).set(h.pos.x, h.pos.y + 1.6, h.pos.z) : null;
        act.animate(dt, p.mode === 'sit' ? 0 : s);
        // seated on a bench: the shared seated pose (pelvis on the seat, feet planted, hands on thighs)
        p.sitW = THREE.MathUtils.damp(p.sitW || 0, p.mode === 'sit' ? 1 : 0, 5, dt);
        if (p.sitW > 0.01 && p.seat) {
          a.ik = a.ik || new ActorIK(act);
          a.ik.sit(new THREE.Vector3(p.seat.x, p.seat.y + 0.45, p.seat.z), p.seat.yaw, p.sitW);
        }
        continue;
      }
      const talking = s < 0.25 && a.acts.talk && p.talkUntil > this.app.time;
      const tw = { idle: s < 0.25 && !talking ? 1 : 0, walk: s >= 0.25 && s < 2.6 ? 1 : 0, run: s >= 2.6 ? 1 : 0, talk: talking ? 1 : 0 };
      for (const k of Object.keys(a.acts)) {
        a.w[k] = a.w[k] ?? 0;
        a.w[k] = THREE.MathUtils.damp(a.w[k], tw[k], 6, dt);
        a.acts[k].setEffectiveWeight(a.w[k]);
      }
      // stride-matched playback: the walk clip covers ~1.45 m per cycle
      a.acts.walk.timeScale = THREE.MathUtils.clamp(s / 1.25, 0.5, 1.8);
      a.acts.run.timeScale = THREE.MathUtils.clamp(s / 3.6, 0.6, 1.5);
      a.mixer.update(dt);
    }
  }
}

// A skinned, animated stand-in with the same small interface as the
// procedural Character (root, aim, arms[0].hand, animate()) so gameplay code
// can use either.
export class RiggedFigure {
  constructor(gltf, scale) {
    this.root = new THREE.Group();
    this.model = cloneSkinned(gltf.scene);
    this.model.scale.setScalar(scale);
    this.model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.acts = {};
    for (const n of ['Idle', 'Walk', 'Run']) {
      const c = gltf.animations.find((a) => a.name === n);
      if (!c) continue;
      const a = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(n === 'Idle' ? 1 : 0); a.time = Math.random() * c.duration;
      this.acts[n] = a;
    }
    this.w = { Idle: 1, Walk: 0, Run: 0 };
    let hand = null;
    this.model.traverse((o) => { if (o.isBone && o.name === 'mixamorigRightHand') hand = o; });
    // attach point that cancels the armature's unit scale
    this.handSocket = new THREE.Group();
    (hand || this.root).add(this.handSocket);
    this.arms = [{ hand: this.handSocket }];
    this.aim = 0;
    this.fixed = false;
  }

  animate(dt, speed) {
    if (!this.fixed) {
      this.root.updateMatrixWorld(true);
      const ws = new THREE.Vector3();
      this.handSocket.parent.getWorldScale(ws);
      this.handSocket.scale.setScalar(1 / Math.max(1e-4, ws.x));
      this.handSocket.rotation.set(0, 0, -Math.PI / 2);
      this.fixed = true;
    }
    const tw = { Idle: speed < 0.3 ? 1 : 0, Walk: speed >= 0.3 && speed < 3.2 ? 1 : 0, Run: speed >= 3.2 ? 1 : 0 };
    for (const k of Object.keys(this.acts)) {
      this.w[k] = THREE.MathUtils.damp(this.w[k], tw[k], 8, dt);
      this.acts[k].setEffectiveWeight(this.w[k]);
    }
    if (this.acts.Walk) this.acts.Walk.timeScale = THREE.MathUtils.clamp(speed / 1.6, 0.6, 1.6);
    if (this.acts.Run) this.acts.Run.timeScale = THREE.MathUtils.clamp(speed / 4.5, 0.7, 1.4);
    this.mixer.update(dt);
  }
}
