import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { deleteField, doc, getDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { City } from '../types';
import BookletBuilder from '../booklet/BookletBuilder';
import { prepareCover, uploadCover } from '../booklet/cover';
import { deleteCityLogoByUrl } from '../utils/uploadCityLogo';
import { appError } from '../utils/dialogs';

export default function BookletPage() {
  const { cityId } = useParams<{ cityId: string }>();
  const [city, setCity] = useState<City | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      if (snap.exists()) setCity({ id: snap.id, ...snap.data() } as City);
      setLoading(false);
    });
  }, [cityId]);

  // Saves the new cover (or none) on the city, then drops the old file.
  const saveCover = async (file: File | null) => {
    if (!cityId) return;
    setBusy(true);
    try {
      const url = file ? await uploadCover(cityId, (await prepareCover(file)).blob) : null;
      await updateDoc(doc(db, 'cities', cityId), { bookletCoverUrl: url ?? deleteField() });
      const old = city?.bookletCoverUrl;
      setCity(c => c && { ...c, bookletCoverUrl: url ?? undefined });
      if (old) await deleteCityLogoByUrl(old);
    } catch (e) {
      appError(e, 'שגיאה בשמירת השער');
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;
  if (!city) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">העיר לא נמצאה</div>;

  return (
    <BookletBuilder council={city.mourningLiturgy} coverUrl={city.bookletCoverUrl ?? null}
      coverBusy={busy} onCoverFile={saveCover} onCoverRemove={() => saveCover(null)} />
  );
}
