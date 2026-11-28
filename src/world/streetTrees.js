import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../core/util.js';
import { P, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, ST_WEST, ST_EAST, CANAL } from './layout.js';
import { windMaterial, flowerTexture, flowerGeometry } from './vegetation.js';

// ----------------------------------------------------------------------------
// Street trees: the city's sidewalks get a canopy.
//
// Four procedural species share one technique - a tapered trunk with primary
// limbs, and a crown of crossed leaf-cluster cards scattered through an
// ellipsoid. Card normals point out of the crown (not along the cards), so a
// crown shades as one soft volume: sunlit on one side, cool underneath,
// instead of flat flickering planes. They sway with the city's wind.
//
//   plane tree  - broad, deep green (the avenues' backbone)
//   linden      - lighter, yellow-green, a little smaller
//   jacaranda   - violet blossom over fine green (residential streets, parks)
//   tabebuia    - rose-pink blossom (accent trees at corners and parks)
//
// Trees stand in the lamp line, between the lamps, in mulch pits ringed with
// flowers; the planter boxes along the streets get flowers too. Trunks are
// colliders (you walk round them, not through), and the whole set is
// distance-culled with the rest of the city's instances.
// ----------------------------------------------------------------------------

const SPECIES = [
  { key: 'plane', w: 0.45, leaves: ['#3f6a28', '#4f7a2e', '#5e8c35', '#36602a', '#6a9a3c'], bloom: 0, crown: [2.9, 2.1], h: 5.4, trunk: '#5b5045' },
  { key: 'linden', w: 0.25, leaves: ['#6a9634', '#7aa63c', '#8cb84a', '#5d8a2f'], bloom: 0, crown: [2.5, 2.0], h: 5.0, trunk: '#4e443b' },
  { key: 'jacaranda', w: 0.18, leaves: ['#4f7a2e', '#5e8c35'], bloom: 0.68, blooms: ['#8f6bd6', '#a07ee0', '#7b5cc4', '#b394ea'], crown: [3.1, 1.8], h: 5.0, trunk: '#4a4038' },
  { key: 'tabebuia', w: 0.12, leaves: ['#5e8c35', '#6a9a3c'], bloom: 0.75, blooms: ['#f0a6c4', '#e88ab2', '#f7c6d8', '#ea7fa9'], crown: [2.4, 1.9], h: 4.6, trunk: '#4e4238' },
];

