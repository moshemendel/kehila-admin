import { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Plus } from 'lucide-react';

interface Option { key: string; label: string }

interface Props {
  options: Option[];
  value: string[];
  onToggle: (key: string) => void;
  placeholder?: string;
  /** Optional last row, e.g. "+ נוסח שלא ברשימה". Closes the list. */
  onAddNew?: () => void;
  addLabel?: string;
}

const PANEL_MAX = 288; // px, max-h-72

/**
 * A field that opens a checklist. The panel is position: fixed from the
 * field's place on screen, so a scrolling modal body does not clip it; it opens
 * upward when there is no room below, and closes on scroll, resize, Escape or
 * a click outside.
 */
export default function MultiSelectDropdown({
  options, value, onToggle, placeholder = 'בחירה', onAddNew, addLabel = 'הוספה',
}: Props) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 0 });
  const fieldRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const toggleOpen = () => {
    if (open) { setOpen(false); return; }
    const r = fieldRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom;
    setPos(below >= Math.min(PANEL_MAX, r.top)
      ? { left: r.left, width: r.width, top: r.bottom + 4 }
      : { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 4 });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !fieldRef.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    const onScroll = (e: Event) => { if (!panelRef.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const shown = value.map(k => options.find(o => o.key === k)?.label ?? k).join(', ');

  return (
    <>
      <button ref={fieldRef} type="button" onClick={toggleOpen}
        className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-sm border rounded-lg bg-white text-right transition-colors ${
          open ? 'border-blue-400 ring-2 ring-blue-500/30' : 'border-slate-200 hover:border-slate-300'
        }`}>
        <span className={`truncate ${shown ? 'text-slate-800' : 'text-slate-400'}`}>{shown || placeholder}</span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div ref={panelRef} dir="rtl"
          style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, zIndex: 10000, maxHeight: PANEL_MAX }}
          className="bg-white border border-slate-200 rounded-lg shadow-xl overflow-y-auto py-1">
          {options.map(o => {
            const active = value.includes(o.key);
            return (
              <button key={o.key} type="button" onClick={() => onToggle(o.key)}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-right hover:bg-slate-50 ${
                  active ? 'text-[#1B3A6B] font-semibold' : 'text-slate-700'
                }`}>
                <span className={`w-4 h-4 shrink-0 rounded border flex items-center justify-center ${
                  active ? 'bg-[#1B3A6B] border-[#1B3A6B]' : 'border-slate-300'
                }`}>
                  {active && <Check size={12} className="text-white" />}
                </span>
                {o.label}
              </button>
            );
          })}
          {options.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">טוען...</p>}
          {onAddNew && (
            <button type="button" onClick={() => { setOpen(false); onAddNew(); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-sm text-right text-[#1B3A6B] font-medium border-t border-slate-100 hover:bg-slate-50">
              <Plus size={14} /> {addLabel}
            </button>
          )}
        </div>
      )}
    </>
  );
}
