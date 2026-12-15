import type { DeathDate } from '../booklet/DeathDatePicker';

export type Kind = 'death' | 'memorial';
export type Gender = 'm' | 'f';
export type FontKey = 'serif' | 'sans';
export type FrameKey = 'bold' | 'double' | 'thin';

export interface Notice {
  kind: Kind;
  bsd: boolean;
  gender: Gender;
  title: string;
  name: string;
  /** "ז״ל", "ע״ה"… written after the name. */
  suffix: string;
  parent: string;
  extra: string;
  age: string;
  /** The day of death. */
  death: DeathDate;
  /** The funeral, or the memorial gathering. */
  funeral: DeathDate;
  funeralTime: string;
  funeralPlace: string;
  shivaAddress: string;
  shivaHours: string;
  shivaPrayers: string;
  phone: string;
  mourners: string;
  signature: string;
  /** The line above everything: "ברוך דיין האמת". */
  top: string;
  /** Index into LEADS[kind], or -1 for the text in `lead`. */
  leadIdx: number;
  lead: string;
  closingIdx: number;
  closing: string;
  /** Headings the user has retyped on the sheet. */
  heads: { funeral?: string; shiva?: string; mourners?: string };
  font: FontKey;
  frame: FrameKey;
  emblem: boolean;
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
    '',
  ],
  memorial: [
    'הנכם מוזמנים להשתתף',
    'יהי זכר{g} ברוך',
    'תהא נשמת{g} צרורה בצרור החיים',
    '',
  ],
};
export const CLOSING_LABELS = ['נחמה (ברירת מחדל)', 'יהי זכרו ברוך', 'ה׳ נתן וה׳ לקח', 'ללא'];
export const MEMORIAL_CLOSING_LABELS = ['הנכם מוזמנים', 'יהי זכרו ברוך', 'תהא נשמתו צרורה', 'ללא'];

export const fill = (text: string, g: Gender) => text.replace(/\{g\}/g, g === 'f' ? 'ה' : 'ו');

export const TITLES: Record<Gender, string[]> = { m: ['הרב', 'הרה״ג', 'הר״ר', 'מר'], f: ['מרת', 'הגב׳', 'הרבנית'] };
export const SUFFIXES: Record<Gender, string[]> = { m: ['ז״ל', 'זצ״ל', 'זצוק״ל'], f: ['ע״ה', 'תבדל״א'] };

export const TOP: Record<Kind, string> = { death: 'ברוך דיין האמת', memorial: 'אזכרה' };

export const leadOf = (n: Notice) =>
  n.leadIdx >= 0 ? fill(LEADS[n.kind][n.leadIdx] ?? '', n.gender) : n.lead;
export const closingOf = (n: Notice) =>
  n.closingIdx >= 0 ? fill(CLOSINGS[n.kind][n.closingIdx] ?? '', n.gender) : n.closing;

export const EMPTY_DATE: DeathDate = { date: '', afterSunset: false };

export const newNotice = (cityName: string, logoUrl: string | null): Notice => ({
  kind: 'death', bsd: true, gender: 'm', title: '', name: '', suffix: 'ז״ל', parent: '', extra: '', age: '',
  death: EMPTY_DATE, funeral: EMPTY_DATE, funeralTime: '', funeralPlace: '',
  shivaAddress: '', shivaHours: '', shivaPrayers: '', phone: '', mourners: '',
  signature: cityName ? `המועצה הדתית ${cityName}` : '',
  top: TOP.death, leadIdx: 0, lead: '', closingIdx: 0, closing: '', heads: {},
  font: 'serif', frame: 'bold', emblem: !!logoUrl, credit: true,
});
