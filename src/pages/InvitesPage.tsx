import { useCallback, useEffect, useMemo, useState } from 'react';
import { collection, deleteDoc, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { useParams } from 'react-router-dom';
import { Link2, RefreshCw } from 'lucide-react';
import app, { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { appConfirm, appError } from '../utils/dialogs';

/**
 * Every invitation link ever created, for the super admin: who sent it, to which
 * city and roles, and what became of it. The `invites` collection is readable by
 * the creator and the super admin only (firestore.rules); the secret token is
 * never stored — the doc id is its hash — so nothing here can be redeemed.
 *
 * Opened from a city (/cities/:cityId/invites) it is that city's list — what a
 * city admin sees, read-only apart from cancelling their own; only the super admin
 * deletes. Each row names the synagogues / businesses it is for, so the same one is
 * not invited twice.
 *
 * An invitation has no "rejected" outcome: the recipient either opens it
 * (used), it lapses after 7 days (expired), or its sender cancels it (revoked).
 */

type State = 'open' | 'used' | 'expired' | 'revoked';

interface Row {
  id: string;
  cityId: string;
  roles: string[];
  assignments: Record<string, string[]>;
  label: string;
  status: string;
  createdBy: string;
  createdByName: string;
  createdAt: Date | null;
  expiresAt: Date | null;
  usedByEmail: string;
  usedAt: Date | null;
  revokedAt: Date | null;
}

const STATE_UI: Record<State, { label: string; tone: string }> = {
  open:    { label: 'ממתינה',  tone: 'bg-amber-50 text-amber-700' },
  used:    { label: 'נוצלה',   tone: 'bg-emerald-50 text-emerald-700' },
  expired: { label: 'פגה',     tone: 'bg-slate-100 text-slate-600' },
  revoked: { label: 'בוטלה',   tone: 'bg-red-50 text-red-700' },
};

const ITEM_COLLECTION: Record<string, string> = {
  managedSynagogueIds: 'synagogues', managedMikvehIds: 'mikvaot',
  managedRestaurantIds: 'businesses', supervisedBusinessIds: 'businesses',
};
const itemsOf = (r: Row, names: Record<string, string>): string[] =>
  Object.entries(ITEM_COLLECTION).flatMap(([f, col]) => (r.assignments[f] ?? []).map((id) => names[`${col}/${id}`] || '(נמחק)'));

const dt = (v: any): Date | null => (v?.toDate ? v.toDate() : null);
const fmt = (d: Date | null) => d ? d.toLocaleString('he-IL', { dateStyle: 'short', timeStyle: 'short' }) : '—';
const dayKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const stateOf = (r: Row): State =>
  r.status === 'used' ? 'used'
  : r.status === 'revoked' ? 'revoked'
  : r.expiresAt && r.expiresAt.getTime() < Date.now() ? 'expired'
  : 'open';

export default function InvitesPage() {
  const { appUser } = useAuth();
  const allowed = appUser?.role === 'super_admin' || appUser?.role === 'dev' || appUser?.role === 'city_admin';
  const cat = useRoleCatalogue();
  const { cityId: routeCity } = useParams();
  const isSuper = appUser?.role === 'super_admin' || appUser?.role === 'dev';
  const scopeCity = routeCity ?? (isSuper ? '' : appUser?.homeCityId ?? '');
  const [names, setNames] = useState<Record<string, string>>({});

  const [rows, setRows] = useState<Row[] | null>(null);
  const [cities, setCities] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const [status, setStatus] = useState('');
  const [sender, setSender] = useState('');
  const [city, setCity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [text, setText] = useState('');

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [inv, cs] = await Promise.all([
        getDocs(scopeCity ? query(collection(db, 'invites'), where('cityId', '==', scopeCity)) : collection(db, 'invites')),
        getDocs(collection(db, 'cities')),
      ]);
      setCities(Object.fromEntries(cs.docs.map((d) => [d.id, (d.data().name as string) ?? d.id])));
      setRows(inv.docs.map((d) => {
        const x = d.data();
        return {
          id: d.id, cityId: x.cityId ?? '', roles: x.roles ?? [], assignments: x.assignments ?? {},
          label: x.label ?? '', status: x.status ?? 'open',
          createdBy: x.createdBy ?? '', createdByName: x.createdByName ?? '',
          createdAt: dt(x.createdAt), expiresAt: dt(x.expiresAt),
          usedByEmail: x.usedByEmail ?? '', usedAt: dt(x.usedAt), revokedAt: dt(x.revokedAt),
        } as Row;
      }).sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0)));
      // Names of the things the invitations are for (a few reads, one per distinct id).
      const want = new Map<string, string>();
      inv.docs.forEach((d) => {
        const a = d.data().assignments ?? {};
        for (const [f, col] of Object.entries(ITEM_COLLECTION)) (a[f] ?? []).forEach((id: string) => want.set(`${col}/${id}`, ''));
      });
      const got = await Promise.all([...want.keys()].map((k) => getDoc(doc(db, k)).then((s) => [k, s.exists() ? (s.data().name as string) : ''] as const).catch(() => [k, ''] as const)));
      setNames(Object.fromEntries(got));
    } catch (e: any) {
      setError(e?.message ?? 'הטעינה נכשלה');
    } finally { setLoading(false); }
  }, [scopeCity]);

  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  const senders = useMemo(() => {
    const m = new Map<string, string>();
    (rows ?? []).forEach((r) => m.set(r.createdBy, r.createdByName || r.createdBy));
    return [...m.entries()].sort((a, b) => a[1].localeCompare(b[1], 'he'));
  }, [rows]);
  const usedCities = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.cityId))].sort((a, b) => (cities[a] ?? a).localeCompare(cities[b] ?? b, 'he')),
    [rows, cities]);

  const shown = useMemo(() => (rows ?? []).filter((r) => {
    if (status && stateOf(r) !== status) return false;
    if (sender && r.createdBy !== sender) return false;
    if (city && r.cityId !== city) return false;
    const k = r.createdAt ? dayKey(r.createdAt) : '';
    if (from && (!k || k < from)) return false;
    if (to && (!k || k > to)) return false;
    if (text) {
      const hay = `${itemsOf(r, names).join(' ')} ${r.label} ${r.usedByEmail} ${r.createdByName} ${r.roles.map((x) => cat.labelOf(x as any)).join(' ')}`.toLowerCase();
      if (!hay.includes(text.trim().toLowerCase())) return false;
    }
    return true;
  }), [rows, names, status, sender, city, from, to, text, cat]);

  const counts = useMemo(() => {
    const c: Record<State, number> = { open: 0, used: 0, expired: 0, revoked: 0 };
    shown.forEach((r) => { c[stateOf(r)]++; });
    return c;
  }, [shown]);

  const revoke = async (r: Row) => {
    if (!(await appConfirm('לבטל את ההזמנה? הקישור יפסיק לעבוד.'))) return;
    try {
      await httpsCallable(getFunctions(app, 'europe-west1'), 'revokeInvite')({ inviteId: r.id });
      await load();
    } catch (e: any) { appError(e, 'הביטול נכשל'); }
  };

  const remove = async (r: Row) => {
    const open = stateOf(r) === 'open';
    if (!(await appConfirm(open ? 'למחוק את ההזמנה? היא עדיין ממתינה — הקישור יפסיק לעבוד, והרשומה תימחק לצמיתות.' : 'למחוק את רשומת ההזמנה לצמיתות? התפקיד שכבר ניתן לא יושפע.'))) return;
    try {
      await deleteDoc(doc(db, 'invites', r.id));
      setRows((prev) => (prev ?? []).filter((x) => x.id !== r.id));
    } catch (e: any) { appError(e, 'המחיקה נכשלה'); }
  };

  const reset = () => { setStatus(''); setSender(''); setCity(''); setFrom(''); setTo(''); setText(''); };
  const filtered = !!(status || sender || city || from || to || text);
  const field = 'border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white';

  if (!allowed) return <div className="p-8 text-slate-500">העמוד זמין למנהל על בלבד.</div>;

  return (
    <div className="p-4 md:p-8 max-w-6xl">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800 flex items-center gap-2"><Link2 size={22} /> הזמנות</h1>
          <p className="text-slate-400 text-sm">קישורי הזמנה לבעלי תפקידים — לאיזה בית כנסת או עסק, מי שלח, ומה עלה בגורלם{scopeCity ? ` · ${cities[scopeCity] ?? ''}` : ''}</p>
        </div>
        <button onClick={load} disabled={loading} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-800 disabled:opacity-50">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> רענון
        </button>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        {(Object.keys(STATE_UI) as State[]).map((k) => (
          <button key={k} type="button" onClick={() => setStatus(status === k ? '' : k)}
            className={`text-right rounded-xl border p-3 bg-white hover:bg-slate-50 ${status === k ? 'border-[#1B3A6B] ring-1 ring-[#1B3A6B]' : 'border-slate-100'}`}>
            <div className="text-2xl font-bold text-slate-800">{counts[k]}</div>
            <div className={`inline-block text-xs font-semibold rounded-full px-2 py-0.5 mt-1 ${STATE_UI[k].tone}`}>{STATE_UI[k].label}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap gap-3 items-end bg-white border border-slate-100 rounded-xl p-4 mb-5">
        <label className="flex flex-col gap-1 text-xs text-slate-500">שולח
          <select className={field} value={sender} onChange={(e) => setSender(e.target.value)}>
            <option value="">הכול</option>
            {senders.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        </label>
        {!scopeCity && <label className="flex flex-col gap-1 text-xs text-slate-500">עיר
          <select className={field} value={city} onChange={(e) => setCity(e.target.value)}>
            <option value="">הכול</option>
            {usedCities.map((c) => <option key={c} value={c}>{cities[c] ?? c}</option>)}
          </select>
        </label>}
        <label className="flex flex-col gap-1 text-xs text-slate-500">סטטוס
          <select className={field} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">הכול</option>
            {(Object.keys(STATE_UI) as State[]).map((k) => <option key={k} value={k}>{STATE_UI[k].label}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">מתאריך
          <input type="date" className={field} value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500">עד תאריך
          <input type="date" className={field} value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs text-slate-500 flex-1 min-w-[160px]">חיפוש
          <input className={field} placeholder="בית כנסת / עסק, תפקיד, אימייל…" value={text} onChange={(e) => setText(e.target.value)} />
        </label>
        {filtered && <button type="button" onClick={reset} className="text-sm text-[#1B3A6B] font-semibold pb-2">נקה סינון</button>}
      </div>

      {error && <div className="bg-red-50 text-red-700 text-sm rounded-xl p-4 mb-4">{error}</div>}
      {rows === null && !error && <div className="text-slate-400">טוען…</div>}

      {rows && (
        <div className="bg-white border border-slate-100 rounded-xl overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-right text-xs text-slate-400 border-b border-slate-100">
                {['נשלחה', 'שולח', 'עיר', 'תפקידים', 'עבור', 'תיאור', 'סטטוס', 'פרטי סיום', ''].map((h) => <th key={h} className="p-3 font-semibold whitespace-nowrap">{h}</th>)}
              </tr>
            </thead>
            <tbody>
              {shown.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-slate-400">אין הזמנות{filtered ? ' התואמות את הסינון' : ''}</td></tr>}
              {shown.map((r) => {
                const st = stateOf(r);
                const items = Object.values(r.assignments).reduce((n, a) => n + (a?.length ?? 0), 0);
                return (
                  <tr key={r.id} className="border-b border-slate-50 text-slate-700 align-top">
                    <td className="p-3 whitespace-nowrap">{fmt(r.createdAt)}</td>
                    <td className="p-3">{r.createdByName || '—'}</td>
                    <td className="p-3 whitespace-nowrap">{cities[r.cityId] ?? r.cityId}</td>
                    <td className="p-3">
                      <div className="flex flex-wrap gap-1">
                        {r.roles.map((x) => <span key={x} className="text-xs bg-blue-50 text-blue-800 px-2 py-0.5 rounded-full">{cat.labelOf(x as any)}</span>)}
                      </div>
                      {items > 0 && <div className="text-xs text-slate-400 mt-1">{items} פריטים משויכים</div>}
                    </td>
                    <td className="p-3">
                      {itemsOf(r, names).length ? (
                        <div className="flex flex-wrap gap-1">
                          {itemsOf(r, names).map((n, i) => <span key={i} className="text-xs bg-slate-100 text-slate-700 px-2 py-0.5 rounded-full">{n}</span>)}
                        </div>
                      ) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="p-3">{r.label || '—'}</td>
                    <td className="p-3"><span className={`text-xs font-semibold rounded-full px-2.5 py-1 whitespace-nowrap ${STATE_UI[st].tone}`}>{STATE_UI[st].label}</span></td>
                    <td className="p-3 text-xs text-slate-500">
                      {st === 'used' && <>{fmt(r.usedAt)}<br />{r.usedByEmail}</>}
                      {st === 'revoked' && fmt(r.revokedAt)}
                      {st === 'expired' && <>פגה ב־{fmt(r.expiresAt)}</>}
                      {st === 'open' && <>תקפה עד {fmt(r.expiresAt)}</>}
                    </td>
                    <td className="p-3">
                      <div className="flex gap-3 whitespace-nowrap">
                        {st === 'open' && (isSuper || r.createdBy === appUser?.uid) && <button type="button" onClick={() => revoke(r)} className="text-xs text-amber-700 hover:underline">בטל</button>}
                        {isSuper && <button type="button" onClick={() => remove(r)} className="text-xs text-red-600 hover:underline">מחק</button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
