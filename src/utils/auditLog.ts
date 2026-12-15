/** Reading the change log (`auditLog`, written by the audit triggers in kehila-app's functions). */
import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, orderBy, query, where, type Timestamp } from 'firebase/firestore';
import { db } from '../firebase';

export type AuditAction = 'create' | 'update' | 'delete';

export interface AuditEntry {
  id: string;
  collection: string;
  docId: string;
  cityId: string | null;
  label: string;
  action: AuditAction;
  actor: { type: string; id: string | null; name: string };
  at: Timestamp | null;
  changes: { field: string; from: unknown; to: unknown }[];
  snapshot: Record<string, unknown> | null;
}

export const COLLECTION_LABEL: Record<string, string> = {
  businesses: 'עסק', synagogues: 'בית כנסת', mikvaot: 'מקווה', halls: 'אולם', events: 'אירוע',
  cemeteries: 'בית עלמין', gemachs: 'גמ"ח', areas: 'אזור', cities: 'עיר',
};

export const ACTION_LABEL: Record<AuditAction, string> = { create: 'נוצר', update: 'עודכן', delete: 'נמחק' };

const FIELD_LABEL: Record<string, string> = {
  name: 'שם', address: 'כתובת', neighborhood: 'שכונה', phone: 'טלפון', website: 'אתר', email: 'אימייל',
  latitude: 'קו רוחב', longitude: 'קו אורך', category: 'קטגוריה', categories: 'קטגוריות',
  businessType: 'סוג עסק', businessTypes: 'סוגי עסק', kosherCertificates: 'תעודות כשרות', departments: 'מחלקות',
  openingHours: 'שעות פתיחה', hoursSchedule: 'שעות פתיחה', isHidden: 'מוסתר', notes: 'הערות', description: 'תיאור',
  audiences: 'קהל', features: 'מאפיינים', type: 'סוג', nusach: 'נוסח', rabbi: 'רב', cityId: 'עיר', areaId: 'אזור',
  imageUrl: 'תמונה', images: 'תמונות', contacts: 'אנשי קשר', managers: 'מנהלים', schedule: 'לוח זמנים',
  minyanim: 'מניינים', shiurim: 'שיעורים', translations: 'תרגומים',
};
export const fieldLabel = (f: string) => FIELD_LABEL[f] ?? f;

/** One value as short text; anything structured is cut, and the full value is on the entry for whoever needs it. */
export function formatValue(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'כן' : 'לא';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return v.length > 160 ? `${v.slice(0, 160)}…` : v;
  if (Array.isArray(v) && v.every(x => x === null || ['string', 'number', 'boolean'].includes(typeof x))) {
    return v.length ? v.map(x => String(x)).join(', ') : '—';
  }
  if (Array.isArray(v) && v.every(x => x && typeof x === 'object' && 'issuedBy' in x)) {
    return v.length ? (v as { issuedBy: string }[]).map(c => c.issuedBy).join(', ') : '—';
  }
  const text = JSON.stringify(v);
  return text.length > 160 ? `${text.slice(0, 160)}…` : text;
}

function useEntries(key: string, build: () => ReturnType<typeof query>, sorted: boolean, max: number) {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setEntries(null);
    setError('');
    return onSnapshot(
      build(),
      snap => {
        const list = snap.docs.map(d => ({ ...(d.data() as Omit<AuditEntry, 'id'>), id: d.id }));
        // Without an orderBy (so no composite index is needed) the newest goes first here.
        if (!sorted) list.sort((x, y) => (y.at?.toMillis() ?? Infinity) - (x.at?.toMillis() ?? Infinity));
        setEntries(list.slice(0, max));
      },
      e => setError(e.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, sorted, max]);
  return { entries, error };
}

/** The history of one record. Both equalities are required: the rules read cityId, so a query without it is refused. */
export function useRecordHistory(cityId: string, docId: string) {
  return useEntries(`${cityId}/${docId}`,
    () => query(collection(db, 'auditLog'), where('cityId', '==', cityId), where('docId', '==', docId)), false, 200);
}

/** The latest changes in a city, newest first. Needs the (cityId, at) index. */
export function useCityLog(cityId: string, max = 300) {
  return useEntries(cityId,
    () => query(collection(db, 'auditLog'), where('cityId', '==', cityId), orderBy('at', 'desc'), limit(max)), true, max);
}
