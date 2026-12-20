import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Pencil, Trash2 } from 'lucide-react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import { db } from '../firebase';
import { appConfirm, appError } from '../utils/dialogs';
import { inp, lbl } from './formStyles';
import DeathDatePicker, { type DeathDate } from '../booklet/DeathDatePicker';
import WallPlace, { dateKey, shortDate, type WallSub } from './WallPlace';

/** synagogues/{id}/memorials — the names the shul's screen announces on their yahrzeit. */
interface Memorial extends DeathDate {
  id: string;
  name: string;
  /** m: שנתו, f: שנתה. Older entries have none. */
  gender?: 'm' | 'f';
  /** A large frame on the screen's wall of names. */
  wallBig?: boolean;
  wallText?: string;
}

const EMPTY: DeathDate = { date: '', afterSunset: false };
const formatter = new HebrewDateFormatter();
formatter.setHebrewFormat(true);

/** The Hebrew date of death: a day later than the civil one after sunset. */
function hebrewDate({ date, afterSunset }: DeathDate): string {
  const [y, m, d] = date.split('-').map(Number);
  return formatter.format(new JewishDate(new Date(y, m - 1, d + (afterSunset ? 1 : 0), 12)));
}

const DAY = 86400000;
/** A stored name is "name בן/בת parent": the screen sets the parent on a line of its own. */
const SON = /^(.+?)\s+ב[ןת]\s+(.+)$/;

/** The next yahrzeit on or after today: its civil date and how many days away it is. */
function nextYahrzeit({ date, afterSunset }: DeathDate): { when: Date; days: number } | null {
  if (!date) return null;
  const [y, m, d] = date.split('-').map(Number);
  const death = new JewishDate(new Date(y, m - 1, d + (afterSunset ? 1 : 0), 12));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const year = new JewishDate(today).getJewishYear();
  for (const hy of [year, year + 1]) {
    let month = death.getJewishMonth();
    // The second Adar of a leap year is the plain Adar in the others.
    if (month === 13 && !new JewishDate(hy, 7, 1).isJewishLeapYear()) month = 12;
    const day = Math.min(death.getJewishDayOfMonth(), new JewishDate(hy, month, 1).getDaysInJewishMonth());
    const at = new JewishDate(hy, month, day);
    const when = new Date(at.getGregorianYear(), at.getGregorianMonth(), at.getGregorianDayOfMonth(), 12);
    if (+when >= +today) return { when, days: Math.round((+when - +today) / DAY) };
  }
  return null;
}

const inDays = (n: number) => (n === 0 ? 'היום' : n === 1 ? 'מחר' : `בעוד ${n} ימים`);

