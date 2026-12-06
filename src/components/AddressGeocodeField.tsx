import { useState, useEffect, useRef } from 'react';
import { MapPin, Loader2, AlertTriangle } from 'lucide-react';
import { geocodeAddress, isHouseLevelHit as isHouseLevel, type GeocodeResult } from '../utils/geocode';
import { fetchOfficialStreets } from '../utils/officialStreets';

interface Props {
  /** Current address text: "street number", e.g. "האלמוג 12". */
  value: string;
  onChange: (address: string) => void;
  /** Called when the user accepts a looked-up location. */
  onPick: (r: GeocodeResult) => void;
  /** Appended to the query so a street name resolves in the right town. */
  cityName?: string;
  /** City centre, used to prefer nearby results (see utils/geocode.ts). */
  cityLat?: number;
  cityLon?: number;
  /**
   * The record's own locality (its area, or the city's own — CBS locality
   * code, Area.cbsCode). When given, the street must come from data.gov.il's
   * official street list for that locality (utils/officialStreets.ts). Without
   * it, or when the list cannot be loaded, the street is free text.
   */
  cbsCode?: string;
  inputClassName?: string;
  disabled?: boolean;
}

/** "האלמוג 12א" → ["האלמוג", "12א"]. A number is digits, optionally a Hebrew
 *  letter or "/n" after it, at the end of the text. */
function splitAddress(v: string): [string, string] {
  const m = v.trim().match(/^(.*?)\s+(\d+\s*[א-ת]?(?:\/\d+)?)$/);
  return m ? [m[1].trim(), m[2].replace(/\s+/g, '')] : [v.trim(), ''];
}
const joinAddress = (street: string, num: string) => [street.trim(), num.trim()].filter(Boolean).join(' ');

/** Loose form for matching typed text with official names: quotes, hyphens and
 *  dots ignored, final letters folded, and the definite article dropped from
 *  each word — the registry says "בעלי מלאכה" where Google says "בעלי המלאכה". */
