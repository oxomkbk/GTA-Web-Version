import * as THREE from 'three';
import { VEHICLES, PAINTS } from '../game/player.js';
import { buildCar } from '../world/carModel.js';
import { instanceHeroCar } from '../world/heroCar.js';
import { t, fmtMoney } from '../i18n/i18n.js';

// ----------------------------------------------------------------------------
// Garage & vehicle collection. Every card is a real drivable vehicle from the
// VEHICLES catalogue; the turntable preview is built from the same geometry
// the game drives. Owned cars can be selected (persisted), repainted, and
// delivered to the player; locked ones show how to get them (buy at the
// dealership, earn through a job, or take one from the street).
// ----------------------------------------------------------------------------

const ORDER = ['gt', 'vespera', 'coupe', 'sedan', 'suv', 'pickup', 'taxi', 'van', 'bus'];
const MAX = { vmax: 72, acc: 15, grip: 9 };

class Preview {
  constructor(canvas, app) {
    this.app = app;
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(2, devicePixelRatio));
    this.r.toneMapping = THREE.ACESFilmicToneMapping;
    this.r.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 100);
    const pm = new THREE.PMREMGenerator(this.r);
    // studio environment: soft box lights for clean car-paint reflections
    const env = new THREE.Scene();
    env.background = new THREE.Color(0x0b0d12);
    const box = (w, h, x, y, z, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m); };
    box(8, 2, 0, 6, 0, 0xffffff); box(6, 3, 6, 2, 3, 0xc8daf2); box(6, 3, -6, 2, -3, 0xffe2c0); box(4, 4, 0, 2, 7, 0xffffff); box(10, 1, 0, 1, -8, 0x404a5a);
    this.scene.environment = pm.fromScene(env, 0.04).texture;
    const key = new THREE.DirectionalLight(0xffffff, 3.2); key.position.set(4, 6, 3); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x9fc4ff, 1.6); rim.position.set(-5, 3, -4); this.scene.add(rim);
    this.r.toneMappingExposure = 1.35;
    this.scene.add(new THREE.HemisphereLight(0xbfd0ff, 0x202020, 0.5));
    const floor = new THREE.Mesh(new THREE.CircleGeometry(4.2, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.82, metalness: 0.0, envMapIntensity: 0.35 }));
    this.scene.add(floor);
    const ring = new THREE.Mesh(new THREE.RingGeometry(4.15, 4.22, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xe8c88f }));
    ring.position.y = 0.003; this.scene.add(ring);
    this.car = new THREE.Group(); this.scene.add(this.car);
    this.paint = new THREE.MeshPhysicalMaterial({ color: 0x8f0d1c, roughness: 0.3, metalness: 0.6, clearcoat: 1, clearcoatRoughness: 0.04 });
    this.glass = new THREE.MeshPhysicalMaterial({ color: 0x0b0e11, roughness: 0.03, metalness: 0.2, transparent: true, opacity: 0.85 });
    this.dark = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3 });
    this.light = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 1.9, 1.7) });
    this.tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 0.1, 0.08) });
    this.wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 28).rotateZ(Math.PI / 2);
    this.cache = {};
    this.spin = 0.6;
  }

  show(id, paint) {
    const V = VEHICLES[id];
    this.car.clear();
    if (V.hero && this.app?.heroCar) {
      const H = this.heroInst || (this.heroInst = instanceHeroCar(this.app.heroCar));
      this.car.add(H.body);
      for (const w of H.wheels) this.car.add(w.pivot);
      for (const m of H.paint) m.color.set(paint || V.paint);
      this.heroPaint = H.paint;
      this.dist = Math.max(6.5, V.spec.L * 1.55);
      return;
    }
    const m = this.cache[id] || (this.cache[id] = buildCar(V.spec));
    for (const [g, mat] of [[m.body, this.paint], [m.glass, this.glass], [m.dark, this.dark], [m.head, this.light], [m.tail, this.tail]]) if (g) this.car.add(new THREE.Mesh(g, mat));
    for (const w of m.wheels) {
      const wm = new THREE.Mesh(this.wheelGeo, this.dark);
      wm.scale.set(V.spec.wr * 0.62, V.spec.wr, V.spec.wr);
      wm.position.set(w.x, w.y, w.z);
      this.car.add(wm);
    }
    this.paint.color.set(paint || V.paint);
    const L = V.spec.L;
    this.dist = Math.max(6.5, L * 1.55);
  }

  frame(dt) {
    const c = this.r.domElement;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.floor(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    this.spin += dt * 0.35;
    this.cam.position.set(Math.sin(this.spin) * this.dist, this.dist * 0.32, Math.cos(this.spin) * this.dist);
    this.cam.lookAt(0, 0.7, 0);
    this.r.render(this.scene, this.cam);
  }

  dispose() { this.r.dispose(); }
}

export class Garage {
  constructor(app) {
    this.app = app;
    this.sel = null;
  }

  // how a locked vehicle can be obtained
  source(id) {
    const V = VEHICLES[id];
    if (id === 'vespera' && !this.app.career.done.sprint) return { kind: 'job', text: t('garage.viaJob', { job: t('missions.sprint.title') }) };
    if (V.price > 0) return { kind: 'buy', text: t('garage.viaDealer', { price: fmtMoney(V.price) }) };
    return { kind: 'street', text: t('garage.viaStreet') };
  }

