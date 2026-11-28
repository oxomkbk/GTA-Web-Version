import * as THREE from 'three';

// ----------------------------------------------------------------------------
// Snowfall. Flakes live in a box that wraps around the camera, so the field
// is endless but only a fixed pool is ever drawn. Three depth bands share the
// pool: big soft flakes close to the lens (bokeh), mid flakes that read as
// snow, and fine far flakes that turn into a veil. Each flake has its own
// size, fall speed, flutter frequency and phase; wind gusts push the whole
// field sideways. Flakes are lit by the sky ambient, catch warm light near
// the street lamps (uLamp) and fade into the fog with distance.
// ----------------------------------------------------------------------------

const BOX = new THREE.Vector3(110, 60, 110);

export class Snowfall {
  constructor(count = 26000) {
    this.count = count;
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.getAttribute('position'));
    g.setAttribute('uv', base.getAttribute('uv'));
    const a = new Float32Array(count * 4), b = new Float32Array(count * 4);
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < count; i++) {
      // depth band: 12% close, 48% mid, 40% far (position bias toward the camera)
      const band = rnd();
      const k = band < 0.12 ? 0.18 : band < 0.6 ? 0.55 : 1.0;
      a[i * 4] = rnd(); a[i * 4 + 1] = rnd(); a[i * 4 + 2] = rnd(); void k;
      // radius (m): real flakes are about a centimetre; the band decides the
      // wrap box, the size stays physical so nothing turns into a bokeh disc
      a[i * 4 + 3] = band < 0.12 ? 0.0141 + rnd() * 0.01 : band < 0.6 ? 0.0091 + rnd() * 0.005 : 0.006 + rnd() * 0.003;
      b[i * 4] = 0.55 + rnd() * 0.9;      // fall speed
      b[i * 4 + 1] = 0.4 + rnd() * 1.6;   // flutter frequency
      b[i * 4 + 2] = rnd() * 6.283;       // phase
      b[i * 4 + 3] = 0.25 + rnd() * 0.9;  // flutter amplitude
    }
    g.setAttribute('aA', new THREE.InstancedBufferAttribute(a, 4));
    g.setAttribute('aB', new THREE.InstancedBufferAttribute(b, 4));
    g.instanceCount = count;
    this.uniforms = {
      uTime: { value: 0 }, uAmount: { value: 0 }, uWind: { value: new THREE.Vector2(0.6, 0.2) },
      uCam: { value: new THREE.Vector3() }, uBox: { value: BOX.clone() },
      uAmb: { value: new THREE.Color(0.5, 0.55, 0.65) }, uLamp: { value: 0 }, uFogCol: { value: new THREE.Color() }, uFogD: { value: 0.003 },
      uSpeed: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */`
        attribute vec4 aA; attribute vec4 aB;
        uniform float uTime, uAmount, uSpeed; uniform vec2 uWind; uniform vec3 uCam, uBox;
        uniform vec3 uAmb, uFogCol; uniform float uLamp, uFogD;
        varying vec2 vUv; varying float vA; varying vec3 vCol;
        void main() {
          float idx = float(gl_InstanceID);
          // density: hide part of the pool for lighter snowfall
          if (fract(idx * 0.6180339) > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
          float storm = clamp(uSpeed - 1.0, 0.0, 1.0);
          float t = uTime * uSpeed;
          // each depth band wraps in its own box so close flakes stay close
          float kb = aA.w > 0.014 ? 0.16 : aA.w > 0.009 ? 0.5 : 1.0;
          vec3 box = uBox * vec3(kb, max(kb, 0.45), kb);
          vec3 p = aA.xyz * box;
          p.y -= t * aB.x;
          p.x += t * uWind.x * (0.6 + aB.x * 0.5) + sin(t * aB.y + aB.z) * aB.w;
          p.z += t * uWind.y * (0.6 + aB.x * 0.5) + cos(t * aB.y * 0.8 + aB.z) * aB.w * 0.7;
          // wrap around the camera
          vec3 rel = mod(p - uCam + box * 0.5, box) - box * 0.5;
          vec3 w = uCam + rel;
          vec4 mv = viewMatrix * vec4(w, 1.0);
          float dist = -mv.z;
          float r = aA.w;
          // never thinner than ~1.2 px so far flakes stay smooth, not aliased
          float pxSize = 1.2 * dist / (projectionMatrix[1][1] * 600.0);
          float size = max(r, pxSize);
          mv.xy += position.xy * size * 2.0;
          vUv = uv;
          float near = smoothstep(0.9, 2.6, dist);
          vA = near * (r / size) * (r / size) * exp(-dist * uFogD * 0.6) * 1.15 * (1.0 + storm * 0.8);
          float warm = uLamp * exp(-dist * 0.01);
          vCol = uAmb * 1.25 + vec3(1.0, 0.78, 0.5) * warm * 0.35;
          vCol = mix(vCol, uFogCol * 1.4, 1.0 - exp(-dist * uFogD));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vUv; varying float vA; varying vec3 vCol;
        void main() {
          vec2 q = (vUv - 0.5) * 2.0;
          float r2 = dot(q, q);
          float a = exp(-r2 * 4.5) * vA;
          if (a < 0.003) discard;
          gl_FragColor = vec4(vCol, a);
        }`,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
    this.mesh.name = 'snowfall';
    this.mesh.visible = false;
  }

  update(dt, cam, a) {
    const amt = Math.min(1, a.snowFall ?? 0);
    this.mesh.visible = amt > 0.01;
    if (!this.mesh.visible) return;
    const U = this.uniforms;
    U.uTime.value += dt;
    U.uAmount.value = amt;
    const w = a.wind ?? 0.3;
    const gust = 0.75 + 0.25 * Math.sin(U.uTime.value * 0.37) * Math.sin(U.uTime.value * 0.11 + 1.3);
    U.uWind.value.set(0.6 + w * 6 * gust, 0.2 + w * 2.2 * gust);
    U.uSpeed.value = 1 + w * 0.6;
    U.uCam.value.copy(cam.position);
    if (a.hemiSky) U.uAmb.value.setRGB(...a.hemiSky.map((v) => Math.min(1.2, v * 2.2 + 0.05)));
    U.uLamp.value = a.lampScale ?? 0;
    if (a.fog) U.uFogCol.value.setRGB(...a.fog);
    U.uFogD.value = a.fogDensity ?? 0.003;
  }
}
