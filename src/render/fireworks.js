import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';
import { worldUniforms } from './materials.js';

// ----------------------------------------------------------------------------
// GPU fireworks.
// Every star is one instanced billboard whose whole life is evaluated
// analytically in the vertex shader (ballistic flight with air drag), so a
// burst costs one buffer upload and nothing per frame. Stars are stretched
// along their screen-space velocity for motion blur, flash white at ignition,
// cool through their colour, and glitter/strobe types twinkle as they fall.
// ----------------------------------------------------------------------------

const POOL = 90000;
const G = 9.81;
// default trail length (seconds of flight) per star kind: colour, gold, strobe, rocket
const TAU = [0.35, 1.2, 0.08, 0.45];
// per shell type: chrysanthemums draw long lines, willows hang, shapes stay crisp
const BURST_TAU = { peony: 0.42, chrys: 0.95, willow: 2.2, kamuro: 1.9, ring: 0.36, heart: 0.24, palm: 1.0, crossette: 0.5, strobe: 0.08, change: 0.38, multi: 0.42, star5: 0.24, comet: 1.5 };

const PALETTES = [
  [[1.0, 0.25, 0.45], [1.0, 0.65, 0.8]],   // rose
  [[1.0, 0.75, 0.3], [1.0, 0.95, 0.7]],    // gold
  [[0.35, 0.6, 1.0], [0.75, 0.9, 1.0]],    // sapphire
  [[0.65, 0.3, 1.0], [1.0, 0.6, 1.0]],     // violet
  [[0.3, 1.0, 0.55], [0.8, 1.0, 0.8]],     // emerald
  [[1.0, 0.35, 0.15], [1.0, 0.8, 0.4]],    // ember
  [[0.9, 0.95, 1.0], [1.0, 1.0, 1.0]],     // silver
  [[0.2, 0.95, 1.0], [1.0, 0.5, 0.9]],     // cyan-pink
];