  render(body) {
    const A = this.app, C = A.career;
    C.paints = C.paints || {};
    this.sel = this.sel || C.selected || A.player.vid || 'gt';
    const id = this.sel, V = VEHICLES[id];
    const owned = C.vehicles.includes(id);
    const src = owned ? null : this.source(id);
    const atGarage = A.places.get('garage') && Math.hypot(A.hero.pos.x - A.places.get('garage').pos.x, A.hero.pos.z - A.places.get('garage').pos.z) < 12;
    const bar = (k, v) => `<div class="g-stat"><span>${t(`garage.${k}`)}</span><i><b style="width:${Math.round(Math.min(1, v / MAX[k]) * 100)}%"></b></i></div>`;
    body.innerHTML = `<div class="garage">
      <ul class="g-list">${ORDER.map((k) => { const o = C.vehicles.includes(k); return `<li data-v="${k}" class="${k === id ? 'on' : ''} ${o ? 'own' : 'lock'}"><b>${t(`vehicles.${k}`)}</b><small>${t(`vehicleClass.${VEHICLES[k].cls}`)}${C.selected === k ? ' · ' + t('garage.active') : ''}${o ? '' : ' · 🔒'}</small></li>`; }).join('')}</ul>
      <div class="g-main">
        <div class="g-stage"><canvas></canvas><div class="g-badge">${owned ? t('garage.owned') : t('garage.locked')}</div></div>
        <div class="g-info">
          <p class="m-eyebrow">${t(`vehicleClass.${V.cls}`)}</p>
          <h2>${t(`vehicles.${id}`)}</h2>
          <p class="m-desc">${t(`garage.blurb.${id}`)}</p>
          ${bar('vmax', V.vmax)}${bar('acc', V.acc)}${bar('grip', V.grip)}
          <p class="g-spec">${t('shop.topSpeed', { v: Math.round(V.vmax * 3.6) })} · ${V.nitro ? t('garage.nitro') : t('garage.noNitro')}</p>
          ${owned ? `<div class="g-paints">${PAINTS.map((p, i) => `<button type="button" data-p="${i}" style="--c:${p.color}" class="${(C.paints[id] || V.paint) === p.color ? 'on' : ''}" title="${p.name}"></button>`).join('')}</div>` : `<p class="g-how">${src.text}</p>`}
          <div class="m-actions">
            ${owned ? `<button type="button" data-a="select" class="${C.selected === id ? 'ghost' : ''}">${C.selected === id ? t('garage.isActive') : t('garage.select')}</button>
              <button type="button" data-a="deliver">${atGarage ? t('garage.takeOut') : t('garage.deliver', { price: fmtMoney(80) })}</button>`
              : src.kind === 'buy' ? `<button type="button" data-a="route">${t('garage.routeDealer')}</button>` : src.kind === 'job' ? `<button type="button" data-a="routeJob">${t('hub.setRoute')}</button>` : ''}
          </div>
        </div>
      </div></div>`;
    body.querySelectorAll('[data-v]').forEach((li) => li.onclick = () => { this.sel = li.dataset.v; this.render(body); });
    body.querySelectorAll('[data-p]').forEach((b) => b.onclick = () => {
      C.paints[id] = PAINTS[+b.dataset.p].color;
      if (A.player.vid === id) { A.player.bodyMat.color.set(C.paints[id]); for (const m of A.player.hero?.paint || []) m.color.set(C.paints[id]); }
      A.audio.click?.(); A.game.save(); this.render(body);
    });
    const act = (a) => body.querySelector(`[data-a="${a}"]`);
    act('select')?.addEventListener('click', () => { C.selected = id; A.audio.click?.(); A.game.save(); A.ui.notify(t('garage.title'), t('garage.selected', { car: t(`vehicles.${id}`) })); this.render(body); });
    act('deliver')?.addEventListener('click', () => {
      if (!atGarage && !C.spend(80)) return;
      C.selected = id;
      A.deliverCar(id, C.paints[id]);
      A.ui.openHub(null);
    });
    act('route')?.addEventListener('click', () => { const d = A.places.get('dealer'); A.userWaypoint = { x: d.pos.x, z: d.pos.z }; A.ui.toast(t('hub.waypointSet')); });
    act('routeJob')?.addEventListener('click', () => { const d = A.missions.def('sprint'); A.userWaypoint = { x: d.giver.x, z: d.giver.z }; A.ui.toast(t('hub.waypointSet')); });
    // 3D preview
    const cv = body.querySelector('canvas');
    if (!this.preview) this.preview = new Preview(cv, A);
    else { cv.replaceWith(this.preview.r.domElement); }
    this.preview.show(id, C.paints[id]);
    cancelAnimationFrame(this.raf);
    let last = performance.now();
    const loop = (now) => {
      if (!this.preview.r.domElement.isConnected) return;
      this.preview.frame(Math.min(0.05, (now - last) / 1000)); last = now;
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }
}
