/**
 * What goes into a memorial booklet. The texts in ./data are copies of the
 * app's (kehila-app/src/data) and the rules here follow its
 * utils/soulLetters and MourningStudyScreen — a correction made there must be
 * copied here.
 */
import { JewishDate, HebrewDateFormatter } from 'kosher-zmanim';
import PSALM_119 from './data/psalm119.json';
import MISHNAYOT from './data/mishnayot.json';
import CEMETERY from './data/psalmsCemetery.json';
import RABBI_CHANANYA from './data/rabbiChananya.json';
import LITURGY_TEXTS from './data/liturgy.json';
import {
  KADDISH_ASHKENAZ, KADDISH_SEFARD, KADDISH_EDOT, withoutAlYisrael, LESHEM_YICHUD_EDOT,
  CEMETERY_BLESSING_ASHKENAZ_SEFARD, CEMETERY_BLESSING_EDOT,
} from './data/mourningPrayers';
import { HASHKAVA_EDOT, TZIDUK_HADIN_EDOT, BIRKAT_HAMAZON_AVELIM_EDOT } from './data/siddurEdot';

export type Nusach = 'ashkenaz' | 'sefard' | 'edot';
export const NUSACH_LABELS: [Nusach, string][] = [
  ['ashkenaz', 'אשכנז'], ['sefard', 'ספרד'], ['edot', 'עדות המזרח'],
];
export type Liturgy = Record<string, Partial<Record<Nusach, string[]>>>;

export interface Deceased {
  name: string;
  gender: 'm' | 'f';
  father: string;
  mother: string;
  /** yyyy-mm-dd, or empty. */
  date: string;
  afterSunset: boolean;
}

/** One unbreakable piece of a page. */
export interface Block {
  kind: 'title' | 'sub' | 'item' | 'prose' | 'rubric';
  text: string;
  /** The number or letter printed before a verse or mishnah. */
  mark?: string;
  /** Set on a part's first block: it starts the table-of-contents entry. */
  part?: string;
}

// ─── Letters and numbers ─────────────────────────────────────────────────────

const LETTERS = 'אבגדהוזחטיכלמנסעפצקרשת';
const FINALS: Record<string, string> = { ך: 'כ', ם: 'מ', ן: 'נ', ף: 'פ', ץ: 'צ' };
const lettersOf = (name: string) =>
  [...name].map((c) => FINALS[c] ?? c).filter((c) => LETTERS.includes(c));

const formatter = new HebrewDateFormatter();
formatter.setHebrewFormat(true);
const num = (n: number) => formatter.formatHebrewNumber(n);

