import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../firebase';
import type { Notice } from './model';

type Time = { prayer: 'shacharit' | 'mincha' | 'maariv'; time: string };

/** The seven civil days of the shiva, counting the burial day as the first. */
export const shivaDates = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Array.from({ length: 7 }, (_, i) => {
    const t = new Date(y, m - 1, d + i, 12);
    return [t.getFullYear(), t.getMonth() + 1, t.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
  });
};

export const timesOf = (n: Notice['places'][number]): Time[] =>
  (n.rows ?? []).filter((r) => r.time).flatMap((r): Time[] =>
    r.kind === 'minmaar'
      ? [{ prayer: 'mincha', time: r.time }, { prayer: 'maariv', time: r.time }]
      : [{ prayer: r.kind, time: r.time }]);

/** What can be published from a notice: places with an address, and the day the shiva starts. */
export const publishable = (n: Notice) => (n.name.trim() && n.funeral.date ? n.places.filter((p) => p.address.trim()) : []);

/** Adds each sitting place to the app's mourners' houses (`shivaHouses`), as the
 *  city's content manager, so it is public at once. Returns how many were added. */
export async function publishToApp(cityId: string, n: Notice): Promise<number> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('not signed in');
  const places = publishable(n);
  const name = n.name.trim();
  const words = name.split(/\s+/);
  for (const p of places) {
    const doc = {
      cityId,
      familyName: words[words.length - 1],
      deceasedName: [n.title, name, n.suffix].map((x) => x.trim()).filter(Boolean).join(' '),
      mourners: n.mourners.trim(),
      address: p.address.trim(),
      dates: shivaDates(n.funeral.date),
      times: timesOf(p),
      status: 'approved',
      createdBy: uid,
      createdAt: serverTimestamp(),
      ...(p.hours.trim() ? { visitingHours: p.hours.split('\n').map((x) => x.trim()).filter(Boolean).join(' · ') } : {}),
      ...(p.phoneOn && p.phone.trim() ? { phone: p.phone.trim() } : {}),
    };
    await addDoc(collection(db, 'shivaHouses'), doc);
  }
  return places.length;
}
