import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';
import { worldUniforms } from '../render/materials.js';
import { MAX_LAMPS } from '../render/lighting.js';

// Rain that catches the light of nearby street lamps, splashes on the ground,
// and steam drifting out of manholes.

export class Weather {
  constructor(lights, { drops = 9000 } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'weather';
    const rand = mulberry32(777);
    this.maxDrops = drops;
    // ---------------- rain streaks
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    const seeds = new Float32Array(drops * 4);
    for (let i = 0; i < drops; i++) { seeds[i * 4] = rand(); seeds[i * 4 + 1] = rand(); seeds[i * 4 + 2] = rand(); seeds[i * 4 + 3] = rand(); }
    g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    g.instanceCount = drops;
    this.rainGeo = g;
    this.rainMat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime, uRain: worldUniforms.uRain, uWind: { value: new THREE.Vector2(2.2, 0.8) }, uFlash: { value: 0 }, uAmb: { value: new THREE.Color(0, 0, 0) }, uBox: { value: new THREE.Vector3(56, 34, 56) }, uFade: { value: new THREE.Vector4(0.3, 2.0, 18.0, 30.0) }, uW: { value: 0.015 }, uGain: { value: 1.8 }, ...pick(lights.uniforms, ['uLampPos', 'uLampCol', 'uLampCount']) },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        #define MAX_LAMPS ${MAX_LAMPS}
        attribute vec4 iSeed;
        uniform float uTime; uniform float uRain; uniform vec2 uWind; uniform float uFlash; uniform vec3 uBox; uniform vec4 uFade; uniform float uW; uniform vec3 uAmb;
        uniform vec4 uLampPos[MAX_LAMPS]; uniform vec3 uLampCol[MAX_LAMPS]; uniform int uLampCount;
        varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main() {
          vec3 box = uBox;
          float speed = 9.0 + iSeed.w * 3.0;
          vec3 vel = vec3(uWind.x, -speed, uWind.y);
          vec3 p = iSeed.xyz * box + vel * uTime;
          vec3 origin = cameraPosition - box * 0.5;
          p = origin + mod(p - origin, box);
          // streak: aligned with velocity, facing the camera
          vec3 dirW = normalize(vel);
          vec3 toCam = normalize(cameraPosition - p);
          vec3 side = normalize(cross(dirW, toCam));
          float len = speed * 0.028;
          vec3 w = p + dirW * (position.y * len) + side * (position.x * uW);
          vec4 mv = viewMatrix * vec4(w, 1.0);
          // light picked up from nearby lamps
          // drops catch the sky: visible by day as grey-silver streaks, not only under lamps
          vec3 lit = vec3(0.05, 0.055, 0.065) + uAmb + vec3(0.6, 0.65, 0.8) * uFlash;
          for (int i = 0; i < MAX_LAMPS; i++) {
            if (i >= uLampCount || i >= 8) break;
            vec3 d = uLampPos[i].xyz - mv.xyz;
            float dd = dot(d, d);
            lit += uLampCol[i] * uLampPos[i].w * 0.0025 / (1.0 + dd * 0.35);
          }
          float dist = -mv.z;
          vA = uRain * smoothstep(uFade.x, uFade.y, dist) * (1.0 - smoothstep(uFade.z, uFade.w, dist)) * step(iSeed.w, uRain * 1.05);
          vCol = lit;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        uniform float uGain;
        varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main() {
          float x = abs(vUv.x - 0.5) * 2.0;
          float a = (1.0 - x * x) * smoothstep(0.0, 0.3, vUv.y) * (1.0 - smoothstep(0.6, 1.0, vUv.y)) * vA;
          gl_FragColor = vec4(vCol * a * uGain, 1.0);
        }`,
    });
    this.rain = new THREE.Mesh(g, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 10;
    this.group.add(this.rain);
    // mid/far rain: the same drops in a much larger box, thinner and fainter,
    // so precipitation fills the streets and the bay instead of a bubble
    this.rainFarMat = this.rainMat.clone();
    this.rainFarMat.uniforms = { ...this.rainMat.uniforms, uBox: { value: new THREE.Vector3(200, 110, 200) }, uFade: { value: new THREE.Vector4(14.0, 26.0, 110.0, 190.0) }, uW: { value: 0.05 }, uGain: { value: 1.0 } };
    this.rainFar = new THREE.Mesh(g, this.rainFarMat);
    this.rainFar.frustumCulled = false;
    this.rainFar.renderOrder = 10;
    this.group.add(this.rainFar);

    // ---------------- splashes on the ground around the camera
    const sp = new THREE.InstancedBufferGeometry();
    const sb = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    sp.index = sb.index;
    sp.setAttribute('position', sb.getAttribute('position'));
    sp.setAttribute('uv', sb.getAttribute('uv'));
    const n = 900;
    const ss = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ss[i * 3] = rand(); ss[i * 3 + 1] = rand(); ss[i * 3 + 2] = rand(); }
    sp.setAttribute('iSeed', new THREE.InstancedBufferAttribute(ss, 3));
    sp.instanceCount = n;
    this.splashMat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime, uRain: worldUniforms.uRain },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 iSeed; uniform float uTime; uniform float uRain;
        varying vec2 vUv; varying float vPh; varying float vA;
        void main() {
          float R = 22.0;
          float cyc = uTime * (3.2 + iSeed.z * 2.0) + iSeed.x * 10.0;
          float k = floor(cyc);
          vPh = fract(cyc);
          vec2 rnd = fract(sin(vec2(k * 12.9898 + iSeed.x * 78.2, k * 4.1414 + iSeed.y * 39.3)) * 43758.5453);
          vec2 xz = cameraPosition.xz + (rnd - 0.5) * 2.0 * R;
          float lx = mod(xz.x, 100.0), lz = mod(xz.y, 100.0);
          bool road = lx < 8.0 || lx > 92.0 || lz < 8.0 || lz > 92.0;
          float y = road ? 0.03 : 0.18;
          if (xz.x > 413.0) y = 0.28;
          float s = 0.025 + vPh * 0.09;
          vec3 p = vec3(xz.x, y, xz.y) + position * s * 2.0;
          vA = uRain * (1.0 - vPh) * (1.0 - vPh) * step(iSeed.z, uRain) * 0.35;
          vUv = uv;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vPh; varying float vA;
        void main() {
          float r = length(vUv - 0.5) * 2.0;
          float ring = smoothstep(0.75, 0.9, r) * (1.0 - smoothstep(0.9, 1.0, r));
          float dot0 = (1.0 - smoothstep(0.0, 0.3, r)) * (1.0 - vPh * 3.0);
          gl_FragColor = vec4(vec3(0.35, 0.37, 0.4) * (ring + max(dot0, 0.0)) * vA, 1.0);
        }`,
    });
    this.splashes = new THREE.Mesh(sp, this.splashMat);
    this.splashes.frustumCulled = false;
    this.group.add(this.splashes);

    // ---------------- manhole steam (soft billboards)
    this.steamMat = new THREE.ShaderMaterial({
      uniforms: { uTime: worldUniforms.uTime },
      transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 iVent; uniform float uTime;
        varying vec2 vUv; varying float vA; varying float vSeed;
        void main() {
          float life = fract(uTime * 0.12 + iVent.w);
          vec3 c = iVent.xyz + vec3(sin(iVent.w * 40.0) * 0.4 + life * 1.8, life * 7.5, cos(iVent.w * 30.0) * 0.4 + life * 0.8);
          float size = 1.2 + life * 5.0;
          vec4 mv = viewMatrix * vec4(c, 1.0);
          mv.xy += position.xy * size;
          vA = smoothstep(0.0, 0.15, life) * (1.0 - life) * 0.32;
          vSeed = iVent.w;
          vUv = uv;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vA; varying float vSeed;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main() {
          vec2 q = vUv - 0.5;
          float r = length(q) * 2.0;
          float cloud = n(q * 4.0 + vSeed * 20.0) * 0.6 + n(q * 9.0 - vSeed * 13.0) * 0.4;
          float a = (1.0 - smoothstep(0.3, 1.0, r)) * cloud * vA;
          gl_FragColor = vec4(vec3(0.5, 0.46, 0.42) * 0.55, a);
        }`,
    });
  }

  setVents(vents) {
    const per = 7;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    const a = new Float32Array(vents.length * per * 4);
    vents.forEach((v, i) => {
      for (let k = 0; k < per; k++) {
        const o = (i * per + k) * 4;
        a[o] = v.x; a[o + 1] = 0.1; a[o + 2] = v.z; a[o + 3] = k / per + i * 0.137;
      }
    });
    g.setAttribute('iVent', new THREE.InstancedBufferAttribute(a, 4));
    g.instanceCount = vents.length * per;
    const m = new THREE.Mesh(g, this.steamMat);
    m.frustumCulled = false;
    m.renderOrder = 9;
    this.group.add(m);
  }

  update(flash) {
    this.rainMat.uniforms.uFlash.value = flash;
  }
}

function pick(obj, keys) {
  const o = {};
  for (const k of keys) o[k] = obj[k];
  return o;
}
