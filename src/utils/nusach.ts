import { useEffect, useState } from 'react';
import { addDoc, collection, doc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import type { NusachOption } from '../types';

/**
 * The nusach list is one for every city, kept by the קהילה team in
 * config/nusach (console: נוסחים, super_admin / dev). A synagogue's `nusach`
 * holds the labels themselves.
 *
 * Anyone editing a synagogue picks from the list. A nusach that is not on it
 * is proposed (nusachSuggestions) rather than added: the team approves it onto
 * the list, maps it to one that exists, or declines — so the app's nusach
 * filter does not fill up with spellings of the same thing. The app reads the
 * same document; see kehila-app/src/hooks/useNusachOptions.ts.
 */

export const nusachDocRef = () => doc(db, 'config', 'nusach');

/** The shared list, live. `options` uses the old {key,label} shape (key = label),
 *  so pages written for the per-city list work unchanged. */
export function useNusachList(): { list: string[]; options: NusachOption[]; loaded: boolean } {
  const [list, setList] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => onSnapshot(nusachDocRef(), snap => {
    setList((snap.data()?.options as string[] | undefined) ?? []);
    setLoaded(true);
  }, () => setLoaded(true)), []);
  return { list, options: list.map(l => ({ key: l, label: l })), loaded };
}

/** Loose form for comparing what someone typed with the list. */
function loose(s: string) {
  return s.replace(/^נוסח\s+/, '').replace(/["'`׳״()\-–.,]/g, ' ').replace(/\s+/g, ' ')
    .replace(/ם/g, 'מ').replace(/ן/g, 'נ').replace(/ך/g, 'כ').replace(/ף/g, 'פ').replace(/ץ/g, 'צ')
    .trim();
}

/** Older and common spellings → the list's label. Mirrors the mapping used to
 *  build the list (kehila-app/scripts/migrate-nusach-global.mjs). */
const ALIASES: Record<string, string> = {
  'ספרד': 'ספרד (חסידי)', 'חסידי': 'ספרד (חסידי)', 'ברסלב': 'ספרד (חסידי)',
  'ספרדי': 'ספרדי – עדות המזרח', 'עדות המזרח': 'ספרדי – עדות המזרח', 'עדות': 'ספרדי – עדות המזרח',
  'מרוקו': 'מרוקאי', 'מרוקני': 'מרוקאי', 'תימן': 'תימני', 'בבל': 'עיראקי', 'בבלי': 'עיראקי',
  'בוכרה': 'בוכרי', 'בוכרים': 'בוכרי', 'טוניס': 'טוניסאי', 'תוניס': 'טוניסאי', 'לוב': 'לובי',
  'פרס': 'פרסי', 'תורכים': 'טורקי', 'טורקיה': 'טורקי', 'הודו': 'הודי', 'גרוזיה': 'גרוזיני',
  'אתיופיה': 'אתיופי', 'אשכנזי': 'אשכנז',
};

/** What someone typed → the list's label, or null if it is not on the list. */
export function matchNusach(text: string, list: string[]): string | null {
  const t = loose(text);
  if (!t) return null;
  const direct = list.find(l => loose(l) === t);
  if (direct) return direct;
  const alias = Object.entries(ALIASES).find(([k]) => loose(k) === t)?.[1];
  return alias && list.includes(alias) ? alias : null;
}

export async function suggestNusach(s: {
  label: string; synagogueId: string; synagogueName: string; cityId: string;
  submittedBy: string; submittedByName: string;
}) {
  await addDoc(collection(db, 'nusachSuggestions'), {
    ...s, label: s.label.trim(), status: 'pending', createdAt: serverTimestamp(),
  });
}
