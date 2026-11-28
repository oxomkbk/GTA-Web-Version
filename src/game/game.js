import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';
import { PIER, WHEEL, HERO_TOWER } from '../world/layout.js';
import { Character } from './character.js';
import { t } from '../i18n/i18n.js';

// ----------------------------------------------------------------------------
// SOLANA BAY: LANTERN NIGHT
// An evening in a coastal city, from golden hour to the midnight festival.
//   Ch.1 Golden Hour          — meet Mara at the Coraline, photograph the city
//   Ch.2 Lanterns for the Bay — gather memory lanterns for the release
//   Ch.3 Above the City       — the Skyline Deck at blue hour
//   Ch.4 Lantern Night        — the festival on Solana Beach: lanterns, fireworks
// Then the city stays open: every viewpoint, every lantern, fireworks on the hour.
// ----------------------------------------------------------------------------

const SAVE_KEY = 'solana-bay-lantern-night-v1';

const MARKER_VERT = `varying vec2 vUv; varying vec3 vN; varying vec3 vV;
  void main(){ vUv = uv; vec4 wp = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp; }`;
// Objective beacon: a soft, rim-lit column of light (brightest at its
// silhouette, nearly clear where you look through it) with slow rising
// pulses, plus a glowing ring on the ground marking the spot.
export function beacon(color, radius = 1.6, height = 40) {
  const uniforms = { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uAlpha: { value: 1 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    vertexShader: MARKER_VERT,
    fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uAlpha; varying vec2 vUv; varying vec3 vN; varying vec3 vV;
      void main(){
        float rim = 1.0 - abs(dot(normalize(vN), normalize(vV)));
        float body = 0.05 + 0.95 * pow(rim, 2.5);
        float y = vUv.y;
        float fade = pow(1.0 - y, 2.2) * smoothstep(0.0, 0.025, y);
        float pulse = 0.75 + 0.25 * smoothstep(0.6, 1.0, sin(y * 18.0 - uTime * 2.2));
        gl_FragColor = vec4(uColor * body * fade * pulse * 0.9 * uAlpha, 1.0); }`,
  });
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.8, radius, height, 48, 1, true).translate(0, height / 2, 0), mat);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.01, radius * 1.6, 64).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uColor; uniform float uTime; uniform float uAlpha; varying vec2 vP;
      void main(){ float r = length(vP) / ${(radius * 1.6).toFixed(3)};
        float band = exp(-pow((r - 0.62) * 14.0, 2.0)) + 0.35 * exp(-pow((r - fract(uTime * 0.35)) * 10.0, 2.0)) * (1.0 - r);
        float fill = 0.12 * (1.0 - smoothstep(0.0, 0.62, r));
        gl_FragColor = vec4(uColor * (band + fill) * uAlpha, 1.0); }`,
  }));
  ring.position.y = 0.06;
  ring.renderOrder = 8;
  m.add(ring);
  m.frustumCulled = false;
  m.renderOrder = 8;
  return m;
}

function lanternGeometry() {
  return new THREE.LatheGeometry([[0.001, -0.32], [0.16, -0.3], [0.22, -0.1], [0.23, 0.1], [0.19, 0.28], [0.12, 0.33], [0.001, 0.34]].map(([r, y]) => new THREE.Vector2(r, y)), 16);
}

export class Game {
  constructor(app, ui) {
    this.app = app;
    this.ui = ui;
    this.rand = mulberry32(2026);
    this.time = 0;
    this.stage = 'title';
    this.dialogue = null;
    this.fireworksCooldown = 0;
    this.objective = null;
    this.progress = { stage: 0, lanterns: [], views: [], photos: [], clock: null, weather: 'clear', deckVisited: false, finale: false };
    this.buildViewpoints();
    this.buildLanterns();
    this.mara = new Character(app.lights, { skin: '#b27a5a', top: '#9b1d3a', top2: '#9b1d3a', bottom: '#9b1d3a', shoes: '#1a1a1a', hair: '#120c08', dress: true, hairLong: true, sleeves: false, scale: 0.96 });
    this.mara.root.visible = false;
    app.scene.add(this.mara.root);
    this.maraPos = new THREE.Vector3();
    this.maraYaw = 0;
    this.marker = beacon('#ffcf7a', 1.2, 60);
    this.marker.visible = false;
    app.scene.add(this.marker);
  }

