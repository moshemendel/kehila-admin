import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import type { City } from '../types';
import NoticeBuilder from '../notice/NoticeBuilder';

export default function NoticePage() {
  const { cityId } = useParams<{ cityId: string }>();
  const [city, setCity] = useState<City | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      if (snap.exists()) setCity({ id: snap.id, ...snap.data() } as City);
      setLoading(false);
    });
  }, [cityId]);

  if (loading) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">טוען...</div>;
  if (!city) return <div className="p-4 sm:p-6 lg:p-8 text-slate-400 text-sm">העיר לא נמצאה</div>;
  // Keyed by city so the signature and emblem start from this city's.
  return <NoticeBuilder key={city.id} cityId={city.id} cityName={city.name} logoUrl={city.religiousCouncilLogoUrl ?? null} />;
}
