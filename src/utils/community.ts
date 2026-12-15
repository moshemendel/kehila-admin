/**
 * A synagogue's community: members, messages and charges. Mirrors the mobile
 * app's services/community.ts and utils/charges.ts. firestore.rules (in the
 * kehila-app repo) is what enforces who sees and writes what; the accounts in
 * synagogues/{id}/private/community.adminUids are the ones it lets in.
 */
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, serverTimestamp,
  updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { HebrewDateFormatter, JewishCalendar } from 'kosher-zmanim';
import app, { db } from '../firebase';

export type MemberStatus = 'pending' | 'active' | 'rejected';
export type ChargeKind = 'aliyah' | 'neder' | 'dues' | 'other';
export type ChargeStatus = 'open' | 'reported' | 'paid' | 'cancelled';
export type PaidMethod = 'bit' | 'paybox' | 'transfer' | 'nedarim' | 'grow' | 'cash' | 'other';

export interface CommunityMember {
  id: string;
  /** null for someone the gabbai typed in, who has no account. */
  uid: string | null;
  displayName: string;
  phone: string;
  status: MemberStatus;
  source: 'app' | 'manual';
  groups: string[];
}

export interface Charge {
  id: string;
  memberId: string;
  memberUid: string | null;
  memberName: string;
  kind: ChargeKind;
  amountAgorot: number;
  /** YYYY-MM-DD */
  date: string;
  note: string;
  status: ChargeStatus;
  createdBy?: string;
  paidMethod?: PaidMethod;
  paidNote?: string;
  reportedAt?: { toDate: () => Date } | null;
}

export interface CommunityMessage {
  id: string;
  title: string;
  body: string;
  recipientUids: string[];
  createdAt?: { toDate: () => Date; toMillis: () => number };
}

export type Payment = { paidMethod: PaidMethod; paidNote: string };

// ── Charges helpers ───────────────────────────────────────────────────────────

export const CHARGE_KINDS: Record<ChargeKind, string> = {
  aliyah: 'עליה', neder: 'נדר', dues: 'דמי חבר', other: 'אחר',
};

export const PAID_METHODS: Record<PaidMethod, string> = {
  bit: 'ביט', paybox: 'פייבוקס', transfer: 'העברה בנקאית', nedarim: 'נדרים פלוס', grow: 'GROW (משולם)', cash: 'מזומן', other: 'אחר',
};

/** The member made this record themselves, to say they paid or donated. */
export const isSelfReported = (c: Charge) => !!c.memberUid && c.createdBy === c.memberUid;

export const shekels = (agorot: number) =>
  `₪${(agorot / 100).toLocaleString('he-IL', { maximumFractionDigits: 2 })}`;

export const chargesTotal = (list: Charge[]) => list.reduce((sum, c) => sum + c.amountAgorot, 0);

/** Still owed, or claimed paid and not yet confirmed. */
export const isOutstanding = (c: Charge) => c.status === 'open' || c.status === 'reported';

export const chargeDate = (date: string) => date.split('-').reverse().join('.');

export const toDateKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const atNoon = (date: string) => new Date(`${date}T12:00:00`);

/** The Shabbat whose week a date falls in: that day or the next Saturday. */
export function shabbatOf(date: string): string {
  const d = atNoon(date);
  d.setDate(d.getDate() + (6 - d.getDay()));
  return toDateKey(d);
}

/** Today if it is Shabbat, else the one just gone. */
export function lastShabbat(today: Date = new Date()): string {
  const d = atNoon(toDateKey(today));
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
  return toDateKey(d);
}

const hebrew = new HebrewDateFormatter();
hebrew.setHebrewFormat(true);

/** The parasha of that week, or the Shabbat's date where a festival takes its place. */
export function parashaLabel(date: string): string {
  const shabbat = shabbatOf(date);
  let parasha = '';
  try {
    const cal = new JewishCalendar(atNoon(shabbat));
    cal.setInIsrael(true);
    parasha = hebrew.formatParsha(cal) ?? '';
  } catch { /* leave empty */ }
  return parasha || `שבת ${chargeDate(shabbat)}`;
}

const cleanName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** Someone on the list already carries this name. */
export const nameTaken = (members: CommunityMember[], name: string, exceptId?: string | null) =>
  members.some((m) => m.id !== exceptId && cleanName(m.displayName) === cleanName(name));

export const parseGroups = (text: string) => [...new Set(text.split(',').map((g) => g.trim()).filter(Boolean))];

export const toAgorot = (text: string) => Math.round(Number(text.replace(',', '.')) * 100);

