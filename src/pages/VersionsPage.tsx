import { useCallback, useEffect, useState } from 'react';
import { collection, deleteField, doc, getDoc, getDocs, query, setDoc, serverTimestamp, Timestamp, updateDoc, where } from 'firebase/firestore';
import { Smartphone, RefreshCw, X } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import { appConfirm } from '../utils/dialogs';

/**
 * Which app builds are in use, and which are still allowed.
 *
 * config/appVersion is read live by the app: below minBuild it shows a blocking
 * update screen, below latestBuild it offers the update once. appInstalls holds
 * one record per installation, written by builds that include the reporting.
 *
 * The page is laid out as the release pipeline every build goes through, the
 * Play tracks in order (kehila-app docs/release-protocol.md):
 *   internal → closed (Alpha) → open (Beta) → production.
 * A stage may lag behind the one before it but never run ahead of it, so a
 * build cannot reach testers or the public without passing the earlier
 * stages; "promote" copies the previous stage's build, as Play's own Promote
 * release does.
 *
 * An account whose users/{uid}.releaseGroup names a testing stage is offered
 * that stage's build (androidGroups.<group>.latestBuild) when it is newer than
 * production's, and an earlier stage's members also get the later stages'.
 * Putting someone in a group here only decides what the app offers them: the
 * store shows a testing build only to Google accounts on that track's tester
 * list in the Play Console.
 */

const ACTIVE_DAYS = 30;

interface Saved { minBuild: number; latestBuild: number; message: string; updatedAt?: Date; updatedBy?: string }
interface BuildRow { build: number; devices: number }

type Group = 'internal' | 'closed' | 'open';
const GROUPS: { key: Group; label: string; track: string; members: string }[] = [
  { key: 'internal', label: 'בדיקה פנימית',  track: 'Internal testing',        members: 'הצוות. ללא סקירה של גוגל, זמינה תוך דקות.' },
  { key: 'closed',   label: 'קבוצות סגורות', track: 'Closed testing · Alpha',  members: 'רשימת מיילים סגורה (גבאים, מתנדבים). עוברת סקירה.' },
  { key: 'open',     label: 'בטא פתוחה',     track: 'Open testing · Beta',     members: 'כל מי שמצטרף מדף האפליקציה בחנות. עוברת סקירה.' },
];
const emptyGroups = <T,>(v: () => T) => Object.fromEntries(GROUPS.map(g => [g.key, v()])) as Record<Group, T>;
interface GroupSaved { latestBuild: number; message: string }
interface Member { uid: string; name: string; email: string; group: Group }

const toBuild = (s: string) => {
  const n = Number(s);
  return Number.isInteger(n) && n > 0 ? n : null;
};

