import { useCallback, useEffect, useState } from 'react';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { RefreshCw, Save } from 'lucide-react';
import { db } from '../firebase';
import { appError } from '../utils/dialogs';

/**
 * The app's English / French / Spanish text for one document (synagogue,
 * business, event, mikveh, gemach, cemetery or hall). TRANSLATABLE must match
 * FIELDS and NESTED in the function.
 *
 * A Cloud Function (kehila-app/functions/src/translateContent.ts) fills
 * `translations` on the document whenever it is saved; this tab shows what it
 * wrote and lets a manager correct it. A correction stays until the Hebrew
 * behind it is edited (fields) or for good (phrases).
 *
 *   translations.<lang>.<field>        — name, neighborhood, rabbi, notes ...
 *   translations.phrases[<Hebrew>]     — gabbai names, shiur titles, event text ...
 */
const LANGS = [
  { key: 'en', label: 'English', dir: 'ltr' },
  { key: 'fr', label: 'Français', dir: 'ltr' },
  { key: 'es', label: 'Español', dir: 'ltr' },
] as const;
type Lang = (typeof LANGS)[number]['key'];

type Field = { key: string; label: string };
type Nested = { list: string; label: string; fields: Field[] };

const NAME: Field = { key: 'name', label: 'שם' };
const NEIGHBORHOOD: Field = { key: 'neighborhood', label: 'שכונה' };
const ADDRESS: Field = { key: 'address', label: 'כתובת' };
const DESCRIPTION: Field = { key: 'description', label: 'תיאור' };
const NOTES: Field = { key: 'notes', label: 'הערות' };
const CONTACT: Field = { key: 'contactName', label: 'איש קשר' };

const TRANSLATABLE = {
  synagogues: {
    group: 'פרטי בית הכנסת',
    fields: [
      { key: 'name', label: 'שם בית הכנסת' },
      NEIGHBORHOOD,
      { key: 'rabbi', label: 'רב' },
      { key: 'rabbiName', label: 'רב' },
      { key: 'gabbaiName', label: 'גבאי' },
      NOTES,
      { key: 'navigationNote', label: 'הערת ניווט' },
    ] as Field[],
    nested: [
      { list: 'gabbaim', label: 'גבאי', fields: [{ key: 'name', label: 'שם' }] },
      { list: 'shiurim', label: 'שיעור', fields: [
        { key: 'title', label: 'נושא' }, { key: 'rabbi', label: 'מגיש' }, { key: 'description', label: 'תיאור' }] },
      { list: 'studyFrameworks', label: 'כולל / מדרשיה', fields: [
        { key: 'title', label: 'שם' }, { key: 'rabbi', label: 'ר״מ' }, { key: 'notes', label: 'הערות' }] },
      { list: 'synagogueEvents', label: 'אירוע', fields: [
        { key: 'title', label: 'כותרת' }, { key: 'description', label: 'תיאור' }, { key: 'location', label: 'מקום' }] },
    ] as Nested[],
  },
  businesses: { group: 'פרטי העסק', fields: [NAME, DESCRIPTION, NEIGHBORHOOD, ADDRESS], nested: [] as Nested[] },
  events: {
    group: 'פרטי האירוע',
    fields: [{ key: 'title', label: 'כותרת' }, DESCRIPTION, { key: 'location', label: 'מקום' }, { key: 'organizer', label: 'מארגן' }],
    nested: [] as Nested[],
  },
  mikvaot: { group: 'פרטי המקווה', fields: [NAME, NEIGHBORHOOD, ADDRESS, NOTES, DESCRIPTION], nested: [] as Nested[] },
  gemachs: {
    group: 'פרטי הגמ״ח',
    fields: [NAME, DESCRIPTION, NEIGHBORHOOD, CONTACT, { key: 'hours', label: 'שעות' }],
    nested: [] as Nested[],
  },
  cemeteries: { group: 'פרטי בית העלמין', fields: [NAME, NEIGHBORHOOD, ADDRESS, CONTACT, NOTES], nested: [] as Nested[] },
  halls: { group: 'פרטי האולם', fields: [NAME, NEIGHBORHOOD, ADDRESS, CONTACT, NOTES], nested: [] as Nested[] },
};
export type TranslatableCollection = keyof typeof TRANSLATABLE;

const HEB = /[א-ת]/;
type Values = Record<Lang, string>;

interface Row { id: string; group: string; label: string; he: string; kind: 'field' | 'phrase'; field?: string; values: Values }

interface Props {
  collectionName: TranslatableCollection;
  docId: string;
  onDirtyChange?: (dirty: boolean) => void;
}

