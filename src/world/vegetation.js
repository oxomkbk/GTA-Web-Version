import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';
import { PROMENADE, P, CANAL } from './layout.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUniforms } from '../render/materials.js';
import { CITY_LIGHTS_PARS, CITY_LIGHTS_LOOP } from '../render/lighting.js';

// Palms: curved coconut palms and tall royal palms, swaying in gusty wind.

const WIND_GLSL = /* glsl */`
uniform float uTime;
attribute float aTip;
vec3 windSway(vec3 p, vec3 inst, float heightN, float tip) {
  float ph = dot(inst.xz, vec2(0.13, 0.07));
  float gust = 0.6 + 0.4 * sin(uTime * 0.31 + inst.x * 0.01) * sin(uTime * 0.17 + inst.z * 0.013);
  float sway = (sin(uTime * 0.9 + ph) * 0.6 + sin(uTime * 1.7 + ph * 1.3) * 0.25) * gust;
  p.x += sway * heightN * heightN * 0.55;
  p.z += sway * heightN * heightN * 0.3;
  float flutter = sin(uTime * 4.0 + ph * 5.0 + p.y * 1.3) * 0.12 + sin(uTime * 7.3 + p.x * 2.0) * 0.05;
  p.y += flutter * tip * tip * gust;
  p.x += (0.35 * gust + flutter) * tip * tip * 0.6;
  return p;
}`;