export default function VersionsPage() {
  const { appUser } = useAuth();
  // The same accounts the Firestore rules let write this.
  const allowed = appUser?.role === 'super_admin' || appUser?.role === 'dev';

  const [saved, setSaved]       = useState<Saved | null>(null);
  const [editor, setEditor]     = useState('');
  const [rows, setRows]         = useState<BuildRow[] | null>(null);
  const [min, setMin]           = useState('');
  const [latest, setLatest]     = useState('');
  const [message, setMessage]   = useState('');
  const [loading, setLoading]   = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving]     = useState(false);
  const [result, setResult]     = useState<{ ok: boolean; msg: string } | null>(null);
  const [savedGroups, setSavedGroups] = useState<Partial<Record<Group, GroupSaved>>>({});
  const [groupForm, setGroupForm] = useState(() => emptyGroups(() => ({ latest: '', message: '' })));
  const [members, setMembers]   = useState<Member[] | null>(null);
  const [addEmail, setAddEmail] = useState(() => emptyGroups(() => ''));
  const [memberMsg, setMemberMsg] = useState<{ ok: boolean; msg: string } | null>(null);
  const [memberBusy, setMemberBusy] = useState(false);

  const loadMembers = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, 'users'), where('releaseGroup', 'in', GROUPS.map(g => g.key))));
      setMembers(snap.docs.map(d => ({
        uid: d.id,
        name: (d.data().displayName as string) ?? '',
        email: (d.data().email as string) ?? '',
        group: d.data().releaseGroup as Group,
      })).sort((a, b) => a.name.localeCompare(b.name, 'he')));
    } catch {
      setMembers(null);
    }
  }, []);

  const load = useCallback(async () => {
    try {
      const snap = await getDoc(doc(db, 'config', 'appVersion'));
      const data = snap.data();
      const a = data?.android;
      // The document may have been typed by hand, strings and all.
      const next: Saved | null = a ? {
        minBuild: Number(a.minBuild) || 0,
        latestBuild: Number(a.latestBuild) || 0,
        message: typeof a.message === 'string' ? a.message : '',
        updatedAt: (data?.updatedAt as Timestamp | undefined)?.toDate?.(),
        updatedBy: data?.updatedBy,
      } : null;
      setSaved(next);
      setMin(next?.minBuild ? String(next.minBuild) : '');
      setLatest(next?.latestBuild ? String(next.latestBuild) : '');
      setMessage(next?.message ?? '');
      const g = data?.androidGroups ?? {};
      const nextGroups: Partial<Record<Group, GroupSaved>> = {};
      for (const { key } of GROUPS) {
        const build = Number(g[key]?.latestBuild) || 0;
        if (build) nextGroups[key] = { latestBuild: build, message: typeof g[key]?.message === 'string' ? g[key].message : '' };
      }
      setSavedGroups(nextGroups);
      setGroupForm(Object.fromEntries(GROUPS.map(({ key }) => [key, {
        latest: nextGroups[key] ? String(nextGroups[key].latestBuild) : '',
        message: nextGroups[key]?.message ?? '',
      }])) as Record<Group, { latest: string; message: string }>);
      loadMembers();
      setEditor('');
      if (next?.updatedBy) {
        getDoc(doc(db, 'users', next.updatedBy))
          .then(u => setEditor((u.data()?.displayName as string) ?? ''))
          .catch(() => {});
      }

      const since = Timestamp.fromMillis(Date.now() - ACTIVE_DAYS * 24 * 60 * 60 * 1000);
      const installs = await getDocs(query(collection(db, 'appInstalls'), where('lastSeenAt', '>=', since)));
      const counts = new Map<number, number>();
      installs.docs.forEach(d => {
        const build = d.data().build as number;
        counts.set(build, (counts.get(build) ?? 0) + 1);
      });
      setRows([...counts].map(([build, devices]) => ({ build, devices })).sort((x, y) => y.build - x.build));
      setLoadError('');
    } catch (e) {
      setRows(null);
      setLoadError(e instanceof Error ? e.message : 'בעיה לא ידועה');
    }
    setLoading(false);
  }, [loadMembers]);

  // Every state change in load() follows an await; the lint rule cannot see that.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (allowed) load(); }, [allowed, load]);

  const refresh = () => { setLoading(true); load(); };

  if (!allowed) return <div className="p-4 sm:p-6 lg:p-8 text-slate-500 text-sm" dir="rtl">הדף זמין למנהלי על בלבד.</div>;

  const minN = toBuild(min);
  const latestN = toBuild(latest);
  const error = !min && !latest ? ''
    : minN === null || latestN === null ? 'יש להזין מספרים שלמים וחיוביים בשני השדות.'
    : minN > latestN ? 'גרסת המינימום לא יכולה להיות גבוהה מהגרסה האחרונה.'
    : '';
  // A group's field may be left empty: its members then get production's offer.
  const groupBuild = (k: Group) => groupForm[k].latest ? toBuild(groupForm[k].latest) : 0;
  const groupError = GROUPS.some(g => groupBuild(g.key) === null) ? 'גרסת קבוצה חייבת להיות מספר שלם וחיובי, או ריקה.' : '';
  // The pipeline: no stage ahead of the nearest earlier stage in use.
  const stages: { label: string; build: number | null }[] = [
    ...GROUPS.map(g => ({ label: g.label, build: groupBuild(g.key) || null })),
    { label: 'ייצור', build: latestN },
  ];
  let pipelineError = '';
  for (let i = 1, prev: { label: string; build: number | null } | null = stages[0].build ? stages[0] : null; i < stages.length; i++) {
    const st = stages[i];
    if (!st.build) continue;
    if (prev?.build && st.build > prev.build && !pipelineError) {
      pipelineError = `${st.label}: גרסה ${st.build} עוד לא עברה ב${prev.label} (שם ${prev.build}). כל גרסה עוברת קודם בשלבים שלפניה.`;
    }
    prev = st;
  }
  const valid = minN !== null && latestN !== null && !error && !groupError && !pipelineError;
  /** The build to promote into stage i: the nearest earlier stage in use. */
  const promoteFrom = (i: number) => stages.slice(0, i).reverse().find(x => x.build)?.build ?? null;
  const groupsChanged = GROUPS.some(({ key }) =>
    (groupBuild(key) || 0) !== (savedGroups[key]?.latestBuild ?? 0)
    || (groupBuild(key) ? groupForm[key].message.trim() !== (savedGroups[key]?.message ?? '') : false));
  const changed = valid && (minN !== saved?.minBuild || latestN !== saved?.latestBuild || message.trim() !== saved?.message || groupsChanged);

  const total = rows?.reduce((sum, r) => sum + r.devices, 0) ?? 0;
  const blocked = valid ? rows?.filter(r => r.build < minN).reduce((sum, r) => sum + r.devices, 0) ?? 0 : 0;
  const upToDate = saved?.latestBuild ? rows?.filter(r => r.build >= saved.latestBuild).reduce((sum, r) => sum + r.devices, 0) ?? 0 : 0;
  // Nobody reporting the new latest build yet may mean it is not in the store.
  const unseenLatest = valid && latestN !== saved?.latestBuild && !!rows?.length && latestN > rows[0].build;

  async function save() {
    if (!valid || !appUser) return;
    const raisesMin = minN > (saved?.minBuild ?? 0);
    if (raisesMin && !(await appConfirm({
      title: 'העלאת הגרסה המינימלית',
      confirmLabel: 'לחסום גרסאות ישנות',
      danger: true,
      message:
        `כל מי שמותקנת אצלו גרסה נמוכה מ-${minN} ייחסם עד שיעדכן.\n`
        + (rows ? `לפי הדיווחים: ${blocked} מתוך ${total} מכשירים פעילים.\n` : 'נתוני המכשירים לא נטענו.\n')
        + `ודאו שגרסה ${latestN} כבר זמינה לכולם ב-Google Play.`,
    }))) return;

    setSaving(true);
    setResult(null);
    try {
      const androidGroups: Partial<Record<Group, { latestBuild: number; message?: string }>> = {};
      for (const { key } of GROUPS) {
        const build = groupBuild(key);
        const msg = groupForm[key].message.trim();
        if (build) androidGroups[key] = { latestBuild: build, ...(msg ? { message: msg } : {}) };
      }
      await setDoc(doc(db, 'config', 'appVersion'), {
        android: { minBuild: minN, latestBuild: latestN, ...(message.trim() ? { message: message.trim() } : {}) },
        ...(Object.keys(androidGroups).length ? { androidGroups } : {}),
        updatedAt: serverTimestamp(),
        updatedBy: appUser.uid,
      });
      await load();
      setResult({ ok: true, msg: 'נשמר. אפליקציות פתוחות מתעדכנות מיד.' });
    } catch (e) {
      setResult({ ok: false, msg: `השמירה נכשלה: ${e instanceof Error ? e.message : 'בעיה לא ידועה'}` });
    }
    setSaving(false);
  }

  async function addMember(group: Group) {
    const email = addEmail[group].trim();
    if (!email) return;
    setMemberBusy(true);
    setMemberMsg(null);
    try {
      const snap = await getDocs(query(collection(db, 'users'), where('email', 'in', [...new Set([email, email.toLowerCase()])])));
      if (snap.empty) {
        setMemberMsg({ ok: false, msg: `לא נמצא משתמש עם המייל ${email}. הוא צריך להתחבר לאפליקציה פעם אחת לפחות.` });
      } else {
        await Promise.all(snap.docs.map(d => updateDoc(d.ref, { releaseGroup: group })));
        setAddEmail(a => ({ ...a, [group]: '' }));
        setMemberMsg({ ok: true, msg: `${email} נוסף לקבוצה "${GROUPS.find(g => g.key === group)!.label}". ודא שהמייל הזה גם ברשימת הבודקים ב-Play Console.` });
        await loadMembers();
      }
    } catch (e) {
      setMemberMsg({ ok: false, msg: `ההוספה נכשלה: ${e instanceof Error ? e.message : 'בעיה לא ידועה'}` });
    }
    setMemberBusy(false);
  }

  async function removeMember(m: Member) {
    setMemberBusy(true);
    setMemberMsg(null);
    try {
      await updateDoc(doc(db, 'users', m.uid), { releaseGroup: deleteField() });
      await loadMembers();
    } catch (e) {
      setMemberMsg({ ok: false, msg: `ההסרה נכשלה: ${e instanceof Error ? e.message : 'בעיה לא ידועה'}` });
    }
    setMemberBusy(false);
  }

  /** What a build gets under the numbers in the form (the saved ones until edited). */
  function status(build: number) {
    if (!valid) return { label: '—', tone: 'bg-slate-100 text-slate-500' };
    if (build < minN) return { label: 'חסומה', tone: 'bg-red-100 text-red-700' };
    if (build < latestN) return { label: 'מוצע עדכון', tone: 'bg-amber-100 text-amber-700' };
    return { label: 'מעודכנת', tone: 'bg-emerald-100 text-emerald-700' };
  }

  const field = 'w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/30';
  const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-5';

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl mx-auto w-full" dir="rtl">
      <div className="flex items-center gap-3 mb-8">
        <div className="w-10 h-10 rounded-xl bg-[#1B3A6B]/10 flex items-center justify-center">
          <Smartphone size={20} className="text-[#1B3A6B]" />
        </div>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-slate-800">גרסאות האפליקציה</h1>
          <p className="text-slate-400 text-sm">עדכון חובה, עדכון מומלץ והגרסאות שבשימוש (אנדרואיד)</p>
        </div>
        <button onClick={refresh} disabled={loading} className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-800 disabled:opacity-50">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          רענון
        </button>
      </div>

      {loadError && <div className="mb-4 rounded-xl bg-red-50 text-red-700 text-sm px-4 py-3">הטעינה נכשלה: {loadError}</div>}

      <div className={`${card} mb-6 space-y-4`}>
        <div>
          <h2 className="text-sm font-semibold text-slate-700 mb-1">מסלול השחרור</h2>
          <p className="text-xs text-slate-400">
            כל גרסה עוברת לפי הסדר, כמו ב-Play Console: פנימית ← סגורה ← פתוחה ← ייצור. מעדכנים מספר כאן רק אחרי שהגרסה זמינה במסלול ב-Play,
            אחרת האפליקציה תשלח אנשים לחנות שאין בה עדכון. שלב בדיקה ריק = חבריו מקבלים את מה שמקבלים כולם.
          </p>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
          {GROUPS.map((g, i) => {
            const from = promoteFrom(i);
            return (
              <div key={g.key} className="rounded-xl border border-slate-100 bg-slate-50/50 p-3 space-y-2">
                <div>
                  <div className="text-sm font-semibold text-slate-700">{i + 1}. {g.label}</div>
                  <div className="text-[11px] text-slate-400" dir="ltr">{g.track}</div>
                </div>
                <input type="number" min={1} value={groupForm[g.key].latest} placeholder="—"
                  onChange={e => setGroupForm(f => ({ ...f, [g.key]: { ...f[g.key], latest: e.target.value } }))} className={field} />
                <input value={groupForm[g.key].message} placeholder="הודעה (לא חובה)"
                  onChange={e => setGroupForm(f => ({ ...f, [g.key]: { ...f[g.key], message: e.target.value } }))} className={field} />
                {from !== null && String(from) !== groupForm[g.key].latest && (
                  <button type="button" onClick={() => setGroupForm(f => ({ ...f, [g.key]: { ...f[g.key], latest: String(from) } }))}
                    className="text-xs font-semibold text-[#1B3A6B] hover:underline">קידום {from} לכאן ←</button>
                )}
                <div className="text-[11px] text-slate-400">{g.members}</div>
              </div>
            );
          })}
          <div className="rounded-xl border border-[#1B3A6B]/20 bg-[#1B3A6B]/5 p-3 space-y-2">
            <div>
              <div className="text-sm font-semibold text-slate-700">{GROUPS.length + 1}. ייצור</div>
              <div className="text-[11px] text-slate-400" dir="ltr">Production</div>
            </div>
            <label className="block">
              <span className="text-xs text-slate-500 block mb-1">גרסה אחרונה בחנות</span>
              <input type="number" min={1} value={latest} onChange={e => setLatest(e.target.value)} className={field} />
            </label>
            {promoteFrom(GROUPS.length) !== null && String(promoteFrom(GROUPS.length)) !== latest && (
              <button type="button" onClick={() => setLatest(String(promoteFrom(GROUPS.length)))}
                className="text-xs font-semibold text-[#1B3A6B] hover:underline">קידום {promoteFrom(GROUPS.length)} לכאן ←</button>
            )}
            <label className="block">
              <span className="text-xs text-slate-500 block mb-1">גרסת מינימום (חסימה)</span>
              <input type="number" min={1} value={min} onChange={e => setMin(e.target.value)} className={field} />
            </label>
            <div className="text-[11px] text-slate-400">כולם. מתחת לגרסה האחרונה מוצע עדכון פעם אחת, מתחת למינימום האפליקציה חסומה.</div>
          </div>
        </div>
        <label className="block">
          <span className="text-sm font-semibold text-slate-700 mb-2 block">הודעה לכולם (ייצור, לא חובה)</span>
          <textarea rows={2} value={message} onChange={e => setMessage(e.target.value)} className={field}
            placeholder="ריק = נוסח ברירת המחדל של האפליקציה" />
        </label>
        {groupError && <div className="text-sm text-red-600">{groupError}</div>}
        {pipelineError && <div className="text-sm text-red-600">{pipelineError}</div>}

        {error && <div className="text-sm text-red-600">{error}</div>}
        {unseenLatest && <div className="text-sm text-amber-700">אף מכשיר עדיין לא דיווח על גרסה {latestN}. ודא שהיא זמינה בחנות.</div>}
        {changed && blocked > 0 && <div className="text-sm text-red-600">{blocked} מתוך {total} מכשירים פעילים ייחסמו.</div>}
        {result && <div className={`text-sm ${result.ok ? 'text-emerald-700' : 'text-red-600'}`}>{result.msg}</div>}

        <div className="flex items-center justify-between gap-4">
          <span className="text-xs text-slate-400">
            {saved?.updatedAt
              ? `עודכן ב-${saved.updatedAt.toLocaleString('he-IL')}${editor ? ` על ידי ${editor}` : ''}`
              : saved ? '' : loading ? '' : 'עדיין לא הוגדר: אף משתמש לא מקבל הודעת עדכון.'}
          </span>
          <button onClick={save} disabled={!changed || saving || loading || !!loadError}
            className="bg-[#1B3A6B] text-white text-sm font-semibold rounded-xl px-6 py-2.5 disabled:opacity-40">
            {saving ? 'שומר...' : 'שמירה'}
          </button>
        </div>
      </div>

      <div className={`${card} mb-6`}>
        <h2 className="text-sm font-semibold text-slate-700 mb-1">חברי הקבוצות</h2>
        <p className="text-xs text-slate-400 mb-4">
          לפי המייל שאיתו המשתמש מחובר לאפליקציה. כל אדם בקבוצה אחת: המוקדמת ביותר שהוא רשום אליה ב-Play, כי שם הוא מקבל את הגרסה.
          כדי שהעדכון באמת יופיע לו בחנות, אותו מייל צריך להיות ברשימת הבודקים של המסלול ב-Play Console ולאשר את קישור ההצטרפות (בבטא הפתוחה: להצטרף מדף האפליקציה בחנות).
        </p>
        {memberMsg && <div className={`text-sm mb-3 ${memberMsg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{memberMsg.msg}</div>}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {GROUPS.map(g => {
            const list = members?.filter(m => m.group === g.key) ?? [];
            return (
              <div key={g.key}>
                <div className="text-sm font-semibold text-slate-700 mb-2">{g.label} ({list.length})</div>
                <form className="flex gap-2 mb-3" onSubmit={e => { e.preventDefault(); addMember(g.key); }}>
                  <input type="email" dir="ltr" value={addEmail[g.key]} placeholder="email@gmail.com"
                    onChange={e => setAddEmail(a => ({ ...a, [g.key]: e.target.value }))} className={field} />
                  <button type="submit" disabled={memberBusy || !addEmail[g.key].trim()}
                    className="bg-[#1B3A6B] text-white text-sm font-semibold rounded-xl px-4 disabled:opacity-40 shrink-0">הוספה</button>
                </form>
                {members === null ? <div className="text-sm text-slate-400">{loading ? 'טוען...' : 'הרשימה לא נטענה.'}</div>
                  : !list.length ? <div className="text-sm text-slate-400">אין חברים.</div>
                  : (
                    <ul className="space-y-1">
                      {list.map(m => (
                        <li key={m.uid} className="flex items-center gap-2 text-sm text-slate-700 bg-slate-50 rounded-lg px-3 py-2">
                          <span className="flex-1 min-w-0 truncate">{m.name || '—'} <span className="text-slate-400" dir="ltr">{m.email}</span></span>
                          <button onClick={() => removeMember(m)} disabled={memberBusy} title="הסרה מהקבוצה"
                            className="text-slate-400 hover:text-red-600 disabled:opacity-40"><X size={14} /></button>
                        </li>
                      ))}
                    </ul>
                  )}
              </div>
            );
          })}
        </div>
      </div>

      <div className={card}>
        <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1">
          <h2 className="text-sm font-semibold text-slate-700">מכשירים פעילים ב-{ACTIVE_DAYS} הימים האחרונים: {total}</h2>
          {total > 0 && !!saved?.latestBuild && (
            <span className="text-sm text-slate-500">{Math.round(upToDate / total * 100)}% בגרסה {saved.latestBuild} ומעלה</span>
          )}
        </div>
        <p className="text-xs text-slate-400 mb-4">
          נספרות רק גרסאות שמדווחות על עצמן. מכשירים עם גרסאות ישנות יותר אינם מופיעים, ועדכון חובה לא ישפיע על מי שאין לו את מנגנון העדכון.
        </p>
        {loading ? <div className="text-sm text-slate-400">טוען...</div>
          : !rows?.length ? <div className="text-sm text-slate-400">{loadError ? 'אין נתונים.' : 'עדיין אין דיווחים.'}</div>
          : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-slate-400 text-right border-b border-slate-100">
                  <th className="py-2 font-medium">גרסה</th>
                  <th className="py-2 font-medium">מכשירים</th>
                  <th className="py-2 font-medium w-1/2">חלק</th>
                  <th className="py-2 font-medium">מצב</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => {
                  const share = Math.round(r.devices / total * 100);
                  const st = status(r.build);
                  return (
                    <tr key={r.build} className="border-b border-slate-50 text-slate-700">
                      <td className="py-2.5 font-semibold">{r.build}</td>
                      <td className="py-2.5">{r.devices}</td>
                      <td className="py-2.5">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div className="h-full bg-[#1B3A6B]" style={{ width: `${share}%` }} />
                          </div>
                          <span className="text-xs text-slate-400 w-10">{share}%</span>
                        </div>
                      </td>
                      <td className="py-2.5"><span className={`text-xs font-semibold rounded-full px-2.5 py-1 ${st.tone}`}>{st.label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
      </div>
    </div>
  );
}
