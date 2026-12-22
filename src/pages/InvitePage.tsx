import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import {
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signInWithPopup,
  GoogleAuthProvider, updateProfile, sendEmailVerification, signOut,
  onAuthStateChanged, type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import app, { auth, db } from '../firebase';
import { checkPassword } from '../utils/passwordPolicy';

/**
 * Landing for a one-time role invitation, opened from kehila-app.com/invite/<token>
 * ("continue in the browser"). The gabbai needs no app: registers or signs in
 * here and the role is applied to the account by the redeemInvite callable.
 *
 * Public route — outside ProtectedLayout on purpose: the invitee has no staff
 * role yet, and AuthContext treats such an account as signed out. So this page
 * watches Firebase Auth itself rather than useAuth().
 *
 * Server half: kehila-app/functions/src/invites.ts (trust model documented there).
 */

const fns = getFunctions(app, 'europe-west1');

interface Preview {
  state: 'open' | 'used' | 'expired' | 'revoked' | 'missing';
  cityId?: string; cityName?: string; roles?: string[];
  assigned?: { kind: string; names: string[] }[]; invitedBy?: string;
}

const ROLE_LABELS: Record<string, string> = {
  city_admin: 'מנהל עיר', content_admin: 'מנהל תוכן', synagogue_manager: 'מנהל בתי כנסת',
  event_manager: 'מנהל אירועים', kosher_manager: 'מנהל כשרות', mikveh_manager: 'מנהל מקוואות',
  eruv_manager: 'מנהל עירוב', mashgiach: 'משגיח', business_manager: 'בעל עסק',
  mikveh_attendant: 'בלנית', gabbai: 'גבאי', rabbis_manager: 'ממונה על רשימת הרבנים',
};

const DEAD: Record<string, string> = {
  used: 'ההזמנה כבר נוצלה. בקש מהמזמין קישור חדש.',
  expired: 'תוקף ההזמנה פג. בקש מהמזמין קישור חדש.',
  revoked: 'ההזמנה בוטלה. פנה למזמין.',
  missing: 'הקישור אינו תקין.',
};

function redeemError(e: any): string {
  const m = String(e?.message ?? '');
  if (m.includes('invite-used')) return DEAD.used;
  if (m.includes('invite-expired')) return DEAD.expired;
  if (m.includes('invite-revoked')) return DEAD.revoked;
  if (m.includes('invite-missing')) return DEAD.missing;
  if (m.includes('invite-account-is-admin')) return 'חשבון זה כבר מוגדר כמנהל עיר, ולא ניתן לשנותו בקישור.';
  return 'לא הצלחנו להפעיל את ההזמנה. נסה שוב.';
}

const input = 'w-full px-4 py-2.5 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400';

export default function InvitePage() {
  const { token = '' } = useParams<{ token: string }>();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => onAuthStateChanged(auth, (u) => setUser(u && !u.isAnonymous ? u : null)), []);
  useEffect(() => {
    httpsCallable<{ token: string }, Preview>(fns, 'getInvite')({ token })
      .then((r) => setPreview(r.data))
      .catch(() => setLoadFailed(true));
  }, [token]);

  const pw = checkPassword(password, { name, email });

  /** Profile document in the shape the mobile app writes (createUserDoc). */
  async function ensureProfile(u: User, displayName?: string) {
    const ref = doc(db, 'users', u.uid);
    if ((await getDoc(ref)).exists()) return;
    const cityId = preview?.cityId ?? '';
    await setDoc(ref, {
      uid: u.uid, email: u.email, displayName: displayName ?? u.displayName ?? '',
      photoURL: u.photoURL ?? null, cityId, homeCityId: cityId, role: 'user',
      managedSynagogueIds: [], managedRestaurantIds: [], createdAt: serverTimestamp(),
    });
  }

  async function redeem(u: User, displayName?: string) {
    await ensureProfile(u, displayName);
    await httpsCallable(fns, 'redeemInvite')({ token });
    // Full load: AuthContext reads the profile only when the sign-in changes,
    // and the console must start with the roles that were just granted.
    window.location.assign(import.meta.env.BASE_URL);
  }

  async function run(fn: () => Promise<void>) {
    setError(''); setBusy(true);
    try { await fn(); }
    catch (e: any) {
      const c = e?.code as string | undefined;
      setError(
        c === 'auth/email-already-in-use' ? 'כתובת המייל כבר רשומה — עבור ל"כבר יש לי חשבון".'
        : c === 'auth/invalid-credential' ? 'אימייל או סיסמה שגויים'
        : c === 'auth/invalid-email' ? 'כתובת אימייל לא תקינה'
        : c === 'auth/popup-closed-by-user' || c === 'auth/cancelled-popup-request' ? ''
        : c === 'auth/popup-blocked' ? 'החלון נחסם — אפשר חלונות קופצים ונסה שוב'
        : c?.startsWith('auth/') ? 'שגיאה בהתחברות'
        : redeemError(e));
    } finally { setBusy(false); }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      if (mode === 'register') {
        if (!name.trim()) { setError('יש למלא שם'); return; }
        if (!pw.ok) { setError(pw.error ?? 'הסיסמה אינה עומדת בדרישות'); return; }
        const { user: u } = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(u, { displayName: name.trim() });
        sendEmailVerification(u).catch(() => {});
        await redeem(u, name.trim());
      } else {
        const { user: u } = await signInWithEmailAndPassword(auth, email.trim(), password);
        await redeem(u);
      }
    });
  }

  const google = () => run(async () => {
    const { user: u } = await signInWithPopup(auth, new GoogleAuthProvider());
    await redeem(u);
  });

  const open = preview?.state === 'open';

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#1B3A6B] to-[#0f2347] flex items-center justify-center p-4" dir="rtl">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm p-8">
        <div className="text-center mb-6">
          <img src={`${import.meta.env.BASE_URL}logo.png`} alt="קהילה" className="h-16 w-16 rounded-2xl mx-auto mb-2 shadow-md" />
          <div className="text-2xl font-black text-[#1B3A6B]">קהילה</div>
        </div>

        {!preview && !loadFailed && <div className="text-center text-slate-400 text-sm">טוען הזמנה...</div>}
        {loadFailed && <div className="text-center text-slate-600 text-sm">לא הצלחנו לטעון את ההזמנה. בדוק חיבור ונסה שוב.</div>}
        {preview && !open && <div className="text-center text-slate-600 text-sm">{DEAD[preview.state]}</div>}

        {open && (
          <>
            <div className="text-center mb-5">
              <div className="font-bold text-[#1B3A6B] text-lg">הוזמנת לנהל</div>
              {preview.invitedBy && <div className="text-xs text-slate-400">על ידי {preview.invitedBy}</div>}
              <div className="mt-3 text-sm text-slate-700">
                <div><span className="text-slate-400">עיר: </span>{preview.cityName}</div>
                <div><span className="text-slate-400">תפקיד: </span>{(preview.roles ?? []).map((r) => ROLE_LABELS[r] ?? r).join(', ')}</div>
                {(preview.assigned ?? []).map((g) => (
                  <div key={g.kind}><span className="text-slate-400">אחראי על {g.kind}: </span>{g.names.join(', ')}</div>
                ))}
              </div>
            </div>

            {user ? (
              <div className="flex flex-col gap-3">
                <div className="text-sm text-slate-600 text-center">התפקיד יתווסף לחשבון <b dir="ltr">{user.email}</b></div>
                {error && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl border border-red-100">{error}</div>}
                <button disabled={busy} onClick={() => run(() => redeem(user))}
                  className="w-full bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-60">
                  {busy ? 'מפעיל...' : 'הפעל את התפקיד'}
                </button>
                <button onClick={() => signOut(auth)} className="text-xs text-blue-600 hover:underline">זה לא החשבון שלי — החלף</button>
              </div>
            ) : (
              <form onSubmit={submit} className="flex flex-col gap-3">
                {mode === 'register' && (
                  <input className={input} placeholder="שם מלא" value={name} onChange={(e) => setName(e.target.value)} required />
                )}
                <input className={input} type="email" dir="ltr" placeholder="your@email.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
                <input className={input} type="password" dir="ltr" placeholder={mode === 'register' ? 'סיסמה (אנגלית, 8+ תווים, ספרה ותו מיוחד)' : 'סיסמה'} value={password} onChange={(e) => setPassword(e.target.value)} required />
                {error && <div className="bg-red-50 text-red-600 text-sm px-4 py-2.5 rounded-xl border border-red-100">{error}</div>}
                <button type="submit" disabled={busy}
                  className="w-full bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm disabled:opacity-60">
                  {busy ? 'רגע...' : mode === 'register' ? 'הרשמה וקבלת התפקיד' : 'התחברות וקבלת התפקיד'}
                </button>
                <div className="flex items-center gap-3 text-xs text-slate-400">
                  <span className="flex-1 h-px bg-slate-200" />או<span className="flex-1 h-px bg-slate-200" />
                </div>
                <button type="button" onClick={google} disabled={busy}
                  className="w-full border border-slate-200 text-slate-700 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-50 disabled:opacity-60">
                  המשך עם Google
                </button>
                <button type="button" className="text-xs text-blue-600 hover:underline"
                  onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError(''); }}>
                  {mode === 'register' ? 'כבר יש לי חשבון' : 'אין לי חשבון — הרשמה'}
                </button>
              </form>
            )}
          </>
        )}
      </div>
    </div>
  );
}
