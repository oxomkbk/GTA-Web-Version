// City master plan for "Solana Bay": a Manhattan-style grid that meets the sea
// on its eastern edge. All other systems (buildings, traffic, lamps, people,
// camera director, minimap) read their spatial truth from here.

import { mulberry32 } from '../core/util.js';

export const P = 100;            // road centre-line spacing (m)
export const ROAD_HALF = 8;      // asphalt half width: 2 lanes each way
export const CURB = 8;           // curb line from road centre
export const LOT = 13;           // building line from road centre
export const LANES = [2.0, 5.6]; // lane centre offsets (inner, outer)
export const AVE_MIN = -6, AVE_MAX = 4;   // avenues at x = i*P (run along z)
export const ST_MIN = -6, ST_MAX = 6;     // streets at z = j*P (run along x)
export const AVE_EXTENT = 700;            // avenues run z ∈ [-700, 700]
export const ST_WEST = -700, ST_EAST = 400; // streets end at Marina Drive (x=400)
export const SHORE_X = 400;               // Marina Drive, the waterfront avenue
export const PROMENADE = [413, 440];
export const BEACH_END = 492;
export const SEA_LEVEL = -0.55;
export const PIER = { x0: 440, x1: 640, z0: 96, z1: 112 };
export const WHEEL = { x: 600, z: 104, radius: 26, hub: 32 };
export const LAMP_H = 8.6;
export const LAMP_OFFSET = 8.7;
export const SIGNAL_CYCLE = 30;
export const HERO_TOWER = { x: 50, z: -50 };
// Canal Quarter: a stone-walled canal runs through the blocks of Mercer St.
export const CANAL = { j: 3, i0: -5, i1: -2, half: 11, level: -1.25, quay: 5 };
export function inCanal(x, z) {
  const i = Math.floor(x / P), j = Math.floor(z / P);
  if (j !== CANAL.j || i < CANAL.i0 || i > CANAL.i1) return false;
  const lx = x - i * P, cz = j * P + 50;
  return lx > LOT && lx < P - LOT && Math.abs(z - cz) < CANAL.half;
}

const AVENUE_NAMES = ['Harbor Ave', '6th Ave', '5th Ave', 'Meridian Ave', '3rd Ave', 'Central Ave', '1st Ave', 'Biscay Ave', 'Coral Ave', 'Lumen Ave', 'Marina Drive'];
const STREET_NAMES = ['Ridge St', 'Calle Ocho', 'Pine St', 'Mercer St', 'Alton St', 'Bay St', 'Grand Blvd', 'Palmetto St', 'Lincoln Rd', 'Sunset St', 'Vista St', 'Dune St', 'Pelican St'];

export function avenueName(i) { return AVENUE_NAMES[i - AVE_MIN] || 'Harbor Ave'; }
export function streetName(j) { return STREET_NAMES[j - ST_MIN] || 'Pelican St'; }

// Integer lamp identity shared with the ground shader (see materials.js) so the
// light pool on the asphalt matches the lamp head above it exactly.
export function lampId(kind, a, b, k, s) {
  return kind === 0
    ? (a + 10) * 97 + (b + 10) * 13 + k * 5 + s * 2
    : (b + 10) * 89 + (a + 10) * 17 + k * 5 + s * 2 + 1;
}
export function lampType(id) {
  const m = id % 17;
  if (m === 11) return 'dead';
  if (m === 3 || m === 8) return 'sodium';
  return 'led';
}
export function lampColor(id) {
  const t = lampType(id);
  if (t === 'sodium') return [1.0, 0.52, 0.16];
  const v = id % 3;
  return v === 0 ? [1.0, 0.82, 0.62] : v === 1 ? [1.0, 0.88, 0.74] : [0.9, 0.93, 1.0];
}

export function signalState(i, j, t, axis) {
  // axis 'z' = avenue traffic, 'x' = street traffic. 0 green, 1 yellow, 2 red.
  const offset = ((i * 7 + j * 3) % 5 + 5) % 5 * 6;
  const c = ((t + offset) % SIGNAL_CYCLE + SIGNAL_CYCLE) % SIGNAL_CYCLE;
  if (axis === 'z') return c < 12 ? 0 : c < 15 ? 1 : 2;
  return c < 16 ? 2 : c < 27 ? 0 : c < 30 ? 1 : 2;
}

