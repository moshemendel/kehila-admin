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
export function isLocalRabbanut(c: KosherCertificate): boolean {
  // The same test as the app's: the declared type (app-made certificates carry it), else the name.
  const type = (c as { certifierType?: string }).certifierType;
  return type === 'local_rabbanut'
    || (c.id ?? '').startsWith('cert-local-')
    || (!type && (c.issuedBy ?? '').includes('רבנות'));
}

/**
 * The local rabbanut's certificate is the base one: with it paused, no
 * additional certificate (badatz) stands. Pausing an additional one says
 * nothing about the rabbanut.
 */
export function rabbanutPaused(certs: KosherCertificate[]): boolean {
  return certs.some(isLocalRabbanut) && !certs.some(c => isLocalRabbanut(c) && c.isActive);
}

export function withRabbanutRule(certs: KosherCertificate[]): KosherCertificate[] {
  return rabbanutPaused(certs)
    ? certs.map(c => (!isLocalRabbanut(c) && c.isActive ? { ...c, isActive: false } : c))
    : certs;
}

/**
 * One certificate switched on or off. `saved` is what is stored now: switching
 * the rabbanut back on before saving also brings back what its pause took down.
 * After a saved pause, the additional ones are switched on one by one.
 */
export function setCertActive(
  certs: KosherCertificate[], saved: KosherCertificate[], id: string, on: boolean,
): KosherCertificate[] {
  const target = certs.find(c => c.id === id);
  const undo = on && !!target && isLocalRabbanut(target) && !rabbanutPaused(saved);
  return withRabbanutRule(certs.map(c => {
    if (c.id === id) return { ...c, isActive: on };
    return undo && !c.isActive && saved.find(s => s.id === c.id)?.isActive ? { ...c, isActive: true } : c;
  }));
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

// Same phrasing as kehila-app's formatKashrutUpdate (services/kashrutUpdates.ts),
// so a push/feed entry reads identically regardless of which app triggered it.
export const KASHRUT_PUSH_TITLE = 'עדכון כשרות';

export function changeText(ch: CertChange): string {
  if (ch.certType === 'local_rabbanut') {
    if (ch.tags.includes('מהדרין')) return 'כשרות הרבנות היא כעת מהדרין';
    if (ch.tags.includes('רגיל'))   return 'כשרות הרבנות היא כעת רגילה, לא מהדרין';
    return ch.direction === 'down' ? 'הוסרה כשרות הרבנות' : 'כשרות הרבנות בתוקף';
  }
  const tag = ch.tags.join(' · ');
  return ch.direction === 'down' ? `הוסרה כשרות ${tag}` : `נוספה כשרות ${tag}`;
}

// One notification per publish: certificates leaving together are named in one
// sentence, so a resident is not pinged once per certificate.
export function pushBody(businessName: string, changes: CertChange[]): string {
  const removed = (c: CertChange) => c.direction === 'down' && !c.tags.includes('רגיל');
  const gone = changes.filter(removed);
  const parts = changes.filter((c) => gone.length < 2 || !removed(c)).map((c) => changeText(c));
  if (gone.length > 1) {
    const names = [...gone]
      .sort((a, b) => Number(b.certType === 'local_rabbanut') - Number(a.certType === 'local_rabbanut'))
      .map((c) => (c.certType === 'local_rabbanut' ? 'הרבנות' : c.tags.join(' · ')));
    parts.unshift(`הוסרה כשרות ${names.slice(0, -1).join(', ')} ו${names[names.length - 1]}`);
  }
  const notes = [...new Set(changes.map((c) => c.note).filter(Boolean))];
  return `${businessName}: ${[...parts, ...notes].join('. ')}`;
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
