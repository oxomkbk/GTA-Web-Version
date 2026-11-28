import * as THREE from 'three';
import { cityLitPatch } from '../render/materials.js';

// ----------------------------------------------------------------------------
// The hero car: Khronos "CarConcept" (CC BY 4.0, Eric Chadwick / Darmstadt
// Graphics Group — see CREDITS.md). A fully modelled car with interior,
// separate wheel assemblies, clearcoat paint and real light lenses.
//
// prepareHeroCar() normalises it once (forward = +Z, wheels on the ground,
// centred), measures its real dimensions, and splits it into a body and four
// wheel assemblies. instance() returns a fresh copy wired for driving:
// wheel pivots (steer) with spin groups, paint / light material handles and
// the driver's eye point for the cockpit camera.
// ----------------------------------------------------------------------------

const WHEELS = [['WheelFrontL', true], ['WheelFrontR', true], ['WheelRearL', false], ['WheelRearR', false]];

export async function prepareHeroCar(lib, lights) {
  const gltf = await lib.gltf.loadAsync(`${import.meta.env.BASE_URL || '/'}assets/cars/CarConcept.glb`);
  const src = gltf.scene;
  src.updateMatrixWorld(true);
  // orientation: the headlights must end up on +Z
  const box = new THREE.Box3().setFromObject(src);
  const head = src.getObjectByName('BodyHeadlights');
  const hc = head ? new THREE.Box3().setFromObject(head).getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 0, 1);
  const c = box.getCenter(new THREE.Vector3());
  const wrap = new THREE.Group();
  wrap.add(src);
  const dx = hc.x - c.x, dz = hc.z - c.z;
  wrap.rotation.y = Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? -Math.PI / 2 : Math.PI / 2) : (dz > 0 ? 0 : Math.PI);
  wrap.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(wrap);
  const ctr = b2.getCenter(new THREE.Vector3());
  wrap.position.set(-ctr.x, -b2.min.y, -ctr.z);
  wrap.updateMatrixWorld(true);
  const size = new THREE.Box3().setFromObject(wrap).getSize(new THREE.Vector3());
  // materials: keep the PBR look, make them receive the city's lights; swap
  // screen-space transmission (a full extra scene render) for tinted glass
  const mats = new Map();
  wrap.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    const m = o.material;
    if (mats.has(m)) return;
    mats.set(m, true);
    if (m.transmission > 0) { m.transmission = 0; m.transparent = true; m.opacity = 0.42; m.color?.setRGB(0.05, 0.06, 0.07); m.roughness = 0.03; m.metalness = 0; m.depthWrite = false; }
    if (!m.transparent) cityLitPatch(m, lights, 'hero' + (m.name || m.uuid.slice(0, 6)), 0.3);
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'clearcoatNormalMap']) if (m[k]) m[k].anisotropy = 8;
  });
  // wheel centres and radius
  const wheels = WHEELS.map(([name, front]) => {
    const n = wrap.getObjectByName(name);
    const wb = new THREE.Box3().setFromObject(n);
    return { name, front, center: wb.getCenter(new THREE.Vector3()), r: wb.getSize(new THREE.Vector3()).y / 2 };
  });
  const steer = wrap.getObjectByName('InteriorSteeringCylinder') || wrap.getObjectByName('InteriorSteeringWheel01');
  const sc = steer ? new THREE.Box3().setFromObject(steer).getCenter(new THREE.Vector3()) : new THREE.Vector3(0.38, 1.0, 0.4);
  return { wrap, size, wheels, steerCenter: sc, wr: wheels[0].r };
}

// a drivable copy: { body, wheels:[{pivot, spin, front}], paint[], head[], tail[], signal[], eye }
export function instanceHeroCar(H) {
  const body = H.wrap.clone(true);
  // `frame` stands in for the car root: wheel centres were measured in this
  // frame, and the pivots will live directly under the car root
  const frame = new THREE.Group();
  frame.add(body);
  frame.updateMatrixWorld(true);
  const wheels = H.wheels.map((w) => {
    const n = body.getObjectByName(w.name);
    const pivot = new THREE.Group();
    pivot.position.copy(w.center);
    const spin = new THREE.Group();
    pivot.add(spin);
    frame.add(pivot);
    pivot.updateMatrixWorld(true);
    spin.attach(n); // keeps the wheel exactly where the artist put it
    frame.remove(pivot);
    return { pivot, spin, front: w.front };
  });
  const paint = [], head = [], tail = [], signal = [];
  body.traverse((o) => {
    if (!o.isMesh) return;
    const nm = o.material.name || '';
    if (/^Paint 1/.test(nm)) paint.push(o.material);
    if (nm === 'Headlight') head.push(o.material);
    if (nm === 'Brakelight') tail.push(o.material);
    if (nm === 'Signallight') signal.push(o.material);
  });
  // the steering wheel turns about its (raked) column
  let steerSpin = null;
  const sw = body.getObjectByName('InteriorSteeringCylinder');
  if (sw) {
    const tilt = new THREE.Group();
    tilt.position.copy(body.worldToLocal(H.steerCenter.clone()));
    tilt.rotation.x = -0.45;
    steerSpin = new THREE.Group();
    tilt.add(steerSpin);
    body.add(tilt);
    tilt.updateMatrixWorld(true);
    steerSpin.attach(sw);
  }
  // driver's eye: behind and above the steering wheel
  const eye = H.steerCenter.clone().add(new THREE.Vector3(0, 0.36, -0.36));
  frame.remove(body);
  return { body, wheels, steerSpin, paint: [...new Set(paint)], head: [...new Set(head)], tail: [...new Set(tail)], signal: [...new Set(signal)], eye };
}
