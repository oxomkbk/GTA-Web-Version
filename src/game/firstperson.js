import * as THREE from 'three';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ----------------------------------------------------------------------------
// First-person presentation.
//
// The world camera sits at the protagonist's eyes (HeroCam.updateFirstPerson);
// this module draws what belongs to the player's own body: forearms, hands
// and the held weapon. They live in a separate "viewmodel" scene rendered
// after the world with a cleared depth buffer and their own narrow-near
// camera, so a gun can never clip into a wall and the world camera keeps a
// sane near plane (depth precision for kilometres of city).
//
// Motion is layered and deliberately restrained: idle breathing, a small
// figure-eight sway while walking, mouse-look inertia lag, recoil that kicks
// back and settles, a reload dip-and-roll, aim-down-sights centring, and a
// short reach when interacting. No camera roll, no exaggerated bob.
// ----------------------------------------------------------------------------

const ease = (x) => x * x * (3 - 2 * x);

function canvasNoiseTexture(size, fn, srgb = false) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const [r, gg, b] = fn(x, y);
    const i = (y * size + x) * 4;
    img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = b; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// twill weave normal map for the jacket sleeve, fine pore normal for skin
function weaveNormal() {
  return canvasNoiseTexture(256, (x, y) => {
    const d = Math.sin((x + y) * 0.785 * 2) * 0.5 + Math.sin(x * 1.571) * 0.25;
    const n = (Math.random() - 0.5) * 0.25;
    return [128 + (d + n) * 40, 128 + Math.cos((x - y) * 1.571) * 22 + n * 30, 255];
  });
}
function poreNormal() {
  return canvasNoiseTexture(256, () => {
    const a = (Math.random() - 0.5) * 26, b = (Math.random() - 0.5) * 26;
    return [128 + a, 128 + b, 255];
  });
}

// a capsule segment from the origin along -z (finger phalanx, wrist, etc.)
function seg(r0, r1, len, radial = 12) {
  const pts = [];
  const N = 8;
  for (let i = 0; i <= N; i++) { const a = -Math.PI / 2 + (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r0, Math.sin(a) * r0)); }
  for (let i = 0; i <= N; i++) { const a = (i / N) * Math.PI / 2; pts.push(new THREE.Vector2(Math.cos(a) * r1, len + Math.sin(a) * r1)); }
  const g = new THREE.LatheGeometry(pts, radial);
  g.rotateX(-Math.PI / 2);
  return g;
}

// One articulated hand: palm, four fingers with three phalanges each, thumb.
// Curl values per finger drive the grip pose.
class Hand {
  constructor(skin, side) {
    this.side = side; // 1 right, -1 left
    this.root = new THREE.Group();
    const palmG = new THREE.BoxGeometry(0.082, 0.026, 0.092, 4, 2, 4);
    // round the palm: push vertices toward a superellipse
    const p = palmG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const k = 1 - 0.18 * (Math.abs(x) / 0.041) ** 4;
      p.setXYZ(i, x * (1 - 0.1 * (y > 0 ? 1 : 0) * (Math.abs(z) / 0.046) ** 2), y * k * (1 - 0.25 * (z / 0.046) ** 2 * (z > 0 ? 1 : 0)), z);
    }
    palmG.computeVertexNormals();
    const palm = new THREE.Mesh(palmG, skin);
    palm.position.z = -0.046;
    this.root.add(palm);
    this.fingers = [];
    const spec = [ // x offset, length scale, radius
      [-0.03, 0.92, 0.0085], [-0.01, 1.0, 0.0088], [0.01, 0.96, 0.0085], [0.029, 0.78, 0.0075],
    ];
    for (const [fx, ls, r] of spec) {
      const base = new THREE.Group();
      base.position.set(fx * side, 0.002, -0.092);
      const lens = [0.042 * ls, 0.026 * ls, 0.021 * ls];
      let parent = base;
      const joints = [];
      lens.forEach((L, k) => {
        const j = new THREE.Group();
        const m = new THREE.Mesh(seg(r * (1 - k * 0.07), r * (0.93 - k * 0.08), L), skin);
        j.add(m);
        if (k === 2) { // nail
          const nail = new THREE.Mesh(new THREE.SphereGeometry(r * 0.78, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.32).scale(1, 0.55, 1.45).translate(0, r * 0.38, -L * 0.62), this.nailMat || (this.nailMat = new THREE.MeshPhysicalMaterial({ color: 0xe6b8a6, roughness: 0.25, clearcoat: 0.6 })));
          j.add(nail);
        }
        parent.add(j);
        joints.push(j);
        const next = new THREE.Group();
        next.position.z = -L;
        j.add(next);
        parent = next;
      });
      this.root.add(base);
      this.fingers.push(joints);
    }
    // thumb: metacarpal + two phalanges, angled across the palm
    const tb = new THREE.Group();
    tb.position.set(-0.038 * side, -0.006, -0.018);
    tb.rotation.set(0.1, 0.75 * side, -0.5 * side);
    const tj = [];
    let par = tb;
    [[0.032, 0.0118], [0.03, 0.0102], [0.024, 0.0095]].forEach(([L, r], k) => {
      const j = new THREE.Group();
      j.add(new THREE.Mesh(seg(r, r * 0.9, L), skin));
      if (k === 2) j.add(new THREE.Mesh(new THREE.SphereGeometry(r * 0.75, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.32).scale(1, 0.55, 1.4).translate(0, r * 0.36, -L * 0.6), this.nailMat));
      par.add(j); tj.push(j);
      const n = new THREE.Group(); n.position.z = -L; j.add(n); par = n;
    });
    this.root.add(tb);
    this.thumb = tj;
    this.thumbBase = tb;
    this.root.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
  }

  // curls: 0 open .. 1 fist, per finger; thumb wrap 0..1
  pose(curls, thumb = 0.5, trigger = null) {
    this.fingers.forEach((f, i) => {
      const c = curls[i] ?? curls[0];
      f[0].rotation.x = -c * 1.45;
      f[1].rotation.x = -c * 1.55;
      f[2].rotation.x = -c * 0.95;
    });
    if (trigger != null) { // index finger on (or off) the trigger
      const f = this.fingers[0];
      f[0].rotation.x = -0.35 - trigger * 0.45; f[1].rotation.x = -0.7 - trigger * 0.6; f[2].rotation.x = -0.3 - trigger * 0.4;
    }
    this.thumb[0].rotation.x = -0.25 * thumb;
    this.thumb[1].rotation.x = -0.6 * thumb;
    this.thumb[2].rotation.x = -0.55 * thumb;
  }
}

