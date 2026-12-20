import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import Modal from './Modal';
import MemorialsCard from './MemorialsCard';
import BoardItemsCard from './BoardItemsCard';
import ExpensesSection from './ExpensesSection';
import ScreensSection from './ScreensSection';
import WeeklyTasks from './WeeklyTasks';
import { inp, lbl } from './formStyles';
import { appConfirm, appAlert, appError } from '../utils/dialogs';
import {
  type Charge, type ChargeKind, type CommunityMember, type CommunityMessage, type PaidMethod, type Payment,
  CHARGE_KINDS, PAID_METHODS, addCharge, addManualMember, approveAndMerge, chargeDate, chargesTotal, deleteCharge,
  editPaidCharge, isCommunityAdmin, isOutstanding, isSelfReported, lastShabbat, nameTaken, parashaLabel, parseGroups,
  removeMember, sendCommunityMessage, sendPaymentReminder, setChargeStatus, setMemberStatus, shabbatOf, shekels,
  toAgorot, toDateKey, updateMember, watchCharges, watchMembers, watchMessages,
} from '../utils/community';

type Section = 'tasks' | 'members' | 'messages' | 'charges' | 'memorials' | 'expenses' | 'board' | 'screens';
const SECTIONS: { key: Section; label: string }[] = [
  { key: 'tasks', label: 'לשבת' },
  { key: 'members', label: 'מתפללים' }, { key: 'messages', label: 'הודעות' }, { key: 'charges', label: 'עליות, נדרים ותשלומים' },
  { key: 'memorials', label: 'אזכרות' },
  { key: 'board', label: 'שמחות והקדשות' },
  { key: 'expenses', label: 'הוצאות' },
  { key: 'screens', label: 'מסכים' },
];

const btn = 'px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-40';
const primary = `${btn} bg-[#1B3A6B] text-white`;
const outline = `${btn} border border-slate-200 text-slate-600 hover:bg-slate-50`;
const danger = `${btn} text-red-600 hover:bg-red-50`;
const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-4';
const chipCls = (on: boolean) =>
  `px-3 py-1 rounded-full text-xs border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B] font-semibold' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`;

/**
 * Runs a synagogue's community from the console, as the app does: join
 * requests, members, messages and charges. Only the accounts named in
 * private/community.adminUids may; the rules enforce that, and this checks it
 * first so anyone else sees a plain refusal and not a list of failed reads.
 */
export default function CommunityManager({ synagogueId }: { synagogueId: string }) {
  const { firebaseUser } = useAuth();
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [section, setSection] = useState<Section>('tasks');
  const [members, setMembers] = useState<CommunityMember[] | null>(null);
  const [messages, setMessages] = useState<CommunityMessage[]>([]);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!firebaseUser) return;
    let off = false;
    isCommunityAdmin(synagogueId, firebaseUser.uid).then((ok) => { if (!off) setAllowed(ok); });
    return () => { off = true; };
  }, [synagogueId, firebaseUser]);

  useEffect(() => {
    if (!allowed) return;
    const offs = [
      watchMembers(synagogueId, setMembers, () => setDenied(true)),
      watchMessages(synagogueId, setMessages),
      watchCharges(synagogueId, setCharges),
    ];
    return () => offs.forEach((f) => f());
  }, [synagogueId, allowed]);

  if (allowed === null) return <p className="text-sm text-slate-400">טוען...</p>;
  if (!allowed || denied) {
    return <p className="text-sm text-slate-500">אין לחשבון הזה הרשאה לנהל את הקהילה. ההרשאה ניתנת על ידי מנהל המערכת.</p>;
  }
  if (!members) return <p className="text-sm text-slate-400">טוען...</p>;

  const pendingJoin = members.filter((m) => m.status === 'pending').length;
  const pendingReports = charges.filter((c) => c.status === 'reported').length;
  return (
    <div className="max-w-4xl">
      <div className="flex gap-1 mb-4 flex-wrap">
        {SECTIONS.map((s) => (
          <button key={s.key} type="button" onClick={() => setSection(s.key)} className={chipCls(section === s.key)}>
            {s.label}
            {s.key === 'members' && pendingJoin > 0 && ` (${pendingJoin})`}
            {s.key === 'charges' && pendingReports > 0 && ` (${pendingReports})`}
          </button>
        ))}
      </div>
      {section === 'tasks' && <WeeklyTasks synId={synagogueId} pendingJoin={pendingJoin} reported={pendingReports} open={charges.filter((c) => c.status === 'open').length} onGo={setSection} />}
      {section === 'expenses' && <ExpensesSection synId={synagogueId} uid={firebaseUser!.uid} />}
      {section === 'board' && <BoardItemsCard synagogueId={synagogueId} />}
      {section === 'screens' && <ScreensSection synId={synagogueId} />}
      {section === 'memorials' && <MemorialsCard synagogueId={synagogueId} />}
      {section === 'members' && <MembersSection synId={synagogueId} members={members} />}
      {section === 'messages' && <MessagesSection synId={synagogueId} members={members} messages={messages} />}
      {section === 'charges' && <ChargesSection synId={synagogueId} members={members} charges={charges} uid={firebaseUser!.uid} />}
    </div>
  );
}

