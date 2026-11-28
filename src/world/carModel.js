import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Builder } from './builder.js';

// ----------------------------------------------------------------------------
// Lofted vehicle bodies.
// Each body is swept through ~40 stations along its length. Every station has
// a rounded cross-section (flat floor, bulged flanks, tumbled-in shoulders)
// whose height follows a smooth keyed profile (bumper → hood → belt → deck),
// and whose floor rises over each axle to cut real wheel arches. The
// greenhouse is a second loft whose sloped skin becomes windshield/backlight
// and whose side band becomes side glass, broken by A/B/C pillars.
// ----------------------------------------------------------------------------

const ss = (t) => t * t * (3 - 2 * t);
function keyed(keys, z) {
  if (z <= keys[0][0]) return keys[0][1];
  for (let i = 0; i < keys.length - 1; i++) {
    const [z0, y0] = keys[i], [z1, y1] = keys[i + 1];
    if (z <= z1) return y0 + (y1 - y0) * ss((z - z0) / Math.max(1e-4, z1 - z0));
  }
  return keys[keys.length - 1][1];
}

function loft(rings, closeEnds = true) {
  // rings: array of arrays of [x,y,z], all same length, closed loops
  const pos = [];
  const idx = [];
  const M = rings[0].length;
  for (const r of rings) for (const p of r) pos.push(p[0], p[1], p[2]);
  for (let s = 0; s < rings.length - 1; s++) {
    for (let k = 0; k < M; k++) {
      const a = s * M + k, b = s * M + (k + 1) % M, c = (s + 1) * M + k, d = (s + 1) * M + (k + 1) % M;
      idx.push(a, b, c, b, d, c);
    }
  }
  if (closeEnds) {
    for (const [s, flip] of [[0, true], [rings.length - 1, false]]) {
      const r = rings[s];
      let cx = 0, cy = 0, cz = 0;
      for (const p of r) { cx += p[0]; cy += p[1]; cz += p[2]; }
      const ci = pos.length / 3;
      pos.push(cx / M, cy / M, cz / M);
      for (let k = 0; k < M; k++) {
        const a = s * M + k, b = s * M + (k + 1) % M;
        if (flip) idx.push(ci, b, a); else idx.push(ci, a, b);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function stripGeo(quads) {
  // quads: [[p0,p1,p2,p3], ...] -> smooth-ish geometry
  const b = new Builder({});
  for (const q of quads) b.quadAuto(q[0], q[1], q[2], q[3], {});
  return b.geometry();
}

function clean(g, color) {
  let ng = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) ng.deleteAttribute(k);
  if (!ng.attributes.uv) ng.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(ng.attributes.position.count * 2), 2));
  if (color) {
    const n = ng.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { c[i * 3] = color[0]; c[i * 3 + 1] = color[1]; c[i * 3 + 2] = color[2]; }
    ng.setAttribute('color', new THREE.BufferAttribute(c, 3));
  }
  return ng;
}

export function buildCar(t) {
  const { L, W, gc, wr, belt, roof, trunk, hood, bumpF, cabR, cabF, roofR, roofF, wb } = t;
  const hl = L / 2;
  const axF = hl - wb * 0.62 - (t.bus ? 1.2 : 0), axR = -hl + wb * 0.62 + (t.bus ? 2.2 : 0);
  const ar = wr + 0.06;
  const topKeys = t.bus
    ? [[-hl, roof - 0.1], [-hl + 0.1, belt + 0.05], [hl - 0.1, belt + 0.05], [hl, belt - 0.1]]
    : [[-hl, trunk - 0.3], [-hl + 0.14, trunk - 0.06], [-hl + 0.4, trunk], [cabR, belt], [cabF, belt], [hl - 0.42, hood], [hl - 0.1, hood - 0.08], [hl, bumpF]];
  const botKeys = [[-hl, gc + 0.16], [-hl + 0.35, gc], [hl - 0.35, gc], [hl, gc + 0.2]];
  const halfW = (z) => {
    const e = Math.abs(z) / hl;
    return (W / 2) * (1 - 0.06 * Math.pow(e, 6)) * (1 - (t.bus ? 0.02 : 0.1) * ss(Math.min(1, Math.max(0, (Math.abs(z) - (hl - 0.45)) / 0.45))));
  };
  const bottom = (z) => {
    let y = keyed(botKeys, z);
    for (const az of [axF, axR]) {
      const dz = z - az;
      if (Math.abs(dz) < ar) y = Math.max(y, wr + Math.sqrt(ar * ar - dz * dz) * 0.98);
    }
    return y;
  };
  const top = (z) => (t.bus ? keyed(topKeys, z) : keyed(topKeys, z));

  // stations: denser around arches and ends
  const zs = [];
  for (let i = 0; i <= 30; i++) {
    const u = i / 30;
    zs.push(-hl + (Math.sin((u - 0.5) * Math.PI) * 0.5 + 0.5) * L * 0.5 + u * L * 0.5);
  }
  for (const az of [axF, axR]) for (let k = -4; k <= 4; k++) zs.push(az + (k / 4) * ar * 1.04);
  zs.sort((a, b) => a - b);
  const zsU = zs.filter((z, i) => i === 0 || z - zs[i - 1] > 0.01);

  const section = (z) => {
    const yb = bottom(z), yt = t.bus ? (z > hl - 0.15 || z < -hl + 0.15 ? keyed(topKeys, z) : belt) : top(z);
    const h = Math.max(0.05, yt - yb);
    const w = halfW(z);
    const right = [[0, yb], [0.86 * w, yb], [0.975 * w, yb + 0.1 * h], [w, yb + 0.42 * h], [0.99 * w, yb + 0.78 * h], [0.93 * w, yt - 0.02], [0.66 * w, yt], [0, yt + 0.01]];
    const ring = right.map(([x, y]) => [x, y, z]);
    for (let k = right.length - 2; k >= 1; k--) ring.push([-right[k][0], right[k][1], z]);
    return ring;
  };
  const body = loft(zsU.map(section));
  const bodyParts = [clean(body)];

  // ---------------- greenhouse
  const glassQuads = [], skinQuads = [];
  const gz = [];
  const gs = t.bus ? 30 : 18;
  const g0 = t.bus ? -hl + 0.12 : cabR, g1 = t.bus ? hl - 0.1 : cabF;
  for (let i = 0; i <= gs; i++) gz.push(g0 + (g1 - g0) * i / gs);
  const rR = t.bus ? -hl + 0.2 : roofR, rF = t.bus ? hl - 0.4 : roofF;
  const roofAt = (z) => {
    const crown = 0.025 * (1 - Math.pow((z - (rR + rF) / 2) / ((rF - rR) / 2 + 0.6), 2));
    return keyed([[g0, belt], [rR, roof], [rF, roof], [g1, belt]], z) + Math.max(0, crown);
  };
  const tumble = t.bus ? 0.05 : t.trunk > 1.5 ? 0.1 : t.belt > 1.1 ? 0.16 : 0.24;
  const pillarZ = t.bus ? Array.from({ length: 8 }, (_, k) => rR + 1.1 + k * 1.36) : t.trunk > 1.5 ? [(rR + rF) / 2 + 0.25, rR + 0.35] : [(rR + rF) / 2 + 0.15];
  const ring = (z) => {
    const y0 = Math.max(belt, top(z)) - 0.005;
    const y1 = roofAt(z);
    const wbelt = halfW(z) * 0.94;
    const wroof = Math.max(0.2, wbelt - tumble);
    return { y0, y1, wbelt, wroof };
  };
  for (let i = 0; i < gs; i++) {
    const za = gz[i], zb = gz[i + 1];
    const A = ring(za), B = ring(zb);
    if (A.y1 - A.y0 < 0.01 && B.y1 - B.y0 < 0.01) continue;
    const zm = (za + zb) / 2;
    const frontSlope = zm > rF, rearSlope = zm < rR;
    let pillar = pillarZ.some((pz) => Math.abs(zm - pz) < (t.bus ? 0.09 : 0.07));
    if (frontSlope && !t.bus) pillar = true; // A-pillar band
    if (rearSlope && t.trunk < 1.5 && !t.bus) pillar = true; // C-pillar
    for (const sx of [1, -1]) {
      const a0 = [sx * A.wbelt, A.y0, za], a1 = [sx * A.wroof, A.y1 - 0.02, za];
      const b0 = [sx * B.wbelt, B.y0, zb], b1 = [sx * B.wroof, B.y1 - 0.02, zb];
      const q = sx > 0 ? [b0, a0, a1, b1] : [a0, b0, b1, a1];
      (pillar ? skinQuads : glassQuads).push(q);
      // roof / windshield skin
      const a2 = [0, A.y1 + 0.01, za], b2 = [0, B.y1 + 0.01, zb];
      const r = sx > 0 ? [b1, a1, a2, b2] : [a1, b1, b2, a2];
      const sloped = (frontSlope || rearSlope) && Math.abs(A.y1 - B.y1) > (t.bus ? 0.002 : 0.012);
      (sloped ? glassQuads : skinQuads).push(r);
    }
  }
  bodyParts.push(clean(stripGeo(skinQuads)));
  // headliner + pillar insides (seen through the glass)
  const inner = skinQuads.map((q) => [q[1], q[0], q[3], q[2]].map((p) => [p[0] * 0.985, p[1] - 0.012, p[2]]));
  const glass = clean(stripGeo(glassQuads));

  // ---------------- dark trim, interior, details
  const d = new Builder({ color: 3 });
  const black = [0.018, 0.018, 0.02], chrome = [0.5, 0.52, 0.55], plate = [0.42, 0.42, 0.4], seat = [0.03, 0.03, 0.035];
  // bumpers and lower cladding
  d.box(0, gc + 0.16, hl - 0.06, W * 0.92, 0.2, 0.16, { color: black });
  d.box(0, gc + 0.16, -hl + 0.06, W * 0.92, 0.2, 0.16, { color: black });
  // grille + plates
  if (!t.bus) d.box(0, (bumpF + gc) / 2 + 0.16, hl - 0.03, W * 0.45, 0.2, 0.1, { color: [0.008, 0.008, 0.01] });
  d.box(0, gc + 0.36, hl + 0.02, 0.52, 0.12, 0.02, { color: plate });
  d.box(0, (t.bus ? 0.9 : trunk - 0.42), -hl - 0.02, 0.52, 0.12, 0.02, { color: plate });
  // underbody
  d.box(0, gc * 0.7, 0, W - 0.25, 0.08, L - 0.9, { color: black });
  // side skirts
  for (const sx of [-1, 1]) d.box(sx * (halfW(0) - 0.02), gc + 0.06, (axF + axR) / 2, 0.06, 0.12, axF - axR - ar * 2.1, { color: black });
  // mirrors
  if (!t.bus) for (const sx of [-1, 1]) {
    d.beam([sx * (halfW(cabF) * 0.92), belt + 0.06, cabF - 0.12], [sx * (halfW(cabF) + 0.12), belt + 0.1, cabF - 0.1], 0.04, 0.04, { color: black });
    d.box(sx * (halfW(cabF) + 0.16), belt + 0.12, cabF - 0.1, 0.16, 0.11, 0.07, { color: black });
  } else for (const sx of [-1, 1]) {
    d.beam([sx * (W / 2), roof - 0.3, hl - 0.2], [sx * (W / 2 + 0.35), roof - 0.4, hl + 0.25], 0.05, 0.05, { color: black });
    d.box(sx * (W / 2 + 0.38), roof - 0.75, hl + 0.28, 0.08, 0.5, 0.2, { color: black });
  }
  // door seams and handles (thin dark lines on the flanks)
  const doorZ = t.bus ? [] : t.trunk > 1.5 && t.L > 5 ? [cabF - 0.05, cabF - 1.2] : [cabF - 0.02, (cabR + cabF) / 2 + 0.12, cabR + 0.1];
  for (const sx of [-1, 1]) {
    for (const z of doorZ) d.box(sx * (halfW(z) + 0.003), (gc + 0.2 + belt) / 2, z, 0.012, belt - gc - 0.3, 0.012, { color: black });
    for (const z of doorZ.slice(0, 2)) d.box(sx * (halfW(z) + 0.012), belt - 0.12, z - 0.28, 0.02, 0.03, 0.16, { color: chrome });
  }
  // interior: dashboard, seats with headrests
  if (!t.bus) {
    d.box(0, belt + 0.02, cabF - 0.25, W * 0.82, 0.14, 0.4, { color: seat });
    const rows = t.L > 5.2 && t.trunk > 1.5 ? [cabF - 1.0, cabF - 1.9] : [cabF - 0.95, cabR + 0.5];
    for (const z of rows) for (const sx of [-1, 1]) {
      d.box(sx * W * 0.2, belt - 0.05, z, W * 0.32, 0.55, 0.12, { color: seat });
      d.box(sx * W * 0.2, belt + 0.42, z - 0.02, 0.22, 0.18, 0.1, { color: seat });
    }
  } else {
    for (let z = -hl + 1.4; z < hl - 2.2; z += 0.95) for (const sx of [-1, 1]) { d.box(sx * 0.62, belt - 0.05, z, 0.85, 0.08, 0.45, { color: [0.05, 0.08, 0.16] }); d.box(sx * 0.62, belt + 0.22, z - 0.2, 0.85, 0.5, 0.07, { color: [0.05, 0.08, 0.16] }); }
    // livery stripe and front door
    for (const sx of [-1, 1]) d.box(sx * (W / 2 + 0.004), belt - 0.25, 0, 0.01, 0.18, L - 0.6, { color: [0.02, 0.18, 0.42] });
    // folding doors: dark rubber seals framing the glass
    for (const dz of [hl - 1.1, -0.6]) for (const o of [-0.55, 0, 0.55]) d.box(W / 2 - 0.02, (gc + 0.3 + roof - 0.3) / 2, dz + o, 0.04, roof - gc - 0.6, 0.05, { color: [0.02, 0.02, 0.02] });
  }
  // light housings
  const hy = t.bus ? gc + 0.55 : (bumpF + hood) / 2 + 0.02;
  for (const sx of [-1, 1]) d.box(sx * (halfW(hl - 0.15) - 0.3), hy, hl - 0.1, 0.5, 0.17, 0.16, { color: [0.06, 0.06, 0.065] });
  const darkGeo = mergeGeometries([clean(d.geometry()), clean(stripGeo(inner), [0.06, 0.06, 0.065])]);

  // ---------------- lamps
  const h = new Builder({});
  for (const sx of [-1, 1]) {
    h.box(sx * (halfW(hl - 0.15) - 0.32), hy, hl - 0.03, 0.4, 0.09, 0.06, {});
    h.box(sx * (halfW(hl - 0.15) - 0.32), hy - 0.075, hl - 0.04, 0.36, 0.022, 0.05, {}); // DRL strip
  }
  if (t.taxi) h.box(0, roof + 0.14, (roofR + roofF) / 2, 0.75, 0.22, 0.26, {});
  if (t.bus) h.box(0, roof - 0.28, hl + 0.012, W * 0.7, 0.3, 0.02, {}); // destination sign
  const headGeo = clean(h.geometry());
  const tl = new Builder({});
  const ty = t.bus ? 1.0 : trunk - 0.2;
  for (const sx of [-1, 1]) {
    tl.box(sx * (halfW(-hl + 0.1) - 0.22), ty, -hl + 0.05, 0.36, 0.12, 0.1, {});
    if (t.trunk > 1.5 || t.bus) tl.box(sx * (halfW(-hl + 0.1) - 0.08), ty + 0.35, -hl + 0.06, 0.1, 0.5, 0.08, {});
  }
  if (!t.bus && t.trunk < 1.5 && t.weight > 8) tl.box(0, ty + 0.04, -hl + 0.03, W * 0.6, 0.03, 0.05, {});
  tl.box(0, (t.bus ? roof - 0.1 : trunk > 1.5 ? roof - 0.04 : trunk + 0.02), -hl + 0.12, 0.3, 0.025, 0.04, {}); // 3rd brake light
  const tailGeo = clean(tl.geometry());

  let cabinGeo = null;
  if (t.bus) {
    const cb = new Builder({});
    cb.box(0, roof - 0.12, 0, W - 0.5, 0.04, L - 1.2, {});
    cabinGeo = clean(cb.geometry());
  }
  const wheels = [];
  for (const az of [axF, axR]) for (const sx of [-1, 1]) wheels.push({ x: sx * (W / 2 - 0.16), y: wr, z: az, front: az === axF });
  return { body: mergeGeometries(bodyParts), glass, dark: darkGeo, head: headGeo, tail: tailGeo, cabin: cabinGeo, wheels, wr, W, L, hy };
}

// Unit wheel (radius 1, axle along X): tyre with sidewall bulge + 5-spoke rim.
export function buildWheel() {
  const prof = [[0.64, -0.46], [0.82, -0.52], [0.95, -0.47], [1.0, -0.32], [1.0, 0.32], [0.95, 0.47], [0.82, 0.52], [0.64, 0.46]].map(([r, y]) => new THREE.Vector2(r, y));
  const tyre = new THREE.LatheGeometry(prof, 18);
  tyre.rotateZ(Math.PI / 2);
  const parts = [clean(tyre, [0.02, 0.02, 0.022])];
  const barrel = new THREE.CylinderGeometry(0.64, 0.64, 0.7, 14, 1, true);
  barrel.rotateZ(Math.PI / 2);
  parts.push(clean(barrel, [0.12, 0.12, 0.13]));
  const b = new Builder({ color: 3 });
  const rim = [0.42, 0.43, 0.45];
  b.cylinder(0, 0, 0, 0.6, 0.04, 14, { color: [0.2, 0.2, 0.21] });
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2;
    b.beam([0, 0.03, 0], [Math.cos(a) * 0.6, 0.03, Math.sin(a) * 0.6], 0.16, 0.06, { color: rim });
  }
  const rimGeo = b.geometry();
  rimGeo.rotateZ(Math.PI / 2);
  rimGeo.translate(0.36, 0, 0);
  const hub = new THREE.CylinderGeometry(0.16, 0.18, 0.08, 12);
  hub.rotateZ(Math.PI / 2);
  hub.translate(0.38, 0, 0);
  parts.push(clean(rimGeo), clean(hub, rim));
  // mirrored rim for the inner face is unnecessary (never visible)
  return mergeGeometries(parts);
}