// Palm bark, painted once per variant: leaf-scar rings stacked up the
// trunk, vertical fibre streaks and blotchy weathering. uv.x wraps the
// trunk once and uv.y is metres of height, so one tile = 1 m.
function barkTexture(royal) {
  const W = 256, H = 256;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const r = mulberry32(royal ? 71 : 37);
  g.fillStyle = royal ? '#9a958a' : '#6d5c49'; g.fillRect(0, 0, W, H);
  // blotches
  for (let i = 0; i < 160; i++) {
    const v = r();
    g.fillStyle = royal ? `rgba(${v < 0.5 ? '70,68,62' : '190,186,176'},${0.05 + r() * 0.08})` : `rgba(${v < 0.5 ? '40,30,22' : '150,128,100'},${0.05 + r() * 0.1})`;
    g.beginPath(); g.ellipse(r() * W, r() * H, 6 + r() * 30, 4 + r() * 22, 0, 0, Math.PI * 2); g.fill();
  }
  // fibres
  for (let i = 0; i < 520; i++) {
    const x = r() * W, y = r() * H, l = 6 + r() * (royal ? 50 : 22);
    g.strokeStyle = r() < 0.5 ? `rgba(0,0,0,${0.06 + r() * 0.1})` : `rgba(255,240,220,${0.03 + r() * 0.06})`;
    g.lineWidth = 0.6 + r() * 1.2;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 3, y + l); g.stroke();
  }
  // leaf-scar rings (wavy, uneven), tighter on coconut palms
  const n = royal ? 7 : 9;
  for (let k = 0; k < n; k++) {
    const y0 = (k + 0.3 * r()) * (H / n);
    g.fillStyle = royal ? 'rgba(50,48,44,0.35)' : 'rgba(28,20,14,0.6)';
    g.beginPath(); g.moveTo(0, y0);
    for (let x = 0; x <= W; x += 8) g.lineTo(x, y0 + Math.sin(x * 0.05 + k) * 2 + (r() - 0.5) * 2);
    const th = royal ? 2.5 : 5 + r() * 4;
    for (let x = W; x >= 0; x -= 8) g.lineTo(x, y0 + th + Math.sin(x * 0.05 + k) * 2);
    g.fill();
    if (!royal) { g.fillStyle = 'rgba(160,138,108,0.35)'; g.fillRect(0, y0 + th, W, 2); }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function palmGeometry(variant, rand) {
  const royal = variant === 2;
  const H = royal ? 17 : variant === 1 ? 12 : 9;
  const lean = royal ? 0.4 : 1.6 + rand() * 1.2;
  const segs = 14, radial = 9;
  const trunkPos = [], trunkNor = [], trunkUv = [], trunkTip = [], idx = [];
  const curve = (t) => new THREE.Vector3(lean * t * t, H * t, 0);
  for (let s = 0; s <= segs; s++) {
    const t = s / segs;
    const c = curve(t);
    const r = (royal ? (0.32 + 0.12 * Math.exp(-t * 8) - 0.08 * t + (t > 0.35 && t < 0.55 ? 0.05 : 0)) : 0.26 - 0.08 * t) * (1 + 0.06 * Math.sin(t * 90));
    for (let k = 0; k <= radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      const nx = Math.cos(a), nz = Math.sin(a);
      trunkPos.push(c.x + nx * r, c.y, c.z + nz * r);
      trunkNor.push(nx, 0, nz);
      trunkUv.push(k / radial * (royal ? 2 : 1), t * H);
      trunkTip.push(0);
    }
  }
  for (let s = 0; s < segs; s++) {
    for (let k = 0; k < radial; k++) {
      const a = s * (radial + 1) + k, b = a + radial + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const trunk = new THREE.BufferGeometry();
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(trunkPos, 3));
  trunk.setAttribute('normal', new THREE.Float32BufferAttribute(trunkNor, 3));
  trunk.setAttribute('uv', new THREE.Float32BufferAttribute(trunkUv, 2));
  trunk.setAttribute('aTip', new THREE.Float32BufferAttribute(trunkTip, 1));
  trunk.setIndex(idx);

  // crown fronds
  const top = curve(1);
  const fp = [], fn = [], fu = [], ft = [], fi = [];
  const N = royal ? 14 : 16;
  let base = 0;
  for (let f = 0; f < N; f++) {
    const az = (f / N) * Math.PI * 2 + rand() * 0.3;
    const up = f % 3 === 0 ? 0.7 : f % 3 === 1 ? 0.25 : -0.2;
    const len = (royal ? 4.2 : 4.6) * (0.8 + rand() * 0.35);
    const width = 1.15;
    const seg = 8;
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    for (let s = 0; s <= seg; s++) {
      const t = s / seg;
      const elev = up - t * t * (1.6 + rand() * 0.15);
      const p = top.clone().addScaledVector(dir, Math.cos(Math.max(-1.2, Math.min(1.2, elev * 0.6))) * len * t).add(new THREE.Vector3(0, Math.sin(elev * 0.6) * len * t * 0.9 + 0.2, 0));
      const w = width * Math.sin(Math.PI * Math.min(1, t * 1.05 + 0.05)) * 0.5;
      const droop = -w * 0.35;
      const nrm = new THREE.Vector3(0, 1, 0);
      for (const sgn of [-1, 1]) {
        const q = p.clone().addScaledVector(side, sgn * w).add(new THREE.Vector3(0, droop, 0));
        fp.push(q.x, q.y, q.z);
        fn.push(nrm.x, nrm.y, nrm.z);
        fu.push(sgn < 0 ? 0 : 1, 1 - t);
        ft.push(t);
      }
    }
    for (let s = 0; s < seg; s++) {
      const a = base + s * 2;
      fi.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    base += (seg + 1) * 2;
  }
  // husk / coconuts cluster
  const husk = new THREE.ConeGeometry(royal ? 0.55 : 0.5, royal ? 2.6 : 1.1, 8, 1, true);
  husk.translate(top.x, top.y - (royal ? 1.0 : 0.3), top.z);
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(fn, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(fu, 2));
  crown.setAttribute('aTip', new THREE.Float32BufferAttribute(ft, 1));
  crown.setIndex(fi);
  const huskTip = new Float32Array(husk.attributes.position.count);
  husk.setAttribute('aTip', new THREE.BufferAttribute(huskTip, 1));
  return { trunk, crown, husk, H };
}

// Broadleaf street tree: tapered trunk, a few limbs, and a crown of crossed
// leaf cards whose normals follow the crown ellipsoid so it shades as a volume.
function broadleafGeometry(rand) {
  const H = 9.5;
  const parts = [];
  const trunk = new THREE.CylinderGeometry(0.13, 0.24, 4.4, 8, 3, true).translate(0, 2.2, 0);
  parts.push(trunk);
  for (let k = 0; k < 4; k++) {
    const a = k * 1.7 + rand();
    const len = 2.2 + rand() * 0.8;
    const limb = new THREE.CylinderGeometry(0.05, 0.11, len, 6, 1, true);
    limb.translate(0, len / 2, 0);
    limb.rotateZ(0.65 + rand() * 0.3);
    limb.rotateY(a);
    limb.translate(0, 3.6 + rand() * 0.6, 0);
    parts.push(limb);
  }
  const wood = mergeGeometries(parts.map((g) => g.toNonIndexed()));
  wood.setAttribute('aTip', new THREE.BufferAttribute(new Float32Array(wood.attributes.position.count), 1));
  // crown
  const pos = [], nor = [], uv = [], tip = [];
  const C = new THREE.Vector3(0, 6.6, 0), R = new THREE.Vector3(3.3, 2.6, 3.3);
  const N = 34;
  for (let k = 0; k < N; k++) {
    // fibonacci points on the ellipsoid, pulled in a little at random
    const y = 1 - (k + 0.5) / N * 1.85;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const a = k * 2.39996 + rand() * 0.4;
    const sh = 0.72 + rand() * 0.3;
    const n = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize();
    const c = new THREE.Vector3(n.x * R.x * sh, n.y * R.y * sh, n.z * R.z * sh).add(C);
    const size = 2.3 + rand() * 0.9;
    for (let q = 0; q < 2; q++) {
      const yaw = a + q * Math.PI / 2 + rand() * 0.5;
      const ax = new THREE.Vector3(Math.cos(yaw), (rand() - 0.5) * 0.6, Math.sin(yaw)).normalize().multiplyScalar(size / 2);
      const ay = new THREE.Vector3(0, 1, 0).addScaledVector(n, 0.4).normalize().multiplyScalar(size / 2);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
      const vs = corners.map(([u, v]) => c.clone().addScaledVector(ax, u).addScaledVector(ay, v));
      for (const t of [0, 1, 2, 0, 2, 3]) {
        const p = vs[t];
        pos.push(p.x, p.y, p.z);
        // blend of card-normal and ellipsoid normal for soft volumetric shading
        const vn = p.clone().sub(C).divide(R).normalize().lerp(n, 0.4).normalize();
        nor.push(vn.x, vn.y, vn.z);
        uv.push(corners[t][0] * 0.5 + 0.5, corners[t][1] * 0.5 + 0.5);
        tip.push(0.25 + 0.35 * Math.max(0, (p.y - 4) / 5));
      }
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  crown.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  crown.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  return { wood, crown, H };
}

function leafTexture() {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const ctx = cv.getContext('2d');
  const rand = mulberry32(51);
  for (let i = 0; i < 170; i++) {
    const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * S * 0.42;
    const x = S / 2 + Math.cos(a) * rr, y = S / 2 + Math.sin(a) * rr;
    const g = 150 + rand() * 105, shade = 0.55 + 0.45 * (1 - rr / (S * 0.42)) * 0.6 + (y < S / 2 ? 0.15 : 0);
    ctx.fillStyle = `rgb(${g * shade | 0},${g * shade | 0},${g * shade | 0})`;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(a + (rand() - 0.5) * 1.2);
    ctx.beginPath();
    ctx.ellipse(0, 0, 11 + rand() * 7, 5 + rand() * 3, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function flowerTexture() {
  const W = 256, H = 192;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const rand = mulberry32(73);
  for (let i = 0; i < 34; i++) {
    const bx = 20 + rand() * (W - 40), top = 30 + rand() * 70;
    x.strokeStyle = `rgb(${40 + rand() * 30 | 0},${90 + rand() * 50 | 0},${35 + rand() * 20 | 0})`;
    x.lineWidth = 2.5;
    x.beginPath(); x.moveTo(bx + (rand() - 0.5) * 20, H); x.quadraticCurveTo(bx + (rand() - 0.5) * 30, (H + top) / 2, bx, top); x.stroke();
    // leaves
    x.fillStyle = `rgb(${45 + rand() * 25 | 0},${100 + rand() * 50 | 0},${40 | 0})`;
    x.beginPath(); x.ellipse(bx + 8, top + 50 + rand() * 30, 10, 3.5, 0.6, 0, Math.PI * 2); x.fill();
    // blossom (white, tinted per instance)
    const r = 6 + rand() * 6, n = 5 + (rand() * 3 | 0);
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      x.fillStyle = `rgba(255,255,255,${0.85 + rand() * 0.15})`;
      x.beginPath(); x.ellipse(bx + Math.cos(a) * r * 0.6, top + Math.sin(a) * r * 0.6, r * 0.6, r * 0.32, a, 0, Math.PI * 2); x.fill();
    }
    x.fillStyle = '#e8c040'; x.beginPath(); x.arc(bx, top, r * 0.25, 0, Math.PI * 2); x.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function flowerGeometry() {
  const pos = [], uv = [], nor = [], tip = [];
  for (let q = 0; q < 3; q++) {
    const a = (q / 3) * Math.PI;
    const dx = Math.cos(a) * 0.4, dz = Math.sin(a) * 0.4;
    const quad = [[-dx, 0, -dz, 0, 0], [dx, 0, dz, 1, 0], [dx, 0.5, dz, 1, 1], [-dx, 0.5, -dz, 0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) { const v = quad[i]; pos.push(v[0], v[1], v[2]); uv.push(v[3], v[4]); nor.push(0, 1, 0); tip.push(v[4] * 0.5); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
  return g;
}

export function windMaterial(base, lights, H) {
  base.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, lights.uniforms, { uTime: worldUniforms.uTime });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + WIND_GLSL)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 instP = vec3(0.0);
        #ifdef USE_INSTANCING
          instP = instanceMatrix[3].xyz;
        #endif
        transformed = windSway(transformed, instP, clamp(transformed.y / ${H.toFixed(1)}, 0.0, 1.2), aTip);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
  };
  base.customProgramCacheKey = () => 'palm' + H + base.type + (base.map ? 'm' : '');
  return base;
}

export class Vegetation {
  constructor(layout, lights, frondTexture) {
    this.group = new THREE.Group();
    this.group.name = 'vegetation';
    const rand = mulberry32(909);
    const spots = [[], [], []];
    // promenade: alternating royal & coconut palms
    for (let z = -690; z < 690; z += 12) {
      spots[(Math.floor(z / 12) & 1) ? 2 : 0].push({ x: PROMENADE[0] + 6 + rand() * 1.5, z: z + rand() * 3, s: 0.9 + rand() * 0.25, r: rand() * 6.28 });
    }
    // beach clusters
    for (let k = 0; k < 70; k++) spots[rand() < 0.5 ? 0 : 1].push({ x: 445 + rand() * 25, z: -680 + rand() * 1360, s: 0.85 + rand() * 0.4, r: rand() * 6.28 });
    // streets in Bayside / South Shore / downtown boulevards: palms in sidewalk pits
    for (const b of layout.blocks) {
      const d = b.district;
      if (d === 'park') {
        for (let k = 0; k < 26; k++) {
          const x = b.lx0 + 3 + rand() * (b.lx1 - b.lx0 - 6), z = b.lz0 + 3 + rand() * (b.lz1 - b.lz0 - 6);
          const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
          if (Math.abs(x - cx) < 4 || Math.abs(z - cz) < 4 || (Math.abs(x - cx) < 14 && Math.abs(z - cz) < 14)) continue;
          spots[rand() < 0.4 ? 2 : 1].push({ x, z, s: 0.85 + rand() * 0.35, r: rand() * 6.28 });
          layout.addCollider(x - 0.5, z - 0.5, x + 0.5, z + 0.5, 14);
        }
        continue;
      }
      if (!['condo', 'waterfront', 'downtown'].includes(d) && !(d === 'commercial' && rand() < 0.4)) continue;
      const variant = d === 'downtown' ? 2 : 1;
      const lines = [
        { a: [b.x0 + 9.4, b.z0 + 9.4], b: [b.x1 - 9.4, b.z0 + 9.4] },
        { a: [b.x0 + 9.4, b.z1 - 9.4], b: [b.x1 - 9.4, b.z1 - 9.4] },
        { a: [b.x0 + 9.4, b.z0 + 9.4], b: [b.x0 + 9.4, b.z1 - 9.4] },
        { a: [b.x1 - 9.4, b.z0 + 9.4], b: [b.x1 - 9.4, b.z1 - 9.4] },
      ];
      for (const l of lines) {
        for (let t = 0.2; t < 0.85; t += 0.3) {
          const x = l.a[0] + (l.b[0] - l.a[0]) * t, z = l.a[1] + (l.b[1] - l.a[1]) * t;
          spots[variant].push({ x, z, s: 0.8 + rand() * 0.3, r: rand() * 6.28 });
        }
      }
    }
    this.spots = spots;
    // broadleaf trees: canal quays (with jacarandas), Old Town streets
    const leafy = [];
    for (const b of layout.blocks) {
      if (b.district === 'canal') {
        const cz = b.z0 + 50;
        for (const z of [cz - CANAL.half - 2.8, cz + CANAL.half + 2.8]) {
          for (let x = b.lx0 + 14; x < b.lx1 - 4; x += 16) leafy.push({ x, z, s: 0.75 + rand() * 0.2, r: rand() * 6.28, kind: rand() < 0.45 ? 1 : 0 });
        }
        continue;
      }
      if (b.district !== 'residential' || rand() < 0.35) continue;
      const lines = [
        { a: [b.x0 + 10.5, b.z0 + 10.2], b: [b.x1 - 10.5, b.z0 + 10.2] },
        { a: [b.x0 + 10.5, b.z1 - 10.2], b: [b.x1 - 10.5, b.z1 - 10.2] },
        { a: [b.x0 + 10.2, b.z0 + 10.5], b: [b.x0 + 10.2, b.z1 - 10.5] },
        { a: [b.x1 - 10.2, b.z0 + 10.5], b: [b.x1 - 10.2, b.z1 - 10.5] },
      ];
      for (const l of lines) {
        if (rand() < 0.3) continue;
        for (let t = 0.12; t < 0.9; t += 0.19) {
          leafy.push({ x: l.a[0] + (l.b[0] - l.a[0]) * t, z: l.a[1] + (l.b[1] - l.a[1]) * t, s: 0.62 + rand() * 0.25, r: rand() * 6.28, kind: rand() < 0.12 ? 2 : 0 });
        }
      }
    }
    if (leafy.length) {
      const geo = broadleafGeometry(mulberry32(808));
      const bark = windMaterial(new THREE.MeshStandardMaterial({ color: 0x4a3d33, roughness: 0.95 }), lights, geo.H);
      const leaves = windMaterial(new THREE.MeshStandardMaterial({ map: leafTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.75 }), lights, geo.H);
      const wm = new THREE.InstancedMesh(geo.wood, bark, leafy.length);
      const lm = new THREE.InstancedMesh(geo.crown, leaves, leafy.length);
      const d = new THREE.Object3D(), c = new THREE.Color();
      const tints = [[0.22, 0.34, 0.14], [0.52, 0.36, 0.78], [0.62, 0.42, 0.16]];
      leafy.forEach((s, i) => {
        d.position.set(s.x, 0.16, s.z);
        d.rotation.set(0, s.r, 0);
        d.scale.setScalar(s.s);
        d.updateMatrix();
        wm.setMatrixAt(i, d.matrix);
        lm.setMatrixAt(i, d.matrix);
        const t = tints[s.kind], v = 0.85 + rand() * 0.3;
        lm.setColorAt(i, c.setRGB(t[0] * v, t[1] * v, t[2] * v));
      });
      wm.computeBoundingSphere(); lm.computeBoundingSphere();
      wm.name = 'treeTrunks'; lm.name = 'treeCrowns';
      this.group.add(wm, lm);
      this.broadleaf = leafy;
    }
    // flower beds: park rings round the fountain, window planters on the canal quays
    const blooms = [];
    const palette = [[1.0, 0.35, 0.45], [1.0, 0.75, 0.3], [0.85, 0.5, 1.0], [1.0, 0.95, 0.9], [1.0, 0.5, 0.25], [0.55, 0.7, 1.0]];
    for (const b of layout.blocks) {
      if (b.district === 'park') {
        const cx = (b.lx0 + b.lx1) / 2, cz = (b.lz0 + b.lz1) / 2;
        for (let k = 0; k < 420; k++) {
          const a = rand() * Math.PI * 2, r = 8.2 + rand() * 3.2;
          const x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r;
          if (Math.abs(x - cx) < 3 || Math.abs(z - cz) < 3) continue;
          const bed = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 8);
          blooms.push({ x, z, y: 0.16, s: 0.7 + rand() * 0.6, r: rand() * 6.28, c: palette[(bed + (rand() < 0.2 ? 2 : 0)) % palette.length] });
        }
        for (const [qx, qz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
          for (let k = 0; k < 90; k++) {
            const x = cx + qx * (16 + rand() * 18), z = cz + qz * (4 + rand() * 1.6);
            blooms.push({ x, z, y: 0.16, s: 0.6 + rand() * 0.5, r: rand() * 6.28, c: palette[(qx + 2 + (qz > 0 ? 3 : 0)) % palette.length] });
          }
        }
      }
      if (b.district === 'canal') {
        const cz = b.z0 + 50;
        for (const sz of [-1, 1]) {
          const z = cz + sz * (CANAL.half + CANAL.quay - 0.55);
          for (let x = b.lx0 + 1; x < b.lx1 - 1; x += 0.9) {
            if (rand() < 0.25) continue;
            blooms.push({ x, z, y: 0.16, s: 0.55 + rand() * 0.3, r: rand() * 6.28, c: palette[Math.floor(x / 9 + 100) % palette.length] });
          }
        }
      }
    }
    if (blooms.length) {
      const fm = windMaterial(new THREE.MeshStandardMaterial({ map: flowerTexture(), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7 }), lights, 3.0);
      fm.customProgramCacheKey = () => 'flowers';
      const mesh = new THREE.InstancedMesh(flowerGeometry(), fm, blooms.length);
      const d = new THREE.Object3D(), c = new THREE.Color();
      blooms.forEach((f, i) => {
        d.position.set(f.x, f.y, f.z); d.rotation.set(0, f.r, 0); d.scale.setScalar(f.s); d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
        mesh.setColorAt(i, c.setRGB(f.c[0], f.c[1], f.c[2]));
      });
      mesh.computeBoundingSphere();
      mesh.name = 'flowers';
      mesh.layers.set(2);
      this.group.add(mesh);
    }
    const trunkMat = windMaterial(new THREE.MeshStandardMaterial({ color: 0x6e6252, roughness: 0.92 }), lights, 17);
    for (let v = 0; v < 3; v++) {
      const geo = palmGeometry(v, mulberry32(100 + v));
      const bark = barkTexture(v === 2);
      const tMat = windMaterial(new THREE.MeshStandardMaterial({ map: bark, bumpMap: bark, bumpScale: 2.5, color: v === 2 ? 0xc8c2b6 : 0xd0c4b4, roughness: 0.95 }), lights, geo.H);
      const fMat = windMaterial(new THREE.MeshStandardMaterial({ map: frondTexture, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.6, color: 0xb8c4a0 }), lights, geo.H);
      const hMat = windMaterial(new THREE.MeshStandardMaterial({ color: 0x4a3a28, roughness: 0.9, side: THREE.DoubleSide }), lights, geo.H);
      const list = spots[v];
      const make = (g, m) => {
        const mesh = new THREE.InstancedMesh(g, m, list.length);
        const d = new THREE.Object3D();
        list.forEach((s, i) => {
          d.position.set(s.x, s.x > PROMENADE[1] ? 0.0 : 0.16, s.z);
          d.rotation.set(0, s.r, 0);
          d.scale.setScalar(s.s);
          d.updateMatrix();
          mesh.setMatrixAt(i, d.matrix);
        });
        mesh.computeBoundingSphere();
        mesh.name = 'palms';
        return mesh;
      };
      this.group.add(make(geo.trunk, tMat), make(geo.crown, fMat), make(geo.husk, hMat));
    }
    void trunkMat;
  }
}
