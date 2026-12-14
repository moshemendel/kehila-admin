import { useEffect, useState } from 'react';
import { collection, doc, getDoc, getDocs, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';
import { appAlert, appError } from '../utils/dialogs';

interface Props {
  id: string;
  enabled: boolean;
  onSaved: (enabled: boolean) => void;
}

type Account = { uid: string; name: string; email: string };

const toAccount = (uid: string, d: { displayName?: string; email?: string }): Account =>
  ({ uid, name: d.displayName ?? '', email: d.email ?? '' });

/**
 * Opens a synagogue's community and names who runs it. super_admin only: the
 * accounts listed here are the only ones that can see who joined, so it is done
 * after the shul signs the pilot agreement. The gabbai role alone is not enough.
 */
export default function CommunityAccessCard({ id, enabled, onSaved }: Props) {
  const [on, setOn] = useState(enabled);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [signedAt, setSignedAt] = useState('');
  const [email, setEmail] = useState('');
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => setOn(enabled), [enabled]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [access, gabbaim] = await Promise.all([
        getDoc(doc(db, 'synagogues', id, 'private', 'community')),
        getDocs(query(collection(db, 'users'), where('managedSynagogueIds', 'array-contains', id))),
      ]);
      const uids: string[] = access.data()?.adminUids ?? [];
      const known = gabbaim.docs.map((d) => toAccount(d.id, d.data()));
      const others = await Promise.all(uids.filter((u) => !known.some((k) => k.uid === u))
        .map(async (u) => toAccount(u, (await getDoc(doc(db, 'users', u))).data() ?? {})));
      if (cancelled) return;
      setAccounts([...known, ...others]);
      setChosen(uids);
      setSignedAt(access.data()?.agreementSignedAt ?? '');
      setLoaded(true);
    })().catch((e) => appError(e, 'טעינת פרטי הקהילה נכשלה'));
    return () => { cancelled = true; };
  }, [id]);

  async function addByEmail() {
    const value = email.trim();
    if (!value) return;
    try {
      const found = await getDocs(query(collection(db, 'users'), where('email', '==', value)));
      if (found.empty) { appAlert('לא נמצא משתמש עם המייל הזה. עליו להירשם באפליקציה קודם.'); return; }
      const account = toAccount(found.docs[0].id, found.docs[0].data());
      setAccounts((list) => (list.some((a) => a.uid === account.uid) ? list : [...list, account]));
      setChosen((list) => (list.includes(account.uid) ? list : [...list, account.uid]));
      setEmail('');
    } catch (e) {
      appError(e, 'החיפוש נכשל');
    }
  }

  async function save() {
    if (on && (!chosen.length || !signedAt)) {
      appAlert('כדי להפעיל קהילה צריך לבחור לפחות מנהל אחד ולמלא את תאריך החתימה על מסמך הפיילוט.');
      return;
    }
    setSaving(true);
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'synagogues', id, 'private', 'community'),
        { adminUids: chosen, agreementSignedAt: signedAt, updatedAt: serverTimestamp() });
      batch.update(doc(db, 'synagogues', id), { communityEnabled: on, updatedAt: serverTimestamp() });
      await batch.commit();
      onSaved(on);
      appAlert('נשמר');
    } catch (e) {
      appError(e, 'השמירה נכשלה');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 max-w-2xl mt-4">
      <h2 className="text-sm font-semibold text-slate-700 mb-1">קהילת בית הכנסת (פיילוט)</h2>
      <p className="text-xs text-slate-500 mb-4">רק המנהלים שמסומנים כאן רואים מי הצטרף ויכולים לשלוח הודעות.</p>

      <label className="flex items-center gap-2 text-sm text-slate-700 mb-4">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />
        תושבים יכולים לבקש להצטרף
      </label>

      <p className="text-xs font-semibold text-slate-500 mb-1">מנהלי הקהילה</p>
      {loaded && accounts.length === 0 && <p className="text-xs text-slate-400 mb-2">אין גבאים משויכים לבית הכנסת. אפשר להוסיף לפי מייל.</p>}
      {accounts.map((a) => (
        <label key={a.uid} className="flex items-center gap-2 text-sm text-slate-700 py-0.5">
          <input type="checkbox" checked={chosen.includes(a.uid)}
            onChange={(e) => setChosen((list) => (e.target.checked ? [...list, a.uid] : list.filter((u) => u !== a.uid)))} />
          {a.name || a.email || a.uid}
          <span className="text-xs text-slate-400" dir="ltr">{a.name ? a.email : ''}</span>
        </label>
      ))}
      <div className="flex gap-2 mt-2 mb-4">
        <input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email" dir="ltr"
          className="flex-1 border border-slate-200 rounded-lg px-3 py-1.5 text-sm" />
        <button type="button" onClick={addByEmail}
          className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-600">הוספה</button>
      </div>

      <label className="block text-xs font-semibold text-slate-500 mb-1">תאריך חתימה על מסמך הפיילוט</label>
      <input type="date" value={signedAt} onChange={(e) => setSignedAt(e.target.value)}
        className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm mb-4" />

      <div>
        <button type="button" onClick={save} disabled={!loaded || saving}
          className="px-4 py-2 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold disabled:opacity-40">שמירה</button>
      </div>
    </div>
  );
}
