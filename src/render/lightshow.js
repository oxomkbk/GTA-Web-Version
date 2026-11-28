import * as THREE from 'three';
import { worldUniforms } from './materials.js';

// ----------------------------------------------------------------------------
// City light show. One clock drives every element so the whole skyline
// performs together:
//   • media façades — towers taller than 40 m light up (facade shader reads
//     uShow / uShowT / uShowStyle): colour waves travel across the city in
//     world space while bands climb each tower on a shared beat
//   • searchlights from the tallest rooftops and the pier, moving in
//     choreographed patterns (fan → cross → circle)
//   • laser fans from the festival stage
//   • a 640-drone swarm over the bay morphing through formations
// ----------------------------------------------------------------------------

worldUniforms.uShow = { value: 0 };
worldUniforms.uShowT = { value: 0 };
worldUniforms.uShowStyle = { value: 0 };

const BEAM_VERT = /* glsl */`
  varying float vAlong; varying vec3 vN; varying vec3 vV;
  void main() {
    vAlong = uv.y;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vN = normalize(mat3(modelMatrix) * normal);
    vV = normalize(cameraPosition - w.xyz);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const BEAM_FRAG = /* glsl */`
  uniform vec3 uCol; uniform float uI;
  varying float vAlong; varying vec3 vN; varying vec3 vV;
  void main() {
    float core = pow(abs(dot(normalize(vN), normalize(vV))), 2.0);
    float a = core * pow(clamp(1.0 - vAlong, 0.0, 1.0), 1.6) * uI; // brightest at the lamp
    gl_FragColor = vec4(uCol * a, 1.0);
  }`;

function beamMesh(len, r0, r1, col) {
  const g = new THREE.CylinderGeometry(r1, r0, len, 20, 1, true).translate(0, len / 2, 0);
  const m = new THREE.ShaderMaterial({ uniforms: { uCol: { value: new THREE.Color(...col) }, uI: { value: 0 } }, vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

// drone formations: each returns n points around the origin (metres)
function formation(kind, n) {
  const P = [];
  for (let i = 0; i < n; i++) {
    const u = i / n;
    let x = 0, y = 0, z = 0;
    if (kind === 'grid') { const c = Math.ceil(Math.sqrt(n)); x = ((i % c) / c - 0.5) * 150; y = (Math.floor(i / c) / c - 0.5) * 150; }
    else if (kind === 'sphere') { const a = i * 2.39996, yy = 1 - 2 * u, r = Math.sqrt(1 - yy * yy); x = Math.cos(a) * r * 70; y = yy * 70; z = Math.sin(a) * r * 70; }
    else if (kind === 'heart') { const a = u * Math.PI * 2, s = 1 + ((i * 7) % 3) * 0.08; x = 16 * Math.sin(a) ** 3 * 5 * s; y = (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) * 5 * s; }
    else if (kind === 'star') { const a = u * Math.PI * 2, rr = 45 + 35 * Math.abs(Math.cos((a * 5) / 2)) ** 3; x = Math.cos(a + Math.PI / 2) * rr; y = Math.sin(a + Math.PI / 2) * rr; }
    else if (kind === 'ring') { const a = u * Math.PI * 6, k = Math.floor(u * 3); x = Math.cos(a) * (40 + k * 22); y = Math.sin(a) * (40 + k * 22); z = (k - 1) * 10; }
    else if (kind === 'wave') { const c = Math.ceil(Math.sqrt(n)); const gx = (i % c) / c - 0.5, gz = Math.floor(i / c) / c - 0.5; x = gx * 160; z = gz * 160; y = Math.sin(gx * 9) * 18 + Math.cos(gz * 7) * 14; }
    else if (kind === 'year') {
      // "2027" drawn with strokes
      const glyph = [[[0, 1], [1, 1], [1, 0.5], [0, 0.5], [0, 0], [1, 0]], [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]], [[0, 1], [1, 1], [1, 0.5], [0, 0.5], [0, 0], [1, 0]], [[0, 1], [1, 1], [0.35, 0]]];
      const g = Math.floor(u * 4), gu = (u * 4) % 1, pts = glyph[g];
      const seg = gu * (pts.length - 1), si = Math.floor(seg), sf = seg - si;
      const a = pts[si], b = pts[Math.min(si + 1, pts.length - 1)];
      x = ((a[0] + (b[0] - a[0]) * sf) * 26 + g * 38 - 70); y = ((a[1] + (b[1] - a[1]) * sf) * 46 - 23);
    }
    P.push(x, y, z);
  }
  return P;
}
const SEQ = ['sphere', 'heart', 'star', 'ring', 'wave', 'heart', 'year'];
// drone formation colours in the city's palette (champagne, rose, warm
// white, aqua accent, amber): no green or violet
const SEQ_COL = [[1, 0.82, 0.55], [0.35, 0.85, 0.95], [1, 0.45, 0.42], [1, 0.92, 0.8], [1, 0.7, 0.35], [0.35, 0.85, 0.95], [1, 0.45, 0.42], [1, 0.88, 0.62]];

export class LightShow {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'lightShow';
    this.group.visible = false;
    app.scene.add(this.group);
    // searchlights on the tallest towers + the pier head
    const roofs = app.layout.landmarks.filter((l) => l.kind === 'tower' || l.kind === 'hero').sort((a, b) => b.h - a.h).slice(0, 9);
    this.search = roofs.map((l, i) => {
      const b = beamMesh(1400, 0.9, 26, i % 3 === 0 ? [0.9, 0.95, 1.0] : i % 3 === 1 ? [0.7, 0.85, 1.0] : [1.0, 0.9, 0.75]);
      b.position.set(l.x, l.h, l.z);
      this.group.add(b);
      return { mesh: b, i };
    });
    // laser fan from the beach festival stage
    const F = app.landscape.festival?.stage || new THREE.Vector3(476, 0, 150);
    this.lasers = Array.from({ length: 8 }, (_, i) => {
      const b = beamMesh(520, 0.04, 0.9, i % 2 ? [0.2, 1.0, 0.5] : [0.2, 0.8, 1.0]);
      b.position.set(F.x, 6, F.z);
      this.group.add(b);
      return { mesh: b, i };
    });
    // drone swarm over the bay
    const N = 640;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index; g.setAttribute('position', base.getAttribute('position')); g.setAttribute('uv', base.getAttribute('uv'));
    this.fA = new Float32Array(formation('sphere', N)); this.fB = new Float32Array(formation('sphere', N));
    this.attA = new THREE.InstancedBufferAttribute(this.fA, 3); this.attB = new THREE.InstancedBufferAttribute(this.fB, 3);
    g.setAttribute('aA', this.attA); g.setAttribute('aB', this.attB);
    g.instanceCount = N;
    this.droneU = { uMix: { value: 0 }, uColA: { value: new THREE.Color(0.6, 0.8, 1) }, uColB: { value: new THREE.Color(0.6, 0.8, 1) }, uTime: { value: 0 }, uI: { value: 0 } };
    const dm = new THREE.ShaderMaterial({
      uniforms: this.droneU, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec3 aA; attribute vec3 aB; uniform float uMix, uTime;
        varying vec2 vUv; varying float vK;
        void main() {
          float id = float(gl_InstanceID);
          float m = smoothstep(0.0, 1.0, clamp(uMix * 1.25 - fract(id * 0.618) * 0.25, 0.0, 1.0));
          vec3 p = mix(aA, aB, m) + vec3(sin(uTime * 0.7 + id), cos(uTime * 0.6 + id * 1.3), 0.0) * 0.4;
          vK = m;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float size = max(0.9, -mv.z * 0.0035);
          mv.xy += position.xy * size;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColA, uColB; uniform float uI;
        varying vec2 vUv; varying float vK;
        void main() { vec2 q = (vUv - 0.5) * 2.0; float a = exp(-dot(q, q) * 5.0); gl_FragColor = vec4(mix(uColA, uColB, vK) * a * 6.0 * uI, 1.0); }`,
    });
    this.drones = new THREE.Mesh(g, dm);
    this.drones.frustumCulled = false;
    this.drones.position.set(700, 170, 40);
    this.drones.rotation.y = -Math.PI / 2; // formations face the shore
    this.group.add(this.drones);
    this.until = 0; this.t = 0; this.step = 0; this.style = 0;
  }

  // run for `dur` seconds (fireworks festivals and festival presets call this)
  start(dur = 90, style = 'city') {
    this.until = Math.max(this.until, this.t + dur);
    this.style = { city: 0, waterfront: 1, night: 2, golden: 3, holiday: 4 }[style] ?? 0;
    this.step = 0; this.nextMorph = this.t + 2;
  }
  stop() { this.until = 0; }
  get active() { return this.t < this.until; }

  update(dt) {
    this.t += dt;
    const on = this.t < this.until;
    const U = worldUniforms;
    // a night event: fades in only as the city lights come on
    const night = this.app.atmo?.lightsOn ?? 1;
    U.uShow.value = THREE.MathUtils.damp(U.uShow.value, on ? night : 0, 1.2, dt);
    U.uShowT.value = this.t;
    U.uShowStyle.value = this.style;
    const k = U.uShow.value;
    this.group.visible = k > 0.01;
    if (!this.group.visible) return;
    const t = this.t;
    // searchlights: fan (0-20s), cross (20-40s), slow circle (40s+), repeating
    const phase = Math.floor((t % 60) / 20);
    for (const s of this.search) {
      const i = s.i, n = this.search.length;
      let yaw, tilt;
      if (phase === 0) { yaw = (i / n - 0.5) * 1.6 + Math.sin(t * 0.4) * 0.5; tilt = 0.25 + 0.1 * Math.sin(t * 0.7 + i); }
      else if (phase === 1) { yaw = (i % 2 ? 1 : -1) * (0.5 + 0.35 * Math.sin(t * 0.8)); tilt = 0.35; }
      else { yaw = t * 0.5 + (i / n) * Math.PI * 2; tilt = 0.3 + 0.15 * Math.sin(t * 0.3 + i); }
      s.mesh.rotation.set(Math.sin(yaw) * tilt, 0, Math.cos(yaw) * tilt);
      s.mesh.material.uniforms.uI.value = 0.06 * k * (0.8 + 0.2 * Math.sin(t * 2 + i));
    }
    for (const L of this.lasers) {
      const i = L.i;
      const sweep = Math.sin(t * 0.9 + i * 0.4) * 0.7;
      L.mesh.rotation.set(0.25 + 0.15 * Math.sin(t * 1.3 + i), 0, -0.9 + i * 0.25 + sweep * 0.3);
      L.mesh.material.uniforms.uI.value = 0.24 * k * (Math.sin(t * 6 + i) > -0.3 ? 1 : 0.15);
    }
    // drones: a new formation every 8 s, morphing over 3 s
    const D = this.droneU;
    D.uTime.value = t; D.uI.value = k;
    if (t >= this.nextMorph) {
      this.nextMorph = t + 8;
      this.fA.set(this.fB);
      const kind = SEQ[this.step % SEQ.length];
      this.fB.set(formation(kind, this.fB.length / 3));
      this.attA.needsUpdate = true; this.attB.needsUpdate = true;
      D.uColA.value.copy(D.uColB.value); D.uColB.value.setRGB(...SEQ_COL[this.step % SEQ.length]);
      this.step++;
      this.morphT0 = t;
    }
    D.uMix.value = Math.min(1, (t - (this.morphT0 ?? 0)) / 3);
  }
}
