import * as THREE from 'three';
import { mulberry32 } from '../core/util.js';

// All signage and advertising is original and drawn at load time.

const HOTEL_NAMES = ['CORALINE', 'THE BELLAMAR', 'STARLITE', 'PALMERA', 'HOTEL AZUR', 'MIRAMAR', 'THE SEAGRAPE', 'LUNA', 'VISTA DEL MAR', 'HOTEL ORLA', 'TROPICANA', 'SOL Y SOMBRA'];
const SHOP_NAMES = ['PHARMACY', 'LAVANDERÍA', 'CAFÉ CUBANO', 'BODEGA 24', 'PIZZA', 'SUSHI BAR', 'LIQUORS', 'BARBER', 'TACOS', 'DELI', 'NAILS', 'BOOKS', 'VINYL', 'FLORIST', 'BAKERY', 'GYM', 'OPTICAL', 'PAWN', 'WINE BAR', 'NOODLES', 'DINER', 'HARDWARE', 'TATTOO', 'MARKET', 'CERVEZA', 'JUICE', 'PHONE REPAIR', 'LOUNGE', 'RAMEN', 'BURGERS', 'DONUTS', 'CHECKS CASHED', 'DENTIST', 'SHOES', 'ARCADE', 'GELATO'];
// neon follows the city's colour language: warm amber / coral / rose with
// aqua as the single cool accent (no lime, violet or magenta)
const NEON_COLORS = ['#ffb347', '#ff7a5c', '#ff5f7e', '#5ad8e0', '#ffe9c7', '#ffd36e', '#ff8f6b', '#6fd3d8'];

export function createSignAtlas() {
  const rand = mulberry32(771);
  const W = 2048, H = 2048, cols = 4, rows = 24;
  const cw = W / cols, ch = Math.floor(H / rows);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, W, H);
  const cells = [];
  const names = [...HOTEL_NAMES.map((n) => ({ n, kind: 'hotel' })), ...SHOP_NAMES.map((n) => ({ n, kind: 'shop' }))];
  let k = 0;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++, k++) {
      const entry = names[k % names.length];
      const x = c * cw, y = r * ch;
      const style = entry.kind === 'hotel' ? 'neon' : rand.weighted([['neon', 3], ['box', 3], ['lightbox', 3]]);
      const color = rand.pick(NEON_COLORS);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, cw, ch);
      ctx.clip();
      if (style === 'lightbox') {
        const bg = rand.pick(['#f4f1e8', '#1e5a5a', '#7a2e2e', '#1f3550', '#c9962e', '#222831']);
        ctx.fillStyle = bg;
        ctx.fillRect(x + 4, y + 6, cw - 8, ch - 12);
        ctx.fillStyle = bg === '#f4f1e8' || bg === '#c9962e' ? '#1a1a1a' : '#f6efe2';
      } else {
        ctx.fillStyle = '#050505';
        ctx.fillRect(x, y, cw, ch);
      }
      const size = Math.min(ch * 0.62, (cw * 0.9) / (entry.n.length * 0.62));
      ctx.font = `${style === 'neon' && entry.kind === 'hotel' ? 'italic ' : ''}700 ${size}px ${style === 'neon' ? '"Brush Script MT", "Snell Roundhand", cursive' : '"Helvetica Neue", Arial, sans-serif'}`;
      if (entry.kind === 'hotel') ctx.font = `700 ${size}px "Futura", "Avenir Next", "Helvetica Neue", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (style === 'neon') {
        ctx.shadowColor = color;
        ctx.shadowBlur = 18;
        ctx.strokeStyle = color;
        ctx.lineWidth = 3;
        ctx.fillStyle = '#ffffff';
        for (let p = 0; p < 2; p++) ctx.strokeText(entry.n, x + cw / 2, y + ch / 2 + 2);
        ctx.shadowBlur = 6;
        ctx.fillStyle = mixWhite(color, 0.65);
        ctx.fillText(entry.n, x + cw / 2, y + ch / 2 + 2);
      } else if (style === 'box') {
        ctx.fillStyle = rand.pick(['#fff6e6', '#ffffff', '#ffe0a8', '#d8f1ff']);
        ctx.shadowColor = ctx.fillStyle;
        ctx.shadowBlur = 10;
        ctx.fillText(entry.n, x + cw / 2, y + ch / 2 + 2);
      } else {
        ctx.fillText(entry.n, x + cw / 2, y + ch / 2 + 2);
      }
      ctx.restore();
      cells.push({
        u0: x / W, u1: (x + cw) / W, v0: 1 - (y + ch) / H, v1: 1 - y / H,
        aspect: cw / ch, kind: entry.kind, style, name: entry.n, color,
      });
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  texture.generateMipmaps = true;
  return { texture, cells };
}

function mixWhite(hex, t) {
  const c = new THREE.Color(hex);
  c.lerp(new THREE.Color(1, 1, 1), t);
  return `#${c.getHexString()}`;
}

