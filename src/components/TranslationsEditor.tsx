import { useCallback, useEffect, useState } from 'react';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import { RefreshCw, Save } from 'lucide-react';
import { db } from '../firebase';
import { appError } from '../utils/dialogs';

/**
 * The app's English / French / Spanish text for one synagogue.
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

const FIELDS: { key: string; label: string }[] = [
  { key: 'name', label: 'שם בית הכנסת' },
  { key: 'neighborhood', label: 'שכונה' },
  { key: 'rabbi', label: 'רב' },
  { key: 'rabbiName', label: 'רב' },
  { key: 'gabbaiName', label: 'גבאי' },
  { key: 'notes', label: 'הערות' },
  { key: 'navigationNote', label: 'הערת ניווט' },
];

const NESTED: { list: string; label: string; fields: { key: string; label: string }[] }[] = [
  { list: 'gabbaim', label: 'גבאי', fields: [{ key: 'name', label: 'שם' }] },
  { list: 'shiurim', label: 'שיעור', fields: [
    { key: 'title', label: 'נושא' }, { key: 'rabbi', label: 'מגיש' }, { key: 'description', label: 'תיאור' }] },
  { list: 'studyFrameworks', label: 'כולל / מדרשיה', fields: [
    { key: 'title', label: 'שם' }, { key: 'rabbi', label: 'ר״מ' }, { key: 'notes', label: 'הערות' }] },
  { list: 'synagogueEvents', label: 'אירוע', fields: [
    { key: 'title', label: 'כותרת' }, { key: 'description', label: 'תיאור' }, { key: 'location', label: 'מקום' }] },
];

const HEB = /[א-ת]/;
type Values = Record<Lang, string>;

interface Row { id: string; group: string; label: string; he: string; kind: 'field' | 'phrase'; field?: string; values: Values }

export default function TranslationsEditor({ synagogueId }: { synagogueId: string }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const snap = await getDoc(doc(db, 'synagogues', synagogueId));
      const data = (snap.data() ?? {}) as Record<string, any>;
      const tr = (data.translations ?? {}) as Record<string, any>;
      const out: Row[] = [];

      const seenFields = new Set<string>();
      for (const f of FIELDS) {
        const v = data[f.key];
        if (typeof v !== 'string' || !HEB.test(v) || seenFields.has(v + f.label)) continue;
        seenFields.add(v + f.label);
        out.push({
          id: `f:${f.key}`, group: 'פרטי בית הכנסת', label: f.label, he: v, kind: 'field', field: f.key,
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
      addPhrase(data.address?.he, 'כתובת');
      for (const n of NESTED) {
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
  }, [synagogueId]);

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
      const snap = await getDoc(doc(db, 'synagogues', synagogueId));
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
      next.phrases = phrases;
      await updateDoc(doc(db, 'synagogues', synagogueId), { translations: next });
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
        התרגום לאנגלית, צרפתית וספרדית נוצר אוטומטית בכל שמירה של בית הכנסת. אפשר לתקן כאן כל תרגום:
        התיקון נשמר ויוצג באפליקציה. שדה ריק — האפליקציה תציג את התעתיק האוטומטי, או את העברית.
        תיקון של שם, שכונה, רב והערות נשמר עד שהעברית עצמה תשונה; תיקון של גבאים, שיעורים ואירועים נשמר תמיד.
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
                <div className="grid grid-cols-3 gap-3">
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
