import type { MikvehType } from '../types';

export const TYPE_LABELS: Record<MikvehType, string> = { women: 'נשים', men: 'גברים', both: 'נשים וגברים' };

export type ApptConfig = { slotDurationMin: number; parallelTracks: number; prepMultiplier: number };

export const EMPTY_APPT_CONFIG: ApptConfig = { slotDurationMin: 30, parallelTracks: 1, prepMultiplier: 2 };