export default function MemorialsCard({ synagogueId }: { synagogueId: string }) {
  const [list, setList] = useState<Memorial[]>([]);
  const [failed, setFailed] = useState(false);
  const [subs, setSubs] = useState<Record<string, WallSub>>({});
  const [paying, setPaying] = useState<string | null>(null);

  useEffect(() => onSnapshot(
    collection(db, 'synagogues', synagogueId, 'wallSubs'),
    (s) => setSubs(Object.fromEntries(s.docs.map((d) => [d.id, d.data() as WallSub]))),
    () => setSubs({}),
  ), [synagogueId]);
  const [name, setName] = useState('');
  const [parent, setParent] = useState('');
  const [death, setDeath] = useState<DeathDate>(EMPTY);
  const [gender, setGender] = useState<'m' | 'f'>('m');
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [saved, setSaved] = useState('');
  // The picker keeps its own selection, so it is remounted to reset it.
  const [formKey, setFormKey] = useState(0);

  useEffect(() => onSnapshot(
    collection(db, 'synagogues', synagogueId, 'memorials'),
    (s) => {
      setList(s.docs.map((d) => ({ ...d.data(), id: d.id }) as Memorial)
        .sort((a, b) => a.name.localeCompare(b.name, 'he')));
      setFailed(false);
    },
    () => setFailed(true),
  ), [synagogueId]);

  const reset = (next?: Memorial) => {
    setEditId(next?.id ?? null);
    const split = next?.name.match(SON);
    setName(split ? split[1] : next?.name ?? '');
    setParent(split ? split[2] : '');
    setGender(next?.gender ?? 'm');
    setDeath(next ? { date: next.date, afterSunset: next.afterSunset } : EMPTY);
    setFormKey((k) => k + 1);
  };

  async function save() {
    setSaving(true);
    const full = [name.trim(), parent.trim() && `${gender === 'f' ? 'בת' : 'בן'} ${parent.trim()}`].filter(Boolean).join(' ');
    const data = { name: full, gender, date: death.date, afterSunset: death.afterSunset, updatedAt: serverTimestamp() };
    try {
      const all = collection(db, 'synagogues', synagogueId, 'memorials');
      if (editId) await updateDoc(doc(all, editId), data);
      else await addDoc(all, data);
      setSaved(`נשמר: ${full}`);
      reset();
    } catch (e) {
      appError(e, 'השמירה נכשלה');
    } finally {
      setSaving(false);
    }
  }

  async function remove(m: Memorial) {
    if (!(await appConfirm(`למחוק את האזכרה של ${m.name}?`))) return;
    try {
      await deleteDoc(doc(db, 'synagogues', synagogueId, 'memorials', m.id));
      if (subs[m.id]) await deleteDoc(doc(db, 'synagogues', synagogueId, 'wallSubs', m.id));
      if (editId === m.id) reset();
    } catch (e) {
      appError(e, 'המחיקה נכשלה');
    }
  }

  const ready = !!name.trim() && !!death.date;
  const today = dateKey(new Date());
  const active = Object.values(subs).filter((s) => s.until >= today);

  const shown = list
    .map((m) => ({ m, next: nextYahrzeit(m) }))
    .filter(({ m }) => !search.trim() || m.name.includes(search.trim()))
    .sort((a, b) => (a.next?.days ?? 1e9) - (b.next?.days ?? 1e9));

  return (
    <div className="max-w-2xl">
      <form className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-5"
        onSubmit={(e) => { e.preventDefault(); if (ready && !saving) void save(); }}>
        <div>
          <h2 className="text-base font-bold text-slate-800">{editId ? 'עריכת אזכרה' : 'הוספת אזכרה'}</h2>
          <p className="text-sm text-slate-500 mt-0.5">השם מוצג במסך בית הכנסת בשבוע שלפני יום האזכרה.</p>
        </div>

        <fieldset>
          <legend className={lbl}>הנפטר/ת</legend>
          <div className="grid grid-cols-2 gap-1 bg-slate-100 rounded-xl p-1">
            {([['m', 'איש'], ['f', 'אישה']] as const).map(([key, text]) => (
              <button key={key} type="button" aria-pressed={gender === key} onClick={() => setGender(key)}
                className={`min-h-10 rounded-lg text-sm font-bold transition-colors focus-visible:outline-2 focus-visible:outline-[#1B3A6B] ${gender === key ? 'bg-white text-[#1B3A6B] shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                {text}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className={lbl} htmlFor="memorial-name">{gender === 'f' ? 'שם הנפטרת' : 'שם הנפטר'}</label>
            <input id="memorial-name" className={`${inp} !py-2.5`} value={name} maxLength={40} autoComplete="off"
              placeholder={gender === 'f' ? 'לדוגמה: רחל לוי' : 'לדוגמה: משה סעדון'} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className={lbl} htmlFor="memorial-parent">{gender === 'f' ? 'בת של' : 'בן של'} <span className="font-normal text-slate-400">(שם האב או האם, לא חובה)</span></label>
            <input id="memorial-parent" className={`${inp} !py-2.5`} value={parent} maxLength={35} autoComplete="off"
              placeholder="לדוגמה: מרים" onChange={(e) => setParent(e.target.value)} />
          </div>
        </div>

        <div className="border-t border-slate-100 pt-5">
          <DeathDatePicker key={formKey} value={death} onChange={setDeath} />
        </div>

        <div className="rounded-xl bg-slate-50 border border-slate-100 p-4" aria-label="כך זה יופיע במסך">
          <p className="text-xs font-semibold text-slate-500 mb-2">כך יופיע במסך</p>
          <div className="mx-auto max-w-xs text-center rounded-2xl px-4 py-3 border-4 border-double text-[#1b3a6b]"
            style={{ borderColor: '#b78b3c', background: 'radial-gradient(ellipse at center, #fffaf0 0%, #f6e8c8 75%, #ead4a3 100%)' }}>
            <div className="text-xs font-bold">השבוע פקידת {gender === 'f' ? 'שנתה' : 'שנתו'}</div>
            <div className="text-xl font-extrabold text-[#14275a] leading-tight my-0.5">{name.trim() || (gender === 'f' ? 'שם הנפטרת' : 'שם הנפטר')}</div>
            {parent.trim() && <div className="text-sm font-semibold text-[#3a4a78]">{gender === 'f' ? 'בת' : 'בן'} {parent.trim()}</div>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" disabled={saving || !ready}
            className="px-5 min-h-10 bg-[#1B3A6B] text-white rounded-lg text-sm font-semibold disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1B3A6B]">
            {saving ? 'שומר...' : editId ? 'שמירה' : 'הוספה'}
          </button>
          {editId && (
            <button type="button" onClick={() => reset()}
              className="px-4 min-h-10 border border-slate-200 rounded-lg text-sm text-slate-600 hover:bg-slate-50">ביטול</button>
          )}
          {!ready && !saving && (
            <span className="text-xs text-slate-500">חסר: {[!name.trim() && 'שם', !death.date && 'תאריך פטירה'].filter(Boolean).join(' ו')}</span>
          )}
        </div>
      </form>

      {saved && <p role="status" className="text-xs text-emerald-700 mt-3">{saved} ✓</p>}
      {failed && <p className="text-sm text-red-500 mt-4">טעינת האזכרות נכשלה</p>}
      {!failed && !list.length && <p className="text-sm text-slate-500 mt-4">עדיין לא נוספו אזכרות. הוסיפו את הראשונה למעלה, והיא תופיע במסך בשבוע שלפני יום האזכרה.</p>}
      {list.length > 0 && (
        <div className="flex items-center gap-3 mt-4">
          <h3 className="text-sm font-semibold text-slate-700">{list.length} אזכרות, לפי התאריך הקרוב</h3>
          {list.length > 6 && (
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="חיפוש לפי שם" aria-label="חיפוש אזכרה"
              className="mr-auto border border-slate-200 rounded-lg px-3 py-1.5 text-xs w-44" />
          )}
        </div>
      )}
      {!!Object.keys(subs).length && (
        <p className="text-xs text-slate-500 mt-1">בלוח השמות: {active.length} שמות, {(active.reduce((sum, s) => sum + s.monthlyAgorot, 0) / 100).toLocaleString('he-IL')} ₪ בחודש</p>
      )}
      <div className="flex flex-col gap-2 mt-2">
        {shown.map(({ m, next }) => (
          <div key={m.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-4">
          <div className="flex items-center justify-between">
            <div>
              <div className="font-semibold text-slate-800">{m.name}</div>
              <div className="text-xs text-slate-500">
                {m.gender === 'f' ? 'שנתה' : m.gender === 'm' ? 'שנתו' : 'יום הפטירה'}: {hebrewDate(m)}
                {next && ` · האזכרה הקרובה ${next.when.toLocaleDateString('he-IL', { weekday: 'long', day: 'numeric', month: 'numeric' })}`}
              </div>
            </div>
            {next && (
              <span className={`text-[11px] rounded-full px-2.5 py-0.5 mr-auto ml-3 whitespace-nowrap ${next.days <= 6 ? 'bg-emerald-100 text-emerald-800 font-semibold' : 'bg-slate-100 text-slate-500'}`}
                title={next.days <= 6 ? 'מוצגת עכשיו במסך' : 'תוצג במסך בשבוע שלפני'}>{inDays(next.days)}</span>
            )}
            <div className="flex gap-1">
              <button type="button" aria-label={`עריכת ${m.name}`} onClick={() => reset(m)}
                className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
              <button type="button" aria-label={`מחיקת ${m.name}`} onClick={() => remove(m)}
                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
            </div>
          </div>
          {paying === m.id ? (
            <WallPlace synagogueId={synagogueId} memorialId={m.id} sub={subs[m.id]} big={m.wallBig} text={m.wallText} onDone={() => setPaying(null)} />
          ) : (
            <button type="button" onClick={() => setPaying(m.id)}
              className={`mt-2 text-xs font-semibold hover:underline ${!subs[m.id] ? 'text-[#1B3A6B]' : subs[m.id].until >= today ? 'text-emerald-700' : 'text-amber-700'}`}>
              {!subs[m.id] ? '+ הוספה ללוח השמות'
                : `${subs[m.id].until >= today ? 'בלוח עד' : 'התוקף בלוח פג ב־'} ${shortDate(subs[m.id].until)} · ${subs[m.id].payer}${m.wallBig ? ' · מסגרת גדולה' : ''}`}
            </button>
          )}
          </div>
        ))}
      </div>
    </div>
  );
}