const loose = (s: string) => s.replace(/["'`׳״\-–.,()]/g, ' ').replace(/\s+/g, ' ')
  .split(' ').map((w) => (w.length > 3 && w.startsWith('ה') ? w.slice(1) : w)).join(' ')
  .replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ך/g, 'כ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ').trim();

const PANEL_MAX = 256;

/**
 * Address as two fields — street (from the locality's official list, typed to
 * filter) and house number — plus an "אתר" button that resolves the address to
 * coordinates. Stored as one string, "street number", as before.
 *
 * The lookup only ever runs on an explicit button press — Nominatim's usage
 * policy forbids automated/per-keystroke querying (see utils/geocode.ts).
 *
 * Treat אתר as a shortcut, not the primary route. OpenStreetMap has no data
 * for the pilot city's newer streets, so lookups there legitimately fail and
 * the map pin (satellite view) is the path that always works. To see why a
 * particular lookup failed, run `localStorage.geocodeDebug = '1'` in the
 * browser console and press אתר again — every candidate is logged with its
 * distance from the city centre and whether it was kept.
 */
export default function AddressGeocodeField({
  value, onChange, onPick, cityName, cityLat, cityLon, cbsCode, inputClassName = '', disabled,
}: Props) {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<GeocodeResult[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A street-level hit for an address that has a house number: the pin is on
  // the street, not at the number — say so rather than showing a plain "found".
  const [approx, setApprox] = useState(false);

  // Street and number are kept apart while editing (so "האלמוג " with a
  // trailing space survives a keystroke) and re-split only when the value
  // changes from outside, e.g. when the record loads.
  const [parts, setParts] = useState(() => splitAddress(value));
  const [seen, setSeen] = useState(value);
  if (value !== seen) {
    setSeen(value);
    if (value !== joinAddress(parts[0], parts[1])) setParts(splitAddress(value));
  }
  const [street, num] = parts;
  const update = (s: string, n: string) => {
    setParts([s, n]);
    const joined = joinAddress(s, n);
    setSeen(joined);
    onChange(joined);
    setResults(null);
    setError(null);
    setApprox(false);
  };

  const [officialStreets, setOfficialStreets] = useState<string[] | null>(null);
  useEffect(() => {
    if (!cbsCode) return;
    let live = true;
    fetchOfficialStreets(cbsCode).then((streets) => { if (live) setOfficialStreets(streets); });
    return () => { live = false; setOfficialStreets(null); };
  }, [cbsCode]);
  const official = officialStreets && officialStreets.length > 0 ? officialStreets : null;

  // ── Street suggestions ──
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>({ left: 0, width: 0 });
  const streetRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const q = loose(street);
  const matches = !official ? [] : (q
    ? [...official.filter(s => loose(s).startsWith(q)), ...official.filter(s => !loose(s).startsWith(q) && loose(s).includes(q))]
    : official
  ).slice(0, 60);
  const isOfficial = !official || !street.trim() || official.some(s => loose(s) === q);

  const openPanel = () => {
    if (!official) return;
    const r = streetRef.current?.getBoundingClientRect();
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
      if (!panelRef.current?.contains(t) && !streetRef.current?.contains(t)) close();
    };
    const onScroll = (e: Event) => { if (!panelRef.current?.contains(e.target as Node)) close(); };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  const choose = (s: string) => {
    update(s, num);
    setOpen(false);
  };

  // Typed an official name exactly but with other punctuation/final letters —
  // snap to the registry's spelling when leaving the field.
  const snap = () => {
    if (!official || !street.trim()) return;
    const exact = official.find(s => loose(s) === q);
    if (exact && exact !== street) update(exact, num);
  };

  const run = async () => {
    if (!value.trim() || busy) return;
    setBusy(true);
    setError(null);
    setResults(null);
    setApprox(false);
    try {
      const hits = await geocodeAddress(value, { cityName, latitude: cityLat, longitude: cityLon });
      if (hits.length === 0) {
        // Common in the pilot city rather than exceptional: newer streets are
        // absent from OpenStreetMap entirely, so the map pin is the real answer
        // and the message says so instead of implying a better phrasing exists.
        setError('הכתובת לא נמצאה במאגר המפות. סמן/י את המיקום על המפה — בתצוגת לוויין רואים את הבניינים גם ברחובות חדשים.');
      } else if (hits.length === 1) {
        onPick(hits[0]);
        setResults(hits); // keep it visible so the user can confirm the match
        setApprox(!!num.trim() && !isHouseLevel(hits[0]));
      } else {
        setResults(hits);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה באיתור הכתובת');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="flex gap-1.5">
        <input
          ref={streetRef}
          value={street}
          placeholder={official ? 'רחוב — הקלידו לחיפוש' : 'רחוב'}
          onChange={e => { update(e.target.value, num); setHi(0); openPanel(); }}
          onFocus={openPanel}
          onBlur={() => setTimeout(snap, 150)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown' && open) { e.preventDefault(); setHi(h => Math.min(h + 1, matches.length - 1)); }
            else if (e.key === 'ArrowUp' && open) { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
            else if (e.key === 'Enter') {
              // Enter would otherwise submit/close the surrounding modal form.
              e.preventDefault();
              if (open && matches[hi]) choose(matches[hi]);
            } else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
          }}
          className={`${inputClassName} flex-1 min-w-0 ${!isOfficial ? 'border-amber-400!' : ''}`}
          disabled={disabled}
          autoComplete="off"
        />
        <input
          value={num}
          placeholder="מס׳"
          onChange={e => update(street, e.target.value.replace(/\s+/g, ''))}
          onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); run(); } }}
          className={`${inputClassName} w-20! flex-none text-center`}
          disabled={disabled}
          inputMode="numeric"
          autoComplete="off"
        />
        <button
          type="button"
          onClick={run}
          disabled={disabled || busy || !value.trim()}
          title="אתר את הכתובת על המפה"
          className="flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-lg text-sm text-blue-600 hover:bg-blue-50 disabled:opacity-40 disabled:hover:bg-transparent whitespace-nowrap"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <MapPin size={14} />}
          {busy ? 'מאתר...' : 'אתר'}
        </button>
      </div>

      {open && official && (
        <div ref={panelRef} dir="rtl"
          style={{ position: 'fixed', left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, zIndex: 10000, maxHeight: PANEL_MAX }}
          className="bg-white border border-slate-200 rounded-lg shadow-xl overflow-y-auto py-1">
          {matches.map((s, i) => (
            <button key={s} type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => choose(s)}
              onMouseEnter={() => setHi(i)}
              className={`w-full text-right px-3 py-1.5 text-sm ${i === hi ? 'bg-blue-50 text-[#1B3A6B]' : 'text-slate-700'} ${s === street ? 'font-semibold' : ''}`}>
              {s}
            </button>
          ))}
          {matches.length === 0 && <p className="px-3 py-2 text-xs text-slate-400">אין רחוב כזה ברשימה הרשמית של היישוב</p>}
        </div>
      )}

      {!isOfficial && (
        <p className="mt-1 text-xs text-amber-600 flex items-center gap-1">
          <AlertTriangle size={12} /> הרחוב לא נמצא ברשימת הרחובות הרשמית של היישוב — בחרו רחוב מהרשימה
        </p>
      )}

      {error && <p className="mt-1 text-xs text-amber-600">{error}</p>}

      {results && results.length === 1 && (
        <p className={`mt-1 text-xs ${approx ? 'text-amber-600' : 'text-emerald-600'}`}>
          נמצא: {results[0].label}
          {approx && ' — מיקום ברמת הרחוב בלבד, לא בית מספר ' + num.trim() + '. לדיוק לחצו "בחר במפה" וסמנו את הבניין.'}
        </p>
      )}

      {results && results.length > 1 && (
        <div className="mt-1.5 border border-slate-200 rounded-lg overflow-hidden">
          <p className="px-3 py-1.5 text-xs text-slate-500 bg-slate-50">נמצאו כמה תוצאות — בחר את הנכונה:</p>
          {results.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => { onPick(r); setResults([r]); setApprox(!!num.trim() && !isHouseLevel(r)); }}
              className="w-full text-right px-3 py-2 text-xs text-slate-700 hover:bg-blue-50 border-t border-slate-100"
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