// --- Billboard advertising (8 original campaigns) ----------------------------
const ADS = [
  { title: 'SOLANA AIR', sub: 'Fly the coast. Nonstop.', bg: ['#0b3d91', '#61c3ff'], fg: '#ffffff', shape: 'plane' },
  { title: 'VERDE', sub: 'lime soda · ice cold', bg: ['#0e7a3c', '#b8f25c'], fg: '#ffffff', shape: 'bottle' },
  { title: 'NIGHT MARKET', sub: 'Fri – Sun · Pier 3', bg: ['#2a0b3d', '#ff4f8b'], fg: '#ffe9f2', shape: 'lanterns' },
  { title: 'HALCYON', sub: 'The new sedan. Electric.', bg: ['#111', '#5d6670'], fg: '#ffffff', shape: 'car' },
  { title: 'BAYSIDE BANK', sub: 'Your money. Your coast.', bg: ['#0a2633', '#1aa39a'], fg: '#e9fffb', shape: 'circle' },
  { title: 'TIDE', sub: 'new album · out now', bg: ['#ff7a3d', '#ffd36e'], fg: '#2a1200', shape: 'sun' },
  { title: 'KAI RAMEN', sub: 'Open till 4 AM', bg: ['#2b0a06', '#d8301f'], fg: '#fff1d6', shape: 'bowl' },
  { title: 'CORAL CINEMA', sub: '"LAST TRAIN TO MARIEL"', bg: ['#050b18', '#3b5bdb'], fg: '#f5f7ff', shape: 'moon' },
];

