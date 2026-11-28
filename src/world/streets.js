import * as THREE from 'three';
import { Builder, lin } from './builder.js';
import { mulberry32 } from '../core/util.js';
import {
  P, CURB, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, PROMENADE, BEACH_END, SEA_LEVEL, PIER, WHEEL,
  signalState, LAMP_H, CANAL, LOT,
} from './layout.js';

// Ground surfaces, curbs, street lighting, traffic signals and street furniture.

const SURF = { ROAD: 0, WALK: 1, PAVER: 2, GRASS: 3, LOT: 4, SAND: 5 };

function instanced(geometry, material, items, place, name) {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length));
  const d = new THREE.Object3D();
  items.forEach((it, i) => {
    d.position.set(0, 0, 0); d.rotation.set(0, 0, 0); d.scale.set(1, 1, 1);
    place(d, it);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
  });
  mesh.count = items.length;
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.name = name || 'props';
  return mesh;
}

export class Streets {
  constructor(layout, mats, glows) {
    this.layout = layout;
    this.mats = mats;
    this.glows = glows;
    this.group = new THREE.Group();
    this.group.name = 'streets';
    this.lights = [];       // street-level light sources for the light rig
    this.signals = [];      // signal lamp instances for animation
    this.steamVents = [];
    this.benches = [];      // pedestrians can idle here
    this.busStops = [];
    this.rand = mulberry32(4242);
    this.buildGround();
    this.buildLamps();
    this.buildSignals();
    this.buildFurniture();
    this.buildPier();
    this.buildCanal();
  }