export function streetExistsAt(x) { return x >= ST_WEST && x <= ST_EAST; }
export function avenueExistsAt(z) { return z >= -AVE_EXTENT && z <= AVE_EXTENT; }

export class CityLayout {
  constructor() {
    this.rand = mulberry32(20261121);
    this.blocks = [];
    this.lamps = [];
    this.colliders = [];  // {x0,x1,z0,z1,h}
    this.landmarks = [];
    this.grid = new Map();
    this.buildBlocks();
    this.buildLamps();
  }

  district(i, j) {
    const d = this.districtBase(i, j); // keeps the random sequence of the original plan
    if (j === CANAL.j && i >= CANAL.i0 && i <= CANAL.i1) return 'canal';
    return d;
  }

  districtBase(i, j) {
    if (i === -1 && j === 1) return 'park';
    if ((i === -4 && j === -3) || (i === 1 && j === 4)) return 'parking';
    if (i <= -7 || j <= -7 || j >= 6) return 'outskirts';
    if (i === 3) return 'waterfront';
    if (i === 2) return 'condo';
    const cx = i * P + 50, cz = j * P + 50;
    if (Math.hypot(cx - HERO_TOWER.x, cz - HERO_TOWER.z) < 270) return 'downtown';
    if (i <= -5 || j <= -5 || j >= 4) return this.rand() < 0.28 ? 'commercial' : 'residential';
    return this.rand() < 0.4 ? 'commercial' : 'residential';
  }

  buildBlocks() {
    for (let i = -7; i <= 3; i++) {
      for (let j = -7; j <= 6; j++) {
        const x0 = i * P, z0 = j * P;
        this.blocks.push({
          i, j, x0, z0, x1: x0 + P, z1: z0 + P,
          district: this.district(i, j),
          // buildable lot rectangle
          lx0: x0 + LOT, lx1: x0 + P - LOT, lz0: z0 + LOT, lz1: z0 + P - LOT,
        });
      }
    }
  }

  buildLamps() {
    for (let i = AVE_MIN; i <= AVE_MAX; i++) {
      for (let j = -7; j <= 6; j++) {
        for (let k = 0; k < 3; k++) {
          for (let s = 0; s < 2; s++) {
            const id = lampId(0, i, j, k, s);
            const side = s ? 1 : -1;
            this.lamps.push({ id, x: i * P + side * LAMP_OFFSET, z: j * P + 20 + 30 * k, dirX: -side, dirZ: 0, type: lampType(id), color: lampColor(id) });
          }
        }
      }
    }
    for (let j = ST_MIN; j <= ST_MAX; j++) {
      for (let i = -7; i <= 3; i++) {
        for (let k = 0; k < 3; k++) {
          for (let s = 0; s < 2; s++) {
            const id = lampId(1, i, j, k, s);
            const side = s ? 1 : -1;
            this.lamps.push({ id, x: i * P + 20 + 30 * k, z: j * P + side * LAMP_OFFSET, dirX: 0, dirZ: -side, type: lampType(id), color: lampColor(id) });
          }
        }
      }
    }
  }

  addCollider(x0, z0, x1, z1, h) {
    const c = { x0: Math.min(x0, x1), x1: Math.max(x0, x1), z0: Math.min(z0, z1), z1: Math.max(z0, z1), h };
    this.colliders.push(c);
    const G = 50;
    for (let gx = Math.floor(c.x0 / G); gx <= Math.floor(c.x1 / G); gx++) {
      for (let gz = Math.floor(c.z0 / G); gz <= Math.floor(c.z1 / G); gz++) {
        const key = gx * 1000 + gz;
        if (!this.grid.has(key)) this.grid.set(key, []);
        this.grid.get(key).push(c);
      }
    }
  }

