import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cityLitPatch } from '../render/materials.js';
import { PROMENADE, PIER, BEACH_END } from './layout.js';
import { mulberry32 } from '../core/util.js';

// ----------------------------------------------------------------------------
// Scanned street furniture and landscape detail (Poly Haven CC0 photogrammetry
// / hard-surface models). Every model is merged per material and drawn with
// InstancedMesh, split into 120 m spatial cells; a cell is only drawn while the
// camera is within that model's view distance (scaled by the quality tier), so
// dense close-up detail costs nothing a few blocks away.
// ----------------------------------------------------------------------------

const CELL = 120;

// model -> view distance (m) and whether it casts shadows
const KINDS = {
  street_lamp_02: { dist: 260, shadow: true, shadowDist: 150 },
  modular_street_seating: { dist: 120, shadow: true },
  painted_wooden_bench: { dist: 110, shadow: false },
  metal_trash_can: { dist: 60, shadow: false },
  fire_hydrant: { dist: 45, shadow: false },
  planter_box_01: { dist: 110, shadow: false },
  potted_plant_02: { dist: 70, shadow: false },
  outdoor_table_chair_set_01: { dist: 100, shadow: true },
  CoffeeCart_01: { dist: 140, shadow: true },
  utility_box_02: { dist: 90, shadow: false },
  shrub_02: { dist: 90, shadow: false },
  fern_02: { dist: 45, shadow: false },
  grass_medium_01: { dist: 40, shadow: false },
  namaqualand_boulder_02: { dist: 170, shadow: true, shadowDist: 70 },
  wooden_picnic_table: { dist: 110, shadow: true },
  lifebuoy: { dist: 70, shadow: false },
  concrete_road_barrier: { dist: 120, shadow: true },
  security_camera_01: { dist: 50, shadow: false },
  exterior_aircon_unit: { dist: 110, shadow: false },
  rollershutter_door: { dist: 120, shadow: false },
  modular_fire_escape: { dist: 200, shadow: true },
};

