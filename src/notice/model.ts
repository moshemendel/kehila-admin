import type { DeathDate } from '../booklet/DeathDatePicker';

export type Kind = 'death' | 'memorial';
export type Gender = 'm' | 'f';
export type FontKey = 'rubik' | 'serif' | 'sans';
export type FrameKey = 'bold' | 'double' | 'thin';

export type PrayerChoice = 'shacharit' | 'mincha' | 'maariv' | 'minmaar';
export const PRAYER_NAMES: Record<PrayerChoice, string> = {
  shacharit: 'שחרית', mincha: 'מנחה', maariv: 'ערבית', minmaar: 'מנחה וערבית',
};
export interface PrayerRow { kind: PrayerChoice; time: string }

/** 0 is the right edge, 1 the middle, 2 the left. */
export type Slot = 0 | 1 | 2;
export const SLOT_NAMES = ['ימין', 'מרכז', 'שמאל'];

export interface Place {
  id: string;
  head?: string;
  address: string;
  hours: string;
  /** The prayer lines as printed; rewritten whenever `rows` change. */
  prayers: string;
  rows: PrayerRow[];
  prayersOn: boolean;
  phone: string;
  phoneOn: boolean;
  slot: Slot;
}

/** The first free place in the row: right, then left, then the middle. */
export const freeSlot = (taken: Slot[]): Slot => ([0, 2, 1] as Slot[]).find((s) => !taken.includes(s)) ?? 1;

export const newPlace = (id: string, slot: Slot = 0): Place =>
  ({ id, address: '', hours: '', prayers: '', rows: [], prayersOn: true, phone: '', phoneOn: false, slot });

const minutesOf = (t: string) => { const [h, m] = t.split(':').map(Number); return h * 60 + (m || 0); };

/** Prayers are printed in the order of the day, whatever order they were added in. */
export const prayerText = (rows: PrayerRow[]) =>
  [...rows].filter((r) => r.time).sort((a, b) => minutesOf(a.time) - minutesOf(b.time)).map((r) => `${PRAYER_NAMES[r.kind]}: ${r.time.replace(/:$/, '')}`).join('\n');

/** Each place's column in the three-column row, a clash moved to the next free one. */
export const placeColumns = (places: Place[]): Map<string, number> => {
  const used = new Set<number>();
  const out = new Map<string, number>();
  [...places].sort((a, b) => (a.slot ?? 1) - (b.slot ?? 1)).forEach((p) => {
    let c: number = p.slot ?? 1;
    while (used.has(c) && c < 3) c += 1;
    if (c > 2) c = [0, 1, 2].find((x) => !used.has(x)) ?? 2;
    used.add(c);
    out.set(p.id, c + 1);
  });
  return out;
};

export type Corner = 'tl' | 'tr' | 'bl' | 'br';

/** A partner's logo added beside the council's (the municipality, an institution). */
export interface ExtraLogo { id: string; src: string; pos: Corner }

export const MAX_LOGOS = 3;

export interface Notice {
  logos?: ExtraLogo[];
  kind: Kind;
  bsd: boolean;
  gender: Gender;
  title: string;
  name: string;
  /** "ז״ל", "ע״ה"… written after the name. */
  suffix: string;
  parent: string;
  /** A line above the name: "אשתי, אמנו, סבתנו". */
  extra: string;
  /** Off: no line above the name, also in the preview. */
  extraOn: boolean;
  /** The day of death; shown on memorial notices only. */
  death: DeathDate;
  /** The funeral, or the memorial gathering. */
  funeral: DeathDate;
  funeralTime: string;
  funeralPlace: string;
  /** The funeral place on its own line instead of after the time. */
  placeOwnLine: boolean;
  /** Places where the mourners sit, each its own block beside the funeral. */
  places: Place[];
  /** The phone on a memorial notice. */
  phone: string;
  mourners: string;
  /** Off: no mourners block, also in the preview. */
  mournersOn: boolean;
  /** Which bottom corner the mourners take; the council's signature takes the other. */
  mournersSide: 'right' | 'left';
  /** null = not edited: the council's editor then writes the council's name. */
  signature: string | null;
  signOn: boolean;
  /** The line above everything: "ברוך דיין האמת". */
  top: string;
  /** Index into LEADS[kind], or -1 for the text in `lead`. */
  leadIdx: number;
  lead: string;
  /** Off: the closing line is left out altogether, also in the preview. */
  closingOn: boolean;
  closingIdx: number;
  closing: string;
  /** Headings the user has retyped on the sheet. */
  heads: { funeral?: string; mourners?: string };
  /** How far a block of the lower part was dragged from its place, in millimetres (A4). */
  offsets: Record<string, { x: number; y: number }>;
  /** Per-line text size, as a multiple of the default; keyed by line. */
  sizes: Record<string, number>;
  font: FontKey;
  frame: FrameKey;
  emblem: boolean;
  /** The corner of the notice the emblem sits in (it is its own block, apart from the signature). */
  emblemPos: 'tl' | 'tr' | 'bl' | 'br';
  credit: boolean;
}

