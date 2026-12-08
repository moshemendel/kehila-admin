/**
 * Certificates pulled or returned and not yet announced. The server records
 * them (kehila-app functions, recordKashrutChange) and publishes them; the
 * client only asks.
 */
import { useEffect, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { getFunctions, httpsCallable } from 'firebase/functions';
import app, { db } from '../firebase';

export interface KashrutChange {
  id: string;
  cityId: string;
  businessId: string;
  businessName: string;
  certType: 'local_rabbanut' | 'badatz';
  issuedBy: string;
  direction: 'up' | 'down';
  kind: 'removed' | 'returned' | 'added';
  status: 'pending' | 'published' | 'dismissed';
}

const call = httpsCallable<Record<string, string>, { sent: number }>(
  getFunctions(app, 'europe-west1'), 'kashrutChangeAction');

export const publishKashrutChange = (changeId: string) => call({ action: 'publish', changeId });
export const dismissKashrutChange = (changeId: string) => call({ action: 'dismiss', changeId });
export const notifyKashrutManagers = (businessId: string) => call({ action: 'notify', businessId });

/**
 * Pending changes: the whole city's for a manager, otherwise those of the listed
 * businesses (a mashgiach's). The rules refuse any wider query.
 */
export function usePendingKashrutChanges(cityId: string, manager: boolean, businessIds: string[]): KashrutChange[] {
  const [bySource, setBySource] = useState<Record<string, KashrutChange[]>>({});
  const ids = businessIds.join(',');

  useEffect(() => {
    setBySource({});
    if (!cityId) return;
    const sources: [string, string, string][] = manager
      ? [['city', 'cityId', cityId]]
      : ids.split(',').filter(Boolean).map(id => [id, 'businessId', id]);
    const stops = sources.map(([key, field, value]) => onSnapshot(
      query(collection(db, 'kashrutChanges'), where(field, '==', value)),
      snap => setBySource(prev => ({ ...prev, [key]: snap.docs.map(d => ({ ...d.data(), id: d.id }) as KashrutChange) })),
      () => {},
    ));
    return () => stops.forEach(stop => stop());
  }, [cityId, manager, ids]);

  return Object.values(bySource).flat().filter(c => c.status === 'pending' && c.cityId === cityId);
}
