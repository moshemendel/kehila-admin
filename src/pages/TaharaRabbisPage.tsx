import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { collection, deleteField, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { ArrowRight, Check, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import type { Synagogue, TaharaRabbi } from '../types';
import { AddressFields, useCityPlaces } from '../components/placeFields';
import { Field } from '../components/detail';
import { inp } from '../components/formStyles';
import { appAlert, appError } from '../utils/dialogs';

const newId = () => Math.random().toString(36).slice(2, 10);

const FIELDS: { key: 'name' | 'phone' | 'role' | 'synagogue' | 'neighborhood' | 'hours'; label: string; placeholder?: string }[] = [
  { key: 'name',         label: 'שם *', placeholder: 'הרב ...' },
  { key: 'phone',        label: 'טלפון' },
  { key: 'role',         label: 'תפקיד', placeholder: 'רב העיר, רב קהילה...' },
  { key: 'neighborhood', label: 'שכונה' },
  { key: 'synagogue',    label: 'בית כנסת' },
];
/** The halacha list also says when each rabbi takes questions. */
const HALACHA_FIELDS: typeof FIELDS = [...FIELDS, { key: 'hours', label: 'זמינות', placeholder: 'למשל: א׳–ה׳ 20:00–21:00' }];

/** Empty values are not stored. */
const clean = (r: TaharaRabbi) => Object.fromEntries(
  Object.entries(r)
    .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v])
    .filter(([, v]) => v !== undefined && v !== null && v !== ''),
);

/** The city's list of rabbis who check stains (City.taharaRabbis), or with
 *  list="halacha" those who answer questions of halacha (City.halachaRabbis),
 *  which the app links to wherever it says to ask a rabbi. */
