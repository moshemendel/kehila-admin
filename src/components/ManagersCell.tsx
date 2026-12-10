import { useNavigate } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import type { ManagedKind, useCityManagers } from '../utils/useCityManagers';
import { useAuth } from '../contexts/AuthContext';

/**
 * The "מנהל" cell of a management table: the accounts that run this row, each
 * opening that account's card on the Users page (roles and assignments, the
 * same editor), or — when nobody does — a button to invite someone.
 *
 * It hands off to the Users page through the URL (?edit=<uid>, ?invite=…)
 * rather than embedding the editors here: that page already owns the roles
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
  const t = cm.inviteTarget(kind);
  return (
    <button type="button" onClick={(e) => {
      stop(e);
      const qs = new URLSearchParams({ invite: t.role, field: t.field, obj: id, name });
      navigate(`/cities/${cityId}/users?${qs.toString()}`);
    }}
      className="inline-flex items-center gap-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full hover:bg-amber-100 whitespace-nowrap">
      <UserPlus size={12} /> אין מנהל — הזמן
    </button>
  );
}