  // ------------------------------------------------------------ content
  buildViewpoints() {
    const A = this.app, L = this.app.landscape;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    const d = L.deck;
    this.views = [
      { id: 'deck', pos: d ? V(d.x1 - 1.5, d.y, d.cz - 5) : V(260, 80, -60), look: V(720, 30, 60), cam: d ? V(d.x1 - 0.6, d.y + 2.4, d.cz - 8) : null },
      { id: 'pier', pos: V(PIER.x1 - 6, 1.6, (PIER.z0 + PIER.z1) / 2), look: V(120, 60, -40) },
      { id: 'tower', pos: V(HERO_TOWER.x - 47, 0.15, HERO_TOWER.z + 47), look: V(HERO_TOWER.x, 260, HERO_TOWER.z) },
      { id: 'coraline', pos: V(424, 0.25, -110), look: V(380, 12, -40) },
      { id: 'park', pos: V(-38, 0.16, 140), look: V(-50, 3, 150) },
      { id: 'oldtown', pos: V(-412, 0.15, -309), look: V(-420, 18, -230) },
      { id: 'canal', pos: V(-322, 0.15, 337), look: V(-392, 3, 350) },
      { id: 'bridge', pos: V(470, 0.1, 690), look: V(1400, 70, 820) },
      { id: 'dunes', pos: V(468, 0.1, -560), look: V(1250, 40, -620) },
    ];
    for (const v of this.views) {
      Object.defineProperty(v, 'name', { get: () => t(`views.${v.id}.name`) });
      Object.defineProperty(v, 'note', { get: () => t(`views.${v.id}.note`) });
    }
    this.viewMarkers = this.views.map((v) => {
      const m = beacon('#9fe3ff', 0.9, 22);
      m.position.copy(v.pos);
      m.visible = false;
      A.scene.add(m);
      return m;
    });
  }

