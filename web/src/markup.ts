/**
 * Drawing on a photo before it's sent (components/PhotoEditor.tsx): what's on it, and painting that. The
 * screen and the finished picture come from the same `paint`, so what you see is what's sent.
 *
 * Everything is in pixels of the photo as it's turned now (not of the screen), so the crop, the zoom on
 * screen and the size of the window don't matter. Sizes come from a slider (1–100) times `unit`, a
 * thousandth of the photo's longest side: the same setting looks the same on a small and a large photo.
 */
export type Pt = [number, number];
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export type FontId = 'impact' | 'plain' | 'serif' | 'hand' | 'typewriter';
export interface TextShape {
  id: number;
  kind: 'text';
  at: Pt; // its middle
  text: string;
  font: FontId;
  outline: boolean;
  color: string;
  size: number;
}
export type Shape =
  | { id: number; kind: 'pen' | 'marker'; pts: Pt[]; color: string; size: number }
  | { id: number; kind: 'arrow' | 'box' | 'circle' | 'hide'; a: Pt; b: Pt; color: string; size: number }
  | TextShape;
export interface Markup {
  turns: number; // quarter turns clockwise
  crop: Rect | null;
  shapes: Shape[];
}
export const EMPTY: Markup = { turns: 0, crop: null, shapes: [] };

/** Impact comes with Windows and macOS; elsewhere Anton (web/public/fonts), which looks much like it. */
export const FONTS: { id: FontId; label: string; css: string; weight: number }[] = [
  { id: 'impact', label: 'Impact', css: "Impact, 'Anton', 'Arial Narrow', sans-serif", weight: 400 },
  { id: 'plain', label: 'Plain', css: "system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif", weight: 700 },
  { id: 'serif', label: 'Serif', css: "Georgia, 'Times New Roman', serif", weight: 700 },
  { id: 'hand', label: 'Comic', css: "'Comic Sans MS', 'Comic Neue', 'Chalkboard SE', cursive", weight: 700 },
  { id: 'typewriter', label: 'Typewriter', css: "'Courier New', Courier, monospace", weight: 700 },
];
const MAX_SIDE = 4096; // like shrink.ts

type Ctx = CanvasRenderingContext2D;

export const unitOf = (c: { width: number; height: number }) => Math.max(c.width, c.height) / 1000;
const lineWidth = (size: number, unit: number) => (1.5 + size * 0.3) * unit;
const fontSize = (size: number, unit: number) => (18 + size * 1.8) * unit;
export const rectOf = (a: Pt, b: Pt): Rect => ({ x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) });

/** The photo, turned, at most 4096 px. */
export function turnedPhoto(bmp: ImageBitmap, turns: number): HTMLCanvasElement {
  const scale = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale));
  const h = Math.max(1, Math.round(bmp.height * scale));
  const c = document.createElement('canvas');
  c.width = turns % 2 ? h : w;
  c.height = turns % 2 ? w : h;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(bmp, -w / 2, -h / 2, w, h);
  return c;
}

/** Everything a quarter turn clockwise. `h` = the photo's height before turning. Text stays upright. */
export function turnMarkup(m: Markup, h: number): Markup {
  const t = ([x, y]: Pt): Pt => [h - y, x];
  return {
    turns: (m.turns + 1) % 4,
    crop: m.crop && { x: h - m.crop.y - m.crop.h, y: m.crop.x, w: m.crop.h, h: m.crop.w },
    shapes: m.shapes.map((s) => (s.kind === 'text' ? { ...s, at: t(s.at) } : 'pts' in s ? { ...s, pts: s.pts.map(t) } : { ...s, a: t(s.a), b: t(s.b) })),
  };
}

/** A text's lines (wrapped to the photo's width) and the space it takes. */
export function layoutText(ctx: Ctx, s: TextShape, unit: number, maxWidth: number) {
  const px = fontSize(s.size, unit);
  const f = FONTS.find((x) => x.id === s.font) ?? FONTS[0];
  ctx.font = `${f.weight} ${px}px ${f.css}`;
  const lines: string[] = [];
  for (const para of (s.font === 'impact' ? s.text.toUpperCase() : s.text).split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    lines.push(line);
  }
  const w = Math.max(px * 0.6, ...lines.map((l) => ctx.measureText(l).width));
  const lh = px * 1.18;
  const h = lines.length * lh;
  return { px, lh, lines, box: { x: s.at[0] - w / 2, y: s.at[1] - h / 2, w, h } };
}

const isLight = (color: string) => {
  const n = parseInt(color.slice(1), 16);
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 > 110;
};