function drawAd(ctx, ad, x, y, w, h, t = 0) {
  const g = ctx.createLinearGradient(x, y, x + w, y + h);
  g.addColorStop(0, ad.bg[0]);
  g.addColorStop(1, ad.bg[1]);
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  ctx.globalAlpha = 0.85;
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  const cx = x + w * 0.74, cy = y + h * 0.5;
  switch (ad.shape) {
    case 'plane':
      ctx.translate(cx + Math.sin(t) * 10, cy);
      ctx.rotate(-0.25);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fillRect(-120, -14, 240, 28);
      ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(40, -110); ctx.lineTo(70, -110); ctx.lineTo(40, 0); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(40, 110); ctx.lineTo(70, 110); ctx.lineTo(40, 0); ctx.fill();
      ctx.beginPath(); ctx.moveTo(-120, 0); ctx.lineTo(-140, -50); ctx.lineTo(-110, -50); ctx.lineTo(-90, 0); ctx.fill();
      break;
    case 'bottle':
      ctx.fillStyle = 'rgba(220,255,200,0.85)';
      ctx.fillRect(cx - 35, cy - 60, 70, 150);
      ctx.fillRect(cx - 14, cy - 110, 28, 55);
      break;
    case 'lanterns':
      for (let i = 0; i < 6; i++) {
        ctx.fillStyle = `hsla(${(i * 40 + t * 30) % 360},90%,65%,0.9)`;
        ctx.beginPath(); ctx.ellipse(x + w * (0.5 + i * 0.08), y + h * (0.35 + (i % 2) * 0.2), 26, 34, 0, 0, Math.PI * 2); ctx.fill();
      }
      break;
    case 'car':
      ctx.fillStyle = 'rgba(230,236,242,0.92)';
      ctx.beginPath(); ctx.moveTo(cx - 170, cy + 40); ctx.lineTo(cx - 150, cy); ctx.lineTo(cx - 60, cy - 10); ctx.lineTo(cx - 10, cy - 50); ctx.lineTo(cx + 90, cy - 50); ctx.lineTo(cx + 150, cy); ctx.lineTo(cx + 175, cy + 40); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(cx - 100, cy + 40, 26, 0, Math.PI * 2); ctx.arc(cx + 105, cy + 40, 26, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(cx + 140, cy + 5, 30, 8);
      break;
    case 'circle':
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 16;
      ctx.beginPath(); ctx.arc(cx, cy, 90, 0, Math.PI * 1.6); ctx.stroke();
      break;
    case 'sun':
      ctx.fillStyle = 'rgba(255,250,230,0.9)';
      ctx.beginPath(); ctx.arc(cx, cy + 30, 100, Math.PI, 0); ctx.fill();
      for (let i = 0; i < 5; i++) ctx.fillRect(cx - 140, cy + 40 + i * 14, 280, 6);
      break;
    case 'bowl':
      ctx.fillStyle = 'rgba(255,240,220,0.92)';
      ctx.beginPath(); ctx.arc(cx, cy, 95, 0, Math.PI); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'; ctx.lineWidth = 6;
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.moveTo(cx - 30 + i * 30, cy - 20); ctx.bezierCurveTo(cx - 50 + i * 30, cy - 60, cx - 10 + i * 30, cy - 80, cx - 30 + i * 30, cy - 120 - Math.sin(t + i) * 10); ctx.stroke(); }
      break;
    case 'moon':
      ctx.fillStyle = 'rgba(240,244,255,0.9)';
      ctx.beginPath(); ctx.arc(cx, cy - 20, 80, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ad.bg[0];
      ctx.beginPath(); ctx.arc(cx + 35, cy - 40, 70, 0, Math.PI * 2); ctx.fill();
      break;
  }
  ctx.restore();
  ctx.fillStyle = ad.fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const titleSize = Math.min(h * 0.24, w * 0.55 / (ad.title.length * 0.6));
  ctx.font = `800 ${titleSize}px "Helvetica Neue", "Arial Black", Arial, sans-serif`;
  ctx.fillText(ad.title, x + w * 0.06, y + h * 0.52);
  ctx.font = `500 ${h * 0.075}px "Helvetica Neue", Arial, sans-serif`;
  ctx.globalAlpha = 0.9;
  ctx.fillText(ad.sub, x + w * 0.06, y + h * 0.68);
  ctx.globalAlpha = 1;
}

export function createAdAtlas() {
  const W = 2048, H = 2048;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  const cells = [];
  ADS.forEach((ad, i) => {
    const c = i % 2, r = Math.floor(i / 2);
    const x = c * 1024, y = r * 512;
    drawAd(ctx, ad, x + 6, y + 6, 1012, 500);
    cells.push({ u0: x / W, u1: (x + 1024) / W, v0: 1 - (y + 512) / H, v1: 1 - y / H, ad });
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return { texture, cells };
}

// Animated LED video wall: cycles campaigns with wipes and a news ticker.
export class LedScreen {
  constructor(width = 1024, height = 576) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d');
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.last = -1;
    this.draw(0);
  }

  draw(t) {
    const { ctx, canvas } = this;
    const w = canvas.width, h = canvas.height;
    const slot = Math.floor(t / 7);
    const local = t - slot * 7;
    const a = ADS[slot % ADS.length], b = ADS[(slot + 1) % ADS.length];
    drawAd(ctx, a, 0, 0, w, h - 70, t);
    if (local > 6.3) {
      const k = (local - 6.3) / 0.7;
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, w * k, h - 70); ctx.clip();
      drawAd(ctx, b, 0, 0, w, h - 70, t);
      ctx.restore();
    }
    ctx.fillStyle = '#05070b';
    ctx.fillRect(0, h - 70, w, 70);
    ctx.fillStyle = '#ffcc33';
    ctx.fillRect(0, h - 70, 150, 70);
    ctx.fillStyle = '#05070b';
    ctx.font = '800 30px "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('LIVE', 34, h - 24);
    ctx.fillStyle = '#f2f5f8';
    ctx.font = '500 30px "Helvetica Neue", Arial, sans-serif';
    const ticker = 'SOLANA BAY 11:42 PM  ·  RAIN EASING AFTER MIDNIGHT  ·  BAY BRIDGE TRAFFIC MOVING  ·  MARLINS WIN 5–3  ·  PIER NIGHT MARKET OPEN TILL 2 AM  ·  ';
    const tw = ctx.measureText(ticker).width;
    const off = (t * 120) % tw;
    ctx.save(); ctx.beginPath(); ctx.rect(160, h - 70, w - 160, 70); ctx.clip();
    ctx.fillText(ticker, 170 - off, h - 24);
    ctx.fillText(ticker, 170 - off + tw, h - 24);
    ctx.restore();
    // LED pixel grid
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    this.texture.needsUpdate = true;
  }

  update(t) {
    const frame = Math.floor(t * 12);
    if (frame === this.last) return;
    this.last = frame;
    this.draw(t);
  }
}

// Palm frond: a central rachis with drooping leaflets, alpha-tested.
export function createFrondTexture() {
  const W = 256, H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const rand = mulberry32(42);
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const y = H * (0.04 + t * 0.94);
    const len = W * 0.48 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) * (0.85 + rand() * 0.25);
    for (const side of [-1, 1]) {
      const g = 70 + rand() * 50;
      ctx.strokeStyle = `rgb(${g * 0.55 | 0},${g | 0},${g * 0.4 | 0})`;
      ctx.lineWidth = 5 + (1 - t) * 4;
      ctx.beginPath();
      ctx.moveTo(W / 2, y);
      ctx.quadraticCurveTo(W / 2 + side * len * 0.5, y + 6, W / 2 + side * len, y + 26 + rand() * 18);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = '#6b6a3a';
  ctx.lineWidth = 7;
  ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

// Soft radial sprite for light glows.
export function createGlowTexture() {
  const S = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.12, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.12)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const texture = new THREE.CanvasTexture(canvas);
  return texture;
}