export default function TranslationsEditor({ collectionName, docId, onDirtyChange }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);
  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const config = TRANSLATABLE[collectionName];
      const snap = await getDoc(doc(db, collectionName, docId));
      const data = (snap.data() ?? {}) as Record<string, any>;
      const tr = (data.translations ?? {}) as Record<string, any>;
      const out: Row[] = [];

      const seenFields = new Set<string>();
      for (const f of config.fields) {
        const v = data[f.key];
        if (typeof v !== 'string' || !HEB.test(v) || seenFields.has(v + f.label)) continue;
        seenFields.add(v + f.label);
        out.push({
          id: `f:${f.key}`, group: config.group, label: f.label, he: v, kind: 'field', field: f.key,
          values: { en: tr.en?.[f.key] ?? '', fr: tr.fr?.[f.key] ?? '', es: tr.es?.[f.key] ?? '' },
        });
      }

      // Phrases: one row per distinct Hebrew text, remembering where it is used.
      const phrases = new Map<string, string>();
      const addPhrase = (he: unknown, where: string) => {
        if (typeof he !== 'string' || !HEB.test(he) || !he.trim()) return;
        const k = he.trim();
        if (!phrases.has(k)) phrases.set(k, where);
      };
      if (collectionName === 'synagogues') addPhrase(data.address?.he, 'כתובת');
      for (const n of config.nested) {
        const arr = data[n.list];
        if (!Array.isArray(arr)) continue;
        for (const item of arr) for (const f of n.fields) addPhrase(item?.[f.key], `${n.label} · ${f.label}`);
      }
      for (const [he, where] of phrases) {
        const p = tr.phrases?.[he] ?? {};
        out.push({
          id: `p:${he}`, group: 'כתובת, גבאים, שיעורים ואירועים', label: where, he, kind: 'phrase',
          values: { en: p.en ?? '', fr: p.fr ?? '', es: p.es ?? '' },
        });
      }
      setRows(out);
      setDirty(false);
    } catch (e) {
      appError(e, 'שגיאה בטעינת התרגומים');
    } finally {
      setLoading(false);
    }
  }, [collectionName, docId]);

  useEffect(() => { load(); }, [load]);

  const edit = (id: string, lang: Lang, v: string) => {
    setRows(rs => rs.map(r => (r.id === id ? { ...r, values: { ...r.values, [lang]: v } } : r)));
    setDirty(true);
    setSaved(false);
  };

  const save = async () => {
    setSaving(true);
    try {
      // Re-read so a translation the function wrote meanwhile is not lost.
      const snap = await getDoc(doc(db, collectionName, docId));
      const cur = ((snap.data() ?? {}).translations ?? {}) as Record<string, any>;
      const next: Record<string, any> = { ...cur };
      for (const l of LANGS) next[l.key] = { ...(cur[l.key] ?? {}) };
      const phrases: Record<string, Record<string, string>> = { ...(cur.phrases ?? {}) };

      for (const r of rows) {
        if (r.kind === 'field') {
          for (const l of LANGS) {
            const v = r.values[l.key].trim();
            if (v) next[l.key][r.field!] = v; else delete next[l.key][r.field!];
          }
        } else {
          const p: Record<string, string> = {};
          for (const l of LANGS) { const v = r.values[l.key].trim(); if (v) p[l.key] = v; }
          if (Object.keys(p).length) phrases[r.he] = p; else delete phrases[r.he];
        }
      }
      if (Object.keys(phrases).length) next.phrases = phrases; else delete next.phrases;
      await updateDoc(doc(db, collectionName, docId), { translations: next });
      setDirty(false);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (e) {
      appError(e, 'שגיאה בשמירת התרגומים');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="text-slate-400 text-sm">טוען תרגומים...</div>;

  const groups = [...new Set(rows.map(r => r.group))];

  return (
    <div className="max-w-5xl">
      <div className="bg-blue-50 border border-blue-100 rounded-xl p-4 text-sm text-slate-600 mb-5 leading-relaxed">
        התרגום לאנגלית, צרפתית וספרדית נוצר אוטומטית בכל שמירה. אפשר לתקן כאן כל תרגום:
        התיקון נשמר ויוצג באפליקציה. שדה ריק — האפליקציה תציג תעתיק אוטומטי, או את העברית.
        תיקון של שדה נשמר עד שהעברית שלו תשונה; תיקון של גבאים, שיעורים ואירועים של בית כנסת נשמר תמיד.
        אם התרגומים עדיין לא הופיעו אחרי שמירה, המתן כמה שניות ולחץ על "רענן".
      </div>

      <div className="flex items-center gap-3 mb-4">
        <button onClick={save} disabled={saving || !dirty}
          className="flex items-center gap-2 px-5 py-2.5 bg-[#1B3A6B] text-white rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40 transition-colors">
          <Save size={15} />{saving ? 'שומר...' : 'שמור תרגומים'}
        </button>
        <button onClick={() => { if (!dirty || window.confirm('שינויים שלא נשמרו יאבדו. להמשיך?')) load(); }}
          className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium text-slate-600 hover:bg-slate-100 transition-colors">
          <RefreshCw size={14} />רענן
        </button>
        {saved && <span className="text-xs bg-green-100 text-green-700 px-3 py-1 rounded-full font-medium">נשמר ✓</span>}
      </div>

      {rows.length === 0 && <div className="text-slate-400 text-sm">אין טקסט בעברית לתרגום.</div>}
      {!dirty && rows.length > 0 && rows.every(r => LANGS.every(l => !r.values[l.key])) && (
        <div className="bg-amber-50 border border-amber-100 rounded-xl p-3 text-sm text-amber-800 mb-4">
          עדיין לא שמורים כאן תרגומים. הטקסט שמוצג באפליקציה בשפה אחרת הוא תעתיק אוטומטי שאינו נשמר.
        </div>
      )}

      {groups.map(g => (
        <div key={g} className="mb-6">
          <h3 className="text-sm font-bold text-slate-700 mb-2">{g}</h3>
          <div className="bg-white rounded-2xl border border-slate-100 shadow-sm divide-y divide-slate-50">
            {rows.filter(r => r.group === g).map(r => (
              <div key={r.id} className="p-4">
                <div className="flex items-baseline gap-2 mb-2">
                  <span className="text-xs text-slate-400 shrink-0">{r.label}</span>
                  <span className="text-sm font-medium text-slate-800 break-words">{r.he}</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {LANGS.map(l => (
                    <label key={l.key} className="block">
                      <span className="text-[11px] text-slate-400">{l.label}</span>
                      <input
                        dir={l.dir}
                        value={r.values[l.key]}
                        onChange={e => edit(r.id, l.key, e.target.value)}
                        placeholder="—"
                        className="mt-0.5 w-full px-3 py-2 border border-slate-200 rounded-lg text-sm text-left focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/20"
                      />
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