  collidersNear(x, z) {
    return this.grid.get(Math.floor(x / 50) * 1000 + Math.floor(z / 50)) || EMPTY;
  }

  // Height of the tallest structure overlapping a radius (camera safety).
  heightAt(x, z, r = 0) {
    let h = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (const c of this.collidersNear(x + dx * 50, z + dz * 50)) {
          if (x + r > c.x0 && x - r < c.x1 && z + r > c.z0 && z - r < c.z1) h = Math.max(h, c.h);
        }
      }
    }
    return h;
  }

  // Push a point out of building volumes (used by walk/drone/follow cameras).
  resolve(p, r) {
    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.collidersNear(p.x, p.z)) {
        if (p.y > c.h + r) continue;
        if (p.x > c.x0 - r && p.x < c.x1 + r && p.z > c.z0 - r && p.z < c.z1 + r) {
          const dl = p.x - (c.x0 - r), dr = c.x1 + r - p.x, dn = p.z - (c.z0 - r), df = c.z1 + r - p.z;
          const m = Math.min(dl, dr, dn, df);
          if (m === dl) p.x = c.x0 - r; else if (m === dr) p.x = c.x1 + r;
          else if (m === dn) p.z = c.z0 - r; else p.z = c.z1 + r;
        }
      }
    }
    return p;
  }

  segmentBlocked(a, b) {
    const steps = Math.ceil(a.distanceTo(b) / 4);
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t, z = a.z + (b.z - a.z) * t;
      for (const c of this.collidersNear(x, z)) {
        if (y < c.h + 1 && x > c.x0 - 1 && x < c.x1 + 1 && z > c.z0 - 1 && z < c.z1 + 1) return t;
      }
    }
    return 1;
  }

  groundY(x, z) {
    if (x > PROMENADE[1]) {
      if (x > BEACH_END) return SEA_LEVEL;
      return 0.25 - (x - PROMENADE[1]) / (BEACH_END - PROMENADE[1]) * 0.9;
    }
    if (x > PROMENADE[0]) return 0.25;
    const lx = ((x % P) + P) % P, lz = ((z % P) + P) % P;
    if (inCanal(x, z)) {
      for (const br of this.canalBridges || EMPTY) {
        if (Math.abs(x - br.x) < br.w / 2 && z > br.z0 && z < br.z1) return br.top + Math.sin(Math.PI * (z - br.z0) / (br.z1 - br.z0)) * br.rise;
      }
      return CANAL.level;
    }
    const onRoad = (lx < CURB || lx > P - CURB) && x >= AVE_MIN * P - CURB && x <= AVE_MAX * P + CURB;
    const onSt = (lz < CURB || lz > P - CURB) && z >= ST_MIN * P - CURB && z <= ST_MAX * P + CURB && x <= ST_EAST + CURB;
    return onRoad || onSt ? 0 : 0.15;
  }

  locationName(x, z) {
    const i = Math.round(x / P), j = Math.round(z / P);
    const dx = Math.abs(x - i * P), dz = Math.abs(z - j * P);
    let street;
    if (x > SHORE_X + 12) street = x > PROMENADE[1] ? (x > BEACH_END ? 'Solana Bay' : 'Solana Beach') : 'Marina Promenade';
    else if (dx < dz && i >= AVE_MIN && i <= AVE_MAX) street = avenueName(i);
    else if (j >= ST_MIN && j <= ST_MAX) street = streetName(j);
    else street = avenueName(Math.max(AVE_MIN, Math.min(AVE_MAX, i)));
    const bi = Math.floor(x / P), bj = Math.floor(z / P);
    const block = this.blocks.find((b) => b.i === bi && b.j === bj);
    const names = { downtown: 'Downtown', waterfront: 'South Shore', condo: 'Bayside', residential: 'Old Town', commercial: 'Midtown', park: 'Flores Park', canal: 'Canal Quarter', parking: 'Midtown', outskirts: 'Westgate' };
    let district = block ? names[block.district] : 'Westgate';
    if (x > SHORE_X + 12) district = 'South Shore';
    return { street, district };
  }
}

const EMPTY = [];
