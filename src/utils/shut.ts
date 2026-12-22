import { collection, doc, onSnapshot, query, Timestamp, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import app, { db } from '../firebase';
import type { AppUser, UserRole } from '../types';
import { rolesOf } from './consoleAccess';

/**
 * The rabbis' side of the app's שו"ת section, for answering from the console.
 * A copy of the parts of kehila-app's src/services/shut.ts a rabbi needs —
 * the same documents, the same desk-scoped queries, the same callable — so
 * keep the two in step. Everything a rabbi does goes through
 * halachaQuestionAction; the rules let no client write a question.
 */

export const KEHILA = 'kehila';

export type ShutAskerDisplay = 'name' | 'initials' | 'anon';

export interface ShutMessage {
  from: 'asker' | 'rabbi';
  text: string;
  at: Date;
  rabbiId?: string;
  rabbiName?: string;
}

export interface HalachaQuestion {
  id: string;
  cityId: string;
  askerUid: string;
  deskId: string;
  desks: string[];
  topicId: string;
  minhag?: string;
  shitaId?: string;
  askerDisplay?: ShutAskerDisplay;
  parentShutId: string | null;
  publishConsent: boolean;
  status: 'waiting' | 'assigned' | 'answered';
  assignedRabbiId: string | null;
  claimedAt: Date | null;
  dueAt: Date | null;
  waitUntil: Date | null;
  messages: ShutMessage[];
  publishedShutId: string | null;
  createdAt: Date;
  lastActivityAt: Date;
}

export interface ShutEntry {
  id: string;
  question: string;
  answer: string;
  topicIds: string[];
  tags: string[];
  rabbiDisplay?: ShutAskerDisplay;
}

export interface ShutTopic { id: string; name: string; sensitive?: boolean; hidden?: boolean }
export interface ShutShita { id: string; name: string }
export interface ShutRabbi { id: string; name: string; role?: string }
export interface ShutConfig { topics: ShutTopic[]; shitot: ShutShita[]; kehilaRabbis: ShutRabbi[] }

const toDate = (v: unknown): Date | null =>
  v instanceof Timestamp ? v.toDate() : v instanceof Date ? v : null;

function fromDoc(id: string, d: Record<string, any>): HalachaQuestion {
  return {
    id,
    cityId: d.cityId,
    askerUid: d.askerUid,
    deskId: d.deskId ?? d.cityId,
    desks: d.desks ?? [d.cityId],
    topicId: d.topicId ?? 'other',
    minhag: d.minhag,
    shitaId: d.shitaId,
    askerDisplay: d.askerDisplay,
    parentShutId: d.parentShutId ?? null,
    publishConsent: d.publishConsent !== false,
    status: d.status,
    assignedRabbiId: d.assignedRabbiId ?? null,
    claimedAt: toDate(d.claimedAt),
    dueAt: toDate(d.dueAt),
    waitUntil: toDate(d.waitUntil),
    messages: (d.messages ?? []).map((m: any) => ({ ...m, at: toDate(m.at) ?? new Date(0) })),
    publishedShutId: d.publishedShutId ?? null,
    createdAt: toDate(d.createdAt) ?? new Date(0),
    lastActivityAt: toDate(d.lastActivityAt) ?? new Date(0),
  };
}

/** Every question that went through a desk. The read rule admits by `desks`, so the query asks by it too. */
export function subscribeDeskQuestions(deskId: string, cb: (qs: HalachaQuestion[]) => void, onError?: (e: Error) => void): () => void {
  return onSnapshot(query(collection(db, 'halachaQuestions'), where('desks', 'array-contains', deskId)),
    s => cb(s.docs.map(d => fromDoc(d.id, d.data())).sort((a, b) => b.lastActivityAt.getTime() - a.lastActivityAt.getTime())),
    e => { onError?.(e); cb([]); });
}

export function subscribeQuestion(id: string, cb: (q: HalachaQuestion | null) => void): () => void {
  return onSnapshot(doc(db, 'halachaQuestions', id),
    s => cb(s.exists() ? fromDoc(s.id, s.data()) : null),
    () => cb(null));
}

export function subscribeShutEntry(id: string, cb: (e: ShutEntry | null) => void): () => void {
  return onSnapshot(doc(db, 'shut', id), s => {
    if (!s.exists()) return cb(null);
    const d = s.data();
    cb({ id: s.id, question: d.question ?? '', answer: d.answer ?? '', topicIds: d.topicIds ?? [], tags: d.tags ?? [], rabbiDisplay: d.rabbiDisplay });
  }, () => cb(null));
}

/** National topics, traditions and קהילה's own team (config/shut, public read). */
export function subscribeShutConfig(cb: (c: ShutConfig) => void): () => void {
  return onSnapshot(doc(db, 'config', 'shut'), s => {
    const d = s.data() ?? {};
    cb({ topics: d.topics ?? [], shitot: d.shitot ?? [], kehilaRabbis: d.kehilaRabbis ?? [] });
  }, () => cb({ topics: [], shitot: [], kehilaRabbis: [] }));
}

export type QuestionAction =
  | { action: 'claim' }
  | { action: 'answer'; text: string }
  /** deskId: KEHILA to pass it to קהילה's team; absent = the question's desk. */
  | { action: 'transfer'; rabbiId: string; deskId?: string }
  | { action: 'setTopic'; topicId: string }
  | { action: 'publish'; question: string; answer: string; topicIds: string[]; tags: string[]; askerDisplay?: ShutAskerDisplay }
  | { action: 'unpublish' };

export async function questionAction(questionId: string, a: QuestionAction): Promise<void> {
  await httpsCallable(getFunctions(app, 'europe-west1'), 'halachaQuestionAction')({ questionId, ...a });
}

/** As the rules read it: a city rabbi or rabbis_manager reads their home city's desk. */
export function readsCityDesk(user: AppUser | null | undefined): boolean {
  return !!user?.homeCityId && rolesOf(user).some((r: UserRole) => r === 'halacha_rabbi' || r === 'rabbis_manager');
}

/** The desks an account answers or manages at: its city's, and קהילה's. */
export function myShutDesks(user: AppUser | null | undefined): { deskId: string; rabbiId?: string }[] {
  const out: { deskId: string; rabbiId?: string }[] = [];
  if (user && readsCityDesk(user)) out.push({ deskId: user.homeCityId!, rabbiId: user.halachaRabbiIds?.[0] });
  if (user?.kehilaRabbiId) out.push({ deskId: KEHILA, rabbiId: user.kehilaRabbiId });
  return out;
}

export const isShutStaff = (user: AppUser | null | undefined) => myShutDesks(user).length > 0;

export const topicLabel = (topics: ShutTopic[] | undefined, id: string) =>
  topics?.find(t => t.id === id)?.name ?? (id === 'other' ? 'אחר' : id);

export const rabbiLabel = (rabbis: ShutRabbi[] | undefined, id: string | null | undefined) =>
  (id && rabbis?.find(r => r.id === id)?.name) || 'רב';

const DISPLAY_RANK: Record<ShutAskerDisplay, number> = { anon: 0, initials: 1, name: 2 };
export const DISPLAY_LABEL: Record<ShutAskerDisplay, string> = { name: 'שם ואות ראשונה', initials: 'ראשי תיבות', anon: 'בעילום שם' };
/** The more private of two choices — what is published. */
export const leastDisplay = (a: ShutAskerDisplay, b: ShutAskerDisplay) => (DISPLAY_RANK[a] <= DISPLAY_RANK[b] ? a : b);
/** The choices a rabbi has: the asker's, or more private. */
export const displaysUpTo = (max: ShutAskerDisplay) =>
  (['name', 'initials', 'anon'] as ShutAskerDisplay[]).filter(d => DISPLAY_RANK[d] <= DISPLAY_RANK[max]);

/** Questions asked before the shitot list carry a minhag. */
const MINHAG_LABEL: Record<string, string> = { sefaradi: 'ספרדי', ashkenazi: 'אשכנזי', teimani: 'תימני', chabad: 'חב"ד' };
export function shitaLabel(q: HalachaQuestion, cfg: ShutConfig | null): string | undefined {
  if (q.shitaId && q.shitaId !== 'any') return cfg?.shitot.find(s => s.id === q.shitaId)?.name ?? q.shitaId;
  return q.minhag && q.minhag !== 'any' ? MINHAG_LABEL[q.minhag] : undefined;
}

/** "עד 18:30", "מחר מ-09:00" — as the app words it. */
function describeDue(q: HalachaQuestion, now = new Date()): string | null {
  const at = q.status === 'waiting' ? q.waitUntil : q.dueAt;
  if (!at || q.status === 'answered') return null;
  const hm = at.toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' });
  const ilDay = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const day = ilDay(at) === ilDay(now) ? '' : ilDay(at) === ilDay(new Date(now.getTime() + 86400_000)) ? 'מחר ' :
    `${at.toLocaleDateString('he-IL', { weekday: 'long', timeZone: 'Asia/Jerusalem' })} `;
  return q.status === 'waiting' ? `${day}מ-${hm}` : `${day}עד ${hm}`;
}

export function statusText(q: HalachaQuestion): { text: string; className: string } {
  if (q.status === 'answered') return { text: 'נענתה', className: 'text-green-600' };
  const due = describeDue(q);
  if (q.status === 'waiting') return { text: due ? `ממתינה למשמרת · ${due}` : 'ממתינה לרב', className: 'text-amber-600' };
  return { text: due ? `בטיפול · תשובה צפויה ${due}` : 'בטיפול', className: 'text-[#1B3A6B]' };
}
