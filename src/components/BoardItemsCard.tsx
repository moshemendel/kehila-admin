import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Pencil, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import { appConfirm, appError } from '../utils/dialogs';
import { inp, lbl } from './formStyles';

/** synagogues/{id}/boardItems — celebrations and dedications the shul's screen shows. */
type Kind = 'simcha' | 'dedication';
interface Data { kind: Kind; title: string; text: string; by: string; until: string }
interface Item extends Data { id: string }

const KINDS: Record<Kind, { tab: string; add: string; edit: string; titles: string[]; text: string; placeholder: string }> = {
  simcha: {
    tab: 'שמחות', add: 'הוספת שמחה', edit: 'עריכת שמחה',
    titles: ['מזל טוב', 'שבת חתן', 'ברית מילה', 'בר מצווה', 'בת מצווה', 'אירוסין', 'נישואין'],
    text: 'על מה ולמי', placeholder: 'למשפחת כהן להולדת הבן',
  },
  dedication: {
    tab: 'הקדשות', add: 'הוספת הקדשה', edit: 'עריכת הקדשה',
    titles: ['לעילוי נשמת', 'לרפואת', 'להצלחת', 'לזכות', 'להכרת הטוב', 'נתרם על ידי'],
    text: 'שם או נוסח ההקדשה', placeholder: 'משה בן אברהם ז״ל',
  },
};
const empty = (kind: Kind): Data => ({ kind, title: KINDS[kind].titles[0], text: '', by: '', until: '' });
const today = () => new Date().toLocaleDateString('en-CA');
const inDays = (n: number) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA');
const WHILE: [string, number | null][] = [['שבוע', 7], ['שבועיים', 14], ['חודש', 30], ['ללא הגבלה', null]];

