import { P, CURB, AVE_MIN, AVE_MAX, ST_MIN, ST_MAX, PROMENADE, BEACH_END, PIER, AVE_EXTENT, ST_WEST, ST_EAST } from '../world/layout.js';
import { BRIDGE } from '../world/ambient.js';

// Minimap: the city plan is rasterised once; each frame a rotated window of it
// is drawn with live traffic, the helicopter and the camera marker.
export class Minimap {
  constructor(canvas, layout) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.layout = layout;
    this.scale = 0.5; // px per metre on the base map
    this.x0 = -1000; this.z0 = -1000; this.W = 2400; this.H = 2000;
    this.base = document.createElement('canvas');
    this.base.width = this.W * this.scale;
    this.base.height = this.H * this.scale;
    this.drawBase();
    this.frame = 0;
  }

  mx(x) { return (x - this.x0) * this.scale; }
  mz(z) { return (z - this.z0) * this.scale; }

  drawBase() {
    const c = this.base.getContext('2d');
    const s = this.scale;
    c.fillStyle = '#0b1117';
    c.fillRect(0, 0, this.base.width, this.base.height);
    // sea
    c.fillStyle = '#0a2233';
    c.fillRect(this.mx(BEACH_END - 4), 0, this.base.width, this.base.height);
    c.fillStyle = '#2b2a22';
    c.fillRect(this.mx(PROMENADE[1]), 0, this.mx(BEACH_END) - this.mx(PROMENADE[1]), this.base.height);
    // roads
    c.fillStyle = '#3a4550';
    for (let i = AVE_MIN; i <= AVE_MAX; i++) c.fillRect(this.mx(i * P - CURB), this.mz(-AVE_EXTENT), 2 * CURB * s, 2 * AVE_EXTENT * s);
    for (let j = ST_MIN; j <= ST_MAX; j++) c.fillRect(this.mx(ST_WEST), this.mz(j * P - CURB), (ST_EAST - ST_WEST + CURB) * s, 2 * CURB * s);
    // blocks
    for (const b of this.layout.blocks) {
      c.fillStyle = b.district === 'park' ? '#12301d' : b.district === 'canal' ? '#1a2a30' : b.district === 'parking' ? '#1c2128' : '#151c24';
      c.fillRect(this.mx(b.lx0), this.mz(b.lz0), (b.lx1 - b.lx0) * s, (b.lz1 - b.lz0) * s);
    }
    // buildings
    c.fillStyle = '#26313c';
    for (const col of this.layout.colliders) {
      if (col.h < 3) continue;
      c.fillStyle = col.h > 120 ? '#3c4b5a' : col.h > 40 ? '#2f3b47' : '#25303a';
      c.fillRect(this.mx(col.x0), this.mz(col.z0), Math.max(1, (col.x1 - col.x0) * s), Math.max(1, (col.z1 - col.z0) * s));
    }
    // promenade, pier, bridge
    c.fillStyle = '#4a3b2c';
    c.fillRect(this.mx(PROMENADE[0]), 0, (PROMENADE[1] - PROMENADE[0]) * s, this.base.height);
    c.fillRect(this.mx(PIER.x0), this.mz(PIER.z0), (PIER.x1 - PIER.x0) * s, (PIER.z1 - PIER.z0) * s);
    c.fillStyle = '#56606a';
    c.fillRect(this.mx(BRIDGE.x0), this.mz(BRIDGE.z - 12), (BRIDGE.x1 - BRIDGE.x0) * s, 24 * s);
  }

  draw(camera, traffic, heli, yaw, objective, player) {
    if (this.frame++ % 2) return;
    const ctx = this.ctx;
    const W = this.canvas.width, H = this.canvas.height;
    const zoom = camera.position.y > 80 ? 0.55 : 1.1;
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.beginPath();
    ctx.arc(W / 2, H / 2, W / 2 - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = '#0b1117';
    ctx.fillRect(0, 0, W, H);
    ctx.translate(W / 2, H / 2);
    ctx.rotate(yaw);
    ctx.scale(zoom * 2.2, zoom * 2.2);
    ctx.translate(-this.mx(camera.position.x), -this.mz(camera.position.z));
    ctx.drawImage(this.base, 0, 0);
    // traffic
    const s = this.scale;
    for (const c of traffic.cars) {
      if (!c.active) continue;
      ctx.fillStyle = c.brake ? '#ff5a4f' : c.type === 'taxi' ? '#ffd23f' : '#cfe3ff';
      ctx.fillRect(this.mx(c.x) - 1, this.mz(c.z) - 1, 2.2, 2.2);
    }
    if (heli) {
      ctx.fillStyle = '#7fe0ff';
      ctx.beginPath();
      ctx.arc(this.mx(heli.x), this.mz(heli.z), 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    if (player) {
      ctx.fillStyle = '#ff5c8a';
      ctx.beginPath(); ctx.arc(this.mx(player.x), this.mz(player.z), 3.4, 0, Math.PI * 2); ctx.fill();
    }
    if (objective) {
      ctx.strokeStyle = '#ffb347'; ctx.lineWidth = 2.2; ctx.fillStyle = 'rgba(255,179,71,0.35)';
      ctx.beginPath(); ctx.arc(this.mx(objective.x), this.mz(objective.z), 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    void s;
    ctx.restore();
    if (objective) {
      // edge arrow when the objective is outside the map window
      const dx = objective.x - camera.position.x, dz = objective.z - camera.position.z;
      const a = Math.atan2(dx, dz);
      const rel = a + yaw;
      const zoomPx = (camera.position.y > 80 ? 0.55 : 1.1) * 2.2 * this.scale;
      if (Math.hypot(dx, dz) * zoomPx > W / 2 - 10) {
        ctx.save();
        ctx.translate(W / 2, H / 2);
        ctx.rotate(-rel + Math.PI);
        ctx.translate(0, -(W / 2 - 12));
        ctx.fillStyle = '#ffb347';
        ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(6, 5); ctx.lineTo(-6, 5); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
    // player marker
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3.5); ctx.lineTo(-6, 7);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // north badge: rides the rim, since the map turns with the camera
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(yaw);
    ctx.translate(0, -(W / 2 - 15));
    ctx.rotate(-yaw);
    ctx.fillStyle = '#e8c88f';
    ctx.shadowColor = 'rgba(232,200,143,0.6)'; ctx.shadowBlur = 8;
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#1a140a';
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(this.north || 'N', 0, 0.5);
    ctx.restore();
  }
}

// Compass ribbon: a 180° heading strip across the top of the screen with
// cardinal labels and the objective marker (clamped to the edge with a
// chevron when it is behind). Redrawn only when the heading or target moves.
const CARD = { en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'], zh: ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] };
export class Compass {
  constructor(canvas) { this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.target = null; this.sig = ''; this.lang = 'en'; }

  // bearing uses the game's convention: direction = (-sin b, -cos b)
  setTarget(bearing, dist, color) { this.target = bearing == null ? null : { bearing, dist, color: color || '#e8c88f' }; }

  draw(yaw) {
    const c = this.canvas, g = this.ctx;
    const W = 520, H = 56, dpr = Math.min(2, window.devicePixelRatio || 1);
    const heading = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
    const T = this.target;
    const sig = `${heading.toFixed(1)}|${T ? `${T.bearing.toFixed(3)}|${Math.round(T.dist)}|${T.color}` : '-'}|${this.lang}|${dpr}`;
    if (sig === this.sig) return;
    this.sig = sig;
    if (c.width !== W * dpr) { c.width = W * dpr; c.height = H * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const ppd = W / 180, cx = W / 2, labels = CARD[this.lang] || CARD.en;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.75)'; g.shadowBlur = 6;
    // baseline
    g.fillStyle = 'rgba(244,237,226,0.28)'; g.fillRect(0, 21, W, 1);
    const d0 = Math.floor((heading - 95) / 5) * 5;
    for (let d = d0; d <= heading + 95; d += 5) {
      const x = cx + (d - heading) * ppd, dd = ((d % 360) + 360) % 360;
      if (dd % 45 === 0) {
        const card = dd % 90 === 0, lab = labels[dd / 45];
        g.fillStyle = dd === 0 ? '#e8c88f' : card ? '#f6efe4' : 'rgba(244,237,226,0.75)';
        g.fillRect(x - 1, card ? 9 : 12, 2, card ? 12 : 9);
        g.font = card ? '700 14px Inter, "PingFang SC", system-ui, sans-serif' : '600 11px Inter, "PingFang SC", system-ui, sans-serif';
        g.fillText(lab, x, 35);
      } else {
        g.fillStyle = dd % 15 === 0 ? 'rgba(244,237,226,0.7)' : 'rgba(244,237,226,0.38)';
        g.fillRect(x - 0.5, dd % 15 === 0 ? 14 : 17, 1, dd % 15 === 0 ? 7 : 4);
      }
    }
    // centre caret
    g.fillStyle = '#f6dfb4';
    g.beginPath(); g.moveTo(cx - 5, 1); g.lineTo(cx + 5, 1); g.lineTo(cx, 7); g.closePath(); g.fill();
    let mx = null;
    if (T) {
      let rel = (yaw - T.bearing) * 180 / Math.PI;
      rel = ((rel + 540) % 360) - 180;
      const edge = Math.abs(rel) > 86;
      mx = edge ? cx + Math.sign(rel) * 86 * ppd : cx + rel * ppd;
      g.fillStyle = T.color; g.shadowColor = T.color; g.shadowBlur = 12;
      g.save(); g.translate(mx, 15);
      if (edge) { g.scale(Math.sign(rel), 1); g.beginPath(); g.moveTo(-5, -7); g.lineTo(5, 0); g.lineTo(-5, 7); g.lineTo(-2, 0); g.closePath(); g.fill(); }
      else { g.rotate(Math.PI / 4); g.fillRect(-5, -5, 10, 10); g.fillStyle = 'rgba(20,14,6,0.85)'; g.shadowBlur = 0; g.fillRect(-2, -2, 4, 4); }
      g.restore();
      g.shadowColor = 'rgba(0,0,0,0.8)'; g.shadowBlur = 6;
      g.fillStyle = T.color; g.font = '700 11.5px Inter, system-ui, sans-serif';
      const dist = T.dist > 1000 ? `${(T.dist / 1000).toFixed(1)} km` : `${Math.round(T.dist)} m`;
      g.fillText(dist, Math.min(W - 40, Math.max(40, mx)), 50);
    }
    if (mx == null || Math.abs(mx - cx) > 44) {
      g.fillStyle = 'rgba(244,237,226,0.72)'; g.font = '600 11px Inter, system-ui, sans-serif';
      g.fillText(`${Math.round(heading) % 360}°`, cx, 50);
    }
  }
}

export function formatClock(minutes) {
  const m = Math.floor(minutes) % (24 * 60);
  const h = Math.floor(m / 60), mm = m % 60;
  const h12 = ((h + 11) % 12) + 1;
  return `${h12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
