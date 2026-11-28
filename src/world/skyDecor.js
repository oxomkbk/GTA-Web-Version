import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';
import { CLIFF_C } from './sunsetCliffs.js';
import { LAKE_C } from './auroraLake.js';

// Decorative life in the sky, each layer gated by the atmosphere (a.lanterns,
// a.balloons, a.fireflies, a.motes):
//   • sky lanterns  — a river of paper lanterns rising from the beach and
//     drifting out over the bay, each a shaped, flickering paper body with a
//     flame at its throat, glowing and reflected in the water
//   • hot-air balloons — striped envelopes far over the city and bay, lit by
//     the sun, their burners flaring inside the envelope at dawn and dusk
//   • fireflies — slow blinking sparks near the ground on warm nights
//   • motes — pollen and dust in the air near the eye, catching a low sun
// Everything is animated on the GPU from a closed loop (one draw per layer),
// and every sprite has a pixel-size floor with energy conservation so nothing
// aliases into blocks at distance.

const QUAD = (() => {
  const base = new THREE.PlaneGeometry(1, 1);
  return { index: base.index, position: base.getAttribute('position'), uv: base.getAttribute('uv') };
})();
function quadGeometry(n) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = QUAD.index;
  g.setAttribute('position', QUAD.position);
  g.setAttribute('uv', QUAD.uv);
  g.instanceCount = n;
  return g;
}

const LANTERN_LIFE = 420;

export class SkyDecor {
  constructor(app) {
    this.app = app;
    this.rand = mulberry32(4242);
    this.group = new THREE.Group();
    this.group.name = 'skyDecor';
    this.shared = { uTime: { value: 0 }, uPx: { value: 0.001 }, uFog: app.fogUniform || { value: 0.002 } };
    this.amt = { lanterns: 0, balloons: 0, fireflies: 0, motes: 0 };
    this.buildLanterns();
    this.buildBalloons();
    this.buildFireflies();
    this.buildMotes();
    app.scene.add(this.group);
  }

