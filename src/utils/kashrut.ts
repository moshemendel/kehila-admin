/** Kashrut levels, and detecting + publishing a change in a business's certificates. */
import { addDoc, collection, serverTimestamp, Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import type { FoodType, KashrutUpdate, KosherCertificate, KosherLevel } from '../types';
import { FOOD_TYPES } from './businessCategories';

export const KOSHER_LEVELS: { value: KosherLevel; label: string }[] = [
  { value: 'mehadrin',      label: 'מהדרין'      },
  { value: 'regular',       label: 'רגיל'         },
  { value: 'chalav_israel', label: 'חלב ישראל'   },
  { value: 'bishul_israel', label: 'בישול ישראל' },
  { value: 'glatt',         label: 'גלאט'         },
];

export const KL_LABEL: Record<KosherLevel, string> = Object.fromEntries(
  KOSHER_LEVELS.map(({ value, label }) => [value, label])
) as Record<KosherLevel, string>;

export const foodTypeText = (types?: FoodType[]) => FOOD_TYPES.filter(t => types?.includes(t.key)).map(t => t.label).join(' / ');

// Admin-created certs never set certifierType (that field only exists on kehila-app's
// richer type), so this is the name-based fallback kehila-app's own isLocalRabbanut
// already falls back to for legacy certs — kept in sync with that heuristic.
function isLocalRabbanut(c: KosherCertificate): boolean {
  return (c.issuedBy ?? '').includes('רבנות');
}

export interface CertChange {
  direction: 'up' | 'down';
  certType: 'local_rabbanut' | 'badatz';
  tags: string[];
  note?: string;
}

// Mirrors kehila-app's detectCertChanges (services/restaurants.ts) so a change made
// here and a change made on mobile produce identical kashrutUpdates entries/wording.
export function detectCertChanges(
  oldCerts: KosherCertificate[],
  newCerts: KosherCertificate[],
): CertChange[] {
  const changes: CertChange[] = [];

  const oldRab = oldCerts.find(isLocalRabbanut) ?? oldCerts[0];
  const newRab = newCerts.find(isLocalRabbanut) ?? newCerts[0];
  const wasActive   = oldRab?.isActive ?? false;
  const isActive    = newRab?.isActive ?? false;
  const wasMehadrin = (oldRab?.kosherLevel ?? []).includes('mehadrin');
  const isMehadrin  = (newRab?.kosherLevel ?? []).includes('mehadrin');

  if (wasActive !== isActive) {
    changes.push({
      direction: isActive ? 'up' : 'down',
      certType: 'local_rabbanut',
      tags: [isActive ? 'הופעלה' : 'הושבתה'],
    });
  } else if (wasActive && isActive && wasMehadrin !== isMehadrin) {
    changes.push({
      direction: isMehadrin ? 'up' : 'down',
      certType: 'local_rabbanut',
      tags: [isMehadrin ? 'מהדרין' : 'רגיל'],
    });
  }

  const oldBadatz = oldCerts.filter((c) => c !== oldRab);
  const newBadatz = newCerts.filter((c) => c !== newRab);
  const rabbanutStillActive = isActive;

  for (const old of oldBadatz) {
    if (!old.isActive) continue;
    const match = newBadatz.find((n) => n.id === old.id || n.issuedBy === old.issuedBy);
    if (!match || !match.isActive) {
      changes.push({
        direction: 'down',
        certType: 'badatz',
        tags: [old.issuedBy || 'בד"ץ'],
        note: rabbanutStillActive ? 'כשרות הרבנות בתוקף' : undefined,
      });
    }
  }

  for (const nw of newBadatz) {
    if (!nw.isActive) continue;
    const match = oldBadatz.find((o) => o.id === nw.id || o.issuedBy === nw.issuedBy);
    if (!match || !match.isActive) {
      changes.push({
        direction: 'up',
        certType: 'badatz',
        tags: [nw.issuedBy || 'בד"ץ'],
      });
    }
  }

  return changes;
}

// Same phrasing as kehila-app's formatKashrutUpdateTitle/Detail (services/kashrutUpdates.ts)
// so a push/feed entry reads identically regardless of which app triggered it.
export function changeTitle(ch: CertChange): string {
  const down = ch.direction === 'down';
  if (ch.certType === 'local_rabbanut') return down ? 'שינוי כשרות רבנות' : 'שדרוג כשרות רבנות';
  if (ch.certType === 'badatz')         return down ? 'הסרת בד"ץ'         : 'הוספת בד"ץ';
  return down ? 'ירידת כשרות' : 'שדרוג כשרות';
}

export function changeDetail(ch: CertChange): string {
  const tag = ch.tags.join(' · ');
  if (ch.certType === 'local_rabbanut') return ch.direction === 'up' ? `שודרגה ל${tag}` : `שונתה ל${tag}`;
  if (ch.certType === 'badatz')         return ch.direction === 'up' ? `נוסף: ${tag}`    : `הוסר: ${tag}`;
  return tag;
}

const KASHRUT_UPDATE_TTL_DAYS = 30;

// Writes to the same kashrutUpdates collection kehila-app's ManageKosherScreen writes
// to, so console-made cert changes show up in mobile's "עדכוני כשרות" feed too.
export async function createKashrutUpdate(data: Omit<KashrutUpdate, 'id' | 'createdAt' | 'expiresAt'>) {
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + KASHRUT_UPDATE_TTL_DAYS * 24 * 60 * 60 * 1000));
  const payload: Record<string, unknown> = { createdAt: serverTimestamp(), expiresAt };
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) payload[k] = v;
  }
  await addDoc(collection(db, 'kashrutUpdates'), payload);
}
