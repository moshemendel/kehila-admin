import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import type { HoursBlock, Mikveh, MikvehAudience, MikvehFeature } from '../types';
import MikvehFeaturePicker from '../components/MikvehFeaturePicker';
import MikvehAudiencePicker from '../components/MikvehAudiencePicker';
import { Card, DetailHeader, Field, SaveBar, Tabs, useLeave, useSaver, useTabParam } from '../components/detail';
import { inp } from '../components/formStyles';
import {
  AddressFields, ContactsEditor, NeighborhoodFields, cleanContacts, toContactRows, useCityPlaces, type ContactRow,
} from '../components/placeFields';
import HoursScheduleEditor from '../components/HoursScheduleEditor';
import ImageUploadField from '../components/ImageUploadField';
import TranslationsEditor from '../components/TranslationsEditor';
import ChangeHistory from '../components/ChangeHistory';
import { useImageTracker } from '../utils/useImageTracker';
import { cropToStore, type MoodCrop } from '../utils/moodCrop';
import { useRecord } from '../utils/useRecord';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { appError } from '../utils/dialogs';
import { EMPTY_APPT_CONFIG, audiencesLabel, mikvehAudiences, typeFromAudiences, type ApptConfig } from '../utils/mikveh';

type Form = {
  name: string; audiences: MikvehAudience[]; features: MikvehFeature[]; neighborhood: string; areaId: string; address: string; phone: string; notes: string;
  latitude?: number; longitude?: number; contacts: ContactRow[]; hoursSchedule: HoursBlock[];
  requiresAppointment: boolean; appointmentConfig: ApptConfig; images: string[]; imageCrop?: MoodCrop;
};

const toForm = (m: Mikveh): Form => ({
  name: m.name ?? '', audiences: mikvehAudiences(m), features: m.features ?? [], neighborhood: m.neighborhood ?? '', areaId: m.areaId ?? '',
  address: m.address ?? '', phone: m.phone ?? '', notes: m.notes ?? '',
  latitude: m.latitude, longitude: m.longitude,
  contacts: toContactRows(m.contacts), hoursSchedule: m.hoursSchedule ?? [],
  requiresAppointment: !!m.requiresAppointment,
  // Merged over the defaults: a record saved before a setting existed has no value for it.
  appointmentConfig: { ...EMPTY_APPT_CONFIG, ...(m.appointmentConfig ?? {}) },
  images: [...(m.imageUrl ? [m.imageUrl] : []), ...(m.images ?? []).filter(u => u !== m.imageUrl)],
  imageCrop: m.imageCrop,
});

const toPayload = (f: Form): Record<string, unknown> => ({
  name: f.name, audiences: f.audiences, features: f.features, type: typeFromAudiences(f.audiences), neighborhood: f.neighborhood, areaId: f.areaId, address: f.address,
  phone: f.phone, notes: f.notes, latitude: f.latitude, longitude: f.longitude,
  contacts: cleanContacts(f.contacts), hoursSchedule: f.hoursSchedule,
  requiresAppointment: f.requiresAppointment,
  appointmentConfig: f.requiresAppointment ? f.appointmentConfig : null,
  imageUrl: f.images[0] ?? '', images: f.images.slice(1), imageCrop: cropToStore(f.imageCrop, f.images[0]),
});

const TAB_FIELDS: Record<Tab, string[]> = {
  details: ['name', 'type', 'audiences', 'features', 'neighborhood', 'areaId', 'address', 'phone', 'notes', 'latitude', 'longitude', 'contacts'],
  hours: ['hoursSchedule'],
  appointments: ['requiresAppointment', 'appointmentConfig'],
  pictures: ['imageUrl', 'images', 'imageCrop'],
  translations: [],
  history: [],
};
type Tab = 'details' | 'hours' | 'appointments' | 'pictures' | 'translations' | 'history';
const TABS: { key: Tab; label: string }[] = [
  { key: 'details', label: 'פרטים' },
  { key: 'hours', label: 'שעות פתיחה' },
  { key: 'appointments', label: 'תורים' },
  { key: 'pictures', label: 'תמונות' },
];

