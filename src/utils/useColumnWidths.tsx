/**
 * Drag a header's edge to widen or narrow its column. The widths are kept in the
 * browser, per table (told apart by its set of columns), so each person's layout
 * is theirs and survives a reload.
 */
import { useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';

const MIN = 60;
const STEP = 16;
type Widths = Record<string, number>;

function read(id: string): Widths | null {
  try { return JSON.parse(localStorage.getItem(id) ?? 'null'); } catch { return null; }
}

export function useColumnWidths(keys: string[]) {
  const id = `colWidths:${keys.join(',')}`;
  const [state, setState] = useState<{ id: string; widths: Widths | null }>(() => ({ id, widths: read(id) }));
  // The columns can change after the first render (data that adds one arrives).
  if (state.id !== id) setState({ id, widths: read(id) });
  const saved = state.id === id ? state.widths : null;
  const widths = saved && keys.every(k => saved[k]) ? saved : null;
  const total = widths ? keys.reduce((sum, k) => sum + widths[k], 0) : undefined;

  const store = (next: Widths | null) => {
    setState({ id, widths: next });
    try {
      if (next) localStorage.setItem(id, JSON.stringify(next));
      else localStorage.removeItem(id);
    } catch { /* private mode: the widths last until reload */ }
  };

  /** The widths on screen now, so that resizing one column leaves the rest as they are. */
  const measure = (el: HTMLElement): Widths => widths ?? Object.fromEntries(
    [...el.closest('tr')!.querySelectorAll<HTMLElement>('th[data-col]')]
      .map(th => [th.dataset.col!, Math.round(th.getBoundingClientRect().width)]),
  );

  const startDrag = (key: string) => (e: ReactPointerEvent<HTMLElement>) => {
    e.preventDefault();
    const grip = e.currentTarget;
    const from = measure(grip);
    const startX = e.clientX;
    let next = from;
    // The table is right-to-left: a column grows as its left edge moves left.
    const move = (ev: PointerEvent) => {
      next = { ...from, [key]: Math.max(MIN, from[key] + startX - ev.clientX) };
      setState({ id, widths: next });
    };
    const stop = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('lostpointercapture', stop);
      if (next !== from) store(next);
    };
    grip.setPointerCapture(e.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', stop);
  };

  const onKey = (key: string) => (e: KeyboardEvent<HTMLElement>) => {
    const by = e.key === 'ArrowLeft' ? STEP : e.key === 'ArrowRight' ? -STEP : 0;
    if (!by) return;
    e.preventDefault();
    const from = measure(e.currentTarget);
    store({ ...from, [key]: Math.max(MIN, from[key] + by) });
  };

  const handle = (key: string, label: string) => (
    <span
      role="separator" aria-orientation="vertical" aria-label={`רוחב העמודה ${label}`} tabIndex={0}
      onPointerDown={startDrag(key)} onKeyDown={onKey(key)}
      // Neither a drag nor a double click here should sort the column.
      onClick={e => e.stopPropagation()}
      onDoubleClick={e => { e.stopPropagation(); store(null); }}
      className="absolute inset-y-0 left-0 w-2 cursor-col-resize touch-none border-l-2 border-slate-200 hover:border-blue-500 focus-visible:border-blue-500 focus:outline-none"
    />
  );

  /** Shrinks the columns in proportion so the table is as wide as its frame. */
  const fit = (frame: number) => {
    if (!widths || !total) return;
    store(Object.fromEntries(keys.map(k => [k, Math.max(MIN, Math.floor((widths[k] * frame) / total))])));
  };

  return { widths, total, handle, fit, reset: () => store(null) };
}
