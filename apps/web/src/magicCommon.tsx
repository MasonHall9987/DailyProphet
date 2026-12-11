import type { FrameSlot } from '@dp/paper';
import { useEffect, useRef } from 'react';

export const money = (cents: number) => `$${(cents / 100).toFixed(2)}`;
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
/** The video models make roughly 16:9 down to 9:16; a frame wider or taller than that crops the rest itself. */
export const modelAspect = (frame: FrameSlot) => clamp(frame.aspect ?? 4 / 3, 9 / 16, 16 / 9);

// ---- cropping (what she sees in the preview is exactly what is sent) ----

export interface Crop {
  zoom: number;
  /** Centre of the crop, in picture pixels. */
  cx: number;
  cy: number;
}

export function cropRect(img: { width: number; height: number }, aspect: number, crop: Crop) {
  let cw: number;
  let ch: number;
  if (img.width / img.height > aspect) {
    ch = img.height;
    cw = ch * aspect;
  } else {
    cw = img.width;
    ch = cw / aspect;
  }
  cw /= crop.zoom;
  ch /= crop.zoom;
  return { x: clamp(crop.cx - cw / 2, 0, img.width - cw), y: clamp(crop.cy - ch / 2, 0, img.height - ch), cw, ch };
}

function draw(canvas: HTMLCanvasElement, img: ImageBitmap, aspect: number, crop: Crop, width: number) {
  canvas.width = width;
  canvas.height = Math.round(width / aspect);
  const r = cropRect(img, aspect, crop);
  canvas.getContext('2d')!.drawImage(img, r.x, r.y, r.cw, r.ch, 0, 0, canvas.width, canvas.height);
}

export function exportCrop(img: ImageBitmap, aspect: number, crop: Crop): Promise<Blob> {
  const canvas = document.createElement('canvas');
  const long = 1280;
  draw(canvas, img, aspect, crop, aspect >= 1 ? long : Math.round(long * aspect));
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('crop'))), 'image/jpeg', 0.92));
}

export function CropPreview({ img, aspect, crop, onCrop }: { img: ImageBitmap; aspect: number; crop: Crop; onCrop: (c: Crop) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; crop: Crop } | null>(null);
  useEffect(() => {
    if (canvas.current) draw(canvas.current, img, aspect, crop, 720);
  }, [img, aspect, crop]);

  return (
    <div>
      <canvas
        ref={canvas}
        className="m-crop"
        style={{ aspectRatio: String(aspect), width: `min(100%, ${(55 * aspect).toFixed(1)}vh)` }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, y: e.clientY, crop };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const r = cropRect(img, aspect, d.crop);
          const scale = r.cw / e.currentTarget.clientWidth;
          onCrop({ ...d.crop, cx: d.crop.cx - (e.clientX - d.x) * scale, cy: d.crop.cy - (e.clientY - d.y) * scale });
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
      <label className="m-zoom">
        <span>Zoom</span>
        <input type="range" min={1} max={3} step={0.05} value={crop.zoom} onChange={(e) => onCrop({ ...crop, zoom: Number(e.target.value) })} />
      </label>
    </div>
  );
}