// Lingering burst smoke, lit by the colour of whatever bursts next to it.
const SMOKE = 1600;
class SmokePool {
  constructor() {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    this.s0 = new Float32Array(SMOKE * 4); this.s1 = new Float32Array(SMOKE * 4); this.s2 = new Float32Array(SMOKE * 4);
    for (let i = 0; i < SMOKE; i++) this.s0[i * 4 + 3] = -1e6;
    this.attrs = [this.s0, this.s1, this.s2].map((arr, k) => { const at = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute(`s${k}`, at); return at; });
    g.instanceCount = SMOKE;
    this.cursor = 0;
    this.uniforms = { uTime: { value: 0 }, uLight: { value: new THREE.Color() }, uLightPos: { value: new THREE.Vector3() }, uAmb: { value: new THREE.Color(0.012, 0.012, 0.016) } };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        attribute vec4 s0; attribute vec4 s1; attribute vec4 s2;
        uniform float uTime; uniform vec3 uLight; uniform vec3 uLightPos; uniform vec3 uAmb;
        varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
        void main() {
          float t = uTime - s0.w;
          if (t < 0.0 || t > s1.w) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec3 p = s0.xyz + s1.xyz * (1.0 - exp(-0.35 * t)) / 0.35 + vec3(1.6, -0.25, 0.6) * t;
          float size = mix(s2.x, s2.y, 1.0 - exp(-t * 0.5));
          vec4 mv = viewMatrix * vec4(p, 1.0);
          mv.xy += position.xy * size;
          vec3 d = p - uLightPos;
          vCol = uAmb + uLight * 0.28 / (1.0 + dot(d, d) * 0.0005);
          vA = s2.w * 0.55 * smoothstep(0.0, 1.2, t) * pow(max(1.0 - t / s1.w, 0.0), 1.4);
          vSeed = s2.z;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying vec3 vCol; varying float vA; varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main() {
          vec2 q = vUv - 0.5;
          float r = length(q) * 2.0;
          float puff = n(q * 3.0 + vSeed) * 0.6 + n(q * 7.0 - vSeed) * 0.4;
          float a = (1.0 - smoothstep(0.2, 1.0, r)) * smoothstep(0.25, 0.75, puff + 0.2) * vA;
          gl_FragColor = vec4(vCol, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    this.mesh.name = 'fireworkSmoke';
    this.dirty = false;
  }

  emit(p, v, t0, life, s0, s1, op, seed) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % SMOKE;
    this.s0.set([p.x, p.y, p.z, t0], i * 4);
    this.s1.set([v.x, v.y, v.z, life], i * 4);
    this.s2.set([s0, s1, seed, op], i * 4);
    this.dirty = true;
  }

  flush() {
    if (!this.dirty) return;
    for (const at of this.attrs) { at.clearUpdateRanges(); at.needsUpdate = true; }
    this.dirty = false;
  }
}

export class Fireworks {
  constructor() {
    this.rand = mulberry32(1111);
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    this.a0 = new Float32Array(POOL * 4); // origin xyz, start time
    this.a1 = new Float32Array(POOL * 4); // velocity xyz, life
    this.a2 = new Float32Array(POOL * 4); // colour rgb, kind
    this.a3 = new Float32Array(POOL * 4); // size, drag, gravity scale, seed
    for (let i = 0; i < POOL; i++) this.a0[i * 4 + 3] = -1e6;
    this.attrs = [this.a0, this.a1, this.a2, this.a3].map((arr, k) => {
      const at = new THREE.InstancedBufferAttribute(arr, 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(`f${k}`, at);
      return at;
    });
    g.instanceCount = POOL;
    this.cursor = 0;
    this.dirtyFrom = -1;
    this.dirtyTo = -1;
    this.material = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uFog: { value: 0.002 }, uPx: { value: 0.001 }, uGain: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      // Every star is drawn as a streak from where it was tau seconds ago to
      // where it is now (both evaluated analytically), so bursts open as
      // smooth radiating lines rather than clouds of dots. The streak is an
      // analytic capsule never thinner than ~1.6 internal pixels (energy is
      // conserved when it is widened), so stars never alias or shimmer.
      vertexShader: /* glsl */`
        attribute vec4 f0; attribute vec4 f1; attribute vec4 f2; attribute vec4 f3;
        uniform float uTime, uFog, uPx, uGain;
        varying vec2 vQ; varying vec3 vCol; varying vec3 vTail; varying float vLen; varying float vSeed; varying float vKind;
        vec3 at(float t, vec3 g, float k) {
          float e = exp(-k * t);
          return f0.xyz + (g / k) * t + (f1.xyz - g / k) * (1.0 - e) / k;
        }
        void main() {
          float t = uTime - f0.w;
          float life = f1.w;
          if (t < 0.0 || t > life) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float kind = floor(f2.w * 0.25 + 0.001);
          float tau = f2.w - kind * 4.0;
          float k = max(f3.y, 0.01);
          vec3 g = vec3(0.0, -${G.toFixed(2)} * f3.z, 0.0);
          vec3 p = at(t, g, k);
          // the trail shortens as the star burns out
          float u = t / life;
          vec3 q = at(max(t - tau * (1.0 - 0.35 * u), 0.0), g, k);
          // brightness envelope: ignition flash, colour, cooling
          bool gold = kind > 0.5 && kind < 1.5;
          float fade = pow(max(1.0 - u, 0.0), gold ? 0.7 : 1.4) * smoothstep(0.0, 0.12, t);
          // while the stars are still packed together they share one bright core: start dim, bloom as they spread
          if (kind < 2.5) fade *= mix(0.25, 1.0, smoothstep(0.05, 0.8, t));
          float ign = exp(-t * 10.0);
          vec3 col = mix(f2.rgb, vec3(1.0), ign * 0.35) * (1.0 + ign * 0.4);
          if (gold) col = mix(f2.rgb, vec3(1.0, 0.5, 0.14), smoothstep(0.15, 0.7, u)); // willow cools to amber
          float tw = 1.0;
          if (kind > 1.5 && kind < 2.5) tw = step(0.45, fract(sin(f3.w * 91.7 + floor(uTime * 22.0) * 13.1) * 437.5)) * 1.8 * smoothstep(0.2, 0.4, u); // strobe
          if (kind > 2.5) fade = 1.0 - u; // rocket
          // tails burn as charcoal-orange sparks behind coloured heads
          vTail = mix(col, vec3(1.0, 0.42, 0.12), gold || kind > 2.5 ? 0.35 : 0.55);
          vec4 mh = viewMatrix * vec4(p, 1.0);
          vec4 mt = viewMatrix * vec4(q, 1.0);
          float dist = -mh.z;
          if (dist < 1.0) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // width: the star's own size, floored to ~1.6 pixels
          float size = f3.x * 0.9;
          float w = max(size, dist * uPx * 1.6);
          float energy = pow(clamp(size / w, 0.0, 1.0), 0.85);
          vCol = col * fade * tw * energy * exp(-uFog * dist * 0.35) * 9.0 * uGain;
          vTail *= fade * energy * exp(-uFog * dist * 0.35) * 6.0 * uGain;
          // the capsule from tail to head, in view space
          vec2 ax = mh.xy - mt.xy;
          // put the tail at the head's depth so both ends share one plane
          vec2 axs = ax * (dist / max(-mt.z, 0.5));
          float L = length(axs);
          vec2 dir = L > 1e-4 ? axs / L : vec2(0.0, 1.0);
          vec2 side = vec2(dir.y, -dir.x);
          float s = position.y + 0.5; // 0 tail .. 1 head
          vec2 base = mh.xy - dir * L * (1.0 - s);
          vec4 mv = vec4(base + dir * (position.y * 2.0) * w * 2.0 + side * position.x * 2.0 * w * 2.0, mh.z, 1.0);
          vLen = L / w;
          vTail *= 1.0 / (1.0 + vLen * 0.04);
          vQ = vec2((1.0 - s) * vLen - position.y * 4.0, position.x * 4.0); // x: distance behind the head, y: across (in widths)
          vSeed = f3.w; vKind = kind;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime;
        varying vec2 vQ; varying vec3 vCol; varying vec3 vTail; varying float vLen; varying float vSeed; varying float vKind;
        float h(float n){ return fract(sin(n) * 43758.5453); }
        void main() {
          float along = clamp(vQ.x, 0.0, vLen);
          float d = length(vec2(vQ.x - along, vQ.y));
          float win = smoothstep(2.0, 1.3, d) * smoothstep(-2.0, -1.3, vQ.x); // exactly zero at the quad edge
          float prof = exp(-d * d * 2.2) * win;
          // head: a hot core; tail: falls off behind it
          float behind = vLen > 0.0 ? along / vLen : 0.0;
          float tail = pow(clamp(1.0 - behind, 0.0, 1.0), 1.6);
          float head = exp(-dot(vQ, vQ) * 1.6) * win;
          // gold/willow tails glitter: sparks along the trail flicker on and off
          float glit = 1.0;
          if (vKind > 0.5 && vKind < 1.5) {
            float cell = floor(along * 0.45 + vSeed * 7.0);
            glit = 0.35 + 1.6 * step(0.62, h(cell * 1.7 + floor(uTime * 18.0 + vSeed) * 0.37 + vSeed));
          }
          vec3 c = vCol * head * 1.4 + mix(vTail, vCol, tail) * prof * tail * glit;
          gl_FragColor = vec4(c, 1.0);
          if (dot(c, c) < 1e-7) discard;
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 9;
    this.mesh.name = 'fireworks';
    this.smoke = new SmokePool();
    this.mesh.add(this.smoke.mesh);
    this.geometry = g;
    this.queue = [];
    this.flashes = [];
    this.lanterns = [];
    this.lights = [];
    this.skyFlash = new THREE.Color(0, 0, 0);
    this.skyFlashDir = new THREE.Vector3(1, 0.3, 0);
    this.onBoom = null;
    this.time = 0;
    this.showUntil = 0;
  }

  // ------------------------------------------------------------ particle writes
  emit(p, v, col, kind, t0, life, size, drag, grav, tau = this.tau ?? TAU[kind]) {
    this.lastEmit = Math.max(this.lastEmit ?? -1e9, t0 + life - 3);
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % POOL;
    const o = i * 4;
    this.a0[o] = p.x; this.a0[o + 1] = p.y; this.a0[o + 2] = p.z; this.a0[o + 3] = t0;
    this.a1[o] = v.x; this.a1[o + 1] = v.y; this.a1[o + 2] = v.z; this.a1[o + 3] = life;
    this.a2[o] = col[0]; this.a2[o + 1] = col[1]; this.a2[o + 2] = col[2]; this.a2[o + 3] = kind * 4 + Math.min(3.9, Math.max(0, tau));
    this.a3[o] = size; this.a3[o + 1] = drag; this.a3[o + 2] = grav; this.a3[o + 3] = this.rand() * 100;
    if (this.dirtyFrom < 0) { this.dirtyFrom = i; this.dirtyTo = i; }
    else if (i < this.dirtyFrom) { this.dirtyFrom = 0; this.dirtyTo = POOL - 1; }
    else this.dirtyTo = Math.max(this.dirtyTo, i);
  }

  flush() {
    if (this.dirtyFrom < 0) return;
    for (const at of this.attrs) {
      at.clearUpdateRanges();
      at.addUpdateRange(this.dirtyFrom * 4, (this.dirtyTo - this.dirtyFrom + 1) * 4);
      at.needsUpdate = true;
    }
    this.dirtyFrom = this.dirtyTo = -1;
  }

  // ------------------------------------------------------------ shells
  launch(from, opts = {}) {
    const r = this.rand;
    const height = opts.height ?? r.range(110, 190);
    const type = opts.type ?? r.weighted([['peony', 3], ['chrys', 3], ['willow', 2], ['ring', 1.4], ['heart', 1.2], ['crossette', 1.2], ['palm', 1.2], ['strobe', 1], ['kamuro', 1]]);
    const pal = opts.palette ?? PALETTES[Math.floor(r() * PALETTES.length)];
    // real shells climb fast and break near the top of a short flight
    const flight = opts.flight ?? Math.min(4.2, Math.max(2.0, 1.4 + height / 120));
    const vy = height / flight + 0.5 * G * flight;
    const t0 = this.time + (opts.delay ?? 0);
    const drift = new THREE.Vector3((r() - 0.5) * 4, 0, (r() - 0.5) * 4);
    const burst = new THREE.Vector3(from.x + drift.x * flight, from.y + height, from.z + drift.z * flight);
    // rising shell with a crackling trail
    const shellVel = new THREE.Vector3(drift.x, vy, drift.z);
    this.emit(from, shellVel, [1.0, 0.8, 0.5], 3, t0, flight, 0.45, 0.02, 1.0, 0.45);
    for (let k = 0; k < 14; k++) {
      const tt = (k / 14) * flight;
      const p = new THREE.Vector3(from.x + drift.x * tt, from.y + vy * tt - 0.5 * G * tt * tt, from.z + drift.z * tt);
      this.emit(p, new THREE.Vector3((r() - 0.5) * 2, -1 - r() * 2, (r() - 0.5) * 2), [1.0, 0.6, 0.25], 3, t0 + tt, 0.5 + r() * 0.5, 0.22, 1.2, 0.6);
    }
    this.queue.push({ at: t0 + flight, pos: burst, type, pal, from, cal: opts.caliber ?? 1 });
    for (let k = 0; k < 3; k++) this.smoke.emit(new THREE.Vector3(from.x + (r() - 0.5) * 6, from.y + 4 + k * 8, from.z + (r() - 0.5) * 6), new THREE.Vector3(0, 2, 0), t0 + k * 0.15, 14 + r() * 6, 6, 22, 0.18, r() * 50);
    this.onLaunch?.(from, t0);
    return t0 + flight;
  }

  burst(b) {
    const r = this.rand;
    const { pos, type, pal } = b;
    const t0 = b.at;
    const sphere = () => { const u = r() * 2 - 1, a = r() * Math.PI * 2, s = Math.sqrt(1 - u * u); return new THREE.Vector3(Math.cos(a) * s, u, Math.sin(a) * s); };
    const colOf = (k) => (k ? pal[1] : pal[0]);
    const cal = b.cal ?? 1;
    const speed = r.range(58, 76) * cal;
    // star size grows with the shell so far, big shells stay crisp and bright
    const _emit = this.emit.bind(this);
    this.emit = (p, v, col, kind, t, life, size, drag, grav, tau) => _emit(p, v, col, kind, t, life, size * (0.75 + cal * 0.45), drag, grav, tau);
    this.tau = BURST_TAU[type];
    switch (type) {
      case 'willow':
      case 'kamuro': {
        const gold = type === 'kamuro' ? [1.0, 0.82, 0.5] : [1.0, 0.7, 0.3];
        const willow = type === 'willow';
        // heavy, slow-burning stars: they stall and droop into long hanging trails
        for (let k = 0; k < 380; k++) this.emit(pos, sphere().multiplyScalar(speed * (0.75 + r() * 0.3)), gold, 1, t0, (willow ? 4.6 : 3.8) + r() * 1.4, 0.42, willow ? 1.5 : 1.25, willow ? 1.15 : 0.8);
        break;
      }
      case 'ring': {
        const n = new THREE.Vector3(r() - 0.5, r() * 0.6, r() - 0.5).normalize();
        const t1 = new THREE.Vector3(0, 1, 0).cross(n).normalize(), t2 = n.clone().cross(t1);
        for (let k = 0; k < 418; k++) {
          const a = (k / 418) * Math.PI * 2;
          const d = t1.clone().multiplyScalar(Math.cos(a)).addScaledVector(t2, Math.sin(a));
          this.emit(pos, d.multiplyScalar(speed), colOf(0), 0, t0, 2.2 + r() * 0.3, 0.55, 1.0, 0.35);
        }
        for (let k = 0; k < 304; k++) this.emit(pos, sphere().multiplyScalar(speed * 0.35), colOf(1), 2, t0, 2.6, 0.4, 1.0, 0.4);
        break;
      }
      case 'heart': {
        // heart in a vertical plane facing the city (west)
        const face = new THREE.Vector3(-1, 0, (r() - 0.5) * 0.6).normalize();
        const right = new THREE.Vector3(0, 1, 0).cross(face).normalize();
        for (let k = 0; k < 570; k++) {
          const a = (k / 570) * Math.PI * 2;
          const x = 16 * Math.pow(Math.sin(a), 3);
          const y = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
          const v = right.clone().multiplyScalar(x / 16).add(new THREE.Vector3(0, y / 16, 0)).multiplyScalar(speed * 0.95);
          this.emit(pos, v, [1.0, 0.2, 0.45], 0, t0, 2.8, 0.6, 1.3, 0.18);
        }
        for (let k = 0; k < 90; k++) this.emit(pos, sphere().multiplyScalar(speed * 0.25), [1.0, 0.75, 0.85], 2, t0, 2.4, 0.35, 1.0, 0.3);
        break;
      }
      case 'palm': {
        for (let arm = 0; arm < 9; arm++) {
          const d = sphere(); d.y = Math.abs(d.y) * 0.6 + 0.2; d.normalize();
          for (let k = 0; k < 40; k++) this.emit(pos, d.clone().multiplyScalar(speed * (0.55 + k / 60)), [1.0, 0.72, 0.35], 1, t0, 2.6 + r() * 0.8, 0.5, 0.8, 0.5);
        }
        break;
      }
      case 'crossette': {
        for (let k = 0; k < 14; k++) {
          const d = sphere().multiplyScalar(speed * 0.6);
          this.emit(pos, d, colOf(0), 0, t0, 1.1, 0.7, 1.0, 0.5);
          // each star splits in four at t=1.1s
          const tt = 1.1, kd = 1.0, e = Math.exp(-kd * tt);
          const gv = new THREE.Vector3(0, -G * 0.5 / kd, 0);
          const p = pos.clone().addScaledVector(gv, tt).add(d.clone().sub(gv).multiplyScalar((1 - e) / kd));
          for (let s = 0; s < 4; s++) {
            const a = (s / 4) * Math.PI * 2 + r();
            const v = new THREE.Vector3(Math.cos(a), (r() - 0.5) * 0.6, Math.sin(a)).multiplyScalar(30);
            for (let j = 0; j < 6; j++) this.emit(p, v.clone().multiplyScalar(0.7 + j * 0.06), colOf(1), 0, t0 + tt, 1.3, 0.45, 1.0, 0.5);
          }
        }
        this.queue.push({ at: t0 + 1.1, flashOnly: true, pos: pos.clone(), pal });
        break;
      }
      case 'strobe': {
        for (let k = 0; k < 520; k++) this.emit(pos, sphere().multiplyScalar(speed * (0.4 + r() * 0.6)), [1.0, 1.0, 1.0], 2, t0, 2.8 + r(), 0.5, 0.9, 0.4);
        break;
      }
      case 'chrys': {
        for (let k = 0; k < 360; k++) this.emit(pos, sphere().multiplyScalar(speed), colOf(k % 3 === 0 ? 1 : 0), 1, t0, 2.2 + r() * 0.5, 0.42, 1.1, 0.45);
        break;
      }
      case 'change': { // stars switch colour mid-flight (two-stage composition)
        const tt = 1.0, kd = 0.55, e = Math.exp(-kd * tt);
        const gv = new THREE.Vector3(0, -G * 0.55 / kd, 0);
        const other = PALETTES[Math.floor(r() * PALETTES.length)];
        for (let k = 0; k < 400; k++) {
          const d = sphere().multiplyScalar(speed * (0.94 + r() * 0.08));
          this.emit(pos, d, colOf(0), 0, t0, tt, 0.6, kd, 0.55);
          const p2 = pos.clone().addScaledVector(gv, tt).add(d.clone().sub(gv).multiplyScalar((1 - e) / kd));
          this.emit(p2, d.clone().sub(gv).multiplyScalar(e).add(gv), other[0], 0, t0 + tt, 1.3 + r() * 0.3, 0.55, kd, 0.55);
        }
        break;
      }
      case 'multi': { // three nested shells: outer colour, middle contrast, gold core
        for (let k = 0; k < 420; k++) this.emit(pos, sphere().multiplyScalar(speed), colOf(0), 0, t0, 2.1 + r() * 0.3, 0.6, 1.0, 0.4);
        for (let k = 0; k < 220; k++) this.emit(pos, sphere().multiplyScalar(speed * 0.62), colOf(1), 0, t0 + 0.12, 1.9, 0.55, 1.0, 0.4);
        for (let k = 0; k < 160; k++) this.emit(pos, sphere().multiplyScalar(speed * 0.3), [1.0, 0.8, 0.45], 2, t0 + 0.25, 2.2, 0.45, 1.0, 0.4);
        break;
      }
      case 'star5': { // five-pointed star in a plane facing the shore
        const face = new THREE.Vector3(-1, 0, (r() - 0.5) * 0.8).normalize();
        const right = new THREE.Vector3(0, 1, 0).cross(face).normalize();
        for (let k = 0; k < 600; k++) {
          const a = (k / 600) * Math.PI * 2, pts = 5;
          const rr = 0.55 + 0.45 * Math.abs(Math.cos((a * pts) / 2)) ** 3;
          const v = right.clone().multiplyScalar(Math.cos(a + Math.PI / 2) * rr).add(new THREE.Vector3(0, Math.sin(a + Math.PI / 2) * rr, 0)).multiplyScalar(speed);
          this.emit(pos, v, colOf(0), 0, t0, 2.4, 0.6, 1.4, 0.2);
        }
        break;
      }
      case 'comet': { // a dozen heavy comets with long glittering tails
        for (let c = 0; c < 12; c++) {
          const d = sphere(); d.y = Math.abs(d.y) * 0.5 + 0.1; d.normalize();
          for (let k = 0; k < 14; k++) this.emit(pos, d.clone().multiplyScalar(speed * (1.05 - k * 0.012) + (k ? r() * 3 : 0)), k < 1 ? [1, 0.95, 0.85] : [1.0, 0.72, 0.38], k < 1 ? 0 : 1, t0 + k * 0.03, 3.0 + r() * 0.6, k < 1 ? 1.0 : 0.4, 0.5, 0.7, k < 1 ? 0.9 : 1.4);
        }
        break;
      }
      default: { // peony with a contrasting pistil
        for (let k = 0; k < 460; k++) this.emit(pos, sphere().multiplyScalar(speed * (0.92 + r() * 0.1)), colOf(0), 0, t0, 1.9 + r() * 0.4, 0.6, 1.0, 0.4);
        for (let k = 0; k < 90; k++) this.emit(pos, sphere().multiplyScalar(speed * 0.45), colOf(1), 0, t0, 1.6, 0.5, 1.0, 0.4);
      }
    }
    this.emit = _emit;
    this.tau = undefined;
    this.flash(pos, pal[0], (type === 'willow' || type === 'kamuro' ? 1.3 : 1) * Math.min(1.8, cal));
    for (let k = 0; k < 16; k++) {
      const off = sphere().multiplyScalar(speed * 0.5 * r());
      this.smoke.emit(pos.clone().add(off), sphere().multiplyScalar(4), t0 + 0.3 + r() * 0.8, 20 + r() * 12, 18 + r() * 10, 55 + r() * 30, 0.16 + r() * 0.1, r() * 50);
    }
    this.onBoom?.(pos, type);
  }

  flash(pos, col, k = 1) {
    this.flashes.push({ pos: pos.clone(), col, t: this.time, k });
  }

  // ------------------------------------------------------------ programmes
  // A choreographed show: opening volleys, a romantic heart movement, finale.
  show(origin, duration = 70, style) {
    // the show is staged around whoever is watching (falls back to the
    // launch point's shore); styles rotate unless one is requested
    const STY = ['city', 'waterfront', 'night', 'golden', 'holiday'];
    const st = style || STY[(this.showCount = (this.showCount || 0) + 1) % STY.length];
    const c = this.viewer ? new THREE.Vector3(this.viewer.x, 0, this.viewer.z) : new THREE.Vector3(Math.min(origin.x, 470), 0, origin.z);
    this.festival(c, { style: st, duration: Math.max(30, duration) });
  }

  // Fixed launch zones across the whole world (set once by the app from the
  // city plan): barges along the coast and offshore, the lighthouse island,
  // tower rooftops, parks, the canal, the beach festival and the city edges.
  setZones(zones) { this.zones = zones; }

  // A city-wide festival. Every zone takes part; shells are sized and lifted
  // by their distance from the viewer so near, mid and far bursts layer into
  // one sky-filling show. Acts: opening comets -> development (multi-zone
  // salvos) -> climax (bursts sweep in a full circle around the viewer) ->
  // finale (every zone, then a wall of gold).
  festival(center, { style = 'city', duration = 90 } = {}) {
    const r = this.rand;
    const STY = {
      waterfront: { types: [['peony', 2], ['heart', 2], ['willow', 2], ['kamuro', 1.5], ['ring', 1.2], ['multi', 1.2], ['change', 1]], pal: [0, 1, 3, 7], rate: 2.6 },
      city: { types: [['peony', 2], ['chrys', 2], ['multi', 2], ['change', 1.5], ['ring', 1.2], ['crossette', 1.2], ['palm', 1], ['strobe', 1], ['comet', 1], ['star5', 0.8]], pal: [0, 1, 2, 3, 4, 5, 6, 7], rate: 3.6 },
      holiday: { types: [['peony', 2], ['multi', 2], ['star5', 1.5], ['change', 1.5], ['ring', 1], ['strobe', 1], ['crossette', 1]], pal: [0, 2, 6], rate: 3.2 },
      golden: { types: [['kamuro', 3], ['willow', 3], ['palm', 2], ['comet', 1.5], ['strobe', 1]], pal: [1, 5], rate: 2.8 },
      night: { types: [['chrys', 2], ['peony', 2], ['multi', 2], ['change', 1.5], ['ring', 1.5], ['palm', 1], ['strobe', 1.2], ['comet', 1]], pal: [2, 3, 4, 7], rate: 3.2 },
    };
    const S = STY[style] || STY.city;
    const zones = (this.zones && this.zones.length ? this.zones : [{ x: center.x + 300, y: 0, z: center.z }]).map((z) => {
      const dx = z.x - center.x, dz = z.z - center.z, d = Math.hypot(dx, dz);
      return { ...z, d, az: Math.atan2(dz, dx), cal: Math.min(2.4, Math.max(0.75, 0.7 + d / 520)) };
    }).filter((z) => z.d < 2200 && z.d > 60);
    // far from every launch site (a destination outside the city): no show
    if (!zones.length) return;
    const shell = (z, delay, type, pal) => {
      const h = (z.lift ?? 0) + 120 + Math.min(260, z.d * 0.12) + r.range(-25, 25);
      this.launch(new THREE.Vector3(z.x + r.range(-8, 8), z.y || 0, z.z + r.range(-8, 8)), { delay, type: type || r.weighted(S.types), palette: pal || PALETTES[S.pal[Math.floor(r() * S.pal.length)]], height: h, caliber: z.cal });
    };
    this.showUntil = this.time + duration;
    this.onShowStart?.(style, duration);
    const near = zones.filter((z) => z.d < 450);
    // I. opening: comets rise from the nearest zones, one after another
    (near.length ? near : zones).slice(0, 8).forEach((z, i) => shell(z, i * 0.3, 'comet', PALETTES[1]));
    // II. development: salvos from several zones at once, density building
    let t = 3;
    const climaxAt = duration * 0.62, finaleAt = duration - 16;
    while (t < climaxAt) {
      const k = t / climaxAt;
      // salvos from zones spread round the compass (one per sector) so every
      // direction always has something in the air
      const n = 2 + Math.floor(r() * (2 + k * 4));
      const off = r() * Math.PI * 2;
      for (let q = 0; q < n; q++) {
        const want = off + (q / n) * Math.PI * 2;
        let best = zones[0], bd = 9;
        for (let tries = 0; tries < 6; tries++) { const z = zones[Math.floor(r() * zones.length)]; const dd = Math.abs(Math.atan2(Math.sin(z.az - want), Math.cos(z.az - want))); if (dd < bd) { bd = dd; best = z; } }
        shell(best, t + q * 0.13);
      }
      t += r.range(0.5, 1.1) * (3 / S.rate) * (1.15 - k * 0.45);
    }
    // III. climax: two sweeps that circle the viewer (sorted by azimuth)
    const ring = [...zones].sort((a, b) => a.az - b.az);
    for (let lap = 0; lap < 2; lap++) {
      const pal = PALETTES[S.pal[lap % S.pal.length]];
      ring.forEach((z, i) => shell(z, climaxAt + lap * 7 + (i / ring.length) * 6, lap ? 'ring' : 'peony', pal));
    }
    // development continues lightly between the climax and the finale
    for (t = climaxAt + 13; t < finaleAt; t += r.range(0.4, 0.9)) shell(zones[Math.floor(r() * zones.length)], t);
    // IV. finale: every zone three times, accelerating, ending in gold
    for (let rep = 0; rep < 3; rep++) zones.forEach((z, i) => shell(z, finaleAt + rep * 3.2 + (i / zones.length) * 2.6));
    zones.forEach((z, i) => shell(z, finaleAt + 10 + (i % 5) * 0.12, 'kamuro', PALETTES[1]));
  }

  releaseLanterns(center, n = 60) {
    const r = this.rand;
    for (let k = 0; k < n; k++) {
      this.lanterns.push({
        x: center.x + r.range(-60, 60), y: 0.6, z: center.z + r.range(-120, 120),
        t0: this.time + r() * 25, rise: 0.9 + r() * 0.8, sway: r() * 6.28, flick: r() * 10,
      });
    }
  }

  // ------------------------------------------------------------ frame
  update(dt, glows) {
    this.time += dt;
    // idle pools cost vertex work: only draw while something is alive
    this.mesh.visible = this.time - (this.lastEmit ?? -1e9) < 9 || this.queue.length > 0;
    this.smoke.mesh.visible = this.time - (this.lastEmit ?? -1e9) < 34;
    this.material.uniforms.uTime.value = this.time;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const b = this.queue[i];
      if (this.time >= b.at) {
        this.queue.splice(i, 1);
        if (b.flashOnly) this.flash(b.pos, b.pal[1], 0.6);
        else this.burst(b);
      }
    }
    this.flush();
    this.smoke.flush();
    this.smoke.uniforms.uTime.value = this.time;
    // burst flashes: light the city, the clouds and the water
    this.lights.length = 0;
    this.skyFlash.setRGB(0, 0, 0);
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      const age = this.time - f.t;
      if (age > 2.5) { this.flashes.splice(i, 1); continue; }
      const e = Math.exp(-age * 2.2) * f.k;
      this.skyFlash.r += f.col[0] * e; this.skyFlash.g += f.col[1] * e; this.skyFlash.b += f.col[2] * e;
      this.skyFlashDir.copy(f.pos).normalize();
      this.smoke.uniforms.uLightPos.value.copy(f.pos);
      if (this.lights.length < 3) {
        this.lights.push({ pos: f.pos, dir: null, cos: -3, color: f.col, intensity: 22000 * e, priority: 6 });
      }
      if (glows) glows.add(f.pos.x, f.pos.y, f.pos.z, f.col[0] * 0.7 * e, f.col[1] * 0.7 * e, f.col[2] * 0.7 * e, 9, 0);
    }
    this.smoke.uniforms.uLight.value.copy(this.skyFlash);
    // sky lanterns drifting up and out over the sea
    if (glows) {
      for (let i = this.lanterns.length - 1; i >= 0; i--) {
        const L = this.lanterns[i];
        const t = this.time - L.t0;
        if (t < 0) continue;
        if (t > 140) { this.lanterns.splice(i, 1); continue; }
        const y = L.y + t * L.rise;
        const x = L.x + t * 1.6 + Math.sin(t * 0.4 + L.sway) * 3;
        const z = L.z + Math.cos(t * 0.3 + L.sway) * 3;
        const fl = 0.8 + 0.2 * Math.sin(this.time * 9 + L.flick);
        const fade = Math.min(1, t / 3) * (1 - Math.min(1, Math.max(0, (t - 110) / 30)));
        glows.add(x, y, z, 2.6 * fl * fade, 1.1 * fl * fade, 0.3 * fl * fade, 1.2, 0);
        glows.add(x, y, z, 0.5 * fade, 0.2 * fade, 0.05 * fade, 5, 0);
      }
    }
  }

  get active() { return this.time < this.showUntil + 6 || this.queue.length > 0; }
}
