import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore';
import { Check, ChevronDown, ChevronUp, Plus, Trash2 } from 'lucide-react';
import { db } from '../firebase';
import type { City, MourningService, MourningServiceKind } from '../types';

export type ServicesField = 'mourningServices' | 'marriageServices';

export interface ServicesEditorProps {
  field: ServicesField;
  heading: string;
  intro: string;
  kinds: { key: MourningServiceKind; label: string }[];
  suggestions: Pick<MourningService, 'kind' | 'title'>[];
  emptyText: string;
}
import { appAlert, appError } from '../utils/dialogs';

const input = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';

const newId = () => Math.random().toString(36).slice(2, 10);

// Shared editor for the city's lists of council services (mourning, marriage):
// each is only a way to reach the council — phone, email or a form.
export default function CouncilServicesEditor({ field, heading, intro, kinds: KINDS, suggestions: SUGGESTIONS, emptyText }: ServicesEditorProps) {
  const { cityId } = useParams<{ cityId: string }>();
  const [city, setCity] = useState<City | null>(null);
  const [items, setItems] = useState<MourningService[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      if (snap.exists()) {
        const c = { id: snap.id, ...snap.data() } as City;
        setCity(c);
        setItems(c[field] ?? []);
      }
      setLoading(false);
    });
  }, [cityId, field]);

  const patch = (i: number, p: Partial<MourningService>) =>
    setItems(list => list.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const move = (i: number, d: -1 | 1) =>
    setItems(list => {
      const j = i + d;
      if (j < 0 || j >= list.length) return list;
      const next = [...list];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });

  const invalid = items.find(x =>
    !x.title.trim() || !(x.phone?.trim() || x.email?.trim() || x.url?.trim()) ||
    (x.url?.trim() && !/^https:\/\//i.test(x.url.trim())));

  const handleSave = async () => {
    if (!cityId) return;
    if (invalid) {
      appAlert(!invalid.title.trim()
        ? 'לכל שירות נדרשת כותרת'
        : !(invalid.phone?.trim() || invalid.email?.trim() || invalid.url?.trim())
          ? `לשירות "${invalid.title}" נדרש לפחות טלפון, מייל או קישור`
          : `הקישור של "${invalid.title}" חייב להתחיל ב-https://`);
      return;
    }
    setSaving(true);
    try {
      const clean = items.map(x => {
        const o: MourningService = { id: x.id, kind: x.kind, title: x.title.trim() };
        if (x.description?.trim()) o.description = x.description.trim();
        if (x.phone?.trim()) o.phone = x.phone.trim();
        if (x.email?.trim()) o.email = x.email.trim();
        if (x.url?.trim()) o.url = x.url.trim();
        return o;
      });
      await updateDoc(doc(db, 'cities', cityId), {
        [field]: clean.length ? clean : deleteField(),
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;
  if (!city) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">העיר לא נמצאה</div>;

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">{heading}</h1>
      <p className="text-slate-500 text-sm mb-6 leading-relaxed">
        {intro}
      </p>

      <div className="space-y-4">
        {items.map((x, i) => (
          <div key={x.id} className="border border-slate-200 rounded-2xl p-4 bg-white">
            <div className="flex gap-2 mb-3">
              <select value={x.kind} onChange={e => patch(i, { kind: e.target.value as MourningServiceKind })}
                className="border border-slate-200 rounded-xl px-2 py-2 text-sm">
                {KINDS.map(k => <option key={k.key} value={k.key}>{k.label}</option>)}
              </select>
              <input value={x.title} onChange={e => patch(i, { title: e.target.value })}
                placeholder="כותרת השירות" className={input} />
              <button onClick={() => move(i, -1)} disabled={i === 0} title="למעלה"
                className="p-2 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronUp size={16} /></button>
              <button onClick={() => move(i, 1)} disabled={i === items.length - 1} title="למטה"
                className="p-2 text-slate-400 hover:text-slate-700 disabled:opacity-30"><ChevronDown size={16} /></button>
              <button onClick={() => setItems(l => l.filter((_, j) => j !== i))} title="מחיקה"
                className="p-2 text-red-400 hover:text-red-600"><Trash2 size={16} /></button>
            </div>
            <textarea value={x.description ?? ''} onChange={e => patch(i, { description: e.target.value })}
              rows={2} placeholder="הסבר קצר: מה השירות ולמי לפנות" className={input + ' mb-3'} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input value={x.phone ?? ''} onChange={e => patch(i, { phone: e.target.value })}
                placeholder="טלפון" dir="ltr" className={input} />
              <input value={x.email ?? ''} onChange={e => patch(i, { email: e.target.value })}
                placeholder="מייל" dir="ltr" className={input} />
              <input value={x.url ?? ''} onChange={e => patch(i, { url: e.target.value })}
                placeholder="קישור לטופס (https://…)" dir="ltr" className={input} />
            </div>
          </div>
        ))}
        {items.length === 0 && (
          <div className="text-slate-400 text-sm py-6 text-center border border-dashed border-slate-200 rounded-2xl">
            {emptyText}
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2 mt-4">
        {SUGGESTIONS.filter(s => !items.some(x => x.title === s.title)).map(s => (
          <button key={s.title} onClick={() => setItems(l => [...l, { id: newId(), ...s }])}
            className="flex items-center gap-1.5 text-sm border border-slate-200 rounded-xl px-3 py-1.5 text-slate-600 hover:bg-slate-50">
            <Plus size={14} /> {s.title}
          </button>
        ))}
        <button onClick={() => setItems(l => [...l, { id: newId(), kind: 'other', title: '' }])}
          className="flex items-center gap-1.5 text-sm border border-slate-200 rounded-xl px-3 py-1.5 text-slate-600 hover:bg-slate-50">
          <Plus size={14} /> שירות אחר
        </button>
      </div>

      <div className="flex items-center gap-3 pt-4 mt-6 border-t border-slate-100">
        <button onClick={handleSave} disabled={saving}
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
