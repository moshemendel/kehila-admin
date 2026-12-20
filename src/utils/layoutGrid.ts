import type { Area } from './displays';

export const GRID = 12;
/** Areas move and resize in half units: 24 steps across the screen. */
export const STEP = 0.5;
type Box = Pick<Area, 'x' | 'y' | 'w' | 'h'>;

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** True when the box is on the grid and covers no other area. */
export const fits = (box: Box, areas: Area[], skip = -1) =>
  box.x >= 0 && box.y >= 0 && box.w >= 1 && box.h >= 1 && box.x + box.w <= GRID && box.y + box.h <= GRID
  && !areas.some((a, i) => i !== skip && overlaps(box, a));

/** The largest free place for a new area, up to 4×4. */
export function freeBox(areas: Area[]): Box | null {
  const sizes: [number, number][] = [];
  for (let w = 1; w <= 4; w += STEP) for (let h = 1; h <= 4; h += STEP) sizes.push([w, h]);
  sizes.sort((a, b) => b[0] * b[1] - a[0] * a[1]);
  for (const [w, h] of sizes) {
    for (let y = 0; y + h <= GRID; y += STEP) {
      for (let x = 0; x + w <= GRID; x += STEP) if (fits({ x, y, w, h }, areas)) return { x, y, w, h };
    }
  }
  return null;
}
