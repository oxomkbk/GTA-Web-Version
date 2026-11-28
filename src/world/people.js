import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder } from './builder.js';
import { mulberry32 } from '../core/util.js';
import { P, signalState, PROMENADE, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX } from './layout.js';
import { worldUniforms } from '../render/materials.js';
import { CITY_LIGHTS_PARS, CITY_LIGHTS_LOOP } from '../render/lighting.js';

// Part ids: 0 torso/head, 1 left leg, 2 right leg, 3 left arm, 4 right arm
// Colour slots: 0 skin, 1 top, 2 bottom, 3 shoes, 4 hair
function personGeometry(variant = 0) {
  const parts = [];
  const tag = (g, part, slot) => {
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const n = g.attributes.position.count;
    g.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(n).fill(part), 1));
    g.setAttribute('aSlot', new THREE.BufferAttribute(new Float32Array(n).fill(slot), 1));
    parts.push(g);
  };
  const limb = (x0, y0, x1, y1, r0, r1, seg = 8) => {
    const len = Math.hypot(x1 - x0, y1 - y0);
    const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, false);
    g.translate(0, len / 2, 0);
    g.rotateZ(-Math.atan2(x1 - x0, y1 - y0));
    g.translate(x0, y0, 0);
    return g;
  };
  // legs: thigh, shin, shoe
  for (const [side, part] of [[-1, 1], [1, 2]]) {
    tag(limb(side * 0.095, 0.5, side * 0.1, 0.95, 0.058, 0.08), part, 2);
    tag(limb(side * 0.09, 0.07, side * 0.095, 0.52, 0.045, 0.058), part, 2);
    const shoe = new THREE.SphereGeometry(0.06, 8, 6).scale(0.85, 0.6, 1.9).translate(side * 0.09, 0.045, 0.045);
    tag(shoe, part, 3);
  }
  // torso: lathed, flattened front-to-back
  const prof = [[0.001, 0.86], [0.15, 0.88], [0.165, 0.98], [0.15, 1.08], [0.155, 1.2], [0.18, 1.33], [0.19, 1.4], [0.14, 1.46], [0.05, 1.49], [0.001, 1.5]].map(([r, y]) => new THREE.Vector2(r, y));
  const torso = new THREE.LatheGeometry(prof, 12);
  torso.scale(1.12, 1, 0.66);
  tag(torso, 0, 1);
  if (variant === 1) {
    // knee-length coat over the hips
    const coat = [[0.2, 0.52], [0.2, 0.6], [0.185, 0.8], [0.17, 0.98], [0.165, 1.1]].map(([r, y]) => new THREE.Vector2(r, y));
    tag(new THREE.LatheGeometry(coat, 12).scale(1.08, 1, 0.72), 0, 1);
    tag(new THREE.TorusGeometry(0.1, 0.035, 6, 12).rotateX(Math.PI / 2).translate(0, 1.47, 0), 0, 1);
  } else if (variant === 2) {
    // skirt/dress and longer hair
    const skirt = [[0.15, 0.97], [0.17, 0.85], [0.21, 0.66], [0.215, 0.6]].map(([r, y]) => new THREE.Vector2(r, y));
    tag(new THREE.LatheGeometry(skirt, 12).scale(1.0, 1, 0.8), 0, 2);
    tag(new THREE.CylinderGeometry(0.085, 0.1, 0.32, 10, 1, true, Math.PI * 0.6, Math.PI * 0.8).translate(0, 1.5, -0.01), 0, 4);
  }
  const hips = new THREE.SphereGeometry(0.16, 10, 6, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55).scale(1.08, 0.7, 0.72).translate(0, 0.95, 0);
  tag(hips, 0, 2);
  // arms: upper, forearm, hand
  for (const [side, part] of [[-1, 3], [1, 4]]) {
    tag(limb(side * 0.215, 1.12, side * 0.2, 1.42, 0.04, 0.052, 7), part, 1);
    tag(limb(side * 0.225, 0.86, side * 0.215, 1.14, 0.033, 0.042, 7), part, 1);
    tag(new THREE.SphereGeometry(0.042, 7, 5).scale(0.8, 1.2, 0.6).translate(side * 0.228, 0.82, 0.01), part, 0);
    tag(new THREE.SphereGeometry(0.06, 8, 6).translate(side * 0.19, 1.41, 0), part, 1);
  }
  // neck, head, hair
  tag(limb(0, 1.46, 0, 1.55, 0.045, 0.05, 7), 0, 0);
  tag(new THREE.SphereGeometry(0.1, 12, 9).scale(0.88, 1.12, 0.98).translate(0, 1.64, 0.01), 0, 0);
  tag(new THREE.SphereGeometry(0.106, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.56).scale(0.9, 1.1, 1.02).translate(0, 1.655, -0.006), 0, 4);
  return mergeGeometries(parts);
}

