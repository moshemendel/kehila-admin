import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChangeEntry } from '../components/ChangeHistory';
import { ACTION_LABEL, COLLECTION_LABEL, fieldLabel, useCityLog, type AuditAction } from '../utils/auditLog';
import { inp } from '../components/formStyles';

/** What changed in the city lately, by whom: the log behind each record's history tab. */
export default function ChangeLogPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { entries, error } = useCityLog(cityId, 500);
  const [kind, setKind] = useState('');
  const [action, setAction] = useState<AuditAction | ''>('');
  const [text, setText] = useState('');

  const shown = useMemo(() => {
    const t = text.trim();
    return (entries ?? []).filter(e =>
      (!kind || e.collection === kind) && (!action || e.action === action)
      && (!t || e.label.includes(t) || e.actor.name.includes(t) || e.changes.some(c => fieldLabel(c.field).includes(t))));
  }, [entries, kind, action, text]);

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">יומן שינויים</h1>
      <p className="text-slate-400 text-sm mb-5">מי שינה מה, ומתי. מחיקות שומרות את תוכן הרשומה, כדי שאפשר יהיה לשחזר.</p>

      <div className="flex gap-2 flex-wrap mb-4">
        <select className={inp + ' w-auto'} value={kind} onChange={e => setKind(e.target.value)}>
          <option value="">כל הסוגים</option>
          {Object.entries(COLLECTION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className={inp + ' w-auto'} value={action} onChange={e => setAction(e.target.value as AuditAction | '')}>
          <option value="">כל הפעולות</option>
          {(Object.keys(ACTION_LABEL) as AuditAction[]).map(a => <option key={a} value={a}>{ACTION_LABEL[a]}</option>)}
        </select>
        <input className={inp + ' flex-1 min-w-40'} placeholder="חיפוש לפי שם, משתמש או שדה" value={text} onChange={e => setText(e.target.value)} />
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
        {error && <div className="p-4 text-sm text-red-600">{error.includes('building') ? 'היומן מתכונן לשימוש הראשון (האינדקס נבנה, בדרך כלל כמה דקות). רענן את הדף בעוד רגע.' : `לא ניתן לקרוא את היומן: ${error}`}</div>}
        {!error && entries === null && <div className="p-4 text-sm text-slate-400">טוען…</div>}
        {entries && shown.length === 0 && <div className="p-4 text-sm text-slate-400">אין שינויים מתאימים.</div>}
        {shown.map(e => <ChangeEntry key={e.id} e={e} showRecord />)}
      </div>
      {entries && entries.length >= 500 && <p className="text-xs text-slate-400 mt-3">מוצגים 500 השינויים האחרונים.</p>}
    </div>
  );
}
