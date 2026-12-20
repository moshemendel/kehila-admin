import { addDoc, collection, doc, onSnapshot, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '../firebase';

/**
 * synagogues/{id}/displays — what each of the shul's TVs shows. The screen
 * project (kehila-screen, src/layout.ts) draws these; keep the two in step.
 */
export type BlockType =
  | 'header' | 'name' | 'clock' | 'date' | 'details' | 'prayers' | 'zmanim' | 'shiurim' | 'memorials' | 'news' | 'shabbat' | 'halacha' | 'daily' | 'message' | 'simchas' | 'dedications';
export interface Block { type: BlockType; seconds: number; count?: number; title?: string; text?: string; showSeconds?: boolean; textSize?: number; onePage?: boolean; columns?: 2; show?: Detail[]; oneLine?: boolean; cards?: 'tiles' | 'line' | 'list' | 'wall'; candle?: 'wax' | 'oil' | 'silver'; wallStyle?: 'parchment' | 'stone' | 'simple' | 'royal' | 'bronze' | 'pillars' | 'crown'; perRow?: number; gap?: 'tight' | 'wide'; at?: Rect }
/** A place; x counts from the right. In a block's `at`, in fractions of its group. */
export interface Rect { x: number; y: number; w: number; h: number }
/** What a details line can say, as named to the gabbai. */
export type Detail = 'weekday' | 'hebrew' | 'civil' | 'special' | 'city' | 'rabbi';
export const DETAIL_LABELS: Record<Detail, string> = {
  weekday: 'היום בשבוע', hebrew: 'תאריך עברי', civil: 'תאריך לועזי', special: 'פרשה ומועדים', city: 'עיר', rabbi: 'שם הרב',
};
/** A cell of the 12×12 grid; x counts from the right. */
export interface Area {
  x: number; y: number; w: number; h: number; blocks: Block[];
  /** The blocks show side by side or one above another instead of taking turns. */
  together?: boolean;
  dir?: 'row' | 'column';
  /** The blocks keep moving across the frame: like end credits (upwards) or a news strip (across). */
  ticker?: 'credits' | 'strip';
  speed?: 1 | 2 | 3;
}
export type Theme = 'dark' | 'light' | 'auto';
export type Background = 'glow' | 'plain' | 'stripes' | 'stars' | 'arches' | 'stone' | 'velvet' | 'parchment';

export type Orientation = 'landscape' | 'portrait';
export type Holiday = 'yamim' | 'sukkot' | 'simchat' | 'chanuka' | 'tubishvat' | 'purim' | 'pesach' | 'atzmaut' | 'lagbaomer' | 'yerushalayim' | 'shavuot' | 'fast';

export interface Display {
  id: string;
  /** How the TV hangs; the editor previews in this shape. */
  orientation?: Orientation;
  /** The short code a TV types to show this display. */
  code?: string;
  name: string;
  theme: Theme;
  background: Background;
  imageUrl: string;
  dim: number;
  /** Occasions whose picture the gabbai approved. */
  holidays?: Holiday[];
  areas: Area[];
}
export type DisplayData = Omit<Display, 'id' | 'code'>;

export const BLOCK_LABELS: Record<BlockType, string> = {
  header: 'כותרת משולבת', name: 'שם בית הכנסת', clock: 'שעון', date: 'תאריך עברי', details: 'שורת פרטים', prayers: 'תפילות היום', zmanim: 'זמני היום', shiurim: 'שיעורים', memorials: 'אזכרות',
  news: 'מודעות ואירועים', shabbat: 'זמני השבת', halacha: 'הלכה יומית', daily: 'לימוד יומי', message: 'הודעה',
  simchas: 'שמחות', dedications: 'הקדשות',
};
/** A details line that says one thing is named after it. */
export const blockLabel = (b: Block) => (b.type === 'details' && b.show?.length === 1 ? DETAIL_LABELS[b.show[0]] : BLOCK_LABELS[b.type]);
export const THEMES: Record<Theme, string> = { dark: 'כהה', light: 'בהיר', auto: 'בהיר ביום, כהה בערב' };
/** In the order of the year. */
export const HOLIDAY_LABELS: Record<Holiday, string> = {
  yamim: 'ימים נוראים', sukkot: 'סוכות', simchat: 'שמחת תורה', chanuka: 'חנוכה', tubishvat: 'ט״ו בשבט', purim: 'פורים',
  pesach: 'פסח', atzmaut: 'יום העצמאות', lagbaomer: 'ל״ג בעומר', yerushalayim: 'יום ירושלים', shavuot: 'שבועות', fast: 'צומות',
};
export const PHOTO_BACKGROUNDS: Background[] = ['stone', 'velvet', 'parchment'];
export const BACKGROUND_LABELS: Record<Background, string> = {
  glow: 'הילה', plain: 'חלק', stripes: 'פסים', stars: 'כוכבים', arches: 'קשתות',
  stone: 'אבן ירושלמית (תמונה)', velvet: 'פרוכת קטיפה (תמונה)', parchment: 'קלף ועלי זית (תמונה, בהיר)',
};

const area = (x: number, y: number, w: number, h: number, ...blocks: Block[]): Area => ({ x, y, w, h, blocks });
const b = (type: BlockType, seconds = 15, count?: number): Block => ({ type, seconds, ...(count ? { count } : {}) });
const base = { theme: 'dark', background: 'glow', imageUrl: '', dim: 55 } as const;
const rotating = () => [b('shiurim', 15, 4), b('news', 15, 3), b('shabbat'), b('halacha', 20, 3), b('simchas', 15, 3)];

/** Ready arrangements of the top of the screen, as ideas: every part stays free to move. `h` is the rows they take. */
export const IDEAS = {
  top: {
    label: 'שם ושעון למעלה, תאריך ופרטים מתחת', h: 2.5,
    areas: [area(0, 0, 8, 1.5, b('name')), area(8, 0, 4, 1.5, b('clock')), area(0, 1.5, 4, 1, b('date')), area(4, 1.5, 8, 1, b('details'))],
  },
  center: {
    label: 'שם במרכז, בין השעון לתאריך', h: 2.5,
    areas: [area(0, 0, 3, 1.5, { ...b('clock'), showSeconds: true }), area(3, 0, 6, 1.5, b('name')), area(9, 0, 3, 1.5, b('date')), area(0, 1.5, 12, 1, b('details'))],
  },
  line: {
    label: 'הכל בשורה אחת', h: 1.5,
    areas: [area(0, 0, 3, 1.5, b('name')), area(3, 0, 2.5, 1.5, b('date')), area(5.5, 0, 4, 1.5, b('details')), area(9.5, 0, 2.5, 1.5, { ...b('clock'), showSeconds: true })],
  },
};
export type Idea = keyof typeof IDEAS;

/** Templates with something that keeps moving: a news strip along the bottom, or end credits upwards. */
export const MOTIONS = { strip: 'שורת עדכונים רצה בתחתית', credits: 'כתוביות: תפילות ושיעורים, אזכרות ושמחות', wall: 'לוח עילוי נשמת, שמות מתחלפים' };
export type Motion = keyof typeof MOTIONS;

/** A new display: the chosen top, and the rest of the blocks under it. */
export function fromTemplate(orientation: Orientation, idea: Idea, motion?: Motion): DisplayData {
  const { h, areas } = IDEAS[idea];
  const body = orientation === 'landscape'
    ? [
      area(0, h, 4, 4.5, b('prayers')),
      area(0, h + 4.5, 4, 6.5 - h, { ...b('memorials', 10, 2), cards: 'list' }),
      area(4, h, 3, 11 - h, b('zmanim')),
      area(7, h, 5, 11 - h, ...rotating()),
    ]
    : [
      area(0, h, 6, 3, b('prayers')),
      area(0, h + 3, 6, 2.5, b('memorials', 10, 2)),
      area(6, h, 6, 5.5, b('zmanim')),
      area(0, h + 5.5, 12, 6 - h, ...rotating()),
    ];
  let bottom = orientation === 'landscape' ? area(0, 11, 12, 1, b('daily')) : area(0, 11.5, 12, 0.5, b('daily'));
  // A wall of names takes the whole board under the header.
  if (motion === 'wall') body.splice(0, body.length, area(0, h, 12, 12 - h, { ...b('memorials', 15, 15), cards: 'wall' }));
  // In end credits, what belongs together rolls together.
  if (motion === 'credits') {
    const roll = (x: number, y: number, w: number, height: number, ...blocks: Block[]): Area => ({ ...area(x, y, w, height, ...blocks), ticker: 'credits' });
    const times = [b('prayers'), b('shiurim', 15, 4), b('shabbat')];
    const people = [b('memorials', 10, 2), b('simchas', 15, 3)];
    const rest = [b('news', 15, 3), b('halacha', 20, 3)];
    const half = (11 - h) / 2;
    body.splice(0, body.length, ...(orientation === 'landscape'
      ? [roll(0, h, 4, 11 - h, ...times), area(4, h, 3, 11 - h, b('zmanim')), roll(7, h, 5, half, ...people), area(7, h + half, 5, half, ...rest)]
      : [roll(0, h, 6, 5.5, ...times), area(6, h, 6, 5.5, b('zmanim')), roll(0, h + 5.5, 6, 6 - h, ...people), area(6, h + 5.5, 6, 6 - h, ...rest)]));
  }
  // The rotating blocks are the last of the body.
  const turns = body[body.length - 1];
  if (motion === 'strip') {
    turns.blocks = turns.blocks.filter((x) => x.type !== 'news' && x.type !== 'simchas');
    if (orientation === 'portrait') turns.h -= 0.5;
    bottom = { ...area(0, 11, 12, 1, b('news', 15, 3), b('simchas', 15, 3), b('daily')), ticker: 'strip' };
  }
  return {
    ...base, orientation, name: orientation === 'landscape' ? 'מסך לרוחב' : 'מסך לאורך',
    // The wall has no line of daily study under it: that is for the shul's main screen.
    areas: [...areas, ...body, ...(motion === 'wall' ? [] : [bottom])],
  };
}

const col = (synId: string) => collection(db, 'synagogues', synId, 'displays');

export const watchDisplays = (synId: string, cb: (list: Display[]) => void, onError: () => void) =>
  onSnapshot(col(synId),
    (s) => cb(s.docs.map((d) => ({ ...(d.data() as DisplayData), id: d.id })).sort((a, b) => a.name.localeCompare(b.name, 'he'))),
    onError);

/** Only the fields the rules accept, so a listed display can be passed back as is. */
const clean = ({ name, theme, background, imageUrl, dim, areas, orientation, holidays }: DisplayData) =>
  ({ name, theme, background, imageUrl, dim, areas, holidays: holidays ?? [], ...(orientation ? { orientation } : {}), updatedAt: serverTimestamp() });

export const addDisplay = (synId: string, data: DisplayData) => addDoc(col(synId), clean(data));
export const saveDisplay = (synId: string, id: string, data: DisplayData) =>
  updateDoc(doc(db, 'synagogues', synId, 'displays', id), clean(data));
export async function deleteDisplay(synId: string, { id, code }: Display) {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'synagogues', synId, 'displays', id));
  if (code) batch.delete(doc(db, 'screenCodes', code));
  await batch.commit();
}

/** Gives a display its code. A code already taken is refused by the rules, so another is tried. */
export async function pairDisplay(synId: string, id: string) {
  for (let attempt = 1; ; attempt++) {
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0');
    const batch = writeBatch(db);
    batch.set(doc(db, 'screenCodes', code), { synId, displayId: id });
    batch.update(doc(db, 'synagogues', synId, 'displays', id), { code });
    try {
      await batch.commit();
      return;
    } catch (e) {
      if (attempt === 3) throw e;
    }
  }
}