  // ------------------------------------------------------------ lanterns
  buildLanterns(N = 420) {
    const r = this.rand;
    const a0 = new Float32Array(N * 4), a1 = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) {
      // released along the festival beach and the pier
      a0.set([r.range(380, 560), r.range(-260, 560), r(), (i * 0.6180339) % 1], i * 4);
      a1.set([r.range(0.7, 1.35), r.range(0.7, 1.3), r.range(0.85, 1.25), r()], i * 4);
    }
    const g = quadGeometry(N);
    g.setAttribute('aL0', new THREE.InstancedBufferAttribute(a0, 4));
    g.setAttribute('aL1', new THREE.InstancedBufferAttribute(a1, 4));
    this.lu = { ...this.shared, uOrigin: { value: new THREE.Vector3() }, uAmount: { value: 0 }, uWind: { value: new THREE.Vector2(1.5, 0.45) }, uLife: { value: LANTERN_LIFE }, uGain: { value: 1 } };
    const m = new THREE.ShaderMaterial({
      uniforms: this.lu,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec4 aL0, aL1;
        uniform float uTime, uPx, uFog, uAmount, uLife, uGain; uniform vec2 uWind; uniform vec3 uOrigin;
        varying vec2 vQ; varying vec3 vCol; varying float vE; varying float vFar; varying float vSeed;
        void main() {
          float show = step(aL0.w, uAmount);
          float age = mod(uTime + aL0.z * uLife, uLife);
          float fade = smoothstep(0.0, 10.0, age) * (1.0 - smoothstep(uLife * 0.75, uLife, age)) * show;
          // rise fast off the beach, then slow and drift with the wind
          float h = aL1.x * (age * 0.75 + 18.0 * (1.0 - exp(-age / 25.0)));
          vec3 p = uOrigin + vec3(aL0.x, 1.5, aL0.y) + vec3(uWind.x, 0.0, uWind.y) * age * aL1.y + vec3(0.0, h, 0.0);
          p.xz += vec2(sin(age * 0.21 + aL0.z * 40.0), cos(age * 0.17 + aL0.z * 23.0)) * 5.0;
          vec3 toC = cameraPosition - p;
          float dist = length(toC);
          if (fade < 0.002 || dist < 1.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // body ~1.0 x 1.3 m; never smaller than ~2.4 px across
          float size = aL1.z;
          float w = max(size, dist * uPx * 2.4);
          vE = pow(clamp(size / w, 0.0, 1.0), 1.6);
          vFar = smoothstep(1.0, 2.2, w / size); // 0: shaped lantern, 1: a soft point of light
          vec3 rt = normalize(vec3(toC.z, 0.0, -toC.x));
          vec3 up = vec3(0.0, 1.0, 0.0);
          // the quad holds the body plus its halo (3 body widths)
          vec3 wp = p + rt * position.x * w * 3.0 + up * position.y * w * 3.0;
          vQ = position.xy * 3.0; // body units: |x| < 0.5, |y| < 0.65
          float fl = 0.85 + 0.15 * sin(uTime * 7.0 + aL0.z * 90.0) * sin(uTime * 11.3 + aL0.z * 31.0);
          vec3 hue = mix(vec3(1.0, 0.46, 0.13), vec3(1.0, 0.3, 0.12), step(0.8, aL1.w));
          hue = mix(hue, vec3(1.0, 0.62, 0.3), step(0.93, aL1.w));
          vCol = hue * fade * fl * uGain * exp(-uFog * dist * 0.25);
          vSeed = aL0.z;
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying vec3 vCol; varying float vE; varying float vFar; varying float vSeed;
        void main() {
          vec2 q = vQ;
          float y = q.y / 1.3 + 0.5;                  // 0 at the throat .. 1 at the crown
          float hw = mix(0.34, 0.5, clamp(y, 0.0, 1.0)) * (1.0 - 0.25 * smoothstep(0.85, 1.05, y));
          float aa = fwidth(q.x) * 1.2 + 1e-4;
          float body = smoothstep(hw + aa, hw - aa, abs(q.x)) * smoothstep(-aa, aa, y) * smoothstep(1.05 + aa, 1.05 - aa, y);
          // paper lit from the flame below: bright at the throat, warm at the crown, faint seams
          float glow = 0.55 + 1.6 * exp(-y * 3.2);
          float seams = 1.0 - 0.22 * smoothstep(0.75, 1.0, abs(sin(q.x / max(hw, 0.05) * 3.1416 * 1.5)));
          vec3 paper = vCol * glow * seams * (0.9 + 0.2 * sin(y * 9.0 + vSeed * 20.0));
          vec2 fq = vec2(q.x / 0.07, (y + 0.04) / 0.05);
          float flame = exp(-dot(fq, fq)); // (pow() of a negative base is NaN in GLSL)
          float r2 = dot(q, q);
          float halo = exp(-r2 * 1.1) * 0.22 + exp(-r2 * 6.0) * 0.35;
          vec3 near = paper * body * 2.2 + vec3(1.0, 0.85, 0.55) * flame * 5.0 * vCol.r + vCol * halo;
          // far away the lantern becomes a soft warm point (no shape to alias)
          vec3 far = vCol * (exp(-r2 * 7.0) * 4.0 + exp(-r2 * 1.4) * 0.35);
          vec3 c = mix(near, far, vFar) * vE * smoothstep(1.5, 1.2, max(abs(q.x), abs(q.y)));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    m.extensions = { derivatives: true };
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'skyLanterns';
    this.lanterns = mesh;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------ balloons
  buildBalloons() {
    // envelope: an inverted teardrop lathe, ~19 m across and 26 m tall,
    // with a throat at the bottom; uv.x runs round the gores, uv.y up
    const prof = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const y = t * 26;
      const r = t < 0.12 ? 2.2 + t / 0.12 * 2.0 : t < 0.72 ? 4.2 + Math.sin((t - 0.12) / 0.6 * Math.PI / 2) * 5.4 : 9.6 * Math.sqrt(Math.max(0, 1 - Math.pow((t - 0.72) / 0.28, 2)));
      prof.push(new THREE.Vector2(Math.max(r, 0.01), y));
    }
    const env = new THREE.LatheGeometry(prof, 32);
    const basket = new THREE.BoxGeometry(1.6, 1.2, 1.6);
    basket.translate(0, -4.0, 0);
    const ropes = new THREE.CylinderGeometry(0.05, 0.05, 4.4, 4, 1, true);
    ropes.translate(0, -1.6, 0);
    const kind = (geo, k) => geo.setAttribute('aPart', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count).fill(k), 1));
    kind(env, 0); kind(basket, 1); kind(ropes, 1);
    const merge = (list) => {
      const g = new THREE.BufferGeometry();
      const names = ['position', 'normal', 'uv', 'aPart'];
      const arrays = names.map(() => []); const idx = []; let off = 0;
      for (const geo of list) {
        const gi = geo.index ? geo.index.array : [...Array(geo.attributes.position.count).keys()];
        names.forEach((n, k) => arrays[k].push(...geo.attributes[n].array));
        for (const v of gi) idx.push(v + off);
        off += geo.attributes.position.count;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(arrays[0], 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(arrays[1], 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(arrays[2], 2));
      g.setAttribute('aPart', new THREE.Float32BufferAttribute(arrays[3], 1));
      g.setIndex(idx);
      return g;
    };
    const geo = merge([env, basket, ropes]);
    const SCHEMES = [
      [[0.85, 0.12, 0.1], [0.98, 0.78, 0.18], 0], [[0.1, 0.28, 0.75], [0.95, 0.95, 0.92], 1], [[0.95, 0.45, 0.1], [0.55, 0.12, 0.45], 0],
      [[0.12, 0.55, 0.35], [0.98, 0.85, 0.3], 2], [[0.9, 0.3, 0.5], [0.98, 0.92, 0.85], 1], [[0.25, 0.15, 0.55], [0.95, 0.55, 0.15], 2],
      [[0.98, 0.82, 0.2], [0.85, 0.15, 0.12], 1], [[0.1, 0.6, 0.75], [0.98, 0.98, 0.95], 0], [[0.75, 0.1, 0.2], [0.1, 0.1, 0.15], 2],
      [[0.95, 0.6, 0.15], [0.2, 0.4, 0.8], 0], [[0.5, 0.2, 0.6], [0.95, 0.85, 0.55], 1],
    ];
    const N = SCHEMES.length, r = this.rand;
    const c1 = new Float32Array(N * 4), c2 = new Float32Array(N * 4);
    this.balloonState = [];
    for (let i = 0; i < N; i++) {
      const s = SCHEMES[i];
      c1.set([...s[0], r()], i * 4); c2.set([...s[1], s[2]], i * 4);
      // spread over a wide ring around the bay, at varied heights and distances
      // most fly as a fiesta over the hills behind the skyline (seen from the
      // bay and the beach); a few stray out over the water and the suburbs
      const fiesta = i < 8;
      const ang = fiesta ? r.range(2.5, 3.8) : (i / N) * Math.PI * 2 + r() * 0.4, rad = fiesta ? r.range(500, 1500) : r.range(600, 1800);
      this.balloonState.push({ x: 300 + Math.cos(ang) * rad, z: 60 + Math.sin(ang) * rad, y: fiesta ? r.range(110, 380) : r.range(90, 460), vx: r.range(0.8, 2.0), vz: r.range(-0.5, 0.5), bob: r() * 6.28, spin: r() * 6.28, scale: r.range(0.95, 1.3), seed: r() });
    }
    geo.setAttribute('aCol1', new THREE.InstancedBufferAttribute(c1, 4));
    geo.setAttribute('aCol2', new THREE.InstancedBufferAttribute(c2, 4));
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide });
    this.bu = { uTime: this.shared.uTime, uBurn: { value: 0 } };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.bu);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec4 aCol1, aCol2; attribute float aPart; varying vec4 vC1, vC2; varying vec2 vBUv; varying float vPart;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvC1 = aCol1; vC2 = aCol2; vBUv = uv; vPart = aPart;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTime, uBurn; varying vec4 vC1, vC2; varying vec2 vBUv; varying float vPart;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            float gore = floor(vBUv.x * 16.0);
            float alt = mod(gore, 2.0);
            float pat = vC2.w;
            vec3 c = vC1.rgb;
            if (pat < 0.5) c = mix(vC1.rgb, vC2.rgb, alt);                                        // alternating gores
            else if (pat < 1.5) c = mix(vC1.rgb, vC2.rgb, step(0.55, vBUv.y) * step(vBUv.y, 0.75)); // a crown band
            else c = mix(vC1.rgb, vC2.rgb, step(0.5, fract(vBUv.x * 8.0 + vBUv.y * 2.0)));         // spiral
            c = mix(c, vec3(0.08), smoothstep(0.1, 0.0, vBUv.y));                                   // scorched throat
            diffuseColor.rgb = vPart > 0.5 ? vec3(0.32, 0.22, 0.13) : c;
          }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          if (vPart < 0.5) {
            // the burner flares in bursts, lighting the envelope from inside
            float t = uTime * 0.35 + vC1.w * 37.0;
            float on = smoothstep(0.55, 0.7, sin(t) * 0.5 + 0.5 + 0.25 * sin(t * 3.1));
            float fl = 0.8 + 0.2 * sin(uTime * 23.0 + vC1.w * 9.0);
            totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.62, 0.3) * uBurn * (0.25 + on * fl * 1.6) * (0.35 + 0.65 * exp(-vBUv.y * 2.5));
          }`);
    };
    mat.customProgramCacheKey = () => 'balloon-v1';
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    mesh.frustumCulled = false; mesh.name = 'balloons';
    mesh.castShadow = false; mesh.receiveShadow = false;
    this.balloons = mesh;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------ fireflies / motes
  glowLayer(N, name, { box, col, size, blink, forward }) {
    const r = this.rand, a = new Float32Array(N * 4);
    for (let i = 0; i < N; i++) a.set([r() * box[0], r() * box[1], r() * box[2], (i * 0.6180339) % 1], i * 4);
    const g = quadGeometry(N);
    g.setAttribute('aP', new THREE.InstancedBufferAttribute(a, 4));
    const u = { ...this.shared, uAmount: { value: 0 }, uBox: { value: new THREE.Vector3(...box) }, uCol: { value: new THREE.Color(...col) }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uY0: { value: 0 } };
    const m = new THREE.ShaderMaterial({
      uniforms: u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      defines: { BLINK: blink ? 1 : 0, FORWARD: forward ? 1 : 0 },
      vertexShader: /* glsl */`
        attribute vec4 aP;
        uniform float uTime, uPx, uAmount, uY0; uniform vec3 uBox, uCol, uSun;
        varying vec2 vQ; varying vec3 vCol;
        void main() {
          float seed = aP.w;
          if (seed > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          // wander, then wrap into a box that travels with the camera
          vec3 p = aP.xyz + vec3(sin(uTime * 0.31 + seed * 61.0) * 2.0 + uTime * 0.35, sin(uTime * 0.47 + seed * 17.0) * 0.8, cos(uTime * 0.27 + seed * 29.0) * 2.0);
          vec3 c = vec3(cameraPosition.x, 0.0, cameraPosition.z) - uBox * vec3(0.5, 0.0, 0.5);
          p.xz = c.xz + mod(p.xz - c.xz, uBox.xz);
          p.y = uY0 + p.y;
          vec3 toC = cameraPosition - p;
          float dist = length(toC);
          float k = (1.0 - smoothstep(uBox.x * 0.3, uBox.x * 0.5, length(toC.xz))) * smoothstep(2.0, 6.0, dist);
          float b = 1.0;
          #if BLINK
            float ph = fract(uTime * (0.18 + seed * 0.12) + seed * 7.0);
            b = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.22, 0.42, ph));
          #endif
          #if FORWARD
            // pollen lit from behind: bright only when looking toward the sun
            float mu = max(dot(normalize(-toC), uSun), 0.0);
            b = 0.06 + pow(mu, 6.0) * 1.2 + pow(mu, 40.0) * 3.0;
            b *= 0.6 + 0.4 * sin(uTime * 3.0 + seed * 50.0);
          #endif
          float size = ${size.toFixed(3)} * (0.7 + 0.6 * fract(seed * 13.7));
          float w = max(size, dist * uPx * 1.8);
          vCol = uCol * b * k * pow(clamp(size / w, 0.0, 1.0), 1.7);
          if (dot(vCol, vCol) < 1e-8 || dist < 0.3) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          vec4 mv = viewMatrix * vec4(p, 1.0);
          mv.xy += position.xy * w * 4.0;
          vQ = position.xy * 4.0;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vQ; varying vec3 vCol;
        void main() {
          float r2 = dot(vQ, vQ);
          float a = (exp(-r2 * 5.0) + exp(-r2 * 0.9) * 0.12) * smoothstep(4.0, 2.6, r2);
          gl_FragColor = vec4(vCol * a, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = name;
    mesh.layers.set(2); // too small to matter in the planar reflection
    this.group.add(mesh);
    return mesh;
  }

  buildFireflies() {
    this.fireflies = this.glowLayer(900, 'fireflies', { box: [70, 4, 70], col: [2.4, 3.4, 0.6], size: 0.06, blink: true });
  }

  buildMotes() {
    this.motes = this.glowLayer(1600, 'motes', { box: [30, 12, 30], col: [1, 1, 1], size: 0.026, forward: true });
  }

  // ------------------------------------------------------------ frame
  update(dt, time, a, camera, pxScale) {
    // lanterns and balloons belong to wherever the viewer is: the city, or a
    // far destination (the cliffs, the aurora lake)
    const app = this.app, dest = app.auroraLake?.active ? app.auroraLake : app.cliffs?.active ? app.cliffs : null;
    // at a destination the lanterns are released around where the viewer
    // arrived (so they rise into view), the balloon fiesta circles the site
    if (dest !== this.dest || (dest && this.arriveCam.distanceTo(camera.position) > 800)) {
      this.dest = dest; this.arrive = null;
      if (dest) { // ~350 m ahead of where the viewer arrived, so they rise into view
        const f = new THREE.Vector3(); camera.getWorldDirection(f); f.y = 0; f.normalize();
        this.arrive = camera.position.clone().addScaledVector(f, 350);
        this.arriveCam = camera.position.clone();
      }
    }
    const C = dest === app.auroraLake ? LAKE_C : dest ? CLIFF_C : null;
    if (C) {
      const A = this.arrive;
      this.group.position.set(A.x - 470, Math.max(C.y, A.y - 6), A.z - 150);
    } else this.group.position.set(0, 0, 0);
    this.lu.uOrigin.value.copy(this.group.position);
    const ease = (k, target, rate = 0.4) => { this.amt[k] += (target - this.amt[k]) * Math.min(1, dt * rate); return this.amt[k]; };
    const sh = this.shared;
    sh.uTime.value = time;
    sh.uPx.value = pxScale;
    // lanterns
    const L = ease('lanterns', a.lanterns ?? 0);
    this.lu.uAmount.value = L;
    this.lanterns.visible = L > 0.005;
    const wind = a.wind ?? 0.2;
    this.lu.uWind.value.set(1.2 + wind * 2.5, 0.35 + wind * 0.4);
    this.lu.uGain.value = 2.6;
    // balloons: drift slowly downwind, wrap round the bay
    const B = ease('balloons', a.balloons ?? 0);
    this.balloons.visible = B > 0.01;
    if (this.balloons.visible) {
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), e = new THREE.Euler();
      const n = Math.round(this.balloonState.length * Math.min(1, B * 1.05));
      this.balloons.count = Math.max(0, n);
      for (let i = 0; i < this.balloonState.length; i++) {
        const st = this.balloonState[i];
        st.x += st.vx * dt * (0.6 + wind); st.z += st.vz * dt;
        if (st.x > 2600) st.x -= 4200;
        p.set(st.x, st.y + Math.sin(time * 0.05 + st.bob) * 12, st.z);
        e.set(Math.sin(time * 0.13 + st.bob) * 0.03, st.spin + time * 0.004, Math.cos(time * 0.11 + st.bob) * 0.03);
        q.setFromEuler(e);
        s.setScalar(st.scale);
        m.compose(p, q, s);
        this.balloons.setMatrixAt(i, m);
      }
      this.balloons.instanceMatrix.needsUpdate = true;
      // burners show at dawn and dusk; in full day they are lost in sunlight
      const el = a.sunDir?.[1] ?? 0;
      this.bu.uBurn.value = 0.15 + 0.85 * (1 - Math.min(1, Math.max(0, (el - 0.02) / 0.25)));
    }
    // fireflies: on the land, near the ground, around the viewer
    const camH = camera.position.y;
    const F = ease('fireflies', (a.fireflies ?? 0) * (camH - this.group.position.y < 70 ? 1 : 0) * (dest === app.auroraLake ? 0 : 1), 0.6); // no fireflies over the frozen lake
    this.fireflies.visible = F > 0.005 && (dest || camera.position.x < 520);
    this.fireflies.material.uniforms.uAmount.value = F;
    this.fireflies.material.uniforms.uY0.value = Math.max(0.4, camH - 2.2);
    // motes: in the air around the eye, lit by a low sun
    const M = ease('motes', (a.motes ?? 0) * (camH < 120 ? 1 : 0), 0.6);
    this.motes.visible = M > 0.005;
    const mu = this.motes.material.uniforms;
    mu.uAmount.value = M;
    mu.uY0.value = camera.position.y - 7;
    const sd = a.sunDir || [0, 1, 0];
    mu.uSun.value.set(sd[0], sd[1], sd[2]).normalize();
    const sl = a.sunLight || [1, 0.8, 0.6];
    const low = Math.exp(-Math.max(sd[1], 0) * 4);
    mu.uCol.value.setRGB(sl[0] * 1.6 * low, sl[1] * 1.6 * low, sl[2] * 1.6 * low);
  }

  snap(a, camera, pxScale) {
    for (const k of Object.keys(this.amt)) this.amt[k] = a[k] ?? 0;
    this.update(1 / 60, this.shared.uTime.value, a, camera, pxScale);
  }
}
