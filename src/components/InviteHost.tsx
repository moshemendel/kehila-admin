import { useEffect, useState } from 'react';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../firebase';
import type { City, Synagogue, business, Mikveh, UserRole } from '../types';
import { emptyDraft, type RoleDraft } from '../utils/roleLogic';
import type { useCityManagers } from '../utils/useCityManagers';
import { InviteModal } from '../pages/UsersPage';

/**
 * The invitation form for a management table, opened in place by the
 * "אין מנהל — הזמן" button of ManagersCell: the table stays where it is and the
 * next shul / mikveh / business can be invited without coming back.
 * The lists it needs are read when it is first opened, not on every page view.
 */
export default function InviteHost({ cm, cityId }: { cm: ReturnType<typeof useCityManagers>; cityId: string }) {
  const [data, setData] = useState<{ cities: City[]; synagogues: Synagogue[]; businesses: business[]; mikvaot: Mikveh[] } | null>(null);
  const req = cm.request;

  useEffect(() => {
    if (!req || data) return;
    let alive = true;
    const rows = <T,>(name: string) => getDocs(collection(db, name)).then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }) as T));
    Promise.all([rows<City>('cities'), rows<Synagogue>('synagogues'), rows<business>('businesses'), rows<Mikveh>('mikvaot')])
      .then(([cities, synagogues, businesses, mikvaot]) => { if (alive) setData({ cities, synagogues, businesses, mikvaot }); })
      .catch(() => {});
    return () => { alive = false; };
  }, [req, data]);

  if (!req || !data) return null;
  const t = cm.inviteTarget(req.kind);
  const draft: RoleDraft = emptyDraft();
  draft.roles = [t.role as UserRole];
  (draft[t.field as keyof RoleDraft] as string[]).push(req.id);

  return (
    <InviteModal open onClose={cm.closeInvite}
      initial={draft} initialLabel={`מנהל ${req.name}`}
      currentCityId={cityId} cities={data.cities}
      all={{ synagogues: data.synagogues, businesses: data.businesses, mikvaot: data.mikvaot }} />
  );
}
