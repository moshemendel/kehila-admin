import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { AArrowDown, AArrowUp, ArrowLeftRight, ChevronsUp, Columns2, GripVertical, Group, Info, Layers, LayoutGrid, Repeat, Rows2, Timer, Trash2, Ungroup, Wand2, WrapText, Undo2, X, type LucideIcon } from 'lucide-react';
import { appConfirm } from '../utils/dialogs';
import { BLOCK_LABELS, DETAIL_LABELS, blockLabel, type Detail, type Area, type Block, type BlockType, type DisplayData, type Orientation, type Rect } from '../utils/displays';
import { GRID, STEP, fits, freeBox } from '../utils/layoutGrid';

const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40';
const primary = `${btn} bg-[#1B3A6B] text-white`;
const outline = `${btn} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50`;

/** The wall of names takes only the counts that fill its rows; keep in step with kehila-screen blocks.tsx. */
const WALL_COUNTS = [15, 18, 24, 30];

/** Blocks that split their content into pages of `count` items. */
const COUNTED: Partial<Record<BlockType, { label: string; fallback: number; max: number }>> = {
  memorials: { label: 'שמות בכל פעם', fallback: 3, max: 30 },
  shiurim: { label: 'שיעורים בכל פעם', fallback: 4, max: 12 },
  news: { label: 'מודעות בכל פעם', fallback: 3, max: 8 },
  halacha: { label: 'כמה הלכות להציג', fallback: 3, max: 10 },
  simchas: { label: 'שמחות בכל פעם', fallback: 3, max: 8 },
  dedications: { label: 'הקדשות בכל פעם', fallback: 4, max: 24 },
};
/** These fill their cell by themselves and never have a second page. */
const HEADER_PARTS: BlockType[] = ['header', 'name', 'clock', 'date', 'details'];
const TITLED: BlockType[] = ['memorials', 'news', 'shiurim', 'message', 'simchas', 'dedications'];

/** The storeroom: every piece a gabbai can put on the board, the small ones first, with its size when new. */
const piece = (label: string, block: Omit<Block, 'seconds'>, w: number, h: number) => ({ label, block: { ...block, seconds: 15 } as Block, w, h });
const STORE = [
  piece('שם בית הכנסת', { type: 'name' }, 6, 1.5),
  piece('שעון', { type: 'clock' }, 3, 1.5),
  piece('תאריך עברי', { type: 'date' }, 3, 1),
  ...(Object.keys(DETAIL_LABELS) as Detail[]).filter((d) => d !== 'hebrew').map((d) => piece(DETAIL_LABELS[d], { type: 'details', show: [d] }, 3, 1)),
  ...(['prayers', 'zmanim', 'shiurim', 'memorials', 'news', 'shabbat', 'halacha', 'daily', 'message', 'simchas', 'dedications'] as BlockType[])
    .map((type) => piece(BLOCK_LABELS[type], { type }, type === 'daily' ? 6 : 4, type === 'daily' ? 1 : 4)),
];
/** The pieces a block on the board already shows, by their names in the storeroom. */
function shownBy(b: Block): string[] {
  const details = (list: Detail[] = (Object.keys(DETAIL_LABELS) as Detail[]).filter((d) => d !== 'hebrew')) => list.map((d) => DETAIL_LABELS[d]);
  if (b.type === 'header') return ['שם בית הכנסת', 'שעון', 'תאריך עברי', ...details()];
  if (b.type === 'details') return details(b.show);
  return [STORE.find((i) => i.block.type === b.type)!.label];
}
/** The first pieces of the storeroom are the small ones of the top of the screen. */
const HEADER_PIECES = 3 + Object.keys(DETAIL_LABELS).length;
/** What waits for the gabbai to say how two things share an area. */
interface Join { target: number; blocks: Block[]; source: number | null }

const MAX_ZOOM = 4;
const SIZES = [60, 70, 85, 100, 115, 130, 150];
/** A small part fills its frame at 100, so it can only be made smaller, unless it shares the frame. */
const PART_SIZES = [30, 40, 50, 60, 70, 85, 100];
const sizesFor = (b: Block, area: Area) => (!HEADER_PARTS.includes(b.type) ? SIZES
  : area.together && area.blocks.length > 1 && !isFree(area) ? SIZES : PART_SIZES);
/** An icon button that stays pressed while its setting is on. */
const toggle = (on: boolean) => `${on ? primary : outline} min-w-8 h-8 inline-flex items-center justify-center`;
const tool = `${outline} min-w-8 h-8 inline-flex items-center justify-center`;
const field = 'w-full h-8 px-2 text-xs border border-slate-200 rounded-lg bg-white';
const heading = 'block text-xs font-semibold text-slate-600 mb-1';
const HINT = 'לחיצה על בלוק מציגה את ההגדרות שלו כאן. מזיזים בגרירה ומשנים גודל בארבע הפינות הצהובות. Ctrl או Shift עם לחיצה מסמנים כמה בלוקים לקיבוץ. לחיצה כפולה על קבוצה נכנסת לסדר את מה שבתוכה. במקלדת: חצים להזזה, ו־Shift עם חצים לגודל.';

/** The corner a block is resized from, as seen on screen. */
type Corner = { left: boolean; top: boolean };
const CORNERS = [
  { left: true, top: true, at: 'top-0 left-0 rounded-br cursor-nwse-resize' },
  { left: false, top: true, at: 'top-0 right-0 rounded-bl cursor-nesw-resize' },
  { left: true, top: false, at: 'bottom-0 left-0 rounded-tr cursor-nesw-resize' },
  { left: false, top: false, at: 'bottom-0 right-0 rounded-tl cursor-nwse-resize' },
];

/** A group whose blocks all have their own place in it. */
const isFree = (a: Area) => !!a.together && a.blocks.length > 1 && a.blocks.every((b) => b.at);
const nearest = (v: number) => Math.round(v / STEP) * STEP;
/** A place kept only where it is used. */
const tidy = (a: Area): Area => (isFree(a) || !a.blocks.some((b) => b.at) ? a : { ...a, blocks: a.blocks.map(({ at, ...b }) => b) });
/** The smallest area on whole grid steps around the places, with each block's place inside it. */
function frameOf(items: { block: Block; rect: Rect }[]): Area {
  const x = Math.floor(Math.min(...items.map((i) => i.rect.x)) / STEP + 1e-6) * STEP;
  const y = Math.floor(Math.min(...items.map((i) => i.rect.y)) / STEP + 1e-6) * STEP;
  const w = Math.max(1, Math.ceil((Math.max(...items.map((i) => i.rect.x + i.rect.w)) - x) / STEP - 1e-6) * STEP);
  const h = Math.max(1, Math.ceil((Math.max(...items.map((i) => i.rect.y + i.rect.h)) - y) / STEP - 1e-6) * STEP);
  if (items.length === 1) return { x, y, w, h, blocks: [items[0].block] };
  return {
    x, y, w, h, together: true,
    blocks: items.map(({ block, rect }) => ({ ...block, at: { x: (rect.x - x) / w, y: (rect.y - y) / h, w: rect.w / w, h: rect.h / h } })),
  };
}

interface Drag { index: number; resize: Corner | null; startX: number; startY: number; from: Area }

