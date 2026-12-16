import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { Notice } from './model';
import { publishable, shivaDates, timesOf } from './publish';

/** Stays well under Firestore's 1 MiB per document. */
const MAX_IMAGE = 880_000;

/** Hands the finished notice to the app that opened this page: the picture and
 *  the sitting times go into the draft the app created, and the app asks the
 *  user before anything is published. The draft's random id is the only key. */
export async function sendToApp(draftId: string, n: Notice, render: (quality: number) => Promise<string>): Promise<void> {
  let image = '';
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    image = await render(quality);
    if (image.length <= MAX_IMAGE) break;
  }
  if (image.length > MAX_IMAGE) throw new Error('image too large');
  const name = n.name.trim();
  const words = name.split(/\s+/);
  await updateDoc(doc(db, 'noticeDrafts', draftId), {
    image,
    notice: {
      familyName: words[words.length - 1],
      deceasedName: [n.title, name, n.suffix].map((x) => x.trim()).filter(Boolean).join(' '),
      mourners: n.mourners.trim(),
      dates: shivaDates(n.funeral.date),
      places: publishable(n).map((p) => ({
        address: p.address.trim(),
        times: timesOf(p),
        visitingHours: p.hours.split('\n').map((x) => x.trim()).filter(Boolean).join(' · '),
        phone: p.phoneOn ? p.phone.trim() : '',
      })),
    },
    submittedAt: serverTimestamp(),
  });
}