/** The Hebrew date of death, and the civil one; null when no date was given. */
export function deathDates(d: Deceased): { hebrew: string; civil: string } | null {
  if (!d.date) return null;
  const [y, m, day] = d.date.split('-').map(Number);
  const civil = new Date(y, m - 1, day, 12);
  // After sunset the Hebrew day is already the next one.
  const hebrew = new Date(y, m - 1, day + (d.afterSunset ? 1 : 0), 12);
  return {
    hebrew: formatter.format(new JewishDate(hebrew)),
    civil: civil.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

// ─── Prayers ─────────────────────────────────────────────────────────────────

const APPROVED: Liturgy = {
  cemeteryBlessing: {
    ashkenaz: CEMETERY_BLESSING_ASHKENAZ_SEFARD,
    sefard: CEMETERY_BLESSING_ASHKENAZ_SEFARD,
    edot: CEMETERY_BLESSING_EDOT,
  },
};
const REVIEWED: Liturgy = {
  leShemYichud: { edot: LESHEM_YICHUD_EDOT },
  hashkava: { edot: HASHKAVA_EDOT },
  tzidukHaDin: { edot: TZIDUK_HADIN_EDOT },
  birkatAvelim: { edot: BIRKAT_HAMAZON_AVELIM_EDOT },
  kaddish: { ashkenaz: KADDISH_ASHKENAZ, sefard: KADDISH_SEFARD, edot: KADDISH_EDOT },
  kaddishYatom: {
    ashkenaz: withoutAlYisrael(KADDISH_ASHKENAZ),
    sefard: withoutAlYisrael(KADDISH_SEFARD),
    edot: withoutAlYisrael(KADDISH_EDOT),
  },
};
const WIKISOURCE = (LITURGY_TEXTS as unknown as { texts: Liturgy }).texts;

/** The council's own text if it gave one, else the built-in; `draft` when the
 *  council has not approved it. */
function liturgyFor(key: string, nusach: Nusach, council?: Liturgy | null) {
  const given = council?.[key]?.[nusach] ?? APPROVED[key]?.[nusach];
  if (given?.length) return { lines: given, draft: false, wikisource: false };
  const reviewed = REVIEWED[key]?.[nusach];
  if (reviewed?.length) return { lines: reviewed, draft: true, wikisource: false };
  const sourced = WIKISOURCE[key]?.[nusach];
  return sourced?.length ? { lines: sourced, draft: true, wikisource: true } : null;
}

/** El Maleh / Hashkava carry both forms one after the other: keep the one for
 *  the deceased and write in the names. A name not given stays (פלוני). The
 *  forms for an eminent person are not printed. */
function memorialPrayer(lines: string[], d: Deceased, nusach: Nusach): string[] {
  const man = lines.indexOf('(לאיש)');
  const woman = lines.indexOf('(לאישה)');
  let out = lines;
  if (man >= 0 && woman > man) {
    const eminent = lines.findIndex((l) => l.startsWith('(לאדם גדול'));
    out = d.gender === 'm' ? lines.slice(man + 1, woman) : lines.slice(woman + 1, eminent > woman ? eminent : undefined);
  }
  const own = d.name.trim();
  // The Eastern communities name the mother, Ashkenaz and Sefard the father.
  const parent = (nusach === 'edot' ? d.mother : d.father).trim();
  // "(פלוני) בֶּן (פלוני)" and "(פלוני בן פלונית)".
  const places = /\(פלוני(?:ת)?(?:\) | )(\S+)(?: \(| )פלוני(?:ת)?\)/g;
  return out.map((l) => l.replace(places, (_all, link: string) =>
    `${own || (d.gender === 'm' ? '(פלוני)' : '(פלונית)')} ${link} ${parent || '(פלוני)'}`));
}

/** The opening prayer names the deceased as "פלוני בן/בת פלוני/ת". */
function openingPrayer(lines: string[], d: Deceased): string[] {
  const own = d.name.trim();
  if (!own) return lines;
  const link = d.gender === 'm' ? 'בֶּן' : 'בַּת';
  return lines.map((l) => l.replace(/\S+ \S+\/\S+ \S+\/ת(?=,)/, `${own} ${link} ${d.mother.trim() || '(פלונית)'}`));
}

// ─── Parts ───────────────────────────────────────────────────────────────────

export interface PartOption { key: string; label: string; initially: boolean }

const ORDER: Record<Nusach, string[]> = {
  ashkenaz: ['cemeteryBlessing', 'psalms', 'psalm119', 'mishnayot', 'mikvaot', 'kelim', 'aggadah', 'kaddish', 'kaddishYatom', 'hashkava'],
  sefard: ['cemeteryBlessing', 'psalms', 'psalm119', 'mishnayot', 'mikvaot', 'kelim', 'aggadah', 'kaddish', 'kaddishYatom', 'hashkava'],
  edot: ['cemeteryBlessing', 'tzidukHaDin', 'leShemYichud', 'psalms', 'psalm119', 'kaddishYatom', 'mishnayot', 'mikvaot', 'kelim', 'aggadah', 'kaddish', 'hashkava', 'birkatAvelim'],
};

const OFF_AT_FIRST = ['kaddishYatom', 'tzidukHaDin', 'birkatAvelim'];

function label(key: string, nusach: Nusach): string {
  const edot = nusach === 'edot';
  return ({
    cemeteryBlessing: 'ברכת בית העלמין',
    tzidukHaDin: 'צידוק הדין',
    leShemYichud: 'לשם ייחוד',
    psalms: 'מזמורי תהילים',
    psalm119: 'תהילים קי״ט לפי אותיות השם',
    mishnayot: 'פרקי משנה לפי אותיות השם',
    mikvaot: 'מקואות פרק ז׳ – אותיות נשמה',
    kelim: edot ? 'כלים פרק כ״ד' : 'כלים פרק כ״ד, משניות א׳–ג׳',
    aggadah: 'רבי חנניה בן עקשיא',
    kaddishYatom: edot ? 'קדיש יהא שלמא' : 'קדיש יתום',
    kaddish: edot ? 'קדיש על ישראל' : 'קדיש דרבנן',
    hashkava: edot ? 'השכבה' : 'אל מלא רחמים',
    birkatAvelim: 'ברכת המזון לאבלים',
  } as Record<string, string>)[key];
}

/** The parts this nusach has a text for. */
export function partsFor(nusach: Nusach, council?: Liturgy | null): PartOption[] {
  const fixed = ['psalms', 'psalm119', 'mishnayot', 'mikvaot', 'kelim', 'aggadah'];
  return ORDER[nusach]
    .filter((k) => fixed.includes(k) || liturgyFor(k, nusach, council))
    .map((key) => ({ key, label: label(key, nusach), initially: !OFF_AT_FIRST.includes(key) }));
}

type Chapter = { ref: string; mishnayot: string[] };
const MISHNAH = MISHNAYOT as unknown as Record<string, Chapter>;

function chapter(key: string, first = 1, last = Infinity): Block[] {
  return MISHNAH[key].mishnayot
    .map((text, i): Block => ({ kind: 'item', mark: num(i + 1), text }))
    .slice(first - 1, last === Infinity ? undefined : last);
}

function body(key: string, d: Deceased, nusach: Nusach): Block[] {
  const own = lettersOf(d.name);
  switch (key) {
    case 'psalms':
      return (CEMETERY as { title: string; verses: string[] }[]).flatMap((p) => [
        { kind: 'sub', text: p.title } as Block,
        ...p.verses.map((text, i): Block => ({ kind: 'item', mark: num(i + 1), text })),
      ]);
    case 'psalm119': {
      // The name's letters and then נשמה; the whole alphabet without a name.
      const letters = own.length ? [...own, ...'נשמה'] : [...LETTERS];
      return letters.flatMap((l, i) => {
        const from = LETTERS.indexOf(l) * 8;
        const sub: Block = { kind: 'sub', text: own.length && i === own.length ? `נשמה — אות ${l}׳` : `אות ${l}׳` };
        return [sub, ...(PSALM_119 as string[]).slice(from, from + 8)
          .map((text, v): Block => ({ kind: 'item', mark: num(from + v + 1), text }))];
      });
    }
    case 'mishnayot':
      return (own.length ? own : [...LETTERS]).flatMap((l) => [
        { kind: 'sub', text: `${l}׳ — ${MISHNAH[l].ref}` } as Block, ...chapter(l),
      ]);
    case 'mikvaot':
      return chapter('mikvaot7', 4, 7);
    case 'kelim':
      return chapter('kelim24', 1, nusach === 'edot' ? Infinity : 3);
    case 'aggadah':
      return (RABBI_CHANANYA as string[]).map((text): Block => ({ kind: 'prose', text }));
    default:
      return [];
  }
}

export interface Booklet {
  blocks: Block[];
  /** Parts printed with a text the council has not approved yet. */
  drafts: string[];
  credits: string[];
}

export function buildBooklet(d: Deceased, nusach: Nusach, keys: string[], council?: Liturgy | null): Booklet {
  const blocks: Block[] = [];
  const drafts: string[] = [];
  let wikisource = false;
  for (const { key, label: title } of partsFor(nusach, council)) {
    if (!keys.includes(key)) continue;
    let content = body(key, d, nusach);
    if (!content.length) {
      const found = liturgyFor(key, nusach, council);
      if (!found) continue;
      if (found.draft) drafts.push(title);
      wikisource ||= found.wikisource;
      const lines = key === 'hashkava' ? memorialPrayer(found.lines, d, nusach)
        : key === 'leShemYichud' ? openingPrayer(found.lines, d) : found.lines;
      content = lines.map((text): Block => (
        text.startsWith('(') && text.endsWith(')') ? { kind: 'rubric', text: text.slice(1, -1) } : { kind: 'prose', text }
      ));
    }
    blocks.push({ kind: 'title', text: title, part: title }, ...content);
  }
  const credits = ['נוסח התנ״ך והמשנה: ספריא (Sefaria).'];
  if (wikisource) credits.push('אל מלא רחמים: ויקיטקסט, ברישיון CC BY-SA.');
  return { blocks, drafts, credits };
}