// ── Members ───────────────────────────────────────────────────────────────────

type Editing = { id: string | null; name: string; phone: string; groups: string };

export function MembersSection({ synId, members }: { synId: string; members: CommunityMember[] }) {
  const pending = members.filter((m) => m.status === 'pending');
  const active = members.filter((m) => m.status === 'active');
  const manual = active.filter((m) => m.source === 'manual');
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const groupNames = useMemo(() => [...new Set(active.flatMap((m) => m.groups))].sort((a, b) => a.localeCompare(b, 'he')), [active]);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [merging, setMerging] = useState<CommunityMember | null>(null);
  const q = search.trim();
  const shown = active.filter((m) => `${m.displayName} ${m.phone}`.includes(q) && (!group || m.groups.includes(group)));
  const fail = (e: unknown) => appError(e, 'הפעולה נכשלה');

  async function save() {
    if (!editing?.name.trim()) return;
    const name = editing.name.trim().slice(0, 60);
    const phone = editing.phone.trim().slice(0, 20);
    if (nameTaken(members, name, editing.id)) {
      appAlert(`כבר יש מתפלל בשם ${name}. הוסיפו תוספת ייחודית, למשל "${name} נץ".`);
      return;
    }
    try {
      if (editing.id) await updateMember(synId, editing.id, { displayName: name, phone, groups: parseGroups(editing.groups) });
      else await addManualMember(synId, name, phone, parseGroups(editing.groups));
      setEditing(null);
    } catch (e) { fail(e); }
  }

  async function remove() {
    if (!editing?.id) return;
    if (!(await appConfirm({ title: 'הסרה מהקהילה', message: `להסיר את ${editing.name}?`, confirmLabel: 'הסרה', danger: true }))) return;
    try { await removeMember(synId, editing.id); setEditing(null); } catch (e) { fail(e); }
  }

  return (
    <div className="space-y-4">
      {pending.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-2">בקשות הצטרפות ({pending.length})</h3>
          <div className="space-y-2">
            {pending.map((m) => (
              <div key={m.id} className={`${card} flex items-center gap-3 flex-wrap`}>
                <div className="flex-1 min-w-40">
                  <div className="text-sm font-semibold text-slate-800">{m.displayName}</div>
                  {m.phone && <div className="text-xs text-slate-500" dir="ltr">{m.phone}</div>}
                </div>
                <button className={primary} onClick={() => setMemberStatus(synId, m.id, 'active').catch(fail)}>אישור</button>
                {manual.length > 0 && <button className={outline} onClick={() => setMerging(m)}>איחוד עם רשום</button>}
                <button className={outline} onClick={() => setMemberStatus(synId, m.id, 'rejected').catch(fail)}>דחייה</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center gap-3 flex-wrap">
        <h3 className="text-sm font-semibold text-slate-700">מתפללים ({active.length})</h3>
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="חיפוש לפי שם או טלפון"
          className="border border-slate-200 rounded-lg px-3 py-1.5 text-sm w-56" />
        <button className={`${primary} mr-auto`} onClick={() => setEditing({ id: null, name: '', phone: '', groups: '' })}>+ הוספה ידנית</button>
      </div>
      {groupNames.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="סינון לפי קבוצה">
          <button type="button" aria-pressed={!group} className={chipCls(!group)} onClick={() => setGroup('')}>הכל ({active.length})</button>
          {groupNames.map((g) => (
            <button key={g} type="button" aria-pressed={group === g} className={chipCls(group === g)} onClick={() => setGroup(group === g ? '' : g)}>
              {g} ({active.filter((m) => m.groups.includes(g)).length})
            </button>
          ))}
        </div>
      )}
      <div className="space-y-2">
        {shown.map((m) => (
          <button key={m.id} type="button" onClick={() => setEditing({ id: m.id, name: m.displayName, phone: m.phone, groups: m.groups.join(', ') })}
            className={`${card} w-full text-start hover:border-slate-300 flex items-center gap-3`}>
            <span className="flex-1">
              <span className="block text-sm font-semibold text-slate-800">{m.displayName}</span>
              <span className="block text-xs text-slate-500">{[m.phone, ...m.groups, m.uid ? '' : 'ללא אפליקציה'].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        ))}
        {active.length === 0 && <p className="text-sm text-slate-500">עדיין אין מתפללים. שתפו את ברקוד בית הכנסת או הוסיפו ידנית.</p>}
        {active.length > 0 && shown.length === 0 && <p className="text-sm text-slate-500">אין מתפללים שמתאימים לחיפוש.</p>}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} size="md" title={editing?.id ? 'פרטי מתפלל' : 'הוספת מתפלל'}>
        {editing && (
          <div className="space-y-3">
            <div><label className={lbl}>שם מלא</label>
              <input className={inp} value={editing.name} maxLength={60} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></div>
            <div><label className={lbl}>טלפון</label>
              <input className={inp} dir="ltr" value={editing.phone} maxLength={20} onChange={(e) => setEditing({ ...editing, phone: e.target.value })} /></div>
            <div><label className={lbl}>קבוצות, מופרדות בפסיק (למשל: ותיקין)</label>
              <input className={inp} value={editing.groups} onChange={(e) => setEditing({ ...editing, groups: e.target.value })} /></div>
            {!editing.id && <p className="text-xs text-slate-500">הוסיפו רק מתפלל שיודע שהוא נרשם.</p>}
            <div className="flex gap-2 pt-1">
              <button className={primary} onClick={save}>שמירה</button>
              {editing.id && <button className={`${danger} mr-auto`} onClick={remove}>הסרה מהקהילה</button>}
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!merging} onClose={() => setMerging(null)} size="md" title="איחוד עם מתפלל רשום">
        <p className="text-xs text-slate-500 mb-3">הרשומה הידנית תימחק, והקבוצות והחיובים שלה יעברו אל {merging?.displayName}.</p>
        <div className="space-y-2">
          {manual.map((m) => (
            <button key={m.id} type="button" className={`${card} w-full text-start hover:border-slate-300`}
              onClick={() => { approveAndMerge(synId, merging!, m).then(() => setMerging(null)).catch(fail); }}>
              <span className="block text-sm font-semibold">{m.displayName}</span>
              {m.phone && <span className="block text-xs text-slate-500">{m.phone}</span>}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}

// ── Messages ──────────────────────────────────────────────────────────────────

function MessagesSection({ synId, members, messages }: { synId: string; members: CommunityMember[]; messages: CommunityMessage[] }) {
  const active = useMemo(() => members.filter((m) => m.status === 'active'), [members]);
  const groups = useMemo(() => [...new Set(active.flatMap((m) => m.groups))].sort(), [active]);
  const [mode, setMode] = useState<'all' | 'chosen'>('all');
  const [group, setGroup] = useState('');
  const [ids, setIds] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const reachableMembers = active.filter((m) => m.uid);
  const targetIds: string[] | null = mode === 'all' ? null : ids;
  const reach = reachableMembers.filter((m) => !targetIds || targetIds.includes(m.id)).length;

  function pickGroup(g: string) {
    setGroup(g);
    setMode('chosen');
    setIds(active.filter((m) => m.groups.includes(g)).map((m) => m.id));
  }

  async function send() {
    if (!title.trim() || !body.trim() || busy) return;
    if (mode === 'chosen' && !ids.length) { appAlert('בחרו לפחות מתפלל אחד.'); return; }
    // A message cannot be taken back, so the gabbai sees who it reaches before it goes.
    if (!(await appConfirm({ title: 'שליחת הודעה', message: `לשלוח את "${title.trim()}" ל-${reach} מתפללים עם האפליקציה?`, confirmLabel: 'שליחה', cancelLabel: 'חזרה' }))) return;
    setBusy(true);
    try {
      const res = await sendCommunityMessage(synId, title.trim(), body.trim(), targetIds);
      setTitle(''); setBody('');
      appAlert(`ההודעה נשלחה ל-${res.recipients} מתפללים.`);
    } catch (e) {
      // The function words its refusals for the gabbai (Shabbat, daily limit…).
      appError(e, 'ההודעה לא נשלחה');
    } finally { setBusy(false); }
  }

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div className="flex gap-2 flex-wrap items-center">
          <button type="button" className={chipCls(mode === 'all')} onClick={() => { setMode('all'); setGroup(''); }}>כל הקהילה</button>
          <button type="button" className={chipCls(mode === 'chosen' && !group)} onClick={() => { setMode('chosen'); setGroup(''); setIds([]); }}>מתפללים נבחרים</button>
          {groups.map((g) => (
            <button key={g} type="button" className={chipCls(group === g)} onClick={() => pickGroup(g)}>{g}</button>
          ))}
        </div>
        {mode === 'chosen' && (
          <div className="max-h-48 overflow-y-auto border border-slate-100 rounded-lg p-2 grid sm:grid-cols-2 gap-x-4">
            {reachableMembers.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm text-slate-700 py-0.5">
                <input type="checkbox" checked={ids.includes(m.id)}
                  onChange={(e) => setIds((l) => (e.target.checked ? [...l, m.id] : l.filter((x) => x !== m.id)))} />
                {m.displayName}
              </label>
            ))}
            {reachableMembers.length === 0 && <p className="text-xs text-slate-400">אין מתפללים עם האפליקציה.</p>}
          </div>
        )}
        <div><label className={lbl}>כותרת</label>
          <input className={inp} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} /></div>
        <div><label className={lbl}>תוכן ההודעה</label>
          <textarea className={`${inp} min-h-24`} value={body} maxLength={500} onChange={(e) => setBody(e.target.value)} /></div>
        <p className="text-xs text-slate-500">תגיע ל-{reach} מתפללים עם האפליקציה. אין לכתוב בהודעה סכומים או חובות של אדם.</p>
        <button className={primary} disabled={busy || !title.trim() || !body.trim()} onClick={send}>{busy ? 'שולח...' : 'שליחה'}</button>
      </div>

      {messages.length > 0 && <h3 className="text-sm font-semibold text-slate-700">הודעות שנשלחו</h3>}
      <div className="space-y-2">
        {messages.slice(0, 20).map((m) => (
          <div key={m.id} className={card}>
            <div className="text-sm font-semibold text-slate-800">{m.title}</div>
            <p className="text-sm text-slate-600 whitespace-pre-wrap">{m.body}</p>
            <div className="text-xs text-slate-400 mt-1">{m.createdAt?.toDate().toLocaleDateString('he-IL')} · {m.recipientUids.length} נמענים</div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Charges ───────────────────────────────────────────────────────────────────

type Sort = 'sum' | 'name' | 'date';
type Filters = { method: PaidMethod | ''; kind: ChargeKind | ''; parasha: string; days: number | null; min: string; max: string; sort: Sort };
const NO_FILTERS: Filters = { method: '', kind: '', parasha: '', days: null, min: '', max: '', sort: 'sum' };
const PERIODS: [number | null, string][] = [[null, 'הכל'], [7, 'שבוע'], [30, '30 יום'], [365, 'שנה']];
const SORTS: [Sort, string][] = [['sum', 'לפי סכום'], ['name', 'לפי שם'], ['date', 'לפי תאריך']];
/** From Shabbat to Tuesday what is being written down is usually from Shabbat. */
const shabbatByDefault = () => [6, 0, 1, 2].includes(new Date().getDay());

export function ChargesSection({ synId, members, charges, uid }: { synId: string; members: CommunityMember[]; charges: Charge[]; uid: string }) {
  const active = useMemo(() => members.filter((m) => m.status === 'active'), [members]);
  const [showPaid, setShowPaid] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [advanced, setAdvanced] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [paying, setPaying] = useState<Charge | null>(null);
  const [editing, setEditing] = useState<Charge | null>(null);
  const [busy, setBusy] = useState(false);
  const [opened] = useState(() => Date.now());
  const fail = (e: unknown) => appError(e, 'הפעולה נכשלה');

  const shown = useMemo(() => {
    const q = search.trim();
    const from = filters.days === null ? '' : toDateKey(new Date(opened - filters.days * 86400000));
    const min = filters.min ? toAgorot(filters.min) : 0;
    const max = filters.max ? toAgorot(filters.max) : Infinity;
    return charges.filter((c) => (showPaid ? c.status === 'paid' : isOutstanding(c))
      && (!q || c.memberName.includes(q) || c.note.includes(q) || !!c.paidNote?.includes(q))
      && (!filters.method || c.paidMethod === filters.method)
      && (!filters.kind || c.kind === filters.kind)
      && (!filters.parasha || shabbatOf(c.date) === filters.parasha)
      && c.date >= from && c.amountAgorot >= min && c.amountAgorot <= max);
  }, [charges, showPaid, search, filters, opened]);
  const narrowed = !!search.trim() || !!(filters.method || filters.kind || filters.parasha || filters.days || filters.min || filters.max);
  const weeks = useMemo(() => [...new Set(charges.map((c) => shabbatOf(c.date)))].sort().reverse().slice(0, 12), [charges]);
  const rows = useMemo(() => {
    const by = new Map<string, Charge[]>();
    shown.forEach((c) => by.set(c.memberId, [...(by.get(c.memberId) ?? []), c]));
    const latest = (list: Charge[]) => list.reduce((d, c) => (c.date > d ? c.date : d), '');
    return [...by.entries()]
      .map(([id, list]) => ({ id, list, name: list[0].memberName, total: chargesTotal(list) }))
      .sort((a, b) => (filters.sort === 'name' ? a.name.localeCompare(b.name, 'he')
        : filters.sort === 'date' ? latest(b.list).localeCompare(latest(a.list)) : b.total - a.total));
  }, [shown, filters.sort]);
  /** Members with the app who have something open: the ones a reminder can reach. */
  const remindable = useMemo(() => {
    const owing = new Set(charges.filter((c) => c.status === 'open').map((c) => c.memberId));
    return active.filter((m) => m.uid && owing.has(m.id)).map((m) => m.id);
  }, [charges, active]);

  async function remind(ids: string[]) {
    setBusy(true);
    try {
      const res = await sendPaymentReminder(synId, ids);
      appAlert(`תזכורת נשלחה ל-${res.recipients} מתפללים. הסכום לא מופיע בהתראה.`);
    } catch (e) { appError(e, 'התזכורת לא נשלחה'); } finally { setBusy(false); }
  }
  async function cancel(c: Charge) {
    if (!(await appConfirm({ title: 'ביטול חיוב', message: `לבטל את החיוב של ${c.memberName} על ${shekels(c.amountAgorot)}?`, confirmLabel: 'ביטול החיוב', cancelLabel: 'לא', danger: true }))) return;
    setChargeStatus(synId, c.id, 'cancelled').catch(fail);
  }
  async function remove(c: Charge) {
    if (!(await appConfirm({ title: 'מחיקת חיוב', message: `למחוק את החיוב ששולם של ${c.memberName} על ${shekels(c.amountAgorot)}? אי אפשר לשחזר.`, confirmLabel: 'מחיקה', danger: true }))) return;
    deleteCharge(synId, c.id).catch(fail);
  }

  const chip = (label: string, on: boolean, onClick: () => void) => (
    <button key={label} type="button" onClick={onClick} className={chipCls(on)}>{label}</button>
  );
  const linkBtn = (label: string, onClick: () => void, tone = 'text-[#1B3A6B]') => (
    <button type="button" key={label} disabled={busy} onClick={onClick} className={`text-xs font-semibold ${tone} hover:underline disabled:opacity-40`}>{label}</button>
  );
  const sel = 'border border-slate-200 rounded-lg px-2 py-1 text-xs';

  return (
    <div className="space-y-4">
      <div className={`${card} flex items-center gap-4 flex-wrap`}>
        <div>
          <div className="text-xs text-slate-500">{narrowed ? 'סה״כ בסינון' : showPaid ? 'סה״כ שולם' : 'סה״כ פתוח'}</div>
          <div className="text-xl font-bold text-slate-800">{shekels(chargesTotal(shown))}</div>
          <div className="text-xs text-slate-500">{rows.length} מתפללים · {shown.length} חיובים</div>
        </div>
        <button className={`${primary} mr-auto`} onClick={() => setAdding(true)}>+ רישום עליה או נדר</button>
      </div>

      <div className="flex gap-2 items-center flex-wrap">
        {chip('פתוחים', !showPaid, () => setShowPaid(false))}
        {chip('שולמו', showPaid, () => setShowPaid(true))}
        {!showPaid && remindable.length > 0 && (
          <span className="mr-auto">{linkBtn(`תזכורת לכולם (${remindable.length})`, () => remind(remindable))}</span>
        )}
      </div>

      <div className={`${card} space-y-3`}>
        <div className="flex gap-2 items-center">
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="חיפוש לפי שם, הערה או אסמכתא" aria-label="חיפוש חיובים" className={inp} />
          <button type="button" aria-expanded={advanced} className={`${outline} whitespace-nowrap`} onClick={() => setAdvanced((v) => !v)}>
            סינון מתקדם{narrowed && !search.trim() ? ' •' : ''}
          </button>
        </div>
        {advanced && <div className="flex flex-wrap gap-x-6 gap-y-2 items-center">
          <label className="text-xs text-slate-600">פרשה{' '}
            <select className={sel} value={filters.parasha} onChange={(e) => setFilters({ ...filters, parasha: e.target.value })}>
              <option value="">הכל</option>
              {weeks.map((w) => <option key={w} value={w}>{parashaLabel(w)}</option>)}
            </select></label>
          <label className="text-xs text-slate-600">סוג{' '}
            <select className={sel} value={filters.kind} onChange={(e) => setFilters({ ...filters, kind: e.target.value as ChargeKind | '' })}>
              <option value="">הכל</option>
              {(Object.keys(CHARGE_KINDS) as ChargeKind[]).map((k) => <option key={k} value={k}>{CHARGE_KINDS[k]}</option>)}
            </select></label>
          <label className="text-xs text-slate-600">אמצעי תשלום{' '}
            <select className={sel} value={filters.method} onChange={(e) => setFilters({ ...filters, method: e.target.value as PaidMethod | '' })}>
              <option value="">הכל</option>
              {(Object.keys(PAID_METHODS) as PaidMethod[]).map((k) => <option key={k} value={k}>{PAID_METHODS[k]}</option>)}
            </select></label>
          <span className="flex gap-1 items-center">{PERIODS.map(([days, label]) => chip(label, filters.days === days, () => setFilters({ ...filters, days })))}</span>
          <span className="flex gap-1 items-center text-xs text-slate-600">סכום
            <input className={`w-16 ${sel}`} placeholder="מ-" inputMode="decimal" value={filters.min} onChange={(e) => setFilters({ ...filters, min: e.target.value })} />
            <input className={`w-16 ${sel}`} placeholder="עד" inputMode="decimal" value={filters.max} onChange={(e) => setFilters({ ...filters, max: e.target.value })} />
          </span>
          <span className="flex gap-1 items-center">{SORTS.map(([k, label]) => chip(label, filters.sort === k, () => setFilters({ ...filters, sort: k })))}</span>
          {narrowed && linkBtn('ניקוי', () => { setSearch(''); setFilters({ ...NO_FILTERS, sort: filters.sort }); })}
        </div>}
      </div>

      <div className="space-y-2">
        {rows.map((r) => {
          const hasReport = r.list.some((c) => c.status === 'reported');
          return (
            <div key={r.id} className={card}>
              <button type="button" className="w-full flex items-center gap-3 text-start" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <span className="flex-1">
                  <span className="block text-sm font-semibold text-slate-800">{r.name}</span>
                  <span className="block text-xs text-slate-500">{r.list.length === 1 ? 'חיוב אחד' : `${r.list.length} חיובים`} · {[...new Set(r.list.map((c) => CHARGE_KINDS[c.kind]))].join(', ')}</span>
                </span>
                {hasReport && <span className="text-[11px] bg-amber-100 text-amber-800 rounded-full px-2 py-0.5">דיווח ששילם</span>}
                <span className="text-sm font-bold text-slate-700">{shekels(r.total)}</span>
              </button>
              {(open === r.id || hasReport) && (
                <div className="mt-3 space-y-3 border-t border-slate-100 pt-3">
                  {r.list.map((c) => (
                    <div key={c.id}>
                      <div className="flex gap-3 text-sm text-slate-700">
                        <span className="flex-1">{[CHARGE_KINDS[c.kind], c.note, parashaLabel(c.date), chargeDate(c.date)].filter(Boolean).join(' · ')}</span>
                        <span>{shekels(c.amountAgorot)}</span>
                      </div>
                      {(c.status === 'paid' || c.status === 'reported') && !!c.paidMethod && (
                        <div className="text-xs text-slate-500">
                          {[isSelfReported(c) ? 'דווח על ידי המתפלל' : '', PAID_METHODS[c.paidMethod], c.paidNote,
                            c.reportedAt ? `דווח ${c.reportedAt.toDate().toLocaleDateString('he-IL')}` : ''].filter(Boolean).join(' · ')}
                        </div>
                      )}
                      <div className="flex gap-4 mt-1">
                        {c.status === 'paid'
                          ? linkBtn('עריכה', () => setEditing(c))
                          : linkBtn(c.status === 'reported' ? 'אישור תשלום' : 'סימון כשולם', () => setPaying(c))}
                        {/* A member's own report was never a debt: "not received" drops it, it does not become one. */}
                        {c.status === 'reported' && linkBtn('לא התקבל', () => { setChargeStatus(synId, c.id, isSelfReported(c) ? 'cancelled' : 'open').catch(fail); })}
                        {c.status !== 'paid' && !(c.status === 'reported' && isSelfReported(c)) && linkBtn('ביטול חיוב', () => cancel(c), 'text-red-600')}
                        {c.status === 'paid' && <span className="flex-1" />}
                        {c.status === 'paid' && linkBtn('מחיקה', () => remove(c), 'text-red-600')}
                      </div>
                    </div>
                  ))}
                  {!showPaid && remindable.includes(r.id) && linkBtn('שליחת תזכורת', () => remind([r.id]))}
                </div>
              )}
            </div>
          );
        })}
        {rows.length === 0 && (
          <p className="text-sm text-slate-400">{narrowed ? 'אין חיובים שמתאימים לסינון.' : showPaid ? 'עדיין לא סומן תשלום.' : 'אין חיובים פתוחים. כשתרשמו עליה או נדר, הוא יופיע כאן עד שיסומן כשולם.'}</p>
        )}
      </div>

      {adding && <AddChargeModal open onClose={() => setAdding(false)} synId={synId} uid={uid} members={members} active={active} />}
      {paying && <PaymentModal open title="אישור תשלום" action="סימון כשולם" initial={paying.status === 'reported' ? paying : null}
        onClose={() => setPaying(null)}
        onSubmit={(payment) => { setChargeStatus(synId, paying.id, 'paid', payment).catch(fail); setPaying(null); }} />}
      {editing && <PaymentModal open title="עריכת חיוב" action="שמירה" initial={editing} editNote onClose={() => setEditing(null)}
        onSubmit={(payment, note) => { editPaidCharge(synId, editing.id, payment, note).catch(fail); setEditing(null); }}
        secondary={{ label: 'לא שולם? החזרה לפתוחים', onClick: () => { setChargeStatus(synId, editing.id, 'open').catch(fail); setEditing(null); } }} />}
    </div>
  );
}

function PaymentModal({ open, onClose, onSubmit, title, action, initial, editNote, secondary }: {
  open: boolean; onClose: () => void; onSubmit: (p: Payment, chargeNote: string) => void; title: string; action: string;
  initial?: Charge | null; editNote?: boolean; secondary?: { label: string; onClick: () => void };
}) {
  const [headOther = '', ...restOther] = (initial?.paidNote ?? '').split(' · ');
  const isOther = initial?.paidMethod === 'other';
  const [method, setMethod] = useState<PaidMethod | ''>(initial?.paidMethod ?? '');
  const [note, setNote] = useState(isOther ? restOther.join(' · ') : initial?.paidNote ?? '');
  /** What "אחר" means; stored at the head of the note. */
  const [other, setOther] = useState(isOther ? headOther : '');
  const [chargeNote, setChargeNote] = useState(initial?.note ?? '');

  const ready = !!method && (method !== 'other' || !!other.trim());
  const paidNote = () => [method === 'other' ? other.trim() : '', note.trim()].filter(Boolean).join(' · ').slice(0, 100);

  return (
    <Modal open={open} onClose={onClose} size="md" title={title}>
      <div className="space-y-3">
        <div><label className={lbl}>אמצעי תשלום</label>
          <select className={inp} value={method} onChange={(e) => setMethod(e.target.value as PaidMethod | '')}>
            <option value="">בחירה</option>
            {(Object.keys(PAID_METHODS) as PaidMethod[]).map((k) => <option key={k} value={k}>{PAID_METHODS[k]}</option>)}
          </select></div>
        {method === 'other' && (
          <div><label className={lbl}>איך שולם</label>
            <input className={inp} value={other} maxLength={40} onChange={(e) => setOther(e.target.value)} /></div>
        )}
        <div><label className={lbl}>אסמכתא או שם המשלם (לא חובה)</label>
          <input className={inp} value={note} maxLength={100} onChange={(e) => setNote(e.target.value)} /></div>
        {editNote && (
          <div><label className={lbl}>הערה</label>
            <input className={inp} value={chargeNote} maxLength={110} onChange={(e) => setChargeNote(e.target.value)} /></div>
        )}
        <div className="flex gap-2 pt-1">
          <button className={primary} disabled={!ready}
            onClick={() => onSubmit({ paidMethod: method as PaidMethod, paidNote: paidNote() }, chargeNote.trim())}>{action}</button>
          {secondary && <button className={`${outline} mr-auto`} onClick={secondary.onClick}>{secondary.label}</button>}
        </div>
      </div>
    </Modal>
  );
}

function AddChargeModal({ open, onClose, synId, uid, members, active }: {
  open: boolean; onClose: () => void; synId: string; uid: string; members: CommunityMember[]; active: CommunityMember[];
}) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState<CommunityMember | null>(null);
  // A new member: under the typed name, or, when that name is taken, the taken
  // name plus something that tells the two apart.
  const [creating, setCreating] = useState<{ base: string; suffix: string } | null>(null);
  const [kind, setKind] = useState<ChargeKind>('aliyah');
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [onShabbat, setOnShabbat] = useState(shabbatByDefault);
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState(false);

  const typed = name.trim();
  const listed = active.filter((m) => m.displayName.includes(typed));
  const agorot = toAgorot(amount);
  const newName = creating ? `${creating.base} ${creating.suffix.trim()}`.trim().slice(0, 60) : '';
  const newNameOk = !!creating && !nameTaken(members, newName);
  const ready = (!!picked || newNameOk) && agorot > 0 && agorot <= 10000000 && (kind !== 'other' || !!reason.trim());

  function clearForm() { setName(''); setPicked(null); setCreating(null); setAmount(''); setNote(''); setReason(''); }

  async function createMember() {
    if (nameTaken(members, typed)
      && !(await appConfirm({ title: 'שם קיים', message: `כבר יש מתפלל בשם ${typed}. ליצור מתפלל נוסף?`, confirmLabel: 'ליצור חדש' }))) return;
    setCreating({ base: typed, suffix: '' });
  }

  async function save(another: boolean) {
    if (!ready || busy) return;
    setBusy(true);
    try {
      let to = picked;
      if (!to) {
        const ref = await addManualMember(synId, newName, '', []);
        to = { id: ref.id, uid: null, displayName: newName, phone: '', status: 'active', source: 'manual', groups: [] };
      }
      const text = [kind === 'other' ? reason.trim() : '', note.trim()].filter(Boolean).join(' · ').slice(0, 200);
      await addCharge(synId, uid, to, { kind, amountAgorot: agorot, date: onShabbat ? lastShabbat() : toDateKey(new Date()), note: text });
      if (another) { setSaved(`נשמר: ${to.displayName}, ${shekels(agorot)}`); clearForm(); } else { clearForm(); onClose(); }
    } catch (e) { appError(e, 'השמירה נכשלה'); } finally { setBusy(false); }
  }

  return (
    <Modal open={open} onClose={onClose} size="md" title="רישום חיוב">
      <div className="space-y-3">
        {!!saved && <p className="text-xs text-green-700 bg-green-50 rounded-lg px-3 py-2">{saved}</p>}
        {picked || creating ? (
          <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-2">
            <span className="flex-1 text-sm font-semibold">{picked ? picked.displayName : `חדש: ${newName}`}</span>
            <button className="text-xs font-semibold text-[#1B3A6B]" onClick={() => { setPicked(null); setCreating(null); }}>החלפה</button>
          </div>
        ) : (
          <div>
            <input className={inp} placeholder="חיפוש מתפלל או שם חדש" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
            <div className="max-h-44 overflow-y-auto mt-1 border border-slate-100 rounded-lg">
              {!!typed && (
                <button type="button" className="block w-full text-start px-3 py-2 text-sm font-semibold text-[#1B3A6B] hover:bg-slate-50" onClick={createMember}>+ מתפלל חדש: {typed}</button>
              )}
              {listed.map((m) => (
                <button key={m.id} type="button" className="block w-full text-start px-3 py-2 text-sm hover:bg-slate-50" onClick={() => setPicked(m)}>{m.displayName}</button>
              ))}
              {!typed && listed.length === 0 && <p className="text-xs text-slate-400 p-3">אין עדיין מתפללים. כתבו שם כדי להוסיף.</p>}
            </div>
          </div>
        )}
        {!!creating && nameTaken(members, creating.base) && (
          <div>
            <input className={inp} placeholder="תוספת ייחודית לשם (למשל: נץ)" value={creating.suffix} maxLength={20}
              onChange={(e) => setCreating({ ...creating, suffix: e.target.value })} />
            {!newNameOk && <p className="text-xs text-slate-500 mt-1">הוסיפו תוספת שתבדיל בין שני המתפללים.</p>}
          </div>
        )}
        <div className="flex gap-1 flex-wrap">
          {(Object.keys(CHARGE_KINDS) as ChargeKind[]).map((k) => (
            <button key={k} type="button" onClick={() => setKind(k)} className={chipCls(kind === k)}>{CHARGE_KINDS[k]}</button>
          ))}
        </div>
        {kind === 'other' && <input className={inp} placeholder="סיבה" value={reason} maxLength={80} onChange={(e) => setReason(e.target.value)} />}
        <div className="flex gap-2">
          <input className={`${inp} w-32`} placeholder="סכום ₪" inputMode="decimal" value={amount} maxLength={8} onChange={(e) => setAmount(e.target.value)} />
          <input className={inp} placeholder="הערה" value={note} maxLength={110} onChange={(e) => setNote(e.target.value)} />
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={() => setOnShabbat(true)} className={chipCls(onShabbat)}>{`שבת ${parashaLabel(lastShabbat())}`}</button>
          <button type="button" onClick={() => setOnShabbat(false)} className={chipCls(!onShabbat)}>היום</button>
        </div>
        <div className="flex gap-2 pt-1">
          <button className={primary} disabled={!ready || busy} onClick={() => save(true)}>שמירה והבא</button>
          <button className={outline} disabled={!ready || busy} onClick={() => save(false)}>שמירה וסגירה</button>
        </div>
      </div>
    </Modal>
  );
}
