import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  collection, doc, getDoc, getDocs, query, runTransaction, where, writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { Pencil, Trash2, Plus, Check, X, AlertTriangle } from 'lucide-react';
import { appConfirm } from '../utils/dialogs';

/**
 * The city's one list of neighbourhoods (City.neighborhoods), which every
 * object's "שכונה" field picks from: synagogues, mikvaot, businesses, gemachs,
 * cemeteries, events.
 *
 * Until now the list could only grow, one name at a time from inside an
 * object's form, and an Excel import wrote whatever was typed — so "נוה נוי"
 * and "נווה נוי" became two neighbourhoods with nothing to show it. Here the
 * whole list is visible with how many objects sit in each name, including
 * names objects use that the list does not have.
 *
 * Changes apply immediately, not through the page's "save" button: a rename
 * rewrites the objects themselves, which is not something to hold in a form.
 *  - Rename rewrites every object with the old name, then the list. Renaming
 *    onto a name that already exists merges the two.
 *  - Delete is offered only for a name no object uses, so it never leaves an
 *    object pointing at a neighbourhood the list has forgotten.
 */

/** Collections whose documents carry `cityId` + `neighborhood`. */
const COLLECTIONS: { name: string; label: string }[] = [
  { name: 'synagogues', label: 'בתי כנסת' },
  { name: 'mikvaot',    label: 'מקוואות' },
  { name: 'businesses', label: 'עסקים' },
  { name: 'gemachs',    label: 'גמ"חים' },
  { name: 'halls',      label: 'אולמות' },
  { name: 'cemeteries', label: 'בתי עלמין' },
  { name: 'events',     label: 'אירועים' },
];

const BATCH_LIMIT = 450;
const collator = new Intl.Collator('he');

type Usage = Record<string, Record<string, number>>; // neighbourhood → collection → count

function totalOf(u: Record<string, number> | undefined) {
  return u ? Object.values(u).reduce((a, b) => a + b, 0) : 0;
}

function usageText(u: Record<string, number> | undefined) {
  if (!u) return 'לא בשימוש';
  return COLLECTIONS.filter(c => u[c.name]).map(c => `${u[c.name]} ${c.label}`).join(' · ');
}

