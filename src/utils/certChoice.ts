/**
 * The "kashrut level" a person picks for a business in a table or an Excel
 * file: the local rabbanut (regular or mehadrin — the city's name is implied
 * by the city) or one of the other certifiers by name. A certificate stores
 * these as issuer + level, so this turns one into the other.
 */
import type { business, KosherCertificate } from '../types';
import { isLocalRabbanut } from './kashrut';
import { nanoid } from './nanoid';

export const RABBANUT_REGULAR = 'רבנות רגילה';
export const RABBANUT_MEHADRIN = 'רבנות מהדרין';

export const mainCert = (b: Pick<business, 'kosherCertificates'>): KosherCertificate | undefined =>
  b.kosherCertificates.find(c => c.isActive) ?? b.kosherCertificates[0];

export function certChoiceOf(c: KosherCertificate | undefined): string {
  if (!c) return '';
  if (isLocalRabbanut(c)) return c.kosherLevel.includes('mehadrin') ? RABBANUT_MEHADRIN : RABBANUT_REGULAR;
  return c.issuedBy;
}

/** Local rabbanut first, then the other certifiers already in use in the city. */
export function certChoices(data: business[]): string[] {
  const others = new Set<string>();
  data.forEach(b => b.kosherCertificates.forEach(c => { if (!isLocalRabbanut(c) && c.issuedBy.trim()) others.add(c.issuedBy.trim()); }));
  return [RABBANUT_REGULAR, RABBANUT_MEHADRIN, ...[...others].sort((a, b) => a.localeCompare(b, 'he'))];
}

/** The local rabbanut's name as the city's businesses already carry it. */
export function rabbanutName(data: business[]): string {
  const count = new Map<string, number>();
  data.forEach(b => b.kosherCertificates.forEach(c => { if (isLocalRabbanut(c)) count.set(c.issuedBy, (count.get(c.issuedBy) ?? 0) + 1); }));
  return [...count.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'הרבנות המקומית';
}

/** The certificate for a chosen level: a new one, or `existing` with its issuer and level changed. */
export function certFromChoice(choice: string, localName: string, existing?: KosherCertificate): KosherCertificate {
  const local = choice === RABBANUT_REGULAR || choice === RABBANUT_MEHADRIN;
  const base: KosherCertificate = existing ?? {
    id: local ? `cert-local-${nanoid()}` : nanoid(), kosherLevel: [], issuedBy: '', validFrom: '', validUntil: '', isActive: true,
  };
  if (local) {
    return { ...base, issuedBy: localName, kosherLevel: [choice === RABBANUT_MEHADRIN ? 'mehadrin' : 'regular'],
      ...({ certifierType: 'local_rabbanut' } as object) };
  }
  return { ...base, issuedBy: choice };
}
