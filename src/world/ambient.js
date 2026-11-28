import * as THREE from 'three';
import { Builder, lin, rectPoly } from './builder.js';
import { mulberry32 } from '../core/util.js';
import { HERO_TOWER, SEA_LEVEL } from './layout.js';
import { worldUniforms } from '../render/materials.js';

// Life beyond the street: a news helicopter with a searchlight, aircraft on
// approach, boats on the bay, a cable-stayed bridge with traffic, and the
// distant skyline that wraps the horizon.

export const BRIDGE = { z: 820, x0: 470, x1: 3600, y: 16, pylons: [1250, 2150] };

export function buildDistantSkyline(facadeMat, roofMat) {
  const rand = mulberry32(6060);
  const f = new Builder({ aFacA: 4, aFacB: 4, aTint: 3 });
  const r = new Builder({ color: 3 });
  const tints = ['#8c8a86', '#9d5c42', '#c9b08e', '#3a4a58', '#7a7f85', '#b5b0a6', '#d6d2c8'];
  const addBox = (x, z, w, d, h, style) => {
    const poly = rectPoly(x - w / 2, z - d / 2, x + w / 2, z + d / 2);
    const tint = lin(rand.pick(tints));
    for (let i = 0; i < 4; i++) {
      const A = poly[i], B = poly[(i + 1) % 4];
      const dx = B[0] - A[0], dz = B[1] - A[1];
      const L = Math.hypot(dx, dz);
      const sp = L / Math.max(1, Math.round(L / 3.2));
      f.quad([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], h, B[1]], [A[0], h, A[1]], [-dz / L, 0, dx / L], [0, 0, L, 0, L, h, 0, h],
        { aFacA: [style, 3.4, sp, rand() * 50], aFacB: [0, h, 0.42, style === 0 ? 1 : 0.55], aTint: tint });
    }
    r.quad([poly[0][0], h, poly[0][1]], [poly[1][0], h, poly[1][1]], [poly[2][0], h, poly[2][1]], [poly[3][0], h, poly[3][1]], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], { color: lin('#2a2a2a') });
  };
  // ring of suburbs and secondary centres beyond the core
  for (let k = 0; k < 900; k++) {
    const a = rand() * Math.PI * 2;
    const rr = 760 + Math.pow(rand(), 0.8) * 2200;
    const x = Math.cos(a) * rr - 150, z = Math.sin(a) * rr;
    if (x > 380) continue; // sea
    const cluster = Math.exp(-Math.pow((Math.atan2(z, x) - 2.4) * 2.0, 2)) + Math.exp(-Math.pow((Math.atan2(z, x) + 2.2) * 2.5, 2));
    const h = 12 + Math.pow(rand(), 2.2) * (60 + cluster * 160);
    addBox(x, z, 20 + rand() * 40, 20 + rand() * 40, h, h > 70 && rand() < 0.5 ? 0 : rand() < 0.5 ? 2 : 3);
  }
  // across the bay: a low barrier island with resort towers
  for (let k = 0; k < 80; k++) {
    const z = -1800 + rand() * 3600;
    addBox(4300 + rand() * 300, z, 25 + rand() * 30, 25 + rand() * 30, 15 + Math.pow(rand(), 2) * 90, rand() < 0.5 ? 4 : 3);
  }
  const g = new THREE.Group();
  const fm = new THREE.Mesh(f.geometry(), facadeMat);
  const rm = new THREE.Mesh(r.geometry(), roofMat);
  g.add(fm, rm);
  g.name = 'distantSkyline';
  return g;
}

export class Ambient {
  constructor(mats, glowsStatic, layout) {
    this.group = new THREE.Group();
    this.group.name = 'ambient';
    this.rand = mulberry32(1212);
    this.mats = mats;
    this.layout = layout;
    this.buildHelicopter();
    this.buildBridge(glowsStatic);
    this.buildBoats();
    this.planes = [];
    for (let k = 0; k < 3; k++) this.planes.push({ phase: k / 3, alt: 380 + k * 140, speed: 0.012 + k * 0.003, lane: k });
    this.dynLights = [];
    this.searchTarget = new THREE.Vector3();
    this.searchLight = { pos: new THREE.Vector3(), dir: new THREE.Vector3(), color: [1.0, 0.98, 0.92], cos: 0.975, intensity: 0, priority: 3 };
  }