  buildLanterns() {
    const r = this.rand;
    const L = this.app.landscape;
    const spots = [];
    const sidewalk = [[-410, -280], [-310, -190], [-190, -320], [-90, -190], [-10, 60], [90, 210], [210, -380], [310, 120], [-520, 110], [-290, 290], [110, -280], [210, 410], [-60, 410], [395, 260], [395, -430]];
    for (const [x, z] of sidewalk) spots.push([x + 0.5 * (r() - 0.5), 0.15, z]);
    for (const z of [-480, -240, 30, 330]) spots.push([428 + r() * 8, 0.25, z]);
    spots.push([PIER.x0 + 60, 1.6, (PIER.z0 + PIER.z1) / 2], [470, 0.05, 420]);
    if (L.deck) spots.push([L.deck.cx, L.deck.y, L.deck.z0 + 3], [L.deck.cx - 6, L.deck.y, L.deck.z1 - 3]);
    spots.push([-45, 0.16, 125]);
    this.lanterns = spots.map(([x, y, z], i) => ({ id: i, x, y: y + 1.5, z, got: false }));
    this.lanternMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.6, 0.6) });
    this.lanternMesh = new THREE.InstancedMesh(lanternGeometry(), this.lanternMat, this.lanterns.length);
    this.lanternMesh.frustumCulled = false;
    this.lanternMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.app.scene.add(this.lanternMesh);
  }

  // ------------------------------------------------------------ save / load
  hasSave() { try { return !!localStorage.getItem(SAVE_KEY); } catch { return false; } }
  save() {
    try {
      this.progress.clock = this.app.env.clock;
      this.progress.weather = this.app.env.weatherKey;
      this.progress.lanterns = this.lanterns.filter((l) => l.got).map((l) => l.id);
      const A = this.app;
      if (A.career) {
        this.progress.career = A.career.serialize();
        this.progress.combat = A.combat.serialize();
        const P = A.player;
        this.progress.vehicle = { vid: P.vid, paint: '#' + P.bodyMat.color.getHexString(), x: P.pos.x, z: P.pos.z, yaw: P.yaw, condition: P.condition };
        const h = A.mode === 'play' ? P.pos : A.hero.pos;
        this.progress.hero = { x: h.x, z: h.z, y: A.mode === 'play' ? null : h.y, hp: A.hero.hp };
      }
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.progress));
    } catch { /* storage unavailable: progress lives for this session */ }
  }
  load() {
    try {
      const p = JSON.parse(localStorage.getItem(SAVE_KEY));
      if (!p) return false;
      Object.assign(this.progress, p);
      for (const l of this.lanterns) l.got = (p.lanterns || []).includes(l.id);
      if (p.clock) this.app.env.clock = p.clock;
      if (p.weather) this.app.env.setWeather(p.weather, true);
      const A = this.app;
      A.career?.restore(p.career);
      A.combat?.restore(p.combat);
      if (p.vehicle && A.player) { A.player.setVehicle(p.vehicle.vid, p.vehicle.paint); A.player.place(p.vehicle.x, p.vehicle.z, p.vehicle.yaw); A.player.condition = p.vehicle.condition ?? 100; }
      return true;
    } catch { return false; }
  }
  wipe() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }

  get lanternCount() { return this.lanterns.filter((l) => l.got).length; }

  // ------------------------------------------------------------ flow
  newGame() {
    this.wipe();
    this.progress = { stage: 1, lanterns: [], views: [], photos: [], clock: null, weather: 'clear', deckVisited: false, finale: false };
    const A = this.app;
    if (A.career) {
      A.career.restore({ money: 1500, vehicles: ['gt'], outfit: 'harbor', done: {}, achievements: {}, discovered: {}, stats: { shots: 0, hits: 0, distance: 0, topSpeed: 0, spent: 0 } });
      A.combat.restore({ owned: { unarmed: true, pistol: true }, ammo: { pistol: { mag: 12, reserve: 48 }, smg: { mag: 0, reserve: 0 }, shotgun: { mag: 0, reserve: 0 }, rifle: { mag: 0, reserve: 0 } }, current: 'unarmed' });
      for (const k of ['smg', 'shotgun', 'rifle']) delete A.combat.owned[k];
      A.player.setVehicle('gt');
      A.player.place(404 - 5.6, -112, Math.PI);
      A.hero.hp = 100;
      A.missions?.active && A.missions.fail('missions.abandoned');
    }
    for (const l of this.lanterns) l.got = false;
    this.app.env.clock = 18 * 60 + 5;
    this.app.env.setWeather('clear', true);
    this.app.env.wetness = 0.55; // an afternoon shower has just passed
    this.app.hero.place(426, -128, -Math.PI / 2);
    this.app.heroCam.reset(this.app.hero);
    this.ui.banner(t('story.title'), t('story.ch1'));
    this.enterStage(1);
  }

  continueGame() {
    this.load();
    const s = Math.max(1, this.progress.stage);
    const hp = this.progress.hero;
    if (hp) { this.app.hero.place(hp.x, hp.z, -Math.PI / 2, hp.y ?? undefined); this.app.hero.hp = hp.hp ?? 100; } else this.app.hero.place(426, -128, -Math.PI / 2);
    this.app.heroCam.reset(this.app.hero);
    this.ui.banner(t('story.welcomeBack'), t(`story.chapterName.${s}`));
    this.enterStage(s, true);
  }

  enterStage(s, resume = false) {
    this.progress.stage = s;
    this.stage = 'play';
    const A = this.app;
    const deck = A.landscape.deck;
    if (s === 1) {
      this.placeMara(415, -126, Math.PI / 2);
      this.setObjective('story.obj.meetMara', this.maraPos, '#ffcf7a');
    } else if (s === 2) {
      this.placeMara(null);
      this.setObjective('story.obj.photoLanterns', null, null, { v: 0, l: 0 });
    } else if (s === 3) {
      if (deck) this.placeMara(deck.cx + 3, deck.cz + 2, Math.PI / 2, deck.y);
      this.setObjective('story.obj.elevator', new THREE.Vector3(A.landscape.elevator.x, 0, A.landscape.elevator.z), '#ffcf7a');
      if (!resume) this.ui.banner(t('story.chapter', { n: 3 }), t('story.chapterName.3'));
    } else if (s === 4) {
      const f = A.landscape.festival;
      this.placeMara(f.x + 8, f.z, Math.PI / 2, 0.05);
      this.setObjective('story.obj.festival', new THREE.Vector3(f.x + 8, 0, f.z), '#ff9ec0');
      if (!resume) this.ui.banner(t('story.chapter', { n: 4 }), t('story.chapterName.4'));
    } else {
      this.placeMara(null);
      this.setObjective(null);
    }
    this.save();
  }

  placeMara(x, z, yaw = 0, y) {
    if (x == null) { this.mara.root.visible = false; this.maraActive = false; return; }
    this.maraPos.set(x, y ?? this.app.layout.groundY(x, z), z);
    this.maraYaw = yaw;
    this.maraCurYaw = yaw;
    this.mara.root.visible = true;
    this.maraActive = true;
  }

  setObjective(key, pos, color, vars) {
    this.objective = key ? { key, vars, pos: pos ? pos.clone() : null, color, get text() { return t(this.key, this.vars); } } : null;
    this.marker.visible = !!pos;
    if (pos) {
      this.marker.position.set(pos.x, pos.y ?? 0, pos.z);
      this.marker.material.uniforms.uColor.value.set(color || '#ffcf7a');
    }
  }

  // lines are [speakerKey, lineKey]; resolved when shown so a language switch applies mid-conversation
  talk(lines, onDone) {
    this.dialogue = { lines, i: 0, onDone };
    this.showLine();
  }

  showLine() {
    const d = this.dialogue;
    if (!d) return;
    const [w, l] = d.lines[d.i];
    this.ui.dialogue(t(w), t(l));
  }

  advanceDialogue() {
    const d = this.dialogue;
    if (!d) return;
    d.i++;
    if (d.i >= d.lines.length) { this.dialogue = null; this.ui.dialogue(null); d.onDone?.(); return; }
    this.showLine();
  }

  talkToMara() {
    const s = this.progress.stage;
    const L = (k, n) => Array.from({ length: n }, (_, i) => [i === n - 1 && k === 'ch1' ? 'npc.you' : 'npc.mara', `story.mara.${k}.${i}`]);
    if (s === 1) {
      this.talk(L('ch1', 5), () => { this.ui.toast(t('story.hintMarkers')); this.enterStage(2); this.ui.banner(t('story.chapter', { n: 2 }), t('story.chapterName.2')); });
    } else if (s === 3) {
      this.talk([['npc.mara', 'story.mara.ch3.0'], ['npc.mara', 'story.mara.ch3.1'], ['npc.you', 'story.mara.ch3.2'], ['npc.mara', 'story.mara.ch3.3']], () => this.enterStage(4));
    } else if (s === 4) {
      this.talk([['npc.mara', 'story.mara.ch4.0'], ['npc.mara', 'story.mara.ch4.1']], () => this.startFinale());
    } else if (s >= 5) {
      this.talk([['npc.mara', 'story.mara.after.0'], ['npc.you', 'story.mara.after.1']]);
    }
  }

  capture(v) {
    if (this.progress.views.includes(v.id)) { this.ui.toast(t('story.alreadyAlbum', { name: v.name })); return; }
    this.progress.views.push(v.id);
    this.photoView = { v, t: 0, from: this.app.camera.position.clone(), lookFrom: this.app.heroCam.look.clone() };
  }

  // cinematic hold on a captured viewpoint, then the photo is developed
  updatePhotoView(dt, camera) {
    const pv = this.photoView;
    pv.t += dt;
    const v = pv.v;
    const camPos = v.cam || v.pos.clone().add(new THREE.Vector3(0, 1.7, 0)).add(v.pos.clone().sub(v.look).setY(0).normalize().multiplyScalar(1.5));
    const k = Math.min(1, pv.t / 1.8);
    const e = k * k * (3 - 2 * k);
    camera.position.lerpVectors(pv.from, camPos, e);
    camera.up.set(0, 1, 0);
    camera.lookAt(pv.lookFrom.clone().lerp(v.look, e));
    camera.fov = THREE.MathUtils.lerp(55, 46, e);
    camera.updateProjectionMatrix();
    this.app.post.focusDistance = camPos.distanceTo(v.look);
    if (pv.t > 2.1 && !pv.shot) {
      pv.shot = true;
      this.ui.flash();
      this.app.audio.shutter?.();
      this.app.thumbnail(480, 270).then((url) => {
        if (url) { this.progress.photos.push({ id: v.id, name: v.name, url }); if (this.progress.photos.length > 16) this.progress.photos.shift(); this.save(); }
      });
      this.ui.banner(v.name, t('story.viewpointN', { n: this.progress.views.length, total: this.views.length }));
      this.app.career?.earn(120, v.name);
      this.ui.subtitle('', v.note);
    }
    if (pv.t > 4.6) {
      this.photoView = null;
      this.app.heroCam.init = false;
      this.app.post.focusDistance = 0;
      this.save();
    }
  }

  startFinale() {
    this.stage = 'timelapse';
    this.finaleT = 0;
    this.setObjective(null);
    this.ui.banner(t('story.chapterName.4'), t('story.waitMidnight'));
    this.app.env.setWeather('clear');
    this.app.env.locked = true;
    this.app.audio.music?.('romance');
  }

  userFirework() {
    if (this.fireworksCooldown > 0) return;
    this.fireworksCooldown = 0.6;
    const p = this.app.mode === 'play' ? this.app.player.pos : this.app.hero.pos;
    this.app.fireworks.launch(new THREE.Vector3(p.x + 2, p.y + 0.5, p.z), { height: 70 + this.rand() * 50 });
  }

  // ------------------------------------------------------------ interaction
  interactables(h) {
    const A = this.app;
    const out = [];
    const near = (x, y, z, r) => Math.hypot(h.x - x, h.z - z) < r && Math.abs(h.y - y) < 3;
    if (A.mode !== 'explore') return out;
    if (this.maraActive && near(this.maraPos.x, this.maraPos.y, this.maraPos.z, 3)) out.push({ pos: this.maraPos, kind: 'talk', prio: 2, label: t('prompt.talkTo', { name: t('npc.mara') }), act: () => this.talkToMara() });
    if (this.progress.stage >= 2) for (const v of this.views) {
      if (near(v.pos.x, v.pos.y, v.pos.z, 4.5)) out.push({ pos: v.pos, kind: 'photo', prio: 1, label: this.progress.views.includes(v.id) ? t('prompt.inAlbum', { name: v.name }) : t('prompt.photograph', { name: v.name }), act: () => this.capture(v) });
    }
    const L = A.landscape;
    if (L.elevator && near(L.elevator.x, 0.15, L.elevator.z, 3.5)) out.push({ pos: L.elevator, kind: 'elevator', prio: 1, label: t('prompt.rideUp'), act: () => this.ride(true) });
    if (L.deck && near(L.deck.x1 - 2.5, L.deck.y, L.deck.cz, 3)) out.push({ pos: { x: L.deck.x1 - 2.5, z: L.deck.cz }, kind: 'elevator', prio: 1, label: t('prompt.rideDown'), act: () => this.ride(false) });
    return out;
  }

  ride(up) {
    const A = this.app, L = A.landscape;
    A.post.requestCapture(1.4);
    if (up) { A.hero.place(L.deck.x1 - 3, L.deck.cz, -Math.PI / 2, L.deck.y); this.progress.deckVisited = true; }
    else A.hero.place(L.elevator.x + 1, L.elevator.z, Math.PI / 2, 0.15);
    A.heroCam.reset(A.hero);
    this.ui.toast(up ? t('story.roofLevel') : t('story.streetLevel'));
    if (up && this.progress.stage === 3) this.setObjective('story.obj.findMara', this.maraPos, '#ffcf7a');
  }

  interact(action) {
    if (this.dialogue) { if (action === 'interact' || action === 'jump') this.advanceDialogue(); return; }
    this.app.interaction.trigger(action);
  }

  // ------------------------------------------------------------ frame
  update(dt, glows) {
    this.time += dt;
    this.fireworksCooldown -= dt;
    const A = this.app;
    const t = A.time;
    const env = A.env;
    this.marker.material.uniforms.uTime.value = t;
    const cam = A.camera.position;
    const fadeNear = (m) => { const d = Math.hypot(cam.x - m.position.x, cam.z - m.position.z); return THREE.MathUtils.smoothstep(d, 6, 22); };
    this.marker.material.uniforms.uAlpha.value = fadeNear(this.marker);
    this.views.forEach((v, i) => {
      const m = this.viewMarkers[i];
      m.visible = this.stage !== 'title' && this.progress.stage >= 2 && !this.progress.views.includes(v.id);
      m.material.uniforms.uTime.value = t;
      m.material.uniforms.uAlpha.value = fadeNear(m);
    });
    // memory lanterns
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const who = A.mode === 'play' ? A.player.pos : A.hero.pos;
    this.lanterns.forEach((l, k) => {
      if (l.got || this.progress.stage < 2) { mtx.makeScale(0, 0, 0); this.lanternMesh.setMatrixAt(k, mtx); return; }
      const bob = Math.sin(t * 1.6 + k) * 0.15;
      e.set(Math.sin(t + k) * 0.08, t * 0.4 + k, 0); q.setFromEuler(e);
      p.set(l.x, l.y + bob, l.z); sc.setScalar(1);
      mtx.compose(p, q, sc);
      this.lanternMesh.setMatrixAt(k, mtx);
      glows.add(l.x, l.y + bob, l.z, 2.2, 1.0, 0.35, 1.4, 0);
      glows.add(l.x, l.y + bob, l.z, 0.3, 0.12, 0.03, 6, 0);
      if (this.stage === 'play' && Math.hypot(who.x - l.x, who.z - l.z) < 2.2 && Math.abs(who.y + 1 - l.y) < 2.5) {
        l.got = true;
        A.audio.chime();
        this.ui.toast(t('story.lanternN', { n: this.lanternCount, total: this.lanterns.length }));
        A.career?.earn(50);
        if (this.lanternCount >= this.lanterns.length) A.career?.unlock('collector');
        this.save();
      }
    });
    this.lanternMesh.instanceMatrix.needsUpdate = true;

    // Mara: idle, turns toward the hero, waves when you approach
    if (this.maraActive) {
      const h = A.hero.pos;
      const d = Math.hypot(h.x - this.maraPos.x, h.z - this.maraPos.z);
      const want = d < 9 ? Math.atan2(h.x - this.maraPos.x, h.z - this.maraPos.z) : this.maraYaw;
      let dy = want - this.maraCurYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.maraCurYaw += dy * Math.min(1, dt * 3);
      this.mara.root.position.copy(this.maraPos);
      this.mara.root.rotation.y = this.maraCurYaw;
      const greet = d < 12 && d > 3.2 && !this.dialogue && this.stage === 'play' ? 1 : 0;
      this.mara.animate(dt, 0, true, 0, dy * 2, greet);
    }

    // stage logic
    const s = this.progress.stage;
    if (s === 2 && this.stage === 'play') {
      const views = this.progress.views.length, lan = this.lanternCount;
      if (this.objective?.key === 'story.obj.photoLanterns') this.objective.vars = { v: Math.min(views, 2), l: Math.min(lan, 6) }; else this.setObjective('story.obj.photoLanterns', null, null, { v: Math.min(views, 2), l: Math.min(lan, 6) });
      if (views >= 2 && lan >= 6 && !this.photoView) {
        this.ui.banner(t('story.ready'), t('story.maraWaiting'));
        if (env.hour < 19.3) env.clock = Math.max(env.clock, 19.3 * 60);
        this.enterStage(3);
      }
    }
    if (s >= 5 && this.stage === 'play') {
      { const vars = { v: this.progress.views.length, vt: this.views.length, l: this.lanternCount, lt: this.lanterns.length }; if (this.objective?.key === 'story.obj.freeRoam') this.objective.vars = vars; else this.setObjective('story.obj.freeRoam', null, null, vars); }
      const m = env.clock % 60;
      if (m < 0.5 && !this.hourly && env.hour > 20) { this.hourly = true; A.fireworks.show(new THREE.Vector3(720, 2, 104), 28); }
      if (m > 1) this.hourly = false;
    }

    // finale: time-lapse to midnight, then the lantern release and the show
    if (this.stage === 'timelapse') {
      this.finaleT += dt;
      env.rate = 22;
      if (env.hour >= 23.97 || env.hour < 6) {
        env.rate = 1 / 4.5;
        env.clock = Math.floor(env.clock / 1440) * 1440 + 23 * 60 + 59.6;
        this.stage = 'finale';
        this.finaleT = 0;
        A.setMode('finale');
        const f = A.landscape.festival;
        A.hero.place(f.x + 9.5, f.z - 1.2, Math.PI / 2, 0.05);
        this.placeMara(f.x + 9.5, f.z + 0.2, Math.PI / 2, 0.05);
        A.fireworks.releaseLanterns(new THREE.Vector3(470, 0, 140), 120);
        this.ui.banner(t('story.midnight'), t('story.happy'));
      }
    }
    if (this.stage === 'finale') {
      this.finaleT += dt;
      if (this.finaleT > 4 && !this.showStarted) { this.showStarted = true; A.fireworks.show(new THREE.Vector3(720, 2, 120), 80); }
      const lines = [[8, 'npc.mara', 'story.finale.0'], [30, 'npc.mara', 'story.finale.1'], [62, 'npc.you', 'story.finale.2'], [66, 'npc.mara', 'story.finale.3']];
      for (const [at, w, line] of lines) if (this.finaleT >= at && this.finaleT - dt < at) this.ui.subtitle(t(w), t(line));
      if (this.finaleT > 96) {
        this.stage = 'play';
        this.showStarted = false;
        A.env.locked = false;
        this.progress.finale = true;
        this.enterStage(5);
        A.setMode('explore');
        A.audio.music?.('night');
        this.ui.banner(t('story.theEnd'), t('story.yours'));
      }
    }

    // objective + waypoint: an active side mission takes precedence over the story
    const mo = A.missions?.objective();
    const obj = mo ? { text: mo.text, pos: mo.pos, color: '#ffd23f' } : this.objective ? { text: this.objective.text, pos: this.objective.pos, color: this.objective.color } : null;
    this.marker.visible = !mo && !!this.objective?.pos;
    if (obj?.pos && A.mode !== 'finale') {
      const from = A.camera.position;
      const dx = obj.pos.x - from.x, dz = obj.pos.z - from.z;
      this.ui.waypoint(Math.atan2(-dx, -dz), Math.hypot(dx, dz), obj.color);
    } else if (A.userWaypoint && A.mode !== 'finale') {
      const from = A.camera.position, w = A.userWaypoint;
      const dx = w.x - from.x, dz = w.z - from.z;
      if (Math.hypot(dx, dz) < 12) A.userWaypoint = null;
      this.ui.waypoint(Math.atan2(-dx, -dz), Math.hypot(dx, dz), '#c9a6ff');
    } else this.ui.waypoint(null);
    this.ui.objective(this.stage === 'title' ? '' : (obj?.text || ''));
  }

  // finale cinematography around the couple on the beach
  finaleCamera(camera, t) {
    const h = this.app.hero.pos;
    const shots = [
      (u) => [new THREE.Vector3(h.x - 7 - u * 2, 1.6, h.z - 2), new THREE.Vector3(720, 70 + u * 30, 120)],
      (u) => [new THREE.Vector3(h.x + 6, 1.2, h.z + 5 - u * 3), new THREE.Vector3(h.x, 1.6, h.z)],
      (u) => [new THREE.Vector3(480 + u * 6, 2.2, 60), new THREE.Vector3(720, 120, 130)],
      (u) => [new THREE.Vector3(512 + u * 14, 3.4, (PIER.z0 + PIER.z1) / 2 + 1.5), new THREE.Vector3(760, 125, 60)],
      (u) => [new THREE.Vector3(h.x - 3, 1.4 + u * 0.5, h.z - 0.4), new THREE.Vector3(720, 110, 125)],
      (u) => [new THREE.Vector3(440, 2.4 + u * 34, 20), new THREE.Vector3(WHEEL.x + 120, 90, 104)],
    ];
    const len = 12;
    const k = Math.floor(t / len) % shots.length;
    const u = (t % len) / len;
    const [p, target] = shots[k](u * u * (3 - 2 * u));
    camera.position.copy(p);
    camera.up.set(0, 1, 0);
    camera.lookAt(target);
    camera.fov = k === 1 ? 40 : 50;
    camera.updateProjectionMatrix();
    this.app.post.focusDistance = k === 1 || k === 4 ? p.distanceTo(h) : 0;
  }
}