  // ------------------------------------------------------------------ ground
  buildGround() {
    const L = this.layout;
    const g = new Builder({ aSurf: 1 });
    const flat = (x0, z0, x1, z1, y, surf) => g.quad([x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0], [0, 1, 0], [x0, z1, x1, z1, x1, z0, x0, z0], { aSurf: surf });
    // asphalt everywhere (sidewalk platforms sit on top)
    // (cut open where the canal runs through the Canal Quarter)
    const canals = L.blocks.filter((b) => b.district === 'canal').sort((a, b) => a.x0 - b.x0);
    if (canals.length) {
      const cz = CANAL.j * P + 50, zc0 = cz - CANAL.half, zc1 = cz + CANAL.half;
      flat(-1700, -1700, PROMENADE[0], zc0, 0, SURF.ROAD);
      flat(-1700, zc1, PROMENADE[0], 1700, 0, SURF.ROAD);
      let x = -1700;
      for (const c of canals) { flat(x, zc0, c.lx0, zc1, 0, SURF.ROAD); x = c.lx1; }
      flat(x, zc0, PROMENADE[0], zc1, 0, SURF.ROAD);
    } else flat(-1700, -1700, PROMENADE[0], 1700, 0, SURF.ROAD);
    const platform = (x0, z0, x1, z1, h, topSurf) => {
      flat(x0, z0, x1, z1, h, topSurf);
      g.quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, 1], [x0, 0, x1, 0, x1, h, x0, h], { aSurf: SURF.WALK });
      g.quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0], [0, 0, -1], [x1, 0, x0, 0, x0, h, x1, h], { aSurf: SURF.WALK });
      g.quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1], [1, 0, 0], [z1, 0, z0, 0, z0, h, z1, h], { aSurf: SURF.WALK });
      g.quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [-1, 0, 0], [z0, 0, z1, 0, z1, h, z0, h], { aSurf: SURF.WALK });
    };
    for (const b of L.blocks) {
      const x0 = b.x0 + (b.i >= AVE_MIN ? CURB : 0), x1 = b.x1 - CURB;
      const z0 = b.z0 + (b.j >= ST_MIN ? CURB : 0), z1 = b.z1 - (b.j + 1 <= ST_MAX ? CURB : 0);
      if (b.district === 'canal') {
        const cz = b.z0 + 50, h = CANAL.half;
        platform(x0, z0, x1, cz - h, 0.15, SURF.WALK);
        platform(x0, cz + h, x1, z1, 0.15, SURF.WALK);
        platform(x0, cz - h, b.lx0, cz + h, 0.15, SURF.WALK);
        platform(b.lx1, cz - h, x1, cz + h, 0.15, SURF.WALK);
        // stone-paved quays along the water
        flat(b.lx0, cz - h - CANAL.quay, b.lx1, cz - h, 0.152, SURF.PAVER);
        flat(b.lx0, cz + h, b.lx1, cz + h + CANAL.quay, 0.152, SURF.PAVER);
        continue;
      }
      platform(x0, z0, x1, z1, 0.15, SURF.WALK);
      if (b.district === 'park') {
        flat(b.lx0, b.lz0, b.lx1, b.lz1, 0.16, SURF.GRASS);
        // diagonal-free cross paths
        const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
        flat(cx - 2.5, b.lz0, cx + 2.5, b.lz1, 0.165, SURF.PAVER);
        flat(b.lx0, cz - 2.5, b.lx1, cz + 2.5, 0.165, SURF.PAVER);
        flat(cx - 12, cz - 12, cx + 12, cz + 12, 0.166, SURF.PAVER);
      }
      if (b.district === 'parking') flat(b.lx0, b.lz0, b.lx1, b.lz1, 0.155, SURF.LOT);
    }
    // waterfront: diagonal parking strip (road level), raised promenade, beach
    platform(PROMENADE[0], -1700, PROMENADE[1], 1700, 0.25, SURF.PAVER);
    const sand = (x0, x1, y0, y1) => g.quad([x0, y0, 1700], [x1, y1, 1700], [x1, y1, -1700], [x0, y0, -1700], [0.02, 1, 0], [x0, 1700, x1, 1700, x1, -1700, x0, -1700], { aSurf: SURF.SAND });
    sand(PROMENADE[1], 470, 0.25, -0.1);
    sand(470, BEACH_END + 14, -0.1, SEA_LEVEL - 0.5);
    this.ground = new THREE.Mesh(g.geometry(), this.mats.ground);
    this.ground.name = 'ground';
    this.ground.matrixAutoUpdate = false;
    this.group.add(this.ground);

    // sea
    // the open sea runs to the horizon in every seaward direction
    const SEA_W = 40000;
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(SEA_W, SEA_W, 1, 1), this.mats.water);
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(BEACH_END - 4 + SEA_W / 2, SEA_LEVEL, 0);
    sea.name = 'sea';
    this.sea = sea;
    this.group.add(sea);
    // dark land inland (west of the city, and north / south of it) so no
    // view from altitude ever looks past the edge of the world; it must
    // stop at the shoreline or it would cover the sea
    const landMat = new THREE.MeshStandardMaterial({ color: 0x050607, roughness: 0.9 });
    const landRect = (x0, x1, z0, z1) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), landMat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x0 + x1) / 2, -0.02, (z0 + z1) / 2);
      this.group.add(m);
    };
    landRect(-20000, -1690, -20000, 20000);
    landRect(-1690, BEACH_END - 4, 1700, 20000);
    landRect(-1690, BEACH_END - 4, -20000, -1700);

    // granite curb edging along every platform (thin bevelled strip)
    const curb = new Builder({ color: 3 });
    const cc = lin('#77756f');
    for (const b of L.blocks) {
      const x0 = b.x0 + CURB, x1 = b.x1 - CURB, z0 = b.z0 + CURB, z1 = b.z1 - CURB;
      curb.box((x0 + x1) / 2, 0.155, z0 + 0.15, x1 - x0, 0.02, 0.3, { color: cc }, { skip: { bottom: true } });
      curb.box((x0 + x1) / 2, 0.155, z1 - 0.15, x1 - x0, 0.02, 0.3, { color: cc }, { skip: { bottom: true } });
      curb.box(x0 + 0.15, 0.155, (z0 + z1) / 2, 0.3, 0.02, z1 - z0, { color: cc }, { skip: { bottom: true } });
      curb.box(x1 - 0.15, 0.155, (z0 + z1) / 2, 0.3, 0.02, z1 - z0, { color: cc }, { skip: { bottom: true } });
    }
    const curbMesh = new THREE.Mesh(curb.geometry(), this.mats.trim);
    curbMesh.matrixAutoUpdate = false;
    this.group.add(curbMesh);
  }

  // ------------------------------------------------------------------ lamps
  buildLamps() {
    const L = this.layout;
    const pole = new Builder({ color: 3 });
    const dark = lin('#2a2d31');
    pole.cylinder(0, 0, 0, 0.16, 0.6, 10, { color: dark }, { rTop: 0.13 });
    pole.cylinder(0, 0.6, 0, 0.11, LAMP_H - 0.6, 10, { color: dark }, { rTop: 0.075 });
    pole.beam([0, LAMP_H - 0.25, 0], [0.75, LAMP_H, 0], 0.08, 0.08, { color: dark });
    pole.beam([0.75, LAMP_H, 0], [1.35, LAMP_H, 0], 0.08, 0.08, { color: dark });
    pole.box(1.45, LAMP_H + 0.02, 0, 0.85, 0.16, 0.36, { color: lin('#3a3d40') }, { skip: { bottom: true } });
    pole.box(0, 1.1, 0, 0.3, 0.45, 0.22, { color: lin('#2f3236') }); // utility box
    const head = new Builder({ color: 3 });
    head.box(1.45, LAMP_H - 0.07, 0, 0.72, 0.04, 0.28, { color: [1, 1, 1] });
    const lamps = L.lamps;
    const place = (d, l) => { d.position.set(l.x, 0.15, l.z); d.rotation.y = Math.atan2(-l.dirZ, l.dirX); };
    this.group.add(instanced(pole.geometry(), this.mats.metalProps, lamps, place, 'lampPoles'));
    const heads = instanced(head.geometry(), this.mats.emissiveInst, lamps, place, 'lampHeads');
    const col = new THREE.Color();
    lamps.forEach((l, i) => {
      const k = l.type === 'dead' ? 0.02 : l.type === 'sodium' ? 5 : 6.5;
      col.setRGB(l.color[0] * k, l.color[1] * k, l.color[2] * k);
      heads.setColorAt(i, col);
      const hx = l.x + l.dirX * 1.45, hz = l.z + l.dirZ * 1.45;
      if (l.type !== 'dead') {
        this.glows.add(hx, 0.15 + LAMP_H - 0.25, hz, l.color[0] * 2.2, l.color[1] * 2.2, l.color[2] * 2.2, 1.6, 0);
        this.lights.push({ x: l.x + l.dirX * 1.3, y: 8.4, z: l.z + l.dirZ * 1.3, color: l.color, intensity: l.type === 'sodium' ? 260 : 320 });
      }
    });
    heads.instanceColor.needsUpdate = true;
    this.group.add(heads);
  }

  // ------------------------------------------------------------------ traffic signals
  buildSignals() {
    const housings = [];
    const lampsList = [];
    const poles = [];
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (let j = ST_MIN; j <= ST_MAX; j++) {
        const X = i * P, Z = j * P;
        const approaches = [
          { axis: 'z', pole: [X - 10.2, Z + 10.2], arm: [1, 0], face: [0, -1], reach: 8.2 },
          { axis: 'z', pole: [X + 10.2, Z - 10.2], arm: [-1, 0], face: [0, 1], reach: 8.2 },
          { axis: 'x', pole: [X + 10.2, Z + 10.2], arm: [0, -1], face: [-1, 0], reach: 8.2 },
          { axis: 'x', pole: [X - 10.2, Z - 10.2], arm: [0, 1], face: [1, 0], reach: 8.2 },
        ];
        for (const a of approaches) {
          if (i === AVE_MAX && a.pole[0] > X && a.axis === 'x' && a.face[0] > 0) continue;
          if (i === AVE_MAX && a.face[0] > 0) continue; // no westbound traffic arriving from the sea
          poles.push({ x: a.pole[0], z: a.pole[1], rot: Math.atan2(-a.arm[1], a.arm[0]) });
          for (const k of [0.45, 0.75]) {
            const hx = a.pole[0] + a.arm[0] * a.reach * k, hz = a.pole[1] + a.arm[1] * a.reach * k;
            housings.push({ x: hx, z: hz, rot: Math.atan2(a.face[0], a.face[1]) });
            for (let s = 0; s < 3; s++) {
              const y = 6.05 - s * 0.34;
              lampsList.push({ x: hx + a.face[0] * 0.17, y, z: hz + a.face[1] * 0.17, rot: Math.atan2(a.face[0], a.face[1]), i, j, axis: a.axis, slot: s });
            }
          }
        }
      }
    }
    const pole = new Builder({ color: 3 });
    const pc = lin('#33363a');
    pole.cylinder(0, 0, 0, 0.17, 6.9, 10, { color: pc }, { rTop: 0.13 });
    pole.beam([0, 6.6, 0], [8.4, 6.6, 0], 0.13, 0.16, { color: pc });
    pole.beam([0, 5.6, 0], [2.4, 6.55, 0], 0.06, 0.06, { color: pc });
    pole.box(0, 6.95, 0, 0.6, 0.12, 0.16, { color: lin('#0d5a2a') }); // street name blade
    pole.box(0.25, 2.8, 0, 0.32, 0.5, 0.25, { color: lin('#20262b') }); // ped signal
    this.group.add(instanced(pole.geometry(), this.mats.metalProps, poles, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'signalPoles'));
    const housing = new Builder({ color: 3 });
    housing.box(0, 5.71, 0, 0.36, 1.08, 0.3, { color: lin('#1a1c1e') });
    housing.box(0, 5.71, -0.02, 0.58, 1.3, 0.04, { color: lin('#111213') });
    for (let s = 0; s < 3; s++) housing.box(0, 6.05 - s * 0.34 + 0.12, 0.2, 0.3, 0.03, 0.14, { color: lin('#151617') });
    this.group.add(instanced(housing.geometry(), this.mats.metalProps, housings, (d, h) => { d.position.set(h.x, 0.15, h.z); d.rotation.y = h.rot; }, 'signalHeads'));
    const lens = new THREE.CircleGeometry(0.12, 14);
    this.signalLamps = instanced(lens, this.mats.emissiveInst, lampsList, (d, l) => { d.position.set(l.x, l.y + 0.15, l.z); d.rotation.y = l.rot; }, 'signalLamps');
    this.signalList = lampsList;
    const c = new THREE.Color(0, 0, 0);
    lampsList.forEach((_, k) => this.signalLamps.setColorAt(k, c));
    this.group.add(this.signalLamps);
    this.lastSignalKey = '';
  }

  updateSignals(time, dynGlows, camera) {
    const col = new THREE.Color();
    const list = this.signalList;
    const cam = camera.position;
    for (let k = 0; k < list.length; k++) {
      const l = list[k];
      const st = signalState(l.i, l.j, time, l.axis);
      const on = (st === 0 && l.slot === 2) || (st === 1 && l.slot === 1) || (st === 2 && l.slot === 0);
      if (on) {
        if (l.slot === 2) col.setRGB(0.1, 3.2, 1.6); else if (l.slot === 1) col.setRGB(4.0, 2.2, 0.1); else col.setRGB(4.5, 0.15, 0.08);
        const dx = l.x - cam.x, dz = l.z - cam.z;
        if (dx * dx + dz * dz < 600 * 600) dynGlows.add(l.x, l.y + 0.15, l.z, col.r * 0.5, col.g * 0.5, col.b * 0.5, 0.75, 0);
      } else if (l.slot === 2) col.setRGB(0.004, 0.02, 0.01); else if (l.slot === 1) col.setRGB(0.02, 0.012, 0.0); else col.setRGB(0.02, 0.0, 0.0);
      this.signalLamps.setColorAt(k, col);
    }
    this.signalLamps.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ street furniture
  buildFurniture() {
    const L = this.layout;
    const rand = this.rand;
    const hydrants = [], bins = []; let benches = []; const boxes = [], bollards = [], shelters = [], meters = [], parkLamps = [];
    for (const b of L.blocks) {
      if (b.district === 'outskirts') continue;
      const sides = [
        { x0: b.x0 + 9, z0: b.z0 + 9, x1: b.x1 - 9, z1: b.z0 + 9, n: [0, -1] },
        { x0: b.x0 + 9, z0: b.z1 - 9, x1: b.x1 - 9, z1: b.z1 - 9, n: [0, 1] },
        { x0: b.x0 + 9, z0: b.z0 + 9, x1: b.x0 + 9, z1: b.z1 - 9, n: [-1, 0] },
        { x0: b.x1 - 9, z0: b.z0 + 9, x1: b.x1 - 9, z1: b.z1 - 9, n: [1, 0] },
      ];
      for (const s of sides) {
        const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
        const at = (t, o = 0) => ({ x: s.x0 + (s.x1 - s.x0) * t + s.n[0] * o, z: s.z0 + (s.z1 - s.z0) * t + s.n[1] * o, rot: Math.atan2(s.n[0], s.n[1]) });
        if (rand() < 0.6) hydrants.push(at(0.08 + rand() * 0.1, 0.2));
        for (let k = 0; k < 2; k++) if (rand() < 0.6) bins.push(at(0.15 + rand() * 0.7, 0.1));
        if (rand() < 0.35) { const p = at(0.3 + rand() * 0.4, -2.6); p.rot += Math.PI; benches.push(p); this.benches.push(p); }
        if (rand() < 0.3) boxes.push(at(0.2 + rand() * 0.6, -0.2));
        if (b.district === 'commercial' || b.district === 'downtown') for (let t = 0.12; t < 0.9; t += 7 / len) if (rand() < 0.5) meters.push(at(t, 0.45));
        if (rand() < 0.12 && b.district !== 'park') { const p = at(0.5, -0.4); shelters.push(p); this.busStops.push(p); }
      }
      if (b.district === 'park') {
        const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
        for (const [dx, dz] of [[-14, -14], [14, -14], [-14, 14], [14, 14], [-30, 0], [30, 0], [0, -30], [0, 30]]) parkLamps.push({ x: cx + dx, z: cz + dz });
        for (const [dx, dz, r] of [[-6, -13, 0], [6, -13, 0], [-6, 13, Math.PI], [6, 13, Math.PI], [-13, 6, Math.PI / 2], [13, -6, -Math.PI / 2]]) { const p = { x: cx + dx, z: cz + dz, rot: r }; benches.push(p); this.benches.push(p); }
        this.fountain = { x: cx, z: cz };
      }
    }
    // promenade furniture & lamps
    for (let z = -690; z < 690; z += 24) {
      parkLamps.push({ x: PROMENADE[1] - 2, z, prom: true });
      if (rand() < 0.7) { const p = { x: PROMENADE[1] - 3.5, z: z + 12, rot: -Math.PI / 2, prom: true }; benches.push(p); this.benches.push(p); }
      bollards.push({ x: PROMENADE[0] + 0.5, z: z + 6 }, { x: PROMENADE[0] + 0.5, z: z + 18 });
    }

    const M = this.mats.metalProps;
    const hyd = new Builder({ color: 3 });
    const red = lin('#a3201b');
    hyd.cylinder(0, 0, 0, 0.17, 0.62, 10, { color: red }, { rTop: 0.15 });
    hyd.cylinder(0, 0.62, 0, 0.16, 0.14, 10, { color: red }, { rTop: 0.05 });
    hyd.box(0, 0.42, 0, 0.5, 0.1, 0.1, { color: red });
    this.group.add(instanced(hyd.geometry(), M, hydrants, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'hydrants'));

    const bin = new Builder({ color: 3 });
    bin.cylinder(0, 0, 0, 0.3, 0.95, 12, { color: lin('#1f3a2c') }, { rTop: 0.32 });
    bin.cylinder(0, 0.95, 0, 0.34, 0.08, 12, { color: lin('#18201c') });
    this.group.add(instanced(bin.geometry(), M, bins, (d, p) => { d.position.set(p.x, 0.15, p.z); }, 'bins'));

    const bench = new Builder({ color: 3 });
    const wood = lin('#5b3b24'), iron = lin('#1c1d1f');
    for (let k = 0; k < 4; k++) bench.box(0, 0.45, -0.18 + k * 0.12, 1.8, 0.04, 0.09, { color: wood });
    for (let k = 0; k < 3; k++) bench.box(0, 0.65 + k * 0.13, 0.25, 1.8, 0.09, 0.03, { color: wood });
    for (const x of [-0.8, 0.8]) { bench.box(x, 0.22, 0, 0.06, 0.45, 0.5, { color: iron }); bench.box(x, 0.7, 0.26, 0.06, 0.5, 0.04, { color: iron }); }
    // scanned furniture (world/scatter.js) replaces the promenade benches,
    // promenade lamps, hydrants and litter bins; their positions are kept
    this.furniture = { hydrants, bins, benches: benches.filter((p) => p.prom), lamps: parkLamps.filter((p) => p.prom) };
    benches = benches.filter((p) => !p.prom);
    this.group.add(instanced(bench.geometry(), M, benches, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'benches'));

    const nb = new Builder({ color: 3 });
    const nbCols = ['#1d4fa3', '#c62828', '#f2b705', '#2e7d32', '#ececec'];
    nb.box(0, 0.55, 0, 0.5, 1.1, 0.45, { color: [1, 1, 1] });
    nb.box(0, 0.75, 0.23, 0.38, 0.3, 0.02, { color: lin('#cfd8dc') });
    const nbMesh = instanced(nb.geometry(), M, boxes, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'newsboxes');
    boxes.forEach((_, i) => nbMesh.setColorAt(i, new THREE.Color(nbCols[i % nbCols.length])));
    if (nbMesh.instanceColor) nbMesh.instanceColor.needsUpdate = true;
    this.group.add(nbMesh);

    const meter = new Builder({ color: 3 });
    meter.cylinder(0, 0, 0, 0.04, 1.1, 6, { color: lin('#3c4045') });
    meter.box(0, 1.25, 0, 0.18, 0.3, 0.14, { color: lin('#4b5a63') });
    this.group.add(instanced(meter.geometry(), M, meters, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'meters'));

    const bol = new Builder({ color: 3 });
    bol.cylinder(0, 0, 0, 0.11, 0.9, 10, { color: lin('#2b2b2b') }, { rTop: 0.1 });
    bol.cylinder(0, 0.72, 0, 0.115, 0.06, 10, { color: lin('#c9a227') });
    this.group.add(instanced(bol.geometry(), M, bollards, (d, p) => { d.position.set(p.x, 0.25, p.z); }, 'bollards'));

    // bus shelters: frame, roof, lit advertising panel
    const sh = new Builder({ color: 3 });
    const frame = lin('#2c3034');
    for (const x of [-1.9, 1.9]) for (const z of [-0.7, 0.7]) sh.box(x, 1.25, z, 0.08, 2.5, 0.08, { color: frame });
    sh.box(0, 2.55, 0, 4.1, 0.12, 1.7, { color: frame });
    sh.box(0, 0.45, 0.55, 3.2, 0.06, 0.35, { color: lin('#555b60') });
    const shelterMesh = instanced(sh.geometry(), M, shelters, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'shelters');
    this.group.add(shelterMesh);
    const panel = new Builder({ color: 3 });
    panel.box(1.95, 1.3, 0, 0.12, 1.7, 1.25, { color: [2.2, 2.3, 2.4] });
    this.group.add(instanced(panel.geometry(), this.mats.emissiveInst, shelters, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'shelterPanels'));
    const glass = new Builder({ color: 3 });
    glass.box(0, 1.35, 0.7, 3.8, 2.1, 0.02, { color: lin('#9fb4bf') });
    glass.box(-1.9, 1.35, 0, 0.02, 2.1, 1.4, { color: lin('#9fb4bf') });
    this.group.add(instanced(glass.geometry(), this.mats.rail, shelters, (d, p) => { d.position.set(p.x, 0.15, p.z); d.rotation.y = p.rot; }, 'shelterGlass'));
    for (const p of shelters) {
      const c = Math.cos(p.rot), s = Math.sin(p.rot);
      const x = p.x + 1.95 * c, z = p.z - 1.95 * s;
      this.lights.push({ x, y: 1.4, z, color: [0.8, 0.9, 1.0], intensity: 6 });
      this.glows.add(x, 1.6, z, 0.5, 0.55, 0.6, 1.8, 0);
    }

    // decorative post lamps (park + promenade)
    const pl = new Builder({ color: 3 });
    pl.cylinder(0, 0, 0, 0.09, 4.2, 8, { color: lin('#1e2124') }, { rTop: 0.06 });
    pl.box(0, 4.35, 0, 0.4, 0.5, 0.4, { color: lin('#1e2124') }, { skip: {} });
    const postLamps = parkLamps.filter((p) => !p.prom);
    this.group.add(instanced(pl.geometry(), M, postLamps, (d, p) => { d.position.set(p.x, p.x > PROMENADE[0] ? 0.25 : 0.16, p.z); }, 'postLamps'));
    const plHead = new THREE.SphereGeometry(0.22, 12, 8);
    const heads = instanced(plHead, this.mats.emissiveInst, postLamps, (d, p) => { d.position.set(p.x, (p.x > PROMENADE[0] ? 0.25 : 0.16) + 4.35, p.z); }, 'postLampHeads');
    postLamps.forEach((p, i) => heads.setColorAt(i, new THREE.Color(5, 3.6, 2.2)));
    heads.instanceColor.needsUpdate = true;
    this.group.add(heads);
    for (const p of parkLamps) {
      const y = (p.x > PROMENADE[0] ? 0.25 : 0.16) + 4.35;
      this.glows.add(p.x, y, p.z, 1.6, 1.1, 0.65, 1.3, 0);
      this.lights.push({ x: p.x, y, z: p.z, color: [1, 0.75, 0.5], intensity: 60 });
    }

    // manhole steam vents (chosen deterministically)
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (let j = ST_MIN; j < ST_MAX; j++) {
        if (((i * 31 + j * 17) % 7 + 7) % 7 === 0) this.steamVents.push({ x: i * P + 3.8, z: j * P + 46 });
      }
    }

    // park fountain
    if (this.fountain) {
      const f = new Builder({ color: 3 });
      const stone = lin('#8d8a83');
      f.cylinder(this.fountain.x, 0.16, this.fountain.z, 6, 0.6, 32, { color: stone });
      f.cylinder(this.fountain.x, 0.16, this.fountain.z, 1.0, 2.2, 16, { color: stone }, { rTop: 0.5 });
      f.cylinder(this.fountain.x, 2.36, this.fountain.z, 2.0, 0.25, 20, { color: stone }, { rTop: 2.2 });
      const fm = new THREE.Mesh(f.geometry(), this.mats.trim);
      this.group.add(fm);
      const water = new Builder({ color: 3 });
      water.cylinder(this.fountain.x, 0.7, this.fountain.z, 5.7, 0.02, 32, { color: [0.15, 0.5, 0.7] });
      this.group.add(new THREE.Mesh(water.geometry(), this.mats.emissiveVC));
      this.lights.push({ x: this.fountain.x, y: 1.2, z: this.fountain.z, color: [0.4, 0.8, 1.0], intensity: 30 });
      this.glows.add(this.fountain.x, 1.0, this.fountain.z, 0.2, 0.6, 0.9, 7, 0);
      this.layout.addCollider(this.fountain.x - 6, this.fountain.z - 6, this.fountain.x + 6, this.fountain.z + 6, 2.6);
    }
  }

  // ------------------------------------------------------------------ canal quarter
  buildCanal() {
    const blocks = this.layout.blocks.filter((b) => b.district === 'canal');
    if (!blocks.length) return;
    const st = new Builder({ color: 3 });
    const iron = new Builder({ color: 3 });
    const wat = new Builder({});
    const lamp = new Builder({ color: 3 });
    const stone = lin('#5f5a52'), stoneDark = lin('#3a3631'), cope = lin('#8a8376'), ironC = lin('#1b1d1f');
    const Y = CANAL.level, top = 0.15, h = CANAL.half;
    const rand = mulberry32(3131);
    this.canalLanterns = [];
    for (const b of blocks) {
      const cz = b.z0 + 50, x0 = b.lx0, x1 = b.lx1, z0 = cz - h, z1 = cz + h;
      // water surface
      wat.quad([x0, Y, z1], [x1, Y, z1], [x1, Y, z0], [x0, Y, z0], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], {});
      // embankment walls (facing into the channel), with a darker wet band at the waterline
      const wall = (a, b2, n) => {
        st.quad([a[0], Y - 0.3, a[1]], [b2[0], Y - 0.3, b2[1]], [b2[0], Y + 0.45, b2[1]], [a[0], Y + 0.45, a[1]], n, [0, 0, 1, 0, 1, 1, 0, 1], { color: stoneDark });
        st.quad([a[0], Y + 0.45, a[1]], [b2[0], Y + 0.45, b2[1]], [b2[0], top, b2[1]], [a[0], top, a[1]], n, [0, 0, 1, 0, 1, 1, 0, 1], { color: stone });
      };
      wall([x0, z0], [x1, z0], [0, 0, 1]);
      wall([x1, z1], [x0, z1], [0, 0, -1]);
      wall([x0, z1], [x0, z0], [1, 0, 0]);
      wall([x1, z0], [x1, z1], [-1, 0, 0]);
      // coping stones along the quay edges
      st.box((x0 + x1) / 2, top + 0.09, z0 - 0.35, x1 - x0, 0.18, 0.7, { color: cope });
      st.box((x0 + x1) / 2, top + 0.09, z1 + 0.35, x1 - x0, 0.18, 0.7, { color: cope });
      // the canal continues beneath the avenue: arched culverts in the end walls
      for (const [x, nx] of [[x0 + 0.02, 1], [x1 - 0.02, -1]]) {
        const R = h - 2.2, segs = 14, baseY = Y - 0.3;
        for (let k = 0; k < segs; k++) {
          const a0 = Math.PI * k / segs, a1 = Math.PI * (k + 1) / segs;
          const pz0 = cz + Math.cos(a0) * R, pz1 = cz + Math.cos(a1) * R;
          const py0 = Y + 0.2 + Math.sin(a0) * Math.min(1.1, R * 0.12), py1 = Y + 0.2 + Math.sin(a1) * Math.min(1.1, R * 0.12);
          const v = nx < 0 ? [[x, baseY, pz1], [x, baseY, pz0], [x, py0, pz0], [x, py1, pz1]] : [[x, baseY, pz0], [x, baseY, pz1], [x, py1, pz1], [x, py0, pz0]];
          st.quad(v[0], v[1], v[2], v[3], [nx, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], { color: [0.004, 0.004, 0.005] });
          // voussoir ring
          st.beam([x + nx * 0.03, py0 + 0.02, pz0], [x + nx * 0.03, py1 + 0.02, pz1], 0.12, 0.3, { color: cope });
        }
      }
      // wrought-iron railings: posts + double rail
      // a humped footbridge across the middle of each block
      const bx = (x0 + x1) / 2 + (rand() - 0.5) * 16, bw = 3.2;
      for (const z of [z0 - 0.35, z1 + 0.35]) {
        for (const [ra, rb] of [[x0 + 0.5, bx - bw / 2 - 0.1], [bx + bw / 2 + 0.1, x1 - 0.5]]) {
          for (let x = ra; x <= rb + 0.01; x += (rb - ra) / Math.max(1, Math.round((rb - ra) / 2.4))) iron.box(x, top + 0.18 + 0.5, z, 0.06, 1.0, 0.06, { color: ironC });
          iron.box((ra + rb) / 2, top + 1.2, z, rb - ra, 0.06, 0.07, { color: ironC });
          iron.box((ra + rb) / 2, top + 0.65, z, rb - ra, 0.035, 0.035, { color: ironC });
        }
      }
      const N = 12;
      for (let k = 0; k < N; k++) {
        const t0 = k / N, t1 = (k + 1) / N;
        const za = z0 - 1 + (z1 - z0 + 2) * t0, zb = z0 - 1 + (z1 - z0 + 2) * t1;
        const ya = top + Math.sin(Math.PI * t0) * 1.6, yb = top + Math.sin(Math.PI * t1) * 1.6;
        st.quadAuto([bx - bw / 2, ya + 0.25, za], [bx - bw / 2, yb + 0.25, zb], [bx + bw / 2, yb + 0.25, zb], [bx + bw / 2, ya + 0.25, za], { color: cope });
        // arch underside + spandrel faces
        const ua = Y + 0.6 + Math.sin(Math.PI * t0) * 2.0, ub = Y + 0.6 + Math.sin(Math.PI * t1) * 2.0;
        for (const sx of [-1, 1]) {
          const x = bx + sx * bw / 2;
          const q = sx < 0 ? [[x, ua, za], [x, ub, zb], [x, yb + 0.25, zb], [x, ya + 0.25, za]] : [[x, ub, zb], [x, ua, za], [x, ya + 0.25, za], [x, yb + 0.25, zb]];
          if (t0 > 0.04 && t1 < 0.96) st.quad(q[0], q[1], q[2], q[3], [sx, 0, 0], [0, 0, 1, 0, 1, 1, 0, 1], { color: stone });
          iron.beam([x - sx * 0.1, ya + 1.15, za], [x - sx * 0.1, yb + 1.15, zb], 0.07, 0.07, { color: ironC });
          if (k % 3 === 0) iron.box(x - sx * 0.1, ya + 0.7, za, 0.06, 0.9, 0.06, { color: ironC });
        }
        st.quadAuto([bx + bw / 2, ua, za], [bx + bw / 2, ub, zb], [bx - bw / 2, ub, zb], [bx - bw / 2, ua, za], { color: stoneDark });
      }
      this.layout.canalBridges = this.layout.canalBridges || [];
      this.layout.canalBridges.push({ x: bx, z0: z0 - 1, z1: z1 + 1, w: bw, top: top + 0.25, rise: 1.6 });
      // the water is out of bounds: railings keep walkers on the quay
      this.layout.addCollider(x0, z0, bx - bw / 2, z1, 1.25);
      this.layout.addCollider(bx + bw / 2, z0, x1, z1, 1.25);
      // swan-neck lamps along the quays + paper lantern strings across the water
      for (const [z, dir] of [[z0 - 1.2, 1], [z1 + 1.2, -1]]) {
        for (let x = x0 + 6; x < x1 - 3; x += 16) {
          lamp.cylinder(x, top, z, 0.09, 4.2, 8, { color: ironC }, { rTop: 0.06 });
          lamp.beam([x, top + 4.2, z], [x, top + 4.5, z + dir * 0.7], 0.06, 0.06, { color: ironC });
          lamp.box(x, top + 4.25, z + dir * 0.7, 0.32, 0.4, 0.32, { color: [5, 3.4, 1.8] });
          this.glows.add(x, top + 4.25, z + dir * 0.7, 1.2, 0.75, 0.4, 1.3, 0);
          this.lights.push({ x, y: top + 4.1, z: z + dir * 0.7, color: [1.0, 0.7, 0.42], intensity: 26 });
        }
      }
      for (let x = x0 + 9; x < x1 - 4; x += 14) {
        const ya = top + 7.6, sag = 1.3;
        for (let k = 0; k < 9; k++) {
          const ta = k / 9, tb = (k + 1) / 9;
          iron.beam([x, ya - Math.sin(Math.PI * ta) * sag + 0.24, z0 - 4 + (z1 - z0 + 8) * ta], [x, ya - Math.sin(Math.PI * tb) * sag + 0.24, z0 - 4 + (z1 - z0 + 8) * tb], 0.025, 0.025, { color: ironC });
        }
        for (let k = 1; k < 9; k++) {
          const t = k / 9;
          const z = z0 - 4 + (z1 - z0 + 8) * t, y = ya - Math.sin(Math.PI * t) * sag;
          const hue = [[1.6, 0.42, 0.22], [1.6, 0.9, 0.35], [1.4, 0.3, 0.45]][(((k + Math.round(x)) % 3) + 3) % 3];
          this.glows.add(x, y, z, hue[0], hue[1], hue[2], 1.1, 0);
          this.canalLanterns.push({ x, y, z, c: hue });
        }
      }
    }
    const stoneMesh = new THREE.Mesh(st.geometry(), this.mats.trimWet);
    stoneMesh.name = 'canalStone';
    stoneMesh.receiveShadow = true;
    const ironMesh = new THREE.Mesh(iron.geometry(), this.mats.metalProps);
    ironMesh.name = 'canalIron';
    ironMesh.layers.set(2);
    const lampMesh = new THREE.Mesh(lamp.geometry(), this.mats.emissiveVC);
    lampMesh.name = 'canalLamps';
    lampMesh.layers.set(2);
    this.canalWater = new THREE.Mesh(wat.geometry(), this.mats.canalWater || this.mats.water);
    this.canalWater.name = 'canalWater';
    // paper lanterns: small glowing lathe bodies on a wire
    const lg = new THREE.LatheGeometry([[0.0, -0.22], [0.16, -0.18], [0.21, 0], [0.16, 0.18], [0.0, 0.22]].map(([x, y]) => new THREE.Vector2(x, y)), 10);
    const lm = new THREE.InstancedMesh(lg, new THREE.MeshBasicMaterial({ color: 0xffffff }), this.canalLanterns.length);
    const d = new THREE.Object3D(), c = new THREE.Color();
    this.canalLanterns.forEach((p, i) => { d.position.set(p.x, p.y, p.z); d.updateMatrix(); lm.setMatrixAt(i, d.matrix); lm.setColorAt(i, c.setRGB(p.c[0] * 2.2, p.c[1] * 2.2, p.c[2] * 2.2)); });
    lm.name = 'canalLanterns';
    lm.computeBoundingSphere();
    this.group.add(stoneMesh, ironMesh, lampMesh, this.canalWater, lm);
  }

  // ------------------------------------------------------------------ pier & ferris wheel
  buildPier() {
    const b = new Builder({ color: 3 });
    const wood = lin('#4a3626');
    const pile = lin('#2b241e');
    const deckY = 1.6;
    for (let x = PIER.x0; x < PIER.x1; x += 3) {
      b.box(x + 1.5, deckY, (PIER.z0 + PIER.z1) / 2, 3.0, 0.25, PIER.z1 - PIER.z0, { color: wood.map((v, i) => v * (0.85 + ((x * 7) % 5) * 0.06)) });
      if (x % 6 === 2 || x % 6 === -4 || true) {
        for (const z of [PIER.z0 + 0.6, PIER.z1 - 0.6]) b.cylinder(x + 1.5, SEA_LEVEL - 3, z, 0.25, deckY + 3 - SEA_LEVEL, 8, { color: pile });
      }
    }
    // ramp from promenade
    b.quadAuto([PROMENADE[1], 0.25, PIER.z1], [PIER.x0, deckY + 0.12, PIER.z1], [PIER.x0, deckY + 0.12, PIER.z0], [PROMENADE[1], 0.25, PIER.z0], { color: wood });
    // railings
    const rail = lin('#d8d4cc');
    for (const z of [PIER.z0 + 0.1, PIER.z1 - 0.1]) {
      b.beam([PIER.x0, deckY + 1.15, z], [PIER.x1, deckY + 1.15, z], 0.08, 0.08, { color: rail });
      for (let x = PIER.x0; x <= PIER.x1; x += 2.5) b.beam([x, deckY + 0.1, z], [x, deckY + 1.15, z], 0.06, 0.06, { color: rail });
    }
    // kiosks
    const kc = ['#e85d8a', '#2bb3a3', '#f2c230', '#f4f1e8'];
    for (let k = 0; k < 4; k++) {
      const x = PIER.x0 + 30 + k * 28;
      b.box(x, deckY + 1.5, PIER.z0 + 3, 4, 2.8, 4, { color: lin(kc[k]) });
      b.box(x, deckY + 3.05, PIER.z0 + 3.2, 4.6, 0.2, 4.8, { color: lin('#f4f1e8') });
      this.lights.push({ x, y: deckY + 2.6, z: PIER.z0 + 5.6, color: [1, 0.75, 0.5], intensity: 25 });
      this.glows.add(x, deckY + 2.7, PIER.z0 + 5.3, 1.8, 1.2, 0.7, 2.2, 0);
    }
    for (let x = PIER.x0 + 8; x < PIER.x1; x += 16) {
      for (const z of [PIER.z0 + 0.3, PIER.z1 - 0.3]) {
        b.cylinder(x, deckY, z, 0.07, 4.2, 6, { color: lin('#1e2124') });
        this.glows.add(x, deckY + 4.3, z, 1.5, 1.05, 0.6, 1.2, 0);
        this.lights.push({ x, y: deckY + 4.3, z, color: [1, 0.75, 0.5], intensity: 40 });
      }
    }
    const mesh = new THREE.Mesh(b.geometry(), this.mats.trimWet);
    mesh.name = 'pier';
    this.group.add(mesh);
    this.layout.addCollider(PIER.x0 + 25, PIER.z0 + 1, PIER.x0 + 115, PIER.z0 + 5, deckY + 3.2);
  }
}

