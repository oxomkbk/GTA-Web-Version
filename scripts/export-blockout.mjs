// Export the Solana Bay layout as a Blender reference blockout.
//   node scripts/export-blockout.mjs  ->  docs/solana_bay_blockout.obj + .json
// World units are metres, +Y up, the same coordinates the game uses, so a
// city modelled on top of this blockout drops into the game without moving
// roads, missions, traffic lanes or pedestrian paths.
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../src/world/layout.js';
import { CityBuilder } from '../src/world/buildings.js';

const KINDS = ['shop', 'hotel', 'cafe', 'bar', 'restaurant', 'office', 'club', 'market', 'bank', 'pharmacy'];
const cell = (kind) => ({ kind, color: '#ffffff', u0: 0, v0: 0, u1: 1, v1: 1 });
const signs = { cells: KINDS.map(cell) };
const ads = { cells: [cell('ad')] };
// signs are picked by kind; never return an empty pool
signs.cells.filter = function (fn) { const r = Array.prototype.filter.call(this, fn); return r.length ? r : [cell('shop')]; };

const layout = new L.CityLayout();
const city = new CityBuilder(layout, signs, ads);
city.build();

const out = [], json = { units: 'metres', up: '+Y', buildings: [], blocks: [], landmarks: [], constants: {} };
let vi = 1;
const obj = (name) => out.push(`o ${name}`);
const box = (name, x0, z0, x1, z1, y0, y1) => {
  obj(name);
  const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  for (const p of v) out.push(`v ${p[0].toFixed(2)} ${p[1].toFixed(2)} ${p[2].toFixed(2)}`);
  const f = [[1, 2, 3, 4], [5, 8, 7, 6], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]];
  for (const q of f) out.push('f ' + q.map((k) => k + vi - 1).join(' '));
  vi += 8;
};
const quad = (name, x0, z0, x1, z1, y) => {
  obj(name);
  for (const p of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) out.push(`v ${p[0].toFixed(2)} ${y.toFixed(2)} ${p[1].toFixed(2)}`);
  out.push(`f ${vi} ${vi + 3} ${vi + 2} ${vi + 1}`);
  vi += 4;
};

// roads: avenues (along z) and streets (along x), asphalt at y = 0
for (let i = L.AVE_MIN; i <= L.AVE_MAX; i++) quad(`road_avenue_${L.avenueName(i).replace(/\W+/g, '_')}`, i * L.P - L.ROAD_HALF, -L.AVE_EXTENT, i * L.P + L.ROAD_HALF, L.AVE_EXTENT, 0);
for (let j = L.ST_MIN; j <= L.ST_MAX; j++) quad(`road_street_${L.streetName(j).replace(/\W+/g, '_')}`, L.ST_WEST, j * L.P - L.ROAD_HALF, L.ST_EAST, j * L.P + L.ROAD_HALF, 0);
// blocks (sidewalk level 0.15) with district names
for (const b of layout.blocks) {
  quad(`block_${b.i}_${b.j}_${b.district}`, b.x0 ?? b.lx0, b.z0 ?? b.lz0, b.x1 ?? b.lx1, b.z1 ?? b.lz1, 0.15);
  json.blocks.push({ i: b.i, j: b.j, district: b.district, lot: [b.lx0, b.lz0, b.lx1, b.lz1] });
}
// waterfront
quad('promenade', L.PROMENADE[0], -1700, L.PROMENADE[1], 1700, 0.25);
quad('beach', L.PROMENADE[1], -1700, L.BEACH_END, 1700, 0.0);
quad('sea_level', L.BEACH_END, -1700, L.BEACH_END + 1500, 1700, L.SEA_LEVEL);
box('pier', L.PIER.x0, L.PIER.z0, L.PIER.x1, L.PIER.z1, 1.2, 1.73);
// current buildings as volume boxes (footprint + height) — replace freely,
// but keep streets, sidewalks and building lines clear
layout.colliders.forEach((c, k) => {
  if (c.h < 2) return;
  box(`bldg_${k}_h${Math.round(c.h)}`, c.x0, c.z0, c.x1, c.z1, 0.15, c.h);
  json.buildings.push({ x0: +c.x0.toFixed(2), z0: +c.z0.toFixed(2), x1: +c.x1.toFixed(2), z1: +c.z1.toFixed(2), h: +c.h.toFixed(1) });
});
json.landmarks = layout.landmarks.map((l) => ({ kind: l.kind, x: +l.x.toFixed(1), z: +l.z.toFixed(1), h: +(l.h ?? 0).toFixed(1) }));
json.constants = { P: L.P, ROAD_HALF: L.ROAD_HALF, CURB: L.CURB, LOT: L.LOT, SHORE_X: L.SHORE_X, PROMENADE: L.PROMENADE, BEACH_END: L.BEACH_END, SEA_LEVEL: L.SEA_LEVEL, PIER: L.PIER, WHEEL: L.WHEEL, HERO_TOWER: L.HERO_TOWER, CANAL: L.CANAL };

const dir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../docs');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'solana_bay_blockout.obj'), '# Solana Bay blockout (metres, +Y up, game coordinates)\n' + out.join('\n') + '\n');
fs.writeFileSync(path.join(dir, 'solana_bay_layout.json'), JSON.stringify(json, null, 1));
console.log('buildings', json.buildings.length, 'blocks', json.blocks.length, 'landmarks', json.landmarks.length, '->', dir);