function leafTexture(sp, seed) {
  const S = 256;
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const r = mulberry32(seed);
  // dense clusters toward the middle, sparse at the rim (the card's outline dissolves)
  const n = 150;
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, rad = Math.sqrt(r()) * S * 0.44;
    const x = S / 2 + Math.cos(a) * rad, y = S / 2 + Math.sin(a) * rad * 0.9;
    const bloom = r() < sp.bloom;
    const shade = 0.8 + r() * 0.4;
    if (bloom) {
      const c = new THREE.Color(sp.blooms[(r() * sp.blooms.length) | 0]).multiplyScalar(shade);
      g.fillStyle = `#${c.getHexString()}`;
      const pr = 3.5 + r() * 3;
      for (let k = 0; k < 5; k++) { const pa = (k / 5) * Math.PI * 2 + r(); g.beginPath(); g.ellipse(x + Math.cos(pa) * pr * 0.6, y + Math.sin(pa) * pr * 0.6, pr * 0.62, pr * 0.42, pa, 0, Math.PI * 2); g.fill(); }
    } else {
      const c = new THREE.Color(sp.leaves[(r() * sp.leaves.length) | 0]).multiplyScalar(shade);
      g.fillStyle = `#${c.getHexString()}`;
      const L = 9 + r() * 8, W = L * (0.42 + r() * 0.2), rot = r() * Math.PI * 2;
      g.beginPath(); g.ellipse(x, y, L, W, rot, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(20,35,10,0.35)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x - Math.cos(rot) * L * 0.8, y - Math.sin(rot) * L * 0.8); g.lineTo(x + Math.cos(rot) * L * 0.8, y + Math.sin(rot) * L * 0.8); g.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  return t;
}

// trunk and limbs (bark) and the crown (leaf cards) for one species
function treeGeometry(sp, seed) {
  const r = mulberry32(seed);
  const parts = [];
  const tip = (g, v) => { g.setAttribute('aTip', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); return g; };
  const trunkH = sp.h * 0.62;
  const trunk = new THREE.CylinderGeometry(0.11, 0.2, trunkH, 9, 3).translate(0, trunkH / 2, 0);
  parts.push(tip(trunk, 0));
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + r() * 0.8, tilt = 0.55 + r() * 0.35, len = 1.4 + r() * 0.8;
    const limb = new THREE.CylinderGeometry(0.045, 0.09, len, 6).translate(0, len / 2, 0);
    limb.rotateZ(tilt); limb.rotateY(a);
    limb.translate(0, trunkH - 0.4 - r() * 0.5, 0);
    parts.push(tip(limb, 0.1));
  }
  const bark = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  // crown: crossed cards in an ellipsoid, normals out of the crown
  const pos = [], uv = [], nor = [], tp = [];
  const C = new THREE.Vector3(0, sp.h, 0), R = sp.crown[0], Ry = sp.crown[1];
  const n = 30;
  const v = new THREE.Vector3(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    // fuller toward the outside of the crown (that is what you see)
    const d = new THREE.Vector3(r() * 2 - 1, (r() * 2 - 1) * 0.85, r() * 2 - 1).normalize();
    const k = 0.45 + Math.sqrt(r()) * 0.55;
    const cpos = new THREE.Vector3(d.x * R * k, d.y * Ry * k, d.z * R * k).add(C);
    const size = 1.5 + r() * 0.7;
    for (let pl = 0; pl < 3; pl++) {
      e.set((r() - 0.5) * 0.8, (pl / 3) * Math.PI + r() * 0.5, (r() - 0.5) * 0.6); q.setFromEuler(e);
      const quad = [[-1, -1, 0, 0], [1, -1, 1, 0], [1, 1, 1, 1], [-1, 1, 0, 1]];
      for (const id of [0, 1, 2, 0, 2, 3]) {
        const [qx, qy, u, w] = quad[id];
        v.set(qx * size * 0.5, qy * size * 0.5, 0).applyQuaternion(q).add(cpos);
        pos.push(v.x, v.y, v.z); uv.push(u, w);
        const nn = v.clone().sub(C); nn.x /= R; nn.y /= Ry; nn.z /= R; nn.normalize().lerp(new THREE.Vector3(0, 1, 0), 0.25).normalize();
        nor.push(nn.x, nn.y, nn.z);
        tp.push(0.25 + 0.75 * Math.min(1, v.clone().sub(C).length() / R));
      }
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('aTip', new THREE.Float32BufferAttribute(tp, 1));
  return { bark, crown };
}

export class StreetTrees {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'streetTrees';
    this.count = 0;
  }

  // candidate spots in the lamp line of every street and avenue, between lamps
  spots() {
    const A = this.app, L = A.layout, rand = mulberry32(4242);
    const out = [];
    const lamps = L.lamps || [];
    const S = A.scatter?.placements || {};
    const furniture = [];
    for (const k of Object.keys(S)) for (const p of S[k]) furniture.push(p);
    const blockAt = (x, z) => L.blocks.find((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
    const clear = (x, z) => {
      for (const l of lamps) if (Math.abs(l.x - x) < 3.6 && Math.abs(l.z - z) < 3.6) return false;
      for (const f of furniture) if (Math.abs(f.x - x) < 2.4 && Math.abs(f.z - z) < 2.4) return false;
      const q = new THREE.Vector3(x, 0.9, z); L.resolve(q, 0.6);
      return Math.hypot(q.x - x, q.z - z) < 0.01;
    };
    const near = (v) => { const m = ((v % P) + P) % P; return Math.min(m, P - m); };
    const OFF = 8.9, STEP = 15;
    // avenues (along z)
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (const sd of [-1, 1]) {
        const x = i * P + sd * OFF;
        if (i * P >= 400 && sd > 0) continue; // Marina Drive: the promenade has its palms
        for (let z = -690; z <= 690; z += STEP) {
          const zz = z + (rand() - 0.5) * 2;
          if (near(zz) < 17) continue;
          const b = blockAt(x + sd * 3, zz);
          if (!b || b.district === 'outskirts') continue;
          if (Math.abs(zz - CANAL.j * P) < 20 && i >= CANAL.i0 && i <= CANAL.i1 + 1) continue;
          if (clear(x, zz)) out.push({ x, z: zz, d: b.district });
        }
      }
    }
    // streets (along x)
    for (let j = ST_MIN; j <= ST_MAX; j++) {
      if (j === CANAL.j) continue;
      for (const sd of [-1, 1]) {
        const z = j * P + sd * OFF;
        for (let x = ST_WEST + 10; x <= ST_EAST - 10; x += STEP) {
          const xx = x + (rand() - 0.5) * 2;
          if (near(xx) < 17) continue;
          const b = blockAt(xx, z + sd * 3);
          if (!b || b.district === 'outskirts') continue;
          if (clear(xx, z)) out.push({ x: xx, z, d: b.district });
        }
      }
    }
    // parks: loose groves inside the lawns (kept off paths, seats and each other)
    for (const b of L.blocks) {
      if (b.district !== 'park') continue;
      const placed = [];
      for (let t = 0; t < 90 && placed.length < 18; t++) {
        const x = b.x0 + 16 + rand() * (b.x1 - b.x0 - 32), z = b.z0 + 16 + rand() * (b.z1 - b.z0 - 32);
        if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
        // stay off the cross paths through the middle of the park
        const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
        if (Math.abs(x - cx) < 4.5 || Math.abs(z - cz) < 4.5) continue;
        if (!clear(x, z)) continue;
        const p = { x, z, d: 'park' };
        placed.push(p); out.push(p);
      }
    }
    return out;
  }

  build() {
    const A = this.app, L = A.layout, lights = A.lights;
    const rand = mulberry32(777);
    const spots = this.spots();
    // species by district: blossoms in the residential streets and round the parks
    const pick = (d) => {
      const bloomy = d === 'residential' || d === 'park' || d === 'condo' || d === 'canal';
      const ws = SPECIES.map((s) => s.w * (s.bloom > 0 ? (bloomy ? 1.8 : 0.45) : 1));
      let x = rand() * ws.reduce((a, b) => a + b, 0);
      for (let k = 0; k < ws.length; k++) { x -= ws[k]; if (x <= 0) return k; }
      return 0;
    };
    const per = SPECIES.map(() => []);
    for (const s of spots) per[pick(s.d)].push(s);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3(), col = new THREE.Color();
    SPECIES.forEach((sp, k) => {
      const list = per[k];
      if (!list.length) return;
      const { bark, crown } = treeGeometry(sp, 100 + k * 17);
      const barkMat = windMaterial(new THREE.MeshStandardMaterial({ color: sp.trunk, roughness: 0.95 }), lights, sp.h + 2);
      const leafMat = windMaterial(new THREE.MeshStandardMaterial({ map: leafTexture(sp, 31 + k), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.82 }), lights, sp.h + 2);
      const bm = new THREE.InstancedMesh(bark, barkMat, list.length);
      const lm = new THREE.InstancedMesh(crown, leafMat, list.length);
      bm.name = `streetTree_trunk_${sp.key}`; lm.name = `streetTree_crown_${sp.key}`;
      bm.castShadow = true; lm.castShadow = true; lm.receiveShadow = true;
      list.forEach((s, i) => {
        const y = L.groundY(s.x, s.z);
        const scl = 0.85 + rand() * 0.35;
        q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
        m4.compose(pv.set(s.x, y, s.z), q, sc.set(scl, scl * (0.92 + rand() * 0.16), scl));
        bm.setMatrixAt(i, m4); lm.setMatrixAt(i, m4);
        // a little colour variation per tree (season, light, health)
        col.setRGB(0.88 + rand() * 0.2, 0.9 + rand() * 0.18, 0.86 + rand() * 0.16);
        lm.setColorAt(i, col);
        s.y = y; s.sp = k;
      });
      lm.instanceColor.needsUpdate = true;
      this.group.add(bm, lm);
    });
    this.addPitsAndFlowers(spots);
    this.addColliders(spots);
    this.count = spots.length;
    A.scene.add(this.group);
    // distance culling with the city's other instances (closer cut-off than palms: they are many)
    if (A.culler) this.group.traverse((o) => { if (o.isInstancedMesh) A.culler.register(o, /crown|trunk/.test(o.name) ? 460 : 160); });
    return spots.length;
  }

  // mulch pits with a ring of flowers, and flowers in the street planters
  addPitsAndFlowers(spots) {
    const A = this.app, rand = mulberry32(99);
    const pitM = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2c231b, roughness: 1 }), spots.length);
    pitM.name = 'streetTree_pits';
    pitM.receiveShadow = true;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
    spots.forEach((s, i) => { m4.compose(pv.set(s.x, s.y + 0.012, s.z), q.identity(), sc); pitM.setMatrixAt(i, m4); });
    this.group.add(pitM);
    // flowers: tree pits (4 clumps each) + the planter boxes along the streets (3 each)
    const planters = A.scatter?.placements?.planter_box_01 || [];
    const n = spots.length * 4 + planters.length * 3;
    const fm = new THREE.InstancedMesh(flowerGeometry(), windMaterial(new THREE.MeshStandardMaterial({ map: flowerTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 }), A.lights, 3.0), n);
    fm.name = 'streetTree_flowers';
    const pal = ['#f2c14e', '#e8614d', '#f4f1e8', '#d9478a', '#8e6ad8', '#f29a3c', '#e3d24f'].map((c) => new THREE.Color(c));
    const col = new THREE.Color();
    let k = 0;
    const put = (x, y, z, s, c) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * 6.28); m4.compose(pv.set(x, y, z), q, sc.set(s, s, s)); fm.setMatrixAt(k, m4); fm.setColorAt(k, col.copy(c).multiplyScalar(0.85 + rand() * 0.3)); k++; };
    for (const s of spots) {
      const c = pal[(rand() * pal.length) | 0];
      for (let j = 0; j < 4; j++) { const a = (j / 4) * Math.PI * 2 + rand() * 0.6; put(s.x + Math.cos(a) * 0.42, s.y + 0.02, s.z + Math.sin(a) * 0.42, 0.55 + rand() * 0.25, c); }
    }
    for (const p of planters) {
      const c = pal[(rand() * pal.length) | 0];
      for (let j = 0; j < 3; j++) put(p.x + (rand() - 0.5) * 0.9, (p.y ?? 0.15) + 0.5, p.z + (rand() - 0.5) * 0.9, 0.5 + rand() * 0.2, c);
    }
    fm.count = k;
    fm.instanceColor.needsUpdate = true;
    this.group.add(fm);
  }

  // trunks block the player like any other solid (the layout's collider grid)
  addColliders(spots) {
    const L = this.app.layout;
    for (const s of spots) {
      const c = { x0: s.x - 0.28, x1: s.x + 0.28, z0: s.z - 0.28, z1: s.z + 0.28, h: 2.6, tree: true };
      L.colliders.push(c);
      for (const gx of [Math.floor(c.x0 / 50), Math.floor(c.x1 / 50)]) for (const gz of [Math.floor(c.z0 / 50), Math.floor(c.z1 / 50)]) {
        const key = gx * 1000 + gz;
        const cell = L.grid.get(key);
        if (!cell) L.grid.set(key, [c]); else if (!cell.includes(c)) cell.push(c);
      }
    }
  }
}
