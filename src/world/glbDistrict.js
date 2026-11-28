import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { worldUniforms } from '../render/materials.js';
import { injectCityLights } from '../render/lighting.js';

// ----------------------------------------------------------------------------
// GLB districts: hand-built city models (Blender exports) played in-engine.
//
//   neon    Neon Sky Dome (霓光天穹.glb), a separate night district: replaces
//           the whole scene, holds deep night, lit by its own neon.
//   solana  Solana Bay rebuilt as a model (assets/district/solana_bay.glb,
//           see docs/CITY_GLB_SPEC.md). Activates automatically when the
//           file exists and replaces only the procedural buildings, streets
//           and props; traffic, pedestrians, missions, ocean, sky and the
//           day/night cycle keep running on the same coordinates.
//
// Real-time treatment shared by both:
//  * static meshes merged per material per 120 m cell (frustum culling kept);
//  * wet ground picks up the engine's planar mirror with Fresnel and
//    roughness blur, scaled by how wet the world is;
//  * bright emissive surfaces near street level become light sources for
//    the clustered city-light rig, so signs and shop windows light streets;
//  * collisions from a top-down height map rendered once from the model:
//    where the highest surface below head height is a back face we are
//    inside a closed solid (a building), so it is blocked.
// ----------------------------------------------------------------------------

const BASE = `${import.meta.env.BASE_URL || '/'}assets/district/`;

export const DISTRICTS = {
  neon: {
    id: 'neon', file: 'neon_sky_dome.glb', scale: 0.35, street: 2.2, y0: 0.02,
    hm: { R: 2048, half: 420, cx: 0, cz: 0 },
    spawn: { x: 0, z: 372, yaw: Math.PI },
    mode: 'night', skipLights: /窗灯/,
    names: (x, z) => ({ district: 'Neon Sky Dome', street: Math.hypot(x, z) < 120 ? 'Sky Dome Plaza' : 'Neon Boulevard' }),
  },
  solana: {
    id: 'solana', file: 'solana_bay.glb', scale: 1, street: 0, y0: 0,
    hm: { R: 3072, half: 760, cx: -30, cz: 0 },
    mode: 'replace', skipLights: /window|窗/i,
    // procedural Solana Bay visuals the model supersedes
    replaces: ['architecture', 'rooftopProps', 'streetProps', 'vegetation', 'distantSkyline', 'scannedProps', 'pierDeck'],
  },
};

const REFL_PARS = /* glsl */`
uniform sampler2D uReflect;
uniform mat4 uReflMatrix;
uniform float uReflOn;
uniform float uWetness;
uniform float uDistY0;
varying vec3 vNW;`;

// flat, street-level surfaces are soaked: darker albedo, water-smoothed
// roughness (so neon and lamps leave long specular streaks)
const WET_FRAG = /* glsl */`
vec3 nFn = normalize(cross(dFdx(vNW), dFdy(vNW)));
float nGround = (abs(nFn.y) > 0.96 && abs(vNW.y - uDistY0) < 0.7) ? 1.0 : 0.0;
float nWet = nGround * clamp(uWetness, 0.0, 1.0);
if (nWet > 0.0) {
  diffuseColor.rgb *= mix(1.0, 0.55, nWet);
  roughnessFactor = clamp(roughnessFactor * mix(1.0, 0.35, nWet), 0.04, 1.0);
}`;

const REFL_FRAG = /* glsl */`
{
  if (uReflOn > 0.5 && nWet > 0.02) {
    vec4 rc = uReflMatrix * vec4(vNW, 1.0);
    vec2 ruv = rc.xy / rc.w + normal.xy * 0.035;
    vec3 Vd = normalize(cameraPosition - vNW);
    float fr = 0.04 + 0.96 * pow(1.0 - clamp(Vd.y, 0.0, 1.0), 5.0);
    // rain-soaked ground: water fills the micro-roughness
    float r = clamp(roughnessFactor, 0.0, 1.0);
    // ripples break the mirror up slightly
    vec2 rip = vec2(sin(vNW.x * 3.1 + vNW.z * 1.7), sin(vNW.z * 2.6 - vNW.x * 1.3)) * 0.0025;
    vec3 refl = textureLod(uReflect, ruv + rip, r * 7.0).rgb;
    float k = clamp((0.18 + fr) * (1.1 - r), 0.0, 0.95) * nWet;
    outgoingLight = outgoingLight * (1.0 - k * 0.6) + refl * k;
  }
}`;

