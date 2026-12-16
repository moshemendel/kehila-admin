import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, onSnapshot, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { appConfirm, appError } from '../utils/dialogs';

/** `shivaHouses`: mourners' homes, sent by residents as pending from the app. */
interface ShivaHouse {
  id: string;
  familyName: string;
  deceasedName: string;
  mourners: string;
  address: string;
  visitingHours?: string;
  phone?: string;
  nusach?: string;
  note?: string;
  noticeUrl?: string;
  dates: string[];
  times: { prayer: 'shacharit' | 'mincha' | 'maariv'; time: string }[];
}

const PRAYER = { shacharit: 'שחרית', mincha: 'מנחה', maariv: 'ערבית' };
const dmy = (iso: string) => iso.split('-').reverse().join('.');

/** The city's mourning notices: approve or reject what was sent, remove what is published. */
export default function ShivaApproval({ cityId }: { cityId: string }) {
  const [pending, setPending] = useState<ShivaHouse[]>([]);
  const [approved, setApproved] = useState<ShivaHouse[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const listen = (status: string, set: (h: ShivaHouse[]) => void) => onSnapshot(
      query(collection(db, 'shivaHouses'), where('cityId', '==', cityId), where('status', '==', status)),
      (s) => set(s.docs.map((d) => ({ ...d.data(), id: d.id }) as ShivaHouse)),
      () => setFailed(true),
    );
    const a = listen('pending', setPending);
    const b = listen('approved', setApproved);
    return () => { a(); b(); };
  }, [cityId]);

  const approve = (h: ShivaHouse) =>
    updateDoc(doc(db, 'shivaHouses', h.id), { status: 'approved' }).catch((e) => appError(e, 'האישור נכשל'));
  const remove = async (h: ShivaHouse, waiting: boolean) => {
    const ok = await appConfirm({
      title: waiting ? 'דחיית מודעה' : 'הסרת מודעה',
      message: `${waiting ? 'לדחות' : 'להסיר'} את המודעה של ${h.deceasedName}? היא תימחק.`,
      confirmLabel: waiting ? 'דחייה' : 'הסרה',
      danger: true,
    });
    if (ok) await deleteDoc(doc(db, 'shivaHouses', h.id)).catch((e) => appError(e, 'המחיקה נכשלה'));
  };

  const list = (houses: ShivaHouse[], waiting: boolean) => (
    <div className="grid gap-3 md:grid-cols-2">
      {houses.map((h) => (
        <div key={h.id} className="bg-white rounded-2xl border border-slate-200 p-4 flex gap-4">
          {h.noticeUrl && (
            <a href={h.noticeUrl} target="_blank" rel="noreferrer" className="shrink-0" title="פתיחת המודעה בגודל מלא">
              <img src={h.noticeUrl} alt="מודעת האבל" className="w-40 rounded-lg border border-slate-200" />
            </a>
          )}
          <div className="min-w-0 text-sm text-slate-600 space-y-0.5">
            <div className="font-bold text-slate-800">{h.deceasedName}</div>
            {h.mourners && <div>{h.mourners}</div>}
            <div>{h.address}</div>
            {h.visitingHours && <div>ניחום: {h.visitingHours}</div>}
            {h.times?.length > 0 && <div>{h.times.map((t) => `${PRAYER[t.prayer]} ${t.time}`).join(' · ')}</div>}
            {h.dates?.length > 0 && <div>{dmy(h.dates[0])} – {dmy(h.dates[h.dates.length - 1])}</div>}
            {h.phone && <div dir="ltr" className="text-right">{h.phone}</div>}
            {h.nusach && <div>נוסח {h.nusach}</div>}
            {h.note && <div>{h.note}</div>}
            <div className="flex gap-2 pt-2">
              {waiting && (
                <button type="button" onClick={() => approve(h)} className="bg-[#1B3A6B] text-white rounded-lg px-4 py-1.5 font-bold">
                  אישור ופרסום
                </button>
              )}
              <button type="button" onClick={() => remove(h, waiting)} className="border border-red-500 text-red-600 rounded-lg px-4 py-1.5 font-bold">
                {waiting ? 'דחייה' : 'הסרה'}
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <section className="px-4 pt-4 sm:px-6 lg:px-8" dir="rtl">
      <h2 className="font-bold text-slate-800 mb-2">מודעות אבל ממתינות לאישור{pending.length > 0 ? ` (${pending.length})` : ''}</h2>
      {failed
        ? <p className="text-sm text-slate-500">לא ניתן לטעון את המודעות. נדרשת הרשאת ניהול תוכן בעיר.</p>
        : pending.length > 0 ? list(pending, true) : <p className="text-sm text-slate-400">אין מודעות ממתינות.</p>}
      {approved.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-bold text-slate-600">מפורסמות ({approved.length})</summary>
          <div className="mt-2">{list(approved, false)}</div>
        </details>
      )}
    </section>
  );
}
