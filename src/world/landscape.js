import * as THREE from 'three';
import { Builder, lin } from './builder.js';
import { mulberry32 } from '../core/util.js';
import { SEA_LEVEL, PIER } from './layout.js';
import { worldUniforms } from '../render/materials.js';

// ----------------------------------------------------------------------------
// The world beyond and around the city: a mountain range with its own aerial
// perspective, villages twinkling on the slopes, a lighthouse island with a
// sweeping beam, the Lantern Festival on Solana Beach, floating lanterns on
// the bay and the Skyline Deck rooftop observatory.
// ----------------------------------------------------------------------------

function ridge(x, y, rand) {
  // ridged multifractal from simple value noise
  let a = 0.5, f = 1, sum = 0, prev = 1;
  for (let o = 0; o < 6; o++) {
    const n = 1 - Math.abs(valueNoise(x * f, y * f) * 2 - 1);
    const v = n * n * prev;
    sum += v * a;
    prev = v;
    f *= 2.1; a *= 0.5;
  }
  return sum;
}
const H = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
function valueNoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return (H(xi, yi) * (1 - u) + H(xi + 1, yi) * u) * (1 - v) + (H(xi, yi + 1) * (1 - u) + H(xi + 1, yi + 1) * u) * v;
}

export class Landscape {
  constructor(app) {
    this.app = app;
    this.group = new THREE.Group();
    this.group.name = 'landscape';
    this.rand = mulberry32(7171);
    this.buildMountains();
    this.buildLighthouse();
    this.buildFestival();
    this.buildDeck();
    this.floating = [];
  }