function paintShape(ctx: Ctx, s: Shape, photo: HTMLCanvasElement, area: Rect) {
  const unit = unitOf(photo);
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = s.color;
  ctx.lineCap = ctx.lineJoin = 'round';
  const lw = (ctx.lineWidth = lineWidth(s.size, unit));
  if ('pts' in s) {
    if (s.kind === 'marker') {
      ctx.lineWidth = lw * 3.5;
      ctx.globalAlpha = 0.45;
    }
    // One path, smoothed through the middles of its pieces (so a marker doesn't get darker where it overlaps itself)
    const p = s.pts;
    ctx.beginPath();
    ctx.moveTo(...p[0]);
    if (p.length === 1) ctx.lineTo(p[0][0] + 0.01, p[0][1]);
    for (let i = 1; i < p.length - 1; i++) ctx.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
    if (p.length > 1) ctx.lineTo(...p[p.length - 1]);
    ctx.stroke();
  } else if (s.kind === 'text') {
    const { px, lh, lines, box } = layoutText(ctx, s, unit, area.w * 0.94);
    ctx.textAlign = 'center';
    const cap = ctx.measureText('H').actualBoundingBoxAscent; // capitals in the middle of their line, in every font
    lines.forEach((l, i) => {
      const y = box.y + lh * (i + 0.5) + cap / 2;
      if (s.outline) {
        ctx.strokeStyle = isLight(s.color) ? '#000000' : '#ffffff';
        ctx.lineWidth = px * 0.12;
        ctx.strokeText(l, s.at[0], y);
      }
      ctx.fillText(l, s.at[0], y);
    });
  } else {
    const r = rectOf(s.a, s.b);
    if (s.kind === 'box') {
      ctx.lineJoin = 'miter';
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    } else if (s.kind === 'circle') {
      ctx.beginPath();
      ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2, r.h / 2, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (s.kind === 'arrow') {
      const [ax, ay] = s.a;
      const [bx, by] = s.b;
      const len = Math.hypot(bx - ax, by - ay);
      const head = Math.min(len, lw * 4.5);
      const dir = Math.atan2(by - ay, bx - ax);
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx - Math.cos(dir) * head * 0.7, by - Math.sin(dir) * head * 0.7);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(bx, by);
      for (const side of [2.6, -2.6]) ctx.lineTo(bx + Math.cos(dir + side) * head, by + Math.sin(dir + side) * head);
      ctx.closePath();
      ctx.fill();
    } else hide(ctx, photo, r, s.size);
  }
  ctx.restore();
}

/** Big blocks in place of a part of the photo: each the average of what was there. */
function hide(ctx: Ctx, photo: HTMLCanvasElement, r: Rect, size: number) {
  const x = Math.max(0, Math.floor(r.x));
  const y = Math.max(0, Math.floor(r.y));
  const w = Math.min(photo.width, Math.ceil(r.x + r.w)) - x;
  const h = Math.min(photo.height, Math.ceil(r.y + r.h)) - y;
  if (w < 1 || h < 1) return;
  const block = Math.max(8, (14 + size * 0.5) * unitOf(photo));
  // Halved step by step: a big step at once would only look at a few of the pixels
  let from: HTMLCanvasElement = photo;
  let at: Rect = { x, y, w, h };
  const tw = Math.max(1, Math.round(w / block));
  const th = Math.max(1, Math.round(h / block));
  while (at.w > tw || at.h > th) {
    const c = document.createElement('canvas');
    c.width = Math.max(tw, Math.ceil(at.w / 2));
    c.height = Math.max(th, Math.ceil(at.h / 2));
    c.getContext('2d')!.drawImage(from, at.x, at.y, at.w, at.h, 0, 0, c.width, c.height);
    from = c;
    at = { x: 0, y: 0, w: c.width, h: c.height };
  }
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(from, at.x, at.y, at.w, at.h, x, y, w, h);
}

/** The part `area` of the photo with everything on it, filling a canvas of `scale` × that size. */
export function paint(ctx: Ctx, photo: HTMLCanvasElement, shapes: Shape[], area: Rect, scale: number, textWidth: Rect = area) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -area.x * scale, -area.y * scale);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(photo, 0, 0);
  for (const s of shapes) paintShape(ctx, s, photo, textWidth);
}

export const cropOf = (m: Markup, photo: { width: number; height: number }): Rect => m.crop ?? { x: 0, y: 0, w: photo.width, h: photo.height };

/** The finished picture: a PNG when it was one (and doesn't get large), else a JPEG. */
export async function finishedPhoto(source: File, photo: HTMLCanvasElement, m: Markup): Promise<File> {
  const r = cropOf(m, photo);
  const area = { x: Math.round(r.x), y: Math.round(r.y), w: Math.max(1, Math.round(r.w)), h: Math.max(1, Math.round(r.h)) };
  const c = document.createElement('canvas');
  c.width = area.w;
  c.height = area.h;
  paint(c.getContext('2d')!, photo, m.shapes, area, 1);
  const blob = (type: string, from = c) => new Promise<Blob | null>((ok) => from.toBlob(ok, type, 0.92));
  let out = /jpe?g/.test(source.type) ? null : await blob('image/png');
  if (!out || out.size > 4 * 1024 * 1024) {
    // JPEG has no see-through parts: white behind them
    const flat = document.createElement('canvas');
    flat.width = c.width;
    flat.height = c.height;
    const ctx = flat.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(c, 0, 0);
    out = await blob('image/jpeg', flat);
  }
  if (!out) throw new Error('This browser couldn’t make the edited photo.');
  return new File([out], (source.name.replace(/\.[^./]{1,8}$/, '') || 'photo') + (out.type === 'image/png' ? '.png' : '.jpg'), { type: out.type, lastModified: Date.now() });
}