// ── Firestore ─────────────────────────────────────────────────────────────────

const members = (synId: string) => collection(db, 'synagogues', synId, 'members');
const member = (synId: string, id: string) => doc(db, 'synagogues', synId, 'members', id);
const charges = (synId: string) => collection(db, 'synagogues', synId, 'charges');

/** Whether this account is named to run the community. Anyone else is refused the members' read. */
export async function isCommunityAdmin(synId: string, uid: string): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'synagogues', synId, 'private', 'community'));
    return !!snap.data()?.adminUids?.includes(uid);
  } catch {
    return false;
  }
}

export const watchMembers = (synId: string, cb: (list: CommunityMember[]) => void, onError: () => void) =>
  onSnapshot(members(synId), (s) => cb(
    s.docs.map((d) => ({ id: d.id, ...d.data() } as CommunityMember))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'he')),
  ), onError);

export const setMemberStatus = (synId: string, id: string, status: MemberStatus) =>
  updateDoc(member(synId, id), { status, updatedAt: serverTimestamp() });

export const updateMember = (synId: string, id: string, data: Pick<CommunityMember, 'displayName' | 'phone' | 'groups'>) =>
  updateDoc(member(synId, id), { ...data, updatedAt: serverTimestamp() });

export const addManualMember = (synId: string, displayName: string, phone: string, groups: string[]) =>
  addDoc(members(synId), {
    uid: null, displayName, phone, groups, status: 'active', source: 'manual', createdAt: serverTimestamp(),
  });

export const removeMember = (synId: string, id: string) => deleteDoc(member(synId, id));

/** Approve a request from someone who was already typed in by hand: one record remains. */
export async function approveAndMerge(synId: string, request: CommunityMember, manual: CommunityMember) {
  const owed = await getDocs(query(charges(synId), where('memberId', '==', manual.id)));
  const batch = writeBatch(db);
  owed.docs.forEach((d) => batch.update(d.ref, {
    memberId: request.id, memberUid: request.uid, updatedAt: serverTimestamp(),
  }));
  batch.update(member(synId, request.id), {
    status: 'active', groups: manual.groups, phone: request.phone || manual.phone, updatedAt: serverTimestamp(),
  });
  batch.delete(member(synId, manual.id));
  return batch.commit();
}

export function watchMessages(synId: string, cb: (list: CommunityMessage[]) => void) {
  return onSnapshot(collection(db, 'synagogues', synId, 'messages'), (s) => cb(
    s.docs.map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }) } as CommunityMessage))
      .sort((a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0)),
  ), () => cb([]));
}

/** `memberIds` null sends to every active member. */
export async function sendCommunityMessage(
  synagogueId: string, title: string, body: string, memberIds: string[] | null,
): Promise<{ recipients: number }> {
  const call = httpsCallable(getFunctions(app, 'europe-west1'), 'sendCommunityMessage');
  const res = await call({ synagogueId, title, body, memberIds });
  return res.data as { recipients: number };
}

export async function sendPaymentReminder(synagogueId: string, memberIds: string[]): Promise<{ recipients: number }> {
  const call = httpsCallable(getFunctions(app, 'europe-west1'), 'sendCommunityMessage');
  const res = await call({ synagogueId, memberIds, kind: 'reminder' });
  return res.data as { recipients: number };
}

export function watchCharges(synId: string, cb: (list: Charge[]) => void) {
  return onSnapshot(charges(synId), (s) => cb(
    s.docs.map((d) => ({ id: d.id, ...d.data() } as Charge)).sort((a, b) => b.date.localeCompare(a.date)),
  ), () => cb([]));
}

export const addCharge = (
  synId: string, createdBy: string, to: CommunityMember,
  charge: { kind: ChargeKind; amountAgorot: number; date: string; note: string },
) => addDoc(charges(synId), {
  ...charge, memberId: to.id, memberUid: to.uid, memberName: to.displayName,
  status: 'open', createdBy, createdAt: serverTimestamp(),
});

export const setChargeStatus = (synId: string, id: string, status: ChargeStatus, payment?: Payment) =>
  updateDoc(doc(charges(synId), id), {
    status, updatedAt: serverTimestamp(), ...payment, ...(status === 'paid' ? { paidAt: serverTimestamp() } : {}),
  });

export const editPaidCharge = (synId: string, id: string, payment: Payment, note: string) =>
  updateDoc(doc(charges(synId), id), { ...payment, note, updatedAt: serverTimestamp() });

/** For good. The rules allow it for a paid charge only. */
export const deleteCharge = (synId: string, id: string) => deleteDoc(doc(charges(synId), id));