export default function MikvehDetailPage() {
  const { cityId = '', id = '' } = useParams<{ cityId: string; id: string }>();
  const navigate = useNavigate();
  const { appUser } = useAuth();
  const cat = useRoleCatalogue();
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  const isAdmin = roles.some(r => cat.byKey(r)?.content) || roles.includes('mikveh_manager');
  const canEdit = isAdmin || (roles.includes('mikveh_attendant') && (appUser?.managedMikvehIds ?? []).includes(id));

  // Correcting the app's translations is for the dev team and super admins only.
  const canEditTranslations = roles.includes('super_admin') || roles.includes('dev');
  const canSeeHistory = canEditTranslations || roles.includes('city_admin');
  const tabs: { key: Tab; label: string }[] = [
    ...TABS,
    ...(canEditTranslations ? [{ key: 'translations' as const, label: 'תרגומים' }] : []),
    ...(canSeeHistory ? [{ key: 'history' as const, label: 'היסטוריה' }] : []),
  ];

  const places = useCityPlaces(cityId);
  const { record, form, update, dirty, save, missing } = useRecord<Mikveh, Form>('mikvaot', id, toForm, toPayload);
  const [tab, setTab] = useTabParam(tabs);
  const [onError] = useState(() => (e: unknown) => { appError(e, 'שגיאה בשמירה'); });
  const { saving, saved, run } = useSaver(onError);
  const imageTracker = useImageTracker();
  // Leaving the page with unsaved uploads: don't strand them in Storage.
  useEffect(() => () => imageTracker.discard(), [imageTracker]);

  const listPath = `/cities/${cityId}/mikvaot`;
  const anyDirty = TABS.some(t => dirty(TAB_FIELDS[t.key]));
  const back = useLeave(anyDirty, listPath);

  const gone = missing || (!!record && record.cityId !== cityId);
  useEffect(() => { if (gone) navigate(listPath, { replace: true }); }, [gone, listPath, navigate]);

  if (!record || !form || gone) return <div className="flex items-center justify-center h-64 text-slate-400">טוען...</div>;
  if (!canEdit) return <div className="p-4 sm:p-6 lg:p-8 text-slate-500 text-sm" dir="rtl">אין לך הרשאה לערוך את המקווה הזה.</div>;

  const saveTab = () => run(async () => {
    await save(TAB_FIELDS[tab]);
    if (tab === 'pictures') imageTracker.commit(form.images);
  });
  const config = (patch: Partial<ApptConfig>) => update({ appointmentConfig: { ...form.appointmentConfig, ...patch } });
  const needsContact = tab === 'details' && !form.contacts[0]?.name.trim();
  const bar = <SaveBar onSave={saveTab} saving={saving}
    disabled={!dirty(TAB_FIELDS[tab]) || (tab === 'details' && (!form.name.trim() || needsContact))} />;

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <DetailHeader title={record.name} subtitle={[record.neighborhood, audiencesLabel(record)].filter(Boolean).join(' · ')}
        saved={saved} onBack={back} />
      <Tabs tabs={tabs.map(t => ({ ...t, dirty: dirty(TAB_FIELDS[t.key]) }))} value={tab} onChange={setTab} />

      <div className="max-w-2xl flex flex-col gap-4">
        {tab === 'details' && (
          <Card>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="שם *" colSpan><input value={form.name} onChange={e => update({ name: e.target.value })} className={inp} /></Field>
              <Field label="למי המקווה">
                <MikvehAudiencePicker value={form.audiences} onChange={audiences => update({ audiences })} />
              </Field>
              <Field label="מאפיינים" colSpan>
                <MikvehFeaturePicker value={form.features} onChange={features => update({ features })} />
              </Field>
              <Field label="טלפון (קו ישיר)"><input value={form.phone} type="tel" onChange={e => update({ phone: e.target.value })} className={inp} /></Field>
              <NeighborhoodFields places={places} neighborhood={form.neighborhood} areaId={form.areaId} onChange={update} />
              <AddressFields places={places} areaId={form.areaId} address={form.address}
                latitude={form.latitude} longitude={form.longitude}
                onAddress={address => update({ address })} onCoords={update} />
              <ContactsEditor value={form.contacts} onChange={contacts => update({ contacts })} />
              <Field label="הערות" colSpan>
                <textarea value={form.notes} onChange={e => update({ notes: e.target.value })} rows={3} className={`${inp} resize-none`} />
              </Field>
              {needsContact && <p className="sm:col-span-2 text-xs text-amber-600">כדי לשמור יש להוסיף לפחות איש קשר אחד.</p>}
            </div>
            {bar}
          </Card>
        )}

        {tab === 'hours' && (
          <Card>
            <p className="text-xs text-slate-400 mb-3">השעות משמשות גם ליצירת התורים אונליין.</p>
            <HoursScheduleEditor holidays value={form.hoursSchedule} onChange={hoursSchedule => update({ hoursSchedule })} />
            {bar}
          </Card>
        )}

        {tab === 'appointments' && (
          <Card>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Field label="תיאום מראש" colSpan>
                <select value={form.requiresAppointment ? 'yes' : 'no'}
                  onChange={e => update({ requiresAppointment: e.target.value === 'yes' })} className={inp}>
                  <option value="no">לא נדרש</option>
                  <option value="yes">נדרש</option>
                </select>
              </Field>
              {form.requiresAppointment && (
                <>
                  <div className="sm:col-span-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <Field label="משך תור (דקות)">
                      <input type="number" min={5} step={5} value={form.appointmentConfig.slotDurationMin}
                        onChange={e => config({ slotDurationMin: parseInt(e.target.value) || 30 })} className={inp} />
                    </Field>
                    <Field label="חדרי הכנה (מקבילים)">
                      <input type="number" min={1} step={1} value={form.appointmentConfig.parallelTracks}
                        onChange={e => config({ parallelTracks: parseInt(e.target.value) || 1 })} className={inp} />
                    </Field>
                    <Field label="מכפיל זמן הכנה">
                      <select value={form.appointmentConfig.prepMultiplier}
                        onChange={e => config({ prepMultiplier: parseInt(e.target.value) })} className={inp}>
                        <option value={2}>×2</option>
                        <option value={3}>×3</option>
                      </select>
                    </Field>
                  </div>
                  <p className="sm:col-span-3 text-xs text-slate-400">שעות התורים מבוססות על הטאב "שעות פתיחה".</p>
                </>
              )}
            </div>
            {bar}
          </Card>
        )}

        {tab === 'pictures' && (
          <Card>
            <ImageUploadField
              dir={`mikvaot/${id}/gallery`}
              images={form.images}
              onChange={images => update({ images })}
              crop={{ value: form.imageCrop, onChange: imageCrop => update({ imageCrop }) }}
              primaryLabel="תמונת אווירה"
              tracker={imageTracker}
            />
            {bar}
          </Card>
        )}
      </div>
      {tab === 'translations' && <TranslationsEditor collectionName="mikvaot" docId={id} />}
      {tab === 'history' && canSeeHistory && <ChangeHistory cityId={cityId} docId={id} />}
    </div>
  );
}