// Ferris wheel: rotating rim with gondolas and animated LED spokes.
export class FerrisWheel {
  constructor(mats) {
    const { x, z, radius: R, hub } = WHEEL;
    this.group = new THREE.Group();
    this.group.position.set(x, hub + 1.6, z);
    this.group.rotation.y = Math.PI / 2;
    const deckY = 1.6;
    // A-frame legs (static); the axle runs east-west so the wheel faces the city
    const legs = new Builder({ color: 3 });
    const steel = lin('#d9dde2');
    for (const xx of [-4, 4]) {
      legs.beam([x + xx * 1.4, deckY, z - 15], [x + xx, hub + 1.6, z], 0.7, 0.7, { color: steel });
      legs.beam([x + xx * 1.4, deckY, z + 15], [x + xx, hub + 1.6, z], 0.7, 0.7, { color: steel });
    }
    legs.beam([x - 4.2, hub + 1.6, z], [x + 4.2, hub + 1.6, z], 1.2, 1.2, { color: steel });
    this.legs = new THREE.Mesh(legs.geometry(), mats.metalProps);
    // rotating wheel
    const w = new Builder({ color: 3 });
    const spokes = new Builder({ color: 3 });
    const N = 24;
    for (const zz of [-2.2, 2.2]) {
      for (let k = 0; k < N; k++) {
        const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
        w.beam([Math.cos(a0) * R, Math.sin(a0) * R, zz], [Math.cos(a1) * R, Math.sin(a1) * R, zz], 0.35, 0.35, { color: steel });
        w.beam([0, 0, zz * 0.4], [Math.cos(a0) * R, Math.sin(a0) * R, zz], 0.12, 0.12, { color: steel });
        spokes.beam([0, 0, zz * 0.42 + Math.sign(zz) * 0.1], [Math.cos(a0) * R * 0.98, Math.sin(a0) * R * 0.98, zz + Math.sign(zz) * 0.12], 0.09, 0.09, { color: [1, 1, 1], aSpoke: k });
      }
    }
    this.wheel = new THREE.Group();
    this.wheel.add(new THREE.Mesh(w.geometry(), mats.metalProps));
    const sg = spokes.geometry();
    const spokeIdx = new Float32Array(sg.attributes.position.count);
    // index per spoke for chasing light patterns
    for (let v = 0; v < spokeIdx.length; v++) spokeIdx[v] = Math.floor(v / 16) % N;
    sg.setAttribute('aSpoke', new THREE.BufferAttribute(spokeIdx, 1));
    this.spokeMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 } },
      vertexShader: 'attribute float aSpoke; varying float vS; varying vec3 vP; void main(){ vS = aSpoke; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform float uTime; varying float vS; varying vec3 vP;
        vec3 hsv(float h){ return clamp(abs(mod(h*6.0+vec3(0,4,2),6.0)-3.0)-1.0,0.0,1.0); }
        void main(){
          float r = length(vP.xy) / ${R.toFixed(1)};
          float mode = mod(floor(uTime / 12.0), 3.0);
          vec3 c;
          if (mode < 0.5) c = hsv(fract(vS / 24.0 + uTime * 0.08)) * 3.5;
          else if (mode < 1.5) c = mix(vec3(3.5, 1.2, 2.6), vec3(1.0, 2.6, 3.8), step(0.5, fract(r * 3.0 - uTime * 0.6)));
          else c = vec3(3.2, 2.6, 1.8) * (0.25 + 0.75 * step(0.6, fract(vS / 6.0 - uTime * 0.5)));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    this.wheel.add(new THREE.Mesh(sg, this.spokeMat));
    // gondolas (counter-rotated each frame)
    this.gondolas = [];
    const gg = new Builder({ color: 3 });
    gg.box(0, -1.4, 0, 2.2, 1.9, 2.2, { color: [1, 1, 1] });
    gg.box(0, -0.3, 0, 2.4, 0.15, 2.4, { color: [1, 1, 1] });
    const gGeo = gg.geometry();
    const gCols = ['#e85d8a', '#2bb3a3', '#f2c230', '#7b5cd6', '#f08a3c', '#2a8fd6'];
    this.gondolaMesh = new THREE.InstancedMesh(gGeo, mats.metalProps, N);
    for (let k = 0; k < N; k++) {
      this.gondolaMesh.setColorAt(k, new THREE.Color(gCols[k % gCols.length]));
      this.gondolas.push((k / N) * Math.PI * 2);
    }
    this.group.add(this.wheel);
    this.gondolaMesh.frustumCulled = false;
    this.root = new THREE.Group();
    this.root.add(this.legs, this.group);
    this.group.add(this.gondolaMesh);
    this.dummy = new THREE.Object3D();
  }

  update(t) {
    const a = t * 0.045;
    this.wheel.rotation.z = a;
    this.spokeMat.uniforms.uTime.value = t;
    const R = WHEEL.radius;
    for (let k = 0; k < this.gondolas.length; k++) {
      const ang = this.gondolas[k] + a;
      this.dummy.position.set(Math.cos(ang) * R, Math.sin(ang) * R, 0);
      this.dummy.rotation.set(0, 0, Math.sin(t * 0.7 + k) * 0.03);
      this.dummy.updateMatrix();
      this.gondolaMesh.setMatrixAt(k, this.dummy.matrix);
    }
    this.gondolaMesh.instanceMatrix.needsUpdate = true;
  }
}