  buildHelicopter() {
    const b = new Builder({ color: 3 });
    const body = lin('#1d2733'), stripe = lin('#d8dde2');
    b.box(0, 0, 0, 1.8, 1.7, 4.2, { color: body });
    b.box(0, 0.15, 2.2, 1.6, 1.3, 0.8, { color: lin('#0a0f14') });
    b.beam([0, 0.2, -2.0], [0, 0.6, -8.2], 0.42, 0.42, { color: body });
    b.box(0, 1.1, -8.0, 0.12, 1.6, 0.8, { color: stripe });
    b.box(0, 0.95, 0, 0.6, 0.35, 1.2, { color: body });
    for (const s of [-1, 1]) b.beam([s * 0.9, -1.25, -1.4], [s * 0.9, -1.25, 1.8], 0.1, 0.1, { color: stripe });
    this.heli = new THREE.Group();
    this.heli.add(new THREE.Mesh(b.geometry(), this.mats.metalProps));
    const rotor = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32), new THREE.MeshBasicMaterial({ color: 0x0b0d10, transparent: true, opacity: 0.25, depthWrite: false, side: THREE.DoubleSide }));
    rotor.rotation.x = -Math.PI / 2;
    rotor.position.y = 1.2;
    this.heli.add(rotor);
    // volumetric searchlight cone (unit length, scaled per frame)
    const cone = new THREE.CylinderGeometry(0.35, 1, 1, 32, 1, true);
    cone.translate(0, -0.5, 0);
    this.coneMat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime, uLen: { value: 100 }, uRain: worldUniforms.uRain, uAlpha: { value: 1 } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      vertexShader: `varying vec3 vN; varying vec3 vV; varying float vT; varying vec3 vW;
        void main(){ vT = -position.y; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform float uTime; uniform float uLen; uniform float uRain; uniform float uAlpha; varying vec3 vN; varying vec3 vV; varying float vT; varying vec3 vW;
        float h(vec3 p){ return fract(sin(dot(p, vec3(12.9898,78.233,37.719)))*43758.5453); }
        void main(){
          float edge = pow(abs(dot(normalize(vN), normalize(vV))), 1.6);
          float along = (1.0 - vT) * smoothstep(0.0, 0.05, vT);
          float streak = 1.0 - smoothstep(220.0, 520.0, length(cameraPosition - vW)); // no banding at long range
          float a = edge * along * 0.06 * (0.5 + 0.5 * uRain) * streak * uAlpha;
          gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * a, 1.0);
        }`,
    });
    this.cone = new THREE.Mesh(cone, this.coneMat);
    this.cone.frustumCulled = false;
    this.group.add(this.heli, this.cone);
  }

  buildBridge(glows) {
    const b = new Builder({ color: 3 });
    const concrete = lin('#8e8b85');
    const { z, x0, x1, y, pylons } = BRIDGE;
    const deckY = (x) => {
      const t = (x - x0) / (x1 - x0);
      return y + Math.sin(Math.PI * Math.min(1, t * 1.6)) * 14;
    };
    const step = 30;
    for (let x = x0; x < x1; x += step) {
      const ya = deckY(x), yb = deckY(x + step);
      b.quadAuto([x, ya, z + 12], [x + step, yb, z + 12], [x + step, yb, z - 12], [x, ya, z - 12], { color: concrete });
      b.quadAuto([x, ya - 1.8, z - 12], [x + step, yb - 1.8, z - 12], [x + step, yb - 1.8, z + 12], [x, ya - 1.8, z + 12], { color: lin('#3c3a37') });
      b.quadAuto([x, ya - 1.8, z + 12], [x + step, yb - 1.8, z + 12], [x + step, yb + 0.6, z + 12], [x, ya + 0.6, z + 12], { color: concrete });
      b.quadAuto([x + step, yb - 1.8, z - 12], [x, ya - 1.8, z - 12], [x, ya + 0.6, z - 12], [x + step, yb + 0.6, z - 12], { color: concrete });
      if (Math.round((x - x0) / step) % 3 === 0) {
        b.box(x, (ya + SEA_LEVEL) / 2 - 1, z, 3, ya - SEA_LEVEL, 8, { color: concrete });
      }
      for (const s of [-1, 1]) glows.add(x, ya + 9, z + s * 11.5, 1.6, 1.15, 0.7, 2.2, 0);
    }
    const cable = new Builder({ color: 3, aFlick: 1 });
    for (const px of pylons) {
      const yd = deckY(px);
      for (const s of [-1, 1]) b.beam([px, SEA_LEVEL, z + s * 13], [px, yd + 120, z + s * 4], 3.2, 3.2, { color: lin('#b9b5ad') });
      b.box(px, yd + 60, z, 2.5, 4, 26, { color: lin('#b9b5ad') });
      for (let k = 1; k <= 12; k++) {
        for (const dirx of [-1, 1]) for (const s of [-1, 1]) {
          const ax = px + dirx * k * 26;
          cable.beam([px, yd + 70 + k * 3.8, z + s * 4.5], [ax, deckY(ax) + 0.5, z + s * 11.8], 0.18, 0.18, { color: [1.2, 1.25, 1.35], aFlick: 0 });
        }
      }
      this.layout.landmarks.push({ x: px, z, h: yd + 120, kind: 'pylon', w: 30 });
      glows.add(px, yd + 121, z, 5, 0.3, 0.2, 4, 1.4);
    }
    const deck = new THREE.Mesh(b.geometry(), this.mats.trim);
    deck.name = 'bridge';
    const cables = new THREE.Mesh(cable.geometry(), this.mats.neon);
    this.group.add(deck, cables);
    // bridge traffic light streams
    const N = 260;
    const a = new Float32Array(N * 4);
    const rnd = mulberry32(99);
    for (let k = 0; k < N; k++) { a[k * 4] = rnd(); a[k * 4 + 1] = rnd() < 0.5 ? 1 : -1; a[k * 4 + 2] = 0.006 + rnd() * 0.004; a[k * 4 + 3] = rnd() < 0.5 ? 0 : 1; }
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = N;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute vec4 iA; uniform float uTime; varying vec2 vUv; varying vec3 vC;
        void main(){
          float t = fract(iA.x + uTime * iA.z * iA.y * 0.25);
          float x = ${x0.toFixed(1)} + t * ${(x1 - x0).toFixed(1)};
          float tt = (x - ${x0.toFixed(1)}) / ${(x1 - x0).toFixed(1)};
          float y = ${y.toFixed(1)} + sin(3.14159 * min(1.0, tt * 1.6)) * 14.0 + 0.8;
          float zz = ${z.toFixed(1)} + (iA.y > 0.0 ? -1.0 : 1.0) * (3.0 + iA.w * 3.5);
          vec3 p = vec3(x, y, zz);
          float toward = dot(normalize(cameraPosition.xz - p.xz), vec2(iA.y, 0.0));
          vC = toward > 0.0 ? vec3(2.4, 2.2, 1.9) : vec3(2.4, 0.08, 0.04);
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float s = max(0.9, -mv.z * 0.003);
          vC *= exp(-0.0007 * -mv.z);
          mv.xy += position.xy * s;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec2 vUv; varying vec3 vC; void main(){ float r = length(vUv-0.5)*2.0; gl_FragColor = vec4(vC * exp(-r*r*8.0) * (1.0 - smoothstep(0.8,1.0,r)), 1.0); }`,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    this.group.add(m);
  }

  buildBoats() {
    this.boats = [];
    const b = new Builder({ color: 3 });
    const hull = lin('#e8e8e4');
    b.box(0, 0.6, 0, 3.2, 1.2, 11, { color: hull });
    b.box(0, 1.7, -0.5, 2.6, 1.0, 4.5, { color: lin('#2a3440') });
    b.box(0, 2.4, -0.2, 2.0, 0.4, 3, { color: hull });
    const geo = b.geometry();
    this.boatMesh = new THREE.InstancedMesh(geo, this.mats.metalProps, 7);
    this.boatMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.boatMesh.frustumCulled = false;
    for (let k = 0; k < 7; k++) this.boats.push({ cx: 700 + this.rand() * 1200, cz: -600 + this.rand() * 1300, r: 120 + this.rand() * 300, speed: 0.004 + this.rand() * 0.006, ph: this.rand() * 6.28, anchored: k > 4 });
    this.group.add(this.boatMesh);
  }

  update(t, dt, glows, traffic, camera) {
    // ---------- helicopter: orbits downtown, searchlight sweeps / tracks a car
    const a = t * 0.06;
    const hx = HERO_TOWER.x + Math.cos(a) * 300, hz = HERO_TOWER.z + Math.sin(a) * 260;
    const hy = 150 + Math.sin(t * 0.13) * 12;
    this.heli.position.set(hx, hy, hz);
    this.heli.rotation.set(0.12, -a + Math.PI, -0.18);
    this.heli.children[1].rotation.z = t * 30;
    // pick a car near the ground point under the orbit, keep it for a while
    if (!this.tracked || !this.tracked.active || t > (this.trackUntil || 0)) {
      this.tracked = traffic.pickCar({ x: HERO_TOWER.x + Math.cos(a + 0.4) * 150, z: HERO_TOWER.z + Math.sin(a + 0.4) * 130 });
      this.trackUntil = t + 18;
    }
    if (this.tracked) this.searchTarget.lerp(new THREE.Vector3(this.tracked.x, 0, this.tracked.z), 1 - Math.exp(-dt * 2.0));
    else this.searchTarget.set(HERO_TOWER.x + Math.cos(t * 0.2) * 80, 0, HERO_TOWER.z + Math.sin(t * 0.17) * 80);
    const from = new THREE.Vector3(hx, hy - 1.3, hz + 0);
    const dir = this.searchTarget.clone().sub(from);
    const len = dir.length();
    dir.normalize();
    this.cone.position.copy(from);
    this.cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    const spread = Math.tan(Math.acos(0.975)) * len;
    this.cone.scale.set(spread, len, spread);
    // the volume only reads from outside: fade it when the camera is in or near the beam
    if (camera) {
      const toCam = camera.position.clone().sub(from).normalize();
      const c = toCam.dot(dir);
      this.coneMat.uniforms.uAlpha.value = 1 - THREE.MathUtils.smoothstep(c, 0.72, 0.9); // end-on views band badly
    }
    this.searchLight.pos.copy(from);
    this.searchLight.dir.copy(dir);
    this.searchLight.intensity = 45000;
    this.dynLights.length = 0;
    this.dynLights.push(this.searchLight);
    const strobe = (t % 1.2) < 0.08;
    glows.add(hx, hy - 1.5, hz, 3, 0.1, 0.1, 1.2, 0);
    if (strobe) glows.add(hx, hy + 0.9, hz, 6, 6, 6, 2.2, 0);
    glows.add(from.x, from.y, from.z, 6, 5.8, 5.2, 2.5, 0);

    // ---------- aircraft on approach (west -> east, descending)
    for (const p of this.planes) {
      const u = (p.phase + t * p.speed) % 1;
      const x = -3500 + u * 7000, z = -1400 + p.lane * 900 + Math.sin(u * 3) * 200;
      const y = p.alt - u * 200;
      glows.add(x, y, z, 4, 4, 3.6, 7, 0);
      if ((t * 1.1 + p.lane) % 1.3 < 0.1) glows.add(x, y + 2, z, 8, 8, 8, 6, 0);
      glows.add(x, y, z - 12, 4, 0.1, 0.1, 4, 1.1);
      glows.add(x, y, z + 12, 0.1, 4, 0.4, 4, 1.1);
    }

    // ---------- boats
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p3 = new THREE.Vector3(), s = new THREE.Vector3(1, 1, 1);
    this.boats.forEach((bt, k) => {
      const ang = bt.anchored ? bt.ph : bt.ph + t * bt.speed;
      const x = bt.cx + Math.cos(ang) * bt.r, z = bt.cz + Math.sin(ang) * bt.r;
      const bob = Math.sin(t * 0.9 + k) * 0.15;
      e.set(Math.sin(t * 0.7 + k) * 0.03, bt.anchored ? bt.ph : -ang, Math.sin(t * 0.8 + k * 2) * 0.04);
      q.setFromEuler(e);
      p3.set(x, SEA_LEVEL - 0.3 + bob, z);
      m.compose(p3, q, s);
      this.boatMesh.setMatrixAt(k, m);
      glows.add(x, SEA_LEVEL + 3.4 + bob, z, 2.2, 2.1, 1.9, 1.4, 0);
      glows.add(x + Math.cos(ang) * 2, SEA_LEVEL + 2.2 + bob, z, 1.6, 1.0, 0.5, 2.5, 0);
    });
    this.boatMesh.instanceMatrix.needsUpdate = true;
    void camera;
  }
}
