import { useState } from 'react';
import { History, Plus, Pencil, Trash2 } from 'lucide-react';
import { ACTION_LABEL, COLLECTION_LABEL, fieldLabel, formatValue, type AuditEntry } from '../utils/auditLog';
import { useRecordHistory } from '../utils/auditLog';

const ICON = { create: Plus, update: Pencil, delete: Trash2 } as const;
const TONE = { create: 'bg-green-100 text-green-700', update: 'bg-blue-100 text-blue-700', delete: 'bg-red-100 text-red-700' } as const;

export const when = (e: AuditEntry) => e.at?.toDate().toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) ?? 'עכשיו';

/** One entry: who, when, and what went from what to what. */
export function ChangeEntry({ e, showRecord }: { e: AuditEntry; showRecord?: boolean }) {
  const [open, setOpen] = useState(false);
  const Icon = ICON[e.action];
  return (
    <div className="px-4 py-3 border-b border-slate-100 last:border-0">
      <div className="flex items-center gap-2 flex-wrap text-sm">
        <span className={`inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full font-medium ${TONE[e.action]}`}>
          <Icon size={11} /> {ACTION_LABEL[e.action]}
        </span>
        {showRecord && (
          <span className="font-medium text-slate-700">{COLLECTION_LABEL[e.collection] ?? e.collection}: {e.label}</span>
        )}
        <span className="text-slate-500">{e.actor.name}</span>
        <span className="text-slate-400 text-xs mr-auto">{when(e)}</span>
      </div>

      {e.action === 'update' && (
        <ul className="mt-2 flex flex-col gap-1">
          {e.changes.map(c => (
            <li key={c.field} className="text-xs text-slate-600 flex gap-2 flex-wrap">
              <span className="font-medium text-slate-700">{fieldLabel(c.field)}:</span>
              <span className="line-through text-slate-400 break-all">{formatValue(c.from)}</span>
              <span aria-hidden>←</span>
              <span className="break-all">{formatValue(c.to)}</span>
            </li>
          ))}
        </ul>
      )}

      {e.action !== 'update' && e.snapshot && (
        <div className="mt-1">
          <button type="button" onClick={() => setOpen(o => !o)} className="text-xs text-blue-600 hover:underline">
            {open ? 'הסתר את התוכן' : e.action === 'delete' ? 'הצג את מה שנמחק' : 'הצג את מה שהוזן'}
          </button>
          {open && (
            <ul className="mt-2 flex flex-col gap-1">
              {Object.entries(e.snapshot).map(([k, v]) => (
                <li key={k} className="text-xs text-slate-600 flex gap-2">
                  <span className="font-medium text-slate-700 shrink-0">{fieldLabel(k)}:</span>
                  <span className="break-all">{formatValue(v)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** The history tab of a record's page. */
export default function ChangeHistory({ cityId, docId }: { cityId: string; docId: string }) {
  const { entries, error } = useRecordHistory(cityId, docId);
  const created = entries?.find(e => e.action === 'create');
  const updated = entries?.find(e => e.action === 'update');
  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center gap-2 text-sm text-slate-600 flex-wrap">
        <History size={15} className="text-slate-400" />
        {created ? <span>נוצר {when(created)} · {created.actor.name}</span> : <span>מועד היצירה אינו ידוע (נוצר לפני שהמעקב הופעל)</span>}
        {updated && <span className="mr-auto text-slate-400">שינוי אחרון {when(updated)} · {updated.actor.name}</span>}
      </div>
      {error && <div className="p-4 text-sm text-red-600">לא ניתן לקרוא את ההיסטוריה: {error}</div>}
      {!error && entries === null && <div className="p-4 text-sm text-slate-400">טוען…</div>}
      {entries?.length === 0 && <div className="p-4 text-sm text-slate-400">אין עדיין שינויים מתועדים. המעקב התחיל ב-15.12.2026.</div>}
      {entries?.map(e => <ChangeEntry key={e.id} e={e} />)}
    </div>
  );
}
