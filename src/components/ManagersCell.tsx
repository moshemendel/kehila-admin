import { useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import type { ManagedKind, useCityManagers } from '../utils/useCityManagers';
import { useAuth } from '../contexts/AuthContext';

/**
 * The "מנהל" cell of a management table: the accounts that run this row, each
 * opening that account's card on the Users page (roles and assignments, the
 * same editor), or — when nobody does — a button to invite someone.
 *
 * Opening an account's card hands off to the Users page (?edit=<uid>); the
 * invitation opens in place (InviteHost) so the table keeps its place, search
 * and sorting, and the next shul can be invited straight away. The card is not
 * embedded here: that page already owns the roles
 * catalogue, the city's item lists and the save rules, and a second copy of that
 * would drift. Its header says who may do what; this only offers the shortcut.
 */
export default function ManagersCell({ cm, cityId, kind, id, name }: {
  cm: ReturnType<typeof useCityManagers>;
  cityId: string;
  kind: ManagedKind;
  id: string;
  name: string;
}) {
  const navigate = useNavigate();
  const { appUser } = useAuth();
  const list = cm.managersOf(kind, id);
  const stop = (e: React.MouseEvent) => e.stopPropagation(); // the row itself opens the detail

  if (list.length > 0) {
    return (
      <div className="flex flex-wrap gap-1" onClick={stop}>
        {list.map((u) => (
          <button key={u.uid} type="button" disabled={u.uid === appUser?.uid}
            onClick={() => navigate(`/cities/${cityId}/users?edit=${u.uid}`)}
            title="פתח את כרטיס המשתמש לעריכת הרשאות"
            className="text-xs bg-blue-50 text-blue-800 px-2 py-0.5 rounded-full border border-blue-100 hover:bg-blue-100 disabled:hover:bg-blue-50 disabled:cursor-default whitespace-nowrap">
            {u.displayName || u.email}
          </button>
        ))}
      </div>
    );
  }
  if (!cm.canInvite(kind)) return <span className="text-xs text-amber-700">אין מנהל</span>;
  const pend = cm.pendingFor(kind, id);
  if (pend) {
    const when = pend.at ? pend.at.toLocaleDateString('he-IL') : '';
    return (
      <div className="flex flex-col items-start gap-0.5" onClick={stop}>
        <span className="text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-100 px-2 py-0.5 rounded-full whitespace-nowrap"
          title="כבר נשלחה הזמנה שטרם נוצלה">הזמנה נשלחה{when ? ` ${when}` : ''}{pend.by ? ` · ${pend.by}` : ''}</span>
        <button type="button" onClick={() => cm.requestInvite(kind, id, name)} className="text-[11px] text-slate-400 hover:text-slate-700 underline">שלח שוב</button>
      </div>
    );
  }
  return (
    <button type="button" onClick={(e) => { stop(e); cm.requestInvite(kind, id, name); }}
      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full hover:bg-amber-100 whitespace-nowrap">
      <UserPlus size={12} /> אין מנהל — הזמן
    </button>
  );
}