export class GlbDistrict {
  constructor(app, cfg) {
    this.app = app;
    this.cfg = cfg;
    this.uY0 = { value: cfg.y0 };
    this.active = false;
    this.root = null;
    this.loading = null;
    this.hidden = [];
  }

  load() {
    if (!this.loading) this.loading = this._load().catch((e) => { console.warn('district', this.cfg.id, e); this.loading = null; throw e; });
    return this.loading;
  }

  // the file is optional (Solana Bay's model may not exist yet); dev servers
  // answer unknown paths with index.html, so check the content type
  async available() {
    try {
      const r = await fetch(BASE + this.cfg.file, { method: 'HEAD' });
      return r.ok && !/text\/html/.test(r.headers.get('content-type') || '');
    } catch { return false; }
  }

  async _load() {
    const app = this.app, C = this.cfg;
    const gltf = await app.assets.gltf.loadAsync(BASE + C.file);
    const src = gltf.scene;
    src.scale.setScalar(C.scale);
    src.position.y = -C.street * C.scale + C.y0;
    src.updateMatrixWorld(true);

    // ---- materials: mirror reflections on the ground, district env lighting
    const mats = new Set();
    src.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m)); });
    for (const m of mats) this.prepMaterial(m);

    this.lamps = this.extractLights(src);

    // ---- merge static meshes per material per cell
    const CELL = 120;
    const buckets = new Map();
    src.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const g = o.geometry;
      const box = (g.boundingBox || (g.computeBoundingBox(), g.boundingBox)).clone().applyMatrix4(o.matrixWorld);
      const c = box.getCenter(new THREE.Vector3());
      const big = box.max.x - box.min.x > CELL * 2 || box.max.z - box.min.z > CELL * 2;
      const sig = Object.keys(g.attributes).sort().join(',') + (g.index ? 'i' : 'n');
      const key = `${o.material.uuid}|${sig}|${big ? 'big' : `${Math.floor(c.x / CELL)},${Math.floor(c.z / CELL)}`}`;
      if (!buckets.has(key)) buckets.set(key, { mat: o.material, list: [] });
      const gw = g.clone().applyMatrix4(o.matrixWorld);
      for (const k of Object.keys(gw.morphAttributes)) delete gw.morphAttributes[k];
      buckets.get(key).list.push(gw);
    });
    const root = new THREE.Group();
    root.name = `district_${C.id}`;
    let tris = 0;
    for (const { mat, list } of buckets.values()) {
      const geo = list.length === 1 ? list[0] : mergeGeometries(list, false);
      if (!geo) continue;
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3;
      root.add(mesh);
      if (list.length > 1) list.forEach((g) => g.dispose());
    }
    this.root = root;
    this.stats = { draws: root.children.length, tris: Math.round(tris), materials: mats.size };

    this.buildHeightMap();
    if (C.mode === 'night') this.buildEnvironment();
    return this;
  }

  // Turn bright emissive surfaces near street level into light sources for
  // the city light rig: area-weighted samples binned on a 5 m grid.
  extractLights(src) {
    const bins = new Map();
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    src.traverse((o) => {
      if (!o.isMesh || Array.isArray(o.material)) return;
      const m = o.material;
      if (!m.emissive) return;
      const em = m.emissive.clone().multiplyScalar(m.emissiveIntensity ?? 1);
      const lum = em.r * 0.3 + em.g * 0.59 + em.b * 0.11;
      if (lum < 0.25) return;
      if (this.cfg.skipLights?.test(m.name)) return; // individual window glows stay emissive only
      const g = o.geometry, P = g.attributes.position, I = g.index;
      const tri = I ? I.count / 3 : P.count / 3;
      const step = Math.max(1, Math.floor(tri / 400));
      for (let t = 0; t < tri; t += step) {
        const i0 = I ? I.getX(t * 3) : t * 3, i1 = I ? I.getX(t * 3 + 1) : t * 3 + 1, i2 = I ? I.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(P, i0).applyMatrix4(o.matrixWorld);
        b.fromBufferAttribute(P, i1).applyMatrix4(o.matrixWorld);
        c.fromBufferAttribute(P, i2).applyMatrix4(o.matrixWorld);
        const cy = (a.y + b.y + c.y) / 3;
        if (cy > 22 || cy < -1) continue;
        const area = e1.subVectors(b, a).cross(e2.subVectors(c, a)).length() * 0.5 * step;
        const cx = (a.x + b.x + c.x) / 3, cz = (a.z + b.z + c.z) / 3;
        const key = `${Math.floor(cx / 5)},${Math.floor(cy / 5)},${Math.floor(cz / 5)}`;
        let B = bins.get(key);
        if (!B) bins.set(key, (B = { x: 0, y: 0, z: 0, w: 0, r: 0, g: 0, b: 0 }));
        const w = area * Math.min(lum, 6);
        B.x += cx * w; B.y += cy * w; B.z += cz * w; B.w += w;
        B.r += em.r * w; B.g += em.g * w; B.b += em.b * w;
      }
    });
    const lamps = [];
    for (const B of bins.values()) {
      if (B.w < 0.15) continue;
      const mx = Math.max(B.r, B.g, B.b) || 1;
      lamps.push({ x: B.x / B.w, y: B.y / B.w + 0.4, z: B.z / B.w, color: [B.r / mx, B.g / mx, B.b / mx], intensity: -Math.min(26, 4 + Math.sqrt(B.w) * 5), neon: true });
    }
    return lamps;
  }

  prepMaterial(m) {
    if (!m.isMeshStandardMaterial) return;
    m.envMapIntensity = 1.0;
    // glass and metal read as wet, polished surfaces at night
    const prev = m.onBeforeCompile;
    m.onBeforeCompile = (shader, r) => {
      prev?.call(m, shader, r);
      shader.uniforms.uReflect = worldUniforms.uReflect;
      shader.uniforms.uReflMatrix = worldUniforms.uReflMatrix;
      shader.uniforms.uReflOn = worldUniforms.uReflOn;
      shader.uniforms.uWetness = worldUniforms.uWetness;
      shader.uniforms.uDistY0 = this.uY0;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vNW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvNW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + REFL_PARS)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + WET_FRAG)
        .replace('#include <opaque_fragment>', REFL_FRAG + '\n#include <opaque_fragment>');
      // neon signs, shop windows and street lights light the district
      injectCityLights(shader, this.app.lights);
    };
    m.customProgramCacheKey = () => 'glbdist|' + (m.map ? 'm' : '') + (m.normalMap ? 'n' : '') + (m.emissiveMap ? 'e' : '') + (m.transparent ? 't' : '');
    m.needsUpdate = true;
  }

  // top-down height map: R = surface height (0..2.5 m), G = inside a solid
  buildHeightMap() {
    const r = this.app.renderer;
    const tmp = new THREE.Scene();
    tmp.add(this.root);
    tmp.overrideMaterial = new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      vertexShader: 'varying float vY; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vY = w.y; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying float vY; void main(){ float h = vY - ${this.cfg.y0.toFixed(3)}; if (h > 2.1 || h < -1.0) discard;
        gl_FragColor = vec4(clamp(h / 2.5, 0.0, 1.0), gl_FrontFacing ? 0.0 : 1.0, 0.0, 1.0); }`,
    });
    tmp.background = new THREE.Color(0, 0, 0);
    const { R, half, cx, cz } = this.cfg.hm;
    const rt = new THREE.WebGLRenderTarget(R, R);
    const cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 1500);
    cam.position.set(cx, 800, cz); cam.up.set(0, 0, -1); cam.lookAt(cx, 0, cz); cam.updateMatrixWorld();
    const prev = r.getRenderTarget();
    r.setRenderTarget(rt); r.clear(); r.render(tmp, cam);
    const px = new Uint8Array(R * R * 4);
    r.readRenderTargetPixels(rt, 0, 0, R, R, px);
    r.setRenderTarget(prev);
    rt.dispose(); tmp.overrideMaterial.dispose();
    tmp.remove(this.root);
    // R channel height, G channel solid flag, packed per texel
    this.hm = new Uint8Array(R * R);
    this.solid = new Uint8Array(R * R);
    for (let i = 0; i < R * R; i++) { this.hm[i] = px[i * 4]; this.solid[i] = px[i * 4 + 1] > 127 ? 1 : 0; }
    // dilate solids by one texel so thin façades never leak
    const s2 = this.solid.slice();
    for (let y = 1; y < R - 1; y++) for (let x = 1; x < R - 1; x++) {
      const i = y * R + x;
      if (!this.solid[i] && (this.solid[i - 1] || this.solid[i + 1] || this.solid[i - R] || this.solid[i + R])) s2[i] = 1;
    }
    this.solid = s2;
  }

  sample(x, z) {
    const { R, half, cx, cz } = this.cfg.hm;
    const cell = (half * 2) / R;
    const ix = Math.floor((x - (cx - half)) / cell), iy = Math.floor((z - (cz - half)) / cell);
    if (ix < 0 || iy < 0 || ix >= R || iy >= R) return -1;
    return (R - 1 - iy) * R + ix; // texture row 0 is +z (screen bottom)
  }

  // walkable surface height, or Infinity where a solid stands
  heightAt(x, z) {
    const i = this.sample(x, z);
    // outside the model: a separate district is walled in; a rebuilt Solana
    // Bay hands over to the procedural ground (beach, sea, outskirts)
    if (i < 0) return this.cfg.mode === 'night' ? Infinity : 0;
    if (this.solid[i]) return Infinity;
    const h = (this.hm[i] / 255) * 2.5;
    return h > 0.55 ? Infinity : h;
  }

  buildEnvironment() {
    const r = this.app.renderer;
    const pm = new THREE.PMREMGenerator(r);
    const tmp = new THREE.Scene();
    tmp.background = new THREE.Color(0.012, 0.014, 0.03);
    tmp.add(new THREE.HemisphereLight(0x2a3560, 0x0a0810, 0.6));
    tmp.add(this.root);
    const sp = this.cfg.spawn || { x: 0, z: 0 };
    const rt = pm.fromScene(tmp, 0.015, 0.5, 2500, { position: new THREE.Vector3(sp.x, 14, sp.z - 120) });
    tmp.remove(this.root);
    pm.dispose();
    this.envMap = rt.texture;
    this.root.traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial) o.material.envMap = this.envMap; });
  }

  // ------------------------------------------------------------ mode switch
  async enter() {
    if (this.active) return;
    await this.load();
    const app = this.app, C = this.cfg, night = C.mode === 'night';
    // what to hide: everything but sky & weather for a separate district,
    // only the superseded procedural visuals when rebuilding Solana Bay
    this.hidden = [];
    if (night) {
      const keep = new Set(['sky', 'weather', 'fireworks', 'snowfall', 'lightning']);
      for (const c of app.scene.children) {
        if (c === this.root || c.isLight || c.type === 'Object3D' || keep.has(c.name)) continue;
        this.hidden.push(c);
      }
    } else {
      for (const n of C.replaces || []) { const o = app.scene.getObjectByName(n); if (o) this.hidden.push(o); }
      // procedural ground and curbs go too; open water and canals stay
      const st = app.scene.getObjectByName('streets');
      if (st) for (const c of st.children) if (!/^(sea|canalWater)$/.test(c.name)) this.hidden.push(c);
    }
    app.scene.add(this.root);

    // collisions: answer the layout's questions from the height map
    const L = app.layout;
    const keys = ['groundY', 'resolve', 'heightAt', 'segmentBlocked', 'locationName'];
    this.saved = Object.fromEntries(keys.map((k) => [k, { own: Object.prototype.hasOwnProperty.call(L, k), v: L[k] }]));
    const prev = Object.fromEntries(keys.map((k) => [k, L[k].bind(L)]));
    const self = this;
    if (C.names) L.locationName = C.names;
    L.groundY = night
      ? (x, z) => { const h = self.heightAt(x, z); return C.y0 + (h === Infinity ? 0 : h); }
      : (x, z) => { if (self.sample(x, z) < 0) return prev.groundY(x, z); const h = self.heightAt(x, z); return h === Infinity ? prev.groundY(x, z) : C.y0 + h; };
    L.heightAt = (x, z, rad = 0) => {
      let m = night ? 0 : prev.heightAt(x, z, rad);
      for (const [dx, dz] of [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]]) { const h = self.heightAt(x + dx, z + dz); m = Math.max(m, h === Infinity ? 60 : h); }
      return m;
    };
    L.resolve = (p, rad) => self.resolve(p, rad);
    L.segmentBlocked = (a, b) => {
      const steps = Math.ceil(a.distanceTo(b) / 0.5);
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const y = a.y + (b.y - a.y) * t;
        if (y > 40) continue;
        if (self.heightAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t) > y - 0.2) return t;
      }
      return 1;
    };

    // light: a night district swaps in its own sources; a rebuilt Solana Bay
    // adds the model's signs and shop windows to the existing street lamps
    this.savedLamps = app.lampSources;
    app.lampSources = night ? this.lamps : [...(app.lampSources || []), ...this.lamps];
    this.savedBudget = [app.lights.maxLamps, app.lights.maxDyn];
    if (night) app.lights.setBudget(Math.min(16, app.lights.maxLamps), Math.min(8, app.lights.maxDyn));
    if (app.post?.bloom) this.savedBloom = [app.post.bloom.strength, app.post.bloom.threshold, app.post.bloom.radius];
    this.active = true;
    if (night) {
      this.prevPreset = app.env.preset;
      app.env.applyPreset('starry', true);
      app.env.setWeather('clear', true);
      app.env.wetness = 1;
      if (app.mode === 'play') app.setMode('explore');
    }
    if (C.spawn) {
      app.hero.place(C.spawn.x, C.spawn.z, C.spawn.yaw);
      app.heroCam?.reset?.(app.hero);
    }
    this.enforce();
  }

  exit() {
    if (!this.active) return;
    const app = this.app, C = this.cfg;
    app.scene.remove(this.root);
    if (this.savedLamps) app.lampSources = this.savedLamps;
    if (this.savedBudget) app.lights.setBudget(...this.savedBudget);
    if (this.savedBloom && app.post?.bloom) [app.post.bloom.strength, app.post.bloom.threshold, app.post.bloom.radius] = this.savedBloom;
    // world systems re-assert their own visibility from the next frame on
    for (const c of this.hidden) c.visible = true;
    this.hidden = [];
    // put back exactly what was there (another district's overrides included)
    for (const [k, { own, v }] of Object.entries(this.saved)) { if (own) app.layout[k] = v; else delete app.layout[k]; }
    this.active = false;
    if (C.mode === 'night') {
      app.env.applyPreset(this.prevPreset || 'dynamic', true);
      app.env.setWeather('clear', true);
      const sp = app.game?.views?.find((v) => v.id === 'coraline')?.pos;
      if (sp) app.hero.place(sp.x, sp.z, 0);
      app.heroCam?.reset?.(app.hero);
    }
  }

  resolve(p, rad = 0.3) {
    const free = (x, z) => this.heightAt(x, z) <= Math.max(0.55, p.y - 0.4) || p.y > 40;
    const ok = () => free(p.x, p.z) && free(p.x + rad, p.z) && free(p.x - rad, p.z) && free(p.x, p.z + rad) && free(p.x, p.z - rad);
    if (ok()) return p;
    for (let k = 1; k <= 16; k++) {
      const d = k * 0.2;
      for (let a = 0; a < 16; a++) {
        const ang = (a / 16) * Math.PI * 2;
        const x = p.x + Math.cos(ang) * d, z = p.z + Math.sin(ang) * d;
        if (free(x, z) && free(x + rad, z) && free(x - rad, z) && free(x, z + rad) && free(x, z - rad)) { p.x = x; p.z = z; return p; }
      }
    }
    return p;
  }

  // called every frame after the world update: keep superseded scenery
  // hidden; a night district also holds its own atmosphere
  enforce() {
    if (!this.active) return;
    const app = this.app;
    for (const c of this.hidden) c.visible = false;
    if (this.cfg.mode !== 'night') return;
    // always deep night (a loaded save or a sky preset may try to restore
    // Solana Bay's clock)
    if (app.env.preset !== 'starry' || Math.abs(app.env.clock / 60 - 23.6) > 0.5) app.env.applyPreset('starry', true);
    const f = app.scene.fog;
    if (f) { f.color.setRGB(0.03, 0.032, 0.07); if (f.isFogExp2) f.density = 0.0034; }
    // city glow drowns the stars: a deep navy haze, as in the key visuals
    const su = app.sky?.uniforms;
    if (su?.uStars) su.uStars.value = 0;
    if (su?.uMilky) su.uMilky.value = 0;
    if (su?.uMeteors) su.uMeteors.value = 0;
    worldUniforms.uWetness.value = 1;
    app.env.wetness = 1;
    // lit by its own neon: moon and sky ambient stay low
    if (app.hemi) app.hemi.intensity *= 0.3;     // re-set from the atmosphere every frame
    if (app.sunLight) app.sunLight.intensity = 0.5;
    const bl = app.post?.bloom;
    if (bl) { bl.strength = 0.5; bl.threshold = 1.3; bl.radius = 0.6; }
  }
}
