import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Menu, X } from 'lucide-react';

/** Below this width the sidebar is a drawer (Tailwind `lg`). */
const DRAWER_BELOW = 1024;
/** How close to the right edge a swipe has to start to pull the drawer out. */
const EDGE = 28;

/**
 * The frame around every signed-in page: a fixed sidebar from the `lg` breakpoint up
 * (laptops, tablets held sideways), and below it a top bar with a menu button that
 * slides the same sidebar in from the right. Phones, foldables (cover or inner screen)
 * and tablets in portrait all take the second form, so nothing depends on a device list.
 *
 * The drawer follows the finger: pull it from the right edge (or the grip on it) to open,
 * slide it back to the right to close.
 */
export default function ResponsiveShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // While a finger is down: how far the drawer is from fully open, in px (0 = open, width = closed).
  const [dragX, setDragX] = useState<number | null>(null);
  const { pathname } = useLocation();
  const drawer = useRef<HTMLElement>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const justDragged = useRef(false);

  // Picking a destination closes the drawer.
  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    let start: { x: number; y: number; width: number; wasOpen: boolean; t: number } | null = null;
    let locked = false;
    let last = 0;

    const position = (dx: number, s: NonNullable<typeof start>) =>
      Math.min(s.width, Math.max(0, s.wasOpen ? dx : s.width + dx));

    const onStart = (t: PointerEvent) => {
      if (window.innerWidth >= DRAWER_BELOW || (t.pointerType === 'mouse' && t.button !== 0)) return;
      const wasOpen = openRef.current;
      const onGrip = !!(t.target as Element | null)?.closest?.('[data-drawer-grip]');
      if (!wasOpen && !onGrip && window.innerWidth - t.clientX > EDGE) return;
      const width = drawer.current?.offsetWidth ?? 288;
      start = { x: t.clientX, y: t.clientY, width, wasOpen, t: Date.now() };
      locked = false;
    };
    const onMove = (t: PointerEvent) => {
      if (!start) return;
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!locked) {
        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start = null; return; } // a scroll, not a swipe
        if (Math.abs(dx) < 8) return;
        locked = true;
        document.body.style.userSelect = 'none'; // dragging with a mouse must not select text
      }
      last = position(dx, start);
      setDragX(last);
    };
    const settle = (s: NonNullable<typeof start>, dx: number) => {
      justDragged.current = true;
      setTimeout(() => { justDragged.current = false; }, 0);
      const fast = Math.abs(dx) / Math.max(1, Date.now() - s.t) > 0.5; // px per ms: a flick
      // A flick goes the way it was thrown; a slow drag settles on the nearer side.
      setOpen(fast ? dx < 0 : last < s.width / 2);
      setDragX(null);
    };
    const onEnd = (e: PointerEvent) => {
      if (!start) return;
      const s = start;
      start = null;
      document.body.style.userSelect = '';
      if (locked) settle(s, e.clientX - s.x);
    };

    // The browser took the gesture over (a native drag, a scroll): finish where the drawer got to
    // rather than snapping back, which is what made pulling it closed feel dead.
    const onCancel = () => {
      const s = start;
      start = null;
      document.body.style.userSelect = '';
      if (s && locked) settle(s, last - (s.wasOpen ? 0 : s.width));
      else setDragX(null);
    };
    document.addEventListener('pointerdown', onStart);
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onEnd);
    document.addEventListener('pointercancel', onCancel);
    return () => {
      document.removeEventListener('pointerdown', onStart);
      document.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerup', onEnd);
      document.removeEventListener('pointercancel', onCancel);
    };
  }, []);

  const dragging = dragX !== null;
  const width = drawer.current?.offsetWidth ?? 288;
  const shown = dragging ? 1 - (dragX as number) / width : open ? 1 : 0; // 0 closed … 1 open

  return (
    <div className="flex h-dvh bg-slate-50 overflow-hidden" dir="rtl">
      {/* Mobile top bar */}
      <header className="lg:hidden fixed top-0 inset-x-0 z-30 h-14 bg-[#1B3A6B] text-white flex items-center gap-3 px-3 shadow-md"
        style={{ paddingTop: 'env(safe-area-inset-top)', height: 'calc(3.5rem + env(safe-area-inset-top))' }}>
        <button onClick={() => setOpen(true)} aria-label="תפריט" aria-expanded={open}
          className="p-2 -mr-1 rounded-lg hover:bg-white/10 active:bg-white/15">
          <Menu size={22} />
        </button>
        <img src={`${import.meta.env.BASE_URL}logo.png`} alt="" className="h-8 w-8 rounded-lg" />
        <span className="font-bold">קהילה</span>
        <span className="text-blue-300 text-xs">ניהול</span>
      </header>

      {(open || dragging) && (
        <div className="lg:hidden fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)}
          style={{ opacity: shown, transition: dragging ? 'none' : 'opacity 200ms', touchAction: 'none' }} />
      )}

      <aside
        ref={drawer}
        onDragStart={e => e.preventDefault()}
        onClickCapture={e => { if (justDragged.current) { e.preventDefault(); e.stopPropagation(); } }}
        className={`bg-[#1B3A6B] flex flex-col shadow-xl flex-shrink-0 w-56
          max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-50 max-lg:w-72 max-lg:max-w-[85vw]
          ${dragging ? '' : 'max-lg:transition-transform max-lg:duration-200'}
          ${open ? 'max-lg:translate-x-0' : 'max-lg:translate-x-full'}`}
        style={{
          paddingTop: 'env(safe-area-inset-top)',
          paddingBottom: 'env(safe-area-inset-bottom)',
          touchAction: 'pan-y', // sideways belongs to the drawer's own swipe, never to the browser
          ...(dragging && window.innerWidth < DRAWER_BELOW ? { transform: `translateX(${dragX}px)` } : {}),
        }}
      >
        {/* The grip: part of the drawer, on its left edge, so it travels with it — tap it or pull it. */}
        <button onClick={() => { if (!justDragged.current) setOpen(o => !o); }} aria-label={open ? 'סגור תפריט' : 'פתח תפריט'} data-drawer-grip
          style={{ touchAction: 'pan-y' }}
          className="lg:hidden absolute right-full top-[28%] h-40 w-6 cursor-grab rounded-l-xl bg-[#1B3A6B] text-white/90 flex items-center justify-center shadow-[-3px_0_8px_rgba(0,0,0,0.18)] active:cursor-grabbing">
          {open ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
        <button onClick={() => setOpen(false)} aria-label="סגור תפריט"
          className="lg:hidden absolute top-3 left-3 p-1.5 rounded-lg text-blue-200 hover:bg-white/10">
          <X size={20} />
        </button>
        {sidebar}
      </aside>

      <main className="relative z-0 flex-1 min-w-0 min-h-0 overflow-y-auto flex flex-col max-lg:pt-14"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {children}
      </main>
    </div>
  );
}
