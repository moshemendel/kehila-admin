import type { Mikveh, MikvehAudience, MikvehFeature, MikvehType } from '../types';

export const TYPE_LABELS: Record<MikvehType, string> = { women: 'נשים', men: 'גברים', both: 'נשים וגברים' };

export type ApptConfig = { slotDurationMin: number; parallelTracks: number; prepMultiplier: number };

export const EMPTY_APPT_CONFIG: ApptConfig = { slotDurationMin: 30, parallelTracks: 1, prepMultiplier: 2 };

export const AUDIENCE_LABELS: Record<MikvehAudience, string> = { women: 'נשים', men: 'גברים', kelim: 'כלים' };
export const AUDIENCES: MikvehAudience[] = ['women', 'men', 'kelim'];

/** Who a mikveh serves; a record saved before `audiences` falls back to its `type`. */
export function mikvehAudiences(m: Pick<Mikveh, 'type' | 'audiences'>): MikvehAudience[] {
  if (m.audiences?.length) return AUDIENCES.filter(a => m.audiences!.includes(a));
  return m.type === 'both' ? ['women', 'men'] : [m.type === 'men' ? 'men' : 'women'];
}

/**
 * The legacy `type` for a set of audiences. App builds already in the stores read
 * only `type`, so it is still written next to `audiences`. Utensils alone are neither
 * a women's nor a men's mikveh: 'both' keeps old builds from listing it under women.
 */
export function typeFromAudiences(a: MikvehAudience[]): MikvehType {
  const w = a.includes('women'), m = a.includes('men');
  return w && m ? 'both' : m ? 'men' : w ? 'women' : 'both';
}

export const audiencesLabel = (m: Pick<Mikveh, 'type' | 'audiences'>) =>
  mikvehAudiences(m).map(a => AUDIENCE_LABELS[a]).join(' · ');

/** Amenity tags, in display order. Mirrors MIKVEH_FEATURES in the app (src/utils/mikveh.ts). */
export const FEATURES: MikvehFeature[] = ['parking', 'bath', 'accessible', 'duty', 'freeBride'];
export const FEATURE_LABELS: Record<MikvehFeature, string> = {
  parking: 'חניה', bath: 'אמבטיה', accessible: 'נגיש',
  duty: 'מקווה תורן', freeBride: 'חינם לכלה בשנה ראשונה',
};