/** Loose form for matching: punctuation and brackets as spaces, no doubled vav/yod. */
function loose(s: string) {
  return s.replace(/["'`׳״()[\]\-–.,/]/g, ' ').replace(/\s+/g, ' ').replace(/וו/g, 'ו').replace(/יי/g, 'י').trim();
}

/**
 * Existing names to offer while renaming `from`: those sharing a word with
 * what is typed (or, before anything is typed, with the old name) first, then
 * the rest of the list — so "מגדים (03)" offers "פרי מגדים (03)" at once.
 */
function suggestions(from: string, typed: string, list: string[]): string[] {
  const q = typed.trim() && typed.trim() !== from ? typed : from;
  const words = loose(q).split(/\s+/).filter(w => w.length >= 2);
  const score = (n: string) => {
    const l = loose(n);
    return words.filter(w => l.includes(w)).length + (l.includes(loose(q)) ? 1 : 0);
  };
  return list
    .filter(n => n !== from)
    .map(n => [n, score(n)] as const)
    .sort((a, b) => b[1] - a[1] || collator.compare(a[0], b[0]))
    .filter(([, sc], i) => sc > 0 || i < 8)
    .slice(0, 8)
    .map(([n]) => n);
}

/** The city's list, and how many objects of each collection use each name. */
async function fetchNeighborhoods(cityId: string): Promise<{ list: string[]; usage: Usage }> {
  const [citySnap, ...snaps] = await Promise.all([
    getDoc(doc(db, 'cities', cityId)),
    ...COLLECTIONS.map(c => getDocs(query(collection(db, c.name), where('cityId', '==', cityId)))),
  ]);
  const hoods = (citySnap.data()?.neighborhoods as string[] | undefined) ?? [];
  const usage: Usage = {};
  snaps.forEach((snap, i) => {
    const col = COLLECTIONS[i].name;
    snap.forEach(d => {
      const n = (d.data().neighborhood as string | undefined)?.trim();
      if (!n) return;
      (usage[n] ??= {})[col] = (usage[n][col] ?? 0) + 1;
    });
  });
  return { list: [...hoods].sort(collator.compare), usage };
}

export default function NeighborhoodsEditor({ cityId }: { cityId: string }) {
  const [list, setList]       = useState<string[]>([]);
  const [usage, setUsage]     = useState<Usage>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy]       = useState(false);
  const [error, setError]     = useState('');
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState('');

  const apply = (r: { list: string[]; usage: Usage }) => { setList(r.list); setUsage(r.usage); };
  const fail  = (e: unknown) => setError(e instanceof Error ? e.message : 'שגיאה בטעינת השכונות');

  const load = useCallback(() => fetchNeighborhoods(cityId).then(apply), [cityId]);

  // Starts loading=true; reloads after a change run under `busy` instead, so
  // the list stays on screen.
  useEffect(() => {
    fetchNeighborhoods(cityId).then(apply, fail).finally(() => setLoading(false));
  }, [cityId]);

  /** Names objects use that the list does not have — imports, old free text. */
  const strays = useMemo(
    () => Object.keys(usage).filter(n => !list.includes(n)).sort(collator.compare),
    [usage, list],
  );

  /** Rewrites the list inside a transaction, so a name added meanwhile from
   *  another screen is not lost. */
  const updateList = (fn: (cur: string[]) => string[]) =>
    runTransaction(db, async tx => {
      const ref = doc(db, 'cities', cityId);
      const snap = await tx.get(ref);
      const cur = (snap.data()?.neighborhoods as string[] | undefined) ?? [];
      tx.update(ref, { neighborhoods: Array.from(new Set(fn(cur))).sort(collator.compare) });
    });

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'שגיאה');
    } finally {
      setBusy(false);
    }
  };

  const add = (name: string) => {
    const n = name.trim();
    if (!n) return;
    run(async () => {
      await updateList(cur => [...cur, n]);
      setNewName('');
    });
  };

  const rename = async (from: string, toRaw: string) => {
    const to = toRaw.trim();
    if (!to || to === from) { setEditing(null); return; }
    const count = totalOf(usage[from]);
    const merging = list.includes(to) || !!usage[to];
    const what = usageText(usage[from]);
    if (merging) {
      const ok = await appConfirm({
        title: 'איחוד שכונות',
        message: (count ? `${what} יעברו מ"${from}" אל "${to}".
` : '')
          + `השם "${from}" יוסר${list.includes(from) ? ' מהרשימה' : ''}.`,
        confirmLabel: 'איחוד',
      });
      if (!ok) return;
    } else if (count > 0) {
      const ok = await appConfirm({
        title: 'שינוי שם שכונה',
        message: `"${from}" תיקרא מעכשיו "${to}".
${what} יעודכנו לשם החדש.`,
        confirmLabel: 'שינוי שם',
      });
      if (!ok) return;
    }
    run(async () => {
      // Objects first: if this stops halfway, the old name is still on the
      // list, so running the rename again finishes the job.
      for (const c of COLLECTIONS) {
        if (!usage[from]?.[c.name]) continue;
        const snap = await getDocs(query(collection(db, c.name),
          where('cityId', '==', cityId), where('neighborhood', '==', from)));
        for (let i = 0; i < snap.docs.length; i += BATCH_LIMIT) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + BATCH_LIMIT).forEach(d => batch.update(d.ref, { neighborhood: to }));
          await batch.commit();
        }
      }
      await updateList(cur => [...cur.filter(x => x !== from), to]);
      setEditing(null);
    });
  };

  const remove = async (name: string) => {
    if (totalOf(usage[name]) > 0) return;
    if (!(await appConfirm({
      title: 'מחיקת שכונה',
      message: `"${name}" תוסר מרשימת השכונות.`,
      confirmLabel: 'מחיקה',
      danger: true,
    }))) return;
    run(() => updateList(cur => cur.filter(x => x !== name)));
  };

  const row = (name: string, stray: boolean) => {
    const count = totalOf(usage[name]);
    const isEditing = editing === name;
    return (
      <li key={name} className="flex items-center gap-2 py-2 border-b border-slate-100 last:border-0">
        {isEditing ? (
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <input autoFocus value={editText} onChange={e => setEditText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') rename(name, editText); if (e.key === 'Escape') setEditing(null); }}
                className="flex-1 border border-slate-200 rounded-lg px-2 py-1 text-sm" />
              <button type="button" onClick={() => rename(name, editText)} disabled={busy}
                className="p-1.5 rounded-lg text-green-600 hover:bg-green-50" title="שמור"><Check size={15} /></button>
              <button type="button" onClick={() => setEditing(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-50" title="ביטול"><X size={15} /></button>
            </div>
            {(() => {
              const target = editText.trim();
              const existing = target !== name && (list.includes(target) || !!usage[target]);
              const options = suggestions(name, editText, list);
              return (
                <>
                  {existing && (
                    <div className="text-[11px] text-blue-700 mt-1">
                      יאוחד אל "{target}": {count} פריטים יעברו אליה.
                    </div>
                  )}
                  {options.length > 0 && (
                    <div className="mt-1.5">
                      <div className="text-[11px] text-slate-400 mb-1">או בחרו שכונה קיימת:</div>
                      <div className="flex flex-wrap gap-1.5">
                        {options.map(o => (
                          <button key={o} type="button" onClick={() => setEditText(o)}
                            className={`text-xs px-2 py-1 rounded-full border ${o === target
                              ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]'
                              : 'border-slate-200 text-slate-600 bg-white hover:bg-slate-50'}`}>
                            {o}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              );
            })()}
          </div>
        ) : (
          <>
            <div className="flex-1 min-w-0">
              <div className="text-sm text-slate-800 flex items-center gap-2">
                {name}
                {stray && (
                  <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">לא ברשימה</span>
                )}
              </div>
              <div className="text-[11px] text-slate-400">{usageText(usage[name])}</div>
            </div>
            {stray && (
              <button type="button" onClick={() => add(name)} disabled={busy}
                className="text-xs px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-50">הוסף לרשימה</button>
            )}
            <button type="button" onClick={() => { setEditing(name); setEditText(name); }} disabled={busy}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-50"
              title={stray ? 'שינוי שם / איחוד לשכונה קיימת' : 'שינוי שם'}><Pencil size={14} /></button>
            {!stray && (
              <button type="button" onClick={() => remove(name)} disabled={busy || count > 0}
                className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 disabled:opacity-30 disabled:hover:bg-transparent"
                title={count > 0 ? 'יש פריטים בשכונה הזו. שנו את שמה או העבירו אותם קודם' : 'מחיקה'}>
                <Trash2 size={14} />
              </button>
            )}
          </>
        )}
      </li>
    );
  };

  return (
    <div>
      <h3 className="text-sm font-semibold text-slate-800 mb-1">שכונות</h3>
      <p className="text-xs text-slate-500 mb-3">
        רשימה אחת לכל העיר: בתי כנסת, מקוואות, עסקים, גמ"חים, בתי עלמין ואירועים בוחרים ממנה.
        שינוי שם מעדכן את כל הפריטים בשכונה. שינוי לשם שכבר קיים מאחד את השתיים.
        השינויים נשמרים מיד.
      </p>

      {error && <p className="text-xs text-red-600 mb-2">{error}</p>}

      {loading ? (
        <p className="text-xs text-slate-400">טוען...</p>
      ) : (
        <>
          {strays.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 mb-3">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-800 mb-1">
                <AlertTriangle size={13} /> {strays.length} שמות שכונה בשימוש שאינם ברשימה
              </div>
              <p className="text-[11px] text-amber-700 mb-1">
                בדרך כלל מייבוא או מהקלדה חופשית. הוסיפו לרשימה, או שנו את השם לשכונה קיימת כדי לאחד.
              </p>
              <ul>{strays.map(n => row(n, true))}</ul>
            </div>
          )}

          {list.length === 0
            ? <p className="text-xs text-slate-400 mb-2">אין עדיין שכונות ברשימה.</p>
            : <ul className="border border-slate-200 rounded-xl px-3 mb-3 max-h-80 overflow-y-auto">{list.map(n => row(n, false))}</ul>}

          <div className="flex gap-2">
            <input value={newName} onChange={e => setNewName(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') add(newName); }}
              placeholder="שם שכונה חדשה"
              className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-sm" />
            <button type="button" onClick={() => add(newName)} disabled={busy || !newName.trim() || list.includes(newName.trim())}
              className="flex items-center gap-1 px-4 py-2 rounded-xl text-sm font-semibold border border-slate-200 hover:bg-slate-50 disabled:opacity-50">
              <Plus size={14} /> הוספה
            </button>
          </div>
        </>
      )}
    </div>
  );
}
