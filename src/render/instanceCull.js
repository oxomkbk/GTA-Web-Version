import * as THREE from 'three';

// ----------------------------------------------------------------------------
// Distance culling for static, city-wide InstancedMeshes (lamp poles, palms,
// signals, benches...). One bounding sphere covers the whole city, so without
// this every instance is drawn in every pass (main, shadow, reflection, AO)
// even kilometres away. When the camera has moved, each registered mesh gets
// its instances within `dist` packed to the front and `count` set to match.
//
// Distance only (no frustum test): shadow casters just off-screen still throw
// their shadows into view. Meshes with custom per-instance attributes are
// left alone, since compacting them would scramble that data.
// ----------------------------------------------------------------------------

export class InstanceCuller {
  constructor() { this.items = []; this.last = null; this.enabled = true; }

  register(mesh, dist) {
    if (!mesh.isInstancedMesh || mesh.count < 24) return false;
    const custom = Object.values(mesh.geometry.attributes).some((a) => a.isInstancedBufferAttribute);
    if (custom) return false;
    const n = mesh.count, m = mesh.instanceMatrix.array;
    const xz = new Float32Array(n * 2);
    mesh.updateMatrixWorld(true);
    const e = mesh.matrixWorld.elements;
    for (let i = 0; i < n; i++) {
      const x = m[i * 16 + 12], y = m[i * 16 + 13], z = m[i * 16 + 14];
      xz[i * 2] = e[0] * x + e[4] * y + e[8] * z + e[12];
      xz[i * 2 + 1] = e[2] * x + e[6] * y + e[10] * z + e[14];
    }
    this.items.push({ mesh, dist, n, xz, src: m.slice(), col: mesh.instanceColor ? mesh.instanceColor.array.slice() : null });
    return true;
  }

  // register every eligible instanced mesh below `root`
  registerTree(root, dist) {
    let k = 0;
    root.traverse((o) => { if (o.isInstancedMesh && this.register(o, typeof dist === 'function' ? dist(o) : dist)) k++; });
    return k;
  }

  update(cam, scale = 1, force = false) {
    if (!this.items.length) return false;
    if (!force && this.last && Math.abs(cam.x - this.last.x) + Math.abs(cam.z - this.last.z) < 6) return false;
    this.last = { x: cam.x, z: cam.z };
    for (const it of this.items) {
      const { mesh, n, xz, src, col } = it;
      const arr = mesh.instanceMatrix.array, carr = mesh.instanceColor?.array;
      const r2 = this.enabled ? (it.dist * scale) ** 2 : Infinity;
      let k = 0;
      for (let i = 0; i < n; i++) {
        const dx = xz[i * 2] - cam.x, dz = xz[i * 2 + 1] - cam.z;
        if (dx * dx + dz * dz > r2) continue;
        arr.set(src.subarray(i * 16, i * 16 + 16), k * 16);
        if (col) carr.set(col.subarray(i * 3, i * 3 + 3), k * 3);
        k++;
      }
      mesh.count = k;
      mesh.instanceMatrix.needsUpdate = true;
      if (col) mesh.instanceColor.needsUpdate = true;
    }
    return true;
  }
}

export const _unused = THREE;
