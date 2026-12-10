import { useEffect, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';

/**
 * The frame around every signed-in page: a fixed sidebar from the `lg` breakpoint up
 * (laptops, tablets held sideways), and below it a top bar with a menu button that
 * slides the same sidebar in from the right. Phones, foldables (cover or inner screen)
 * and tablets in portrait all take the second form, so nothing depends on a device list.
 */
export default function ResponsiveShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();

  // Picking a destination closes the drawer.
  useEffect(() => { setOpen(false); }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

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

      {open && <div className="lg:hidden fixed inset-0 z-40 bg-black/40" onClick={() => setOpen(false)} />}

      <aside
        className={`bg-[#1B3A6B] flex flex-col shadow-xl flex-shrink-0 w-56
          max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-50 max-lg:w-72 max-lg:max-w-[85vw]
          max-lg:transition-transform max-lg:duration-200
          ${open ? 'max-lg:translate-x-0' : 'max-lg:translate-x-full'}`}
        style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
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
