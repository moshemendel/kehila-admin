import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';

/** The civil (daytime) date as yyyy-mm-dd, or empty, and whether the death was
 *  after sunset — the Hebrew day is then the one after the civil date. */
export interface DeathDate { date: string; afterSunset: boolean }

type Calendar = 'hebrew' | 'civil';
type Parts = { y: number; m: number; d: number };
const EMPTY: Parts = { y: 0, m: 0, d: 0 };
const YEARS = 121;

const formatter = new HebrewDateFormatter();
formatter.setHebrewFormat(true);
const CIVIL_MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(2000, i, 1).toLocaleDateString('he-IL', { month: 'long' }));

const noon = (iso: string, addDays = 0) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d + addDays, 12);
};
const toIso = (d: Date) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

const isLeap = (year: number) => new JewishDate(year, 7, 1).isJewishLeapYear();
const monthLength = (year: number, month: number) => new JewishDate(year, month, 1).getDaysInJewishMonth();
/** Tishrei to Elul; months are numbered from Nisan, and 13 is the second Adar. */
const hebrewMonths = (year: number) =>
  [7, 8, 9, 10, 11, 12, ...(year && isLeap(year) ? [13] : []), 1, 2, 3, 4, 5, 6];

/** What the three lists show for a stored date. */
function partsOf(value: DeathDate, calendar: Calendar): Parts {
  if (!value.date) return EMPTY;
  if (calendar === 'civil') {
    const d = noon(value.date);
    return { y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() };
  }
  const j = new JewishDate(noon(value.date, value.afterSunset ? 1 : 0));
  return { y: j.getJewishYear(), m: j.getJewishMonth(), d: j.getJewishDayOfMonth() };
}

const lengthOf = (p: Parts, calendar: Calendar) => {
  if (calendar === 'civil') return p.m ? new Date(p.y || 2000, p.m, 0).getDate() : 31;
  return p.m && p.y ? monthLength(p.y, p.m) : 30;
};

function Select({ label, value, onChange, options }: {
  label: string; value: number; onChange: (n: number) => void; options: [number, string][];
}) {
  return (
    <div className="relative">
      <span className="block text-xs font-semibold text-slate-600 mb-1.5" aria-hidden="true">{label}</span>
      <select aria-label={label} value={value || ''} onChange={(e) => onChange(Number(e.target.value))}
        className={`w-full appearance-none border border-slate-200 rounded-xl pr-3 pl-7 py-2.5 text-sm bg-white cursor-pointer hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30 ${value ? 'text-slate-800' : 'text-slate-400'}`}>
        <option value="" disabled>בחירה</option>
        {options.map(([v, text]) => <option key={v} value={v} className="text-slate-800">{text}</option>)}
      </select>
      <ChevronDown size={14} className="absolute left-2 bottom-3 text-slate-400 pointer-events-none" />
    </div>
  );
}

export default function DeathDatePicker({ value, onChange, label = 'תאריך פטירה', sunset = true, ahead = 0 }: {
  value: DeathDate; onChange: (v: DeathDate) => void;
  label?: string;
  /** Ask whether it was after sunset; off for a date that is only announced. */
  sunset?: boolean;
  /** Years after the current one the lists reach. */
  ahead?: number;
}) {
  const [calendar, setCalendar] = useState<Calendar>('hebrew');
  const [parts, setParts] = useState<Parts>(() => partsOf(value, 'hebrew'));

  const emit = (p: Parts, cal: Calendar, afterSunset: boolean) => {
    if (!p.y || !p.m || !p.d) { onChange({ date: '', afterSunset }); return; }
    if (cal === 'civil') { onChange({ date: toIso(new Date(p.y, p.m - 1, p.d, 12)), afterSunset }); return; }
    const j = new JewishDate(p.y, p.m, p.d);
    // The stored date is the civil daytime one: a night earlier after sunset.
    const civil = new Date(j.getGregorianYear(), j.getGregorianMonth(), j.getGregorianDayOfMonth() - (afterSunset ? 1 : 0), 12);
    onChange({ date: toIso(civil), afterSunset });
  };

  const pick = (change: Partial<Parts>) => {
    const p = { ...parts, ...change };
    // A leap year's second Adar does not exist in a plain one.
    if (calendar === 'hebrew' && p.m === 13 && p.y && !isLeap(p.y)) p.m = 12;
    if (p.d) p.d = Math.min(p.d, lengthOf(p, calendar));
    setParts(p);
    emit(p, calendar, calendar === 'hebrew' ? false : value.afterSunset);
  };

  const switchTo = (next: Calendar) => {
    if (next === calendar) return;
    setCalendar(next);
    setParts(partsOf(value, next));
  };

  const toggleSunset = (afterSunset: boolean) => {
    // The date that was typed stays; the other calendar's moves.
    if (value.date) emit(parts, calendar, afterSunset);
    else onChange({ date: '', afterSunset });
  };

  const now = (calendar === 'civil' ? new Date().getFullYear() : new JewishDate(new Date()).getJewishYear()) + ahead;
  const years = Array.from({ length: YEARS }, (_, i): [number, string] =>
    [now - i, calendar === 'civil' ? String(now - i) : formatter.formatHebrewNumber(now - i)]);
  const months: [number, string][] = calendar === 'civil'
    ? CIVIL_MONTHS.map((name, i) => [i + 1, name])
    : hebrewMonths(parts.y).map((m) => [m, formatter.formatMonth(new JewishDate(parts.y || 5785, m, 1))]);
  const days = Array.from({ length: lengthOf(parts, calendar) }, (_, i): [number, string] =>
    [i + 1, calendar === 'civil' ? String(i + 1) : formatter.formatHebrewNumber(i + 1)]);

  const other = !value.date ? null : calendar === 'hebrew'
    ? noon(value.date).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' })
    : formatter.format(new JewishDate(noon(value.date, value.afterSunset ? 1 : 0)));

  return (
    <div className="pt-1">
      <div className="flex items-center justify-between mb-2">
        <span className="text-sm font-semibold text-slate-800">{label}</span>
        <div className="flex bg-slate-100 rounded-xl p-1">
          {([['hebrew', 'עברי'], ['civil', 'לועזי']] as const).map(([key, text]) => (
            <button key={key} type="button" aria-pressed={calendar === key} onClick={() => switchTo(key)}
              className={`px-4 min-h-8 rounded-lg text-xs font-bold ${calendar === key ? 'bg-white text-[#1B3A6B] shadow-sm' : 'text-slate-500'}`}>
              {text}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-[1fr_1.4fr_1.2fr] gap-2">
        <Select label="יום" value={parts.d} onChange={(d) => pick({ d })} options={days} />
        <Select label="חודש" value={parts.m} onChange={(m) => pick({ m })} options={months} />
        <Select label="שנה" value={parts.y} onChange={(y) => pick({ y })} options={years} />
      </div>
      {other && <p className="text-xs text-slate-500 mt-1.5">{calendar === 'hebrew' ? 'בלוח הלועזי' : 'בלוח העברי'}: {other}</p>}
      {/* A Hebrew date typed in is the Hebrew day itself: sunset only matters for a civil one. */}
      {sunset && calendar === 'civil' && (
        <label className="flex items-center gap-2 text-sm text-slate-600 mt-2">
          <input type="checkbox" className="accent-[#1B3A6B]" checked={value.afterSunset} onChange={(e) => toggleSunset(e.target.checked)} />
          הפטירה אחרי השקיעה
        </label>
      )}
    </div>
  );
}
