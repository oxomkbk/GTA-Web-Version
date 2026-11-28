// Record every façade the game's city builder creates (exact polygons, heights
// and façade parameters) for the Blender city generator.
//   node scripts/export-walls.mjs -> scripts/blender/solana_walls.json
import fs from 'node:fs';
import path from 'node:path';
import * as L from '../src/world/layout.js';
import { CityBuilder } from '../src/world/buildings.js';

const KINDS = ['shop', 'hotel', 'cafe', 'bar', 'restaurant', 'office', 'club', 'market', 'bank', 'pharmacy'];
const cell = (kind) => ({ kind, color: '#ffffff', u0: 0, v0: 0, u1: 1, v1: 1 });
const signs = { cells: KINDS.map(cell) };
signs.cells.filter = function (fn) { const r = Array.prototype.filter.call(this, fn); return r.length ? r : [cell('shop')]; };
const ads = { cells: [cell('ad')] };

const walls = [];
const orig = CityBuilder.prototype.walls;
CityBuilder.prototype.walls = function (c, poly, y0, y1, fac) {
  walls.push({ poly: poly.map(([x, z]) => [+x.toFixed(3), +z.toFixed(3)]), y0: +y0.toFixed(3), y1: +y1.toFixed(3),
    style: fac.style, floorH: fac.floorH, spacing: fac.spacing, seed: +(fac.seed ?? 0).toFixed(3), groundH: fac.groundH,
    roofH: fac.roofH ?? +(y1 - 0.15).toFixed(3), lit: fac.lit, winW: fac.winW, tint: fac.tint.map((v) => +v.toFixed(4)) });
  return orig.call(this, c, poly, y0, y1, fac);
};
const layout = new L.CityLayout();
new CityBuilder(layout, signs, ads).build();
const out = path.resolve(path.dirname(new URL(import.meta.url).pathname), 'blender/solana_walls.json');
fs.writeFileSync(out, JSON.stringify({ base: 0.15, walls }));
const styles = {}; for (const w of walls) styles[w.style] = (styles[w.style] || 0) + 1;
console.log('walls', walls.length, 'styles', JSON.stringify(styles), (fs.statSync(out).size / 1024).toFixed(0) + ' KB');