const SKIN = ['#f1c9a5', '#e0ac85', '#c68863', '#a0694a', '#7a4b32', '#5a3626', '#f5d6bd'];
const TOPS = ['#1b1c20', '#2c3e50', '#7f1d1d', '#e8e5df', '#4a5568', '#14532d', '#a16207', '#1e3a8a', '#6b21a8', '#9f1239', '#334155', '#c2410c', '#e5e7eb', '#0f766e'];
const BOTTOMS = ['#1f2937', '#111827', '#374151', '#1e3a5f', '#3f3f46', '#57534e', '#d6d3d1', '#78350f'];
const HAIR = ['#0c0a09', '#1c1917', '#3f2a1d', '#6b4423', '#a16207', '#d6d3d1', '#292524'];
const _pv = new THREE.Vector3();
const UMBRELLA = ['#111111', '#111111', '#1a1a2e', '#0b3d2e', '#7f1d1d', '#1e3a8a', '#f2c230', '#e85d8a', '#f4f1e8'];

export class Pedestrians {
  constructor(layout, lights, streets, { max = 380 } = {}) {
    this.layout = layout;
    this.streets = streets;
    this.max = max;
    this.rand = mulberry32(2718);
    this.focus = new THREE.Vector3();
    this.radius = 230;
    this.peds = [];
    const geos = [personGeometry(0), personGeometry(1), personGeometry(2)];
    const geo = geos[0];
    const n = max;
    this.aWalk = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.aSkin = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.aTop = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.aBottom = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    this.aHair = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
    // variants occupy contiguous slot ranges so each mesh draws only its own crowd
    this.ranges = [[0, Math.floor(n * 0.5)], [Math.floor(n * 0.5), Math.floor(n * 0.76)], [Math.floor(n * 0.76), n]];
    this.walkViews = [];
    geos.forEach((g, k) => {
      const [s0, s1] = this.ranges[k];
      const view = (attr, size) => new THREE.InstancedBufferAttribute(attr.array.subarray(s0 * size, s1 * size), size);
      const w = view(this.aWalk, 2).setUsage(THREE.DynamicDrawUsage);
      this.walkViews.push(w);
      g.setAttribute('iWalk', w);
      const cv = [view(this.aSkin, 3), view(this.aTop, 3), view(this.aBottom, 3), view(this.aHair, 3)];
      cv.forEach((at) => at.setUsage(THREE.DynamicDrawUsage));
      this.colorViews = this.colorViews || [];
      this.colorViews.push(cv);
      g.setAttribute('iSkin', cv[0]);
      g.setAttribute('iTop', cv[1]);
      g.setAttribute('iBottom', cv[2]);
      g.setAttribute('iHair', cv[3]);
    });
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, lights.uniforms, { uTime: worldUniforms.uTime });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute float aPart; attribute float aSlot; attribute vec2 iWalk;
          attribute vec3 iSkin; attribute vec3 iTop; attribute vec3 iBottom; attribute vec3 iHair;
          uniform float uTime;
          varying vec3 vPedCol;
          mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }`)
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          float ph = iWalk.x;
          float amp = iWalk.y;
          float legA = 0.0, armA = 0.0;
          vec3 pivot = vec3(0.0);
          if (aPart > 0.5 && aPart < 2.5) { legA = sin(ph) * 0.52 * amp * (aPart < 1.5 ? 1.0 : -1.0); pivot = vec3(0.0, 0.92, 0.0); }
          if (aPart > 2.5) { legA = -sin(ph) * 0.42 * amp * (aPart < 3.5 ? 1.0 : -1.0) + (1.0 - amp) * 0.04 * sin(uTime * 1.3 + ph); pivot = vec3(0.0, 1.42, 0.0); }
          mat3 R = rotX(legA);
          objectNormal = R * objectNormal;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          transformed = R * (transformed - pivot) + pivot;
          transformed.y += abs(cos(ph)) * 0.035 * amp;
          transformed.x += (1.0 - amp) * sin(uTime * 0.7 + ph) * 0.015 * smoothstep(0.8, 1.6, transformed.y);
          vPedCol = aSlot < 0.5 ? iSkin : aSlot < 1.5 ? iTop : aSlot < 2.5 ? iBottom : aSlot < 3.5 ? vec3(0.03) : iHair;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPedCol;')
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= vPedCol;')
        .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
    };
    mat.customProgramCacheKey = () => 'pedestrian-v1';
    this.meshes = geos.map((g, k) => {
      const m = new THREE.InstancedMesh(g, mat, this.ranges[k][1] - this.ranges[k][0]);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.name = 'pedestrians';
      return m;
    });
    this.mesh = this.meshes[0];

    // umbrellas
    const ub = new Builder({ color: 3 });
    const seg = 8;
    for (let k = 0; k < seg; k++) {
      const a0 = (k / seg) * Math.PI * 2, a1 = ((k + 1) / seg) * Math.PI * 2;
      const R = 0.56;
      ub.tri([0, 0.28, 0], [Math.cos(a1) * R, 0, Math.sin(a1) * R], [Math.cos(a0) * R, 0, Math.sin(a0) * R], { color: [1, 1, 1] });
      ub.tri([0, 0.27, 0], [Math.cos(a0) * R, -0.01, Math.sin(a0) * R], [Math.cos(a1) * R, -0.01, Math.sin(a1) * R], { color: [0.6, 0.6, 0.6] });
    }
    ub.cylinder(0, -0.8, 0, 0.012, 1.1, 4, { color: [0.15, 0.15, 0.15] });
    const umat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, side: THREE.DoubleSide });
    umat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, lights.uniforms);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n' + CITY_LIGHTS_PARS)
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n' + CITY_LIGHTS_LOOP);
    };
    umat.customProgramCacheKey = () => 'umbrella';
    this.umbrellas = new THREE.InstancedMesh(ub.geometry(), umat, n);
    this.umbrellas.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.umbrellas.frustumCulled = false;

    // blob shadows
    const sg = new THREE.PlaneGeometry(0.9, 0.9).rotateX(-Math.PI / 2);
    this.shadowMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position,1.0); }',
      fragmentShader: 'varying vec2 vUv; void main(){ float r = length(vUv-0.5)*2.0; gl_FragColor = vec4(0.0,0.0,0.0, 0.45*(1.0-smoothstep(0.2,1.0,r))); }',
    });
    this.shadows = new THREE.InstancedMesh(sg, this.shadowMat, n);
    this.shadows.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shadows.frustumCulled = false;
    this.shadows.renderOrder = 1;

    this.group = new THREE.Group();
    this.group.add(...this.meshes, this.umbrellas, this.shadows);
    this.group.name = 'pedestrians';
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const r = this.rand;
      c.set(r.pick(SKIN)); this.aSkin.setXYZ(i, c.r, c.g, c.b);
      c.set(r.pick(TOPS)); this.aTop.setXYZ(i, c.r, c.g, c.b);
      c.set(r.pick(BOTTOMS)); this.aBottom.setXYZ(i, c.r, c.g, c.b);
      c.set(r.pick(HAIR)); this.aHair.setXYZ(i, c.r, c.g, c.b);
      const umbrella = r() < 0.42;
      if (umbrella) this.umbrellas.setColorAt(i, c.set(r.pick(UMBRELLA)));
      else this.umbrellas.setColorAt(i, c.set('#000'));
      this.peds.push({
        i, order: (i * 7919) % n, v: i < this.ranges[1][0] ? 0 : i < this.ranges[2][0] ? 1 : 2, active: false, umbrella, scale: 0.92 + r() * 0.16, speed: 1.05 + r() * 0.55,
        mode: 'walk', block: null, u: 0, dir: 1, lane: (r() - 0.5) * 1.8, x: 0, z: 0, yaw: 0,
        walkDist: r() * 10, amp: 0, idle: 0, cross: null, wait: 0, y: 0.15,
      });
    }
    this.umbrellas.instanceColor.needsUpdate = true;
    // keep each person's palette; instance slots are re-packed every frame
    for (const p of this.peds) p.cols = [this.aSkin, this.aTop, this.aBottom, this.aHair].map((at) => [at.getX(p.i), at.getY(p.i), at.getZ(p.i)]);
    this.umbrellaCols = this.peds.map((p) => [this.umbrellas.instanceColor.getX(p.i), this.umbrellas.instanceColor.getY(p.i), this.umbrellas.instanceColor.getZ(p.i)]);
    this.blockByIJ = new Map();
    for (const b of layout.blocks) this.blockByIJ.set(`${b.i},${b.j}`, b);
  }

  rect(b) {
    const x0 = b.x0 + 10.5, x1 = b.x1 - 10.5, z0 = b.z0 + 10.5, z1 = b.z1 - 10.5;
    return { x0, x1, z0, z1, w: x1 - x0, d: z1 - z0, per: 2 * (x1 - x0 + z1 - z0) };
  }

  // perimeter parameter -> position + edge direction
  perim(b, u, out) {
    const r = b._r || (b._r = this.rect(b));
    u = ((u % r.per) + r.per) % r.per;
    if (u < r.w) { out.x = r.x0 + u; out.z = r.z0; out.e = 0; out.tx = 1; out.tz = 0; }
    else if (u < r.w + r.d) { out.x = r.x1; out.z = r.z0 + (u - r.w); out.e = 1; out.tx = 0; out.tz = 1; }
    else if (u < 2 * r.w + r.d) { out.x = r.x1 - (u - r.w - r.d); out.z = r.z1; out.e = 2; out.tx = -1; out.tz = 0; }
    else { out.x = r.x0; out.z = r.z1 - (u - 2 * r.w - r.d); out.e = 3; out.tx = 0; out.tz = -1; }
    return out;
  }

  spawn(p, near) {
    const r = this.rand;
    // a recycled person lets go of whatever they were doing
    if (p.seat) { p.seat.taken = null; p.seat = null; }
    p.dodge = null; p.back = null; p.ret = null; p.door = null; p.talkUntil = 0; p.sitW = 0;
    // now and then someone comes out of a shop instead of appearing on a corner
    if (!near && this.app && r() < 0.12 && this.leaveDoor(p)) return;
    for (let tries = 0; tries < 20; tries++) {
      const kind = r();
      if (kind < 0.14 && Math.abs(this.focus.x - 425) < this.radius + 30) {
        // promenade stroller
        const z = this.focus.z + (r() - 0.5) * 2 * this.radius;
        if (Math.abs(z) > 680) continue;
        Object.assign(p, { active: true, mode: 'prom', x: PROMENADE[0] + 7 + r() * 16, z, dir: r() < 0.5 ? 1 : -1, y: 0.25, idle: 0 });
        return;
      }
      const bi = Math.floor((this.focus.x + (r() - 0.5) * 2 * this.radius) / P);
      const bj = Math.floor((this.focus.z + (r() - 0.5) * 2 * this.radius) / P);
      const b = this.blockByIJ.get(`${bi},${bj}`);
      if (!b || b.district === 'outskirts') continue;
      // density by district
      const dens = { downtown: 0.9, waterfront: 1, commercial: 0.85, condo: 0.6, residential: 0.55, park: 0.5, canal: 0.8, parking: 0.25 }[b.district] ?? 0.4;
      if (r() > dens) continue;
      const u = r() * this.rect(b).per;
      const pos = this.perim(b, u, {});
      const d = Math.hypot(pos.x - this.focus.x, pos.z - this.focus.z);
      if (!near && d < 90 && tries < 15) continue;
      Object.assign(p, { active: true, mode: 'walk', block: b, u, dir: r() < 0.5 ? 1 : -1, x: pos.x, z: pos.z, y: 0.15, idle: r() < 0.15 ? 4 + r() * 20 : 0, cross: null, wait: 0 });
      return;
    }
    p.active = false;
  }

  setFocus(f) { this.focus.copy(f); }

  init() { for (const p of this.peds) this.spawn(p, true); }

  update(dt, time) {
    const tmp = {};
    if (this.app) this.social(dt, time);
    for (const p of this.peds) {
      if (!p.active) { if (p.order < (this.limit ?? Infinity) && this.rand() < 0.03) this.spawn(p, false); continue; }
      if (Math.hypot(p.x - this.focus.x, p.z - this.focus.z) > this.radius * 1.3) { this.spawn(p, false); continue; }
      let moving = true;
      if (p.flee) {
        // running from danger: away from the source, round buildings, then off the street
        const f = p.flee;
        f.t -= dt;
        p.x += f.dx * 4.6 * dt; p.z += f.dz * 4.6 * dt;
        const q = { x: p.x, y: 0.5, z: p.z };
        this.layout.resolve(q, 0.35);
        if (Math.abs(q.x - p.x) + Math.abs(q.z - p.z) > 0.001) { const k = f.dx; f.dx = -f.dz * f.turn; f.dz = k * f.turn; }
        p.x = q.x; p.z = q.z;
        p.y = this.layout.groundY(p.x, p.z);
        p.yaw = Math.atan2(f.dx, f.dz);
        p.walkDist += 4.6 * dt;
        p.amp = THREE.MathUtils.lerp(p.amp, 1.6, 1 - Math.exp(-dt * 8));
        if (f.t <= 0) { p.flee = null; p.active = false; }
        continue;
      }
      if (this.app && this.behave(p, dt, time)) continue;
      if (p.talkUntil > time) {
        p.yaw += Math.atan2(Math.sin(p.faceYaw - p.yaw), Math.cos(p.faceYaw - p.yaw)) * Math.min(1, dt * 5);
        p.amp = THREE.MathUtils.lerp(p.amp, 0, 1 - Math.exp(-dt * 6));
        continue;
      }
      if (p.idle > 0) {
        p.idle -= dt;
        moving = false;
      } else if (p.mode === 'prom') {
        p.z += p.dir * p.speed * 0.8 * dt;
        p.yaw = p.dir > 0 ? 0 : Math.PI;
        if (Math.abs(p.z) > 690) p.dir *= -1;
        if (this.rand() < dt * 0.02) p.idle = 3 + this.rand() * 12;
      } else if (p.mode === 'cross') {
        const c = p.cross;
        c.t += (p.speed * 1.1 * dt) / c.len;
        p.x = c.ax + (c.bx - c.ax) * Math.min(1, c.t);
        p.z = c.az + (c.bz - c.az) * Math.min(1, c.t);
        p.yaw = Math.atan2(c.bx - c.ax, c.bz - c.az);
        if (c.t >= 1) {
          p.mode = 'walk';
          p.block = c.block;
          p.u = c.u;
          p.cross = null;
        }
      } else if (p.wait > 0) {
        // waiting at the kerb for the signal
        p.wait -= dt;
        moving = false;
        const c = p.pendingCross;
        if (c && signalState(c.i, c.j, time, c.axis) === 2) {
          p.mode = 'cross';
          p.cross = c;
          p.wait = 0;
          p.pendingCross = null;
        } else if (p.wait <= 0) { p.pendingCross = null; p.u += p.dir * 0.5; }
      } else {
        const before = this.perim(p.block, p.u, tmp).e;
        p.u += p.dir * p.speed * dt;
        const pos = this.perim(p.block, p.u, tmp);
        if (pos.e !== before && this.rand() < 0.45) this.tryCross(p, before, time);
        const nx = -pos.tz * p.dir, nz = pos.tx * p.dir;
        p.x = pos.x + nx * p.lane * 0.5;
        p.z = pos.z + nz * p.lane * 0.5;
        p.yaw = Math.atan2(pos.tx * p.dir, pos.tz * p.dir);
        if (this.rand() < dt * 0.012) {
          // stop to look at a shop window
          p.idle = 2 + this.rand() * 9;
          const cx = (p.block.x0 + p.block.x1) / 2, cz = (p.block.z0 + p.block.z1) / 2;
          p.yaw = Math.atan2(Math.sign(cx - pos.x) * Math.abs(pos.tz), Math.sign(cz - pos.z) * Math.abs(pos.tx));
        }
      }
      if (moving && p.mode !== 'walk' && p.mode !== 'prom' && p.mode !== 'cross') moving = false;
      if (moving) p.walkDist += p.speed * dt;
      p.amp = THREE.MathUtils.lerp(p.amp, moving ? Math.min(1, p.speed / 1.4) : 0, 1 - Math.exp(-dt * 6));
    }
  }

  // something frightening happened near this pedestrian: duck, then run
  panic(p, from, time, direct = false) {
    if (p.flee) return;
    if (p.seat) { p.seat.taken = null; p.seat = null; }
    p.mode = p.mode === 'sit' || p.mode === 'toSeat' || p.mode === 'toDoor' || p.mode === 'return' ? 'walk' : p.mode;
    p.dodge = null;
    let dx = p.x - from.x, dz = p.z - from.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l; dz /= l;
    p.flee = { dx, dz, t: 5 + this.rand() * 4 + (direct ? 2 : 0), turn: this.rand() < 0.5 ? 1 : -1 };
    p.talkUntil = 0;
  }

  // stop and face someone who is talking to them
  converse(p, x, z, time, dur = 5) {
    p.talkUntil = time + dur;
    p.faceYaw = Math.atan2(x - p.x, z - p.z);
  }

  // ------------------------------------------------------------ city life
  // Behaviour layer on top of the walking simulation: sitting on benches,
  // chatting in pairs, going into (and coming out of) shops, and reacting to
  // the player - stepping aside, being bumped, a car bearing down, a weapon
  // pointed at them. Only people near the player decide anything; the rest
  // keep the cheap walking loop.
  // every bench a person can sit on, facing out from its back. The scanned
  // benches stand where the procedural ones were, so near-duplicates merge;
  // the list is rebuilt once the scanned models have been placed.
  seatsList() {
    const A = this.app;
    const S = A.scatter?.placements || {};
    const key = (S.painted_wooden_bench?.length || 0) + (S.modular_street_seating?.length || 0);
    if (this.seats && this.seatsKey === key) return this.seats;
    const out = [];
    const add = (x, z, y, yaw) => { for (const q of out) if (Math.abs(q.x - x) < 0.9 && Math.abs(q.z - z) < 0.9) return; out.push({ x, z, y, yaw, taken: null }); };
    // a bench faces along its placement rotation (away from the backrest)
    for (const q of S.painted_wooden_bench || []) add(q.x, q.z, q.y ?? 0.15, (q.ry ?? 0));
    for (const q of S.modular_street_seating || []) add(q.x, q.z, q.y ?? 0.15, (q.ry ?? 0));
    for (const q of A.streets?.benches || []) if (!q.prom) add(q.x, q.z, 0.15, (q.rot ?? 0));
    // a person already sitting keeps their claim across a rebuild
    for (const q of this.seats || []) if (q.taken) { const m = out.find((o) => Math.abs(o.x - q.x) < 0.9 && Math.abs(o.z - q.z) < 0.9); if (m) { m.taken = q.taken; q.taken.seat = m; } }
    this.seats = out; this.seatsKey = key;
    return out;
  }

  // walk straight toward (tx, tz); true on arrival
  walkTo(p, tx, tz, dt, speed = p.speed) {
    const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz);
    if (d < 0.12) return true;
    const st = Math.min(d, speed * dt);
    p.x += (dx / d) * st; p.z += (dz / d) * st;
    const want = Math.atan2(dx, dz);
    p.yaw += Math.atan2(Math.sin(want - p.yaw), Math.cos(want - p.yaw)) * Math.min(1, dt * 8);
    p.y = this.layout.groundY(p.x, p.z);
    p.walkDist += st;
    p.amp = THREE.MathUtils.lerp(p.amp, Math.min(1, speed / 1.4), 1 - Math.exp(-dt * 6));
    return false;
  }

  // remember where this person was walking, to rejoin it later
  saveRoute(p) {
    p.back = { mode: p.mode === 'prom' ? 'prom' : 'walk', block: p.block, u: p.u, dir: p.dir, x: p.x, z: p.z };
  }

  rejoin(p) {
    const b = p.back;
    p.mode = 'return';
    p.ret = b ? { x: b.x, z: b.z } : { x: p.x, z: p.z };
  }

  // the nearest point of a block's sidewalk ring and its perimeter parameter
  ringPoint(b, x, z) {
    const r = b._r || (b._r = this.rect(b));
    const cx = THREE.MathUtils.clamp(x, r.x0, r.x1), cz = THREE.MathUtils.clamp(z, r.z0, r.z1);
    const dl = [cz - r.z0, r.x1 - cx, r.z1 - cz, cx - r.x0]; // distance to each edge
    const e = dl.indexOf(Math.min(...dl));
    const px = e === 1 ? r.x1 : e === 3 ? r.x0 : cx, pz = e === 0 ? r.z0 : e === 2 ? r.z1 : cz;
    const u = e === 0 ? px - r.x0 : e === 1 ? r.w + (pz - r.z0) : e === 2 ? r.w + r.d + (r.x1 - px) : 2 * r.w + r.d + (r.z1 - pz);
    return { x: px, z: pz, u };
  }

  leaveDoor(p) {
    const A = this.app, places = A.places?.list || [];
    const near = places.filter((pl) => Math.hypot(pl.pos.x - this.focus.x, pl.pos.z - this.focus.z) < this.radius);
    if (!near.length) return false;
    const pl = near[Math.floor(this.rand() * near.length)];
    const out = { x: Math.sin(pl.yaw), z: Math.cos(pl.yaw) };
    const b = this.blockByIJ.get(`${Math.floor(pl.pos.x / P)},${Math.floor(pl.pos.z / P)}`);
    const side = (this.rand() - 0.5) * 2.4;
    Object.assign(p, { active: true, mode: 'return', x: pl.pos.x + out.z * side, z: pl.pos.z - out.x * side, y: this.layout.groundY(pl.pos.x, pl.pos.z), yaw: Math.atan2(out.x, out.z), idle: 0, cross: null, wait: 0, flee: null, talkUntil: 0 });
    if (b) {
      const rp = this.ringPoint(b, p.x + out.x * 4, p.z + out.z * 4);
      p.back = { mode: 'walk', block: b, u: rp.u, dir: this.rand() < 0.5 ? 1 : -1, x: rp.x, z: rp.z };
    } else p.back = { mode: Math.abs(p.x - 425) < 20 ? 'prom' : 'walk', block: null, x: p.x + out.x * 5, z: p.z + out.z * 5, dir: this.rand() < 0.5 ? 1 : -1 };
    p.ret = { x: p.back.x, z: p.back.z };
    return true;
  }

  // per-person behaviour; returns true when it moved the person this frame
  behave(p, dt, time) {
    const A = this.app;
    const hero = A.hero, onFoot = A.mode === 'explore' && hero.visible;
    const dxh = hero.pos.x - p.x, dzh = hero.pos.z - p.z, dh = Math.hypot(dxh, dzh);
    // a dodge (out of a car's way, or bumped) overrides everything briefly
    if (p.dodge) {
      const D = p.dodge; D.t -= dt;
      p.x += D.dx * D.v * dt; p.z += D.dz * D.v * dt;
      const q = { x: p.x, y: 0.5, z: p.z }; this.layout.resolve(q, 0.3); p.x = q.x; p.z = q.z;
      p.walkDist += D.v * dt; p.amp = THREE.MathUtils.lerp(p.amp, 1.2, 1 - Math.exp(-dt * 10));
      if (D.t <= 0) { p.dodge = null; if (p.mode === 'walk' || p.mode === 'prom') this.rejoinIfOff(p); }
      return true;
    }
    // the player's car bearing down: jump clear (or run, if it is fast)
    if (A.mode === 'play' && A.player.speed > 3 && !p.flee) {
      const C = A.player, fx = Math.sin(C.yaw), fz = Math.cos(C.yaw);
      const rx = p.x - C.pos.x, rz = p.z - C.pos.z;
      const ahead = rx * fx + rz * fz, lat = -rx * fz + rz * fx;
      if (ahead > 0 && ahead < C.speed * 0.9 + 3 && Math.abs(lat) < 1.8) {
        const s = lat >= 0 ? 1 : -1;
        p.dodge = { dx: -fz * s, dz: fx * s, v: 4.2, t: 0.55 };
        if (p.mode === 'sit' || p.mode === 'toSeat') this.standUp(p);
        if (C.speed > 14) this.panic(p, C.pos, time);
        return true;
      }
    }
    if (onFoot && !p.flee) {
      // personal space: step round the player; running into someone gets a reaction
      if (dh < 0.62 && dh > 1e-3) {
        const push = (0.62 - dh);
        p.x -= (dxh / dh) * push; p.z -= (dzh / dh) * push;
        if (hero.speed > 3.4 && time - (this.lastBump || -9) > 3 && p.mode !== 'sit') {
          this.lastBump = time;
          p.dodge = { dx: -dxh / dh, dz: -dzh / dh, v: 1.6, t: 0.35 };
          p.talkUntil = time + 2.2; p.faceYaw = Math.atan2(dxh, dzh);
          A.ui.subtitle(A.npcName?.(p) || '', A.chatter?.bumped?.() || '');
          A.audio.step?.(true, 0);
          return true;
        }
      }
    }
    // sitting on a bench
    if (p.mode === 'sit') {
      p.amp = THREE.MathUtils.lerp(p.amp, 0, 1 - Math.exp(-dt * 8));
      const S = p.seat;
      p.x = S.x; p.z = S.z; p.yaw = S.yaw; p.y = S.y;
      if (time > p.sitUntil) this.standUp(p);
      return true;
    }
    if (p.mode === 'toSeat') {
      const S = p.seat, ax = S.x + Math.sin(S.yaw) * 0.55, az = S.z + Math.cos(S.yaw) * 0.55;
      if (this.walkTo(p, ax, az, dt)) { p.mode = 'sit'; p.sitUntil = time + 25 + this.rand() * 50; p.sitT = time; }
      return true;
    }
    if (p.mode === 'toDoor') {
      if (this.walkTo(p, p.door.x, p.door.z, dt)) { p.active = false; }
      return true;
    }
    if (p.mode === 'return') {
      if (this.walkTo(p, p.ret.x, p.ret.z, dt)) {
        const b = p.back;
        if (b?.mode === 'walk' && b.block) Object.assign(p, { mode: 'walk', block: b.block, u: b.u, dir: b.dir ?? 1 });
        else if (b?.mode === 'prom') Object.assign(p, { mode: 'prom', dir: b.dir ?? 1 });
        else p.active = false;
        p.back = null;
      }
      return true;
    }
    // decisions (only near the player, only while strolling)
    if ((p.mode === 'walk' || p.mode === 'prom') && !(p.idle > 0) && !(p.talkUntil > time) && !(p.wait > 0)) {
      const df = Math.hypot(p.x - this.focus.x, p.z - this.focus.z);
      if (df < 70) {
        if (this.rand() < dt * 0.03) {
          // take a seat on a free bench nearby
          let best = null, bd = 14;
          for (const S of this.seatsList()) {
            // a claim only counts while its owner is still out there heading for (or on) it
            if (S.taken && S.taken.active && S.taken.seat === S) continue;
            const d = Math.hypot(S.x - p.x, S.z - p.z);
            if (d < bd) { bd = d; best = S; }
          }
          if (best) { this.saveRoute(p); best.taken = p; p.seat = best; p.mode = 'toSeat'; return true; }
        } else if (this.rand() < dt * 0.008) {
          // pop into a shop
          for (const pl of A.places?.list || []) {
            const d = Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z);
            if (d < 22 && d > 2) { p.mode = 'toDoor'; p.door = { x: pl.pos.x, z: pl.pos.z }; return true; }
          }
        }
      }
    }
    return false;
  }

  standUp(p) {
    if (p.seat) { p.seat.taken = null; p.x = p.seat.x + Math.sin(p.seat.yaw) * 0.55; p.z = p.seat.z + Math.cos(p.seat.yaw) * 0.55; }
    p.seat = null;
    this.rejoin(p);
  }

  rejoinIfOff(p) {
    if (p.mode !== 'walk' || !p.block) return;
    const pos = this.perim(p.block, p.u, {});
    if (Math.hypot(pos.x - p.x, pos.z - p.z) > 0.8) { p.back = { mode: 'walk', block: p.block, u: p.u, dir: p.dir, x: pos.x, z: pos.z }; p.ret = { x: pos.x, z: pos.z }; p.mode = 'return'; }
  }

  // pairs stop to chat; a weapon aimed at someone sends them running
  social(dt, time) {
    const A = this.app;
    this.socialT = (this.socialT || 0) - dt;
    if (this.socialT > 0) return;
    this.socialT = 0.35;
    const near = [];
    for (const p of this.peds) if (p.active && !p.flee && Math.abs(p.x - this.focus.x) < 50 && Math.abs(p.z - this.focus.z) < 50) near.push(p);
    // chatting pairs (a few at a time, so the street keeps moving)
    let chatting = 0;
    for (const p of near) if (p.talkUntil > time && p.mode !== 'sit') chatting++;
    for (let k = 0; k < 3 && near.length > 1 && chatting < 12; k++) {
      const p = near[Math.floor(this.rand() * near.length)];
      if ((p.mode !== 'walk' && p.mode !== 'prom') || p.talkUntil > time || p.idle > 0) continue;
      for (const q of near) {
        if (q === p || (q.mode !== 'walk' && q.mode !== 'prom') || q.talkUntil > time) continue;
        if (Math.abs(q.x - p.x) > 2.4 || Math.abs(q.z - p.z) > 2.4) continue;
        if (this.rand() < 0.12) {
          chatting += 2;
          const dur = 8 + this.rand() * 12;
          p.talkUntil = q.talkUntil = time + dur;
          p.faceYaw = Math.atan2(q.x - p.x, q.z - p.z); q.faceYaw = Math.atan2(p.x - q.x, p.z - q.z);
        }
        break;
      }
    }
    // a gun pointed at someone
    const C = A.combat;
    if (A.mode === 'explore' && C?.armed && C.aimBlend > 0.6) {
      const cam = A.camera; const o = cam.position;
      const d = _pv.set(0, 0, -1).applyQuaternion(cam.quaternion);
      for (const p of near) {
        const rx = p.x - o.x, ry = p.y + 1.2 - o.y, rz = p.z - o.z;
        const t = rx * d.x + ry * d.y + rz * d.z;
        if (t < 1 || t > 32) continue;
        const ex = rx - d.x * t, ey = ry - d.y * t, ez = rz - d.z * t;
        if (ex * ex + ey * ey + ez * ez < 0.8 * 0.8) {
          if (p.mode === 'sit' || p.mode === 'toSeat') this.standUp(p);
          this.panic(p, A.hero.pos, time, true);
        }
      }
    }
  }

  nearest(x, z, r) {
    let best = null, bd = r * r;
    for (const p of this.peds) {
      if (!p.active || p.flee) continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  tryCross(p, edge, time) {
    // continue straight across the road at the corner just reached
    const b = p.block;
    const r = b._r;
    const dirs = [[1, 0], [0, 1], [-1, 0], [0, -1]];
    const mv = dirs[edge].map((v) => v * p.dir);
    const corner = p.dir > 0 ? [[r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1], [r.x0, r.z0]][edge] : [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]][edge];
    const ni = b.i + mv[0], nj = b.j + mv[1];
    const nb = this.blockByIJ.get(`${ni},${nj}`);
    if (!nb || nb.district === 'outskirts') return;
    const roadAxis = mv[0] !== 0 ? 'z' : 'x'; // crossing an avenue => avenue traffic must stop
    const ai = mv[0] !== 0 ? (mv[0] > 0 ? b.i + 1 : b.i) : Math.round(corner[0] / P);
    const aj = mv[1] !== 0 ? (mv[1] > 0 ? b.j + 1 : b.j) : Math.round(corner[1] / P);
    if (ai < AVE_MIN || ai > AVE_MAX || aj < ST_MIN || aj > ST_MAX) return;
    if (roadAxis === 'x' && corner[0] > 400) return;
    const bx = corner[0] + mv[0] * 21, bz = corner[1] + mv[1] * 21;
    const nr = nb._r || (nb._r = this.rect(nb));
    // perimeter u of the arrival corner on the new block, continuing the same edge direction
    let u;
    if (p.dir > 0) u = [0, nr.w, nr.w + nr.d, 2 * nr.w + nr.d][edge];
    else u = [nr.w, nr.w + nr.d, 2 * nr.w + nr.d, nr.per][edge] % nr.per;
    p.pendingCross = { ax: corner[0], az: corner[1], bx, bz, len: 21, t: 0, block: nb, u, i: ai, j: aj, axis: roadAxis };
    p.wait = 25;
    p.x = corner[0]; p.z = corner[1];
  }

  render(cam, actors = null) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
    // only people near the camera are drawn, packed into contiguous slots
    const next = [0, 0, 0];
    let ui = 0, si = 0;
    const cp = cam ? cam.position : null;
    for (const p of this.peds) {
      if (!p.active) continue;
      if (cp) { const dx = p.x - cp.x, dz = p.z - cp.z; if (dx * dx + dz * dz > 175 * 175) continue; }
      const actor = actors && actors.has(p.i);
      const local = actor ? -1 : next[p.v]++;
      const gi = this.ranges[p.v][0] + local; // index into the shared arrays
      e.set(0, p.yaw, 0);
      q.setFromEuler(e);
      pos.set(p.x, p.y, p.z);
      sc.setScalar(p.scale);
      m.compose(pos, q, sc);
      if (!actor) {
        this.meshes[p.v].setMatrixAt(local, m);
        this.aWalk.setXY(gi, p.walkDist * (Math.PI * 2 / 1.45), p.amp);
        const arrs = [this.aSkin, this.aTop, this.aBottom, this.aHair];
        for (let k = 0; k < 4; k++) arrs[k].setXYZ(gi, p.cols[k][0], p.cols[k][1], p.cols[k][2]);
      }
      if (p.umbrella && !actor) {
        pos.set(p.x + Math.sin(p.yaw) * 0.12, p.y + 1.95 * p.scale, p.z + Math.cos(p.yaw) * 0.12);
        e.set(Math.sin(p.walkDist * 4.3) * 0.04, p.yaw, 0.05);
        q.setFromEuler(e);
        sc.setScalar(1);
        m.compose(pos, q, sc);
        this.umbrellas.setMatrixAt(ui, m);
        const uc = this.umbrellaCols[p.i];
        this.umbrellas.instanceColor.setXYZ(ui, uc[0], uc[1], uc[2]);
        ui++;
      }
      pos.set(p.x, p.y + 0.02, p.z);
      q.identity();
      sc.setScalar(1);
      m.compose(pos, q, sc);
      this.shadows.setMatrixAt(si++, m);
    }
    this.meshes.forEach((mm, k) => { mm.count = next[k]; mm.instanceMatrix.needsUpdate = true; });
    this.umbrellas.count = ui;
    this.shadows.count = si;
    this.umbrellas.instanceMatrix.needsUpdate = true;
    this.umbrellas.instanceColor.needsUpdate = true;
    this.shadows.instanceMatrix.needsUpdate = true;
    for (const w of this.walkViews) w.needsUpdate = true;
    for (const cv of this.colorViews) for (const at of cv) at.needsUpdate = true;
  }
}