export default function DisplayEditor({ initial, previewUrl, onSave, onClose }: {
  initial: DisplayData; previewUrl: string;
  onSave: (data: DisplayData) => Promise<void>; onClose: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [history, setHistory] = useState<DisplayData[]>([]);
  const [zooms, setZooms] = useState<Record<string, number>>({});
  const lastChange = useRef(0);
  const [orientation, setOrientation] = useState<Orientation>(initial.orientation ?? 'landscape');
  const [selected, setSelected] = useState<number | null>(null);
  const [ghost, setGhost] = useState<{ area: Area; ok: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const drag = useRef<Drag | null>(null);
  const [join, setJoin] = useState<Join | null>(null);
  /** The area a dragged piece or area is over, to be joined with it. */
  const [over, setOver] = useState<number | null>(null);
  const carried = useRef<{ startX: number; startY: number; moved: boolean } | null>(null);
  const [carry, setCarry] = useState<{ label: string; x: number; y: number } | null>(null);
  const stage = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dirty = JSON.stringify(draft.areas) !== JSON.stringify(saved.areas) || orientation !== (saved.orientation ?? 'landscape');
  // Closing the tab must not silently drop work either.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // The frame is the real screen; it asks for the draft when it is ready and gets every change.
  const latest = useRef(draft);
  latest.current = draft;
  const send = () => frame.current?.contentWindow?.postMessage(
    { type: 'kehila-display', display: latest.current }, new URL(previewUrl).origin);
  useEffect(send, [draft]);
  useEffect(() => {
    const on = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'kehila-preview-ready') send();
      if (e.data?.type === 'kehila-fit') setZooms(e.data.zooms ?? {});
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  // The frame draws a full-size TV and is scaled down to the stage.
  const tv = orientation === 'portrait' ? { w: 720, h: 1280 } : { w: 1280, h: 720 };
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = stage.current!;
    const watch = new ResizeObserver(() => setWidth(el.clientWidth));
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // The preview can be enlarged up to MAX_ZOOM times; beyond the window it scrolls.
  const [zoom, setZoom] = useState(1);
  const scroller = useRef<HTMLDivElement>(null);
  const storeroom = useRef<HTMLElement>(null);
  /** A block of the board is being held over the storeroom, to be put back. */
  const [returning, setReturning] = useState(false);
  /** The point of the board to keep where it is on screen while the size changes. */
  const anchor = useRef<{ fx: number; fy: number; x: number; y: number } | null>(null);
  function zoomBy(factor: number, at?: { clientX: number; clientY: number }) {
    const view = scroller.current!.getBoundingClientRect();
    const box = stage.current!.getBoundingClientRect();
    const x = at?.clientX ?? view.left + view.width / 2;
    const y = at?.clientY ?? view.top + view.height / 2;
    anchor.current = { fx: (x - box.left) / box.width, fy: (y - box.top) / box.height, x, y };
    setZoom((z) => Math.min(MAX_ZOOM, Math.max(1, z * factor)));
  }
  useLayoutEffect(() => {
    const a = anchor.current;
    if (!a) return;
    anchor.current = null;
    const box = stage.current!.getBoundingClientRect();
    scroller.current!.scrollLeft += box.left + a.fx * box.width - a.x;
    scroller.current!.scrollTop += box.top + a.fy * box.height - a.y;
  }, [zoom]);
  // Ctrl with the wheel over the preview enlarges it rather than the whole page. React's own
  // wheel handler cannot stop the browser from zooming, so this listens directly.
  useEffect(() => {
    const el = scroller.current!;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      zoomBy(Math.exp(-e.deltaY * 0.002), e);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  /** Quick successive changes, such as typing, undo as one step. */
  function setAreas(areas: Area[]) {
    const now = Date.now();
    if (now - lastChange.current > 700) setHistory((h) => [...h.slice(-49), draft]);
    lastChange.current = now;
    setExtra([]);
    setDraft({ ...draft, areas: areas.map(tidy) });
  }
  function undo() {
    const previous = history[history.length - 1];
    if (!previous) return;
    setHistory(history.slice(0, -1));
    setDraft(previous);
    setSelected(null);
    setExtra([]);
    lastChange.current = 0;
  }
  const used = new Set(draft.areas.flatMap((a) => a.blocks.flatMap(shownBy)));
  const small = (i: number) => (zooms[i] ?? 1) < 0.75;
  /** Moves or resizes an area by whole grid steps, for the buttons and arrow keys. */
  const nudge = (i: number, dx: number, dy: number, dw = 0, dh = 0) => {
    const a = draft.areas[i];
    const next = { ...a, x: a.x + dx * STEP, y: a.y + dy * STEP, w: a.w + dw * STEP, h: a.h + dh * STEP };
    return { next, ok: fits(next, draft.areas, i) };
  };
  const apply = (i: number, ...step: [number, number, number?, number?]) => {
    const { next, ok } = nudge(i, ...step);
    if (ok) setArea(i, next);
  };
  function keys(e: KeyboardEvent, i: number) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || e.shiftKey) mark(i); else { setSelected(i); setExtra([]); }
      return;
    }
    // x counts from the right, so the left arrow raises it.
    const d = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    setSelected(i);
    if (e.shiftKey) apply(i, 0, 0, d[0], d[1]); else apply(i, d[0], d[1]);
  }
  const setArea = (i: number, patch: Partial<Area>) => setAreas(draft.areas.map((a, j) => (j === i ? { ...a, ...patch } : a)));
  const area = selected === null ? undefined : draft.areas[selected];
  // Ctrl or Shift with a click marks more blocks, to group them.
  const [extra, setExtra] = useState<number[]>([]);
  const marked = selected === null ? [] : [selected, ...extra.filter((i) => i !== selected && i < draft.areas.length)];
  const mark = (i: number) => {
    const next = marked.includes(i) ? marked.filter((j) => j !== i) : [...marked, i];
    setSelected(next[0] ?? null);
    setExtra(next.slice(1));
  };
  // In a shared area the toolbar edits one of its blocks at a time.
  const [part, setPart] = useState(0);
  useEffect(() => setPart(0), [selected]);
  const k = area ? Math.min(part, area.blocks.length - 1) : 0;
  const current = area?.blocks[k];

  /** The cell of the grid under the pointer, with x from the right; null outside the board. */
  function cellAt(e: PointerEvent): { x: number; y: number } | null {
    const box = stage.current!.getBoundingClientRect();
    const x = ((box.right - e.clientX) / box.width) * GRID;
    const y = ((e.clientY - box.top) / box.height) * GRID;
    return x >= 0 && y >= 0 && x < GRID && y < GRID ? { x, y } : null;
  }
  const areaAt = (p: { x: number; y: number } | null, skip = -1) =>
    p ? draft.areas.findIndex((a, i) => i !== skip && p.x >= a.x && p.x < a.x + a.w && p.y >= a.y && p.y < a.y + a.h) : -1;

  /** A new piece at the pointer, as large as fits there up to its usual size. */
  function placeAt(p: { x: number; y: number }, w: number, h: number): Area | null {
    const snap = (v: number) => Math.floor(v / STEP) * STEP;
    for (let shrink = 0; shrink <= 6; shrink += STEP) {
      const size = { w: Math.max(1, w - shrink), h: Math.max(1, h - shrink) };
      const box = {
        ...size, blocks: [],
        x: Math.min(GRID - size.w, Math.max(0, snap(p.x - size.w / 2 + STEP / 2))),
        y: Math.min(GRID - size.h, Math.max(0, snap(p.y - size.h / 2 + STEP / 2))),
      };
      if (fits(box, draft.areas)) return box;
    }
    return null;
  }

  /** Adds blocks to an area. An area that already has two keeps the way it shows them. */
  function ask(target: number, blocks: Block[], source: number | null) {
    const a = draft.areas[target];
    if (a.blocks.length + blocks.length > 8) return;
    if (a.blocks.length > 1) finishJoin({ target, blocks, source }, !!a.together);
    else setJoin({ target, blocks, source });
  }
  function finishJoin({ target, blocks, source }: Join, together: boolean) {
    const t = draft.areas[target];
    const rest = draft.areas.filter((_, i) => i !== target && i !== source);
    let next: Area = { ...t, blocks: [...t.blocks, ...blocks] };
    if (together) next = { ...united(t, blocks, source === null ? null : draft.areas[source], rest) };
    else { delete next.together; delete next.dir; }
    setAreas(draft.areas.map((a, i) => (i === target ? next : a)).filter((_, i) => i !== source));
    setSelected(source !== null && source < target ? target - 1 : target);
    setJoin(null);
  }
  /** One group out of an area and what was dragged onto it. Everything stays where it is when the
   *  way between them is clear; otherwise the newcomers take a side of the target. Either way each
   *  keeps the arrangement it had inside. */
  function united(t: Area, blocks: Block[], from: Area | null, rest: Area[]): Area {
    const items = (a: Area) => boxes(a).map((rect, j) => ({ rect, block: a.blocks[j] }));
    if (from) {
      const next = frameOf([...items(t), ...items(from)]);
      if (fits(next, rest)) return next;
    }
    const mine = within(t);
    const theirs = from ? within(from) : blocks.map((_, j) => ({ x: 0, y: j / blocks.length, w: 1, h: 1 / blocks.length }));
    const f = t.blocks.length / (t.blocks.length + blocks.length);
    const wide = !isTall(t);
    const squeeze = (r: Rect, start: number, size: number): Rect => (wide
      ? { ...r, x: start + r.x * size, w: r.w * size } : { ...r, y: start + r.y * size, h: r.h * size });
    return { ...t, together: true, blocks: [
      ...t.blocks.map((b, j) => ({ ...b, at: squeeze(mine[j], 0, f) })),
      ...blocks.map((b, j) => ({ ...b, at: squeeze(theirs[j], f, 1 - f) })),
    ] };
  }

  /** A click on a piece puts it in a free place; joining is by dragging. */
  function take(item: (typeof STORE)[number]) {
    const box = freeBox(draft.areas);
    if (!box || draft.areas.length >= 24) return;
    setAreas([...draft.areas, { ...box, blocks: [item.block] }]);
    setSelected(draft.areas.length);
  }
  function storeDown(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    carried.current = { startX: e.clientX, startY: e.clientY, moved: false };
  }
  function storeMove(e: PointerEvent, item: (typeof STORE)[number]) {
    const c = carried.current;
    if (!c) return;
    c.moved ||= Math.hypot(e.clientX - c.startX, e.clientY - c.startY) > 6;
    if (!c.moved) return;
    setCarry({ label: item.label, x: e.clientX, y: e.clientY });
    const p = cellAt(e);
    const on = areaAt(p);
    setOver(on < 0 ? null : on);
    const box = p && on < 0 ? placeAt(p, item.w, item.h) : null;
    setGhost(box ? { area: box, ok: true } : null);
  }
  function storeUp(e: PointerEvent, item: (typeof STORE)[number]) {
    const c = carried.current;
    carried.current = null;
    setCarry(null);
    setOver(null);
    setGhost(null);
    if (!c) return;
    if (!c.moved) { take(item); return; }
    const p = cellAt(e);
    const on = areaAt(p);
    if (on >= 0) { ask(on, [item.block], null); return; }
    const box = p && draft.areas.length < 24 ? placeAt(p, item.w, item.h) : null;
    if (!box) return;
    setAreas([...draft.areas, { ...box, blocks: [item.block] }]);
    setSelected(draft.areas.length);
  }

  function down(e: PointerEvent, index: number, resize: Corner | null) {
    e.preventDefault();
    e.stopPropagation();
    if (!resize && (e.ctrlKey || e.metaKey || e.shiftKey)) { mark(index); setJoin(null); return; }
    setExtra([]);
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { index, resize, startX: e.clientX, startY: e.clientY, from: draft.areas[index] };
    setSelected(index);
    setJoin(null);
  }
  function target(e: PointerEvent): { area: Area; ok: boolean; onto: number } {
    const d = drag.current!;
    const box = stage.current!.getBoundingClientRect();
    // x counts from the right edge, so moving the pointer right lowers it.
    const dx = -Math.round((e.clientX - d.startX) / (box.width / GRID * STEP)) * STEP;
    const dy = Math.round((e.clientY - d.startY) / (box.height / GRID * STEP)) * STEP;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const next = { ...d.from };
    if (!d.resize) {
      next.x = clamp(d.from.x + dx, 0, GRID - d.from.w);
      next.y = clamp(d.from.y + dy, 0, GRID - d.from.h);
    } else {
      // The opposite corner stays put. x counts from the right, so the right side moves x itself.
      if (d.resize.left) next.w = clamp(d.from.w + dx, 1, GRID - d.from.x);
      else {
        next.x = clamp(d.from.x + dx, 0, d.from.x + d.from.w - 1);
        next.w = d.from.x + d.from.w - next.x;
      }
      if (!d.resize.top) next.h = clamp(d.from.h + dy, 1, GRID - d.from.y);
      else {
        next.y = clamp(d.from.y + dy, 0, d.from.y + d.from.h - 1);
        next.h = d.from.y + d.from.h - next.y;
      }
    }
    const ok = fits(next, draft.areas, d.index);
    // Carried onto another area, it may be joined with it.
    const onto = !d.resize && !ok && (dx || dy) ? areaAt(cellAt(e), d.index) : -1;
    return { area: next, ok, onto };
  }
  /** True when a block being moved (not resized) is over the storeroom. The last block stays. */
  function overStore(e: PointerEvent) {
    const r = storeroom.current!.getBoundingClientRect();
    return !drag.current!.resize && draft.areas.length > 1
      && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  }
  function move(e: PointerEvent) {
    if (!drag.current) return;
    if (overStore(e)) {
      setReturning(true);
      setOver(null);
      setGhost(null);
      setCarry({ label: draft.areas[drag.current.index].blocks.map(blockLabel).join(' + '), x: e.clientX, y: e.clientY });
      return;
    }
    setReturning(false);
    setCarry(null);
    const t = target(e);
    setOver(t.onto < 0 ? null : t.onto);
    setGhost(t.onto < 0 ? t : null);
  }
  function up(e: PointerEvent) {
    if (!drag.current) return;
    const back = overStore(e);
    const { area: next, ok, onto } = target(e);
    const index = drag.current.index;
    setReturning(false);
    setCarry(null);
    if (back) {
      drag.current = null;
      setGhost(null);
      setOver(null);
      remove(index);
      return;
    }
    drag.current = null;
    setGhost(null);
    setOver(null);
    const was = draft.areas[index];
    if (ok) { if (next.x !== was.x || next.y !== was.y || next.w !== was.w || next.h !== was.h) setArea(index, next); }
    else if (onto >= 0) ask(onto, draft.areas[index].blocks, index);
  }

  const place = ({ x, y, w, h }: Area) => ({
    right: `${(x / GRID) * 100}%`, top: `${(y / GRID) * 100}%`, width: `${(w / GRID) * 100}%`, height: `${(h / GRID) * 100}%`,
  });

  function remove(i: number) {
    setAreas(draft.areas.filter((_, j) => j !== i));
    setSelected(null);
  }

  const setBlocks = (blocks: Block[]) => {
    if (selected === null) return;
    if (blocks.length && isFree(area!) && blocks.length < area!.blocks.length) {
      const rects = boxes(area!);
      const kept = frameOf(blocks.map((block) => ({ block, rect: rects[area!.blocks.indexOf(block)] })));
      setAreas(draft.areas.map((a, j) => (j === selected ? kept : a)));
    } else if (blocks.length) setArea(selected, { blocks });
    else if (draft.areas.length > 1) remove(selected);
  };
  /** Empty settings are left out: the database takes no undefined values. */
  const setBlock = (k: number, patch: Partial<Block>) => setBlocks(area!.blocks.map((b, j) => {
    if (j !== k) return b;
    return Object.fromEntries(Object.entries({ ...b, ...patch }).filter(([, v]) => v !== undefined && v !== '')) as unknown as Block;
  }));
  const tooMany = marked.reduce((sum, i) => sum + draft.areas[i].blocks.length, 0) > 8;
  const turns = marked.some((i) => draft.areas[i].blocks.length > 1 && !draft.areas[i].together);
  /** Higher than half its width on the screen, so things in it go one above another. */
  function isTall(a: Area) {
    return a.h * (orientation === 'portrait' ? 16 : 9) > a.w * (orientation === 'portrait' ? 9 : 16) / 2;
  }
  /** Where each block of an area is inside it, in fractions. */
  function within(a: Area): Rect[] {
    return boxes(a).map((r) => ({ x: (r.x - a.x) / a.w, y: (r.y - a.y) / a.h, w: r.w / a.w, h: r.h / a.h }));
  }
  /** Where each block of an area is on the board. */
  function boxes(a: Area): Rect[] {
    if (isFree(a)) return a.blocks.map((bl) => ({ x: a.x + bl.at!.x * a.w, y: a.y + bl.at!.y * a.h, w: bl.at!.w * a.w, h: bl.at!.h * a.h }));
    const n = a.blocks.length;
    const tall = isTall(a);
    return a.blocks.map((_, j) => (a.dir === 'column' || (!a.dir && tall)
      ? { x: a.x, y: a.y + a.h * j / n, w: a.w, h: a.h / n }
      : { x: a.x + a.w * j / n, y: a.y, w: a.w / n, h: a.h }));
  }
  /** The marked blocks as one group, each staying where it is; null when another block is in the way. */
  function joined(): Area | null {
    const items = marked.flatMap((i) => boxes(draft.areas[i]).map((rect, j) => ({ rect, block: draft.areas[i].blocks[j] })))
      // In reading order: top to bottom, then right to left.
      .sort((a, b) => a.rect.y - b.rect.y || a.rect.x - b.rect.x);
    const next = frameOf(items);
    return fits(next, draft.areas.filter((_, i) => !marked.includes(i))) ? next : null;
  }
  function group() {
    const next = joined();
    if (!next) return;
    const others = draft.areas.filter((_, i) => !marked.includes(i));
    setAreas([...others, next]);
    setSelected(others.length);
  }
  /** The ready-made header as the group of its own parts, laid out as it shows: name, one line of details, clock. */
  function opened(a: Area): Area {
    if (a.blocks.length !== 1 || a.blocks[0].type !== 'header') return a;
    const seconds = a.blocks[0].showSeconds ? { showSeconds: true } : {};
    return {
      ...a, together: true,
      blocks: [
        { type: 'name', seconds: 15, at: { x: 0, y: 0, w: 0.277, h: 1 } },
        { type: 'details', seconds: 15, oneLine: true, show: ['weekday', 'hebrew', 'civil', 'special', 'city'], at: { x: 0.277, y: 0, w: 0.511, h: 1 } },
        { type: 'clock', seconds: 15, ...seconds, at: { x: 0.788, y: 0, w: 0.212, h: 1 } },
      ] as Block[],
    };
  }
  /** Each block of the selected group back on the board where it shows, or in a free place. */
  function apart(): Area[] | null {
    if (!area || selected === null) return null;
    // The ready-made header is a group of its own parts: name, clock, date and the line of details.
    const src = opened(area);
    const out = draft.areas.filter((_, i) => i !== selected);
    if (out.length + src.blocks.length > 24) return null;
    const rects = boxes(src);
    for (let j = 0; j < src.blocks.length; j++) {
      const r = rects[j];
      const x = nearest(r.x);
      const y = nearest(r.y);
      const size = { x, y, w: nearest(r.x + r.w) - x, h: nearest(r.y + r.h) - y };
      const box = size.w >= 1 && size.h >= 1 && fits(size, out) ? size : freeBox(out);
      if (!box) return null;
      const { at, ...block } = src.blocks[j];
      out.push({ x: box.x, y: box.y, w: box.w, h: box.h, blocks: [block] });
    }
    return out;
  }
  function ungroup() {
    const next = apart();
    if (!next) return;
    setAreas(next);
    setSelected(null);
  }

  // A double click goes into a group, to arrange what is inside it.
  const [inside, setInside] = useState<number | null>(null);
  const entered = inside !== null && inside === selected && area?.together && area.blocks.length > 1 ? area : null;
  const innerDrag = useRef<{ j: number; resize: Corner | null; startX: number; startY: number; from: Rect } | null>(null);
  const [innerGhost, setInnerGhost] = useState<{ rect: Rect; ok: boolean } | null>(null);
  const enter = (i: number) => {
    const a = opened(draft.areas[i]);
    if (!a.together || a.blocks.length < 2) return;
    if (a !== draft.areas[i]) setAreas(draft.areas.map((x, j) => (j === i ? a : x)));
    setSelected(i);
    setExtra([]);
    setInside(i);
  };
  /** A place after moving or resizing by whole half steps, as on the board and whatever is beside it. */
  function shifted(from: Rect, resize: Corner | null, stepsX: number, stepsY: number): Rect {
    const dx = stepsX * STEP;
    const dy = stepsY * STEP;
    const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
    const next = { ...from };
    if (!resize) {
      next.x = clamp(from.x + dx, 0, GRID - from.w);
      next.y = clamp(from.y + dy, 0, GRID - from.h);
    } else {
      if (resize.left) next.w = clamp(from.w + dx, STEP, GRID - from.x);
      else {
        next.x = clamp(from.x + dx, 0, from.x + from.w - STEP);
        next.w = from.x + from.w - next.x;
      }
      if (!resize.top) next.h = clamp(from.h + dy, STEP, GRID - from.y);
      else {
        next.y = clamp(from.y + dy, 0, from.y + from.h - STEP);
        next.h = from.y + from.h - next.y;
      }
    }
    return next;
  }
  /** The group with one block at a new place; null when its frame would run into another area. */
  function arranged(j: number, rect: Rect): Area | null {
    const rects = boxes(entered!);
    const next = frameOf(entered!.blocks.map((block, i) => ({ block, rect: i === j ? rect : rects[i] })));
    return fits(next, draft.areas.filter((_, i) => i !== selected)) ? next : null;
  }
  function putInside(j: number, rect: Rect) {
    const next = JSON.stringify(boxes(entered!)[j]) === JSON.stringify(rect) ? null : arranged(j, rect);
    if (next) setAreas(draft.areas.map((a, i) => (i === selected ? next : a)));
  }
  function innerDown(e: PointerEvent, j: number, resize: Corner | null) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    innerDrag.current = { j, resize, startX: e.clientX, startY: e.clientY, from: boxes(entered!)[j] };
    setPart(j);
  }
  function innerTarget(e: PointerEvent): Rect {
    const d = innerDrag.current!;
    const box = stage.current!.getBoundingClientRect();
    return shifted(d.from, d.resize, -Math.round((e.clientX - d.startX) / (box.width / GRID * STEP)),
      Math.round((e.clientY - d.startY) / (box.height / GRID * STEP)));
  }
  function innerMove(e: PointerEvent) {
    if (!innerDrag.current || !entered) return;
    const rect = innerTarget(e);
    setInnerGhost({ rect, ok: !!arranged(innerDrag.current.j, rect) });
  }
  function innerUp(e: PointerEvent) {
    if (!innerDrag.current || !entered) return;
    const { j } = innerDrag.current;
    const rect = innerTarget(e);
    innerDrag.current = null;
    setInnerGhost(null);
    putInside(j, rect);
  }
  function innerKeys(e: KeyboardEvent, j: number) {
    e.stopPropagation();
    if (e.key === 'Escape') { setInside(null); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPart(j); return; }
    const d = ({ ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!d) return;
    e.preventDefault();
    setPart(j);
    putInside(j, shifted(boxes(entered!)[j], e.shiftKey ? { left: true, top: false } : null, d[0], d[1]));
  }
  /** Removes the marked blocks; the board keeps at least one. */
  function removeMarked() {
    setAreas(draft.areas.filter((_, i) => !marked.includes(i)));
    setSelected(null);
  }
  const parts = useRef<HTMLDivElement>(null);
  /** A row of the group's list being dragged: where it was and where it would land. */
  const [row, setRow] = useState<{ from: number; to: number; y: number; moved: boolean } | null>(null);
  function rowDown(e: PointerEvent, from: number) {
    e.currentTarget.setPointerCapture(e.pointerId);
    setRow({ from, to: from, y: e.clientY, moved: false });
  }
  function rowMove(e: PointerEvent) {
    if (!row) return;
    const rows = Array.from(parts.current!.children).map((el) => el.getBoundingClientRect()).sort((a, b) => a.top - b.top);
    const under = rows.findIndex((r) => e.clientY < r.bottom);
    setRow({ ...row, to: under < 0 ? rows.length - 1 : under, moved: row.moved || Math.abs(e.clientY - row.y) > 5 });
  }
  function reorder(from: number, to: number) {
    if (from === to || to < 0 || to >= area!.blocks.length) return;
    const blocks = [...area!.blocks];
    blocks.splice(to, 0, ...blocks.splice(from, 1));
    setBlocks(blocks);
    setPart(to);
  }
  /** Where a row is drawn while another is being dragged over the list. */
  function placeOf(j: number) {
    if (!row?.moved) return j;
    if (j === row.from) return row.to;
    if (row.from < row.to) return j > row.from && j <= row.to ? j - 1 : j;
    return j >= row.to && j < row.from ? j + 1 : j;
  }
  function rowUp() {
    if (!row) return;
    setRow(null);
    if (row.moved) reorder(row.from, row.to); else setPart(row.from);
  }
  /** What the selected area shows: its blocks together, taking turns, or moving across the frame. */
  type Mode = 'together' | 'turns' | 'credits' | 'strip';
  const modeOf = (a: Area): Mode => a.ticker ?? (a.together && a.blocks.length > 1 ? 'together' : 'turns');
  const setMode = (mode: Mode) => {
    if (selected === null || !area) return;
    if (mode === 'credits' || mode === 'strip') {
      const { together, dir, ...rest } = area;
      setAreas(draft.areas.map((a, j) => (j === selected ? { ...rest, ticker: mode, blocks: area.blocks.map(({ at, ...b }) => b) } : a)));
    } else {
      const { ticker, speed, ...plain } = area;
      share(mode === 'together', plain.dir, plain);
    }
  };
  const share = (together: boolean, dir?: 'row' | 'column', base: Area = area!) => {
    if (selected === null) return;
    const next: Area = { ...base, together, dir, blocks: base.blocks.map(({ at, ...b }) => b) };
    if (!together) delete next.together;
    if (!dir) delete next.dir;
    if (together) {
      const places = within(next);
      next.blocks = next.blocks.map((b, j) => ({ ...b, at: places[j] }));
    }
    setAreas(draft.areas.map((a, j) => (j === selected ? next : a)));
  };
  async function close() {
    if (dirty && !(await appConfirm({ title: 'יציאה מהעורך', message: 'השינויים לא נשמרו. לצאת בלי לשמור?', confirmLabel: 'יציאה', danger: true }))) return;
    onClose();
  }
  async function save() {
    setSaving(true);
    try {
      await onSave({ ...draft, orientation });
      setSaved({ ...draft, orientation });
    } catch { /* the caller has already told the user */ }
    setSaving(false);
  }

  return (
    <div className="fixed inset-0 bg-slate-100 flex flex-col" style={{ zIndex: 9000 }} role="dialog" aria-label="עורך הפריסה" dir="rtl">
      <div className="bg-white border-b border-slate-200 px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="text-sm font-bold text-slate-800 shrink-0 max-w-64 truncate">עריכת פריסה: {draft.name}</h2>
        <span className="w-px h-6 bg-slate-200 shrink-0" />

        <div role="toolbar" aria-label="פעולות על הבלוק" className="flex-1 min-w-[16rem] h-9 flex items-center gap-3 overflow-x-auto whitespace-nowrap">
          <span className="inline-flex shrink-0 text-slate-400 cursor-help" tabIndex={0} title={HINT} aria-label={HINT}><Info size={16} /></span>
          {!area || !current ? <span className="text-xs text-slate-500">לחצו על בלוק כדי לשנות אותו</span> : (
            <>
              {marked.length > 1 && <span className="text-sm font-bold text-slate-800">{marked.length} בלוקים מסומנים</span>}
              {marked.length === 1 && current.type !== 'header' && (
                <div className="flex gap-1" role="group" aria-label="גודל כתב">
                  {([[AArrowUp, 'הגדלת הכתב', 1], [AArrowDown, 'הקטנת הכתב', -1]] as const).map(([Icon, label, step]) => {
                    const sizes = sizesFor(current, area);
                    const now = current.textSize ?? 100;
                    const next = step > 0 ? sizes.find((x) => x > now) : [...sizes].reverse().find((x) => x < now);
                    return (
                      <button key={label} type="button" aria-label={label} title={`${label} (עכשיו ${current.textSize ?? 100}%)`} className={tool}
                        disabled={next === undefined} onClick={() => setBlock(k, { textSize: next === 100 ? undefined : next })}><Icon size={18} /></button>
                    );
                  })}
                </div>
              )}
              {marked.length > 1 && (
                <button type="button" className={`${outline} inline-flex items-center gap-1`} onClick={group} disabled={tooMany || turns || !joined()}
                  title={turns ? 'בלוק שמתחלף בטיימר לא נכנס לקבוצה' : tooMany ? 'אפשר לקבץ עד 8 בלוקים' : !joined() ? 'יש בלוק אחר ביניהם' : 'לחבר את הבלוקים המסומנים לבלוק אחד'}><Group size={15} /> קבץ</button>
              )}
              {marked.length === 1 && ((area.together && area.blocks.length > 1) || (area.ticker && area.blocks.length > 1) || current.type === 'header') && (
                <button type="button" className={`${outline} inline-flex items-center gap-1`} onClick={ungroup} disabled={!apart()}
                  title={apart() ? 'לפרק לבלוקים נפרדים' : 'אין מקום בלוח לפרק את הקבוצה'}><Ungroup size={15} /> פרק</button>
              )}
              <button type="button" className={`${tool} !text-red-600`} aria-label="הסרה מהלוח" title="הסרה מהלוח (אפשר גם לגרור למחסן)"
                disabled={!entered && marked.length >= draft.areas.length} onClick={() => (entered ? setBlocks(entered.blocks.filter((_, j) => j !== k)) : removeMarked())}><Trash2 size={14} /></button>
            </>
          )}
        </div>
        <div className="shrink-0 flex flex-wrap items-center gap-2">
          <div className="flex items-end gap-1" role="group" aria-label="כיוון המסך">
            {([['landscape', 'רוחב', 'מסך לרוחב', 44, 28], ['portrait', 'אורך', 'מסך לאורך', 28, 34]] as const).map(([value, word, label, w, h]) => (
              <button key={value} type="button" aria-label={label} title={label} aria-pressed={orientation === value}
                className={`p-0.5 rounded-lg ${orientation === value ? 'text-[#1B3A6B] bg-blue-50' : 'text-slate-400 hover:text-slate-600'}`}
                onClick={() => setOrientation(value)}>
                <svg width={w} height={h + 4} viewBox={`0 0 ${w} ${h + 4}`} aria-hidden="true">
                  <rect x="1" y="1" width={w - 2} height={h - 2} rx="3" fill="none" stroke="currentColor" strokeWidth={orientation === value ? 2.5 : 1.5} />
                  <path d={`M ${w / 2} ${h - 1} v 3 M ${w / 2 - 7} ${h + 3} h 14`} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                  <text x={w / 2} y={h / 2} textAnchor="middle" dominantBaseline="central" fontSize="9" fontWeight="700" fill="currentColor">{word}</text>
                </svg>
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1" role="group" aria-label="הגדלת התצוגה" title="אפשר גם Ctrl עם גלגלת העכבר מעל התצוגה">
            <button type="button" className={outline} aria-label="הקטנת התצוגה" disabled={zoom <= 1} onClick={() => zoomBy(1 / 1.25)}>−</button>
            <button type="button" className={`${outline} min-w-14 tabular-nums`} aria-label="חזרה לגודל החלון" disabled={zoom === 1} onClick={() => setZoom(1)}>{Math.round(zoom * 100)}%</button>
            <button type="button" className={outline} aria-label="הגדלת התצוגה" disabled={zoom >= MAX_ZOOM} onClick={() => zoomBy(1.25)}>+</button>
          </div>
          <span role="status" className="text-xs text-slate-500">{saving ? '' : dirty ? 'יש שינויים שלא נשמרו' : history.length ? 'נשמר ✓' : ''}</span>
          <button type="button" className={`${outline} inline-flex items-center gap-1`} onClick={undo} disabled={!history.length}><Undo2 size={12} /> ביטול</button>
          <button type="button" className={primary} onClick={save} disabled={saving || !dirty}>{saving ? 'שומר...' : 'שמירה'}</button>
          <button type="button" className={outline} onClick={close} aria-label="סגירה"><X size={14} /></button>
        </div>
      </div>

      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3 overflow-auto">
        {/* The storeroom stands at the side, so the board gets the whole height of the window. */}
        <nav ref={storeroom} aria-label="מחסן הבלוקים" className={`lg:w-52 lg:shrink-0 lg:overflow-auto rounded-xl border-2 p-3 space-y-3 ${returning ? 'bg-red-50 border-red-400' : 'bg-white border-slate-100'}`}>
          {returning && <p role="status" className="text-xs font-bold text-red-700">שחררו כאן להסרה מהלוח</p>}
          <p className="text-xs text-slate-500">גוררים ללוח, או על בלוק אחר כדי לחבר. גרירה מהלוח לכאן מסירה. <span className="text-emerald-700 font-semibold">בירוק: כבר בלוח.</span></p>
          {([['ראש המסך', STORE.slice(0, HEADER_PIECES)], ['תוכן', STORE.slice(HEADER_PIECES)]] as const).map(([group, items]) => (
            <div key={group}>
              <p className="text-xs font-bold text-slate-700 mb-1.5">{group}</p>
              <div className="flex flex-wrap gap-1.5 lg:grid lg:grid-cols-2">
                {items.map((item) => (
                  <button key={item.label} type="button"
                    className={`px-2 py-2 rounded-lg text-xs font-semibold border-2 cursor-grab touch-none ${used.has(item.label) ? 'border-emerald-500 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-[#1B3A6B]'}`}
                    onPointerDown={storeDown} onPointerMove={(e) => storeMove(e, item)} onPointerUp={(e) => storeUp(e, item)}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); take(item); } }}>
                    {item.label}
                    {used.has(item.label) && <span className="sr-only"> (בלוח)</span>}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </nav>
        <div className="relative lg:flex-1 min-w-0 min-h-0 flex flex-col">
          {join && (
            <div role="alertdialog" aria-label="איך לחבר" className="absolute top-2 inset-x-2 z-10 shadow-lg flex items-center gap-2 flex-wrap bg-amber-50 border border-amber-300 rounded-xl p-2">
              <span className="text-sm font-semibold text-slate-800 ml-auto">איך להציג אותם?</span>
              <button type="button" autoFocus className={primary} onClick={() => finishJoin(join, true)}>יחד, באותה מסגרת</button>
              <button type="button" className={primary} onClick={() => finishJoin(join, false)}>לסירוגין, זה אחר זה</button>
              <button type="button" className={outline} onClick={() => setJoin(null)}>ביטול</button>
            </div>
          )}
          {/* Scrolled left to right, so the sums for keeping the pointer's place stay simple. */}
          <div ref={scroller} dir="ltr" className="flex-1 min-h-0 overflow-auto">
          <div ref={stage} dir="rtl" className="relative mx-auto select-none overflow-hidden rounded-lg shadow"
            style={{ aspectRatio: `${tv.w} / ${tv.h}`, width: `calc(min(100%, (100vh - 6rem) * ${tv.w / tv.h}) * ${zoom})` }}
            onPointerDown={() => { setInside(null); if (!entered) { setSelected(null); setExtra([]); } }}>
            <iframe ref={frame} title="תצוגה מקדימה" src={previewUrl} tabIndex={-1}
              className="absolute top-0 left-0 border-0 pointer-events-none"
              style={{ width: tv.w, height: tv.h, transform: `scale(${width / tv.w})`, transformOrigin: 'top left' }} />
            {draft.areas.map((a, i) => (
              <div key={i} role="button" tabIndex={0} aria-pressed={marked.includes(i)}
                aria-label={`אזור: ${a.blocks.map(blockLabel).join(', ')}`}
                className={`group absolute border-2 rounded-md cursor-move touch-none ${over === i ? 'border-emerald-400 bg-emerald-400/30' : marked.includes(i) ? 'border-amber-400 bg-amber-300/15' : 'border-dashed border-white/50 hover:border-white'}`}
                style={place(a)}
                onPointerDown={(e) => down(e, i, null)} onPointerMove={move} onPointerUp={up}
                onKeyDown={(e) => keys(e, i)} onDoubleClick={() => enter(i)}>
                {small(i) && <span aria-hidden="true" className="absolute top-0.5 left-3 rounded bg-black/80 px-1.5 py-0.5 text-[10px] text-white pointer-events-none">⚠</span>}
                {CORNERS.map(({ at, ...corner }) => (
                  <span key={at} className={`absolute w-2.5 h-2.5 touch-none bg-amber-400 ${at} ${selected === i ? '' : 'opacity-60'}`}
                    onPointerDown={(e) => down(e, i, corner)} />
                ))}
              </div>
            ))}
            {entered && (
              // The rest of the board is dimmed while the inside of the group is being arranged.
              <div role="group" aria-label="בתוך הקבוצה">
                <div className="absolute pointer-events-none rounded-md ring-2 ring-emerald-400" style={{ ...place(entered), boxShadow: '0 0 0 9999px rgba(15, 23, 42, 0.65)' }} />
                {boxes(entered).map((r, j) => (
                  <div key={j} role="button" tabIndex={0} autoFocus={j === k} aria-pressed={j === k} aria-label={`בתוך הקבוצה: ${blockLabel(entered.blocks[j])}`}
                    className={`absolute border-2 cursor-move touch-none ${j === k ? 'z-10 border-amber-400 bg-amber-300/15' : 'border-dashed border-white/70'}`}
                    style={place({ ...r, blocks: [] })} onPointerDown={(e) => innerDown(e, j, null)} onPointerMove={innerMove} onPointerUp={innerUp} onKeyDown={(e) => innerKeys(e, j)}>
                    {CORNERS.map(({ at, ...corner }) => (
                      <span key={at} className={`absolute w-2 h-2 touch-none bg-amber-400 ${at}`} onPointerDown={(e) => innerDown(e, j, corner)} />
                    ))}
                  </div>
                ))}
                {innerGhost && <div className={`absolute z-20 pointer-events-none border-2 ${innerGhost.ok ? 'border-emerald-400 bg-emerald-400/30' : 'border-red-500 bg-red-500/30'}`} style={place({ ...innerGhost.rect, blocks: [] })} />}
              </div>
            )}
            {ghost && <div className={`absolute pointer-events-none rounded-md border-2 ${ghost.ok ? 'border-emerald-400 bg-emerald-400/30' : 'border-red-500 bg-red-500/30'}`} style={place(ghost.area)} />}
          </div>
          </div>
        </div>

        {/* What only some kinds of block have; the column is always there so the board never jumps. */}
        <aside aria-label="תכונות הבלוק" className="lg:w-60 lg:shrink-0 lg:overflow-auto bg-white rounded-xl border border-slate-100 p-3 space-y-3">
          <p className="text-xs font-bold text-slate-700">תכונות הבלוק</p>
          {!area || !current || marked.length > 1 ? (
            <p className="text-xs text-slate-500">{marked.length > 1 ? 'לחיצה על קבץ בסרגל העליון תחבר אותם.' : 'בחרו בלוק. לסימון כמה: Ctrl או Shift עם לחיצה.'}</p>
          ) : (
            <>
              {area.blocks.length === 1 && <p className="text-sm font-bold text-slate-800">{blockLabel(current)}</p>}
              {small(selected!) && <p role="alert" className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">⚠ הטקסט הוקטן ויהיה קשה לקריאה מרחוק. הגדילו את הבלוק או הציגו פחות פריטים.</p>}
              <div><span className={heading}>{area.blocks.length > 1 ? 'איך מוצגים' : 'איך מוצג'}</span>
                <div className="grid grid-cols-2 gap-1">
                  {([
                    ...(area.blocks.length > 1 ? [[LayoutGrid, 'יחד', 'together'], [Repeat, 'לסירוגין', 'turns']] : [[Repeat, 'רגיל', 'turns']]),
                    [ChevronsUp, 'קרדיטים', 'credits'], [ArrowLeftRight, 'פס רץ', 'strip'],
                  ] as [LucideIcon, string, Mode][]).map(([Icon, label, mode]) => (
                    <button key={mode} type="button" aria-pressed={modeOf(area) === mode} title={mode === 'credits' ? 'הטקסט עולה מלמטה למעלה כמו בסוף סרט, וחוזר' : mode === 'strip' ? 'פס שרץ לרוחב המסגרת וחוזר, כמו כתוביות חדשות' : undefined}
                      className={`${toggle(modeOf(area) === mode)} gap-1`} onClick={() => setMode(mode)}><Icon size={14} /> {label}</button>
                  ))}
                </div>
              </div>
              {area.ticker && (
                <>
                  <div><span className={heading}>מהירות</span>
                    <div className="flex gap-1">
                      {([[1, 'לאט'], [2, 'רגיל'], [3, 'מהר']] as const).map(([v, label]) => (
                        <button key={v} type="button" aria-pressed={(area.speed ?? 2) === v} className={`${toggle((area.speed ?? 2) === v)} flex-1`}
                          onClick={() => setAreas(draft.areas.map((a, j) => (j === selected ? (v === 2 ? (({ speed, ...r }) => r)(a) : { ...a, speed: v }) : a)))}>{label}</button>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">{area.ticker === 'credits' ? 'מתאים לאזור גבוה וצר. כל הבלוקים עולים בזה אחר זה.' : 'מתאים לאזור נמוך ורחב. בלוקים גבוהים יוקטנו לגובה הפס, אז כדאי לשים בו שורות קצרות.'}</p>
                </>
              )}
              {area.blocks.length > 1 && (
                <>
                  {area.together && (
                    <button type="button" className={`${entered ? primary : outline} w-full h-8`} title="אפשר גם בלחיצה כפולה על הקבוצה"
                      onClick={() => (entered ? setInside(null) : enter(selected!))}>{entered ? 'סיום הסידור בפנים' : 'סידור בתוך הקבוצה'}</button>
                  )}
                  {area.together && (
                    <div><span className={heading}>סידור מהיר</span>
                      <div className="flex gap-1">
                        {([[Wand2, 'סידור אוטומטי', undefined], [Columns2, 'זה ליד זה', 'row'], [Rows2, 'זה מעל זה', 'column']] as const).map(([Icon, label, dir]) => (
                          <button key={label} type="button" aria-label={label} title={label} className={`${tool} flex-1`} onClick={() => share(true, dir)}><Icon size={15} /></button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div><span className={heading}>החלקים בקבוצה (גוררים לסידור)</span>
                    <div ref={parts} className="flex flex-col gap-1">
                      {area.blocks.map((b, j) => (
                        <div key={j} style={{ order: placeOf(j) }} className={`flex gap-1 rounded-lg bg-white ${row?.moved && row.from === j ? 'shadow-lg' : ''}`}>
                          <button type="button" aria-pressed={j === k} title="גוררים כדי לשנות את הסדר (במקלדת: חצים)"
                            className={`${j === k ? primary : outline} flex-1 flex items-center gap-1 text-right cursor-grab touch-none`}
                            onPointerDown={(e) => rowDown(e, j)} onPointerMove={rowMove} onPointerUp={rowUp} onPointerCancel={() => setRow(null)}
                            onKeyDown={(e) => {
                              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); reorder(j, j + (e.key === 'ArrowUp' ? -1 : 1)); }
                              else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setPart(j); }
                            }}><GripVertical size={13} className="opacity-50 shrink-0" />{blockLabel(b)}</button>
                          <button type="button" className={`${tool} !text-red-600`} aria-label={`להסיר את ${blockLabel(b)} מהקבוצה`} title="להסיר מהקבוצה"
                            onClick={() => setBlocks(area.blocks.filter((_, i) => i !== j))}><Trash2 size={13} /></button>
                        </div>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs font-bold text-slate-700 border-t border-slate-100 pt-2">{blockLabel(current)}</p>
                </>
              )}
              {(current.type === 'header' || current.type === 'clock') && (
                <button type="button" aria-pressed={!!current.showSeconds} className={`${toggle(!!current.showSeconds)} gap-1 w-full`}
                  onClick={() => setBlock(k, { showSeconds: current.showSeconds ? undefined : true })}><Timer size={15} /> שניות בשעון</button>
              )}
              {current.type === 'details' && current.show?.length !== 1 && (
                <div><span className={heading}>מה להציג</span>
                  <div className="flex flex-wrap gap-1">
                    {(Object.keys(DETAIL_LABELS) as Detail[]).map((d) => {
                      const all = Object.keys(DETAIL_LABELS) as Detail[];
                      const shown = current.show ?? all.filter((x) => x !== 'hebrew');
                      const on = shown.includes(d);
                      return (
                        <button key={d} type="button" aria-pressed={on} className={on ? primary : outline}
                          onClick={() => setBlock(k, { show: all.filter((x) => (x === d ? !on : shown.includes(x))) })}>{DETAIL_LABELS[d]}</button>
                      );
                    })}
                  </div>
                </div>
              )}
              {(current.type === 'name' || current.type === 'details') && !(area.together && area.blocks.length > 1 && !isFree(area)) && (
                <button type="button" aria-pressed={!!current.oneLine} className={`${toggle(!!current.oneLine)} gap-1 w-full`} title="הטקסט לא יישבר לשתי שורות"
                  onClick={() => setBlock(k, { oneLine: current.oneLine ? undefined : true })}><WrapText size={15} /> שורה אחת</button>
              )}
              {TITLED.includes(current.type) && (
                <label className="block"><span className={heading}>כותרת</span>
                  <input className={field} maxLength={60} value={current.title ?? ''} placeholder={BLOCK_LABELS[current.type]}
                    onChange={(e) => setBlock(k, { title: e.target.value })} /></label>
              )}
              {current.type === 'message' && (
                <label className="block"><span className={heading}>טקסט ההודעה</span>
                  <textarea className={`${field} !h-auto py-1`} rows={4} maxLength={600} value={current.text ?? ''}
                    onChange={(e) => setBlock(k, { text: e.target.value })} />
                  {!current.text && <span className="text-xs text-amber-600">בלי טקסט הבלוק לא יוצג.</span>}</label>
              )}
              {current.type === 'memorials' && current.cards === 'wall' ? (
                <label className="block"><span className={heading}>{COUNTED.memorials!.label}</span>
                  <select className={field} value={WALL_COUNTS.find((n) => n >= (current.count ?? 0)) ?? 30}
                    onChange={(e) => setBlock(k, { count: Number(e.target.value) })}>
                    {WALL_COUNTS.map((n) => <option key={n} value={n}>{n}</option>)}
                  </select>
                  <span className="text-xs text-slate-500">כרטיס גדול תופס מקום של ארבעה.</span></label>
              ) : COUNTED[current.type] && (
                <label className="block"><span className={heading}>{COUNTED[current.type]!.label}</span>
                  <input className={field} type="number" min={1} max={COUNTED[current.type]!.max}
                    value={current.count ?? COUNTED[current.type]!.fallback} disabled={current.onePage && current.type !== 'halacha'}
                    onChange={(e) => setBlock(k, { count: Math.min(COUNTED[current.type]!.max, Math.max(1, Math.round(Number(e.target.value) || 1))) })} /></label>
              )}
              {COUNTED[current.type] && current.type !== 'halacha' && !(current.type === 'memorials' && current.cards === 'wall') && (
                <button type="button" aria-pressed={!!current.onePage} className={`${toggle(!!current.onePage)} gap-1 w-full`} title="בלי להתחלף"
                  onClick={() => setBlock(k, { onePage: current.onePage ? undefined : true })}><Layers size={15} /> הכל בבת אחת</button>
              )}
              {(current.type === 'shiurim' || current.type === 'news') && (
                <button type="button" aria-pressed={current.columns === 2} className={`${toggle(current.columns === 2)} gap-1 w-full`}
                  onClick={() => setBlock(k, { columns: current.columns === 2 ? undefined : 2 })}><Columns2 size={15} /> שני טורים</button>
              )}
              {current.type === 'memorials' && (
                <>
                  <div><span className={heading}>איך נראים הכרטיסים</span>
                    <div className="grid grid-cols-2 gap-1">
                      {([['tiles', 'קוביות'], ['line', 'שורה אחת'], ['list', 'בטור'], ['wall', 'לוח שמות']] as const).map(([v, label]) => (
                        <button key={v} type="button" aria-pressed={(current.cards ?? 'tiles') === v} className={`${toggle((current.cards ?? 'tiles') === v)} px-1 text-xs`}
                          onClick={() => setBlock(k, { cards: v === 'tiles' ? undefined : v })}>{label}</button>
                      ))}
                    </div>
                  </div>
                  {current.cards === 'wall' && (
                    <div><span className={heading}>עיצוב המסגרות</span>
                      <div className="grid grid-cols-2 gap-1">
                        {([[undefined, 'לוח כחול וזהב'], ['parchment', 'קלף'], ['stone', 'אבן ירושלמית'], ['simple', 'עדין'], ['royal', 'מלכותית'], ['pillars', 'עמודים וקשת'], ['bronze', 'לוח ברונזה'], ['crown', 'כתר מלכות']] as const).map(([v, label]) => (
                          <button key={label} type="button" aria-pressed={current.wallStyle === v} className={`${toggle(current.wallStyle === v)} px-1 text-xs`}
                            onClick={() => setBlock(k, { wallStyle: v })}>{label}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {current.cards === 'wall' && (
                    <div><span className={heading}>סוג הנר</span>
                      <div className="grid grid-cols-2 gap-1">
                        {([[undefined, 'נר בכוס'], ['wax', 'נר שעווה'], ['oil', 'נר שמן'], ['silver', 'פמוט כסף']] as const).map(([v, label]) => (
                          <button key={label} type="button" aria-pressed={current.candle === v} className={`${toggle(current.candle === v)} px-1 text-xs`}
                            onClick={() => setBlock(k, { candle: v })}>{label}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  {(current.cards ?? 'tiles') === 'tiles' && (
                    <label className="block"><span className={heading}>כרטיסים בשורה</span>
                      <select className={field} value={current.perRow ?? 0} onChange={(e) => setBlock(k, { perRow: Number(e.target.value) || undefined })}>
                        <option value={0}>לפי רוחב המסגרת</option>
                        {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select></label>
                  )}
                  <div><span className={heading}>רווח בין הכרטיסים</span>
                    <div className="grid grid-cols-3 gap-1">
                      {([['tight', 'צפוף'], [undefined, 'רגיל'], ['wide', 'רחב']] as const).map(([v, label]) => (
                        <button key={label} type="button" aria-pressed={current.gap === v} className={`${toggle(current.gap === v)} px-1 text-xs`}
                          onClick={() => setBlock(k, { gap: v })}>{label}</button>
                      ))}
                    </div>
                  </div>
                  <p className="text-xs text-slate-500">גודל הכתב: A↑ ו־A↓ בסרגל העליון. כשיש הרבה שמות ורוצים אותם גדולים, בחרו בתנועה (קרדיטים או פס רץ) והכרטיסים לא יוקטנו.</p>
                </>
              )}
              {(![...HEADER_PARTS, 'daily', 'prayers', 'zmanim'].includes(current.type) || (area.blocks.length > 1 && !area.together)) && (
                <label className="block"><span className={heading}>מתחלף כל</span>
                  <select className={field} value={current.seconds} onChange={(e) => setBlock(k, { seconds: Number(e.target.value) })}>
                    {[...new Set([5, 10, 15, 20, 30, 45, 60, 120, current.seconds])].sort((x, y) => x - y).map((sec) => <option key={sec} value={sec}>{sec} שניות</option>)}
                  </select></label>
              )}
              {current.type !== 'header' && HEADER_PARTS.includes(current.type) && (
                <p className="text-xs text-slate-500">הכתב ממלא את המסגרת. להקטנה: A↓ בסרגל העליון.</p>
              )}
            </>
          )}
        </aside>
      </div>
      {carry && <span className="fixed pointer-events-none rounded-full bg-[#1B3A6B] text-white text-xs font-semibold px-3 py-1.5 shadow-lg"
        style={{ left: carry.x + 8, top: carry.y + 8 }}>{carry.label}</span>}
    </div>
  );
}
