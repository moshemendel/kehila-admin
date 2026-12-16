import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, onSnapshot, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Pencil, Trash2 } from 'lucide-react';
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import { db } from '../firebase';
import { appConfirm, appError } from '../utils/dialogs';
import DeathDatePicker, { type DeathDate } from '../booklet/DeathDatePicker';

/** synagogues/{id}/memorials — the names the shul's screen announces on their yahrzeit. */
interface Memorial extends DeathDate {
  id: string;
  name: string;
}

const EMPTY: DeathDate = { date: '', afterSunset: false };
const formatter = new HebrewDateFormatter();
formatter.setHebrewFormat(true);

/** The Hebrew date of death: a day later than the civil one after sunset. */
function hebrewDate({ date, afterSunset }: DeathDate): string {
  const [y, m, d] = date.split('-').map(Number);
  return formatter.format(new JewishDate(new Date(y, m - 1, d + (afterSunset ? 1 : 0), 12)));
}

export default function MemorialsCard({ synagogueId }: { synagogueId: string }) {
  const [list, setList] = useState<Memorial[]>([]);
  const [failed, setFailed] = useState(false);
  const [name, setName] = useState('');
  const [death, setDeath] = useState<DeathDate>(EMPTY);
  const [editId, setEditId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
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
    setName(next?.name ?? '');
    setDeath(next ? { date: next.date, afterSunset: next.afterSunset } : EMPTY);
    setFormKey((k) => k + 1);
  };

  async function save() {
    setSaving(true);
    const data = { name: name.trim(), date: death.date, afterSunset: death.afterSunset, updatedAt: serverTimestamp() };
    try {
      const all = collection(db, 'synagogues', synagogueId, 'memorials');
      if (editId) await updateDoc(doc(all, editId), data);
      else await addDoc(all, data);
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
      if (editId === m.id) reset();
    } catch (e) {
      appError(e, 'המחיקה נכשלה');
    }
  }

  return (
    <div className="max-w-2xl">
      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">
        <h2 className="text-sm font-semibold text-slate-700 mb-1">{editId ? 'עריכת אזכרה' : 'הוספת אזכרה'}</h2>
        <p className="text-xs text-slate-500 mb-3">
          השם מוצג במסך בית הכנסת בשבוע שלפני יום האזכרה. הרשימה פתוחה לקריאה לכל, כמו לוח על הקיר.
        </p>
        <label className="block text-xs font-semibold text-slate-600 mb-1.5" htmlFor="memorial-name">שם הנפטר/ת</label>
        <input id="memorial-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
          placeholder="משה בן אברהם ז״ל"
          className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg mb-3" />
        <DeathDatePicker key={formKey} value={death} onChange={setDeath} />
        <div className="flex gap-2 mt-4">
          <button type="button" onClick={save} disabled={saving || !name.trim() || !death.date}
            className="px-4 py-2 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold disabled:opacity-40">
            {editId ? 'שמירה' : 'הוספה'}
          </button>
          {editId && (
            <button type="button" onClick={() => reset()}
              className="px-4 py-2 border border-slate-200 rounded-lg text-xs text-slate-600">ביטול</button>
          )}
        </div>
      </div>

      {failed && <p className="text-sm text-red-500 mt-4">טעינת האזכרות נכשלה</p>}
      {!failed && !list.length && <p className="text-sm text-slate-400 mt-4">עדיין לא נוספו אזכרות</p>}
      <div className="flex flex-col gap-2 mt-4">
        {list.map((m) => (
          <div key={m.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 flex items-center justify-between">
            <div>
              <div className="font-semibold text-slate-800">{m.name}</div>
              <div className="text-xs text-slate-400">{hebrewDate(m)}</div>
            </div>
            <div className="flex gap-1">
              <button type="button" aria-label={`עריכת ${m.name}`} onClick={() => reset(m)}
                className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
              <button type="button" aria-label={`מחיקת ${m.name}`} onClick={() => remove(m)}
                className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
