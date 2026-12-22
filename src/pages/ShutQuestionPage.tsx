import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowRight, Check, Globe, Hand, Send, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { appConfirm, appError } from '../utils/dialogs';
import {
  DISPLAY_LABEL, KEHILA, displaysUpTo, leastDisplay, myShutDesks, questionAction, rabbiLabel, shitaLabel, statusText,
  subscribeQuestion, subscribeShutEntry, topicLabel,
  type HalachaQuestion, type QuestionAction, type ShutAskerDisplay, type ShutEntry, type ShutMessage,
} from '../utils/shut';
import { useCityDoc, useShutConfig } from './ShutInboxPage';

const field = 'w-full border border-slate-200 rounded-xl px-3 py-2 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const btn = 'inline-flex items-center gap-2 bg-[#1B3A6B] text-white px-5 py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50 transition-colors';
const select = 'border border-slate-200 rounded-xl px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#1B3A6B]/30';
const ghost = 'inline-flex items-center gap-2 border border-[#1B3A6B]/40 text-[#1B3A6B] px-4 py-2 rounded-xl font-semibold text-sm hover:bg-[#1B3A6B]/5 disabled:opacity-50 transition-colors';

/**
 * One question, for a rabbi of a desk it went through: the thread, the answer
 * box, passing it on (also to קהילה's team), correcting its topic, and — once
 * answered — the version for the archive. As the app's HalachaQuestionScreen
 * and PublishShutScreen, through the same halachaQuestionAction.
 */
export default function ShutQuestionPage() {
  const { id = '' } = useParams<{ id: string }>();
  const { appUser } = useAuth();
  const cfg = useShutConfig();
  const [q, setQ] = useState<HalachaQuestion | null | undefined>(undefined);
  const [parent, setParent] = useState<ShutEntry | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => subscribeQuestion(id, setQ), [id]);
  useEffect(() => (q?.parentShutId ? subscribeShutEntry(q.parentShutId, setParent) : undefined), [q?.parentShutId]);

  const deskId = q?.deskId ?? '';
  const askerCity = useCityDoc(q?.cityId ?? '');
  const deskCity = useCityDoc(deskId !== KEHILA ? deskId : '');
  const homeCity = useCityDoc(appUser?.homeCityId ?? '');
  const rabbisOf = (d: string) => (d === KEHILA ? cfg?.kehilaRabbis ?? [] : d === deskId ? deskCity?.halachaRabbis ?? [] : homeCity?.halachaRabbis ?? []);

  // As the server picks: my identity at the desk holding it, else at one it went through.
  const mine = myShutDesks(appUser);
  const me = mine.find(d => d.deskId === deskId) ?? mine.find(d => q?.desks.includes(d.deskId));
  const myRabbiId = me?.rabbiId;
  const myDeskId = me?.deskId ?? '';

  async function run(key: string, a: QuestionAction): Promise<boolean> {
    setBusy(key);
    try { await questionAction(id, a); return true; }
    catch (e) { appError(e, 'הפעולה נכשלה'); return false; }
    finally { setBusy(null); }
  }

  if (q === undefined) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;
  if (q === null || !me) {
    return <div className="p-4 sm:p-6 lg:p-8 text-slate-500 text-sm" dir="rtl">השאלה לא נמצאה, או שאינה באחת התיבות שלך.</div>;
  }

  const st = statusText(q);
  const shita = shitaLabel(q, cfg);
  const answered = q.status === 'answered';
  // Pass on to a rabbi of my desk, or to קהילה's team. "desk|rabbi".
  const transferOptions = [
    ...(myDeskId ? rabbisOf(myDeskId).map(r => `${myDeskId}|${r.id}`) : []),
    ...(myDeskId !== KEHILA ? (cfg?.kehilaRabbis ?? []).map(r => `${KEHILA}|${r.id}`) : []),
  ].filter(o => o !== `${deskId}|${q.assignedRabbiId}`);
  const transferLabel = (o: string) => {
    const [d, r] = o.split('|');
    const name = rabbiLabel(rabbisOf(d), r);
    return d === KEHILA && myDeskId !== KEHILA ? `${name} · צוות קהילה` : name;
  };

  async function send() {
    const text = draft.trim();
    if (text.length < 2) return;
    if (!(await appConfirm({ title: 'שליחת התשובה', message: 'התשובה תישלח לשואל עם התראה.', confirmLabel: 'שליחה' }))) return;
    if (await run('send', { action: 'answer', text })) setDraft('');
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-3xl" dir="rtl">
      <Link to="/shut" className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-[#1B3A6B] mb-4">
        <ArrowRight size={15} /> תיבת השאלות
      </Link>

      <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 mb-4">
        <div className="flex flex-wrap items-center gap-2 mb-2 text-sm">
          <span className="px-2.5 py-1 rounded-full bg-[#1B3A6B]/10 text-[#1B3A6B] font-bold text-xs">{topicLabel(cfg?.topics, q.topicId)}</span>
          <span className={`font-bold ${st.className}`}>{st.text}</span>
        </div>
        <div className="text-slate-500 text-sm leading-relaxed">
          {shita ? `שיטה: ${shita}` : 'שיטה: לא צוינה'}
          {' · '}
          {q.publishConsent ? `מסכים לפרסום (${DISPLAY_LABEL[q.askerDisplay ?? 'anon']})` : 'לא לפרסום'}
          {askerCity?.name ? ` · מ${askerCity.name}` : ''}
          {q.assignedRabbiId ? ` · אצל: ${rabbiLabel(rabbisOf(deskId), q.assignedRabbiId)}` : ''}
          {deskId === KEHILA ? ' (צוות קהילה)' : ''}
          {q.claimedAt ? ' · נלקחה לטיפול' : ''}
        </div>
      </div>

      {parent && (
        <div className="rounded-2xl border border-slate-200 bg-slate-50 px-5 py-4 mb-4 text-sm">
          <div className="text-slate-500 font-bold mb-1">שאלת המשך על תשובה במאגר:</div>
          <div className="text-slate-800 font-semibold mb-1">{parent.question}</div>
          <div className="text-slate-600 leading-relaxed whitespace-pre-wrap">{parent.answer}</div>
        </div>
      )}

      <div className="flex flex-col gap-3 mb-4">
        {q.messages.map((m, i) => <Bubble key={i} m={m} mine={m.from === 'rabbi' && m.rabbiId === myRabbiId} />)}
      </div>

      {!answered && (
        <div className="flex flex-wrap items-center gap-2 mb-4">
          {!!myRabbiId && !q.claimedAt && (
            <button className={ghost} disabled={!!busy} onClick={() => run('claim', { action: 'claim' })}>
              <Hand size={15} /> אקח את זה
            </button>
          )}
          {transferOptions.length > 0 && (
            <select className={select} value="" disabled={!!busy}
              onChange={e => { const [d, r] = e.target.value.split('|'); if (r) run('transfer', { action: 'transfer', deskId: d, rabbiId: r }); }}>
              <option value="">העברה לרב אחר…</option>
              {transferOptions.map(o => <option key={o} value={o}>{transferLabel(o)}</option>)}
            </select>
          )}
          <select className={select} value={q.topicId} disabled={!!busy}
            onChange={e => e.target.value !== q.topicId && run('topic', { action: 'setTopic', topicId: e.target.value })}>
            {[...(cfg?.topics ?? []).map(t => t.id), 'other'].map(t => <option key={t} value={t}>נושא: {topicLabel(cfg?.topics, t)}</option>)}
          </select>
        </div>
      )}

      {myRabbiId ? (
        <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4 mb-4">
          <label className="block text-sm font-bold text-slate-700 mb-1.5">{answered ? 'תוספת לתשובה' : 'תשובה'}</label>
          <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={6} maxLength={3000} className={field} />
          <div className="mt-3">
            <button className={btn} disabled={draft.trim().length < 2 || !!busy} onClick={send}>
              <Send size={15} /> {busy === 'send' ? 'שולח...' : 'שליחת תשובה'}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-slate-500 text-sm mb-4">החשבון שלך אינו מקושר לרב ברשימה, ולכן אפשר להעביר שאלות אך לא לענות.</p>
      )}

      {answered && !!myRabbiId && (
        q.publishConsent
          ? <PublishPanel q={q} topics={cfg?.topics ?? []} />
          : <p className="text-slate-500 text-sm">השואל לא הסכים לפרסום.</p>
      )}
    </div>
  );
}

function Bubble({ m, mine }: { m: ShutMessage; mine: boolean }) {
  const rabbi = m.from === 'rabbi';
  const when = m.at.toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  return (
    <div className={`rounded-2xl px-4 py-3 max-w-[92%] border ${rabbi ? 'self-end bg-[#1B3A6B]/5' : 'self-start bg-white'} ${
      mine ? 'border-[#1B3A6B]' : rabbi ? 'border-[#1B3A6B]/20' : 'border-slate-200'}`}>
      <div className="text-xs font-bold text-slate-500 mb-1">{rabbi ? (m.rabbiName || 'הרב') : 'השואל'} · {when}</div>
      <div className="text-slate-800 text-[15px] leading-relaxed whitespace-pre-wrap">{m.text}</div>
    </div>
  );
}

/**
 * The rabbi's version for the archive: only what he writes here is
 * published, never the asker's text as sent. The asker's name choice is the
 * most he may show; he can only make it more private.
 */
function PublishPanel({ q, topics }: { q: HalachaQuestion; topics: { id: string; name: string }[] }) {
  const [entry, setEntry] = useState<ShutEntry | null | undefined>(undefined);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [topicIds, setTopicIds] = useState<string[]>([]);
  const [tags, setTags] = useState('');
  const asked: ShutAskerDisplay = q.askerDisplay ?? 'anon';
  const [display, setDisplay] = useState<ShutAskerDisplay>(asked);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const filled = useRef(false);
  const flash = (msg: string) => { setDone(msg); setTimeout(() => setDone(''), 3000); };

  useEffect(() => {
    if (!q.publishedShutId) { setEntry(null); return; }
    return subscribeShutEntry(q.publishedShutId, setEntry);
  }, [q.publishedShutId]);

  // Fill the form once, from the published version if there is one.
  useEffect(() => {
    if (filled.current || entry === undefined) return;
    filled.current = true;
    setDisplay(entry?.rabbiDisplay ? leastDisplay(asked, entry.rabbiDisplay) : asked);
    if (entry) {
      setQuestion(entry.question); setAnswer(entry.answer); setTopicIds(entry.topicIds); setTags(entry.tags.join(', '));
    } else {
      setQuestion(q.messages.filter(m => m.from === 'asker').map(m => m.text).join('\n\n'));
      setAnswer(q.messages.filter(m => m.from === 'rabbi').map(m => m.text).join('\n\n'));
      setTopicIds(q.topicId !== 'other' ? [q.topicId] : []);
    }
  }, [entry]); // eslint-disable-line react-hooks/exhaustive-deps

  if (entry === undefined) return null;
  const ready = question.trim().length >= 5 && answer.trim().length >= 2 && !busy;

  async function publish() {
    setBusy(true);
    try {
      await questionAction(q.id, {
        action: 'publish', question: question.trim(), answer: answer.trim(), topicIds,
        tags: tags.split(/[,،\n]/).map(t => t.trim()).filter(Boolean), askerDisplay: display,
      });
      flash(entry ? 'עודכן במאגר' : 'פורסם במאגר — מופיע עכשיו באפליקציה');
    } catch (e) { appError(e, 'הפרסום נכשל'); }
    finally { setBusy(false); }
  }

  async function unpublish() {
    if (!(await appConfirm({ title: 'הסרה מהמאגר', message: 'השאלה והתשובה יוסרו מהמאגר.', confirmLabel: 'הסרה', danger: true }))) return;
    setBusy(true);
    try { await questionAction(q.id, { action: 'unpublish' }); flash('הוסר מהמאגר'); }
    catch (e) { appError(e, 'ההסרה נכשלה'); }
    finally { setBusy(false); }
  }

  const toggleTopic = (id: string) => setTopicIds(ts => (ts.includes(id) ? ts.filter(t => t !== id) : [...ts, id]));

  return (
    <div className="bg-white rounded-2xl border border-slate-200 px-5 py-4">
      <div className="flex items-center gap-2 mb-1">
        <Globe size={17} className="text-[#1B3A6B]" />
        <h2 className="font-bold text-slate-800">{entry ? 'פורסם במאגר · עריכה' : 'פרסום במאגר השו"ת'}</h2>
      </div>
      <p className="text-slate-500 text-sm mb-4">נסחו את השאלה כך שלא יהיה בה פרט מזהה. רק מה שכתוב כאן מתפרסם.</p>

      <label className="block text-sm font-bold text-slate-700 mb-1.5">נוסח השאלה</label>
      <textarea value={question} onChange={e => setQuestion(e.target.value)} rows={4} className={`${field} mb-4`} />
      <label className="block text-sm font-bold text-slate-700 mb-1.5">נוסח התשובה</label>
      <textarea value={answer} onChange={e => setAnswer(e.target.value)} rows={6} className={`${field} mb-4`} />

      <div className="text-sm font-bold text-slate-700 mb-1.5">נושאים במאגר</div>
      <div className="flex flex-wrap gap-2 mb-4">
        {topics.map(t => (
          <button key={t.id} onClick={() => toggleTopic(t.id)}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${topicIds.includes(t.id) ? 'bg-[#1B3A6B] border-[#1B3A6B] text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
            {t.name}
          </button>
        ))}
      </div>

      <div className="text-sm font-bold text-slate-700 mb-0.5">איך יופיע השואל</div>
      <div className="text-slate-500 text-xs mb-1.5">השואל בחר: {DISPLAY_LABEL[asked]}. אפשר להסתיר יותר, לא פחות.</div>
      <div className="flex flex-wrap gap-2 mb-4">
        {displaysUpTo(asked).map(d => (
          <button key={d} onClick={() => setDisplay(d)}
            className={`px-3 py-1.5 rounded-full text-sm font-semibold border ${display === d ? 'bg-[#1B3A6B] border-[#1B3A6B] text-white' : 'bg-white border-slate-200 text-slate-600'}`}>
            {DISPLAY_LABEL[d]}
          </button>
        ))}
      </div>

      <label className="block text-sm font-bold text-slate-700 mb-1.5">מילות מפתח לחיפוש (מופרדות בפסיק)</label>
      <input value={tags} onChange={e => setTags(e.target.value)} placeholder="למשל: פלטה, חימום, תבשיל" className={`${field} mb-4`} />

      <div className="flex flex-wrap items-center gap-3">
        <button className={btn} disabled={!ready} onClick={publish}>
          <Globe size={15} /> {busy ? 'שומר...' : entry ? 'עדכון במאגר' : 'פרסום במאגר'}
        </button>
        {entry && (
          <button className="inline-flex items-center gap-1.5 text-red-600 text-sm font-semibold hover:underline disabled:opacity-50" disabled={busy} onClick={unpublish}>
            <Trash2 size={15} /> הסרה מהמאגר
          </button>
        )}
        {done && <span className="flex items-center gap-1.5 text-green-600 text-sm font-medium"><Check size={15} /> {done}</span>}
      </div>
    </div>
  );
}
