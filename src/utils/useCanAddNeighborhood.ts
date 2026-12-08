import { useAuth } from '../contexts/AuthContext';

/**
 * The neighbourhood list lives on the city record, which firestore.rules lets
 * only super_admin / dev and that city's city_admin write.
 */
export function useCanAddNeighborhood(cityId: string) {
  const { appUser } = useAuth();
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  return roles.includes('super_admin') || roles.includes('dev')
    || (roles.includes('city_admin') && appUser?.homeCityId === cityId);
}
