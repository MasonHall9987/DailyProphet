import qrcode from 'qrcode-generator';

export interface QrRun {
  row: number;
  col: number;
  len: number;
}

/**
 * Lays a QR code out as horizontal runs of dark modules, so it can be drawn with a few
 * hundred Views instead of one per module. `size` is the module count per side.
 */
export function qrRuns(text: string): { size: number; runs: QrRun[] } {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const size = qr.getModuleCount();
  const runs: QrRun[] = [];
  for (let row = 0; row < size; row++) {
    let col = 0;
    while (col < size) {
      if (!qr.isDark(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < size && qr.isDark(row, col)) col++;
      runs.push({ row, col: start, len: col - start });
    }
  }
  return { size, runs };
}
