import { useEffect, useMemo, useState } from 'react';
import {
  arrayUnion, collection, doc, getDocs, onSnapshot, query, runTransaction,
  serverTimestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { nusachDocRef, useNusachList } from '../utils/nusach';
import { appConfirm, appError } from '../utils/dialogs';
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from 'lucide-react';

/**
 * The קהילה team's page for the one nusach list every city picks from
 * (config/nusach), and for the nusachim gabbaim propose (nusachSuggestions).
 *
 * A proposal never touched the synagogue: here it is
 *  - approved — added to the list (as typed, or corrected) and set on the shul;
 *  - mapped — the shul gets a nusach already on the list ("מרוקו" → "מרוקאי");
 *  - declined.
 * The list's order is the order gabbaim see the choices in.
 */

interface Suggestion {
  id: string;
  label: string;
  synagogueId: string;
  synagogueName: string;
  cityId: string;
  submittedByName?: string;
  createdAt?: { toDate(): Date };
}

const collator = new Intl.Collator('he');

export default function NusachPage() {
  const { appUser } = useAuth();
  const { list, loaded } = useNusachList();
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [cityNames, setCityNames] = useState<Record<string, string>>({});
  const [usage, setUsage] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  // Per-suggestion choices: the label to approve as, or the existing nusach to map to.
  const [approveAs, setApproveAs] = useState<Record<string, string>>({});
  const [mapTo, setMapTo] = useState<Record<string, string>>({});

  useEffect(() => onSnapshot(
    // Sorted here rather than with orderBy, which would need a composite index.
    query(collection(db, 'nusachSuggestions'), where('status', '==', 'pending')),
    snap => setSuggestions(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Suggestion)
      .sort((a, b) => (a.createdAt?.toDate().getTime() ?? 0) - (b.createdAt?.toDate().getTime() ?? 0))),
    e => appError(e, 'שגיאה בטעינת ההצעות'),
  ), []);

  const loadUsage = () => getDocs(collection(db, 'synagogues')).then(snap => {
    const u: Record<string, number> = {};
    snap.forEach(d => {
      const n = d.data().nusach;
      (Array.isArray(n) ? n : n ? [n] : []).forEach((v: string) => { u[v] = (u[v] ?? 0) + 1; });
    });
    setUsage(u);
  });

  useEffect(() => {
    loadUsage().catch(e => appError(e, 'שגיאה בספירת בתי הכנסת'));
    getDocs(collection(db, 'cities')).then(snap => {
      const m: Record<string, string> = {};
      snap.forEach(d => { m[d.id] = d.data().name; });
      setCityNames(m);
    }).catch(() => { /* names are cosmetic */ });
  }, []);

  /** Values synagogues carry that the list does not — older spellings left over. */
  const strays = useMemo(
    () => Object.keys(usage).filter(n => !list.includes(n)).sort(collator.compare),
    [usage, list],
  );

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { appError(e, 'הפעולה נכשלה'); } finally { setBusy(false); }
  };

  const writeList = (fn: (cur: string[]) => string[]) => runTransaction(db, async tx => {
    const snap = await tx.get(nusachDocRef());
    const cur = (snap.data()?.options as string[] | undefined) ?? [];
    tx.set(nusachDocRef(), { options: [...new Set(fn(cur))], updatedAt: serverTimestamp(), updatedBy: appUser!.uid });
  });

  /** Rewrites `from` to `to` (or removes it, when `to` is null) on every synagogue that has it. */
  const rewriteSynagogues = async (from: string, to: string | null) => {
    const snap = await getDocs(query(collection(db, 'synagogues'), where('nusach', 'array-contains', from)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach(d => {
        const cur = (d.data().nusach as string[]).filter(n => n !== from);
        batch.update(d.ref, { nusach: to && !cur.includes(to) ? [...cur, to] : cur });
      });
      await batch.commit();
    }
  };

  const resolve = (s: Suggestion, status: 'approved' | 'mapped' | 'rejected', resolvedAs?: string) =>
    updateDoc(doc(db, 'nusachSuggestions', s.id), {
      status, ...(resolvedAs && { resolvedAs }), resolvedBy: appUser!.uid, resolvedAt: serverTimestamp(),
    });

  const approve = (s: Suggestion) => {
    const label = (approveAs[s.id] ?? s.label).trim();
    if (!label) return;
    run(async () => {
      if (!list.includes(label)) await writeList(cur => [...cur, label]);
      await updateDoc(doc(db, 'synagogues', s.synagogueId), { nusach: arrayUnion(label) });
      await resolve(s, 'approved', label);
      await loadUsage();
    });
  };

  const map = (s: Suggestion) => {
    const to = mapTo[s.id];
    if (!to) return;
    run(async () => {
      await updateDoc(doc(db, 'synagogues', s.synagogueId), { nusach: arrayUnion(to) });
      await resolve(s, 'mapped', to);
      await loadUsage();
    });
  };

  const reject = async (s: Suggestion) => {
    const ok = await appConfirm({
      title: 'דחיית הצעה',
      message: `"${s.label}" לא ייכנס לרשימה, ובית הכנסת ${s.synagogueName} יישאר בלי שינוי.`,
      confirmLabel: 'דחייה', danger: true,
    });
    if (ok) run(() => resolve(s, 'rejected'));
  };

  const add = () => {
    const n = newName.trim();
    if (!n || list.includes(n)) return;
    run(async () => { await writeList(cur => [...cur, n]); setNewName(''); });
  };

  const move = (n: string, dir: -1 | 1) => run(() => writeList(cur => {
    const i = cur.indexOf(n), j = i + dir;
    if (i < 0 || j < 0 || j >= cur.length) return cur;
    const next = [...cur]; [next[i], next[j]] = [next[j], next[i]]; return next;
  }));

  const rename = async (from: string, toRaw: string) => {
    const to = toRaw.trim();
    if (!to || to === from) { setEditing(null); return; }
    const count = usage[from] ?? 0;
    const merging = list.includes(to);
    const isStray = !list.includes(from);
    const ok = await appConfirm(merging
      ? { title: 'איחוד נוסחים', message: `${count} בתי כנסת יעברו מ"${from}" אל "${to}", בכל הרשויות.\nהשם "${from}" יוסר${isStray ? '' : ' מהרשימה'}.`, confirmLabel: 'איחוד' }
      : { title: 'שינוי שם נוסח', message: `"${from}" ייקרא מעכשיו "${to}".\n${count} בתי כנסת בכל הרשויות יעודכנו.`, confirmLabel: 'שינוי שם' });
    if (!ok) return;
    run(async () => {
      await rewriteSynagogues(from, to);
      await writeList(cur => (isStray ? (cur.includes(to) ? cur : [...cur, to]) : cur.map(x => (x === from ? to : x)).filter((x, i, a) => a.indexOf(x) === i)));
      setEditing(null);
      await loadUsage();
    });
  };

  const remove = async (n: string) => {
    if ((usage[n] ?? 0) > 0) return;
    const ok = await appConfirm({ title: 'מחיקת נוסח', message: `"${n}" יוסר מהרשימה של כל הרשויות.`, confirmLabel: 'מחיקה', danger: true });
    if (ok) run(() => writeList(cur => cur.filter(x => x !== n)));
  };

  const removeStray = async (n: string) => {
    const ok = await appConfirm({
      title: 'הסרת ערך',
      message: `"${n}" יוסר מ-${usage[n] ?? 0} בתי כנסת. אם זה הנוסח היחיד שלהם, הם יישארו בלי נוסח.`,
      confirmLabel: 'הסרה', danger: true,
    });
    if (ok) run(async () => { await rewriteSynagogues(n, null); await loadUsage(); });
  };

  const chipBtn = 'p-1.5 rounded-lg text-slate-500 hover:bg-slate-50 disabled:opacity-30';
  const sel = 'border border-slate-200 rounded-lg px-2 py-1.5 text-sm bg-white';

  const nameRow = (n: string, stray: boolean, idx: number) => (
    <li key={n} className="flex items-center gap-2 py-2 border-b border-slate-100 last:border-0">
      {editing === n ? (
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <input autoFocus value={editText} onChange={e => setEditText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') rename(n, editText); if (e.key === 'Escape') setEditing(null); }}
              className="flex-1 border border-slate-200 rounded-lg px-2 py-1 text-sm" />
            <button type="button" onClick={() => rename(n, editText)} disabled={busy} className="p-1.5 rounded-lg text-green-600 hover:bg-green-50"><Check size={15} /></button>
            <button type="button" onClick={() => setEditing(null)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-50"><X size={15} /></button>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {list.filter(x => x !== n).map(o => (
              <button key={o} type="button" onClick={() => setEditText(o)}
                className={`text-xs px-2 py-1 rounded-full border ${o === editText.trim() ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-600 bg-white hover:bg-slate-50'}`}>
                {o}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 min-w-0">
            <div className="text-sm text-slate-800">{n}</div>
            <div className="text-[11px] text-slate-400">{usage[n] ? `${usage[n]} בתי כנסת` : 'לא בשימוש'}</div>
          </div>
          {!stray && <>
            <button type="button" onClick={() => move(n, -1)} disabled={busy || idx === 0} className={chipBtn} title="למעלה"><ArrowUp size={14} /></button>
            <button type="button" onClick={() => move(n, 1)} disabled={busy || idx === list.length - 1} className={chipBtn} title="למטה"><ArrowDown size={14} /></button>
          </>}
          <button type="button" onClick={() => { setEditing(n); setEditText(n); }} disabled={busy} className={chipBtn}
            title={stray ? 'איחוד לנוסח מהרשימה' : 'שינוי שם / איחוד'}><Pencil size={14} /></button>
          {stray ? (
            <button type="button" onClick={() => removeStray(n)} disabled={busy} className="p-1.5 rounded-lg text-red-500 hover:bg-red-50" title="הסרה מבתי הכנסת"><Trash2 size={14} /></button>
          ) : (
            <button type="button" onClick={() => remove(n)} disabled={busy || (usage[n] ?? 0) > 0}
              className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-30"
              title={(usage[n] ?? 0) > 0 ? 'יש בתי כנסת עם הנוסח הזה. אחדו אותו לנוסח אחר קודם' : 'מחיקה'}><Trash2 size={14} /></button>
          )}
        </>
      )}
    </li>
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">נוסחים</h1>
      <p className="text-slate-400 text-sm mb-6">רשימה אחת לכל הרשויות. הגבאים בוחרים ממנה, ונוסח חדש מגיע לכאן לאישור.</p>

      <section className="bg-white border border-slate-200 rounded-2xl p-6 mb-6">
        <h2 className="text-sm font-semibold text-slate-800 mb-3">
          הצעות ממתינות {suggestions.length > 0 && <span className="mr-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 text-xs">{suggestions.length}</span>}
        </h2>
        {suggestions.length === 0 ? (
          <p className="text-xs text-slate-400">אין הצעות ממתינות.</p>
        ) : (
          <ul className="space-y-3">
            {suggestions.map(s => (
              <li key={s.id} className="border border-slate-200 rounded-xl p-4">
                <div className="flex items-baseline justify-between gap-3 mb-3">
                  <div className="text-base font-semibold text-slate-800">"{s.label}"</div>
                  <div className="text-[11px] text-slate-400 text-left">
                    {s.synagogueName} · {cityNames[s.cityId] ?? s.cityId}
                    {s.submittedByName && <> · {s.submittedByName}</>}
                    {s.createdAt && <> · {s.createdAt.toDate().toLocaleDateString('he-IL')}</>}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input value={approveAs[s.id] ?? s.label} onChange={e => setApproveAs(p => ({ ...p, [s.id]: e.target.value }))}
                    className="border border-slate-200 rounded-lg px-2 py-1.5 text-sm w-44" title="אפשר לתקן את השם לפני האישור" />
                  <button type="button" onClick={() => approve(s)} disabled={busy}
                    className="px-3 py-1.5 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold disabled:opacity-50">אישור והוספה לרשימה</button>
                  <span className="text-xs text-slate-400 mx-1">או</span>
                  <select value={mapTo[s.id] ?? ''} onChange={e => setMapTo(p => ({ ...p, [s.id]: e.target.value }))} className={sel}>
                    <option value="">שיוך לנוסח קיים…</option>
                    {list.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <button type="button" onClick={() => map(s)} disabled={busy || !mapTo[s.id]}
                    className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50">שיוך</button>
                  <button type="button" onClick={() => reject(s)} disabled={busy}
                    className="px-3 py-1.5 border border-red-200 text-red-600 rounded-lg text-xs font-semibold hover:bg-red-50 disabled:opacity-50 mr-auto">דחייה</button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="bg-white border border-slate-200 rounded-2xl p-6">
        <h2 className="text-sm font-semibold text-slate-800 mb-1">רשימת הנוסחים</h2>
        <p className="text-xs text-slate-500 mb-3">
          זה הסדר שבו הגבאים רואים את האפשרויות. שינוי שם מעדכן את כל בתי הכנסת בכל הרשויות. שינוי לשם שכבר ברשימה מאחד.
        </p>

        {strays.length > 0 && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
            <div className="text-xs font-semibold text-amber-800 mb-1">{strays.length} ערכים בבתי כנסת שאינם ברשימה</div>
            <ul>{strays.map((n, i) => nameRow(n, true, i))}</ul>
          </div>
        )}

        {!loaded ? <p className="text-xs text-slate-400">טוען...</p> : (
          <ul className="border border-slate-200 rounded-xl px-3 mb-3">{list.map((n, i) => nameRow(n, false, i))}</ul>
        )}

        <div className="flex gap-2">
          <input value={newName} onChange={e => setNewName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }}
            placeholder="נוסח חדש" className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm" />
          <button type="button" onClick={add} disabled={busy || !newName.trim() || list.includes(newName.trim())}
            className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
            <Plus size={14} /> הוספה
          </button>
        </div>
      </section>
    </div>
  );
}
