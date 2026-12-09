import { useEffect, useState } from 'react';
import { deleteDoc, doc, getDocs, collection, query, where, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { Hall } from '../types';
import { appConfirm, appError } from '../utils/dialogs';

const inp = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:border-[#1B3A6B]';
const EMPTY = { contactName: '', phone: '', capacity: '', notes: '' };

/**
 * The synagogue's hall for rent, edited from the synagogue's own page. Same
 * record as the אולמות page: one per shul, stored under the synagogue's id.
 */
export default function SynagogueHallSection({ cityId, synagogueId, name, neighborhood }: {
  cityId: string; synagogueId: string; name: string; neighborhood: string;
}) {
  const [state, setState] = useState<'loading' | 'failed' | 'none' | 'adding' | 'saved'>('loading');
  const [form, setForm] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let live = true;
    setState('loading');
    // Queried by city, as the אולמות page does: reading a missing document by id
    // would not tell "no hall" apart from a failure.
    getDocs(query(collection(db, 'halls'), where('cityId', '==', cityId)))
      .then(snap => {
        if (!live) return;
        const hall = snap.docs.find(d => d.id === synagogueId)?.data() as Hall | undefined;
        setForm(hall ? {
          contactName: hall.contactName ?? '', phone: hall.phone ?? '',
          capacity: hall.capacity ? String(hall.capacity) : '', notes: hall.notes ?? '',
        } : EMPTY);
        setState(hall ? 'saved' : 'none');
      })
      .catch(() => { if (live) setState('failed'); });
    return () => { live = false; };
  }, [cityId, synagogueId]);

  const save = async () => {
    setBusy(true);
    try {
      const data = {
        cityId, kind: 'synagogue', synagogueId, name: name.trim(), neighborhood,
        contactName: form.contactName.trim(), phone: form.phone.trim(),
        capacity: Number(form.capacity) || 0, notes: form.notes.trim(),
      };
      await setDoc(doc(db, 'halls', synagogueId), {
        ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== '' && v !== 0)),
        updatedAt: serverTimestamp(),
      });
      setState('saved');
      setDone(true);
      setTimeout(() => setDone(false), 2000);
    } catch (e) {
      appError(e, 'שגיאה בשמירת האולם');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await appConfirm({ title: 'מחיקת אולם', message: 'להסיר את האולם להשכרה של בית הכנסת?', confirmLabel: 'מחיקה', danger: true }))) return;
    setBusy(true);
    try {
      await deleteDoc(doc(db, 'halls', synagogueId));
      setForm(EMPTY);
      setState('none');
    } catch (e) {
      appError(e, 'שגיאה במחיקה');
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof typeof EMPTY, label: string, type = 'text') => (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-500 mb-1">{label}</span>
      <input type={type} value={form[key]} onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))} className={inp} />
    </label>
  );

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 max-w-2xl mt-4">
      <h2 className="text-base font-bold text-slate-800">אולם להשכרה</h2>
      <p className="text-xs text-slate-400 mt-1 mb-4">אולם ללא תעודת כשרות. נשמר בנפרד משאר פרטי בית הכנסת.</p>

      {state === 'loading' && <p className="text-sm text-slate-400">טוען...</p>}
      {state === 'failed' && <p className="text-sm text-red-500">לא ניתן לטעון את פרטי האולם. רעננו את הדף.</p>}
      {state === 'none' && (
        <button type="button" onClick={() => setState('adding')}
          className="text-sm border border-dashed border-slate-300 text-slate-600 px-4 py-2 rounded-lg hover:bg-slate-50">
          + הוספת אולם
        </button>
      )}
      {(state === 'adding' || state === 'saved') && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {field('contactName', 'איש קשר')}
            {field('phone', 'טלפון *', 'tel')}
            {field('capacity', 'מספר מקומות', 'number')}
            {field('notes', 'הערות')}
          </div>
          <p className="text-[11px] text-slate-400 mt-2">השם והטלפון יוצגו לכל משתמשי האפליקציה.</p>
          <div className="flex items-center gap-3 mt-4">
            <button type="button" onClick={save} disabled={busy || !form.phone.trim() || !name.trim()}
              className="bg-[#1B3A6B] text-white px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-40">
              שמירת פרטי האולם
            </button>
            {state === 'saved' ? (
              <button type="button" onClick={remove} disabled={busy} className="text-sm text-red-500 hover:underline">מחיקת האולם</button>
            ) : (
              <button type="button" onClick={() => { setForm(EMPTY); setState('none'); }} className="text-sm text-slate-500 hover:underline">ביטול</button>
            )}
            {done && <span className="text-sm text-green-600">✓ נשמר</span>}
          </div>
        </>
      )}
    </div>
  );
}
