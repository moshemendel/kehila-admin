/**
 * One business. Each tab belongs to whoever answers for it (see
 * bizWritableKeys() in kehila-app/firestore.rules): the kashrut authority for
 * the identity a certificate is issued against and the certificates themselves,
 * the owner for what the place says about itself. A tab the user may not edit
 * is shown read-only.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowUpCircle, CheckSquare, Pencil, Plus, ShieldCheck, Square, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import type { business, BusinessDepartment, BusinessType, KosherCertificate, KosherLevel } from '../types';
import { Card, DetailHeader, Field, SaveBar, Tabs, useLeave, useSaver, useTabParam } from '../components/detail';
import { inp } from '../components/formStyles';
import {
  AddressFields, ContactsEditor, NeighborhoodFields, cleanContacts, toContactRows, useCityPlaces, type ContactRow,
} from '../components/placeFields';
import { CertForm, Chips, EMPTY_CERT, categoryChips, type CertDraft } from '../components/kashrutForms';
import ImageUploadField from '../components/ImageUploadField';
import Modal from '../components/Modal';
import TranslationsEditor from '../components/TranslationsEditor';
import ChangeHistory from '../components/ChangeHistory';
import { useImageTracker } from '../utils/useImageTracker';
import { cropToStore, type MoodCrop } from '../utils/moodCrop';
import { useRecord } from '../utils/useRecord';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { appError } from '../utils/dialogs';
import PendingKashrutChanges from '../components/PendingKashrutChanges';
import { notifyKashrutManagers, usePendingKashrutChanges } from '../utils/kashrutChanges';
import { sendPush } from '../utils/push';
import { nanoid } from '../utils/nanoid';
import {
  BUSINESS_TYPES, DIET_CATEGORIES, FOOD_TYPES, allCategoryKeys, categoryText,
  isLegacyFoodTypeKey, kindCategoriesFor, businessTypesOf, businessTypesText,
} from '../utils/businessCategories';
import {
  KASHRUT_PUSH_TITLE, KL_LABEL, KOSHER_LEVELS, changeText, pushBody, createKashrutUpdate, detectCertChanges, foodTypeText,
  isLocalRabbanut, rabbanutPaused, setCertActive, withRabbanutRule,
  type CertChange,
} from '../utils/kashrut';

const DAYS: [string, string][] = [
  ['sunday', 'ראשון'], ['monday', 'שני'], ['tuesday', 'שלישי'], ['wednesday', 'רביעי'],
  ['thursday', 'חמישי'], ['friday', 'שישי'], ['saturday', 'שבת'],
];

type Form = {
  name: string; categories: string[]; businessTypes: BusinessType[]; neighborhood: string; areaId: string;
  address: string; latitude?: number; longitude?: number; isHidden: boolean;
  certs: KosherCertificate[]; departments: BusinessDepartment[]; contacts: ContactRow[];
  phone: string; website: string; description: string; openingHours: Record<string, string>;
  images: string[]; imageCrop?: MoodCrop;
};

const toForm = (b: business): Form => ({
  name: b.name ?? '', categories: allCategoryKeys(b), businessTypes: businessTypesOf(b),
  neighborhood: b.neighborhood ?? '', areaId: b.areaId ?? '', address: b.address ?? '',
  latitude: b.latitude, longitude: b.longitude, isHidden: b.isHidden ?? false,
  certs: b.kosherCertificates ?? [], departments: b.departments ?? [], contacts: toContactRows(b.contacts),
  phone: b.phone ?? '', website: b.website ?? '', description: b.description ?? '',
  openingHours: (b.openingHours as Record<string, string>) ?? {},
  images: [...(b.imageUrl ? [b.imageUrl] : []), ...(b.images ?? []).filter(u => u !== b.imageUrl)],
  imageCrop: b.imageCrop,
});

const toPayload = (f: Form): Record<string, unknown> => ({
  name: f.name, neighborhood: f.neighborhood, areaId: f.areaId || undefined, address: f.address,
  latitude: f.latitude, longitude: f.longitude, isHidden: f.isHidden,
  categories: f.categories,
  category: f.categories.find(c => !isLegacyFoodTypeKey(c)) ?? f.categories[0] ?? '',
  businessType: f.businessTypes[0], businessTypes: f.businessTypes,
  kosherCertificates: f.certs,
  departments: f.departments.filter(d => d.name.trim()).map(d => ({
    id: d.id, name: d.name.trim(), categories: d.categories ?? [],
    ...(d.foodTypes?.length ? { foodTypes: d.foodTypes } : {}),
    kosherLevel: d.kosherLevel.length ? d.kosherLevel : ['regular'],
    ...(d.issuedBy ? { issuedBy: d.issuedBy } : {}),
    ...(d.mashgiachName?.trim() ? { mashgiachName: d.mashgiachName.trim() } : {}),
    ...(d.mashgiachPhone?.trim() ? { mashgiachPhone: d.mashgiachPhone.trim() } : {}),
    ...(d.notes ? { notes: d.notes } : {}),
  })),
  contacts: cleanContacts(f.contacts),
  phone: f.phone, website: f.website, description: f.description, openingHours: f.openingHours,
  imageUrl: f.images[0] ?? '', images: f.images.slice(1),
  // Kept even when default (cover); absent means the picture is shown whole.
  imageCrop: cropToStore(f.imageCrop, f.images[0], true),
});

type Tab = 'identity' | 'kashrut' | 'listing' | 'hours' | 'pictures' | 'translations' | 'history';

const FIELDS: Record<Tab, string[]> = {
  identity: ['name', 'businessType', 'businessTypes', 'neighborhood', 'areaId', 'address', 'latitude', 'longitude'],
  kashrut: ['kosherCertificates', 'departments', 'isHidden'],
  listing: ['categories', 'category', 'description', 'phone', 'website', 'contacts'],
  hours: ['openingHours'],
  pictures: ['imageUrl', 'images', 'imageCrop'],
  translations: [],
  history: [],
};

/** A tab's card; read-only for whoever may not save it. */
function TabCard({ editable, owner, bar, children }: {
  editable: boolean; owner: string; bar: ReactNode; children: ReactNode;
}) {
  return (
    <Card>
      {!editable && <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2 mb-4">לצפייה בלבד. את הטאב הזה עורכים {owner}.</p>}
      <fieldset disabled={!editable} className={`min-w-0 ${editable ? '' : 'opacity-60 pointer-events-none'}`}>{children}</fieldset>
      {editable && bar}
    </Card>
  );
}

export default function BusinessDetailPage() {
  const { cityId = '', id = '' } = useParams<{ cityId: string; id: string }>();
  const navigate = useNavigate();
  const { appUser } = useAuth();
  const cat = useRoleCatalogue();
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  const isAdmin = roles.some(r => cat.byKey(r)?.content);
  // Mirrors bizWritableKeys() in firestore.rules.
  const canIdentity = isAdmin || roles.includes('kosher_manager');
  const canKashrut = canIdentity || (roles.includes('mashgiach') && (appUser?.supervisedBusinessIds ?? []).includes(id));
  const canListing = canIdentity || (appUser?.managedRestaurantIds ?? []).includes(id);
  const canOpen = canKashrut || canListing;
  const editable: Record<Tab, boolean> = {
    identity: canIdentity, kashrut: canKashrut, listing: canListing, hours: canListing, pictures: canListing, translations: false, history: false,
  };

  const places = useCityPlaces(cityId);
  const supervisesThis = roles.includes('mashgiach') && (appUser?.supervisedBusinessIds ?? []).includes(id);
  const pending = usePendingKashrutChanges(cityId, canIdentity, supervisesThis ? [id] : [])
    .filter(c => c.businessId === id);
  const mashgiachMayPublish = places.city?.permissions?.mashgiachPublishKashrut === true;
  const { record, form, update, dirty, save, missing } = useRecord<business, Form>('businesses', id, toForm, toPayload);

  const tabList: { key: Tab; label: string }[] = [
    { key: 'identity', label: 'זהות העסק' },
    { key: 'kashrut', label: `כשרות (${form?.certs.length ?? 0})` },
    { key: 'listing', label: 'פרטים ופרסום' },
    { key: 'hours', label: 'שעות פתיחה' },
    { key: 'pictures', label: 'תמונות' },
  ];
  // Correcting the app's translations is for the dev team and super admins only.
  if (roles.includes('super_admin') || roles.includes('dev')) tabList.push({ key: 'translations', label: 'תרגומים' });
  if (roles.some(r => r === 'super_admin' || r === 'dev' || r === 'city_admin')) tabList.push({ key: 'history', label: 'היסטוריה' });
  // Open on the tab the user came to work on.
  const [tab, setTab] = useTabParam(tabList, canIdentity ? 'identity' : canKashrut ? 'kashrut' : 'listing');

  const [onError] = useState(() => (e: unknown) => { appError(e, 'שגיאה בשמירה'); });
  const { saving, saved, run } = useSaver(onError);

  // Gallery and certificate pictures are tracked apart: each tab settles only its own uploads.
  const galleryTracker = useImageTracker();
  const certTracker = useImageTracker();
  useEffect(() => () => { galleryTracker.discard(); certTracker.discard(); }, [galleryTracker, certTracker]);

  const [certEditId, setCertEditId] = useState<string | 'new' | null>(null);
  const [certDraft, setCertDraft] = useState<CertDraft>(EMPTY_CERT);
  const [certNewId, setCertNewId] = useState('');

  // Offered after the certificates are saved: whether to also tell the public.
  const [alerts, setAlerts] = useState<{ name: string; changes: CertChange[] } | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [publishing, setPublishing] = useState(false);

  const listPath = `/cities/${cityId}/businesses`;
  const tabDirty = (key: Tab) => editable[key] && dirty(FIELDS[key]);
  const back = useLeave(tabList.some(t => tabDirty(t.key)), listPath);

  const gone = missing || (!!record && record.cityId !== cityId);
  useEffect(() => { if (gone) navigate(listPath, { replace: true }); }, [gone, listPath, navigate]);

  if (!record || !form || gone) return <div className="flex items-center justify-center h-64 text-slate-400">טוען...</div>;
  if (!canOpen) return <div className="p-4 sm:p-6 lg:p-8 text-slate-500 text-sm" dir="rtl">אין לך הרשאה לערוך את העסק הזה.</div>;

  const saveTab = () => run(async () => {
    const keys = FIELDS[tab];
    const extra: Record<string, unknown> = {};
    const next = toPayload(form);
    // Each pair is stored together: the single value mirrors the list.
    if (tab === 'identity' && dirty(['businessTypes'])) Object.assign(extra, { businessType: next.businessType, businessTypes: next.businessTypes });
    if (tab === 'listing' && dirty(['categories'])) Object.assign(extra, { category: next.category, categories: next.categories });

    let changes: CertChange[] = [];
    if (tab === 'kashrut') {
      changes = detectCertChanges(record.kosherCertificates ?? [], form.certs);
      // Hidden follows the rabbanut certificate, as on the app's kashrut screen.
      const rabbanut = changes.find(c => c.certType === 'local_rabbanut' && (c.tags.includes('הושבתה') || c.tags.includes('הופעלה')));
      if (rabbanut) {
        extra.isHidden = rabbanut.direction === 'down';
        update({ isHidden: rabbanut.direction === 'down' });
      }
    }

    await save(keys, extra);

    if (tab === 'pictures') galleryTracker.commit(form.images);
    if (tab === 'kashrut') certTracker.commit(form.certs.map(c => c.imageUrl ?? ''));
    // Publishing a change belongs to the kashrut authority, not the mashgiach.
    if (changes.length > 0 && canIdentity) {
      setAlerts({ name: record.name, changes });
      setSelected(new Set(changes.map((_, i) => i)));
    }
    // Certificate pulled or returned by a mashgiach who may not announce it:
    // tell the kashrut manager that it waits.
    if (!canIdentity && !mashgiachMayPublish
        && changes.some(c => c.certType === 'badatz' || c.tags.includes('הופעלה') || c.tags.includes('הושבתה'))) {
      notifyKashrutManagers(id).catch(() => {});
    }
  });

  const publish = async () => {
    if (!alerts) return;
    setPublishing(true);
    try {
      const chosen = alerts.changes.filter((_, i) => selected.has(i));
      for (const ch of chosen) {
        await createKashrutUpdate({
          cityId, businessId: id, businessName: alerts.name,
          direction: ch.direction, certType: ch.certType, tags: ch.tags, note: ch.note,
        });
      }
      await sendPush({
        cityId, cityName: places.city?.name ?? '',
        title: KASHRUT_PUSH_TITLE,
        body: pushBody(alerts.name, chosen),
        channel: 'general',
        sentBy: appUser?.uid ?? '',
        auto: true,
        data: { screen: 'KashrutUpdates' },
        template: { type: 'kashrut', businessId: id, businessName: alerts.name, changes: chosen },
      });
    } catch (e) {
      appError(e, 'שגיאה בפרסום');
    } finally {
      setPublishing(false);
      setAlerts(null);
    }
  };

  const startAddCert = () => { setCertDraft(EMPTY_CERT); setCertNewId(nanoid()); setCertEditId('new'); };
  const startEditCert = (c: KosherCertificate) => {
    setCertDraft({ foodTypes: c.foodTypes ?? [], issuedBy: c.issuedBy, kosherLevel: [...c.kosherLevel], validFrom: c.validFrom, validUntil: c.validUntil, isActive: c.isActive, notes: c.notes ?? '', imageUrl: c.imageUrl ?? '' });
    setCertEditId(c.id);
  };
  const saveCert = () => {
    if (!certDraft.issuedBy.trim()) return;
    if (certEditId === 'new') update({ certs: withRabbanutRule([...form.certs, { ...certDraft, id: certNewId || nanoid() }]) });
    else if (certEditId) update({ certs: withRabbanutRule(form.certs.map(c => (c.id === certEditId ? { ...c, ...certDraft } : c))) });
    setCertEditId(null);
  };
  const deleteCert = (certId: string) => {
    const removed = form.certs.find(c => c.id === certId);
    if (removed?.imageUrl) certTracker.onRemoved(removed.imageUrl);
    update({ certs: form.certs.filter(c => c.id !== certId) });
  };

  const bar = <SaveBar onSave={saveTab} saving={saving}
    disabled={!tabDirty(tab)
      || (tab === 'identity' && !form.name.trim())
      || (tab === 'kashrut' && certEditId !== null)} />;

  const serves = form.businessTypes.includes('serving') || form.businessTypes.includes('catering');

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <DetailHeader title={record.name}
        subtitle={[record.neighborhood, businessTypesText(record), categoryText(record)].filter(Boolean).join(' · ')}
        saved={saved} onBack={back} />
      <Tabs tabs={tabList.map(t => ({ ...t, dirty: tabDirty(t.key) }))} value={tab} onChange={setTab} />

      <div className="max-w-2xl flex flex-col gap-4">
        {tab === 'kashrut' && (
          <PendingKashrutChanges changes={pending} manager={canIdentity} mayPublish={mashgiachMayPublish} />
        )}
        {tab === 'identity' && (
          <TabCard editable={editable.identity} owner="מנהל הכשרות ומנהל התוכן" bar={bar}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="שם *" colSpan><input value={form.name} onChange={e => update({ name: e.target.value })} className={inp} /></Field>
              <Field label="סוג עסק (אפשר כמה)" colSpan>
                {/* A business is at least one thing, so the last chip stays on. */}
                <Chips options={BUSINESS_TYPES} value={form.businessTypes}
                  onChange={businessTypes => { if (businessTypes.length) update({ businessTypes }); }} />
              </Field>
              <NeighborhoodFields places={places} neighborhood={form.neighborhood} areaId={form.areaId} onChange={update} />
              <AddressFields places={places} areaId={form.areaId} address={form.address}
                latitude={form.latitude} longitude={form.longitude}
                onAddress={address => update({ address })} onCoords={update} />
            </div>
          </TabCard>
        )}

        {tab === 'kashrut' && (
          <TabCard editable={editable.kashrut} owner="מנהל הכשרות, מנהל התוכן והמשגיח של העסק" bar={bar}>
            <label className="flex items-center gap-3 text-sm text-slate-600 cursor-pointer mb-4">
              <input type="checkbox" checked={form.isHidden} onChange={e => update({ isHidden: e.target.checked })} className="w-4 h-4 accent-blue-600" />
              הסתר מהאפליקציה (כשרות פגה / בהמתנה)
            </label>
            {canKashrut && !canIdentity && !mashgiachMayPublish && (
              <p className="text-xs text-slate-500 mb-3">פרסום עדכון כשרות לציבור נעשה על ידי אחראי הכשרות.</p>
            )}
            <h3 className="text-sm font-semibold text-slate-700 pt-4 border-t border-slate-100">תעודות כשרות</h3>
            <div className="flex justify-end mb-3">
              {certEditId !== 'new' && (
                <button type="button" onClick={startAddCert} className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium">
                  <Plus size={13} /> הוסף תעודה
                </button>
              )}
            </div>
            <div className="space-y-2">
              {form.certs.map(cert =>
                certEditId === cert.id ? (
                  <CertForm key={cert.id} imageDir={`businesses/${id}/certificates/${cert.id}`} tracker={certTracker}
                    draft={certDraft} onChange={setCertDraft} onSave={saveCert} onCancel={() => setCertEditId(null)} />
                ) : (
                  <div key={cert.id} className={`flex items-center gap-3 p-3 rounded-xl border ${cert.isActive ? 'bg-green-50 border-green-100' : 'bg-slate-50 border-slate-100'}`}>
                    <ShieldCheck size={15} className={cert.isActive ? 'text-green-600' : 'text-slate-300'} />
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm font-medium ${cert.isActive ? 'text-green-800' : 'text-slate-400 line-through'}`}>{cert.issuedBy}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {[foodTypeText(cert.foodTypes) || 'סוג כשרות לא צוין', ...cert.kosherLevel.map(l => KL_LABEL[l])].join(' · ')}
                        {cert.validUntil && ` · תוקף עד ${cert.validUntil}`}
                      </div>
                    </div>
                    {/* Pause or resume without opening the certificate; takes effect on save, like any edit. */}
                    <button type="button" role="switch" aria-checked={cert.isActive}
                      aria-label={`תעודת ${cert.issuedBy} פעילה`}
                      onClick={() => update({ certs: setCertActive(form.certs, record.kosherCertificates ?? [], cert.id, !cert.isActive) })}
                      disabled={!cert.isActive && !isLocalRabbanut(cert) && rabbanutPaused(form.certs)}
                      className="flex items-center gap-2 shrink-0 disabled:opacity-40">
                      <span className={`text-xs ${cert.isActive ? 'text-green-700' : 'text-slate-500'}`}>{cert.isActive ? 'פעילה' : 'מושהית'}</span>
                      <span dir="ltr" className={`flex w-9 h-5 p-0.5 rounded-full transition-colors ${cert.isActive ? 'bg-green-600 justify-end' : 'bg-slate-300 justify-start'}`}>
                        <span className="w-4 h-4 rounded-full bg-white shadow" />
                      </span>
                    </button>
                    <button type="button" onClick={() => startEditCert(cert)} title="ערוך" className="p-1.5 rounded-lg hover:bg-white text-slate-400 hover:text-blue-600"><Pencil size={13} /></button>
                    <button type="button" onClick={() => deleteCert(cert.id)} title="הסר" className="p-1.5 rounded-lg hover:bg-white text-slate-400 hover:text-red-500"><Trash2 size={13} /></button>
                  </div>
                ),
              )}
              {rabbanutPaused(form.certs) && form.certs.some(c => !isLocalRabbanut(c)) && (
                <p className="text-xs text-amber-600">כשרות הרבנות מושהית, ולכן גם התעודות הנוספות. אחרי החזרתה מפעילים אותן בנפרד.</p>
              )}
              {form.certs.length === 0 && certEditId !== 'new' && <p className="text-xs text-slate-400 text-center py-2">אין תעודות כשרות</p>}
              {certEditId === 'new' && (
                <CertForm imageDir={`businesses/${id}/certificates/${certNewId}`} tracker={certTracker}
                  draft={certDraft} onChange={setCertDraft} onSave={saveCert} onCancel={() => setCertEditId(null)} isNew />
              )}
            </div>
            {certEditId !== null && <p className="text-xs text-amber-600 mt-3">יש לסיים את עריכת התעודה לפני השמירה.</p>}
            <h3 className="text-sm font-semibold text-slate-700 mt-5 mb-2 pt-4 border-t border-slate-100">מחלקות עם כשרות נפרדת</h3>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <span className="text-xs text-slate-400">לסופרמרקטים ורשתות שבהם למחלקה יש כשרות משלה.</span>
              <button type="button" onClick={() => update({ departments: [...form.departments, { id: nanoid(), name: '', categories: [], kosherLevel: ['regular'] }] })}
                className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium">
                <Plus size={13} /> הוסף מחלקה
              </button>
            </div>
            <div className="space-y-2 mb-2">
              {form.departments.map(d => {
                const patch = (x: Partial<BusinessDepartment>) => update({ departments: form.departments.map(y => (y.id === d.id ? { ...y, ...x } : y)) });
                const toggle = (level: KosherLevel) => {
                  const has = d.kosherLevel.includes(level);
                  let next = has ? d.kosherLevel.filter(l => l !== level) : [...d.kosherLevel, level];
                  if (!has && level === 'mehadrin') next = next.filter(l => l !== 'regular');
                  if (!has && level === 'regular') next = next.filter(l => l !== 'mehadrin');
                  patch({ kosherLevel: next });
                };
                return (
                  <div key={d.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                    <div className="flex gap-2">
                      <input value={d.name} onChange={e => patch({ name: e.target.value })} placeholder="שם המחלקה (פירות וירקות, דגים...)" className={inp} />
                      <button type="button" title="הסר" onClick={() => update({ departments: form.departments.filter(y => y.id !== d.id) })}
                        className="p-1.5 rounded-lg hover:bg-slate-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                    </div>
                    <Chips options={FOOD_TYPES} value={d.foodTypes ?? []} onChange={foodTypes => patch({ foodTypes })} />
                    <div className="flex flex-wrap gap-1.5">
                      {KOSHER_LEVELS.map(l => (
                        <button key={l.value} type="button" onClick={() => toggle(l.value)}
                          className={`px-2.5 py-1 rounded-lg text-xs border ${d.kosherLevel.includes(l.value) ? 'bg-green-600 text-white border-green-600' : 'bg-white text-slate-600 border-slate-200'}`}>
                          {l.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input value={d.mashgiachName ?? ''} onChange={e => patch({ mashgiachName: e.target.value })} placeholder="שם המשגיח" className={inp} />
                      <input value={d.mashgiachPhone ?? ''} onChange={e => patch({ mashgiachPhone: e.target.value })} placeholder="טלפון המשגיח" className={inp} dir="ltr" />
                    </div>
                  </div>
                );
              })}
              {form.departments.length === 0 && <p className="text-xs text-slate-400 text-center py-2">אין מחלקות — העסק מוצג עם כשרות אחת</p>}
            </div>
          </TabCard>
        )}

        {tab === 'listing' && (
          <TabCard editable={editable.listing} owner="בעל העסק, מנהל הכשרות ומנהל התוכן" bar={bar}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-2">
              <Field label={!form.businessTypes.includes('store') ? 'סוג אוכל' : form.businessTypes.length === 1 ? 'סוג חנות' : 'סוג אוכל / חנות'} colSpan>
                <Chips options={categoryChips(kindCategoriesFor(form.businessTypes))} value={form.categories}
                  onChange={categories => update({ categories })} />
              </Field>
              {serves && (
                <Field label="אפשרויות בתפריט" colSpan>
                  <Chips options={categoryChips(DIET_CATEGORIES)} value={form.categories}
                    onChange={categories => update({ categories })} />
                </Field>
              )}
              <Field label="תיאור" colSpan>
                <textarea value={form.description} rows={3} onChange={e => update({ description: e.target.value })} className={`${inp} resize-none`} />
              </Field>
              <Field label="טלפון"><input value={form.phone} type="tel" onChange={e => update({ phone: e.target.value })} className={inp} /></Field>
              <Field label="אתר אינטרנט"><input value={form.website} type="url" placeholder="https://" onChange={e => update({ website: e.target.value })} className={inp} /></Field>
              <ContactsEditor value={form.contacts} onChange={contacts => update({ contacts })} />
            </div>
          </TabCard>
        )}

        {tab === 'hours' && (
          <TabCard editable={editable.hours} owner="בעל העסק, מנהל הכשרות ומנהל התוכן" bar={bar}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mb-2">
              {DAYS.map(([day, label]) => (
                <div key={day} className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 w-12">{label}</span>
                  <input value={form.openingHours[day] ?? ''} placeholder="09:00–22:00" className={`${inp} flex-1 text-xs`}
                    onChange={e => update({ openingHours: { ...form.openingHours, [day]: e.target.value } })} />
                </div>
              ))}
            </div>
          </TabCard>
        )}

        {tab === 'pictures' && (
          <TabCard editable={editable.pictures} owner="בעל העסק, מנהל הכשרות ומנהל התוכן" bar={bar}>
            <ImageUploadField
              fit="contain"
              dir={`businesses/${id}/gallery`}
              images={form.images}
              onChange={images => update({ images })}
              crop={{ value: form.imageCrop, onChange: imageCrop => update({ imageCrop }), keepDefault: true }}
              tracker={galleryTracker}
            />
          </TabCard>
        )}
      </div>
      {tab === 'translations' && <TranslationsEditor collectionName="businesses" docId={id} />}
      {tab === 'history' && <ChangeHistory cityId={cityId} docId={id} />}

      {/* The certificates are already saved; this only decides whether to publish the change. */}
      <Modal open={!!alerts} title="עדכוני כשרות לפרסום" onClose={() => { if (!publishing) setAlerts(null); }} size="md">
        <p className="text-slate-500 text-sm mb-4">התעודות נשמרו. בחר אילו שינויים לפרסם לציבור</p>
        <div className="space-y-2 mb-4">
          {(alerts?.changes ?? []).map((ch, i) => {
            const sel = selected.has(i);
            const down = ch.direction === 'down';
            return (
              <button key={i} type="button"
                onClick={() => setSelected(prev => { const next = new Set(prev); if (!next.delete(i)) next.add(i); return next; })}
                className={`w-full flex items-start gap-3 p-3 rounded-xl border text-right transition-colors ${sel ? 'border-blue-300 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}>
                {sel ? <CheckSquare size={18} className="text-blue-600 shrink-0 mt-0.5" /> : <Square size={18} className="text-slate-300 shrink-0 mt-0.5" />}
                {down ? <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" /> : <ArrowUpCircle size={16} className="text-emerald-500 shrink-0 mt-0.5" />}
                <div className="flex-1">
                  <div className={`text-sm font-bold ${down ? 'text-red-600' : 'text-emerald-600'}`}>{changeText(ch)}</div>
                  {ch.note && <div className="text-xs text-emerald-600 mt-1 flex items-center gap-1"><ShieldCheck size={11} /> {ch.note}</div>}
                </div>
              </button>
            );
          })}
        </div>
        <button type="button" onClick={publish} disabled={publishing || selected.size === 0}
          className="w-full bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40">
          {publishing ? 'מפרסם...' : selected.size > 0 ? `פרסם ${selected.size} ${selected.size === 1 ? 'עדכון' : 'עדכונים'}` : 'לא נבחרו עדכונים'}
        </button>
        <button type="button" onClick={() => setAlerts(null)} disabled={publishing}
          className="w-full mt-2 px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50 disabled:opacity-40">
          דלג על הפרסום
        </button>
      </Modal>
    </div>
  );
}
