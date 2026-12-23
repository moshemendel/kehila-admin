import { useEffect, useRef, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { Check, ChevronDown, Map, Search } from 'lucide-react';
import { db } from '../firebase';
import type { City } from '../types';

/** With fewer cities than this the whole list is in view and a search box is noise. */
const SEARCH_FROM = 7;

/**
 * The city name at the top of the city sidebar, for accounts that work on
 * several cities: opens a list to move straight to another one. The map stays
 * the last row, for adding and closing cities.
 */
export default function CitySwitcher({ cityId, cityName, onPick, onMap }: {
  cityId?: string;
  cityName: string;
  onPick: (city: City) => void;
  onMap: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [cities, setCities] = useState<City[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState('');
  const box = useRef<HTMLDivElement>(null);

  // Read on every opening: cheap, and a city added a moment ago is there.
  const toggle = () => {
    if (open) { setOpen(false); return; }
    setOpen(true);
    setSearch('');
    setFailed(false);
    getDocs(collection(db, 'cities'))
      .then(snap => setCities(snap.docs
        .map(d => ({ id: d.id, ...d.data() } as City))
        .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '', 'he'))))
      .catch(() => setFailed(true));
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    // Capture, so Escape closes this list before the phone drawer behind it.
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [open]);

  const term = search.trim();
  const shown = (cities ?? []).filter(c => !term || (c.name ?? '').includes(term));

  return (
    <div ref={box} className="relative">
      <button type="button" onClick={toggle} aria-expanded={open} aria-label={`מעבר לעיר אחרת, כעת ${cityName}`}
        className="w-full flex items-center justify-between gap-2 py-1.5 rounded-lg text-white text-sm font-bold hover:bg-white/10 transition-colors">
        <span className="truncate">{cityName}</span>
        <ChevronDown size={15} className={`shrink-0 text-blue-300 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute top-full inset-x-0 mt-1 z-20 bg-white rounded-xl shadow-xl border border-slate-200 overflow-hidden">
          {(cities?.length ?? 0) >= SEARCH_FROM && (
            <label className="flex items-center gap-2 px-3 py-2 border-b border-slate-100 text-slate-400">
              <Search size={14} className="shrink-0" />
              <input autoFocus value={search} onChange={e => setSearch(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && shown.length === 1) { setOpen(false); onPick(shown[0]); } }}
                placeholder="חיפוש עיר" aria-label="חיפוש עיר"
                className="w-full min-w-0 text-sm text-slate-700 outline-none" />
            </label>
          )}
          <div className="max-h-72 overflow-y-auto py-1">
            {failed && !cities && <p className="px-3 py-2 text-xs text-red-600">טעינת הערים נכשלה</p>}
            {!failed && !cities && <p className="px-3 py-2 text-xs text-slate-400">טוען...</p>}
            {cities && shown.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">לא נמצאה עיר</p>}
            {shown.map(c => (
              <button key={c.id} type="button" aria-current={c.id === cityId || undefined}
                onClick={() => { setOpen(false); if (c.id !== cityId) onPick(c); }}
                className={`w-full flex items-center gap-2 px-3 py-2 text-sm text-right hover:bg-slate-50 ${
                  c.id === cityId ? 'font-bold text-[#1B3A6B]' : 'text-slate-700'}`}>
                <span className="truncate" title={c.name}>{c.name}</span>
                {c.hidden && <span className="shrink-0 text-[10px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-1.5">מוסתרת</span>}
                {c.id === cityId && <Check size={14} className="mr-auto shrink-0" />}
              </button>
            ))}
          </div>
          <button type="button" onClick={onMap}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs text-slate-500 border-t border-slate-100 hover:bg-slate-50">
            <Map size={13} /> מפת ערים
          </button>
        </div>
      )}
    </div>
  );
}