// Forearm: jacket sleeve with a ribbed cuff, wrist and hand. Built along -z.
class Arm {
  constructor(mats, side) {
    this.root = new THREE.Group();
    const sleevePts = [];
    for (let i = 0; i <= 14; i++) {
      const t = i / 14;
      const r = 0.05 - 0.012 * t + 0.004 * Math.sin(t * Math.PI);
      sleevePts.push(new THREE.Vector2(r, t * 0.34));
    }
    const sleeveG = new THREE.LatheGeometry(sleevePts, 22);
    sleeveG.rotateX(-Math.PI / 2);
    // fabric folds: low-frequency radial wrinkles
    const p = sleeveG.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const a = Math.atan2(y, x);
      const f = 1 + 0.06 * Math.sin(a * 3 + z * 38) * Math.sin(z * 22) + 0.03 * Math.sin(a * 7 - z * 60);
      p.setXYZ(i, x * f, y * f, z);
    }
    sleeveG.computeVertexNormals();
    const sleeve = new THREE.Mesh(sleeveG, mats.sleeve);
    sleeve.position.z = 0.27;
    this.root.add(sleeve);
    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.039, 0.007, 8, 24), mats.cuff);
    cuff.position.z = -0.068;
    this.root.add(cuff);
    const wrist = new THREE.Mesh(seg(0.027, 0.029, 0.05, 14).scale(1.15, 0.8, 1), mats.skin);
    wrist.position.z = -0.03;
    this.root.add(wrist);
    if (side < 0) { // a wristwatch on the left arm
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 6, 24).scale(1.15, 0.82, 1), mats.band);
      band.position.z = -0.05;
      this.root.add(band);
      const face = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.008, 24), mats.watch);
      face.position.set(0, 0.026, -0.05);
      this.root.add(face);
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.0135, 0.0135, 0.0015, 24), mats.glass);
      glass.position.set(0, 0.0305, -0.05);
      this.root.add(glass);
    }
    this.hand = new Hand(mats.skin, side);
    this.hand.root.position.z = -0.075;
    this.root.add(this.hand.root);
    this.root.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; } });
  }
}

