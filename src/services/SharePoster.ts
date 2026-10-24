import qrcode from 'qrcode-generator';

export interface PosterInput {
  /** Transparent-background render of the pony, ideally portrait (taller than wide). */
  portrait: HTMLCanvasElement;
  name: string;
  subtitle: string;
  /** A handful of the pony's colors, shown as swatches. */
  palette: string[];
  /** Main tint for the background wash (usually the mane color). */
  accent: string;
  url: string;
}

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1620;

const FONT = `'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', 'Noto Sans SC', sans-serif`;
const INK = '#4a236b';

/** Composes the 2:3 share poster: title, pony, palette swatches and a QR card linking to the site. */
export function composeSharePoster(input: PosterInput): HTMLCanvasElement {
  const W = POSTER_WIDTH;
  const H = POSTER_HEIGHT;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;

  drawBackground(ctx, W, H, input.accent, input.palette);

  // Header
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  drawPill(ctx, W / 2, 82, '小马捏捏 · PONY');
  const nameSize = fitFontSize(ctx, input.name || '我的小马', 900, 92, 900);
  ctx.font = `900 ${nameSize}px ${FONT}`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.strokeText(input.name || '我的小马', W / 2, 178);
  ctx.fillStyle = INK;
  ctx.fillText(input.name || '我的小马', W / 2, 178);
  ctx.font = `600 34px ${FONT}`;
  ctx.fillStyle = '#8a5fb0';
  ctx.fillText(input.subtitle, W / 2, 246);

  // Pony on a soft halo with a ground shadow
  const box = { x: 70, y: 280, w: W - 140, h: 980 };
  const halo = ctx.createRadialGradient(W / 2, box.y + box.h * 0.5, 40, W / 2, box.y + box.h * 0.5, 520);
  halo.addColorStop(0, 'rgba(255,255,255,0.85)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, box.y - 60, W, box.h + 120);

  const portrait = cropToContent(input.portrait);
  const scale = Math.min(box.w / portrait.width, box.h / portrait.height);
  const pw = portrait.width * scale;
  const ph = portrait.height * scale;
  const px = (W - pw) / 2;
  const py = box.y + (box.h - ph) / 2;
  ctx.save();
  ctx.fillStyle = 'rgba(120, 70, 160, 0.16)';
  ctx.beginPath();
  ctx.ellipse(W / 2, py + ph - 8, Math.min(pw * 0.42, 380), 28, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.drawImage(portrait, px, py, pw, ph);

  // Palette swatches
  const swatches = input.palette.slice(0, 6);
  const gap = 74;
  const startX = W / 2 - ((swatches.length - 1) * gap) / 2;
  swatches.forEach((hex, i) => {
    const cx = startX + i * gap;
    ctx.beginPath();
    ctx.arc(cx, 1300, 26, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, 1300, 20, 0, Math.PI * 2);
    ctx.fillStyle = hex;
    ctx.fill();
  });

  drawQrCard(ctx, { x: 60, y: 1360, w: W - 120, h: 210 }, input.url);
  return canvas;
}

function drawBackground(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  accent: string,
  palette: string[]
): void {
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, mix('#fff3f9', accent, 0.1));
  bg.addColorStop(0.55, mix('#f6ecff', accent, 0.16));
  bg.addColorStop(1, mix('#ecdcff', accent, 0.22));
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Soft color blobs in the pony's own colors.
  const blobs: [number, number, number][] = [
    [140, 330, 300],
    [960, 620, 340],
    [220, 1160, 320],
    [900, 1320, 260],
  ];
  ctx.save();
  ctx.filter = 'blur(50px)';
  blobs.forEach(([x, y, r], i) => {
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = mix(palette[i % palette.length] ?? accent, '#ffffff', 0.45);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.restore();

  // Scattered four-point sparkles and dots, fixed layout so every poster feels the same family.
  const stars: [number, number, number][] = [
    [96, 150, 22], [990, 120, 16], [930, 330, 26], [120, 560, 14], [1000, 860, 18],
    [70, 900, 24], [1010, 1130, 14], [150, 1250, 16], [860, 1240, 20],
  ];
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.globalAlpha = 0.9;
  for (const [x, y, r] of stars) {
    drawSparkle(ctx, x, y, r);
  }
  const dots: [number, number][] = [
    [210, 120], [860, 210], [60, 720], [1030, 520], [300, 1330], [780, 1300], [40, 1080], [960, 980],
  ];
  ctx.globalAlpha = 0.7;
  for (const [x, y] of dots) {
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawSparkle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y);
  ctx.quadraticCurveTo(x, y, x, y - r);
  ctx.fill();
}

function drawPill(ctx: CanvasRenderingContext2D, cx: number, cy: number, text: string): void {
  ctx.font = `800 28px ${FONT}`;
  const w = ctx.measureText(text).width + 56;
  const h = 52;
  const grad = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  grad.addColorStop(0, '#ff5cb8');
  grad.addColorStop(1, '#a35cff');
  ctx.fillStyle = grad;
  roundRect(ctx, cx - w / 2, cy - h / 2, w, h, h / 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillText(text, cx, cy + 1);
}

function drawQrCard(
  ctx: CanvasRenderingContext2D,
  card: { x: number; y: number; w: number; h: number },
  url: string
): void {
  ctx.save();
  ctx.shadowColor = 'rgba(90, 40, 130, 0.18)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 8;
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  roundRect(ctx, card.x, card.y, card.w, card.h, 36);
  ctx.fill();
  ctx.restore();

  const qrSize = card.h - 40;
  const qx = card.x + 22;
  const qy = card.y + 20;
  drawQr(ctx, url, qx, qy, qrSize);

  const tx = qx + qrSize + 34;
  const maxW = card.x + card.w - 30 - tx;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `900 44px ${FONT}`;
  ctx.fillText('扫码，捏一匹你的小马', tx, card.y + 74, maxW);
  ctx.fillStyle = '#8a5fb0';
  ctx.font = `500 28px ${FONT}`;
  ctx.fillText('选发型、换表情，照片也能变小马', tx, card.y + 122, maxW);
  ctx.fillStyle = '#b48fcf';
  ctx.font = `500 22px ${FONT}`;
  ctx.fillText(shortUrl(url), tx, card.y + 168, maxW);
}

function drawQr(ctx: CanvasRenderingContext2D, url: string, x: number, y: number, size: number): void {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 2;
  const cell = Math.floor(size / (n + quiet * 2));
  const drawn = cell * (n + quiet * 2);
  const ox = x + Math.floor((size - drawn) / 2) + cell * quiet;
  const oy = y + Math.floor((size - drawn) / 2) + cell * quiet;
  ctx.fillStyle = '#ffffff';
  roundRect(ctx, x, y, size, size, 18);
  ctx.fill();
  ctx.fillStyle = INK;
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.isDark(r, c)) ctx.fillRect(ox + c * cell, oy + r * cell, cell, cell);
    }
  }
}

/** Trims fully transparent margins so the figure, not its bounding box, fills the frame. */
function cropToContent(src: HTMLCanvasElement, pad = 12): HTMLCanvasElement {
  const { width, height } = src;
  const data = src.getContext('2d')!.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return src;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(width - 1, maxX + pad);
  maxY = Math.min(height - 1, maxY + pad);
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1;
  out.height = maxY - minY + 1;
  out.getContext('2d')!.drawImage(src, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out;
}

function shortUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function fitFontSize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, start: number, weight: number): number {
  let size = start;
  while (size > 40) {
    ctx.font = `${weight} ${size}px ${FONT}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 4;
  }
  return size;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function mix(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  const c = pa.map((v, i) => Math.round(v + (pb[i] - v) * t));
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`;
}

function parseHex(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((ch) => ch + ch).join('') : h.padEnd(6, '0');
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as [number, number, number];
}
