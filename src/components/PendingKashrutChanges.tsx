import { useState } from 'react';
import { AlertTriangle, ArrowUpCircle } from 'lucide-react';
import { dismissKashrutChange, publishKashrutChange, type KashrutChange } from '../utils/kashrutChanges';
import { appConfirm, appError } from '../utils/dialogs';

export const changeLabel = (c: KashrutChange) => {
  const cert = c.certType === 'local_rabbanut' ? 'כשרות הרבנות' : c.issuedBy || 'בד"ץ';
  return `${cert} ${c.kind === 'removed' ? 'הוסרה' : c.kind === 'returned' ? 'הוחזרה' : 'נוספה'}`;
};

/** Changes waiting to be announced, with the buttons the viewer is allowed. */
export default function PendingKashrutChanges({ changes, manager, mayPublish, onOpen }: {
  changes: KashrutChange[];
  manager: boolean;
  /** A mashgiach where the city allows it; a manager always may. */
  mayPublish: boolean;
  /** Shown as a link on the business name, where the list covers several. */
  onOpen?: (businessId: string) => void;
}) {
  const [busy, setBusy] = useState('');
  if (changes.length === 0) return null;

  const run = async (change: KashrutChange, action: 'publish' | 'dismiss') => {
    const publish = action === 'publish';
    if (!(await appConfirm(publish
      ? `לפרסם לתושבים: ${change.businessName} — ${changeLabel(change)}?`
      : 'להסיר מהרשימה בלי לפרסם?'))) return;
    setBusy(change.id);
    try {
      await (publish ? publishKashrutChange : dismissKashrutChange)(change.id);
    } catch (e) {
      appError(e, publish ? 'שגיאה בפרסום' : 'שגיאה');
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 mb-4">
      <h3 className="text-sm font-semibold text-amber-900 mb-2">שינויי כשרות שעוד לא פורסמו ({changes.length})</h3>
      <div className="space-y-2">
        {changes.map(c => {
          const canPublish = manager || (mayPublish && c.kind !== 'added');
          return (
            <div key={c.id} className="flex flex-wrap items-center gap-3 bg-white rounded-lg border border-amber-100 px-3 py-2">
              {c.direction === 'down'
                ? <AlertTriangle size={15} className="text-red-500 shrink-0" />
                : <ArrowUpCircle size={15} className="text-emerald-500 shrink-0" />}
              <div className="flex-1 min-w-0 text-sm text-slate-700">
                {onOpen && (
                  <button type="button" onClick={() => onOpen(c.businessId)} className="font-semibold text-blue-700 hover:underline ml-2">{c.businessName}</button>
                )}
                {changeLabel(c)}
              </div>
              {canPublish ? (
                <button type="button" disabled={busy === c.id} onClick={() => run(c, 'publish')}
                  className="px-3 py-1.5 rounded-lg bg-[#1B3A6B] text-white text-xs font-semibold disabled:opacity-40">
                  {busy === c.id ? 'רגע...' : 'פרסם לתושבים'}
                </button>
              ) : <span className="text-xs text-slate-500">ממתין לאחראי הכשרות</span>}
              {manager && (
                <button type="button" disabled={busy === c.id} onClick={() => run(c, 'dismiss')}
                  className="text-xs text-slate-400 hover:text-slate-600 underline">בלי לפרסם</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
