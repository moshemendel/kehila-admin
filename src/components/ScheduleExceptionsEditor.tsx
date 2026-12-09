import { useMemo, useState } from 'react';
import { Plus, X } from 'lucide-react';
import Modal from './Modal';
import { nanoid } from '../utils/nanoid';
import type { PrayerKind, PrayerTimeSlot, ScheduleException, WeeklySchedule } from '../types';

const PRAYERS: { key: PrayerKind; label: string }[] = [
  { key: 'shacharit', label: 'שחרית' },
  { key: 'mincha', label: 'מנחה' },
  { key: 'maariv', label: 'ערבית' },
];
const PRAYER_LABEL: Record<PrayerKind, string> = { shacharit: 'שחרית', mincha: 'מנחה', maariv: 'ערבית' };

/** Stable identity of a slot's rule — slots have no ids. Same function as the app's slotKeyOf. */
export function slotKeyOf(slot: PrayerTimeSlot): string {
  return slot.anchor ? `${slot.anchor}|${slot.offsetMin ?? 0}|${slot.proportional ? 'p' : ''}` : slot.time;
}

const todayKey = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const shortDate = (k: string) => { const [, m, d] = k.split('-'); return `${Number(d)}.${Number(m)}`; };
const rangeLabel = (e: ScheduleException) =>
  e.to && e.to !== e.from ? `${shortDate(e.from)} – ${shortDate(e.to)}` : shortDate(e.from);

const inp = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-white';
const lbl = 'block text-xs font-semibold text-slate-600 mb-1.5';

interface Props {
  value: ScheduleException[];
  onChange: (next: ScheduleException[]) => void;
  weekly: WeeklySchedule;
  /** The page's own slot label ("שקיעה -20׳"), so both screens name a minyan alike. */
  slotLabel: (s: PrayerTimeSlot) => string;
}

export default function ScheduleExceptionsEditor({ value, onChange, weekly, slotLabel }: Props) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);   // `${prayer}#${slotKey}`
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');

  const today = todayKey();
  // Past cancellations are inert; hide them instead of making the gabbai tidy up.
  const upcoming = useMemo(
    () => value.filter(e => (e.to || e.from) >= today).sort((a, b) => a.from.localeCompare(b.from)),
    [value, today],
  );

  const options = useMemo(() => PRAYERS.map(p => {
    const seen = new Map<string, { id: string; key: string; label: string }>();
    for (const slot of weekly[p.key] ?? []) {
      const key = slotKeyOf(slot);
      if (!key) continue;
      const id = `${p.key}#${key}`;
      if (!seen.has(id)) seen.set(id, { id, key, label: slotLabel(slot) });
    }
    return { ...p, items: Array.from(seen.values()) };
  }), [weekly, slotLabel]);

  const reset = () => { setPicked([]); setFrom(''); setTo(''); setReason(''); };
  const toggle = (id: string) => setPicked(c => (c.includes(id) ? c.filter(x => x !== id) : [...c, id]));
  const valid = picked.length > 0 && !!from && (!to || to >= from);

  const save = () => {
    if (!valid) return;
    const created: ScheduleException[] = picked.map(id => {
      const [kind, ...rest] = id.split('#');
      const key = rest.join('#');
      const item = options.find(o => o.key === kind)?.items.find(i => i.key === key);
      return {
        id: nanoid(10), from, ...(to && to !== from ? { to } : {}),
        prayer: kind as PrayerKind, slotKey: key, label: item?.label,
        ...(reason.trim() ? { reason: reason.trim() } : {}),
      };
    });
    // Drop long-expired entries on the way so the list never grows forever.
    onChange([...value.filter(e => (e.to || e.from) >= today), ...created]);
    setOpen(false);
    reset();
  };

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
        <span className="font-bold text-sm">ביטולים חד-פעמיים</span>
        <button onClick={() => setOpen(true)} className="flex items-center gap-1 text-xs font-medium text-[#1B3A6B] hover:underline">
          <Plus size={13} /> בטל מניין
        </button>
      </div>
      <p className="text-xs text-slate-400 mb-3">מניין שלא יתקיים בתאריכים מסוימים (טיול, חופשה…). הלוח הקבוע נשאר, והביטול פג מעצמו.</p>
      {upcoming.length === 0 && <p className="text-xs text-slate-400 italic">אין ביטולים קרובים</p>}
      <div className="flex flex-col gap-2">
        {upcoming.map(e => (
          <div key={e.id} className="flex items-center justify-between bg-slate-50 rounded-lg px-3 py-2">
            <div>
              <span className="text-sm font-semibold">
                {PRAYER_LABEL[e.prayer]}{e.label ? ` ${e.label}` : e.time ? ` ${e.time}` : ' (הכול)'} · {rangeLabel(e)}
              </span>
              {e.reason && <span className="text-xs text-slate-500 mr-2">· {e.reason}</span>}
            </div>
            <button onClick={() => onChange(value.filter(x => x.id !== e.id))} title="החזר את המניין"
              className="p-1 rounded hover:bg-red-50 text-red-500 opacity-60 hover:opacity-100"><X size={14} /></button>
          </div>
        ))}
      </div>

      <Modal open={open} title="ביטול מניין" onClose={() => { setOpen(false); reset(); }} size="md">
        <div className="p-6 flex flex-col gap-4 overflow-y-auto">
          <div>
            <label className={lbl}>אילו מניינים (אפשר כמה)</label>
            {options.every(o => o.items.length === 0) && <p className="text-xs text-slate-400">אין מניינים קבועים בלוח</p>}
            {options.filter(o => o.items.length > 0).map(o => (
              <div key={o.key} className="mb-2">
                <div className="text-xs font-bold text-[#1B3A6B] mb-1">{o.label}</div>
                <div className="flex flex-wrap gap-2">
                  {o.items.map(it => (
                    <button key={it.id} type="button" onClick={() => toggle(it.id)}
                      className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${picked.includes(it.id)
                        ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-700 border-slate-200 hover:border-slate-400'}`}>
                      {it.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className={lbl}>מתאריך</label>
              <input type="date" value={from} min={today} onChange={e => { setFrom(e.target.value); if (!to) setTo(''); }} className={inp} />
            </div>
            <div>
              <label className={lbl}>עד תאריך (ריק = יום אחד)</label>
              <input type="date" value={to} min={from || today} onChange={e => setTo(e.target.value)} className={inp} />
            </div>
          </div>
          <div>
            <label className={lbl}>סיבה (תוצג למתפללים)</label>
            <input value={reason} maxLength={60} onChange={e => setReason(e.target.value)} className={inp} placeholder="למשל: טיול בית הכנסת" />
          </div>
          <button onClick={save} disabled={!valid}
            className="px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a] disabled:opacity-40">
            בטל
          </button>
        </div>
      </Modal>
    </div>
  );
}
