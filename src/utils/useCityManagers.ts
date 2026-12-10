import { useEffect, useMemo, useState } from 'react';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useAuth } from '../contexts/AuthContext';
import type { AppUser, UserRole } from '../types';

/**
 * Which accounts run which synagogue / mikveh / business, for the "מנהל" column
 * of the management tables.
 *
 * One query for the whole city (keyed on homeCityId — the field the users read
 * rule checks, so it is allowed for the admins who may see accounts at all),
 * then answered per row from memory. Anyone else — a gabbai opening their own
 * shul's table — is not allowed to read accounts, so for them `allowed` is false
 * and the column simply is not shown, instead of showing "no manager" about
 * something they cannot see.
 */
export type ManagedKind = 'synagogue' | 'mikveh' | 'business';

/** The assignment array each kind is stored in, per role that holds it. */
const FIELDS: Record<ManagedKind, (keyof AppUser)[]> = {
  synagogue: ['managedSynagogueIds'],
  mikveh:    ['managedMikvehIds'],
  business:  ['managedRestaurantIds', 'supervisedBusinessIds'],
};

/** Who may invite someone to run a thing of this kind — mirrors mayGrant() in functions/src/invites.ts. */
const INVITER: Record<ManagedKind, UserRole[]> = {
  synagogue: ['super_admin', 'dev', 'city_admin', 'synagogue_manager'],
  mikveh:    ['super_admin', 'dev', 'city_admin', 'mikveh_manager'],
  business:  ['super_admin', 'dev', 'city_admin', 'kosher_manager'],
};

export function useCityManagers(cityId: string) {
  const { appUser } = useAuth();
  const myRoles = useMemo(
    () => (appUser?.roles ?? (appUser?.role ? [appUser.role] : [])) as UserRole[],
    [appUser],
  );
  const mayRead = myRoles.some((r) => INVITER.synagogue.concat(INVITER.mikveh, INVITER.business).includes(r));
  const [users, setUsers] = useState<AppUser[] | null>(null);
  /** Invitations still open for this city — only readable by its admins, so empty for others. */
  const [pending, setPending] = useState<{ assignments: Record<string, string[]>; by: string; at: Date | null }[]>([]);
  /** The invitation the table's "הזמן" button asked for; InviteHost shows it in place. */
  const [request, setRequest] = useState<{ kind: ManagedKind; id: string; name: string } | null>(null);

  useEffect(() => {
    if (!mayRead || !cityId) return;
    let alive = true;
    getDocs(query(collection(db, 'users'), where('homeCityId', '==', cityId)))
      .then((snap) => { if (alive) setUsers(snap.docs.map((d) => ({ uid: d.id, ...d.data() } as AppUser))); })
      .catch(() => { if (alive) setUsers(null); });
    getDocs(query(collection(db, 'invites'), where('cityId', '==', cityId)))
      .then((snap) => { if (alive) setPending(snap.docs.map((d) => d.data()).filter((x) =>
        x.status === 'open' && x.expiresAt?.toMillis?.() > Date.now())
        .map((x) => ({ assignments: x.assignments ?? {}, by: x.createdByName ?? '', at: x.createdAt?.toDate?.() ?? null }))); })
      .catch(() => {});
    return () => { alive = false; };
  }, [mayRead, cityId]);

  return {
    /** False until the accounts have loaded (or when this viewer may not read them). */
    allowed: users !== null,
    request,
    requestInvite: (kind: ManagedKind, id: string, name: string) => setRequest({ kind, id, name }),
    closeInvite: () => setRequest(null),
    /** Sort key for the column: empty (so first when ascending) when nobody runs it. */
    sortKey: (kind: ManagedKind, id: string): string =>
      (users ?? []).filter((u) => FIELDS[kind].some((f) => ((u[f] as string[] | undefined) ?? []).includes(id)))
        .map((u) => u.displayName || u.email).join(', '),
    managersOf: (kind: ManagedKind, id: string): AppUser[] =>
      (users ?? []).filter((u) => FIELDS[kind].some((f) => ((u[f] as string[] | undefined) ?? []).includes(id))),
    /** An invitation already sent for this thing and not yet used, expired or cancelled. */
    pendingFor: (kind: ManagedKind, id: string) =>
      pending.find((p) => FIELDS[kind].some((f) => (p.assignments[f as string] ?? []).includes(id))) ?? null,
    canInvite: (kind: ManagedKind) => myRoles.some((r) => INVITER[kind].includes(r)),
    /** Default role and field for an invitation to run one of these. */
    inviteTarget: (kind: ManagedKind): { role: UserRole; field: string } => {
      if (kind === 'synagogue') return { role: 'gabbai', field: 'managedSynagogueIds' };
      if (kind === 'mikveh')    return { role: 'mikveh_attendant', field: 'managedMikvehIds' };
      // A kosher_manager who is not also the city's admin can appoint only a mashgiach.
      const owner = myRoles.some((r) => ['super_admin', 'dev', 'city_admin'].includes(r));
      return owner ? { role: 'business_manager', field: 'managedRestaurantIds' }
                   : { role: 'mashgiach', field: 'supervisedBusinessIds' };
    },
  };
}
