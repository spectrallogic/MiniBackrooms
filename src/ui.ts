import { drawText, textWidth } from './font';

export interface Hit {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export function hitAt(hits: Hit[], x: number, y: number): string | null {
  for (let i = hits.length - 1; i >= 0; i--) {
    const hit = hits[i];
    if (!hit) continue;
    if (x >= hit.x && y >= hit.y && x < hit.x + hit.w && y < hit.y + hit.h) return hit.id;
  }
  return null;
}

export function button(ctx: CanvasRenderingContext2D, hits: Hit[], id: string, x: number, y: number, w: number, h: number, label: string, hot = false) {
  ctx.fillStyle = '#120e08';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 4);
  ctx.fillStyle = hot ? '#f0d78a' : '#3a2c16';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = hot ? '#8a7040' : '#f0d78a';
  ctx.fillRect(x, y, w, 2);
  ctx.fillStyle = '#100c08';
  ctx.fillRect(x, y + h - 2, w, 2);
  const size = textWidth(label, 2) <= w - 8 ? 2 : 1;
  const th = 7 * size;
  drawText(ctx, label, x + w / 2, y + Math.floor((h - th) / 2), size, hot ? '#24180c' : '#f3e6b0', 'center', false);
  hits.push({ id, x, y, w, h });
}

export function meter(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, value: number, max: number, fill: string) {
  ctx.fillStyle = '#1a140e';
  ctx.fillRect(x, y, w, h);
  const fw = Math.max(0, Math.min(w - 2, Math.round((w - 2) * (value / Math.max(1, max)))));
  ctx.fillStyle = fill;
  ctx.fillRect(x + 1, y + 1, fw, h - 2);
}

export function slider(ctx: CanvasRenderingContext2D, hits: Hit[], id: string, x: number, y: number, w: number, value: number, label: string) {
  drawText(ctx, label, x, y, 1, '#f3e6b0', 'left', false);
  const by = y + 12;
  ctx.fillStyle = '#1a140e';
  ctx.fillRect(x, by, w, 8);
  ctx.fillStyle = '#f0d78a';
  ctx.fillRect(x, by, Math.round(w * value), 8);
  ctx.fillStyle = '#f7f3d2';
  ctx.fillRect(x + Math.round(w * value) - 2, by - 2, 4, 12);
  hits.push({ id, x, y: by - 6, w, h: 20 });
}
