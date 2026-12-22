import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { CheckCheck } from 'lucide-react';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import type { City } from '../types';
import {
  KEHILA, myShutDesks, rabbiLabel, shitaLabel, statusText, subscribeDeskQuestions, subscribeShutConfig, topicLabel,
  type HalachaQuestion, type ShutConfig,
} from '../utils/shut';

type Tab = 'mine' | 'open' | 'answered';

/** One city's document, live (the desk's rabbis, a city's name). '' = none. */
export function useCityDoc(id: string): City | null {
  const [city, setCity] = useState<City | null>(null);
  useEffect(() => {
    setCity(null);
    if (!id || id === KEHILA) return;
    return onSnapshot(doc(db, 'cities', id), s => setCity(s.exists() ? ({ id: s.id, ...s.data() } as City) : null), () => setCity(null));
  }, [id]);
  return city;
}

export function useShutConfig(): ShutConfig | null {
  const [cfg, setCfg] = useState<ShutConfig | null>(null);
  useEffect(() => subscribeShutConfig(setCfg), []);
  return cfg;
}

const chip = (active: boolean, gold = false) =>
  `px-3.5 py-1.5 rounded-full text-sm font-semibold border transition-colors ${
    active
      ? gold ? 'bg-amber-600 border-amber-600 text-white' : 'bg-[#1B3A6B] border-[#1B3A6B] text-white'
      : 'bg-white border-slate-200 text-slate-600 hover:border-slate-300'}`;

/**
 * The rabbis' inbox, as in the app (ShutInboxScreen): one desk at a time — the
 * account's city or קהילה's national team. What is assigned to me, what is
 * still open at the desk, and what was answered or moved on.
 */
export default function ShutInboxPage() {
  const { appUser } = useAuth();
  const desks = myShutDesks(appUser);
  const [deskId, setDeskId] = useState(desks[0]?.deskId ?? '');
  const myRabbiId = desks.find(d => d.deskId === deskId)?.rabbiId;
  const cfg = useShutConfig();
  const homeCity = useCityDoc(appUser?.homeCityId ?? '');
  const rabbis = deskId === KEHILA ? cfg?.kehilaRabbis : homeCity?.halachaRabbis;
  const [all, setAll] = useState<HalachaQuestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(myRabbiId ? 'mine' : 'open');

  useEffect(() => {
    if (!deskId) return;
    setAll(null); setError(null);
    return subscribeDeskQuestions(deskId, setAll, e => setError(e.message));
  }, [deskId]);
  useEffect(() => { if (!myRabbiId && tab === 'mine') setTab('open'); }, [myRabbiId]); // eslint-disable-line react-hooks/exhaustive-deps

  const lists = useMemo(() => {
    const qs = all ?? [];
    // Open here = held by this desk now, the one waiting longest first.
    const open = qs.filter(q => q.status !== 'answered' && q.deskId === deskId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    return {
      mine: open.filter(q => q.assignedRabbiId === myRabbiId),
      open,
      answered: qs.filter(q => q.status === 'answered' || q.deskId !== deskId),
    };
  }, [all, myRabbiId, deskId]);

  if (!desks.length) {
    return <div className="p-4 sm:p-6 lg:p-8 text-slate-500 text-sm" dir="rtl">החשבון שלך אינו מקושר לרב במדור השו"ת.</div>;
  }

  const deskName = (id: string) => (id === KEHILA ? 'צוות הרבנים של קהילה' : homeCity?.name ?? 'העיר');
  const shown = lists[tab];

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-4xl" dir="rtl">
      <h1 className="text-2xl font-bold text-slate-800 mb-1">תיבת השאלות</h1>
      <p className="text-slate-500 text-sm mb-5">שאלות בהלכה ששאלו תושבים באפליקציה. התשובה נשלחת לשואל בהתראה.</p>

      {desks.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-3">
          {desks.map(d => (
            <button key={d.deskId} onClick={() => setDeskId(d.deskId)} className={chip(deskId === d.deskId, true)}>
              {deskName(d.deskId)}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2 mb-5">
        {!!myRabbiId && <button onClick={() => setTab('mine')} className={chip(tab === 'mine')}>אצלי ({lists.mine.length})</button>}
        <button onClick={() => setTab('open')} className={chip(tab === 'open')}>פתוחות ({lists.open.length})</button>
        <button onClick={() => setTab('answered')} className={chip(tab === 'answered')}>נענו</button>
      </div>

      {error && <div className="text-red-600 text-sm mb-3">{error}</div>}
      {all === null && !error ? (
        <div className="text-slate-400 text-sm">טוען...</div>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-2 py-16 text-slate-400">
          <CheckCheck size={36} />
          <div className="text-sm">{tab === 'answered' ? 'עוד אין שאלות שנענו.' : 'אין שאלות פתוחות.'}</div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {shown.map(q => {
            const st = statusText(q);
            const shita = shitaLabel(q, cfg);
            const moved = tab === 'answered' && q.deskId !== deskId
              ? (q.deskId === KEHILA ? 'עברה לצוות הרבנים של קהילה' : 'עברה לרבני העיר') : '';
            return (
              <Link key={q.id} to={`/shut/${q.id}`}
                className="block bg-white rounded-2xl border border-slate-200 px-5 py-4 hover:border-[#1B3A6B]/40 hover:shadow-sm transition">
                <div className="flex flex-wrap items-center gap-2 mb-2 text-xs">
                  <span className="px-2.5 py-1 rounded-full bg-[#1B3A6B]/10 text-[#1B3A6B] font-bold">{topicLabel(cfg?.topics, q.topicId)}</span>
                  {shita && <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 font-bold">{shita}</span>}
                  {q.parentShutId && <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 font-bold">שאלת המשך</span>}
                  <span className={`font-bold ${st.className}`}>{st.text}</span>
                  {tab === 'open' && q.assignedRabbiId && (
                    <span className="text-slate-500 mr-auto">אצל {rabbiLabel(rabbis, q.assignedRabbiId)}</span>
                  )}
                </div>
                <div className="text-slate-800 text-[15px] leading-relaxed line-clamp-2">{q.messages[0]?.text}</div>
                {moved && <div className="text-slate-400 text-xs mt-1.5">{moved}</div>}
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
