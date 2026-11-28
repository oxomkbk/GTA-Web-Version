import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createLitMaterial } from '../render/materials.js';

// ----------------------------------------------------------------------------
// Articulated character. A joint hierarchy carries sculpted parts: a modelled
// head (jaw, cheekbones, brow ridge, eye sockets), eyes with lids that blink,
// brows and lips, sculpted hair locks, five-fingered hands that curl, layered
// clothing with seams, cuffs, collar, zip and pockets, and soled sneakers.
// Static parts are merged per joint and material, so a character costs a few
// dozen draws. Fabric uses a woven normal map with sheen; skin uses sheen as a
// cheap subsurface stand-in.
//
// Animation is procedural and blended: idle breathing and weight shift, blink,
// head look, walk/run with heel strike and toe-off, finger curl, turning on
// the spot, start/stop lean, jump tuck, landing squash and banking.
// ----------------------------------------------------------------------------

let weaveTex = null;
function weaveNormal() {
  if (weaveTex) return weaveTex;
  const S = 128;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d');
  const img = x.createImageData(S, S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      // twill: diagonal ridges with thread-scale noise
      const t = ((i + j) % 8) / 8;
      const ridge = Math.sin(t * Math.PI * 2);
      const n = (Math.sin(i * 12.9898 + j * 78.233) * 43758.5453) % 1;
      const nx = ridge * 0.45 + n * 0.15, ny = Math.cos(t * Math.PI * 2) * 0.25 + n * 0.1;
      const o = (j * S + i) * 4;
      img.data[o] = 128 + nx * 127; img.data[o + 1] = 128 + ny * 127; img.data[o + 2] = 255; img.data[o + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  weaveTex = new THREE.CanvasTexture(c);
  weaveTex.wrapS = weaveTex.wrapT = THREE.RepeatWrapping;
  weaveTex.repeat.set(10, 10);
  weaveTex.anisotropy = 4;
  return weaveTex;
}

const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// sculpted head: a sphere pushed into a skull, jaw and face
function headGeometry(fem) {
  const g = new THREE.SphereGeometry(0.1, 48, 36);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const bump = (n, cx, cy, cz, r) => Math.exp(-((n.x - cx) ** 2 + (n.y - cy) ** 2 + (n.z - cz) ** 2) / (r * r));
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = v.clone().normalize();
    let sx = 0.86, sy = 1.17, sz = 1.04;
    // jaw narrows and the chin comes forward
    const low = ss(-0.15, -0.95, n.y);
    sx *= 1 - (fem ? 0.34 : 0.26) * low;
    sz *= 1 - 0.12 * low * (n.z < 0 ? 1.6 : 0.4);
    let d = 0;
    d += 0.05 * bump(n, 0, -0.82, 0.55, 0.3);                    // chin
    d += 0.035 * bump(n, 0.62, -0.02, 0.72, 0.28) + 0.035 * bump(n, -0.62, -0.02, 0.72, 0.28); // cheekbones
    d += (fem ? 0.02 : 0.045) * bump(n, 0, 0.3, 0.92, 0.32);     // brow ridge
    d -= 0.06 * bump(n, 0.36, 0.14, 0.9, 0.16) + 0.06 * bump(n, -0.36, 0.14, 0.9, 0.16); // eye sockets
    d += 0.06 * bump(n, 0, 0.35, -0.8, 0.6);                      // occiput
    d -= 0.03 * bump(n, 0.95, 0.1, 0.0, 0.35) + 0.03 * bump(n, -0.95, 0.1, 0.0, 0.35); // temples
    d += 0.04 * bump(n, 0, -0.32, 0.95, 0.2);                     // upper-lip mound
    v.set(v.x * sx, v.y * sy, v.z * sz).addScaledVector(n, d * 0.1);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

// tapered strand / lock of hair along a curve
function lock(points, r0, r1, seg = 6) {
  const curve = new THREE.CatmullRomCurve3(points);
  const g = new THREE.TubeGeometry(curve, 8, 1, seg, false);
  const p = g.attributes.position, n = g.attributes.normal;
  const ring = seg + 1;
  for (let i = 0; i < p.count; i++) {
    const k = Math.floor(i / ring) / 8;
    const r = r0 + (r1 - r0) * k;
    const c = curve.getPoint(k);
    p.setXYZ(i, c.x + n.getX(i) * r, c.y + n.getY(i) * r * 0.7, c.z + n.getZ(i) * r);
  }
  g.computeVertexNormals();
  return g;
}

export class Character {
  constructor(lights, look = {}) {
    const L = lights;
    const fem = !!look.dress || !!look.hairLong;
    const weave = weaveNormal();
    const mat = (hex, rough = 0.7, extra = {}, metal = 0) => createLitMaterial(L, { color: new THREE.Color(hex), roughness: rough, metalness: metal, clearcoat: 0, ...extra }, { key: 'char', wet: 0.3 });
    const cloth = (hex, rough = 0.82) => mat(hex, rough, { sheen: 0.6, sheenRoughness: 0.75, sheenColor: new THREE.Color(hex).lerp(new THREE.Color('#ffffff'), 0.35), normalMap: weave, normalScale: new THREE.Vector2(0.35, 0.35) });
    this.mats = {
      skin: mat(look.skin || '#c98e6b', 0.5, { sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color('#ff9f86') }),
      lip: mat(look.lip || '#b06e62', 0.38, { sheen: 0.3, sheenColor: new THREE.Color('#ff9a8a') }),
      top: cloth(look.top || '#1f2a3a'),
      top2: cloth(look.top2 || '#c9b28e', 0.75),
      bottom: cloth(look.bottom || '#23262d'),
      shoes: mat(look.shoes || '#ece9e2', 0.55),
      sole: mat(look.sole || '#d9d3c7', 0.8),
      hair: mat(look.hair || '#1a120c', 0.42, { sheen: 0.8, sheenRoughness: 0.35, sheenColor: new THREE.Color(look.hair || '#1a120c').multiplyScalar(3.5) }),
      dark: mat('#0c0c0e', 0.4),
      eye: mat('#f2efe9', 0.08, { clearcoat: 1, clearcoatRoughness: 0.02 }),
      iris: mat(look.iris || '#4a3222', 0.15, { clearcoat: 1, clearcoatRoughness: 0.02 }),
      seam: mat('#000000', 0.9),
      metal: mat('#c9c2b4', 0.3, {}, 0.9),
    };
    const M = this.mats;
    this.root = new THREE.Group();
    this.root.name = 'character';
    this.parts = []; // [joint, geometry(in joint space), material]
    const J = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    const add = (joint, geo, m, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0) => {
      const mtx = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
      const g = geo.index ? geo.toNonIndexed() : geo.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      g.applyMatrix4(mtx);
      this.parts.push([joint, g, m]);
    };
    const capsule = (r, len, seg = 12) => { const g = new THREE.CapsuleGeometry(r, Math.max(0.001, len - r * 2), 6, seg); g.translate(0, -len / 2, 0); return g; };
    const lathe = (pts, seg = 28, a0, a1) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg, a0, a1);
    const s = look.scale || 1;
    this.root.scale.setScalar(s);

    // ---------------- pelvis, spine, torso
    this.hips = J(this.root, 0, 0.98, 0);
    add(this.hips, new THREE.SphereGeometry(0.155, 24, 14), look.dress ? M.top : M.bottom, 0, -0.02, 0, 1.12, 0.78, 0.8);
    if (!look.dress) {
      add(this.hips, new THREE.TorusGeometry(0.168, 0.016, 8, 36), M.dark, 0, 0.055, 0, 1.03, 1, 0.75, Math.PI / 2); // belt
      add(this.hips, new THREE.BoxGeometry(0.045, 0.032, 0.01), M.metal, 0, 0.055, 0.127);                       // buckle
    }
    this.spine = J(this.hips, 0, 0.06, 0);
    const torso = fem
      ? [[0.001, 0.0], [0.14, 0.01], [0.128, 0.12], [0.135, 0.2], [0.158, 0.3], [0.165, 0.38], [0.165, 0.44], [0.12, 0.49], [0.06, 0.505], [0.001, 0.51]]
      : [[0.001, 0.0], [0.145, 0.01], [0.148, 0.12], [0.145, 0.22], [0.162, 0.33], [0.182, 0.42], [0.17, 0.47], [0.08, 0.5], [0.001, 0.505]];
    add(this.spine, lathe(torso), M.top, 0, 0, 0, 1.12, 1, 0.68);
    if (look.jacket) {
      // open jacket shell, lapels, zip line, pockets, hem
      const jk = lathe([[0.163, -0.07], [0.168, 0.12], [0.171, 0.3], [0.193, 0.42], [0.176, 0.476], [0.095, 0.507]], 32, Math.PI * 0.6, Math.PI * 1.8);
      add(this.spine, jk, M.top2, 0, 0, 0, 1.12, 1, 0.73);
      for (const sx of [-1, 1]) {
        add(this.spine, new THREE.BoxGeometry(0.04, 0.18, 0.006), M.top2, sx * 0.068, 0.39, 0.112, 1, 1, 1, -0.2, sx * 0.25, sx * 0.3);  // lapel
        add(this.spine, new THREE.BoxGeometry(0.07, 0.004, 0.006), M.seam, sx * 0.1, 0.085, 0.118, 1, 1, 1, 0, sx * 0.4, 0);    // pocket welt
        add(this.spine, new THREE.BoxGeometry(0.004, 0.46, 0.006), M.seam, sx * 0.165, 0.2, -0.065, 1, 1, 1, 0, 0, 0);          // side seam
        add(this.spine, new THREE.BoxGeometry(0.003, 0.5, 0.004), M.metal, sx * 0.06, 0.2, 0.121, 1, 1, 1, 0, 0, sx * 0.03);    // zip
      }
      add(this.spine, new THREE.TorusGeometry(0.1, 0.026, 10, 24, Math.PI * 1.5), M.top2, 0, 0.5, -0.012, 1.05, 1, 0.9, Math.PI / 2, 0, Math.PI * 0.75); // collar
    } else {
      add(this.spine, new THREE.TorusGeometry(0.078, 0.012, 8, 24), M.top, 0, 0.5, 0.0, 1.1, 1, 0.85, Math.PI / 2); // neckline
    }
    if (look.dress) {
      const skirt = lathe([[0.15, 0.06], [0.165, -0.06], [0.2, -0.2], [0.25, -0.38], [0.285, -0.52], [0.29, -0.55]], 36);
      // soft pleats
      const sp = skirt.attributes.position;
      for (let i = 0; i < sp.count; i++) { const a = Math.atan2(sp.getZ(i), sp.getX(i)); const y = sp.getY(i); const k = 1 + Math.sin(a * 14) * 0.035 * ss(0.0, -0.5, y); sp.setX(i, sp.getX(i) * k); sp.setZ(i, sp.getZ(i) * k * 0.86); }
      skirt.computeVertexNormals();
      this.skirtJ = J(this.hips, 0, 0, 0);
      add(this.skirtJ, skirt, M.top);
      add(this.spine, new THREE.TorusGeometry(0.135, 0.012, 8, 30), M.top2, 0, 0.12, 0, 1.12, 1, 0.68, Math.PI / 2); // sash
    }
    this.chest = J(this.spine, 0, 0.44, 0);
    this.neck = J(this.chest, 0, 0.06, 0.0);
    add(this.neck, new THREE.CylinderGeometry(0.045, 0.056, 0.1, 16), M.skin, 0, 0.02, 0);
    this.head = J(this.neck, 0, 0.068, 0.012);

    // ---------------- face
    add(this.head, headGeometry(fem), M.skin, 0, 0.09, 0.0);
    // nose: bridge + tip + nostrils
    add(this.head, capsule(0.011, 0.045, 10), M.skin, 0, 0.122, 0.096, 1, 1, 0.9, -0.42);
    add(this.head, new THREE.SphereGeometry(0.014, 14, 10), M.skin, 0, 0.078, 0.112, 1.15, 0.9, 1);
    for (const sx of [-1, 1]) add(this.head, new THREE.SphereGeometry(0.009, 10, 8), M.skin, sx * 0.011, 0.074, 0.104, 1.2, 0.8, 1);
    // lips
    add(this.head, capsule(0.0068, 0.042, 10), M.lip, 0, 0.0545, 0.0935, 1, 1, 0.6, 0, 0, Math.PI / 2);
    add(this.head, capsule(0.0075, 0.036, 10), M.lip, 0, 0.0455, 0.0905, 1, 1, 0.65, 0, 0, Math.PI / 2);
    this.eyes = [];
    for (const sx of [-1, 1]) {
      const ex = sx * 0.033, ey = 0.104, ez = 0.075;
      add(this.head, new THREE.SphereGeometry(0.0112, 16, 12), M.eye, ex, ey, ez);
      add(this.head, new THREE.SphereGeometry(0.0062, 14, 10), M.iris, ex, ey, ez + 0.0078, 1, 1, 0.5);
      add(this.head, new THREE.SphereGeometry(0.0026, 8, 6), M.dark, ex, ey, ez + 0.0108, 1, 1, 0.5);
      // eyelids (upper blinks)
      const lid = J(this.head, ex, ey, ez);
      add(lid, new THREE.SphereGeometry(0.0124, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.3), M.skin, 0, 0, 0, 1, 1, 1, -0.2);
      if (fem) add(lid, new THREE.BoxGeometry(0.026, 0.0016, 0.004), M.dark, 0, 0.004, 0.0126, 1, 1, 1, -0.2); // lash line
      this.eyes.push(lid);
      add(this.head, new THREE.SphereGeometry(0.0122, 14, 6, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.34), M.skin, ex, ey, ez); // lower lid
      // brow
      add(this.head, capsule(0.0042, 0.04, 8), M.hair, sx * 0.036, 0.131, 0.093, 1, 1, 0.6, 0, 0, sx * (Math.PI / 2 - 0.16));
      // ear
      add(this.head, new THREE.SphereGeometry(0.022, 14, 10), M.skin, sx * 0.087, 0.09, -0.004, 0.42, 1, 0.75);
      add(this.head, new THREE.TorusGeometry(0.013, 0.004, 6, 14, Math.PI * 1.4), M.skin, sx * 0.093, 0.093, -0.004, 0.6, 1, 1, 0, sx * Math.PI / 2, -0.4);
    }

    // ---------------- hair
    const cap = new THREE.SphereGeometry(0.112, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.5);
    add(this.head, cap, M.hair, 0, 0.112, -0.012, 0.92, 1.0, 1.08, -0.28);
    const rnd = (() => { let a = look.seed || 7; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
    const nLocks = look.hairLong ? 46 : 56;
    for (let k = 0; k < nLocks; k++) {
      const az = (k / nLocks) * Math.PI * 2 + rnd() * 0.2;
      const el = (look.hairLong ? 0.55 : 0.35) + rnd() * (look.hairLong ? 0.75 : 1.05);
      const base = new THREE.Vector3(Math.sin(az) * Math.cos(el) * 0.1, 0.112 + Math.sin(el) * 0.11, Math.cos(az) * Math.cos(el) * 0.11 - 0.012);
      const front = Math.cos(az) > 0.35;
      let pts;
      if (look.hairLong) {
        const len = front ? 0.12 : 0.26 + rnd() * 0.12;
        const out = new THREE.Vector3(Math.sin(az), 0, Math.cos(az)).multiplyScalar(0.03);
        pts = [base, base.clone().add(out).add(new THREE.Vector3(0, 0.01, -0.02)), base.clone().add(out.clone().multiplyScalar(1.6)).add(new THREE.Vector3(0, -len * 0.5, -0.03)), base.clone().add(out.clone().multiplyScalar(1.4)).add(new THREE.Vector3(0, -len, -0.02 - rnd() * 0.03))];
        if (front) pts = [base, base.clone().add(new THREE.Vector3(Math.sin(az) * 0.05, 0.012, 0.02)), base.clone().add(new THREE.Vector3(Math.sin(az) * 0.09 + 0.02, -0.04, 0.0)), base.clone().add(new THREE.Vector3(Math.sin(az) * 0.11, -0.11, -0.03))];
        add(this.head, lock(pts, 0.016 + rnd() * 0.006, 0.004), M.hair);
      } else {
        // short textured crop swept back and up at the front
        // short textured crop: locks lie on the scalp, swept up-and-back
        const nrm = base.clone().sub(new THREE.Vector3(0, 0.112, -0.012)).normalize();
        const dir = new THREE.Vector3(Math.sin(az) * 0.25, front ? 0.45 : -0.2, front ? -0.2 : -1).normalize();
        dir.addScaledVector(nrm, -dir.dot(nrm)).normalize();
        const p1 = base.clone().addScaledVector(dir, 0.03).addScaledVector(nrm, 0.012);
        const p2 = base.clone().addScaledVector(dir, 0.058).addScaledVector(nrm, 0.004);
        pts = [base.clone().addScaledVector(nrm, 0.004), p1, p2];
        add(this.head, lock(pts, 0.024 + rnd() * 0.006, 0.006, 6), M.hair);
      }
    }

    // ---------------- arms and hands
    this.arms = [];
    const sleeve = look.jacket ? M.top2 : M.top;
    for (const sx of [-1, 1]) {
      const sh = J(this.chest, sx * (fem ? 0.175 : 0.19), -0.02, 0);
      add(sh, new THREE.SphereGeometry(0.064, 18, 12), sleeve, 0, -0.01, 0, 1, 0.95, 1);
      const upper = J(sh, 0, 0, 0);
      add(upper, capsule(fem ? 0.046 : 0.052, 0.3), sleeve);
      add(upper, new THREE.BoxGeometry(0.004, 0.26, 0.004), M.seam, sx * 0.05, -0.15, 0);
      const elbow = J(upper, 0, -0.29, 0);
      add(elbow, new THREE.SphereGeometry(fem ? 0.04 : 0.045, 14, 10), look.sleeves === false ? M.skin : sleeve);
      const bare = look.sleeves === false;
      add(elbow, capsule(fem ? 0.038 : 0.043, 0.27), bare ? M.skin : sleeve, 0, 0, 0, 1, 1, 0.92);
      if (!bare) add(elbow, new THREE.CylinderGeometry(0.041, 0.043, 0.035, 16), sleeve, 0, -0.235, 0); // cuff
      add(elbow, new THREE.CylinderGeometry(0.03, 0.032, 0.05, 14), M.skin, 0, -0.262, 0); // wrist
      const hand = J(elbow, 0, -0.275, 0);
      // palm
      add(hand, new THREE.CapsuleGeometry(0.03, 0.04, 6, 12), M.skin, 0, -0.04, 0.004, 1.15, 1, 0.48);
      const fingers = [];
      for (let f = 0; f < 4; f++) {
        const fx = (f - 1.5) * 0.0145 * -sx;
        const base = J(hand, fx, -0.085, 0.004);
        const L1 = [0.033, 0.036, 0.034, 0.028][f];
        add(base, capsule(0.0078, L1, 8), M.skin);
        const mid = J(base, 0, -L1 + 0.006, 0);
        add(mid, capsule(0.0068, L1 * 0.85, 8), M.skin);
        fingers.push({ base, mid });
      }
      const thumb = J(hand, sx * -0.03, -0.035, 0.016);
      add(thumb, capsule(0.0088, 0.045, 8), M.skin, 0, 0, 0, 1, 1, 1, 0, 0, 0);
      thumb.rotation.set(0.5, 0, sx * 0.6);
      this.arms.push({ sh, upper, elbow, hand, fingers, thumb, side: sx });
    }

    // ---------------- legs and shoes
    this.legs = [];
    for (const sx of [-1, 1]) {
      const hip = J(this.hips, sx * 0.095, -0.04, 0);
      const legMat = look.dress ? M.skin : M.bottom;
      add(hip, capsule(fem ? 0.072 : 0.078, 0.46, 14), legMat, 0, 0, 0, 1, 1, 0.95);
      if (!look.dress) add(hip, new THREE.BoxGeometry(0.004, 0.42, 0.004), M.seam, sx * 0.077, -0.22, 0);
      const knee = J(hip, 0, -0.45, 0);
      add(knee, new THREE.SphereGeometry(fem ? 0.055 : 0.062, 14, 10), legMat);
      add(knee, capsule(fem ? 0.052 : 0.06, 0.44, 14), legMat, 0, 0, 0, 1, 1, 0.95);
      if (!look.dress) {
        add(knee, new THREE.CylinderGeometry(0.063, 0.066, 0.03, 16), M.bottom, 0, -0.405, 0); // hem roll
        add(knee, new THREE.BoxGeometry(0.004, 0.4, 0.004), M.seam, sx * 0.06, -0.2, 0);
      }
      const ankle = J(knee, 0, -0.44, 0);
      // sneaker: upper, toe cap, sole, heel tab, laces
      add(ankle, new THREE.CapsuleGeometry(0.046, 0.15, 6, 14), M.shoes, 0, -0.032, 0.045, 1.05, 0.82, 1, Math.PI / 2);
      add(ankle, new THREE.SphereGeometry(0.047, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), M.shoes, 0, -0.045, 0.118, 1.05, 0.75, 1.1, Math.PI / 2);
      add(ankle, new THREE.BoxGeometry(0.094, 0.022, 0.25), M.sole, 0, -0.068, 0.045);
      add(ankle, new THREE.BoxGeometry(0.03, 0.04, 0.012), M.sole, 0, -0.03, -0.072);
      for (let k = 0; k < 4; k++) add(ankle, new THREE.BoxGeometry(0.05, 0.004, 0.006), M.dark, 0, -0.0 - k * 0.006, 0.04 + k * 0.018, 1, 1, 1, -0.6);
      this.legs.push({ hip, knee, ankle, side: sx });
    }
    this.buildMeshes();

    this.phase = 0;
    this.blendRun = 0;
    this.blendMove = 0;
    this.air = 0;
    this.land = 0;
    this.t = Math.random() * 10;
    this.lean = 0;
    this.bank = 0;
    this.prevSpeed = 0;
    this.accLean = 0;
    this.turn = 0;
    this.blinkAt = 2 + Math.random() * 3;
    this.lookYaw = 0; this.lookPitch = 0;
    this.aim = 0; this.twoHanded = false; this.crouch = 0; this.crouchB = 0; this.aimB = 0;
    this.headYaw = 0; this.headPitch = 0;
  }

  // merge static parts per (joint, material): far fewer draw calls
  buildMeshes() {
    const groups = new Map();
    for (const [joint, g, m] of this.parts) {
      const key = joint.uuid + m.uuid;
      if (!groups.has(key)) groups.set(key, { joint, m, list: [] });
      groups.get(key).list.push(g);
    }
    for (const { joint, m, list } of groups.values()) {
      const geo = list.length > 1 ? mergeGeometries(list) : list[0];
      const mesh = new THREE.Mesh(geo, m);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      joint.add(mesh);
    }
    this.parts = null;
  }

  // speed m/s, grounded, vertical velocity, yaw rate (rad/s)
  animate(dt, speed, grounded, vy, yawRate, wave = 0) {
    this.t += dt;
    const D = THREE.MathUtils.damp;
    const move = THREE.MathUtils.clamp(speed / 1.6, 0, 1);
    const run = THREE.MathUtils.clamp((speed - 2.6) / 2.6, 0, 1);
    this.blendMove = D(this.blendMove, move, 8, dt);
    this.blendRun = D(this.blendRun, run, 6, dt);
    this.air = D(this.air, grounded ? 0 : 1, grounded ? 14 : 10, dt);
    this.land = Math.max(0, this.land - dt * 3.5);
    // start/stop: lean into acceleration, rock back when stopping
    const acc = (speed - this.prevSpeed) / Math.max(dt, 1e-3);
    this.prevSpeed = speed;
    this.accLean = D(this.accLean, THREE.MathUtils.clamp(acc * 0.025, -0.14, 0.12), 5, dt);
    // turning on the spot shuffles the feet
    this.turn = D(this.turn, speed < 0.6 ? THREE.MathUtils.clamp(Math.abs(yawRate) / 3, 0, 1) : 0, 8, dt);
    const stride = THREE.MathUtils.lerp(1.45, 2.4, this.blendRun);
    this.phase += ((speed / stride) * Math.PI * 2 + this.turn * 6.5) * dt;
    const p = this.phase;
    const m = Math.max(this.blendMove, this.turn * 0.35), r = this.blendRun, a = this.air;
    const breathe = Math.sin(this.t * 1.7) * 0.012;
    const idle = 1 - m;
    const shift = Math.sin(this.t * 0.42) * idle;
    // hips: bob, sway and weight shift
    const bob = (Math.abs(Math.cos(p)) - 0.5) * THREE.MathUtils.lerp(0.035, 0.07, r) * m;
    this.hips.position.y = 0.98 + bob - this.land * 0.12 - a * 0.02 - Math.abs(shift) * 0.006;
    this.hips.position.x = shift * 0.025;
    this.hips.rotation.y = Math.sin(p) * 0.12 * m;
    this.hips.rotation.z = Math.cos(p) * 0.045 * m + shift * 0.045;
    this.lean = D(this.lean, 0.05 * m + 0.2 * r - a * 0.08 + this.land * 0.25 + this.accLean, 6, dt);
    this.bank = D(this.bank, THREE.MathUtils.clamp(-yawRate * 0.05 * (0.3 + r), -0.25, 0.25), 6, dt);
    this.spine.rotation.set(this.lean, -this.hips.rotation.y * 1.5, this.bank - shift * 0.03);
    this.chest.rotation.set(breathe, -this.hips.rotation.y * 0.5, 0);
    this.chest.scale.set(1 + breathe, 1, 1 + breathe * 1.5);
    // head: look toward where the player is looking, with a lazy idle drift
    const wantYaw = THREE.MathUtils.clamp(this.lookYaw, -0.9, 0.9) * (0.6 + 0.4 * idle) + Math.sin(this.t * 0.23) * 0.15 * idle;
    const wantPitch = THREE.MathUtils.clamp(this.lookPitch, -0.35, 0.3) + Math.sin(this.t * 0.37) * 0.03 * idle;
    this.headYaw = D(this.headYaw, wantYaw, 4, dt);
    this.headPitch = D(this.headPitch, wantPitch, 4, dt);
    this.neck.rotation.set(-this.lean * 0.6 + this.headPitch * 0.5, this.headYaw * 0.45, 0);
    this.head.rotation.set(this.headPitch * 0.5, this.headYaw * 0.55, 0);
    // blink
    this.blinkAt -= dt;
    let lid = 0;
    if (this.blinkAt < 0) { lid = Math.sin(Math.min(1, -this.blinkAt / 0.16) * Math.PI); if (this.blinkAt < -0.16) this.blinkAt = 2 + Math.random() * 4; }
    for (const e of this.eyes) e.rotation.x = lid * 1.35;
    // legs: heel strike, roll, toe-off
    for (const leg of this.legs) {
      const ph = p + (leg.side > 0 ? Math.PI : 0);
      const swing = Math.sin(ph) * THREE.MathUtils.lerp(0.42, 0.85, r) * m;
      const kneeBend = Math.max(0, -Math.cos(ph)) * THREE.MathUtils.lerp(0.75, 1.5, r) * m + 0.06 + idle * Math.max(0, -shift * leg.side) * 0.12;
      const tuck = a * (vy > 0 ? 0.9 : 0.45);
      leg.hip.rotation.x = -swing - tuck * (leg.side > 0 ? 1.1 : 0.6) - this.land * 0.6;
      leg.hip.rotation.z = leg.side * (0.03 + idle * 0.02) - shift * 0.03;
      leg.knee.rotation.x = kneeBend + tuck * 1.4 + this.land * 1.0;
      const contact = Math.cos(ph);
      const heel = Math.max(0, Math.sin(ph)) * 0.28 * m;                  // toes up before contact
      const toeOff = Math.max(0, -Math.sin(ph)) * Math.max(0, contact) * 0.55 * m; // push-off
      leg.ankle.rotation.x = heel * 0.9 - toeOff - kneeBend * 0.25 * m + tuck * 0.35 - swing * 0.15;
    }
    if (this.skirtJ) this.skirtJ.rotation.set(-Math.sin(p) * 0.06 * m - this.lean * 0.5 + a * 0.08, 0, Math.cos(p) * 0.03 * m);
    // arms counter-swing; elbows and fingers curl more when running
    const curl = 0.3 + r * 0.9 + a * 0.3;
    for (const arm of this.arms) {
      const ph = p + (arm.side > 0 ? 0 : Math.PI);
      const swing = Math.sin(ph) * THREE.MathUtils.lerp(0.4, 0.9, r) * m;
      arm.upper.rotation.x = -swing * 0.9 - a * 1.2 * (vy > 0 ? 1 : 0.6);
      arm.upper.rotation.z = arm.side * (0.1 + a * 0.45 + idle * 0.03 + breathe) + this.bank * 0.2;
      arm.upper.rotation.y = arm.side * -0.12;
      arm.elbow.rotation.x = -(0.22 + THREE.MathUtils.lerp(0.15, 1.35, r) * m + Math.max(0, -Math.sin(ph)) * 0.3 * m) - a * 0.5;
      arm.hand.rotation.set(-0.12 - r * 0.2, arm.side * 0.35, arm.side * 0.05);
      let c = curl;
      if (wave > 0 && arm.side > 0) {
        arm.upper.rotation.z = arm.side * (1.0 + 0.3 * wave);
        arm.upper.rotation.x = -0.4 * wave;
        arm.elbow.rotation.x = -1.2 - Math.sin(this.t * 9) * 0.35 * wave;
        arm.hand.rotation.set(0, 0, Math.sin(this.t * 9) * 0.2);
        c = 0.05;
      }
      arm.fingers.forEach((f, i) => { f.base.rotation.x = c * (0.8 + i * 0.12); f.mid.rotation.x = c * 1.1; });
      arm.thumb.rotation.x = 0.5 + c * 0.4;
    }
    this.overlay(dt);
  }

  // layered poses on top of locomotion: crouch, aiming (one or two hands)
  overlay(dt) {
    const D = THREE.MathUtils.damp;
    this.crouchB = D(this.crouchB, this.crouch ? 1 : 0, 9, dt);
    this.aimB = D(this.aimB, this.aim, 14, dt);
    const c = this.crouchB, a = this.aimB;
    if (c > 0.001) {
      this.hips.position.y -= 0.34 * c;
      this.spine.rotation.x += 0.28 * c;
      for (const leg of this.legs) { leg.hip.rotation.x -= 1.0 * c; leg.knee.rotation.x += 1.55 * c; leg.ankle.rotation.x -= 0.5 * c; }
    }
    if (a > 0.001) {
      const pitch = THREE.MathUtils.clamp(this.lookPitch * 1.6, -0.6, 0.6);
      const r = this.arms[0], l = this.arms[1];
      const lerp = THREE.MathUtils.lerp;
      // counter the spine twist so the gun points where the head looks
      r.upper.rotation.x = lerp(r.upper.rotation.x, -1.5 + pitch - this.spine.rotation.x, a);
      r.upper.rotation.z = lerp(r.upper.rotation.z, -0.12, a);
      r.upper.rotation.y = lerp(r.upper.rotation.y, -0.18, a);
      r.elbow.rotation.x = lerp(r.elbow.rotation.x, -0.12, a);
      r.hand.rotation.set(lerp(r.hand.rotation.x, 0.0, a), lerp(r.hand.rotation.y, 0, a), lerp(r.hand.rotation.z, 0, a));
      const two = this.twoHanded ? 1 : 0.85;
      l.upper.rotation.x = lerp(l.upper.rotation.x, -1.35 + pitch - this.spine.rotation.x, a * two);
      l.upper.rotation.z = lerp(l.upper.rotation.z, -0.55, a * two);
      l.upper.rotation.y = lerp(l.upper.rotation.y, 0.5, a * two);
      l.elbow.rotation.x = lerp(l.elbow.rotation.x, -0.55, a * two);
      this.chest.rotation.y = lerp(this.chest.rotation.y, -this.spine.rotation.y - 0.12, a);
      for (const f of r.fingers) { f.base.rotation.x = 1.1; f.mid.rotation.x = 1.2; }
    }
  }

  landed(strength) { this.land = Math.min(1, strength); }
}