export default function BoardItemsCard({ synagogueId }: { synagogueId: string }) {
  const [list, setList] = useState<Item[]>([]);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<Data>(empty('simcha'));
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState('');
  const kind = KINDS[form.kind];

  useEffect(() => onSnapshot(
    collection(db, 'synagogues', synagogueId, 'boardItems'),
    (s) => {
      setList(s.docs.map((d) => ({ ...d.data(), id: d.id }) as Item).sort((a, b) => a.text.localeCompare(b.text, 'he')));
      setFailed(false);
    },
    () => setFailed(true),
  ), [synagogueId]);

  const set = (patch: Partial<Data>) => setForm((f) => ({ ...f, ...patch }));
  const reset = (next: Data, id: string | null = null) => { setForm(next); setEditId(id); };

  async function save() {
    setSaving(true);
    const { title, text, by, until } = form;
    const data = { kind: form.kind, title: title.trim(), text: text.trim(), by: by.trim(), until, updatedAt: serverTimestamp() };
    try {
      const all = collection(db, 'synagogues', synagogueId, 'boardItems');
      if (editId) await updateDoc(doc(all, editId), data);
      else await addDoc(all, data);
      setSaved(`נשמר: ${title.trim()} ${text.trim()}`);
      reset(empty(form.kind));
    } catch (e) {
      appError(e, 'השמירה נכשלה');
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: Item) {
    if (!(await appConfirm(`למחוק את "${item.title} ${item.text}"?`))) return;
    try {
      await deleteDoc(doc(db, 'synagogues', synagogueId, 'boardItems', item.id));
      if (editId === item.id) reset(empty(item.kind));
    } catch (e) {
      appError(e, 'המחיקה נכשלה');
    }
  }

  const shown = list.filter((i) => i.kind === form.kind)
    .sort((a, b) => Number(!!a.until && a.until < today()) - Number(!!b.until && b.until < today()) || a.text.localeCompare(b.text, 'he'));

  return (
    <div className="max-w-2xl space-y-3">
      <div className="flex gap-2">
        {(Object.keys(KINDS) as Kind[]).map((k) => (
          <button key={k} type="button" aria-pressed={form.kind === k} onClick={() => reset(empty(k))}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${form.kind === k ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-600 border-slate-200'}`}>
            {KINDS[k].tab}{list.filter((i) => i.kind === k).length > 0 && ` (${list.filter((i) => i.kind === k).length})`}
          </button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 space-y-3">
        <h2 className="text-sm font-semibold text-slate-700">{editId ? kind.edit : kind.add}</h2>
        <p className="text-xs text-slate-500">מוצג במסך בית הכנסת. הרשימה פתוחה לקריאה לכל, כמו לוח על הקיר.</p>
        <div><label className={lbl} htmlFor="item-title">כותרת</label>
          <input id="item-title" className={inp} maxLength={40} value={form.title} onChange={(e) => set({ title: e.target.value })} />
          <div className="flex flex-wrap gap-1.5 mt-2">
            {kind.titles.map((t) => (
              <button key={t} type="button" aria-pressed={form.title === t} onClick={() => set({ title: t })}
                className={`px-2.5 py-1 rounded-full text-xs border ${form.title === t ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{t}</button>
            ))}
          </div></div>
        <div><label className={lbl} htmlFor="item-text">{kind.text}</label>
          <input id="item-text" className={inp} maxLength={160} placeholder={kind.placeholder} value={form.text} onChange={(e) => set({ text: e.target.value })} /></div>
        {form.kind === 'dedication' && (
          <div><label className={lbl} htmlFor="item-by">מקדיש/ה (לא חובה)</label>
            <input id="item-by" className={inp} maxLength={80} value={form.by} onChange={(e) => set({ by: e.target.value })} /></div>
        )}
        <div><label className={lbl} htmlFor="item-until">להציג עד (ריק: תמיד)</label>
          <div className="flex flex-wrap items-center gap-1.5 mb-2">
            {WHILE.map(([label, days]) => {
              const on = days === null ? !form.until : form.until === inDays(days);
              return (
                <button key={label} type="button" aria-pressed={on} onClick={() => set({ until: days === null ? '' : inDays(days) })}
                  className={`px-2.5 py-1 rounded-full text-xs border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>{label}</button>
              );
            })}
          </div>
          <input id="item-until" type="date" className={inp} value={form.until} onChange={(e) => set({ until: e.target.value })} /></div>
        <div className="flex gap-2">
          <button type="button" onClick={save} disabled={saving || !form.title.trim() || !form.text.trim()}
            className="px-4 py-2 rounded-lg text-sm font-semibold bg-[#1B3A6B] text-white disabled:opacity-40">
            {saving ? 'שומר...' : 'שמירה'}
          </button>
          {editId && <button type="button" onClick={() => reset(empty(form.kind))} className="px-4 py-2 rounded-lg text-sm text-slate-600 border border-slate-200">ביטול</button>}
        </div>
      </div>

      {saved && <p role="status" className="text-xs text-emerald-700">{saved} ✓</p>}
      {failed ? <p className="text-sm text-slate-500">טעינת הרשימה נכשלה.</p> : !shown.length ? (
        <p className="text-sm text-slate-500">עדיין אין כאן {form.kind === 'simcha' ? 'שמחות' : 'הקדשות'}. מה שתוסיפו יופיע במסך בית הכנסת, ואפשר לקבוע עד מתי.</p>
      ) : (
        <ul className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-100">
          {shown.map((i) => (
            <li key={i.id} className={`flex items-center gap-3 px-4 py-2.5 ${i.until && i.until < today() ? 'opacity-50' : ''}`}>
              <div className="ml-auto min-w-0">
                <div className="text-sm text-slate-700">{i.title} {i.text}</div>
                <div className="text-xs text-slate-400">
                  {[i.by && `מקדיש/ה: ${i.by}`, i.until ? (i.until < today() ? 'הסתיים, לא מוצג' : `עד ${i.until.split('-').reverse().join('.')}`) : 'ללא הגבלה'].filter(Boolean).join(' · ')}
                </div>
              </div>
              <button type="button" aria-label="עריכה" onClick={() => reset({ kind: i.kind, title: i.title, text: i.text, by: i.by, until: i.until }, i.id)} className="text-slate-400 hover:text-slate-700"><Pencil size={14} /></button>
              <button type="button" aria-label="מחיקה" onClick={() => remove(i)} className="text-slate-400 hover:text-red-600"><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
