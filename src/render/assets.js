import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';

// ----------------------------------------------------------------------------
// Scanned asset library (Poly Haven CC0 + three.js example models, see
// CREDITS.md). Surfaces are packed into texture arrays so a single material
// can choose between asphalt, granite, pavers, sand, plaster, brick... per
// pixel without burning a texture unit per map:
//   ground array : 0 asphalt_02 (3.0 m)  1 granite_tile (2.3 m)
//                  2 patterned_paving_02 (1.8 m)  3 coast_sand_01 (15 m)
//   wall array   : 0 white_plaster_rough_02 (1 m)  1 red_brick_03 (1 m)
//                  2 concrete_wall_008 (2.71 m)  3 rectangular_facade_tiles_02 (2.1 m)
// Each array has three maps: albedo (sRGB), normal (GL), ARM (AO/rough/metal).
// ----------------------------------------------------------------------------

const BASE = `${import.meta.env.BASE_URL || '/'}assets/`;
// road: cracked & patched asphalt; sidewalk: concrete pavement; promenade:
// herringbone brick; sand. Sizes are the scans' real-world widths (m).
export const GROUND_SETS = ['road_damaged', 'concrete_pavement_02', 'herringbone_pavement_02', 'coast_sand_01'];
export const GROUND_SIZE = [3.3, 1.8, 2.48, 15.0];
// stucco, brick, concrete tile façade (towers), precast concrete panels (condos)
export const WALL_SETS = ['white_plaster_rough_02', 'red_brick_03', 'concrete_tile_facade', 'concrete_panels'];
export const WALL_SIZE = [1.0, 1.0, 2.09, 8.0];

function loadImage(url) {
  return new Promise((res, rej) => {
    const im = new Image();
    im.decoding = 'async';
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('image ' + url));
    im.src = url;
  });
}

// Build a mipmapped, anisotropic 2D texture array from same-sized images.
async function buildArray(urls, size, srgb, aniso) {
  const imgs = await Promise.all(urls.map(loadImage));
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });
  const data = new Uint8Array(size * size * 4 * imgs.length);
  imgs.forEach((im, i) => {
    g.clearRect(0, 0, size, size);
    g.drawImage(im, 0, 0, size, size);
    data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
  });
  const t = new THREE.DataArrayTexture(data, size, size, imgs.length);
  t.format = THREE.RGBAFormat;
  t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.needsUpdate = true;
  return t;
}

async function surfaceArrays(sets, size, aniso) {
  const url = (n, m) => `${BASE}tex/${n}_${m}.webp`;
  const [diff, nor, arm] = await Promise.all([
    buildArray(sets.map((n) => url(n, 'diff')), size, true, aniso),
    buildArray(sets.map((n) => url(n, 'nor_gl')), size, false, aniso),
    buildArray(sets.map((n) => url(n, 'arm')), size, false, aniso),
  ]);
  return { diff, nor, arm };
}

// shared uniforms the ground / facade shaders bind to (filled when loaded)
export const surfaceUniforms = {
  uGDiff: { value: null }, uGNor: { value: null }, uGArm: { value: null },
  uWDiff: { value: null }, uWNor: { value: null }, uWArm: { value: null },
  uGScale: { value: new THREE.Vector4(...GROUND_SIZE.map((s) => 1 / s)) },
  uWScale: { value: new THREE.Vector4(...WALL_SIZE.map((s) => 1 / s)) },
  uPBROn: { value: 0 },
};

export class AssetLibrary {
  constructor(renderer) {
    this.renderer = renderer;
    this.gltf = new GLTFLoader();
    this.models = new Map();
    this.ready = false;
    this.texSize = 1024;
  }

  async loadSurfaces(quality = 'high') {
    this.texQ = quality;
    const size = quality === 'low' ? 512 : 1024;
    const KEYS = ['uGDiff', 'uGNor', 'uGArm', 'uWDiff', 'uWNor', 'uWArm'];
    const old = Object.fromEntries(KEYS.map((k) => [k, surfaceUniforms[k].value]));
    const an = Math.min(16, this.renderer.capabilities.getMaxAnisotropy());
    const [gnd, wall] = await Promise.all([surfaceArrays(GROUND_SETS, size, an), surfaceArrays(WALL_SETS, size, an)]);
    const U = surfaceUniforms;
    U.uGDiff.value = gnd.diff; U.uGNor.value = gnd.nor; U.uGArm.value = gnd.arm;
    U.uWDiff.value = wall.diff; U.uWNor.value = wall.nor; U.uWArm.value = wall.arm;
    U.uPBROn.value = 1;
    for (const k of KEYS) if (old[k] && old[k] !== U[k].value) old[k].dispose();
    this.surfaceBytes = (size * size * 4 * 4 * 6) * 1.33;
  }

  // equirectangular HDR sky photographed under real daylight -> prefiltered
  // radiance for image-based reflections on glass, cars, water and metal
  async loadHDRI(name = 'kloofendal_48d_partly_cloudy_puresky') {
    const tex = await new RGBELoader().loadAsync(`${BASE}hdri/${name}.hdr`);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.hdri = pm.fromEquirectangular(tex).texture;
    this.hdriSource = tex;
    pm.dispose();
    return this.hdri;
  }

  // a single scanned PBR set as an ordinary material (tiling in metres)
  async pbrMaterial(name, { repeat = [1, 1], params = {} } = {}) {
    const tl = new THREE.TextureLoader();
    const load = (m, srgb) => new Promise((res, rej) => tl.load(`${BASE}tex/${name}_${m}.webp`, (t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); t.anisotropy = 16;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; res(t);
    }, undefined, rej));
    const [map, normalMap, arm] = await Promise.all([load('diff', true), load('nor_gl', false), load('arm', false)]);
    return new THREE.MeshStandardMaterial({ map, normalMap, roughnessMap: arm, aoMap: arm, metalness: 0, roughness: 1, ...params });
  }

  async model(name) {
    if (this.models.has(name)) return this.models.get(name);
    const p = this.gltf.loadAsync(name.endsWith('.glb') ? `${BASE}chars/${name}` : `${BASE}models/${name}/${name}_1k.gltf`).then((g) => {
      g.scene.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = 8;
        }
      });
      return g;
    });
    this.models.set(name, p);
    return p;
  }
}