/** `{g}` becomes ו for a man and ה for a woman: "פטירתו" / "פטירתה". */
export const LEADS: Record<Kind, string[]> = {
  death: [
    'בצער רב ובעצב עמוק נודיע על פטירת{g} של',
    'בצער עמוק אנו מודיעים על פטירת{g} של',
    'בצער רב וביגון קודר אנו מודיעים על פטירת{g} של',
    'הלומי צער וכאב אנו מודיעים על פטירת{g} של',
    'המומים, כואבים ודואבים אנו מודיעים על פטירת{g} של',
  ],
  memorial: [
    'במלאת שלושים לפטירת{g} של',
    'במלאת י״א חודש לפטירת{g} של',
    'במלאת שנה לפטירת{g} של',
    'לעילוי נשמת{g} של',
  ],
};
export const MEMORIAL_OCCASIONS = ['שלושים', 'י״א חודש', 'שנה', 'לעילוי נשמה'];

export const CLOSINGS: Record<Kind, string[]> = {
  death: [
    'המקום ינחם אתכם בתוך שאר אבלי ציון וירושלים',
    'יהי זכר{g} ברוך',
    'ה׳ נתן וה׳ לקח, יהי שם ה׳ מבורך',
  ],
  memorial: [
    'הנכם מוזמנים להשתתף',
    'יהי זכר{g} ברוך',
    'תהא נשמת{g} צרורה בצרור החיים',
  ],
};
export const CLOSING_LABELS = ['נחמה (ברירת מחדל)', 'יהי זכרו ברוך', 'ה׳ נתן וה׳ לקח'];
export const MEMORIAL_CLOSING_LABELS = ['הנכם מוזמנים', 'יהי זכרו ברוך', 'תהא נשמתו צרורה'];

export const fill = (text: string, g: Gender) => text.replace(/\{g\}/g, g === 'f' ? 'ה' : 'ו');

export const TITLES: Record<Gender, string[]> = { m: ['הרב', 'הרה״ג', 'הר״ר', 'מר'], f: ['מרת', 'הגב׳', 'הרבנית'] };
/** An example of the line above the name, by the gender of the deceased. */
export const extraHint = (gender: Notice['gender']) => (gender === 'f' ? 'אשתי, אמנו, סבתנו' : 'בעלי, אבינו, סבנו');

export const SUFFIXES: Record<Gender, string[]> = { m: ['ז״ל', 'ע״ה', 'זצ״ל'], f: ['ע״ה', 'ז״ל'] };

export const TOP: Record<Kind, string> = { death: 'ברוך דיין האמת', memorial: 'אזכרה' };

export const leadOf = (n: Notice) =>
  n.leadIdx >= 0 ? fill(LEADS[n.kind][n.leadIdx] ?? '', n.gender) : n.lead;
export const closingOf = (n: Notice) =>
  n.closingIdx >= 0 ? fill(CLOSINGS[n.kind][n.closingIdx] ?? '', n.gender) : n.closing;

export const EMPTY_DATE: DeathDate = { date: '', afterSunset: false };

export const newNotice = (logoUrl: string | null): Notice => ({
  kind: 'death', bsd: true, gender: 'm', title: '', name: '', suffix: 'ז״ל', parent: '', extra: '', extraOn: false,
  death: EMPTY_DATE, funeral: EMPTY_DATE, funeralTime: '', funeralPlace: '', placeOwnLine: false,
  places: [newPlace('p1', 0)], phone: '', mourners: '', mournersOn: true, mournersSide: 'right',
  signature: null, signOn: true,
  top: TOP.death, leadIdx: 0, lead: '', closingOn: true, closingIdx: 0, closing: '', heads: {},
  offsets: {}, sizes: {}, font: 'rubik', frame: 'bold', emblem: !!logoUrl, emblemPos: 'tl', credit: true,
});