// Gun viewmodels: detailed procedural shapes (bevelled slides, rails,
// magazines, sights) or a scanned model when one is supplied.
export function vmGunGeometry(kind) {
  const parts = [];
  const rbox = (sx, sy, sz, x, y, z, bev = 0.004) => {
    const s = new THREE.Shape();
    const w = sx / 2, h = sy / 2, b = Math.min(bev, w * 0.4, h * 0.4);
    s.moveTo(-w + b, -h); s.lineTo(w - b, -h); s.quadraticCurveTo(w, -h, w, -h + b); s.lineTo(w, h - b); s.quadraticCurveTo(w, h, w - b, h); s.lineTo(-w + b, h); s.quadraticCurveTo(-w, h, -w, h - b); s.lineTo(-w, -h + b); s.quadraticCurveTo(-w, -h, -w + b, -h);
    const g = new THREE.ExtrudeGeometry(s, { depth: sz, bevelEnabled: false, curveSegments: 3 });
    g.translate(x, y, z - sz / 2);
    parts.push(g.toNonIndexed());
  };
  const cyl = (r, l, x, y, z, seg = 16) => parts.push(new THREE.CylinderGeometry(r, r, l, seg).rotateX(Math.PI / 2).translate(x, y, z).toNonIndexed());
  if (kind === 'smg') {
    rbox(0.042, 0.05, 0.28, 0, 0.02, -0.1); rbox(0.032, 0.1, 0.04, 0, -0.045, 0.0, 0.006); rbox(0.026, 0.14, 0.034, 0, -0.06, -0.12); cyl(0.012, 0.09, 0, 0.026, -0.28); rbox(0.03, 0.028, 0.14, 0, 0.022, 0.1); rbox(0.012, 0.012, 0.2, 0, 0.052, -0.1, 0.002); rbox(0.01, 0.02, 0.014, 0, 0.064, -0.2, 0.002); rbox(0.016, 0.022, 0.014, 0, 0.064, 0.0, 0.002);
  } else if (kind === 'shotgun') {
    rbox(0.046, 0.06, 0.42, 0, 0.018, -0.16); cyl(0.0165, 0.38, 0, 0.036, -0.52); cyl(0.0135, 0.3, 0, 0.0, -0.46); rbox(0.05, 0.05, 0.16, 0, 0.0, -0.42, 0.012); rbox(0.03, 0.11, 0.04, 0, -0.045, 0.02, 0.008); rbox(0.042, 0.09, 0.26, 0, -0.01, 0.2, 0.02); rbox(0.006, 0.01, 0.01, 0, 0.056, -0.68, 0.001);
  } else if (kind === 'rifle') {
    rbox(0.046, 0.07, 0.42, 0, 0.02, -0.14); cyl(0.012, 0.3, 0, 0.03, -0.5); cyl(0.022, 0.06, 0, 0.03, -0.66); rbox(0.054, 0.058, 0.22, 0, 0.026, -0.36, 0.01); rbox(0.03, 0.12, 0.05, 0, -0.055, 0.0, 0.008); rbox(0.03, 0.16, 0.06, 0, -0.07, -0.17, 0.008); rbox(0.04, 0.07, 0.24, 0, 0.0, 0.22, 0.012); rbox(0.016, 0.012, 0.36, 0, 0.062, -0.18, 0.002); rbox(0.03, 0.036, 0.08, 0, 0.088, -0.12, 0.006); cyl(0.013, 0.07, 0, 0.088, -0.12);
  } else { // pistol fallback
    rbox(0.03, 0.034, 0.19, 0, 0.02, -0.07, 0.006); rbox(0.028, 0.1, 0.045, 0, -0.035, 0.0, 0.008); cyl(0.0075, 0.03, 0, 0.022, -0.175); rbox(0.006, 0.008, 0.008, 0, 0.041, -0.15, 0.001); rbox(0.014, 0.008, 0.008, 0, 0.041, 0.01, 0.001);
  }
  const g = mergeGeometries(parts);
  g.computeVertexNormals();
  return g;
}

// Gloved hands built directly in the weapon's space: a fist closed around
// the grip (finger ridges, thumb, trigger finger), the support hand, and
// forearms with cuffs and jacket sleeves that leave the frame at the bottom.
function capsuleBetween(a, b, r, mat, seg = 12) {
  const d = new THREE.Vector3().subVectors(b, a);
  const L = d.length();
  const g = new THREE.CapsuleGeometry(r, Math.max(0.001, L), 6, seg);
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
function taper(a, b, r0, r1, mat, seg = 18) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 4, true);
  // soft fabric folds
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const an = Math.atan2(z, x);
    const f = 1 + 0.05 * Math.sin(an * 3 + y * 40) * Math.sin(y * 25) + 0.025 * Math.sin(an * 7 - y * 70);
    p.setXYZ(i, x * f, y, z * f);
  }
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  m.position.copy(a).addScaledVector(d, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return m;
}
function roundedBlock(sx, sy, sz, mat) {
  const g = new THREE.BoxGeometry(sx, sy, sz, 6, 6, 6);
  const p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = new THREE.Vector3(v.x / (sx / 2), v.y / (sy / 2), v.z / (sz / 2));
    const k = n.clone().normalize().lerp(n, 0.45);
    p.setXYZ(i, k.x * sx / 2, k.y * sy / 2, k.z * sz / 2);
  }
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
// fist around a vertical grip centred at c (gun space), raked back by rake
function gripFist(c, rake, side, M, { trigger = true } = {}) {
  const g = new THREE.Group();
  g.position.copy(c);
  g.rotation.x = -rake;
  const body = roundedBlock(0.05, 0.088, 0.07, M.glove);
  body.position.set(0.002 * side, -0.004, 0.016);
  g.add(body);
  // knuckle ridges wrapping the front of the grip
  for (let k = 0; k < (trigger ? 3 : 4); k++) {
    const y = (trigger ? 0.004 : 0.02) - k * 0.021;
    g.add(capsuleBetween(new THREE.Vector3(0.022 * side, y, -0.012), new THREE.Vector3(-0.02 * side, y - 0.002, -0.016), 0.0115, M.glove));
  }
  // thumb along the far side of the frame
  g.add(capsuleBetween(new THREE.Vector3(-0.024 * side, 0.02, 0.03), new THREE.Vector3(-0.022 * side, 0.034, -0.022), 0.0105, M.glove));
  if (trigger) g.add(capsuleBetween(new THREE.Vector3(0.02 * side, 0.03, 0.012), new THREE.Vector3(0.018 * side, 0.034, -0.03), 0.0098, M.glove));
  // seam and knuckle guard details
  const guard = roundedBlock(0.044, 0.012, 0.03, M.gloveDetail);
  guard.position.set(0.004 * side, 0.03, 0.038); g.add(guard);
  return g;
}
function forearm(wrist, elbow, M) {
  const g = new THREE.Group();
  const dir = new THREE.Vector3().subVectors(elbow, wrist).normalize();
  const cuffEnd = wrist.clone().addScaledVector(dir, 0.06);
  g.add(taper(wrist, cuffEnd, 0.029, 0.034, M.gloveDetail));
  g.add(taper(cuffEnd.clone().addScaledVector(dir, -0.01), elbow, 0.041, 0.058, M.sleeve));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.042, 0.006, 8, 24), M.cuff);
  ring.position.copy(cuffEnd).addScaledVector(dir, 0.004);
  ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  g.add(ring);
  return g;
}