export default function TaharaRabbisPage({ list }: { list?: 'halacha' }) {
  const halacha = list === 'halacha';
  const field = halacha ? 'halachaRabbis' : 'taharaRabbis';
  const fields = halacha ? HALACHA_FIELDS : FIELDS;
  const { cityId = '' } = useParams<{ cityId: string }>();
  const navigate = useNavigate();
  const places = useCityPlaces(cityId);
  const [items, setItems] = useState<TaharaRabbi[] | null>(null);
  const [synagogues, setSynagogues] = useState<Synagogue[]>([]);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!cityId) return;
    setItems(null);
    getDoc(doc(db, 'cities', cityId))
      .then(snap => setItems(snap.data()?.[field] ?? []))
      .catch(e => appError(e, 'שגיאה בטעינה'));
    getDocs(query(collection(db, 'synagogues'), where('cityId', '==', cityId))).then(snap => {
      setSynagogues(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Synagogue)
        .sort((a, b) => a.name.localeCompare(b.name, 'he')));
    });
  }, [cityId, field]);

  const patch = (id: string, p: Partial<TaharaRabbi>) =>
    setItems(list => list!.map(r => (r.id === id ? { ...r, ...p } : r)));
  const move = (i: number, d: -1 | 1) =>
    setItems(list => {
      const next = [...list!];
      [next[i], next[i + d]] = [next[i + d], next[i]];
      return next;
    });

  const pickSynagogue = (rabbiId: string, synId: string) => {
    const syn = synagogues.find(x => x.id === synId);
    if (!syn) return;
    patch(rabbiId, {
      synagogue: syn.name,
      address: syn.address?.he ?? '',
      neighborhood: syn.neighborhood ?? '',
      latitude: syn.latitude,
      longitude: syn.longitude,
    });
  };

  const save = async () => {
    if (!items) return;
    if (items.some(r => !r.name.trim())) { appAlert('לכל רב נדרש שם'); return; }
    setSaving(true);
    try {
      await updateDoc(doc(db, 'cities', cityId), {
        [field]: items.length ? items.map(clean) : deleteField(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  if (!items) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl" dir="rtl">
      {halacha ? (
        <>
          <h1 className="text-2xl font-bold text-slate-800 mb-1">רבנים לשאלות בהלכה</h1>
          <p className="text-slate-500 text-sm mb-6 leading-relaxed">
            רב העיר ומורי ההוראה הזמינים לשאלות. באפליקציה, בכל מקום שכתוב בו להתייעץ עם רב (מעגל החיים, אבלות, גוי של שבת ועוד)
            מופיע כפתור "שאלה לרב" שמוביל לרשימה, עם חיוג, ניווט ומפה. כשהרשימה ריקה הכפתור לא מוצג לתושבים.
          </p>
        </>
      ) : (
        <>
          <button onClick={() => navigate(`/cities/${cityId}/mikvaot`)}
            className="flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-800 mb-3">
            <ArrowRight size={15} /> חזרה למקואות
          </button>
          <h1 className="text-2xl font-bold text-slate-800 mb-1">מורי הוראה לבדיקת מראות</h1>
          <p className="text-slate-500 text-sm mb-6 leading-relaxed">
            הרשימה מוצגת באפליקציה מאחורי כפתור בראש המקוואות, עם חיוג, ניווט ומפה. רב בלי מיקום יופיע ברשימה בלבד.
            כשהרשימה ריקה הכפתור לא מוצג.
          </p>
        </>
      )}

      <div className="space-y-4">
        {items.map((r, i) => (
          <div key={r.id} className="border border-slate-200 rounded-2xl p-4 bg-white">
            <div className="flex items-center gap-2 mb-3">
              <span className="font-semibold text-slate-700 flex-1">{r.name || 'רב חדש'}</span>
              <button onClick={() => move(i, -1)} disabled={i === 0} title="למעלה"
                className="p-2 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronUp size={16} /></button>
              <button onClick={() => move(i, 1)} disabled={i === items.length - 1} title="למטה"
                className="p-2 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronDown size={16} /></button>
              <button onClick={() => setItems(l => l!.filter(x => x.id !== r.id))} title="מחיקה"
                className="p-2 text-red-400 hover:text-red-600"><Trash2 size={16} /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {synagogues.length > 0 && (
                <Field label="מילוי מבית כנסת (כתובת ומיקום)" colSpan>
                  <select value="" onChange={e => pickSynagogue(r.id, e.target.value)} className={inp}>
                    <option value="">-- בחר בית כנסת --</option>
                    {synagogues.map(x => (
                      <option key={x.id} value={x.id}>{[x.name, x.address?.he].filter(Boolean).join(' · ')}</option>
                    ))}
                  </select>
                </Field>
              )}
              {fields.map(f => (
                <Field key={f.key} label={f.label}>
                  <input value={r[f.key] ?? ''} placeholder={f.placeholder} className={inp}
                    onChange={e => patch(r.id, { [f.key]: e.target.value })} />
                </Field>
              ))}
              <AddressFields places={places} areaId="" address={r.address ?? ''}
                latitude={r.latitude} longitude={r.longitude}
                onAddress={address => patch(r.id, { address })} onCoords={coords => patch(r.id, coords)} />
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="text-slate-400 text-sm py-6 text-center border border-dashed border-slate-200 rounded-2xl">
            עדיין אין רבנים ברשימה
          </div>
        )}
      </div>

      <button onClick={() => setItems(l => [...l!, { id: newId(), name: '' }])}
        className="flex items-center gap-1.5 mt-4 text-sm border border-slate-200 rounded-xl px-3 py-1.5 text-slate-600 hover:bg-slate-50">
        <Plus size={14} /> הוספת רב
      </button>

      <div className="flex items-center gap-3 pt-4 mt-6 border-t border-slate-100">
        <button onClick={save} disabled={saving}
          className="bg-[#1B3A6B] text-white px-6 py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50 transition-colors">
          {saving ? 'שומר...' : 'שמור שינויים'}
        </button>
        {saved && (
          <span className="flex items-center gap-1.5 text-green-600 text-sm font-medium">
            <Check size={15} /> נשמר — תושבים יראו בפתיחה הבאה של האפליקציה
          </span>
        )}
      </div>
    </div>
  );
}
