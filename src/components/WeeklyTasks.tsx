import { useEffect, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { parashaLabel, shabbatOf, toDateKey } from '../utils/community';

/** What a gabbai does in a week, in the order it comes. The gabbai can add his own and hide these. */
const STANDARD = [
  { id: 'times', label: 'לוודא שזמני התפילות והשיעורים לשבת מעודכנים במסך' },
  { id: 'aliyot', label: 'לחלק עליות ולהכין את רשימת הקוראים והמפטיר' },
  { id: 'kiddush', label: 'לסדר קידוש: כיבוד, שתייה וקניות' },
  { id: 'board', label: 'לעדכן שמחות והקדשות של השבת' },
  { id: 'screen', label: 'לבדוק שהמסך בבית הכנסת מוצג ומתעדכן' },
  { id: 'after', label: 'לרשום את העליות והנדרים מהשבת' },
];

interface Saved { custom: { id: string; label: string }[]; hidden: string[]; done: Record<string, string[]> }
const EMPTY: Saved = { custom: [], hidden: [], done: {} };

/** Kept on this computer: a private list, not shared with the community. */
function load(key: string): Saved {
  try { return { ...EMPTY, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return EMPTY; }
}

export default function WeeklyTasks({ synId, pendingJoin, reported, open, onGo }: {
  synId: string; pendingJoin: number; reported: number; open: number;
  onGo: (section: 'members' | 'charges') => void;
}) {
  const storeKey = `kehila.tasks.${synId}`;
  const week = shabbatOf(toDateKey(new Date()));
  const [saved, setSaved] = useState<Saved>(() => load(storeKey));
  const [text, setText] = useState('');
  useEffect(() => { try { localStorage.setItem(storeKey, JSON.stringify(saved)); } catch { /* storage is full or off */ } }, [saved, storeKey]);

  const done = new Set(saved.done[week] ?? []);
  const toggle = (id: string) => setSaved((s) => {
    const now = new Set(s.done[week] ?? []);
    if (now.has(id)) now.delete(id); else now.add(id);
    // Only this week is kept; the others were last week's.
    return { ...s, done: { [week]: [...now] } };
  });
  const tasks = [...STANDARD.filter((t) => !saved.hidden.includes(t.id)), ...saved.custom];
  const left = tasks.filter((t) => !done.has(t.id)).length;

  const waiting = [
    pendingJoin > 0 && { text: `${pendingJoin} בקשות הצטרפות ממתינות לאישור`, go: 'members' as const },
    reported > 0 && { text: `${reported} תשלומים שדווחו וממתינים לאישור`, go: 'charges' as const },
    open > 0 && { text: `${open} חיובים פתוחים`, go: 'charges' as const },
  ].filter(Boolean) as { text: string; go: 'members' | 'charges' }[];

  return (
    <div className="space-y-4 max-w-2xl">
      <div>
        <h2 className="text-base font-bold text-slate-800">לקראת שבת {parashaLabel(week)}</h2>
        <p className="text-xs text-slate-500">{left === 0 ? 'הכל מסומן. שבת שלום.' : `נשארו ${left} משימות. הרשימה נשמרת במחשב הזה ומתאפסת בכל שבוע.`}</p>
      </div>

      {waiting.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 space-y-2" aria-label="דורש טיפול">
          <h3 className="text-sm font-semibold text-amber-900">מחכה לטיפול</h3>
          {waiting.map((w) => (
            <div key={w.text} className="flex items-center gap-3 text-sm text-amber-900">
              <span className="flex-1">{w.text}</span>
              <button type="button" className="text-xs font-semibold text-[#1B3A6B] hover:underline" onClick={() => onGo(w.go)}>לטיפול</button>
            </div>
          ))}
        </div>
      )}

      <ul className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100">
        {tasks.map((t) => {
          const on = done.has(t.id);
          const custom = saved.custom.some((c) => c.id === t.id);
          return (
            <li key={t.id} className="flex items-center gap-3 px-4 py-3">
              <button type="button" role="checkbox" aria-checked={on} aria-label={t.label} onClick={() => toggle(t.id)}
                className={`size-6 shrink-0 rounded-md border-2 flex items-center justify-center ${on ? 'bg-[#1B3A6B] border-[#1B3A6B] text-white' : 'border-slate-300 hover:border-slate-400'}`}>
                {on && <Check size={14} />}
              </button>
              <span className={`flex-1 text-sm ${on ? 'text-slate-400 line-through' : 'text-slate-800'}`}>{t.label}</span>
              <button type="button" aria-label={`הסרת ${t.label}`} title="הסרה מהרשימה"
                onClick={() => setSaved((s) => (custom
                  ? { ...s, custom: s.custom.filter((c) => c.id !== t.id) }
                  : { ...s, hidden: [...s.hidden, t.id] }))}
                className="text-slate-300 hover:text-red-500"><X size={14} /></button>
            </li>
          );
        })}
        {tasks.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">אין משימות. הוסיפו למטה.</li>}
      </ul>

      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        const label = text.trim().slice(0, 80);
        if (!label) return;
        setSaved((s) => ({ ...s, custom: [...s.custom, { id: `c${Date.now()}`, label }] }));
        setText('');
      }}>
        <input value={text} onChange={(e) => setText(e.target.value)} maxLength={80} aria-label="משימה חדשה" placeholder="משימה משלכם, למשל: להזמין מניין לברית"
          className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg" />
        <button type="submit" disabled={!text.trim()} className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#1B3A6B] text-white disabled:opacity-40 inline-flex items-center gap-1"><Plus size={14} /> הוספה</button>
      </form>
      {saved.hidden.length > 0 && (
        <button type="button" className="text-xs text-slate-500 hover:underline" onClick={() => setSaved((s) => ({ ...s, hidden: [] }))}>להחזיר את המשימות שהוסרו</button>
      )}
    </div>
  );
}
