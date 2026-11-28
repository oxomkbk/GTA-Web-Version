import * as THREE from 'three';
import { fogShared } from '../render/lighting.js';

// Sea mist: thin layers of drifting vapour lying on the bay at dawn, at
// dusk and on still nights. Stacked sheets of slow noise, lit by the sky
// behind them (the same sky-view LUT the haze uses) and glowing toward a low
// sun or moon, thinning toward the shore and away from the camera's own
// position so you can sail or fly through it.

function noiseTexture(N = 256) {
  const d = new Uint8Array(N * N * 4);
  const g = new Float32Array(32 * 32);
  let seed = 9071;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < g.length; i++) g[i] = r();
  const val = (x, y, f) => {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const s = (t) => t * t * (3 - 2 * t);
    const at = (a, b) => g[((a % f) + f) % f + (((b % f) + f) % f) * 32];
    const u = s(xf), v = s(yf);
    return (at(xi, yi) * (1 - u) + at(xi + 1, yi) * u) * (1 - v) + (at(xi, yi + 1) * (1 - u) + at(xi + 1, yi + 1) * u) * v;
  };
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let n = 0, a = 0.5, f = 4;
    for (let o = 0; o < 4; o++) { n += a * val(x / N * f, y / N * f, f); a *= 0.5; f *= 2; }
    const o4 = (x + y * N) * 4;
    d[o4] = d[o4 + 1] = d[o4 + 2] = Math.round(n / 0.9375 * 255); d[o4 + 3] = 255;
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

export class SeaMist {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'seaMist';
    this.amount = 0;
    this.u = {
      tNoise: { value: noiseTexture() },
      uTime: { value: 0 },
      uAmount: { value: 0 },
      uCol: { value: new THREE.Color() },
      uGlowCol: { value: new THREE.Color() },
      uGlowDir: { value: new THREE.Vector3(0, 1, 0) },
      fogSkyLUT: fogShared.fogSkyLUT, uGain: { value: 1 }, uSkyK: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u,
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */`
        varying vec3 vW; attribute float aLayer; varying float vLayer;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vLayer = aLayer; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`
        uniform sampler2D tNoise, fogSkyLUT; uniform float uTime, uAmount, uGain, uSkyK;
        uniform vec3 uCol, uGlowCol, uGlowDir;
        varying vec3 vW; varying float vLayer;
        void main(){
          vec2 p = vW.xz;
          float t = uTime;
          vec2 wind = vec2(t * 1.4, t * 0.5);
          float n1 = texture2D(tNoise, (p + wind) / 900.0 + vLayer * 0.37).r;
          float n2 = texture2D(tNoise, (p - wind * 0.6) / 260.0 + vLayer * 0.71).r;
          float n3 = texture2D(tNoise, (p + wind * 1.7) / 70.0).r;
          float m = smoothstep(0.32, 0.68, n1 * 0.6 + n2 * 0.3 + n3 * 0.1);
          vec3 toC = vW - cameraPosition;
          float dist = length(toC);
          // thins where the camera is (no flat sheet slicing the view) and
          // onto the shore; the far bay melts into the haze
          float nearFade = smoothstep(12.0, 120.0, dist) * smoothstep(0.0, 40.0, abs(toC.y) * 6.0 + dist * 0.2);
          float shore = smoothstep(445.0, 540.0, vW.x);
          float a = m * uAmount * nearFade * shore * (0.9 - vLayer * 0.15);
          if (a < 0.003) discard;
          vec3 dir = toC / max(dist, 1e-3);
          vec3 c = uCol;
          if (uSkyK > 0.0) {
            float az = atan(dir.z, dir.x) / 6.2831853 + 0.5;
            c = mix(c, texture2D(fogSkyLUT, vec2(az, 0.55)).rgb * uGain * 1.1, uSkyK);
          }
          float mu = max(dot(dir, uGlowDir), 0.0);
          c += uGlowCol * (pow(mu, 4.0) * 0.5 + pow(mu, 24.0) * 1.5);
          gl_FragColor = vec4(c, a * 0.8);
        }`,
    });
    // four sheets stacked a few metres apart, centred on the bay
    const layers = [2.6, 5.5, 9.5, 15];
    layers.forEach((h, i) => {
      const g = new THREE.PlaneGeometry(9000, 9000, 1, 1);
      g.rotateX(-Math.PI / 2);
      g.setAttribute('aLayer', new THREE.Float32BufferAttribute([i, i, i, i], 1));
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(4000, h, 0);
      mesh.renderOrder = 3;
      mesh.frustumCulled = false;
      mesh.layers.set(2); // not in the planar reflection
      this.group.add(mesh);
    });
    this.material = mat;
    app.scene.add(this.group);
  }

  update(dt, time, a, amount) {
    const u = this.u;
    this.amount += (amount - this.amount) * Math.min(1, dt * 0.5);
    u.uAmount.value = this.amount;
    this.group.visible = this.amount > 0.01;
    if (!this.group.visible) return;
    u.uTime.value = time;
    const sd = a.sunDir || [0, -1, 0];
    const day = Math.min(1, Math.max(0, (sd[1] + 0.08) / 0.14));
    // mist is lit by the dome: pale and cool, warming toward the sun
    const f = a.fog || [0.1, 0.1, 0.12], h = a.hemiSky || f;
    u.uCol.value.setRGB(f[0] * 0.9 + h[0] * 0.55, f[1] * 0.9 + h[1] * 0.55, f[2] * 0.9 + h[2] * 0.55);
    u.uSkyK.value = day * 0.7;
    u.uGain.value = a.skyGain ?? 0.55;
    const byMoon = sd[1] < -0.04;
    const gd = byMoon ? (a.moonDir || [0, 1, 0]) : sd;
    u.uGlowDir.value.set(gd[0], Math.max(gd[1], 0.02), gd[2]).normalize();
    const sl = byMoon ? (a.rimCol || [0.4, 0.45, 0.6]).map((v) => v * 0.12 * (a.moon ?? 0)) : (a.sunLight || [0, 0, 0]).map((v) => v * 0.1 * Math.exp(-Math.max(sd[1], 0) * 5));
    u.uGlowCol.value.setRGB(sl[0], sl[1], sl[2]);
  }
}
