import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUniforms } from '../render/materials.js';
import { injectCityLights } from '../render/lighting.js';
import { mulberry32 } from '../core/util.js';

// ----------------------------------------------------------------------------
// Aurora Lake (极光湖谷): a northern valley built for the night sky.
//
// A frozen lake lies in a bowl of snowfields; pine forest climbs the lower
// slopes and ranges of snow-covered mountains close the horizon in every
// direction, highest to the north where the aurora rises. A few cabins with
// warm windows sit along the shore: the only warm light in a cold palette.
//
// It lives 30 km from the city (nothing of the city reaches it) and is
// entered by the aurora, winter-aurora and starry-night experiences.
//
// The lake is a mirror: it uses the engine's planar reflection for stars,
// mountains and trees, and reflects the aurora (an accumulated screen-space
// layer) by projecting the mirrored view ray back onto the screen.
// ----------------------------------------------------------------------------

export const LAKE_C = new THREE.Vector3(0, 0, -30000);
const LAKE_RX = 380, LAKE_RZ = 260;   // lake ellipse (m)
const ICE_Y = 0.02;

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

export class AuroraLake {
  constructor(app) {
    this.app = app;
    this.active = false;
    this.root = null;
    this.hidden = [];
    const rand = mulberry32(7171);
    const n = vnoise2(rand);
    this.fbm = (x, y, o = 5) => { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * n(x * f, y * f); a *= 0.5; f *= 2.03; } return s; };
    this.ridge = (x, y) => { let s = 0, a = 0.55, f = 1; for (let i = 0; i < 5; i++) { const r = 1 - Math.abs(n(x * f, y * f) * 2 - 1); s += a * r * r; a *= 0.5; f *= 2.1; } return s; };
  }

  // terrain height in lake-local metres
  lakeDist(x, z) {
    // signed-ish distance outside the lake ellipse (0 on the shore)
    const e = Math.hypot(x / LAKE_RX, z / LAKE_RZ);
    return (e - 1) * Math.min(LAKE_RX, LAKE_RZ);
  }

  height(x, z) {
    const d = this.lakeDist(x, z);
    if (d < 0) return -2.5 + Math.max(d, -40) * 0.02;
    const r = Math.hypot(x, z);
    const north = THREE.MathUtils.smoothstep(-z / (r + 1), -0.3, 0.9);   // the range rises highest to the north
    const shore = THREE.MathUtils.smoothstep(d, 0, 60) * 2.5;
    const hills = THREE.MathUtils.smoothstep(d, 20, 900) * (40 + 70 * this.fbm(x * 0.002 + 3, z * 0.002, 4));
    const mtn = THREE.MathUtils.smoothstep(d, 500, 2600) * this.ridge(x * 0.00042 + 11, z * 0.00042 + 5) * (520 + 520 * north);
    const detail = this.fbm(x * 0.02, z * 0.02, 3) * 4 * THREE.MathUtils.smoothstep(d, 5, 80);
    return shore + hills + mtn + detail;
  }

  build() {
    const root = new THREE.Group();
    root.name = 'auroraLake';
    root.position.copy(LAKE_C);
    const L = this.app.lights;
    const lit = (m) => { m.onBeforeCompile = (sh) => injectCityLights(sh, L); m.customProgramCacheKey = () => 'lake|' + m.type + (m.vertexColors ? 'v' : ''); return m; };

    // ---- terrain: one grid, dense at the lake and sparse at the horizon
    const S = 300, EXT = 7000;
    const warp = (t) => Math.sign(t) * Math.pow(Math.abs(t), 2.4) * EXT;
    const pos = new Float32Array((S + 1) * (S + 1) * 3), col = new Float32Array((S + 1) * (S + 1) * 3);
    for (let j = 0; j <= S; j++) for (let i = 0; i <= S; i++) {
      const x = warp(i / S * 2 - 1), z = warp(j / S * 2 - 1);
      const k = (j * (S + 1) + i) * 3;
      pos[k] = x; pos[k + 1] = this.height(x, z); pos[k + 2] = z;
    }
    const idx = [];
    for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = j * (S + 1) + i, b = a + 1, c = a + S + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    tg.setIndex(idx);
    tg.computeVertexNormals();
    const nrm = tg.attributes.normal;
    for (let v = 0; v < pos.length / 3; v++) {
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      const ny = nrm.getY(v);
      // snow holds on gentle slopes; cliffs and wind-scoured ridges show rock
      const patch = this.fbm(x * 0.01 + 7, z * 0.01, 3);
      const rock = THREE.MathUtils.smoothstep(0.84 - patch * 0.12, 0.62, ny) * THREE.MathUtils.smoothstep(y, 15, 60);
      const shoreSand = 1 - THREE.MathUtils.smoothstep(this.lakeDist(x, z), 0, 6);
      const snow = [0.8, 0.84, 0.92], stone = [0.17, 0.17, 0.19], beach = [0.42, 0.44, 0.5];
      for (let c = 0; c < 3; c++) {
        let v0 = snow[c] * (0.9 + 0.1 * patch);
        v0 = v0 + (stone[c] - v0) * rock;
        v0 = v0 + (beach[c] - v0) * shoreSand * 0.5;
        col[v * 3 + c] = v0;
      }
    }
    tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    // snow surface detail: wind ripples (sastrugi) in the normal and soft
    // tonal drift
    const snowMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, envMapIntensity: 0.6 });
    const snowU = { uAuroraS: this.app.sky.uniforms.uAurora, uSnowTime: worldUniforms.uTime };
    snowMat.onBeforeCompile = (sh) => {
      injectCityLights(sh, L);
      Object.assign(sh.uniforms, snowU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvTW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vTW;
        float sh21(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float sn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(sh21(i), sh21(i + vec2(1, 0)), f.x), mix(sh21(i + vec2(0, 1)), sh21(i + 1.0), f.x), f.y); }
        uniform float uAuroraS, uSnowTime;
        float drift(vec2 p){ vec2 q = vec2(p.x * 0.9 + p.y * 0.45, p.y * 0.3 - p.x * 0.2); return sn(q * 0.35) * 0.6 + sn(q * 1.3) * 0.3 + sn(p * 4.0) * 0.1; }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float camD = length(cameraPosition - vTW);
          diffuseColor.rgb *= 0.86 + 0.16 * sn(vTW.xz * 0.012) + 0.08 * sn(vTW.xz * 0.08) + 0.05 * sn(vTW.xz * 0.6) * (1.0 - smoothstep(10.0, 60.0, camD));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            float k = 1.0 - smoothstep(20.0, 260.0, camD);
            float e = 0.15;
            float h0 = drift(vTW.xz), hx = drift(vTW.xz + vec2(e, 0.0)), hz = drift(vTW.xz + vec2(0.0, e));
            vec3 g = vec3(-(hx - h0) / e, 0.0, -(hz - h0) / e) * 0.6 * k;
            normal = normalize(normal + (viewMatrix * vec4(g, 0.0)).xyz);
          }`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          {
            // the snowfield takes the colour of the aurora overhead
            reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.08, 0.55, 0.32) * uAuroraS * 0.035 * max(dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), 0.0);
            // the curtains ahead light the faces of the wind ripples turned toward them
            vec3 Lv = normalize(vec3(0.0, 0.5, -1.0));
            reflectedLight.directDiffuse += diffuseColor.rgb * vec3(0.06, 0.42, 0.26) * uAuroraS * 0.09 * pow(max(dot(normal, Lv), 0.0), 2.0);
            // ice crystals: tiny glints that twinkle as the eye moves; only
            // near the camera, where a crystal still covers a pixel
            float near = 1.0 - smoothstep(6.0, 28.0, camD);
            if (near > 0.0) {
              vec2 cell = floor(vTW.xz / 0.07);
              float hsh = sh21(cell + 17.0);
              float view = sh21(cell + floor(cameraPosition.xz * 3.0 + cameraPosition.y * 5.0) * 0.013 + floor(uSnowTime * 2.0) * 0.17);
              float glint = step(0.985, hsh) * step(0.55, view) * near;
              vec2 f = fract(vTW.xz / 0.07) - 0.5;
              glint *= exp(-dot(f, f) * 18.0);
              reflectedLight.directSpecular += vec3(0.75, 0.85, 1.0) * glint * 1.6;
            }
          }`)
        ;
    };
    snowMat.customProgramCacheKey = () => 'lakeSnow-v2';
    const terrain = new THREE.Mesh(tg, snowMat);
    terrain.receiveShadow = true;
    terrain.name = 'lakeTerrain';
    root.add(terrain);

    // ---- the frozen lake
    const lakeG = new THREE.CircleGeometry(1, 128).rotateX(-Math.PI / 2).scale(LAKE_RX + 8, 1, LAKE_RZ + 8);
    const sky = this.app.sky.uniforms;
    const iceU = this.iceU = { uVP: { value: new THREE.Matrix4() }, uReflect: worldUniforms.uReflect, uReflMatrix: worldUniforms.uReflMatrix, uReflOn: worldUniforms.uReflOn, tAurora: sky.tAurora, uAurora: sky.uAurora, uTime: worldUniforms.uTime };
    const ice = new THREE.MeshStandardMaterial({ color: 0x05080d, roughness: 0.08, metalness: 0.0, envMapIntensity: 0.8 });
    ice.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, iceU);
      injectCityLights(sh, L);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vIW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvIW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        uniform sampler2D uReflect, tAurora; uniform mat4 uReflMatrix, uVP; uniform float uReflOn, uAurora, uTime; varying vec3 vIW;
        float ih(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`)
        .replace('#include <opaque_fragment>', `{
          vec3 Vd = normalize(cameraPosition - vIW);
          float fr = 0.03 + 0.97 * pow(1.0 - clamp(Vd.y, 0.0, 1.0), 5.0);
          // ice: faint cracks and wind-polished patches break the mirror
          vec2 q = vIW.xz * 0.05;
          float crack = smoothstep(0.92, 1.0, 1.0 - abs(sin(q.x * 3.1 + sin(q.y * 1.7) * 2.0) * sin(q.y * 2.3 + q.x)));
          float blur = 0.2 + 0.9 * (0.5 + 0.5 * sin(vIW.x * 0.013 + sin(vIW.z * 0.017) * 2.0));
          vec3 refl = vec3(0.0);
          if (uReflOn > 0.5) {
            vec4 rc = uReflMatrix * vec4(vIW.x, 0.0, vIW.z, 1.0);
            refl = textureLod(uReflect, rc.xy / rc.w, blur).rgb;
          }
          // the aurora lives in a screen-space layer: find where the mirrored
          // view ray meets the sky on screen and read it there
          vec3 Rd = reflect(-Vd, vec3(0.0, 1.0, 0.0));
          vec4 sc = uVP * vec4(cameraPosition + Rd * 2000.0, 1.0);
          vec2 suv = sc.xy / sc.w * 0.5 + 0.5;
          float on = sc.w > 0.0 ? smoothstep(0.0, 0.06, suv.x) * smoothstep(1.0, 0.94, suv.x) * smoothstep(0.0, 0.06, suv.y) * smoothstep(1.0, 0.94, suv.y) : 0.0;
          refl += texture2D(tAurora, clamp(suv, 0.0, 1.0)).rgb * uAurora * on * 0.9;
          outgoingLight = outgoingLight * (1.0 - fr * 0.85) + refl * fr * (1.0 - crack * 0.6) + vec3(0.6, 0.7, 0.8) * crack * 0.015;
        }
        #include <opaque_fragment>`);
    };
    ice.customProgramCacheKey = () => 'lakeIce';
    const lake = new THREE.Mesh(lakeG, ice);
    lake.position.y = ICE_Y;
    lake.name = 'lakeIce';
    lake.receiveShadow = true;
    root.add(lake);
    this.ice = lake;

    // ---- pine forest: instanced, snow-laden, on the lower slopes
    const pine = this.pineGeometry(mulberry32(3));
    const rand = mulberry32(99);
    const spots = [];
    for (let k = 0; k < 9000 && spots.length < 2600; k++) {
      const a = rand() * Math.PI * 2, r = 420 + Math.pow(rand(), 1.4) * 2200;
      const x = Math.cos(a) * r * 1.2, z = Math.sin(a) * r;
      const d = this.lakeDist(x, z);
      if (d < 18) continue;
      const y = this.height(x, z);
      if (y > 260) continue;
      // groves, not an even carpet
      if (this.fbm(x * 0.006 + 2, z * 0.006, 3) < 0.46) continue;
      const e = 0.6, gx = (this.height(x + e, z) - y) / e, gz = (this.height(x, z + e) - y) / e;
      if (Math.hypot(gx, gz) > 0.9) continue;
      spots.push([x, y - 0.3, z, 0.7 + rand() * 0.8, rand() * 6.28]);
    }
    const pineMat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
    const pines = new THREE.InstancedMesh(pine, pineMat, spots.length);
    const o = new THREE.Object3D();
    spots.forEach(([x, y, z, s, r], i) => { o.position.set(x, y, z); o.rotation.set(0, r, 0); o.scale.set(s, s * (0.9 + 0.3 * ((i * 7) % 5) / 5), s); o.updateMatrix(); pines.setMatrixAt(i, o.matrix); });
    pines.castShadow = true; pines.receiveShadow = true;
    pines.computeBoundingSphere();
    pines.name = 'lakePines';
    root.add(pines);

    // ---- cabins along the shore: the warm notes in a cold palette
    this.lamps = [];
    const cabins = [];
    const cabinSpots = [[-240, 210, 0.4], [-120, 280, -0.2], [210, 230, -0.6], [330, -60, -1.4], [-360, -20, 1.3], [60, -300, 3.0]];
    for (const [cx0, cz0, yaw] of cabinSpots) {
      const ang = Math.atan2(cz0 / LAKE_RZ, cx0 / LAKE_RX);
      const cx = Math.cos(ang) * (LAKE_RX + 30), cz = Math.sin(ang) * (LAKE_RZ + 30);
      cabins.push(this.cabin(cx, this.height(cx, cz), cz, ang + Math.PI / 2 + yaw * 0.2));
    }
    const wood = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    const cg = mergeGeometries(cabins.map((c) => c.solid));
    const cab = new THREE.Mesh(cg, wood);
    cab.castShadow = true; cab.receiveShadow = true; cab.name = 'lakeCabins';
    root.add(cab);
    const win = new THREE.Mesh(mergeGeometries(cabins.map((c) => c.windows)), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 1.9, 0.9) }));
    win.name = 'lakeWindows';
    root.add(win);
    for (const c of cabins) for (const p of c.lights) this.lamps.push({ x: p.x + LAKE_C.x, y: p.y, z: p.z + LAKE_C.z, color: [1.0, 0.62, 0.32], intensity: -16 });

    root.updateMatrixWorld(true);
    this.root = root;
  }

  // a snow-laden pine: trunk + five jagged tiers, snow on the upper faces
  pineGeometry(rand) {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.18, 0.3, 3.2, 6).translate(0, 1.6, 0);
    parts.push(trunk);
    const tiers = 6;
    for (let k = 0; k < tiers; k++) {
      const t = k / tiers;
      const r = 3.0 * (1 - t) + 0.5, h = 3.6 - t * 1.2, y = 1.6 + t * 9.5;
      const g = new THREE.ConeGeometry(r, h, 9, 1, true);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) {
        if (p.getY(i) < 0) { // jagged, drooping branch tips
          const a = Math.atan2(p.getZ(i), p.getX(i));
          const j = 0.75 + 0.35 * Math.abs(Math.sin(a * 4.5 + k * 1.7)) + 0.12 * rand();
          p.setX(i, p.getX(i) * j); p.setZ(i, p.getZ(i) * j); p.setY(i, p.getY(i) - 0.35 * j);
        }
      }
      g.translate(0, y, 0);
      parts.push(g);
    }
    const geo = mergeGeometries(parts.map((g) => g.toNonIndexed()));
    geo.computeVertexNormals();
    const n = geo.attributes.normal, P = geo.attributes.position;
    const col = new Float32Array(P.count * 3);
    for (let i = 0; i < P.count; i++) {
      const trunkV = P.getY(i) < 1.7 && Math.hypot(P.getX(i), P.getZ(i)) < 0.4;
      const snow = trunkV ? 0 : THREE.MathUtils.smoothstep(n.getY(i), 0.25, 0.75);
      const base = trunkV ? [0.16, 0.11, 0.08] : [0.05, 0.11, 0.08];
      const s = [0.78, 0.82, 0.9];
      for (let c = 0; c < 3; c++) col[i * 3 + c] = base[c] + (s[c] - base[c]) * snow * 0.85;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  }

  cabin(x, y, z, yaw) {
    const W = 7, D = 9, H = 3.2;
    const q = new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const paint = (g, c) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g.toNonIndexed(); };
    const body = paint(new THREE.BoxGeometry(W, H, D).translate(0, H / 2 - 0.3, 0), [0.24, 0.13, 0.08]);
    // gable roof, snow on top
    const roofShape = new THREE.Shape([new THREE.Vector2(-W / 2 - 0.6, 0), new THREE.Vector2(W / 2 + 0.6, 0), new THREE.Vector2(0, 2.6)]);
    const roof = new THREE.ExtrudeGeometry(roofShape, { depth: D + 1, bevelEnabled: false }).translate(0, H - 0.3, -(D + 1) / 2);
    const rp = paint(roof, [0.8, 0.84, 0.92]);
    const chimney = paint(new THREE.BoxGeometry(0.8, 2.4, 0.8).translate(1.6, H + 1.6, -1.5), [0.3, 0.28, 0.27]);
    const solid = mergeGeometries([body, rp, chimney].map((g) => { const h = g.clone(); h.deleteAttribute('uv'); return h; })).applyMatrix4(q);
    const winGs = [];
    for (const [wx, wz, ry] of [[-1.6, D / 2 + 0.02, 0], [1.6, D / 2 + 0.02, 0], [W / 2 + 0.02, 1.5, Math.PI / 2], [-W / 2 - 0.02, -1.5, -Math.PI / 2]]) {
      winGs.push(new THREE.PlaneGeometry(1.1, 1.0).rotateY(ry).translate(wx, 1.5, wz));
    }
    const windows = mergeGeometries(winGs).applyMatrix4(q);
    const lights = [new THREE.Vector3(0, 2.0, D / 2 + 2.2).applyMatrix4(q), new THREE.Vector3(W / 2 + 2, 2.0, 0).applyMatrix4(q)];
    return { solid, windows, lights };
  }

  // ------------------------------------------------------------ enter / exit
  enter() {
    if (this.active) return;
    const app = this.app;
    if (!this.root) this.build();
    const keep = new Set(['sky', 'weather', 'fireworks', 'snowfall', 'lightning', 'skyDecor']);
    this.hidden = [];
    for (const c of app.scene.children) {
      if (c === this.root || c.isLight || c.type === 'Object3D' || keep.has(c.name) || app.isPlayerObject?.(c)) continue;
      this.hidden.push(c);
    }
    app.scene.add(this.root);
    const Lay = app.layout, self = this;
    this.saved = Object.fromEntries(['groundY', 'resolve', 'heightAt', 'segmentBlocked', 'locationName', 'bounds'].map((k) => [k, { own: Object.prototype.hasOwnProperty.call(Lay, k), v: Lay[k] }]));
    const local = (x, z) => [x - LAKE_C.x, z - LAKE_C.z];
    Lay.groundY = (x, z) => { const [lx, lz] = local(x, z); return Math.max(ICE_Y, self.height(lx, lz)); };
    Lay.heightAt = (x, z) => Lay.groundY(x, z);
    Lay.resolve = (p) => p;
    Lay.segmentBlocked = (a, b) => { const steps = Math.ceil(a.distanceTo(b) / 4); for (let s = 1; s <= steps; s++) { const t = s / steps; if (Lay.groundY(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > a.y + (b.y - a.y) * t - 0.3) return t; } return 1; };
    Lay.locationName = () => ({ district: 'Aurora Lake', street: 'Frozen Shore' });
    Lay.bounds = { x0: LAKE_C.x - 1800, x1: LAKE_C.x + 1800, z0: LAKE_C.z - 1400, z1: LAKE_C.z + 1400 };
    this.savedLamps = app.lampSources;
    app.lampSources = this.lamps;
    app.extraReflHide = [this.ice];
    this.active = true;
    this.enforce();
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
    this.active = false;
    const sp = app.game?.views?.find((v) => v.id === 'coraline')?.pos;
    if (sp) app.hero.place(sp.x, sp.z, 0);
    app.heroCam?.reset?.(app.hero);
  }

  // keep the city hidden while we are here (its systems re-show things)
  enforce() {
    if (!this.active) return;
    for (const c of this.hidden) if (!this.app.isPlayerObject?.(c)) c.visible = false;
    const cam = this.app.camera;
    this.iceU.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    // a clear arctic night: thin, dark air (the city's night haze would wash
    // the valley out)
    const f = this.app.scene.fog;
    if (f) { f.color.setRGB(0.018, 0.026, 0.045); if (f.isFogExp2) f.density = Math.min(f.density, 0.0005); }
  }
}
