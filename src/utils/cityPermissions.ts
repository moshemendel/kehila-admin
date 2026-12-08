/**
 * Extra rights a city chooses to give a role (cities/{id}.permissions). Each key
 * is enforced in kehila-app (functions / firestore.rules); absent means off.
 */
export type CityPermissionKey = 'mashgiachPublishKashrut';
export type CityPermissions = Partial<Record<CityPermissionKey, boolean>>;

export const CITY_PERMISSIONS: { key: CityPermissionKey; role: string; label: string; help: string }[] = [
  {
    key: 'mashgiachPublishKashrut',
    role: 'משגיח כשרות',
    label: 'פרסום הסרה והחזרה של כשרות',
    help: 'בעסקים שמשויכים אליו בלבד. ההודעה לתושבים מנוסחת אוטומטית. תעודה חדשה ושינויי רמה נשארים אצל אחראי הכשרות.',
  },
];
