import * as THREE from 'three';
import { fogShared } from '../render/lighting.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { injectCityLights } from '../render/lighting.js';
import { cityLitPatch } from '../render/materials.js';
import { mulberry32 } from '../core/util.js';

// ----------------------------------------------------------------------------
// Sunset Cliffs (落日海崖): a sandstone headland reaching west into the open
// sea, built for the sunset. The sun goes down over the water straight ahead;
// sea stacks stand offshore as silhouettes against the glow, and a white
// lighthouse on the point is the focal mark, its lamp and turning beam
// coming on as the sky fades. A grassy cliff-top path with a timber rail
// and benches runs along the edge.
//
// It sits in the open sea 20 km east of the city, so the game's ocean (waves,
// foam, sunset reflections) surrounds it; everything of the city is hidden.
// ----------------------------------------------------------------------------

export const CLIFF_C = new THREE.Vector3(20000, 0, 0);

function vnoise2(rand) {
  const N = 256, g = new Float32Array(N * N);
  for (let i = 0; i < g.length; i++) g[i] = rand();
  const at = (x, y) => g[(((x % N) + N) % N) + (((y % N) + N) % N) * N];
  return (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}
const ss = THREE.MathUtils.smoothstep;

// world-space rock detail for the sandstone: bedding ridges, pitting and
// grain as a bump (screen-space derivative of a procedural height), plus
// albedo breakup, so faces hold up at arm's length without textures
function rockDetail(sh) {
  sh.vertexShader = 'varying vec3 vRockW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n  vRockW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  sh.fragmentShader = `varying vec3 vRockW;
    float rh3(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float rn3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
      return mix(mix(mix(rh3(i), rh3(i+vec3(1,0,0)), f.x), mix(rh3(i+vec3(0,1,0)), rh3(i+vec3(1,1,0)), f.x), f.y),
                 mix(mix(rh3(i+vec3(0,0,1)), rh3(i+vec3(1,0,1)), f.x), mix(rh3(i+vec3(0,1,1)), rh3(i+vec3(1,1,1)), f.x), f.y), f.z); }
    float rockH(vec3 p, float k){
      float bed = sin(p.y * 5.5 + rn3(p * 0.35) * 6.0) * 0.5 + 0.5;
      float h = bed * bed * 0.6 + rn3(p * 1.3) * 0.5;
      h += rn3(p * 4.1) * 0.25 * k + rn3(p * 11.0) * 0.12 * k;
      return h;
    }
    vec3 rockPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDirection) {
      vec3 vSigmaX = normalize(dFdx(surf_pos.xyz)); vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
      vec3 vN = surf_norm; vec3 R1 = cross(vSigmaY, vN); vec3 R2 = cross(vN, vSigmaX);
      float fDet = dot(vSigmaX, R1) * faceDirection;
      vec3 vGrad = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2);
      return normalize(abs(fDet) * surf_norm - vGrad);
    }
  ` + sh.fragmentShader
    .replace('#include <color_fragment>', `#include <color_fragment>
      float rDist = length(vRockW - cameraPosition);
      float rk = 1.0 - smoothstep(40.0, 160.0, rDist);
      float rA = rn3(vRockW * 0.6) * 0.6 + rn3(vRockW * 2.3) * 0.4;
      diffuseColor.rgb *= mix(1.0, 0.78 + 0.4 * rA, 0.3 + 0.7 * rk);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        float H = rockH(vRockW, rk) * (0.06 + 0.1 * rk);
        vec2 dH = vec2(dFdx(H), dFdy(H)) * (1.0 - smoothstep(120.0, 400.0, rDist));
        normal = rockPerturb(-vViewPosition, normal, dH * 8.0, faceDirection);
      }`);
}

export class SunsetCliffs {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.root = null;
    const n = vnoise2(mulberry32(2718));
    this.fbm = (x, y, o = 5) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); a *= 0.5; f *= 2.03; } return s; };
  }

  // the coastline: a headland pointing west, its tip near z = 0, with coves
  // and buttresses at several scales
  shoreX(z) {
    return -230 * Math.exp(-((z / 360) ** 2))
      + 70 * (this.fbm(z * 0.004 + 4, 1.3, 3) - 0.5)
      + 34 * (this.fbm(z * 0.016 + 9, 2.1, 3) - 0.5)
      + 12 * (this.fbm(z * 0.045, 5.5, 2) - 0.5)
      + 45 * this.cove(z);
  }

  // small coves where a stream has cut the cliff down to a pebble beach
  cove(z) { let v = 0; for (const [c, w] of [[-430, 34], [290, 28], [640, 40], [-760, 30]]) v += Math.exp(-(((z - c) / w) ** 2)); return Math.min(1, v); }

  // wave-cut rock shelf at the foot of the cliffs, just awash
  shelf(x, z) { return -1.05 + 1.1 * this.fbm(x * 0.06 + 2, z * 0.06, 3) ** 1.5; }

  // plateau height (before the cliff edge rounds it off)
  plateau(x, z, d) {
    const cv = this.cove(z) * (1 - ss(d, 0, 320));
    return (24 + 46 * this.fbm(z * 0.0028 + 1, x * 0.002, 4)
      + ss(d, 60, 1100) * 70 * this.fbm(x * 0.0012 + 7, z * 0.0012, 3)
      + 2.4 * this.fbm(x * 0.025, z * 0.025, 3) * ss(d, 14, 40)
      - 3.5 * (1 - ss(d, 10, 70))) * (1 - 0.92 * cv);
  }

  // profile across the edge: a sheer face broken by two ledges whose height
  // and depth wander along the coast
  profile(d, z, x) {
    const P = this.shelf(x, z);
    if (d < 0) return d > -16 ? P : P + (d + 16) * 0.7;
    const T = this.plateau(x, z, d);
    const w = (6 + 9 * this.fbm(z * 0.03 + 3, 0.7, 3)) * (1 + 7 * this.cove(z));
    const n1 = this.fbm(z * 0.02 + 11, 3.3, 2), n2 = this.fbm(z * 0.025 + 21, 8.1, 2);
    const a = 0.2 + 0.35 * n1, b = 0.15 + 0.3 * n2, c = Math.max(0.1, 1 - a - b);
    const f = a * ss(d, 0, w * 0.22) + b * ss(d, w * 0.36, w * 0.58) + c * ss(d, w * 0.7, w);
    return P + (T - P) * f;
  }

  height(x, z) { return this.profile(x - this.shoreX(z), z, x); }

  // sandstone strata: banded cream, ochre and rust, warped along the coast
  strata(y, x, z) {
    const w = y * 0.42 + this.fbm(x * 0.01, z * 0.01, 3) * 5;
    const b = this.fbm(w, 0.5, 3), k = 0.78 + 0.3 * this.fbm(y * 1.9 + x * 0.004, z * 0.004 + b * 3, 2);
    const pal = [[0.8, 0.64, 0.46], [0.66, 0.38, 0.18], [0.46, 0.21, 0.11], [0.42, 0.35, 0.28], [0.74, 0.55, 0.36]];
    const t = THREE.MathUtils.clamp(b * 2.2 - 0.6, 0, 0.999) * (pal.length - 1), i = Math.floor(t), f = t - i;
    const A = pal[i], B = pal[i + 1];
    return [(A[0] + (B[0] - A[0]) * f) * k, (A[1] + (B[1] - A[1]) * f) * k, (A[2] + (B[2] - A[2]) * f) * k];
  }

  build() {
    const app = this.app, L = app.lights;
    const root = new THREE.Group();
    root.name = 'sunsetCliffs';
    root.position.copy(CLIFF_C);
    const lit = (m, key, rock = false) => { m.onBeforeCompile = (sh) => { injectCityLights(sh, L); if (rock) rockDetail(sh); }; m.customProgramCacheKey = () => 'cliffs|' + key; return m; };

    // ---- terrain: a mesh that follows the shoreline, so the faces get a
    // quarter-metre of resolution across them and the plateau stays cheap
    const ds = [];
    for (const d of [-90, -60, -40, -28, -20]) ds.push(d);
    for (let d = -16; d < 0; d += 1) ds.push(d);
    for (let d = 0; d < 16; d += 0.25) ds.push(d);
    for (let d = 16; d < 60; d += 1.5) ds.push(d);
    for (let d = 60; d < 2400; d *= 1.09) ds.push(d);
    const zs = [];
    for (let z = -3200; z < -800; z += Math.max(8, (Math.abs(z) - 800) * 0.08)) zs.push(z);
    for (let z = -800; z <= 800; z += 1.6) zs.push(z);
    const zt = []; for (let z = 3200; z > 800; z -= Math.max(8, (z - 800) * 0.08)) zt.push(z);
    zs.push(...zt.reverse());
    const ND = ds.length, NZ = zs.length;
    const pos = new Float32Array(ND * NZ * 3), col = new Float32Array(ND * NZ * 3);
    for (let j = 0; j < NZ; j++) {
      const z = zs[j], sx = this.shoreX(z);
      for (let i = 0; i < ND; i++) {
        const d = ds[i];
        let x = sx + d;
        const y = this.profile(d, z, x);
        // strata grooves and notches cut into the faces
        if (d > 0 && d < 16) x += 0.35 * Math.sin(y * 2.7 + this.fbm(z * 0.05, y * 0.2, 2) * 5) + 1.4 * (this.fbm(z * 0.09, y * 0.04, 2) - 0.5);
        const k = (j * ND + i) * 3;
        pos[k] = x; pos[k + 1] = y; pos[k + 2] = z;
      }
    }
    const idx = [];
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < ND - 1; i++) { const a = j * ND + i, b = a + 1, c = a + ND, d = c + 1; idx.push(a, c, b, b, c, d); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    const nrm = tg.attributes.normal;
    for (let v = 0; v < ND * NZ; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2], ny = nrm.getY(v);
      const d = ds[v % ND];
      let c = this.strata(y, x, z);
      // dark wet rock and weed at the waterline, damp shelf
      // water stains running down the faces, darker under each ledge
      const streak = 0.72 + 0.28 * ss(this.fbm(z * 0.32 + 7, y * 0.015, 3), 0.25, 0.7);
      const steep = 1 - ss(ny, 0.5, 0.8);
      c = c.map((v0) => v0 * (1 - steep * (1 - streak)));
      const wet = ss(y, 2.2, -0.4);
      c = c.map((v0, i) => v0 + ([0.13, 0.12, 0.09][i] - v0) * wet);
      // grass on the flat tops: dry gold and green in patches, thinning to
      // bare earth at the lip
      const flat = ss(ny, 0.8, 0.93) * ss(y, 4, 9);
      if (flat > 0) {
        const g = this.fbm(x * 0.012 + 3, z * 0.012, 4), g2 = this.fbm(x * 0.07, z * 0.07, 2);
        const gr = [0.24 + 0.08 * g - 0.05 * g2, 0.21 + 0.04 * g, 0.08 + 0.02 * g2];
        const green = [0.1, 0.15, 0.05];
        const m = ss(g, 0.45, 0.65);
        let gc = gr.map((v0, i) => v0 + (green[i] - v0) * m);
        // a worn earth path along the edge
        const path = 1 - ss(Math.abs(d - 9 - 3 * Math.sin(z * 0.02)), 0.6, 1.6);
        gc = gc.map((v0, i) => v0 + ([0.36, 0.28, 0.2][i] - v0) * path * 0.85);
        const lip = ss(d, 1, 6);
        c = c.map((v0, i) => v0 + (gc[i] - v0) * flat * lip);
      }
      col.set(c, v * 3);
    }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const terrain = new THREE.Mesh(tg, lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 }), 'terrain', true));
    terrain.receiveShadow = true; terrain.castShadow = true; terrain.name = 'cliffTerrain';
    terrain.frustumCulled = false;
    root.add(terrain);

    // ---- sea stacks offshore: banded columns with notched waists, a cap of
    // grass on the tallest
    const rand = mulberry32(51);
    const stacks = [];
    this.stackSpots = [];
    const spots = [[-95, 70, 1.0], [-170, -120, 0.8], [-300, 20, 1.2], [-130, 260, 0.7], [-420, -240, 0.9], [-250, 330, 0.6], [-60, -330, 0.5], [-55, 170, 0.45]];
    for (const [ox, z, sc] of spots) {
      const x = this.shoreX(z) + ox, r = (9 + rand() * 9) * sc + 4, h = (28 + rand() * 30) * sc + 8;
      this.stackSpots.push([x, z, r]);
      const g = new THREE.CylinderGeometry(1, 1, h + 12, 36, Math.ceil(h * 1.2)).translate(0, h / 2 - 6, 0);
      const p = g.attributes.position;
      const seed = rand() * 100, lean = (rand() - 0.5) * 0.25, tilt = (rand() - 0.5) * 0.35, ta = rand() * 6.28;
      for (let i = 0; i < p.count; i++) {
        const px = p.getX(i), pz = p.getZ(i), a = Math.atan2(pz, px);
        let py = p.getY(i);
        const top = py > h - 0.2;
        const yt = THREE.MathUtils.clamp(py / h, 0, 1);
        // radius: wide foot, a waist cut by the sea, uneven shoulders
        const rad = Math.hypot(px, pz);
        let rr = r * (1.2 - 0.5 * yt + 0.3 * (this.fbm(yt * 4 + seed, 0.3, 3) - 0.5) - 0.25 * ss(py, 5, 0.5) * ss(py, -2, 0.5));
        rr *= 0.62 + 0.76 * this.fbm(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6 + py * 0.05, 3);
        rr *= 1 + 0.08 * Math.sin(py * 0.45 + seed) * this.fbm(a + seed, py * 0.1, 2);   // bedding ledges
        if (top) {
          // a rough domed crown, broken and tilted
          py += r * (0.45 * (1 - rad * rad) + tilt * Math.cos(a - ta) * rad) + 2.5 * (this.fbm(px * 2.5 + seed, pz * 2.5, 2) - 0.4);
        }
        p.setXYZ(i, px * rr + py * lean, py, pz * rr);
        void rad;
      }
      g.computeVertexNormals();
      const c = new Float32Array(p.count * 3), gn = g.attributes.normal;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        let cc = this.strata(y + seed, x + seed, z);
        const wet = ss(y, 2.4, -0.4);
        cc = cc.map((v0, k) => v0 + ([0.13, 0.12, 0.09][k] - v0) * wet);
        const topm = ss(gn.getY(i), 0.7, 0.92) * ss(y, h - 2, h);
        cc = cc.map((v0, k) => v0 + ([0.36, 0.36, 0.15][k] - v0) * topm);
        c.set(cc, i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.translate(x, 0, z);
      stacks.push(g.index ? g.toNonIndexed() : g);
    }

    // ---- boulders: talus at the foot of the faces and around the stacks
    const rock = new THREE.IcosahedronGeometry(1, 2);
    const rocks = [];
    const addRock = (x, z, s) => {
      const g = rock.clone(), p = g.attributes.position, seed = rand() * 50;
      for (let i = 0; i < p.count; i++) {
        const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
        v.multiplyScalar(0.75 + 0.5 * this.fbm(v.x * 1.3 + seed, v.y * 1.3 + v.z, 2));
        v.y *= 0.6;
        p.setXYZ(i, v.x, v.y, v.z);
      }
      g.scale(s * (0.8 + rand() * 0.5), s, s * (0.8 + rand() * 0.5)).rotateY(rand() * 6.28);
      g.computeVertexNormals();
      const y = Math.max(this.height(x, z), -1.2);
      g.translate(x, y + s * 0.15, z);
      const c = new Float32Array(g.attributes.position.count * 3);
      for (let i = 0; i < g.attributes.position.count; i++) {
        const yy = g.attributes.position.getY(i);
        let cc = this.strata(yy + seed * 3, x, z);
        cc = cc.map((v0, k) => v0 + ([0.12, 0.11, 0.085][k] - v0) * ss(yy, 1.8, -0.3));
        c.set(cc, i * 3);
      }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      g.deleteAttribute('uv');
      rocks.push(g.index ? g.toNonIndexed() : g);
    };
    for (let i = 0; i < 520; i++) {
      const z = (rand() * 2 - 1) ** 3 * 900, d = -14 + rand() ** 0.7 * 15;
      addRock(this.shoreX(z) + d, z, 0.6 + rand() ** 2 * 3.5);
    }
    for (const [x, z, r] of this.stackSpots) for (let i = 0; i < 14; i++) {
      const a = rand() * 6.28, rr = r * (1.1 + rand() * 0.9);
      addRock(x + Math.cos(a) * rr, z + Math.sin(a) * rr, 0.8 + rand() * 2.4);
    }
    const stackMesh = new THREE.Mesh(mergeGeometries([...stacks, ...rocks].map((g) => { if (g.attributes.uv) g.deleteAttribute('uv'); return g; })), lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 'stacks', true));
    stackMesh.castShadow = true; stackMesh.receiveShadow = true; stackMesh.name = 'seaStacks';
    root.add(stackMesh);

    // ---- surf: foam lines rolling in onto the shelf and wrapping the stacks
    root.add(this.buildSurf(zs));

    // ---- the lighthouse on the point
    const tipZ = 20, tipX = this.shoreX(tipZ) + 30, tipY = this.height(tipX, tipZ);
    this.tipX = tipX; this.tipZ = tipZ;
    this.lighthouse = this.buildLighthouse(tipX, tipY, tipZ, lit);
    root.add(this.lighthouse.group);

    // ---- cliff-top path: timber rail posts and benches facing the sunset
    const rail = [], benches = [];
    this.lamps = [{ x: CLIFF_C.x + tipX, y: tipY + 19, z: CLIFF_C.z + tipZ, color: [1.0, 0.78, 0.45], intensity: -26 }];
    for (let z = -640; z <= 640; z += 2.5) {
      const x = this.shoreX(z) + 6.5 + 2 * Math.sin(z * 0.02);
      const y = this.height(x, z);
      if (y < 8 || Math.abs(z - tipZ) < 22) continue;
      rail.push(new THREE.BoxGeometry(0.12, 1.05, 0.12).translate(x, y + 0.5, z));
      const x2 = this.shoreX(z + 2.5) + 6.5 + 2 * Math.sin((z + 2.5) * 0.02), y2 = this.height(x2, z + 2.5);
      if (y2 >= 8) for (const hh of [0.95, 0.55]) {
        const a = new THREE.Vector3(x, y + hh, z), b = new THREE.Vector3(x2, y2 + hh, z + 2.5);
        const len = a.distanceTo(b), m = new THREE.BoxGeometry(0.06, 0.07, len);
        m.lookAt(new THREE.Vector3().subVectors(b, a)); m.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
        rail.push(m);
      }
      if (Math.abs(z % 100) < 0.1 && Math.abs(z) > 40) {
        const bx = x + 3;
        const seat = new THREE.BoxGeometry(0.5, 0.08, 1.8).translate(bx, y + 0.46, z);
        const back = new THREE.BoxGeometry(0.08, 0.5, 1.8).translate(bx + 0.24, y + 0.75, z);
        const legs = [-0.7, 0.7].map((o) => new THREE.BoxGeometry(0.45, 0.44, 0.08).translate(bx, y + 0.22, z + o));
        benches.push(seat, back, ...legs);
        this.lamps.push({ x: CLIFF_C.x + bx + 1.2, y: y + 2.6, z: CLIFF_C.z + z, color: [1.0, 0.7, 0.4], intensity: -6 });
      }
    }
    const wood = lit(new THREE.MeshStandardMaterial({ color: 0x4a3626, roughness: 0.85 }), 'wood');
    const railMesh = new THREE.Mesh(mergeGeometries([...rail, ...benches].map((g) => { g.deleteAttribute('uv'); return g; })), wood);
    railMesh.castShadow = true; railMesh.receiveShadow = true; railMesh.name = 'cliffRail';
    root.add(railMesh);

    root.updateMatrixWorld(true);
    this.root = root;
    this.dressVegetation(root);
    root.add(this.buildGrass());
  }

  // foam that runs in over the shelf to the foot of the cliffs, and rings
  // each stack; drawn as a thin transparent skin just above the sea
  buildSurf(zs) {
    const geos = [];
    const DS = [-46, -36, -28, -22, -17, -13, -10, -7, -5, -3, -1.5, 0, 1.5];
    const NZ = zs.length, pos = [], dd = [], idx = [];
    for (let j = 0; j < NZ; j++) for (const d of DS) {
      const z = zs[j], x = this.shoreX(z) + d;
      pos.push(x, -0.42, z); dd.push(-d);
    }
    const N = DS.length;
    for (let j = 0; j < NZ - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aD', new THREE.Float32BufferAttribute(dd, 1));
    g.setIndex(idx);
    geos.push(g);
    for (const [x, z, r] of this.stackSpots) {
      const ring = new THREE.RingGeometry(r * 0.9, r + 26, 64, 8).rotateX(-Math.PI / 2);
      const p = ring.attributes.position, a = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) a[i] = Math.hypot(p.getX(i), p.getZ(i)) - r;
      ring.translate(x, -0.42, z);
      ring.setAttribute('aD', new THREE.BufferAttribute(a, 1));
      ring.deleteAttribute('uv'); ring.deleteAttribute('normal');
      geos.push(ring.index ? ring.toNonIndexed() : ring);
    }
    const merged = mergeGeometries(geos.map((x) => (x.index ? x.toNonIndexed() : x)));
    this.surfU = { uTime: { value: 0 }, uRough: { value: 0 }, uLit: { value: new THREE.Color(1, 0.9, 0.8) } };
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: Object.assign(THREE.UniformsUtils.merge([THREE.UniformsLib.fog, this.surfU]), fogShared),
      vertexShader: `
        attribute float aD; varying float vD; varying vec3 vW;
        #include <fog_pars_vertex>
        void main(){ vD = aD; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
          vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float uTime, uRough; uniform vec3 uLit; varying float vD; varying vec3 vW;
        #include <fog_pars_fragment>
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+1.0), f.x), f.y); }
        void main(){
          float d = max(vD, 0.0);
          float br = n(vW.xz * 0.05) * 6.0;
          // swells arriving every few seconds, breaking as they reach the rock
          float wave = sin(d * 0.32 + uTime * 1.25 + br);
          float line = smoothstep(0.82, 0.98, wave) * smoothstep(42.0, 6.0, d);
          float wash = smoothstep(7.0, 0.0, d) * (0.3 + 0.3 * sin(uTime * 0.9 + br));
          float lace = n(vW.xz * 0.9 + vec2(uTime * 0.25, 0.0)) * 0.6 + n(vW.xz * 2.7 - uTime * 0.2) * 0.4;
          float a = (line * 0.85 + wash * 0.75) * smoothstep(0.35, 0.75, lace);
          a *= smoothstep(-1.5, 1.0, vD) * (1.0 + 1.4 * uRough);
          gl_FragColor = vec4(uLit, clamp(a, 0.0, 0.9));
          #include <fog_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(merged, m);
    mesh.name = 'cliffSurf'; mesh.frustumCulled = false; mesh.renderOrder = 2;
    return mesh;
  }

  buildLighthouse(x, y, z, lit) {
    const g = new THREE.Group();
    g.position.set(x, y - 0.3, z);
    const prof = [[3.4, 0], [3.3, 0.6], [2.6, 15], [2.35, 16.2], [2.35, 16.6]].map(([r, h]) => new THREE.Vector2(r, h));
    const tower = new THREE.LatheGeometry(prof, 40);
    const tp = tower.attributes.position, tc = new Float32Array(tp.count * 3);
    for (let i = 0; i < tp.count; i++) {
      const h = tp.getY(i), red = h > 9.5 && h < 12.5;               // a single red band
      tc.set(red ? [0.6, 0.1, 0.08] : [0.9, 0.88, 0.84], i * 3);
    }
    tower.setAttribute('color', new THREE.BufferAttribute(tc, 3));
    const white = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), 'lighthouse');
    const t = new THREE.Mesh(tower, white); t.castShadow = true; t.receiveShadow = true; g.add(t);
    const dark = lit(new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.45, metalness: 0.6 }), 'lhmetal');
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 3.4, 0.35, 40).translate(0, 16.7, 0), dark); g.add(gallery);
    const railG = new THREE.Mesh(new THREE.TorusGeometry(3.3, 0.05, 6, 48).rotateX(Math.PI / 2).translate(0, 17.8, 0), dark); g.add(railG);
    // lantern room: glowing glass under a dark dome
    this.lampMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.85, 0.6) });
    g.add(new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 2.6, 24).translate(0, 18.2, 0), this.lampMat));
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1.9, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 19.5, 0), dark));
    // the turning beam: two soft cones of light
    const beamMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uI: { value: 0 } },
      vertexShader: `varying float vT; varying vec3 vN; varying vec3 vV;
        void main(){ vT = uv.y; vec4 w = modelMatrix * vec4(position, 1.0);
          vN = normalize(mat3(modelMatrix) * normal); vV = normalize(cameraPosition - w.xyz);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      // bright at the lamp, gone by the far end; soft at the silhouette so
      // it reads as light in air rather than a solid cone
      fragmentShader: `uniform float uI; varying float vT; varying vec3 vN; varying vec3 vV;
        void main(){ float along = pow(vT, 3.0); float edge = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
          gl_FragColor = vec4(vec3(1.0, 0.86, 0.62) * along * edge * 0.18 * uI, 1.0); }`,
    });
    this.beamMat = beamMat;
    const beam = new THREE.Group();
    beam.position.set(0, 18.2, 0);
    for (const s of [1, -1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(16, 420, 32, 1, true).rotateZ(s * Math.PI / 2).translate(s * 210, 0, 0), beamMat);
      cone.frustumCulled = false;
      beam.add(cone);
    }
    g.add(beam);
    this.beam = beam;
    return { group: g };
  }

  // scanned coastal shrubs, grass and ferns on the cliff top (Poly Haven,
  // CC0). Each model file holds several variants side by side: every variant
  // is re-centred and gets its own share of the spots, kept within a
  // triangle budget so the whole headland stays cheap.
  async dressVegetation(root) {
    const lib = this.app.assets, L = this.app.lights;
    const put = async (name, spots, triBudget, scale, minD, maxD, pick = () => true) => {
      let gltf;
      try { gltf = await lib.model(name); } catch { return; }
      gltf.scene.updateMatrixWorld(true);
      const vars = [];
      gltf.scene.traverse((o) => {
        if (!o.isMesh || !pick(o.name)) return;
        const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
        g.computeBoundingBox();
        const c = g.boundingBox.getCenter(new THREE.Vector3());
        g.translate(-c.x, -g.boundingBox.min.y, -c.z);
        vars.push({ g, m: o.material, tris: (g.index ? g.index.count : g.attributes.position.count) / 3 });
      });
      if (!vars.length) return;
      const mat = vars[0].m;
      if (mat.transparent || mat.alphaTest > 0) { mat.alphaTest = Math.max(mat.alphaTest, 0.45); mat.transparent = false; mat.side = THREE.DoubleSide; }
      cityLitPatch(mat, L, 'cliff' + name, 0.2);
      const meanTris = vars.reduce((t, v) => t + v.tris, 0) / vars.length;
      const n = Math.min(spots, Math.floor(triBudget / meanTris));
      const rand = mulberry32(name.length * 97 + 5);
      const per = vars.map(() => []);
      for (let k = 0; k < n * 6 && per.reduce((t, l) => t + l.length, 0) < n; k++) {
        // denser toward the point, where the views are
        const z = (rand() * 2 - 1) * 520, d = minD + rand() ** 1.6 * (maxD - minD), x = this.shoreX(z) + d;
        const y = this.height(x, z);
        if (y < 8) continue;
        const e = 0.6, gx = (this.height(x + e, z) - y) / e, gz = (this.height(x, z + e) - y) / e;
        if (Math.hypot(gx, gz) > 0.45 || Math.abs(d - 9 - 3 * Math.sin(z * 0.02)) < 1.8 || d < 8) continue; // not on the faces or the path
        per[Math.floor(rand() * vars.length)].push(new THREE.Matrix4().compose(new THREE.Vector3(x, y - 0.06, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * 6.28, 0)), new THREE.Vector3().setScalar(scale * (0.7 + rand() * 0.6))));
      }
      vars.forEach((v, i) => {
        if (!per[i].length) return;
        const im = new THREE.InstancedMesh(v.g, mat, per[i].length);
        per[i].forEach((m, j) => im.setMatrixAt(j, m));
        im.computeBoundingSphere();
        im.receiveShadow = true; im.castShadow = name === 'shrub_02';
        im.name = name;
        root.add(im);
      });
    };
    await Promise.all([
      put('shrub_02', 160, 600000, 0.9, 16, 300),
      put('fern_02', 160, 200000, 1.4, 25, 220),
    ]);
  }

  // meadow grass that follows the viewer: a fixed field of tufts wrapped
  // around the camera (toroidally, so tufts never pop), standing on a baked
  // map of the cliff top that also says where grass may grow and its tint.
  buildGrass() {
    const rand = mulberry32(808);
    // --- bake height / growth mask / tint over the walkable top
    const X0 = -340, Z0 = -640, NX = 400, NZ = 680, CELL = 2;
    this.gmap = { X0, Z0, NX, NZ, CELL };
    const data = new Float32Array(NX * NZ * 4);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) {
      const x = X0 + i * CELL, z = Z0 + j * CELL, sx = this.shoreX(z), d = x - sx;
      const y = this.height(x, z);
      let m = 0;
      if (y > 8 && d > 7.2) {
        const e = 1, sl = Math.hypot(this.height(x + e, z) - y, this.height(x, z + e) - y) / e;
        m = 1 - ss(sl, 0.25, 0.5);
        m *= ss(Math.abs(d - 9 - 3 * Math.sin(z * 0.02)), 0.7, 1.5);                 // the path
        m *= 0.35 + 0.65 * ss(this.fbm(x * 0.05 + 40, z * 0.05, 2), 0.28, 0.55);      // clumps and bare patches
        m *= ss(Math.hypot(x - this.tipX, z - this.tipZ), 5, 9);                       // the lighthouse yard
      }
      const k = (j * NX + i) * 4;
      data[k] = y; data[k + 1] = m; data[k + 2] = ss(this.fbm(x * 0.012 + 3, z * 0.012, 4), 0.45, 0.65); data[k + 3] = this.fbm(x * 0.09, z * 0.09, 2);
    }
    const tex = new THREE.DataTexture(data, NX, NZ, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;

    // --- one tuft: a dozen tapered blades leaning out from the centre
    const pos = [], col = [];
    const BL = 14;
    for (let b = 0; b < BL; b++) {
      const a = (b / BL) * 6.28 + rand() * 0.7, r = rand() * 0.14, hgt = 0.25 + rand() * 0.45, w = 0.012 + rand() * 0.014;
      const lean = 0.2 + rand() * 0.35, bx = Math.cos(a) * r, bz = Math.sin(a) * r, ta = a + 1.57;
      const tx = Math.cos(ta) * w, tz = Math.sin(ta) * w, ox = Math.cos(a) * lean * hgt, oz = Math.sin(a) * lean * hgt;
      pos.push(bx - tx, 0, bz - tz, bx + tx, 0, bz + tz, bx + ox, hgt, bz + oz);
      col.push(0.78, 0.78, 0.78, 0.78, 0.78, 0.78, 1.12, 1.12, 1.12);
    }
    const N = 70000, R = 38;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    const off = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { off[i * 3] = (rand() * 2 - 1) * R; off[i * 3 + 1] = (rand() * 2 - 1) * R; off[i * 3 + 2] = rand(); }
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3));
    g.instanceCount = N;

    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.grassU = { uSunDirG: { value: new THREE.Vector3(-1, 0.1, 0.5) }, uSunColG: { value: new THREE.Color(1, 0.7, 0.4) }, uTime: { value: 0 }, uCamL: { value: new THREE.Vector3() }, tGrass: { value: tex }, uGMap: { value: new THREE.Vector4(X0, Z0, CELL, R) } };
    const L = this.app.lights;
    mat.onBeforeCompile = (sh) => {
      injectCityLights(sh, L);
      Object.assign(sh.uniforms, this.grassU);
      sh.vertexShader = `uniform float uTime; uniform vec3 uCamL; uniform sampler2D tGrass; uniform vec4 uGMap;
        attribute vec3 aOff; varying vec3 vTint;
        vec4 gmap(vec2 p) {
          vec2 t = (p - uGMap.xy) / uGMap.z; ivec2 sz = textureSize(tGrass, 0);
          vec2 f = fract(t); ivec2 i = ivec2(floor(t));
          if (i.x < 0 || i.y < 0 || i.x >= sz.x - 1 || i.y >= sz.y - 1) return vec4(0.0);
          vec4 a = texelFetch(tGrass, i, 0), b = texelFetch(tGrass, i + ivec2(1, 0), 0);
          vec4 c = texelFetch(tGrass, i + ivec2(0, 1), 0), d = texelFetch(tGrass, i + ivec2(1, 1), 0);
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }
        ` + sh.vertexShader
        .replace('#include <begin_vertex>', `
          float RR = uGMap.w;
          vec2 wp = uCamL.xz + mod(aOff.xy - uCamL.xz + RR, 2.0 * RR) - RR;
          vec4 gm = gmap(wp);
          float fade = 1.0 - smoothstep(RR * 0.6, RR, length(wp - uCamL.xz));
          float dC = length(wp - uCamL.xz);
          // beyond ~12 m keep fewer, fuller tufts (thin far blades alias into dark noise)
          float keep = mix(1.0, 0.45, smoothstep(10.0, 30.0, dC));
          float hs = step(aOff.z, gm.y * keep) * fade * (0.55 + 0.45 * gm.w);
          float ang = aOff.z * 40.0;
          vec3 transformed = vec3(cos(ang) * position.x - sin(ang) * position.z, position.y * hs * (0.75 + 0.35 * fract(aOff.z * 13.7)), sin(ang) * position.x + cos(ang) * position.z) * (hs > 0.0 ? 1.0 : 0.0);
          transformed.xz *= 1.0 + 1.6 * smoothstep(8.0, 34.0, dC); // far tufts fuller, blades never sub-pixel
          float sway = sin(uTime * 1.6 + wp.x * 0.13 + wp.y * 0.06) * 0.6 + sin(uTime * 2.9 + wp.y * 0.37) * 0.25;
          transformed.x -= sway * 0.35 * transformed.y * transformed.y;
          transformed.z += sway * 0.15 * transformed.y * transformed.y;
          transformed += vec3(wp.x, gm.x - 0.04, wp.y);
          // dry gold to green, from the same patches as the ground
          vTint = mix(vec3(0.62, 0.5, 0.2), vec3(0.24, 0.34, 0.1), gm.z) * (0.8 + 0.4 * fract(aOff.z * 7.3));
          vColor *= vTint;`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n          objectNormal = vec3(0.0, 1.0, 0.0);');
      // sunlight through the blades when looking toward a low sun
      sh.uniforms.uSunDirG = this.grassU.uSunDirG; sh.uniforms.uSunColG = this.grassU.uSunColG;
      sh.fragmentShader = 'uniform vec3 uSunDirG; uniform vec3 uSunColG;\n' + sh.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n          vec3 gN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));\n          // mostly the ground normal (a flipped back face rendered black), with a\n          // little of the facing of each blade so the meadow keeps its relief\n          normal = normalize(normalize(vNormal) * 0.78 + gN * 0.22);').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 Vw = normalize(cameraPosition - vWorldPosG);
          float bl = pow(max(dot(-Vw, normalize(uSunDirG)), 0.0), 6.0);
          reflectedLight.directDiffuse += diffuseColor.rgb * uSunColG * bl * 0.9;
        }`).replace('void main() {', 'varying vec3 vWorldPosG;\nvoid main() {');
      sh.vertexShader = sh.vertexShader.replace('void main() {', 'varying vec3 vWorldPosG;\nvoid main() {').replace('#include <project_vertex>', '#include <project_vertex>\n          vWorldPosG = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    };
    mat.customProgramCacheKey = () => 'cliffs|grassfield';
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false; mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = 'cliffGrass';
    // sub-pixel blades turn screen-space AO into black speckle: the meadow is
    // grounded by its own darker base instead
    mesh.userData.noAO = true;
    this.grass = mesh;
    return mesh;
  }

  // a point in the meadow behind the lighthouse, on the line to the setting
  // sun, so the tower stands in silhouette against the glow
  stageBehindLight(dist, side, pitch) {
    if (!this.root) this.build();
    // the evening sun sits to the south-west (azimuth from the environment)
    const x = this.tipX + 0.713 * dist + 0.701 * side, z = this.tipZ - 0.701 * dist + 0.713 * side;
    const yaw = Math.atan2(this.tipX - x, this.tipZ - z) + 0.08;
    return { x: CLIFF_C.x + x, z: CLIFF_C.z + z, y: this.height(x, z), yaw, pitch };
  }

  // a standing point on the cliff top, `inland` metres back from the edge
  stagePoint(z, inland, yaw, pitch) {
    if (!this.root) this.build();
    const x = this.shoreX(z) + inland;
    // yaw === 'lighthouse': face the lighthouse, turned a little out to sea
    if (yaw === 'lighthouse') yaw = Math.atan2(this.tipX - x, this.tipZ - z) - 0.25 * Math.sign(this.tipZ - z);
    return { x: CLIFF_C.x + x, z: CLIFF_C.z + z, y: this.height(x, z), yaw, pitch };
  }

  // ------------------------------------------------------------ enter / exit
  enter() {
    if (this.active) return;
    const app = this.app;
    if (!this.root) this.build();
    // keep sky, weather and the open ocean; hide everything of the city
    const keep = new Set(['sky', 'weather', 'fireworks', 'snowfall', 'lightning', 'oceanNear', 'skyDecor']);
    this.hidden = [];
    for (const c of app.scene.children) {
      if (c === this.root || c.isLight || c.type === 'Object3D' || keep.has(c.name) || app.isPlayerObject?.(c)) continue;
      if (c.name === 'streets') { for (const s of c.children) if (s.name !== 'sea') this.hidden.push(s); continue; }
      this.hidden.push(c);
    }
    app.scene.add(this.root);
    const Lay = app.layout, self = this;
    this.saved = Object.fromEntries(['groundY', 'resolve', 'heightAt', 'segmentBlocked', 'locationName', 'bounds'].map((k) => [k, { own: Object.prototype.hasOwnProperty.call(Lay, k), v: Lay[k] }]));
    Lay.groundY = (x, z) => Math.max(-0.4, self.height(x - CLIFF_C.x, z - CLIFF_C.z));
    Lay.heightAt = (x, z) => Lay.groundY(x, z);
    // the sea is the edge of the walkable world
    Lay.resolve = (p) => { if (self.height(p.x - CLIFF_C.x, p.z - CLIFF_C.z) < -0.3) { const lx = p.x - CLIFF_C.x, lz = p.z - CLIFF_C.z; p.x = CLIFF_C.x + self.shoreX(lz) + 0.5; void lx; } return p; };
    Lay.segmentBlocked = (a, b) => { const steps = Math.ceil(a.distanceTo(b) / 3); for (let s = 1; s <= steps; s++) { const t = s / steps; if (Lay.groundY(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > a.y + (b.y - a.y) * t - 0.3) return t; } return 1; };
    Lay.locationName = () => ({ district: 'Sunset Cliffs', street: 'Lighthouse Point' });
    Lay.bounds = { x0: CLIFF_C.x - 700, x1: CLIFF_C.x + 1400, z0: CLIFF_C.z - 1200, z1: CLIFF_C.z + 1200 };
    this.savedLamps = app.lampSources;
    app.lampSources = this.lamps;
    app.extraReflHide = [this.grass].filter(Boolean);
    app.env.airClarity = 0.62; // open-ocean air: a tighter sun glow
    this.active = true;
  }

  exit() {
    if (!this.active) return;
    const app = this.app;
    app.scene.remove(this.root);
    for (const c of this.hidden) c.visible = true;
    this.hidden = [];
    for (const [k, { own, v }] of Object.entries(this.saved)) { if (own) app.layout[k] = v; else delete app.layout[k]; }
    if (this.savedLamps) app.lampSources = this.savedLamps;
    app.extraReflHide = null;
    app.env.airClarity = 1;
    this.active = false;
    const sp = app.game?.views?.find((v) => v.id === 'coraline')?.pos;
    if (sp) app.hero.place(sp.x, sp.z, 0);
    app.heroCam?.reset?.(app.hero);
  }

  enforce(dt = 0) {
    if (!this.active) return;
    for (const c of this.hidden) if (!this.app.isPlayerObject?.(c)) c.visible = false;
    // the lamp and beam come on as the light goes
    // the keeper lights it at dusk, or whenever a storm comes in
    const on = THREE.MathUtils.clamp(Math.max(this.app.atmo?.lightsOn ?? 0, (this.app.env.w?.storm ?? 0) * 0.9), 0, 1);
    this.lampMat.color.setRGB(1.0 + 3.5 * on, 0.85 + 2.6 * on, 0.6 + 1.6 * on);
    this.beamMat.uniforms.uI.value = on;
    this.beam.rotation.y += dt * 0.55;
    const A = this.app.atmo;
    if (this.surfU) {
      this.surfU.uTime.value = this.app.time;
      this.surfU.uRough.value = Math.min(1, (this.app.env.w?.storm ?? 0) + (this.app.env.w?.rain ?? 0) * 0.4);
      if (this.grassU) { this.grassU.uTime.value = this.app.time; this.grassU.uCamL.value.copy(this.app.camera.position).sub(CLIFF_C); if (A?.sunDir) this.grassU.uSunDirG.value.set(...A.sunDir); if (A?.sunLight) this.grassU.uSunColG.value.setRGB(...A.sunLight); }
      if (A?.sunLight && A?.hemiSky) this.surfU.uLit.value.setRGB(0.9 * A.hemiSky[0] + 0.55 * A.sunLight[0], 0.9 * A.hemiSky[1] + 0.55 * A.sunLight[1], 0.9 * A.hemiSky[2] + 0.55 * A.sunLight[2]);
    }
    // clean sea air: thin haze, so the headlands down the coast still read
    const f = this.app.scene.fog;
    if (f?.isFogExp2) f.density = Math.min(f.density, 0.00045);
  }
}