export class Scatter {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'scannedProps';
    this.cells = []; // { mesh, cx, cz, dist }
    this.placements = {}; // kind -> [{x,y,z,ry,s}]
    this.viewScale = 1;
    this.triangles = 0;
  }

  add(kind, x, y, z, ry = 0, s = 1, extra = null) {
    (this.placements[kind] || (this.placements[kind] = [])).push({ x, y, z, ry, s, ...(extra || {}) });
  }

  // decide where everything goes (Marina Promenade showcase + citywide kerbs)
  plan() {
    const A = this.app, S = A.streets;
    const rand = mulberry32(4242);
    const F = S.furniture || { lamps: [], benches: [], hydrants: [], bins: [] };
    // promenade lamp posts and seating at the positions the street plan chose
    for (const p of F.lamps) this.add('street_lamp_02', p.x, 0.25, p.z, Math.PI / 2);
    for (const p of F.benches) {
      if (rand() < 0.5) this.add('modular_street_seating', p.x + 0.3, 0.25, p.z, p.rot + Math.PI / 2);
      else this.add('painted_wooden_bench', p.x, 0.25, p.z, p.rot);
      if (rand() < 0.6) this.add('metal_trash_can', p.x - 0.2, 0.25, p.z + 2.6, rand() * 6.28);
    }
    for (const p of F.hydrants) this.add('fire_hydrant', p.x, 0.15, p.z, p.rot ?? 0);
    for (const p of F.bins) this.add('metal_trash_can', p.x, 0.15, p.z, rand() * 6.28);
    // promenade planters with shrubs between the palms, café terraces
    for (let z = -684; z < 690; z += 36) {
      if (rand() < 0.75) {
        const x = PROMENADE[0] + 3.2, zz = z + 6;
        this.add('planter_box_01', x, 0.25, zz, Math.PI / 2);
        this.add('shrub_02', x, 0.78, zz, rand() * 6.28, 0.55 + rand() * 0.15);
      }
    }
    // café terraces outside the Coraline café and further along the bay
    const cafes = [[426, -158], [426, -60], [426, 36], [426, 196], [426, -268], [426, -380]];
    for (const [cx, cz] of cafes) {
      for (let k = 0; k < 4; k++) this.add('outdoor_table_chair_set_01', cx + (k % 2) * 3.4, 0.25, cz + Math.floor(k / 2) * 3.6, rand() * 6.28);
      this.add('potted_plant_02', cx - 2, 0.25, cz - 2.2, 0); this.add('potted_plant_02', cx + 5.4, 0.25, cz + 5.8, 1);
    }
    this.add('CoffeeCart_01', 431, 0.25, -112, -Math.PI / 2);
    this.add('CoffeeCart_01', 431, 0.25, 140, -Math.PI / 2);
    // beach: boulder groups, dune grass and ferns at the promenade edge,
    // picnic tables, lifebuoy stands near the pier
    for (let k = 0; k < 26; k++) {
      const z = -660 + rand() * 1320;
      if (Math.abs(z - (PIER.z0 + PIER.z1) / 2) < 20) continue;
      const x = 452 + rand() * 30;
      this.add('namaqualand_boulder_02', x, A.layout.groundY(x, z) - 0.2, z, rand() * 6.28, 0.5 + rand() * 0.9);
    }
    for (let z = -690; z < 690; z += 2.2 + rand() * 2.5) {
      const x = PROMENADE[1] + 1.2 + rand() * 5;
      this.add(rand() < 0.75 ? 'grass_medium_01' : 'fern_02', x, A.layout.groundY(x, z) - 0.02, z, rand() * 6.28, 0.7 + rand() * 0.6);
    }
    for (let k = 0; k < 14; k++) { const z = -600 + k * 90 + rand() * 20; this.add('wooden_picnic_table', 446 + rand() * 4, A.layout.groundY(447, z), z, rand() * 0.4 - 0.2 + Math.PI / 2); }
    for (const z of [PIER.z0 - 3, PIER.z1 + 3]) this.add('lifebuoy', PROMENADE[1] + 1, 1.2, z, Math.PI / 2, 1);
    this.add('concrete_road_barrier', PIER.x0 - 3, 0.25, PIER.z0 - 1, 0); this.add('concrete_road_barrier', PIER.x0 - 3, 0.25, PIER.z1 + 1, 0);
    // ---- every district gets furnished sidewalks, each in its own character
    const blocks = A.layout.blocks || [];
    for (const b of blocks) {
      const d = b.district;
      if (d === 'outskirts' || d === 'parking') continue;
      const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
      if (d === 'park' || d === 'canal') {
        // gardens: shrub borders, ferns and grass along paths, planters, seats
        if (d === 'park') {
          for (let k = 0; k < 28; k++) {
            const a = (k / 28) * Math.PI * 2, r = 24 + rand() * 8;
            this.add('shrub_02', cx + Math.cos(a) * r, 0.16, cz + Math.sin(a) * r, rand() * 6.28, 0.7 + rand() * 0.5);
            if (k % 2) this.add('fern_02', cx + Math.cos(a + 0.1) * (r - 3), 0.16, cz + Math.sin(a + 0.1) * (r - 3), rand() * 6.28, 0.9 + rand() * 0.5);
          }
          for (let k = 0; k < 60; k++) { const x = b.lx0 + 4 + rand() * (b.lx1 - b.lx0 - 8), z = b.lz0 + 4 + rand() * (b.lz1 - b.lz0 - 8); if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue; this.add('grass_medium_01', x, 0.16, z, rand() * 6.28, 0.6 + rand() * 0.6); }
          for (const [dx, dz] of [[-18, -18], [18, -18], [-18, 18], [18, 18]]) { this.add('planter_box_01', cx + dx, 0.16, cz + dz, rand() * 6.28); this.add('potted_plant_02', cx + dx + 2, 0.16, cz + dz, 0); }
          for (const [dx, dz, r] of [[-30, -8, Math.PI / 2], [30, 8, -Math.PI / 2], [-8, 30, Math.PI], [8, -30, 0]]) this.add('wooden_picnic_table', cx + dx, 0.16, cz + dz, r);
        }
        continue;
      }
      // sidewalk band: 10.5 m from the road centre lines around the block
      const edges = [
        [b.lx0 + 0.2, b.lz0 - 2.4, b.lx1 - 0.2, b.lz0 - 2.4, 0], [b.lx0 + 0.2, b.lz1 + 2.4, b.lx1 - 0.2, b.lz1 + 2.4, Math.PI],
        [b.lx0 - 2.4, b.lz0 + 0.2, b.lx0 - 2.4, b.lz1 - 0.2, Math.PI / 2], [b.lx1 + 2.4, b.lz0 + 0.2, b.lx1 + 2.4, b.lz1 - 0.2, -Math.PI / 2],
      ];
      const busy = d === 'downtown' || d === 'commercial' || d === 'waterfront';
      for (const [x0, z0, x1, z1, rot] of edges) {
        const len = Math.hypot(x1 - x0, z1 - z0);
        const nx = (x1 - x0) / len, nz = (z1 - z0) / len;
        // building-side offset (toward the lot)
        const ox = -nz * 1.2 * (rot === 0 || rot === -Math.PI / 2 ? -1 : 1), oz = nx * 1.2 * (rot === 0 || rot === -Math.PI / 2 ? -1 : 1);
        for (let u = 9 + rand() * 6; u < len - 9; u += busy ? 16 + rand() * 8 : 22 + rand() * 10) {
          const x = x0 + nx * u, z = z0 + nz * u;
          const r = rand();
          if (busy) {
            if (r < 0.32) { this.add('planter_box_01', x, 0.15, z, rot); this.add('shrub_02', x, 0.68, z, rand() * 6.28, 0.5 + rand() * 0.15); }
            else if (r < 0.5 && d !== 'downtown') { for (let q = 0; q < 2; q++) this.add('outdoor_table_chair_set_01', x + ox * 1.5 + nx * q * 3, 0.15, z + oz * 1.5 + nz * q * 3, rand() * 6.28); }
            else if (r < 0.62) this.add('potted_plant_02', x + ox * 2, 0.15, z + oz * 2, rand() * 6.28);
            else if (r < 0.7) this.add('utility_box_02', x + ox * 2.2, 0.15, z + oz * 2.2, rot);
          } else {
            if (r < 0.3) this.add('painted_wooden_bench', x, 0.15, z, rot);
            else if (r < 0.55) this.add('potted_plant_02', x + ox * 2, 0.15, z + oz * 2, rand() * 6.28);
            else if (r < 0.7) { this.add('planter_box_01', x, 0.15, z, rot); this.add('shrub_02', x, 0.68, z, rand() * 6.28, 0.45 + rand() * 0.15); }
          }
        }
      }
    }
    // building fronts along Marina Drive: utility boxes, shutters, AC units,
    // cameras and fire escapes on the facades that face the bay
    const fronts = (A.layout.blocks || []).filter((b) => b.lx1 > 360 && b.lx1 < 395);
    for (const b of fronts) {
      const x = b.lx1;
      for (let z = b.lz0 + 6; z < b.lz1 - 6; z += 9 + rand() * 8) {
        const r = rand();
        if (r < 0.18) this.add('utility_box_02', x - 0.6, 0.16, z, -Math.PI / 2);
        else if (r < 0.32) this.add('rollershutter_door', x + 0.05, 0.16, z, Math.PI / 2);
        if (rand() < 0.55) this.add('exterior_aircon_unit', x + 0.35, 4.2 + Math.floor(rand() * 5) * 3.4, z + rand() * 3, Math.PI / 2);
        if (rand() < 0.12) this.add('security_camera_01', x + 0.1, 3.6, z, Math.PI / 2);
      }
      if (rand() < 0.5) this.add('modular_fire_escape', x + 0.05, 3.2, (b.lz0 + b.lz1) / 2, Math.PI / 2);
    }
  }

  // load each model, merge by material, build per-cell instanced meshes
  async build(lib, quality) {
    this.plan();
    const L = this.app.lights;
    const tasks = Object.entries(this.placements).map(async ([kind, list]) => {
      const K = KINDS[kind] || { dist: 100, shadow: false };
      let gltf;
      try { gltf = await lib.model(kind); } catch (e) { console.warn('model', kind, e); return; }
      gltf.scene.updateMatrixWorld(true);
      const byMat = new Map();
      gltf.scene.traverse((o) => {
        if (!o.isMesh) return;
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
        for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
        if (!g.attributes.normal) g.computeVertexNormals();
        const m = o.material;
        if (!byMat.has(m)) byMat.set(m, []);
        byMat.get(m).push(g.index ? g : g);
      });
      const parts = [];
      for (const [m, gs] of byMat) {
        let geo;
        try { geo = gs.length > 1 ? mergeGeometries(gs) : gs[0]; } catch { geo = null; }
        if (!geo) { gs.forEach((g) => parts.push({ geo: g, mat: m })); continue; }
        parts.push({ geo, mat: m });
      }
      for (const p of parts) {
        if (p.mat.transparent || p.mat.alphaTest > 0) { p.mat.alphaTest = Math.max(p.mat.alphaTest, 0.45); p.mat.transparent = false; p.mat.side = THREE.DoubleSide; }
        cityLitPatch(p.mat, L, kind + p.mat.uuid.slice(0, 6), kind.includes('grass') || kind.includes('fern') || kind.includes('shrub') ? 0.2 : 0.5);
        p.mat.envMapIntensity = 0.8;
        p.geo.computeBoundingSphere();
      }
      // bucket placements into cells
      const cells = new Map();
      for (const pl of list) {
        const key = `${Math.floor(pl.x / CELL)},${Math.floor(pl.z / CELL)}`;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(pl);
      }
      const dummy = new THREE.Object3D();
      const triOf = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;
      for (const [key, pls] of cells) {
        const [ci, cj] = key.split(',').map(Number);
        for (const p of parts) {
          const im = new THREE.InstancedMesh(p.geo, p.mat, pls.length);
          pls.forEach((pl, i) => {
            dummy.position.set(pl.x, pl.y, pl.z);
            dummy.rotation.set(0, pl.ry, 0);
            dummy.scale.setScalar(pl.s);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
          });
          im.castShadow = K.shadow;
          im.receiveShadow = true;
          im.computeBoundingSphere();
          im.name = kind;
          // small foliage is left out of the AO pre-pass (no visible AO, lots of triangles)
          if (/grass|fern|shrub|potted|planter/.test(kind)) im.userData.noAO = true;
          im.visible = false;
          this.group.add(im);
          // keep every placement; each update writes only the instances
          // within the kind's draw distance (cells are much wider than a
          // grass clump's 40 m, so cell culling alone drew 3x too much)
          const xz = new Float32Array(pls.length * 2);
          pls.forEach((pl, i) => { xz[i * 2] = pl.x; xz[i * 2 + 1] = pl.z; });
          this.cells.push({ mesh: im, cx: (ci + 0.5) * CELL, cz: (cj + 0.5) * CELL, dist: K.dist, shadow: K.shadow, shadowDist: K.shadowDist ?? 90, src: im.instanceMatrix.array.slice(), xz, n: pls.length, tri: triOf(p.geo), tris: triOf(p.geo) * pls.length });
        }
      }
    });
    await Promise.all(tasks);
    this.app.scene.add(this.group);
    this.ready = true;
    // the scanned versions replace these procedural stand-ins
    this.app.streets.group.traverse((o) => { if (o.name === 'hydrants' || o.name === 'bins') o.visible = false; });
    this.app.renderer.shadowMap.needsUpdate = true;
  }

  update(cam) {
    if (!this.ready) return;
    // visibility only changes when the camera has really moved
    const now = performance.now();
    if (this._last && Math.abs(cam.x - this._last.x) + Math.abs(cam.z - this._last.z) < 4 && now - this._lastT < 250) return;
    this._last = { x: cam.x, z: cam.z }; this._lastT = now;
    const s = this.viewScale;
    let changed = false;
    let tris = 0;
    for (const c of this.cells) {
      const dx = Math.max(0, Math.abs(cam.x - c.cx) - CELL / 2), dz = Math.max(0, Math.abs(cam.z - c.cz) - CELL / 2);
      const near2 = dx * dx + dz * dz;
      let vis = near2 < (c.dist * s) ** 2;
      if (vis) {
        // compact the instances inside the draw distance to the front
        const r2 = (c.dist * s) ** 2, arr = c.mesh.instanceMatrix.array, src = c.src, xz = c.xz;
        let n = 0;
        for (let i = 0; i < c.n; i++) {
          const ex = xz[i * 2] - cam.x, ez = xz[i * 2 + 1] - cam.z;
          if (!this.noCompact && ex * ex + ez * ez > r2) continue;
          arr.set(src.subarray(i * 16, i * 16 + 16), n * 16);
          n++;
        }
        if (n !== c.mesh.count) changed = true;
        c.mesh.count = n; c.mesh.instanceMatrix.needsUpdate = true;
        vis = n > 0;
        tris += c.tri * n;
        const sh = c.shadow && (this.noCompact || near2 < c.shadowDist * c.shadowDist);
        if (sh !== c.mesh.castShadow) { c.mesh.castShadow = sh; changed = true; }
      }
      if (vis !== c.mesh.visible) { c.mesh.visible = vis; changed = true; }
    }
    this.triangles = tris;
    if (changed) this.app.renderer.shadowMap.needsUpdate = true;
  }
}