// grip layouts per weapon: where the hands go (gun-local) and how they hold
const HOLDS = {
  pistol: { gun: [0.11, -0.11, -0.32], ads: [0.0, -0.052, -0.28], right: [0.0, -0.06, 0.03], left: [-0.012, -0.075, 0.015], leftRot: [0.25, -0.5, 0.95], muzzle: 0.19 },
  smg: { gun: [0.14, -0.14, -0.4], ads: [0.0, -0.068, -0.32], right: [0.0, -0.06, 0.02], left: [-0.004, -0.06, -0.13], leftRot: [0.2, 0.0, 1.2], muzzle: 0.33 },
  shotgun: { gun: [0.15, -0.15, -0.42], ads: [0.0, -0.062, -0.32], right: [0.0, -0.06, 0.04], left: [0.0, -0.04, -0.42], leftRot: [0.25, 0.0, 1.35], muzzle: 0.71 },
  rifle: { gun: [0.15, -0.15, -0.42], ads: [0.0, -0.094, -0.3], right: [0.0, -0.07, 0.02], left: [0.0, -0.025, -0.36], leftRot: [0.25, 0.0, 1.35], muzzle: 0.69 },
};

export class FirstPersonRig {
  constructor(app) {
    this.app = app;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(54, 1, 0.01, 6);
    this.root = new THREE.Group();
    this.scene.add(this.root);
    // light rig follows the world's sun / sky so the hands sit in the scene
    this.hemi = new THREE.HemisphereLight(0xbfd4ff, 0x40362c, 0.6);
    this.sun = new THREE.DirectionalLight(0xffffff, 1);
    this.fill = new THREE.PointLight(0xffd9b0, 0, 3, 2); // city light / muzzle flash on the hands
    this.scene.add(this.hemi, this.sun, this.sun.target, this.fill);
    const skin = new THREE.MeshPhysicalMaterial({ color: 0xc8906f, roughness: 0.52, sheen: 0.35, sheenColor: new THREE.Color(0.9, 0.45, 0.35), sheenRoughness: 0.6, normalMap: poreNormal(), normalScale: new THREE.Vector2(0.18, 0.18) });
    skin.normalMap.repeat.set(6, 6);
    const sleeve = new THREE.MeshPhysicalMaterial({ color: 0x2b3a52, roughness: 0.86, sheen: 0.6, sheenColor: new THREE.Color(0.45, 0.55, 0.75), sheenRoughness: 0.8, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.45, 0.45) });
    sleeve.normalMap.repeat.set(10, 4);
    const cuff = new THREE.MeshStandardMaterial({ color: 0x1d283a, roughness: 0.92 });
    this.mats = {
      skin, sleeve, cuff,
      band: new THREE.MeshStandardMaterial({ color: 0x1a1612, roughness: 0.6 }),
      watch: new THREE.MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.22, metalness: 1 }),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1420, roughness: 0.04, metalness: 0, clearcoat: 1 }),
      gunMetal: new THREE.MeshPhysicalMaterial({ color: 0x1a1c20, roughness: 0.32, metalness: 0.85, clearcoat: 0.3, clearcoatRoughness: 0.4 }),
      gunPoly: new THREE.MeshStandardMaterial({ color: 0x24231f, roughness: 0.68, metalness: 0.05 }),
    };
    this.mats.glove = new THREE.MeshPhysicalMaterial({ color: 0x1b1c1f, roughness: 0.62, sheen: 0.5, sheenColor: new THREE.Color(0.35, 0.36, 0.4), sheenRoughness: 0.5, normalMap: weaveNormal(), normalScale: new THREE.Vector2(0.3, 0.3) });
    this.mats.glove.normalMap.repeat.set(14, 14);
    this.mats.gloveDetail = new THREE.MeshStandardMaterial({ color: 0x2a2b2f, roughness: 0.5, metalness: 0.0 });
    this.right = new Arm(this.mats, 1);   // bare hand: interaction reach
    this.left = new Arm(this.mats, -1);
    this.root.add(this.right.root, this.left.root);
    this.left.root.visible = false;
    this.gunPivot = new THREE.Group();
    this.root.add(this.gunPivot);
    this.gloves = {};
    this.guns = {};
    for (const k of ['pistol', 'smg', 'shotgun', 'rifle']) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(vmGunGeometry(k), k === 'shotgun' ? this.mats.gunPoly : this.mats.gunMetal));
      g.visible = false;
      g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      this.gunPivot.add(g);
      this.guns[k] = g;
    }
    // gloved grips per weapon (children of the weapon so recoil moves them)
    const M = this.mats, V = (x, y, z) => new THREE.Vector3(x, y, z);
    const GRIPS = {
      pistol: { grip: V(0.0, -0.05, 0.004), rake: 0.22, support: V(-0.016, -0.066, 0.006), supRake: 0.22, rw: V(0.01, -0.1, 0.05), re: V(0.16, -0.36, 0.42), lw: V(-0.03, -0.1, 0.05), le: V(-0.2, -0.36, 0.4) },
      smg: { grip: V(0.0, -0.045, 0.0), rake: 0.18, support: V(0.0, -0.075, -0.12), supRake: 0.1, rw: V(0.01, -0.095, 0.05), re: V(0.17, -0.36, 0.42), lw: V(-0.012, -0.12, -0.1), le: V(-0.22, -0.38, 0.24) },
      shotgun: { grip: V(0.0, -0.045, 0.02), rake: 0.25, support: V(0.0, -0.03, -0.42), supRake: 1.45, rw: V(0.01, -0.095, 0.07), re: V(0.17, -0.36, 0.44), lw: V(-0.02, -0.06, -0.4), le: V(-0.24, -0.34, 0.0) },
      rifle: { grip: V(0.0, -0.055, 0.0), rake: 0.25, support: V(0.0, -0.005, -0.36), supRake: 1.45, rw: V(0.01, -0.105, 0.05), re: V(0.17, -0.37, 0.42), lw: V(-0.02, -0.03, -0.34), le: V(-0.24, -0.34, 0.02) },
    };
    this.GRIPS = GRIPS;
    for (const [k, G] of Object.entries(GRIPS)) {
      const set = new THREE.Group();
      set.add(gripFist(G.grip, G.rake, 1, M));
      set.add(forearm(G.rw, G.re, M));
      const sup = new THREE.Group();
      sup.add(gripFist(G.support, G.supRake, -1, M, { trigger: false }));
      sup.add(forearm(G.lw, G.le, M));
      set.add(sup);
      set.userData.support = sup;
      set.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
      set.visible = false;
      this.guns[k].add(set);
      this.gloves[k] = set;
    }
    // muzzle flash sprite (additive star)
    const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.6, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: canvasNoiseTexture(64, (x, y) => { const dx = x - 32, dy = y - 32; const r = Math.hypot(dx, dy) / 32; const a = Math.atan2(dy, dx); const v = Math.max(0, 1 - r * (1.4 - 0.6 * Math.abs(Math.cos(a * 3)))) ** 2 * 255; return [v, v, v]; }) });
    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), fm);
    this.flash.visible = false;
    this.gunPivot.add(this.flash);
    // state
    this.sway = new THREE.Vector2();
    this.swayVel = new THREE.Vector2();
    this.lastYaw = 0; this.lastPitch = 0;
    this.phase = 0;
    this.kick = 0; this.kickVel = 0;
    this.show = 0;       // raise/lower blend for the hands
    this.reach = 0;      // interaction reach animation (0..1 progress)
    this.equipT = 1;
    this.cur = null;
    this.buildCockpit();
    this.pass = new RenderPass(this.scene, this.camera);
    this.pass.clear = false;
    this.pass.clearDepth = true;
    this.enabled = false;
  }

  // Driver's cockpit for the in-car view: dashboard, instrument binnacle with
  // live speed / rev needles, a steering wheel that follows the steering
  // input, gloved hands at quarter-to-three, A-pillars and a mirror.
  buildCockpit() {
    const M = this.mats;
    const g = new THREE.Group();
    const dashMat = new THREE.MeshPhysicalMaterial({ color: 0x15161a, roughness: 0.72, sheen: 0.3, sheenColor: new THREE.Color(0.2, 0.2, 0.22) });
    const trim = new THREE.MeshStandardMaterial({ color: 0x3a3c42, roughness: 0.35, metalness: 0.8 });
    const dash = roundedBlock(1.9, 0.16, 0.42, dashMat);
    dash.position.set(0.25, -0.42, -0.78); g.add(dash);
    const hoodLip = roundedBlock(1.9, 0.04, 0.12, trim); hoodLip.position.set(0.25, -0.34, -0.97); g.add(hoodLip);
    // binnacle with two gauges drawn on a canvas
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 192;
    this.gaugeCtx = cv.getContext('2d');
    this.gaugeTex = new THREE.CanvasTexture(cv); this.gaugeTex.colorSpace = THREE.SRGBColorSpace;
    const bin = roundedBlock(0.36, 0.13, 0.12, dashMat); bin.position.set(0, -0.31, -0.62); g.add(bin);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.12), new THREE.MeshBasicMaterial({ map: this.gaugeTex, toneMapped: false }));
    face.position.set(0, -0.305, -0.556); face.rotation.x = -0.12; g.add(face);
    // steering wheel
    const wheel = new THREE.Group();
    wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.016, 12, 48), dashMat));
    for (const a of [0, Math.PI * 0.62, -Math.PI * 0.62]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.022, 0.012), trim);
      sp.position.set(Math.cos(a - Math.PI / 2) * 0.08, Math.sin(a - Math.PI / 2) * 0.08, 0); sp.rotation.z = a - Math.PI / 2; wheel.add(sp);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.03, 24).rotateX(Math.PI / 2), dashMat); wheel.add(hub);
    for (const sx of [-1, 1]) {
      const h = roundedBlock(0.05, 0.075, 0.06, M.glove);
      h.position.set(sx * 0.165, 0.0, 0.012); h.rotation.z = sx * -0.3; wheel.add(h);
      wheel.add(forearm(new THREE.Vector3(sx * 0.17, -0.03, 0.04), new THREE.Vector3(sx * 0.27, -0.2, 0.22), M));
    }
    wheel.position.set(0, -0.36, -0.5); wheel.rotation.x = -0.32;
    this.wheel = wheel; g.add(wheel);
    // A-pillars and mirror
    for (const sx of [-1, 1]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.85, 0.05), dashMat); p.position.set(sx * 0.78 + 0.25, 0.08, -0.95); p.rotation.z = sx * 0.22; p.rotation.x = -0.55; g.add(p); }
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 0.6), dashMat); roof.position.set(0.25, 0.42, -0.55); g.add(roof);
    const mirror = roundedBlock(0.2, 0.06, 0.02, dashMat); mirror.position.set(0.3, 0.3, -0.62); g.add(mirror);
    g.traverse((o) => { if (o.isMesh) o.frustumCulled = false; });
    g.visible = false;
    this.root.add(g);
    this.cockpitGroup = g;
  }

  drawGauges(car) {
    const g = this.gaugeCtx, W = 512, H = 192;
    g.fillStyle = '#05070a'; g.fillRect(0, 0, W, H);
    const dial = (cx, v, max, label, col) => {
      g.strokeStyle = '#2a3442'; g.lineWidth = 6; g.beginPath(); g.arc(cx, 110, 74, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
      g.strokeStyle = col; g.beginPath(); g.arc(cx, 110, 74, Math.PI * 0.8, Math.PI * (0.8 + 1.4 * Math.min(1, v / max))); g.stroke();
      const a = Math.PI * (0.8 + 1.4 * Math.min(1, v / max));
      g.strokeStyle = '#ff5a3c'; g.lineWidth = 4; g.beginPath(); g.moveTo(cx, 110); g.lineTo(cx + Math.cos(a) * 66, 110 + Math.sin(a) * 66); g.stroke();
      g.fillStyle = '#e8eef6'; g.font = '700 34px sans-serif'; g.textAlign = 'center'; g.fillText(label, cx, 170);
    };
    const kmh = Math.round(car.speed * 3.6);
    dial(128, kmh, 280, String(kmh), '#6fa8ff');
    const band = Math.max(1, car.stats.vmax * 3.6 / 6.2);
    const rpm = car.gear === 'N' || car.gear === 'R' ? 0.18 + Math.min(0.3, Math.abs(car.vLong || 0) * 0.03) : 0.25 + 0.7 * ((kmh % band) / band);
    dial(384, rpm, 1, String(car.gear ?? 'N'), '#ffcf7a');
    this.gaugeTex.needsUpdate = true;
  }

  // install the viewmodel pass right after the world (before AO-free post)
  attach(post) {
    const passes = post.composer.passes;
    const i = passes.indexOf(post.gtao);
    post.composer.insertPass(this.pass, i >= 0 ? i + 1 : 1);
  }

  // swap the procedural pistol for a scanned model once it has loaded
  setGunModel(kind, object, { scale = 1, rot = [0, 0, 0], offset = [0, 0, 0], muzzle = null } = {}) {
    const g = this.guns[kind];
    if (!g) return;
    if (muzzle != null) HOLDS[kind].muzzle = muzzle;
    g.clear();
    object.scale.setScalar(scale);
    object.rotation.set(...rot);
    object.position.set(...offset);
    object.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; } });
    g.add(object);
    if (this.gloves?.[kind]) g.add(this.gloves[kind]);
  }

  interact() { this.reach = 0.0001; }
  inspect() { this.inspectT = 1.9; }

  muzzleWorld(out) {
    const k = this.cur;
    if (!k || !HOLDS[k]) return null;
    this.gunPivot.updateWorldMatrix(true, false);
    return this.gunPivot.localToWorld(out.set(0, 0.024, -HOLDS[k].muzzle));
  }

  fired() { this.kickVel += 9; this.flashT = 0.05; }

  update(dt) {
    const A = this.app;
    const hc = A.heroCam;
    // modelled cars bring their own interior; the generic dashboard is for the rest
    const cockpit = A.mode === 'play' && A.chase?.view === 2 && !A.player.hero;
    this.cockpitGroup.visible = cockpit;
    if (cockpit) {
      for (const g of Object.values(this.guns)) g.visible = false;
      this.right.root.visible = false; this.left.root.visible = false;
      this.enabled = true; this.pass.enabled = true;
      const cam = A.camera;
      this.camera.position.copy(cam.position); this.camera.quaternion.copy(cam.quaternion);
      this.camera.aspect = cam.aspect; this.camera.fov = 62; this.camera.updateProjectionMatrix();
      this.root.position.copy(cam.position); this.root.quaternion.copy(cam.quaternion);
      // undo free-look so the cabin stays fixed to the car, not the eyes
      this.cockpitGroup.rotation.y = -(A.chase.orbit || 0);
      this.wheel.rotation.z = A.player.steer * 1.6;
      if (((A.time * 20) | 0) !== this.lastGauge) { this.lastGauge = (A.time * 20) | 0; this.drawGauges(A.player); }
      const sl = A.sunLight;
      this.sun.color.copy(sl.color); this.sun.intensity = sl.intensity * 0.6;
      this.sun.position.copy(sl.position).sub(sl.target.position).normalize().multiplyScalar(5).add(cam.position);
      this.sun.target.position.copy(cam.position);
      this.hemi.intensity = 0.3 + THREE.MathUtils.clamp(sl.intensity / 3, 0, 1) * 0.6;
      this.scene.environment = A.scene.environment;
      return;
    }
    const active = A.mode === 'explore' && hc.firstPerson && A.hero.visible && !A.game.photoView && !A.hero.down;
    const C = A.combat;
    const kind = active && C.armed ? C.current : null;
    // equip/holster transitions: lower the old weapon, raise the new one
    if (kind !== this.cur) {
      if (this.show > 0.02 && this.cur) this.show = Math.max(0, this.show - dt * 7);
      else {
        this.cur = kind;
        for (const [k, g] of Object.entries(this.guns)) g.visible = k === kind;
      }
    } else this.show = Math.min(1, this.show + dt * (kind ? 4.5 : 6));
    if (this.reach > 0) this.reach += dt / 0.55;
    if (this.reach >= 1) this.reach = 0;
    const reachK = this.reach > 0 ? Math.sin(this.reach * Math.PI) : 0;
    this.enabled = active && (this.cur != null || reachK > 0.001);
    this.pass.enabled = this.enabled;
    if (!this.enabled) return;

    const cam = A.camera;
    this.camera.position.copy(cam.position);
    this.camera.quaternion.copy(cam.quaternion);
    this.camera.aspect = cam.aspect;
    this.camera.updateProjectionMatrix();
    this.root.position.copy(cam.position);
    this.root.quaternion.copy(cam.quaternion);
    // lighting follows the world
    const at = A.atmo;
    const sl = A.sunLight;
    this.sun.color.copy(sl.color);
    this.sun.intensity = sl.intensity * 0.9;
    this.sun.position.copy(sl.position).sub(sl.target.position).normalize().multiplyScalar(5).add(cam.position);
    this.sun.target.position.copy(cam.position);
    const day = THREE.MathUtils.clamp(sl.intensity / 3, 0, 1);
    this.hemi.intensity = 0.25 + day * 0.9;
    this.hemi.color.setRGB(...(at?.hemiSky || [0.55, 0.62, 0.8]));
    this.scene.environment = A.scene.environment;
    this.scene.environmentIntensity = (A.scene.environmentIntensity ?? 1) * 0.9;
    // city glow keeps hands readable at night; muzzle flash lights them up
    this.flashT = Math.max(0, (this.flashT || 0) - dt);
    this.fill.intensity = (1 - day) * 0.5 + (this.flashT > 0 ? 6 : 0);
    this.fill.position.set(0.1, 0.05, -0.5).applyQuaternion(cam.quaternion).add(cam.position);

    // ---- motion layers
    const hero = A.hero;
    const dyaw = Math.atan2(Math.sin(hc.yaw - this.lastYaw), Math.cos(hc.yaw - this.lastYaw));
    const dpitch = hc.pitch - this.lastPitch;
    this.lastYaw = hc.yaw; this.lastPitch = hc.pitch;
    // look inertia: spring toward the opposite of the turn
    const tx = THREE.MathUtils.clamp(-dyaw / Math.max(dt, 1e-3) * 0.012, -0.05, 0.05);
    const ty = THREE.MathUtils.clamp(dpitch / Math.max(dt, 1e-3) * 0.01, -0.04, 0.04);
    this.swayVel.x += ((tx - this.sway.x) * 120 - this.swayVel.x * 18) * dt;
    this.swayVel.y += ((ty - this.sway.y) * 120 - this.swayVel.y * 18) * dt;
    this.sway.addScaledVector(this.swayVel, dt);
    const speed = hero.grounded ? hero.speed : 0;
    this.phase += dt * (speed > 0.3 ? 1.9 + speed * 0.9 : 0);
    const mv = Math.min(1, speed / 3.3);
    const sprint = THREE.MathUtils.clamp((speed - 4) / 2.5, 0, 1);
    const ads = C.aimBlend;
    const t = A.time;
    const breathe = Math.sin(t * 1.6) * 0.0016;
    const bobX = Math.sin(this.phase) * 0.009 * mv * (1 - ads * 0.85);
    const bobY = -Math.abs(Math.cos(this.phase)) * 0.008 * mv * (1 - ads * 0.85) + breathe;
    // recoil spring
    this.kickVel += (-this.kick * 260 - this.kickVel * 22) * dt;
    this.kick += this.kickVel * dt;
    // reload: dip and roll the weapon, left hand drops to the magazine well
    const w = C.weapon;
    const rl = C.reloading > 0 && w ? 1 - C.reloading / w.reload : 0;
    const rk = rl > 0 ? Math.sin(Math.min(1, rl) * Math.PI) : 0;
    const air = hero.grounded ? 0 : THREE.MathUtils.clamp(-hero.vel.y * 0.004, -0.02, 0.02);

    const H = HOLDS[this.cur] || HOLDS.pistol;
    const low = 1 - ease(this.show);
    const gp = new THREE.Vector3().fromArray(H.gun).lerp(new THREE.Vector3().fromArray(H.ads), ease(ads));
    gp.x += bobX + this.sway.x * (1 - ads * 0.7);
    gp.y += bobY + this.sway.y * (1 - ads * 0.7) - low * 0.28 - rk * 0.06 - sprint * 0.03 + air;
    gp.z += this.kick * 0.06;
    // inspect: the weapon comes in and turns to show its sides
    this.inspectT = Math.max(0, (this.inspectT || 0) - dt);
    if (C.aimBlend > 0.3 || this.kickVel > 1) this.inspectT = 0;
    const iu = this.inspectT > 0 ? 1 - this.inspectT / 1.9 : 0;
    const iw = this.inspectT > 0 ? ease(Math.min(1, iu / 0.18)) * (1 - ease(Math.max(0, (iu - 0.82) / 0.18))) : 0;
    gp.x -= 0.08 * iw; gp.y += 0.03 * iw; gp.z += 0.06 * iw;
    this.gunPivot.position.copy(gp);
    this.gunPivot.rotation.set(
      this.kick * 0.18 - low * 0.6 + rk * 0.35 - sprint * 0.25 + this.sway.y * 1.5,
      this.sway.x * 1.5 + sprint * 0.55 * (1 - ads) + 0.045 * (1 - ads),
      -rk * 0.9 + bobX * 2 + sprint * 0.25,
      'YXZ');
    if (iw > 0) { this.gunPivot.rotation.y += (0.9 + Math.sin(iu * Math.PI * 2) * 0.7) * iw; this.gunPivot.rotation.z += Math.sin(iu * Math.PI * 2) * 0.45 * iw; this.gunPivot.rotation.x += 0.15 * iw; }
    this.flash.visible = this.flashT > 0;
    if (this.flash.visible) { this.flash.position.set(0, 0.024, -H.muzzle - 0.04); this.flash.rotation.z = Math.random() * 6.28; this.flash.scale.setScalar(0.7 + Math.random() * 0.6); }

    // ---- hands
    const R = this.right;
    for (const [k, set] of Object.entries(this.gloves)) set.visible = k === this.cur;
    if (this.cur) {
      R.root.visible = false;
      // support hand drops to the magazine well and back during a reload
      const sup = this.gloves[this.cur].userData.support;
      sup.position.set(0.02 * rk, -0.12 * rk, (this.cur === 'pistol' ? 0.05 : 0.18) * rk);
      sup.rotation.set(0.6 * rk, 0, 0);
    } else {
      // empty-handed reach (interaction): the right hand comes up and out
      R.root.visible = reachK > 0.001;
      R.root.position.set(0.17 - reachK * 0.04, -0.28 + reachK * 0.14, -0.32 - reachK * 0.12);
      R.root.rotation.set(0.25, 0.25, -0.35);
      R.hand.pose([0.25 - reachK * 0.15, 0.2, 0.25, 0.35], 0.2);
    }
  }
}
