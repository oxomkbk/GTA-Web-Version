import * as THREE from 'three';
import { Builder, lin } from './builder.js';
import { mulberry32 } from '../core/util.js';
import { P, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, signalState } from './layout.js';

// Street-level infrastructure and environmental storytelling. Everything is
// placed by a rule tied to function: wires follow the older residential
// streets, signs sit at the approach to crossings, terraces belong to hotels,
// road works block a lane next to an open trench, a building being renovated
// carries scaffold and work lights.

function inst(geo, mat, list, place, name) {
  const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
  const d = new THREE.Object3D();
  list.forEach((it, i) => {
    d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1);
    place(d, it, i);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  mesh.count = list.length;
  mesh.computeBoundingSphere();
  mesh.name = name;
  return mesh;
}

export class StreetProps {
  constructor(layout, mats, glows, city) {
    this.layout = layout;
    this.mats = mats;
    this.glows = glows;
    this.group = new THREE.Group();
    this.group.name = 'streetProps';
    this.rand = mulberry32(31415);
    this.lights = [];
    this.flashers = [];
    this.pedSignals = [];
    this.metal = new Builder({ color: 3 });
    this.wood = new Builder({ color: 3 });
    this.utilityPoles();
    this.signage();
    this.terraces(city.cafeLots || []);
    this.renovation(city);
    this.roadWorks();
    this.clutter();
    const m = new THREE.Mesh(this.metal.geometry(), mats.metal);
    m.name = 'propMetal';
    const w = new THREE.Mesh(this.wood.geometry(), mats.trim);
    w.name = 'propWood';
    this.group.add(m, w);
  }

  // ------------------------------------------------------------ overhead wires
  utilityPoles() {
    const rand = this.rand;
    const poleC = lin('#4a3a2c'), wire = lin('#0c0c0d'), xfmr = lin('#5d6266');
    const poles = [];
    for (const b of this.layout.blocks) {
      if (!['residential', 'commercial', 'outskirts'].includes(b.district)) continue;
      if (rand() > 0.55) continue;
      // one side of the street south of the block
      const z = b.z0 + 8.35;
      const run = [];
      for (const x of [b.x0 + 35, b.x0 + 65]) run.push([x + rand() * 2, z]);
      poles.push(run);
    }
    for (const run of poles) {
      const tops = [];
      for (const [x, z] of run) {
        const H = 10.5 + this.rand() * 1.2;
        this.wood.cylinder(x, 0.15, z, 0.16, H, 8, { color: poleC }, { rTop: 0.12 });
        this.wood.box(x, 0.15 + H - 0.5, z, 0.14, 0.14, 2.4, { color: poleC });
        this.wood.box(x, 0.15 + H - 1.4, z, 0.12, 0.12, 1.6, { color: poleC });
        for (const o of [-1.0, -0.35, 0.35, 1.0]) this.metal.cylinder(x, 0.15 + H - 0.43, z + o, 0.04, 0.16, 6, { color: lin('#6b7a80') });
        if (this.rand() < 0.35) {
          this.metal.cylinder(x, 0.15 + H - 3.2, z - 0.42, 0.32, 1.1, 10, { color: xfmr });
          this.metal.beam([x, 0.15 + H - 2.4, z - 0.15], [x, 0.15 + H - 2.4, z - 0.4], 0.06, 0.06, { color: xfmr });
        }
        // street light bracket on some poles (cobra head)
        tops.push({ x, z, y: 0.15 + H - 0.28 });
      }
      for (let k = 0; k < tops.length - 1; k++) {
        const a = tops[k], b = tops[k + 1];
        for (const [o, dy, sag] of [[-1.0, 0, 0.55], [-0.35, 0, 0.45], [0.35, 0, 0.45], [1.0, 0, 0.55], [0, -0.95, 0.35]]) {
          this.catenary([a.x, a.y + dy, a.z + o], [b.x, b.y + dy, b.z + o], sag, 0, wire);
        }
        // service drop to the building behind
        if (this.rand() < 0.7) {
          const sx = (a.x + b.x) / 2 + (this.rand() - 0.5) * 6;
          this.catenary([a.x, a.y - 0.9, a.z], [sx, a.y - 3.5, a.z + 4.8], 0.5, 0, wire);
        }
      }
      for (const t of tops) this.layout.addCollider(t.x - 0.3, t.z - 0.3, t.x + 0.3, t.z + 0.3, t.y);
    }
  }

  catenary(a, b, sag, lateral, color) {
    const n = 10;
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(Math.PI * t) * sag, a[2] + (b[2] - a[2]) * t];
      if (lateral) { p[0] += 0; }
      if (prev) this.metal.beam(prev, p, 0.022, 0.022, { color });
      prev = p;
    }
    if (lateral) {
      // shift copies along the crossarm
      void lateral;
    }
  }

  // ------------------------------------------------------------ signs & signals
  signage() {
    const posts = [], plates = [], cams = [];
    const colors = { stop: '#b3121a', oneway: '#111111', noparking: '#e8e8e8', ped: '#f2c230', bus: '#1a4fa0', speed: '#e8e8e8' };
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (let j = ST_MIN; j <= ST_MAX; j++) {
        const X = i * P, Z = j * P;
        const h = ((i * 13 + j * 7) % 5 + 5) % 5;
        // regulatory sign on the approach corner
        const corners = [[X - 11.2, Z - 15], [X + 11.2, Z + 15], [X + 15, Z - 11.2], [X - 15, Z + 11.2]];
        corners.forEach(([x, z], k) => {
          if (i === AVE_MAX && x > X) return;
          if ((h + k) % 2) return;
          const kind = ['noparking', 'oneway', 'speed', 'ped', 'bus'][(h + k) % 5];
          posts.push({ x, z });
          plates.push({ x, z, kind, rot: k < 2 ? (k === 0 ? 0 : Math.PI) : (k === 2 ? -Math.PI / 2 : Math.PI / 2) });
        });
        if (h === 2) cams.push({ x: X - 10.2 + 4.2, z: Z + 10.2, rot: Math.PI });
        // pedestrian signal heads (lit), one per crossing corner
        for (const [x, z, axis] of [[X - 10.2, Z + 10.2, 'z'], [X + 10.2, Z - 10.2, 'z'], [X + 10.2, Z + 10.2, 'x'], [X - 10.2, Z - 10.2, 'x']]) {
          if (i === AVE_MAX && x > X) continue;
          this.pedSignals.push({ x: x + 0.25, y: 3.0, z, i, j, axis });
        }
      }
    }
    const post = new Builder({ color: 3 });
    post.cylinder(0, 0, 0, 0.035, 2.7, 6, { color: lin('#6f757a') });
    this.group.add(inst(post.geometry(), this.mats.metalProps, posts, (d, p) => d.position.set(p.x, 0.15, p.z), 'signPosts'));
    const plate = new Builder({ color: 3 });
    plate.box(0, 2.45, 0.05, 0.6, 0.6, 0.025, { color: [1, 1, 1] });
    plate.box(0, 2.45, 0.035, 0.66, 0.66, 0.01, { color: [0.9, 0.9, 0.9] });
    const pm = inst(plate.geometry(), this.mats.metalProps, plates, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'signPlates');
    plates.forEach((p, k) => pm.setColorAt(k, new THREE.Color(colors[p.kind])));
    pm.instanceColor.needsUpdate = true;
    this.group.add(pm);
    const cam = new Builder({ color: 3 });
    cam.box(0, 6.35, 0, 0.18, 0.16, 0.42, { color: lin('#d9dcdf') });
    cam.box(0, 6.35, 0.22, 0.14, 0.12, 0.05, { color: lin('#0a0a0a') });
    cam.box(0, 6.5, 0, 0.05, 0.12, 0.05, { color: lin('#555') });
    this.group.add(inst(cam.geometry(), this.mats.metalProps, cams, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'trafficCams'));
  }

  updatePedSignals(time, glows, camera) {
    const cam = camera.position;
    for (const s of this.pedSignals) {
      const dx = s.x - cam.x, dz = s.z - cam.z;
      if (dx * dx + dz * dz > 260 * 260) continue;
      // walk when the parallel vehicle phase is green
      const st = signalState(s.i, s.j, time, s.axis);
      if (st === 0) glows.add(s.x, s.y + 0.15, s.z, 1.4, 1.5, 1.6, 0.32, 0);
      else {
        const flashing = st === 1 && (time % 1) < 0.5;
        if (!flashing) glows.add(s.x, s.y - 0.05, s.z, 2.2, 0.75, 0.1, 0.32, 0);
      }
    }
    for (const f of this.flashers) {
      if ((time + f.ph) % 1.0 < 0.45) glows.add(f.x, f.y, f.z, 3.2, 1.6, 0.1, 0.55, 0);
    }
  }

  // ------------------------------------------------------------ hotel terraces
  terraces(lots) {
    const tables = [], chairs = [], parasols = [];
    const cloth = ['#f4f1e8', '#1f5f45', '#8c1f2b', '#2c7a8c', '#e85d8a'];
    for (const lot of lots) {
      const n = Math.max(2, Math.floor(lot.w / 4.2));
      for (let k = 0; k < n; k++) {
        const z = lot.z - lot.w / 2 + (k + 0.5) * (lot.w / n);
        const x = lot.x + 0.4;
        tables.push({ x, z });
        for (const [ox, oz, r] of [[0.65, 0, -Math.PI / 2], [-0.65, 0, Math.PI / 2], [0, 0.65, Math.PI], [0, -0.65, 0]]) if (this.rand() < 0.8) chairs.push({ x: x + ox, z: z + oz, r: r + (this.rand() - 0.5) * 0.4 });
        if (k % 2 === 0) parasols.push({ x, z, c: cloth[Math.floor(this.rand() * cloth.length)] });
      }
      // string lights along the terrace
      for (let t = 0; t <= 1; t += 1 / 12) {
        const z = lot.z - lot.w / 2 + t * lot.w;
        this.glows.add(lot.x + 1.6, 4.0 - Math.sin(t * Math.PI * 3) ** 2 * 0.35, z, 1.2, 0.8, 0.4, 0.35, 0);
      }
      this.lights.push({ x: lot.x + 0.6, y: 2.6, z: lot.z, color: [1, 0.7, 0.45], intensity: 30 });
    }
    const tb = new Builder({ color: 3 });
    tb.cylinder(0, 0, 0, 0.05, 0.72, 8, { color: lin('#2a2a2a') });
    tb.cylinder(0, 0.72, 0, 0.36, 0.03, 16, { color: lin('#d9d4c7') });
    tb.cylinder(0, 0, 0, 0.22, 0.03, 12, { color: lin('#2a2a2a') });
    const ch = new Builder({ color: 3 });
    const cc = lin('#3b2a1e');
    ch.box(0, 0.45, 0, 0.42, 0.04, 0.42, { color: cc });
    ch.box(0, 0.68, -0.19, 0.42, 0.42, 0.03, { color: cc });
    for (const [x, z] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]]) ch.box(x, 0.22, z, 0.03, 0.45, 0.03, { color: lin('#222') });
    const ps = new Builder({ color: 3 });
    ps.cylinder(0, 0, 0, 0.03, 2.5, 6, { color: lin('#ddd') });
    ps.cylinder(0, 2.15, 0, 1.4, 0.45, 12, { color: [1, 1, 1] }, { rTop: 0.05 });
    this.group.add(inst(tb.geometry(), this.mats.metalProps, tables, (d, p) => d.position.set(p.x, 0.15, p.z), 'cafeTables'));
    this.group.add(inst(ch.geometry(), this.mats.metalProps, chairs, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.r; }, 'cafeChairs'));
    const pm = inst(ps.geometry(), this.mats.metalProps, parasols, (d, p) => d.position.set(p.x, 0.15, p.z), 'parasols');
    parasols.forEach((p, k) => pm.setColorAt(k, new THREE.Color(p.c)));
    if (pm.instanceColor) pm.instanceColor.needsUpdate = true;
    this.group.add(pm);
    this.terraceSeats = chairs;
  }

  // ------------------------------------------------------------ renovation site
  renovation(city) {
    // scaffold the street face of a mid-rise walk-up in Old Town
    const cands = this.layout.colliders.filter((c) => c.h > 14 && c.h < 32 && c.x0 < -150 && c.x0 > -560 && Math.abs(((c.z0 % 100) + 100) % 100 - 13) < 0.6 && (c.x1 - c.x0) > 14);
    const picks = [cands[3], cands[Math.floor(cands.length / 2)]].filter(Boolean);
    const steel = lin('#8b8f93'), plank = lin('#6b5a3c'), net = lin('#2f5d6e');
    for (const c of picks) {
      const z = c.z0 - 0.9;
      for (let x = c.x0 + 0.5; x <= c.x1 - 0.4; x += 2.5) this.metal.beam([x, 0.15, z], [x, c.h + 1.2, z], 0.05, 0.05, { color: steel });
      for (let x = c.x0 + 0.5; x <= c.x1 - 0.4; x += 2.5) this.metal.beam([x, 0.15, z - 0.8], [x, c.h + 1.2, z - 0.8], 0.05, 0.05, { color: steel });
      for (let y = 2.2; y < c.h + 1; y += 2.0) {
        this.metal.beam([c.x0 + 0.5, y, z], [c.x1 - 0.4, y, z], 0.045, 0.045, { color: steel });
        this.metal.beam([c.x0 + 0.5, y + 1.0, z - 0.8], [c.x1 - 0.4, y + 1.0, z - 0.8], 0.04, 0.04, { color: steel });
        this.wood.box((c.x0 + c.x1) / 2, y + 0.03, z - 0.4, c.x1 - c.x0 - 1, 0.05, 0.75, { color: plank });
        for (let x = c.x0 + 0.5; x < c.x1 - 2.5; x += 5) this.metal.beam([x, y, z - 0.8], [x + 2.5, y + 2, z - 0.8], 0.035, 0.035, { color: steel });
      }
      // debris netting on upper half, hoarding at street level
      const nb = this.metal;
      nb.box((c.x0 + c.x1) / 2, (c.h * 0.55 + c.h + 1.2) / 2, z - 0.86, c.x1 - c.x0 - 0.6, c.h + 1.2 - c.h * 0.55, 0.02, { color: net });
      this.wood.box((c.x0 + c.x1) / 2, 1.25, z - 1.4, c.x1 - c.x0, 2.2, 0.06, { color: lin('#3c4a3e') });
      for (let k = 0; k < 3; k++) {
        const x = c.x0 + 2 + k * ((c.x1 - c.x0 - 4) / 2);
        this.glows.add(x, 2.4, z - 1.5, 2.6, 2.2, 1.6, 0.6, 0);
        this.lights.push({ x, y: 2.4, z: z - 1.6, color: [1, 0.85, 0.65], intensity: 18 });
      }
      this.flashers.push({ x: c.x0 + 0.5, y: 2.5, z: z - 1.45, ph: 0.3 });
      this.layout.addCollider(c.x0, z - 1.5, c.x1, c.z0, c.h + 1.2);
    }
    void city;
  }

  // ------------------------------------------------------------ road works
  roadWorks() {
    // outer westbound lane of Bay St closed for a utility trench
    const z = 0 * P - 5.6, x0 = -260, x1 = -232;
    const barrier = new Builder({ color: 3 });
    const red = lin('#c62020'), white = lin('#e8e8e8');
    for (let x = x0; x <= x1; x += 2.0) {
      for (let k = 0; k < 4; k++) barrier.box(x + 0.25 * k - 0.38, 0.85, z - 1.9, 0.25, 0.22, 0.05, { color: k % 2 ? white : red });
      barrier.box(x - 0.45, 0.45, z - 1.9, 0.05, 0.9, 0.05, { color: lin('#333') });
      barrier.box(x + 0.6, 0.45, z - 1.9, 0.05, 0.9, 0.05, { color: lin('#333') });
    }
    for (const xx of [x0 - 6, x0 - 4, x0 - 2]) barrier.cylinder(xx, 0, z + (xx - x0) * 0.25, 0.18, 0.72, 10, { color: lin('#e85d10') }, { rTop: 0.03 });
    // trench & steel plate
    barrier.box((x0 + x1) / 2, 0.012, z, x1 - x0 - 2, 0.02, 2.6, { color: lin('#2b241e') });
    barrier.box(x0 + 6, 0.03, z, 2.4, 0.03, 2.2, { color: lin('#3c3f43') });
    // compact excavator body
    barrier.box(x0 + 14, 1.1, z, 2.1, 1.4, 2.6, { color: lin('#e3a51c') });
    barrier.box(x0 + 14, 0.4, z, 2.4, 0.6, 2.2, { color: lin('#222') });
    barrier.box(x0 + 14.3, 1.95, z + 0.3, 1.1, 0.8, 1.2, { color: lin('#1a1c1e') });
    barrier.beam([x0 + 14.5, 1.6, z - 1.0], [x0 + 17.5, 2.6, z - 1.0], 0.25, 0.3, { color: lin('#e3a51c') });
    barrier.beam([x0 + 17.5, 2.6, z - 1.0], [x0 + 18.8, 0.3, z - 0.9], 0.2, 0.25, { color: lin('#e3a51c') });
    const m = new THREE.Mesh(barrier.geometry(), this.mats.metalProps);
    m.name = 'roadWorks';
    this.group.add(m);
    for (let x = x0; x <= x1; x += 6) this.flashers.push({ x, y: 1.15, z: z - 1.9, ph: x * 0.13 });
    this.layout.roadWorks = { z, x0: x0 - 6, x1 };
    this.layout.addCollider(x0 - 1, z - 2.0, x1 + 1, z + 1.3, 3);
  }

  // ------------------------------------------------------------ dumpsters, bags, planters, bike racks
  clutter() {
    const dumpsters = [], bags = [], planters = [], racks = [];
    for (const b of this.layout.blocks) {
      if (['park', 'parking', 'outskirts'].includes(b.district)) continue;
      const r = this.rand;
      if (r() < 0.45) {
        // dumpster in the building gap / service side of the block
        const side = r() < 0.5 ? b.lz0 + 0.0 : b.lz1 - 0.0;
        const x = b.lx0 + 6 + r() * (b.lx1 - b.lx0 - 12);
        dumpsters.push({ x, z: side + (side === b.lz0 ? -1.7 : 1.7), rot: 0 });
        for (let k = 0; k < 3 + r() * 4; k++) bags.push({ x: x + 1.6 + r() * 1.5, z: side + (side === b.lz0 ? -1.3 : 1.3) + (r() - 0.5) * 0.8, s: 0.7 + r() * 0.5 });
      }
      if (['downtown', 'condo', 'waterfront', 'commercial'].includes(b.district)) {
        for (let k = 0; k < 2; k++) if (r() < 0.6) planters.push({ x: b.lx0 + 3 + r() * (b.lx1 - b.lx0 - 6), z: b.lz0 - 2.2 });
        if (r() < 0.4) racks.push({ x: b.lx1 + 2.4, z: b.lz0 + 10 + r() * 40 });
      }
    }
    const db = new Builder({ color: 3 });
    db.box(0, 0.75, 0, 1.9, 1.2, 1.15, { color: lin('#1f4a2e') });
    db.box(0, 1.39, -0.05, 1.95, 0.08, 1.25, { color: lin('#17331f') });
    for (const x of [-0.8, 0.8]) for (const z of [-0.45, 0.45]) db.cylinder(x, 0.0, z, 0.07, 0.15, 6, { color: lin('#111') });
    this.group.add(inst(db.geometry(), this.mats.metalProps, dumpsters, (d, p) => d.position.set(p.x, 0.15, p.z), 'dumpsters'));
    const bag = new THREE.IcosahedronGeometry(0.3, 1);
    bag.scale(1, 0.75, 1).translate(0, 0.22, 0);
    const n = bag.attributes.position.count;
    bag.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(0.025), 3));
    this.group.add(inst(bag, this.mats.trimWet, bags, (d, p) => { d.position.set(p.x, 0.15, p.z); d.scale.setScalar(p.s); d.rotation.y = p.x; }, 'trashBags'));
    const pl = new Builder({ color: 3 });
    pl.box(0, 0.4, 0, 1.6, 0.8, 0.7, { color: lin('#5d5a55') });
    pl.box(0, 0.83, 0, 1.45, 0.06, 0.55, { color: lin('#1b1610') });
    const plants = new THREE.IcosahedronGeometry(0.55, 1).scale(1.3, 0.7, 0.6).translate(0, 1.15, 0);
    const pn = plants.attributes.position.count;
    const pc = new Float32Array(pn * 3);
    for (let i = 0; i < pn; i++) { pc[i * 3] = 0.03; pc[i * 3 + 1] = 0.07; pc[i * 3 + 2] = 0.025; }
    plants.setAttribute('color', new THREE.BufferAttribute(pc, 3));
    this.group.add(inst(pl.geometry(), this.mats.metalProps, planters, (d, p) => d.position.set(p.x, 0.15, p.z), 'planters'));
    this.group.add(inst(plants, this.mats.trimWet, planters, (d, p) => d.position.set(p.x, 0.15, p.z), 'plants'));
    const rk = new Builder({ color: 3 });
    for (let k = 0; k < 4; k++) {
      const z = -1.2 + k * 0.8;
      rk.beam([0, 0, z], [0, 0.8, z], 0.04, 0.04, { color: lin('#9aa0a6') });
      rk.beam([0, 0.8, z], [0.7, 0.8, z], 0.04, 0.04, { color: lin('#9aa0a6') });
      rk.beam([0.7, 0.8, z], [0.7, 0, z], 0.04, 0.04, { color: lin('#9aa0a6') });
    }
    this.group.add(inst(rk.geometry(), this.mats.metalProps, racks, (d, p) => d.position.set(p.x, 0.15, p.z), 'bikeRacks'));
  }
}