  // ------------------------------------------------------------ mountains
  buildMountains() {
    const segA = 360, segR = 26;
    const pos = [], col = [], idx = [];
    for (let j = 0; j <= segR; j++) {
      const t = j / segR;
      const R = 3000 + t * 4200;
      for (let i = 0; i <= segA; i++) {
        const a = (i / segA) * Math.PI * 2;
        const x = Math.cos(a) * R - 400, z = Math.sin(a) * R;
        // keep the eastern horizon open sea (x>0 side), hills rise west/north/south
        const east = Math.max(0, Math.cos(a));
        const mask = Math.pow(1 - east, 1.6);
        const r = ridge(x / 2600, z / 2600, this.rand);
        let h = (r * 900 * Math.sin(t * Math.PI * 0.9 + 0.15) + 30) * mask;
        h *= 0.55 + 0.45 * valueNoise(a * 3, 7.1);
        if (j === 0) h = 0;
        pos.push(x, h, z);
        col.push(h);
      }
    }
    for (let j = 0; j < segR; j++) for (let i = 0; i < segA; i++) {
      const a = j * (segA + 1) + i, b = a + 1, c = a + segA + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.mountainUniforms = {
      uSunDir: { value: new THREE.Vector3(-1, 0.2, 0.3) }, uSunCol: { value: new THREE.Color() },
      uHaze: { value: new THREE.Color() }, uHazeTop: { value: new THREE.Color() }, uAmb: { value: new THREE.Color() }, uTime: worldUniforms.uTime, uLights: { value: 0 },
      tLUT: { value: null }, uGain: { value: 1 }, uDay: { value: 0 },
    };
    const m = new THREE.ShaderMaterial({
      uniforms: this.mountainUniforms,
      vertexShader: `varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; vN = normalize(normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uSunDir, uSunCol, uHaze, uHazeTop, uAmb; uniform float uLights, uGain, uDay; uniform sampler2D tLUT; varying vec3 vW; varying vec3 vN;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        void main(){
          vec3 N = normalize(vN);
          float slope = 1.0 - N.y;
          vec3 forest = mix(vec3(0.018,0.03,0.022), vec3(0.04,0.045,0.035), n(vW.xz*0.01));
          vec3 rock = vec3(0.07,0.065,0.06);
          vec3 alb = mix(forest, rock, smoothstep(0.35, 0.6, slope + n(vW.xz*0.003)*0.3));
          float lit = max(dot(N, normalize(uSunDir)), 0.0);
          vec3 c = alb * (uSunCol * lit * 1.3 + uAmb * (0.6 + 0.4 * N.y));
          // rim of light on the ridgelines facing the key light
          c += uSunCol * pow(1.0 - abs(dot(N, normalize(cameraPosition - vW))), 6.0) * lit * 0.15;
          // villages: warm specks on gentle lower slopes after dusk
          vec2 cell = floor(vW.xz / 38.0);
          float v = step(0.985, h(cell)) * step(vW.y, 260.0) * step(N.y, 0.98) * step(0.75, N.y);
          vec2 f = fract(vW.xz / 38.0) - 0.5;
          c += vec3(1.0, 0.7, 0.4) * v * exp(-dot(f,f)*120.0) * 6.0 * uLights;
          // aerial perspective: distance + height
          float d = length(vW - cameraPosition);
          float haze = 1.0 - exp(-d / 5200.0);
          vec3 hz = mix(uHaze, uHazeTop, smoothstep(0.0, 900.0, vW.y));
          // by day the air in front of the hills is the sky behind them: sample
          // the sky-view LUT in this direction so ridges melt into their own sky
          if (uDay > 0.0) {
            vec3 dv = normalize(vW - cameraPosition);
            float az = atan(dv.z, dv.x) / 6.2831853 + 0.5;
            float vv = 0.5 + 0.5 * sqrt(clamp(dv.y, 0.004, 0.2) / 1.5707963);
            hz = mix(hz, texture2D(tLUT, vec2(az, vv)).rgb * uGain, uDay);
          }
          c = mix(c, hz, clamp(haze * (0.85 - 0.25 * smoothstep(0.0, 800.0, vW.y)), 0.0, 1.0));
          gl_FragColor = vec4(c, 1.0);
        }`,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'mountains';
    mesh.frustumCulled = false;
    this.group.add(mesh);
  }

  // ------------------------------------------------------------ lighthouse island
  buildLighthouse() {
    const X = 1250, Z = -620;
    this.lighthouse = { x: X, z: Z, y: 46 };
    const b = new Builder({ color: 3 });
    const rock = lin('#3a3631'), white = lin('#e8e4dc'), red = lin('#9b2420');
    // rocky island
    const isl = new THREE.Mesh(new THREE.IcosahedronGeometry(60, 3), this.app.mats.trimWet);
    const p = isl.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 0.75 + valueNoise(x * 0.05, z * 0.05) * 0.5;
      p.setXYZ(i, x * 1.3 * n, y * 0.32 * n, z * n);
    }
    isl.geometry.computeVertexNormals();
    const cc = new Float32Array(p.count * 3).fill(0.06);
    isl.geometry.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    isl.position.set(X, SEA_LEVEL - 4, Z);
    isl.name = 'lighthouseIsland';
    this.island = isl;
    this.group.add(isl);
    // tower with red bands, gallery and lantern room
    for (let k = 0; k < 6; k++) b.cylinder(X, 14 + k * 4.5, Z, 4.2 - k * 0.28, 4.5, 20, { color: k % 2 ? red : white }, { rTop: 4.2 - (k + 1) * 0.28, cap: false });
    b.cylinder(X, 41, Z, 3.4, 0.6, 20, { color: lin('#222') });
    b.cylinder(X, 46.5, Z, 2.0, 2.2, 14, { color: lin('#1a1a1a') }, { rTop: 0.2 });
    b.cylinder(X, 8, Z, 9, 6, 12, { color: white });
    const m = new THREE.Mesh(b.geometry(), this.app.mats.metalProps);
    m.name = 'lighthouse';
    this.group.add(m);
    const glassMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 3.4, 2.2) });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 3.2, 14), glassMat);
    lamp.position.set(X, 43.2, Z);
    this.group.add(lamp);
    this.app.glowStatic.add(X, 43.2, Z, 3, 2.4, 1.5, 7, 0);
  }

  // ------------------------------------------------------------ festival
  buildFestival() {
    const b = new Builder({ color: 3 });
    const F = this.festival = { x: 462, z: 150, stage: new THREE.Vector3(476, 0, 150) };
    const steel = lin('#2a2c30'), deck = lin('#3d2f24');
    // stage facing the beach, framed by a lit truss arch
    b.box(478, 0.6, 150, 10, 1.2, 18, { color: deck });
    for (const z of [141, 159]) b.beam([474, 0, z], [474, 9, z], 0.4, 0.4, { color: steel });
    b.beam([474, 9, 141], [474, 9, 159], 0.45, 0.45, { color: steel });
    for (const z of [141, 159]) b.beam([482, 0, z], [482, 9, z], 0.4, 0.4, { color: steel });
    b.beam([482, 9, 141], [482, 9, 159], 0.45, 0.45, { color: steel });
    for (let z = 141; z <= 159; z += 3) b.beam([474, 9, z], [482, 9, z], 0.18, 0.18, { color: steel });
    // food stalls along the promenade edge
    const stalls = ['#e85d8a', '#2bb3a3', '#f2c230', '#7b5cd6', '#f08a3c', '#2a8fd6'];
    this.stallLights = [];
    this.lights = [];
    for (let k = 0; k < 6; k++) {
      const z = 110 + k * 13 + (k > 2 ? 20 : 0);
      const x = 446;
      b.box(x, 1.25, z, 3.2, 2.5, 3.6, { color: lin('#d9d2c2') });
      b.quadAuto([x + 1.6, 2.6, z - 2.2], [x + 1.6, 2.6, z + 2.2], [x + 3.0, 2.1, z + 2.2], [x + 3.0, 2.1, z - 2.2], { color: lin(stalls[k]) });
      b.quadAuto([x + 3.0, 2.1, z - 2.2], [x + 3.0, 2.1, z + 2.2], [x + 1.6, 2.6, z + 2.2], [x + 1.6, 2.6, z - 2.2], { color: lin(stalls[k]).map((v) => v * 0.5) });
      b.box(x + 1.0, 0.55, z, 1.0, 1.1, 3.0, { color: lin('#6b4a30') });
      this.stallLights.push({ x: x + 2, y: 2.2, z });
    }
    const mesh = new THREE.Mesh(b.geometry(), this.app.mats.metalProps);
    mesh.name = 'festival';
    this.group.add(mesh);
    // warm lights: stall bulbs, stage wash, catenary string lights over the plaza
    this.festivalGlows = [];
    for (const s of this.stallLights) {
      this.lights.push({ x: s.x, y: s.y, z: s.z, color: [1, 0.7, 0.4], intensity: 26 });
      this.festivalGlows.push([s.x, s.y, s.z, 1.6, 1.0, 0.5, 1.3]);
    }
    const strands = [[[444, 6, 100], [484, 7, 120]], [[444, 6, 125], [484, 7, 140]], [[444, 6, 165], [484, 7, 160]], [[444, 6, 190], [484, 7, 175]], [[452, 6, 95], [452, 6, 205]]];
    for (const [a, c] of strands) {
      const n = 34;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = a[0] + (c[0] - a[0]) * t, z = a[2] + (c[2] - a[2]) * t;
        const y = a[1] + (c[1] - a[1]) * t - Math.sin(Math.PI * t) * 1.6;
        const hue = [[1.6, 1.0, 0.45], [1.6, 0.6, 0.8], [0.7, 1.2, 1.6], [1.6, 1.3, 0.6]][k % 4];
        this.festivalGlows.push([x, y, z, ...hue, 0.42]);
      }
    }
    for (const g of this.festivalGlows) this.app.glowStatic.add(...g, 0);
    this.stageLight = { pos: new THREE.Vector3(474, 9, 150), dir: new THREE.Vector3(-1, -0.45, 0).normalize(), color: [1, 0.62, 0.78], cos: 0.7, intensity: 2200, priority: 5 };
    this.app.layout.addCollider(473, 140, 483, 160, 1.2);
    for (const s of this.stallLights) this.app.layout.addCollider(s.x - 3.6, s.z - 1.8, s.x - 0.4, s.z + 1.8, 2.6);
  }

  // ------------------------------------------------------------ skyline deck
  buildDeck() {
    const L = this.app.layout;
    const cands = L.colliders.filter((c) => c.x0 >= 200 && c.x1 <= 300 && c.h > 55 && c.h < 140 && (c.x1 - c.x0) > 18 && (c.z1 - c.z0) > 18);
    cands.sort((a, b) => Math.abs((a.z0 + a.z1) / 2 + 60) - Math.abs((b.z0 + b.z1) / 2 + 60));
    const c = cands[0];
    if (!c) return;
    const y = c.h + 0.15;
    const b = new Builder({ color: 3 });
    const wood = lin('#5a4030');
    b.box((c.x0 + c.x1) / 2, y - 0.1, (c.z0 + c.z1) / 2, c.x1 - c.x0 + 0.4, 0.2, c.z1 - c.z0 + 0.4, { color: wood });
    const rail = new Builder({ color: 3 });
    const rc = lin('#a9c4d0');
    const x0 = c.x0 - 0.1, x1 = c.x1 + 0.1, z0 = c.z0 - 0.1, z1 = c.z1 + 0.1;
    rail.box((x0 + x1) / 2, y + 0.6, z0, x1 - x0, 1.2, 0.04, { color: rc });
    rail.box((x0 + x1) / 2, y + 0.6, z1, x1 - x0, 1.2, 0.04, { color: rc });
    rail.box(x0, y + 0.6, (z0 + z1) / 2, 0.04, 1.2, z1 - z0, { color: rc });
    rail.box(x1, y + 0.6, (z0 + z1) / 2, 0.04, 1.2, z1 - z0, { color: rc });
    for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) b.beam([ax, y + 1.22, az], [bx, y + 1.22, bz], 0.07, 0.07, { color: lin('#c8ccd0') });
    // benches and coin-operated binoculars facing the bay
    for (let k = 0; k < 3; k++) {
      const z = c.z0 + 4 + k * ((c.z1 - c.z0 - 8) / 2);
      b.box(c.x1 - 3, y + 0.45, z, 0.5, 0.06, 1.8, { color: wood });
      b.cylinder(c.x1 - 0.8, y, z + 2, 0.08, 1.1, 8, { color: lin('#2b5d7a') });
      b.box(c.x1 - 0.8, y + 1.25, z + 2, 0.35, 0.22, 0.25, { color: lin('#2b5d7a') });
    }
    const mesh = new THREE.Mesh(b.geometry(), this.app.mats.trim);
    mesh.name = 'skylineDeck';
    const glass = new THREE.Mesh(rail.geometry(), this.app.mats.rail);
    this.group.add(mesh, glass);
    for (let k = 0; k < 14; k++) {
      const t = k / 13;
      this.app.glowStatic.add(x0 + (x1 - x0) * t, y + 2.4 - Math.sin(Math.PI * t) * 0.4, z0, 1.6, 1.05, 0.5, 0.35, 0);
      this.app.glowStatic.add(x0 + (x1 - x0) * t, y + 2.4 - Math.sin(Math.PI * t) * 0.4, z1, 1.6, 1.05, 0.5, 0.35, 0);
    }
    this.deck = { x0: c.x0 + 0.3, x1: c.x1 - 0.3, z0: c.z0 + 0.3, z1: c.z1 - 0.3, y, cx: (c.x0 + c.x1) / 2, cz: (c.z0 + c.z1) / 2 };
    // street-level elevator lobby on the sidewalk side
    const ez = (c.z0 + c.z1) / 2;
    let ex = c.x1 + 1.2;
    for (let pass = 0; pass < 4; pass++) for (const o of L.collidersNear(ex, ez)) if (ex > o.x0 - 0.5 && ex < o.x1 + 0.5 && ez > o.z0 && ez < o.z1) ex = o.x1 + 1.2;
    const e = new Builder({ color: 3 });
    e.box(ex, 1.6, ez, 0.4, 3.2, 3, { color: lin('#20252b') });
    const em = new THREE.Mesh(e.geometry(), this.app.mats.metalProps);
    this.group.add(em);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), new THREE.MeshBasicMaterial({ map: textSign('SKYLINE DECK  ↑'), color: new THREE.Color(1.8, 1.8, 1.8) }));
    sign.position.set(ex + 0.22, 3.6, ez);
    sign.rotation.y = Math.PI / 2;
    this.group.add(sign);
    this.elevator = { x: ex + 1.2, z: ez, y: 0.15 };
    this.app.glowStatic.add(ex + 0.4, 2.2, ez, 1.0, 1.2, 1.4, 1.2, 0);
  }

  // ------------------------------------------------------------ frame
  update(t, dt, atmo, glows, festivalOn) {
    const u = this.mountainUniforms;
    const sunUp = atmo.sun && atmo.sun[0] > 0.3;
    const ld = sunUp ? atmo.sunDir : atmo.moonDir;
    u.uSunDir.value.set(ld[0], Math.max(0.05, ld[1]), ld[2]);
    if (sunUp) u.uSunCol.value.setRGB(atmo.sunLight[0] * 0.5, atmo.sunLight[1] * 0.5, atmo.sunLight[2] * 0.5);
    else u.uSunCol.value.setRGB(0.08 * atmo.moon, 0.1 * atmo.moon, 0.16 * atmo.moon);
    u.uHaze.value.setRGB(atmo.horizon[0] * 0.9 + atmo.glow[0] * 0.25, atmo.horizon[1] * 0.9 + atmo.glow[1] * 0.25, atmo.horizon[2] * 0.9 + atmo.glow[2] * 0.25);
    u.uHazeTop.value.setRGB(atmo.zenith[0] * 2 + atmo.horizon[0] * 0.4, atmo.zenith[1] * 2 + atmo.horizon[1] * 0.4, atmo.zenith[2] * 2 + atmo.horizon[2] * 0.4);
    u.uAmb.value.setRGB(atmo.hemiSky[0] * 0.5, atmo.hemiSky[1] * 0.5, atmo.hemiSky[2] * 0.5);
    u.uLights.value = atmo.lightsOn ?? 1;
    u.tLUT.value = this.app.sky?.lut?.texture ?? null;
    u.uGain.value = atmo.skyGain ?? 0.55;
    { const e = atmo.sunDir?.[1] ?? -1; u.uDay.value = u.tLUT.value ? Math.min(1, Math.max(0, (e + 0.08) / 0.12)) * (1 - Math.min(1, (atmo.overcast ?? 0))) : 0; }
    // lighthouse beam sweeps every 9 s
    const L = this.lighthouse;
    const a = t * 0.7;
    this.beam = { pos: new THREE.Vector3(L.x, 43.2, L.z), dir: new THREE.Vector3(Math.cos(a), -0.03, Math.sin(a)) };
    glows.add(L.x + Math.cos(a) * 2, 43.2, L.z + Math.sin(a) * 2, 8 * (atmo.lightsOn ?? 1), 7, 4.5, 6, 0);
    // floating lanterns on the bay during the festival
    if (festivalOn) {
      while (this.floating.length < 90) {
        this.floating.push({ x: 495 + this.rand() * 160, z: 40 + this.rand() * 160, ph: this.rand() * 6.28, drift: 0.3 + this.rand() * 0.6 });
      }
      for (const f of this.floating) {
        f.x += f.drift * dt * 0.6;
        if (f.x > 900) f.x = 495;
        const y = SEA_LEVEL + 0.25 + Math.sin(t * 1.3 + f.ph) * 0.08;
        const fl = 0.85 + 0.15 * Math.sin(t * 7 + f.ph * 3);
        glows.add(f.x, y + 0.2, f.z, 2.2 * fl, 0.95 * fl, 0.3 * fl, 0.55, 0);
        glows.add(f.x, y, f.z, 0.25, 0.1, 0.03, 2.4, 0);
      }
    }
    void PIER;
  }
}

function textSign(text) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#0d1116';
  ctx.fillRect(0, 0, 512, 96);
  ctx.fillStyle = '#f3e6c8';
  ctx.font = '600 44px "Futura", "Avenir Next", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
