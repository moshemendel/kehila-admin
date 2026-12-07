import { useEffect, useState } from 'react';
import {
  collection, getDocs, query, where, doc, setDoc, deleteDoc, addDoc,
  serverTimestamp, documentId, deleteField, getDoc, updateDoc, arrayUnion, Timestamp,
} from 'firebase/firestore';
import { db } from '../firebase';
import { useParams, useLocation } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useMapSync } from '../contexts/MapSyncContext';
import type { business, BusinessDepartment, BusinessType, FoodType, KosherCertificate, KosherLevel, City, KashrutUpdate, Area } from '../types';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import AddressGeocodeField from '../components/AddressGeocodeField';
import ExcelImportModal from '../components/ExcelImportModal';
import { exportToExcel } from '../utils/excel';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { Plus, Pencil, Trash2, Upload, Download, ShieldCheck, EyeOff, MapPin, Square, CheckSquare, AlertTriangle, ArrowUpCircle } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import { MapContainer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { nanoid } from '../utils/nanoid';
import ImageUploadField from '../components/ImageUploadField';
import { useImageTracker, type ImageTracker } from '../utils/useImageTracker';
import { cropToStore, type MoodCrop } from '../utils/moodCrop';
import { sendPush } from '../utils/push';
import MapTiles from '../components/MapTiles';
import { appError } from '../utils/dialogs';
import {
  BUSINESS_TYPES, CATEGORY_LABELS, DIET_CATEGORIES, FOOD_TYPES, allCategoryKeys, categoryText,
  isLegacyFoodTypeKey, kindCategoriesFor, parseCategories, businessTypesOf, businessTypesText, foodTypesText,
} from '../utils/businessCategories';

// Admin-created certs never set certifierType (that field only exists on kehila-app's
// richer type), so this is the name-based fallback kehila-app's own isLocalRabbanut
// already falls back to for legacy certs — kept in sync with that heuristic.
function isLocalRabbanut(c: KosherCertificate): boolean {
  return (c.issuedBy ?? '').includes('רבנות');
}

interface CertChange {
  direction: 'up' | 'down';
  certType: 'local_rabbanut' | 'badatz';
  tags: string[];
  note?: string;
}

// Mirrors kehila-app's detectCertChanges (services/restaurants.ts) so a change made
// here and a change made on mobile produce identical kashrutUpdates entries/wording.
function detectCertChanges(
  oldCerts: KosherCertificate[],
  newCerts: KosherCertificate[],
): CertChange[] {
  const changes: CertChange[] = [];

  const oldRab = oldCerts.find(isLocalRabbanut) ?? oldCerts[0];
  const newRab = newCerts.find(isLocalRabbanut) ?? newCerts[0];
  const wasActive   = oldRab?.isActive ?? false;
  const isActive    = newRab?.isActive ?? false;
  const wasMehadrin = (oldRab?.kosherLevel ?? []).includes('mehadrin');
  const isMehadrin  = (newRab?.kosherLevel ?? []).includes('mehadrin');

  if (wasActive !== isActive) {
    changes.push({
      direction: isActive ? 'up' : 'down',
      certType: 'local_rabbanut',
      tags: [isActive ? 'הופעלה' : 'הושבתה'],
    });
  } else if (wasActive && isActive && wasMehadrin !== isMehadrin) {
    changes.push({
      direction: isMehadrin ? 'up' : 'down',
      certType: 'local_rabbanut',
      tags: [isMehadrin ? 'מהדרין' : 'רגיל'],
    });
  }

  const oldBadatz = oldCerts.filter((c) => c !== oldRab);
  const newBadatz = newCerts.filter((c) => c !== newRab);
  const rabbanutStillActive = isActive;

  for (const old of oldBadatz) {
    if (!old.isActive) continue;
    const match = newBadatz.find((n) => n.id === old.id || n.issuedBy === old.issuedBy);
    if (!match || !match.isActive) {
      changes.push({
        direction: 'down',
        certType: 'badatz',
        tags: [old.issuedBy || 'בד"ץ'],
        note: rabbanutStillActive ? 'כשרות הרבנות בתוקף' : undefined,
      });
    }
  }

  for (const nw of newBadatz) {
    if (!nw.isActive) continue;
    const match = oldBadatz.find((o) => o.id === nw.id || o.issuedBy === nw.issuedBy);
    if (!match || !match.isActive) {
      changes.push({
        direction: 'up',
        certType: 'badatz',
        tags: [nw.issuedBy || 'בד"ץ'],
      });
    }
  }

  return changes;
}

// Same phrasing as kehila-app's formatKashrutUpdateTitle/Detail (services/kashrutUpdates.ts)
// so a push/feed entry reads identically regardless of which app triggered it.
function changeTitle(ch: CertChange): string {
  const down = ch.direction === 'down';
  if (ch.certType === 'local_rabbanut') return down ? 'שינוי כשרות רבנות' : 'שדרוג כשרות רבנות';
  if (ch.certType === 'badatz')         return down ? 'הסרת בד"ץ'         : 'הוספת בד"ץ';
  return down ? 'ירידת כשרות' : 'שדרוג כשרות';
}

function changeDetail(ch: CertChange): string {
  const tag = ch.tags.join(' · ');
  if (ch.certType === 'local_rabbanut') return ch.direction === 'up' ? `שודרגה ל${tag}` : `שונתה ל${tag}`;
  if (ch.certType === 'badatz')         return ch.direction === 'up' ? `נוסף: ${tag}`    : `הוסר: ${tag}`;
  return tag;
}

const KASHRUT_UPDATE_TTL_DAYS = 30;

// Writes to the same kashrutUpdates collection kehila-app's ManageKosherScreen writes
// to, so console-made cert changes show up in mobile's "עדכוני כשרות" feed too.
async function createKashrutUpdate(data: Omit<KashrutUpdate, 'id' | 'createdAt' | 'expiresAt'>) {
  const expiresAt = Timestamp.fromDate(new Date(Date.now() + KASHRUT_UPDATE_TTL_DAYS * 24 * 60 * 60 * 1000));
  const payload: Record<string, any> = { createdAt: serverTimestamp(), expiresAt };
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) payload[k] = v;
  }
  await addDoc(collection(db, 'kashrutUpdates'), payload);
}

// ─── Map picker ───────────────────────────────────────────────────────────────

const PIN_ICON = L.divIcon({
  html: `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="#1B3A6B">
    <path d="M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z"/>
  </svg>`,
  className: '', iconAnchor: [16, 32], iconSize: [32, 32],
});
function MapClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: e => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}
function MapPicker({ lat, lng, onPick }: { lat: number | null; lng: number | null; onPick: (lat: number, lng: number) => void }) {
  return (
    <MapContainer center={lat !== null && lng !== null ? [lat, lng] : [31.5, 35.0]} zoom={lat !== null && lng !== null ? 15 : 10} style={{ height: '100%', width: '100%' }}>
      <MapTiles defaultSatellite />
      <MapClickHandler onPick={onPick} />
      {lat !== null && lng !== null && <Marker position={[lat, lng]} icon={PIN_ICON} />}
    </MapContainer>
  );
}

// ─── Constants ────────────────────────────────────────────────────────────────

/** Multi-choice pill buttons. */
function Chips<K extends string>({ options, value, onChange }: {
  options: { key: K; label: string }[]; value: K[]; onChange: (next: K[]) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map(({ key, label }) => {
        const on = value.includes(key);
        return (
          <button key={key} type="button" onClick={() => onChange(on ? value.filter(v => v !== key) : [...value, key])}
            className={`px-2.5 py-1 rounded-lg text-xs border ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'bg-white text-slate-600 border-slate-200'}`}>
            {label}
          </button>
        );
      })}
    </div>
  );
}

const categoryChips = (keys: string[]) => keys.map(key => ({ key, label: CATEGORY_LABELS[key] ?? key }));

/** The computed list columns, so the search box finds what they show. */
const listSearchText = (r: business) => [businessTypesText(r), categoryText(r), foodTypesText(r)].join(' ');

const foodTypeText = (types?: FoodType[]) => FOOD_TYPES.filter(t => types?.includes(t.key)).map(t => t.label).join(' / ');

const KOSHER_LEVELS: { value: KosherLevel; label: string }[] = [
  { value: 'mehadrin',      label: 'מהדרין'      },
  { value: 'regular',       label: 'רגיל'         },
  { value: 'chalav_israel', label: 'חלב ישראל'   },
  { value: 'bishul_israel', label: 'בישול ישראל' },
  { value: 'glatt',         label: 'גלאט'         },
];

const KL_LABEL: Record<KosherLevel, string> = Object.fromEntries(
  KOSHER_LEVELS.map(({ value, label }) => [value, label])
) as Record<KosherLevel, string>;

const DAYS_HE = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DAYS_EN = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'] as const;

const EMPTY_FORM = {
  name: '', categories: [] as string[], businessTypes: ['serving'] as BusinessType[], neighborhood: '', areaId: '', address: '',
  phone: '', website: '', description: '', isHidden: false,
  latitude:  undefined as number | undefined,
  longitude: undefined as number | undefined,
  openingHours: {} as Record<string, string>,
};

type CertDraft = Omit<KosherCertificate, 'id'>;

const EMPTY_CERT: CertDraft = {
  issuedBy: '', kosherLevel: [], validFrom: '', validUntil: '', isActive: true, notes: '', imageUrl: '',
};


// ─── CertForm component ───────────────────────────────────────────────────────

function CertForm({ draft, onChange, onSave, onCancel, isNew, imageDir, tracker }: {
  imageDir: string;
  tracker: ImageTracker;
  draft: CertDraft;
  onChange: (d: CertDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  isNew?: boolean;
}) {
  const toggleLevel = (level: KosherLevel) => {
    const next = draft.kosherLevel.includes(level)
      ? draft.kosherLevel.filter(l => l !== level)
      : [...draft.kosherLevel, level];
    onChange({ ...draft, kosherLevel: next });
  };

  return (
    <div className="border border-blue-200 bg-blue-50/40 rounded-xl p-4 space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2">
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">מגיש התעודה *</label>
          <input
            value={draft.issuedBy}
            onChange={e => onChange({ ...draft, issuedBy: e.target.value })}
            className={inp}
            placeholder='מעלה אדומים, בד"ץ מהדרין...'
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">תוקף מ</label>
          <input type="date" value={draft.validFrom}
            onChange={e => onChange({ ...draft, validFrom: e.target.value })} className={inp} />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-600 mb-1.5">תוקף עד</label>
          <input type="date" value={draft.validUntil}
            onChange={e => onChange({ ...draft, validUntil: e.target.value })} className={inp} />
        </div>
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-2">בשרי / חלבי / פרווה</label>
        <Chips options={FOOD_TYPES} value={draft.foodTypes ?? []} onChange={foodTypes => onChange({ ...draft, foodTypes })} />
      </div>

      <div>
        <label className="block text-xs font-semibold text-slate-600 mb-2">רמת כשרות</label>
        <div className="flex flex-wrap gap-2">
          {KOSHER_LEVELS.map(({ value, label }) => (
            <button key={value} type="button" onClick={() => toggleLevel(value)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                draft.kosherLevel.includes(value)
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 border border-slate-200 hover:border-blue-300'
              }`}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <ImageUploadField
        single
        fit="contain"
        aspect="4 / 3"
        title="תמונת התעודה"
        dir={imageDir}
        images={draft.imageUrl ? [draft.imageUrl] : []}
        onChange={imgs => onChange({ ...draft, imageUrl: imgs[0] ?? '' })}
        tracker={tracker}
      />

      <div className="flex items-center justify-between pt-1">
        <label className="flex items-center gap-2 text-sm text-slate-600 cursor-pointer">
          <input type="checkbox" checked={draft.isActive}
            onChange={e => onChange({ ...draft, isActive: e.target.checked })}
            className="w-4 h-4 accent-blue-600" />
          תעודה פעילה
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={onCancel}
            className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg hover:bg-white bg-white/60">
            ביטול
          </button>
          <button type="button" onClick={onSave} disabled={!draft.issuedBy.trim()}
            className="px-3 py-1.5 text-xs bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:opacity-50">
            {isNew ? 'הוסף תעודה' : 'שמור'}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function BusinessesPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { appUser }     = useAuth();
  const { setMarkers }  = useMapSync();
  const location        = useLocation();

  // Route-based view mode: /kosher = kashrut mgmt, /businesses = ops mgmt
  const isOpsView      = location.pathname.endsWith('/businesses');
  const isKashrutView  = !isOpsView;

  const cat            = useRoleCatalogue();
  // A business manager can hold other roles too — check the full roles array, not just the primary role.
  const roles          = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  const isBizManager   = roles.includes('business_manager');
  // Content authority, not account authority — a content_admin manages what the
  // app publishes, and businesses are exactly that. Named the three roles that
  // existed when it was written and so missed content_admin entirely; asked of
  // the catalogue it mirrors managesContentIn() in firestore.rules, which is
  // what actually decides whether the save goes through.
  const isAdmin        = roles.some(r => cat.byKey(r)?.content);
  const myBizIds       = appUser?.managedRestaurantIds ?? [];

  // On kashrut tab: show kashrut fields + cert CRUD + add/delete
  const canManageKash  = isKashrutView;
  // On businesses tab: show ops fields; business_manager filtered to their own
  const canManageOps   = isOpsView;

  // Business state
  const [data,       setData]       = useState<business[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [modalOpen,  setModalOpen]  = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing,    setEditing]    = useState<business | null>(null);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [saving,     setSaving]     = useState(false);
  const [deleteId,   setDeleteId]   = useState<string | null>(null);

  // Certificate state (canManageKash only)
  const [certs,      setCerts]      = useState<KosherCertificate[]>([]);
  const [departments, setDepartments] = useState<BusinessDepartment[]>([]);
  const [certEditId, setCertEditId] = useState<string | 'new' | null>(null);
  const [certDraft,  setCertDraft]  = useState<CertDraft>(EMPTY_CERT);

  // Post-save "publish this kashrut change?" confirmation (canManageKash only) —
  // the business doc is already saved by the time this shows; this only decides
  // whether to also write a kashrutUpdates entry + push notification.
  const [certAlertsToConfirm, setCertAlertsToConfirm] = useState<{ id: string; name: string; changes: CertChange[] } | null>(null);
  const [selectedCertAlerts,  setSelectedCertAlerts]  = useState<Set<number>>(new Set());
  const [publishingCertAlerts, setPublishingCertAlerts] = useState(false);

  // Image state (canManageOps)
  const [images,     setImages]     = useState<string[]>([]);  // ordered; [0] = primary
  const [pendingId,  setPendingId]  = useState('');  // doc ID for new businesses
  // Uploads/removals (gallery + certificate pictures) are settled on save or cancel.
  const [imageCrop, setImageCrop] = useState<MoodCrop | undefined>(undefined);
  const imageTracker = useImageTracker();
  const [certNewId,  setCertNewId]  = useState('');  // pre-allocated id of the certificate being added

  // Neighborhood dropdown
  const [neighborhoods,       setNeighborhoods]       = useState<string[]>([]);
  const [addingNeighborhood,  setAddingNeighborhood]  = useState(false);
  const [newNeighborhoodText, setNewNeighborhoodText] = useState('');
  const [cityName, setCityName] = useState('');
  const [cityCoords, setCityCoords] = useState<{ lat?: number; lon?: number }>({});

  // Areas — a regional council's settlements, or a plain city's own one (in
  // which case this whole layer stays hidden, everywhere it's used below —
  // the "golden rule" from kehila-app's own area-migration work).
  const [areas, setAreas] = useState<Area[]>([]);
  const [areaFilter, setAreaFilter] = useState('');

  // Map modal
  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [pendingPick,  setPendingPick]  = useState<{ lat: number; lng: number } | null>(null);

  // Contacts (איש קשר)
  const [contacts, setContacts] = useState<{ name: string; phone: string }[]>([]);

  // ── Data loading ────────────────────────────────────────────────────────────

  const load = async () => {
    if (!cityId) return;
    setLoading(true);
    try {
      let rows: business[] = [];

      if (isOpsView && isBizManager) {
        if (myBizIds.length > 0) {
          const snap = await getDocs(
            query(collection(db, 'businesses'), where(documentId(), 'in', myBizIds))
          );
          rows = snap.docs.map(d => ({ id: d.id, ...d.data() }) as business);
        }
      } else {
        const snap = await getDocs(
          query(collection(db, 'businesses'), where('cityId', '==', cityId))
        );
        rows = snap.docs.map(d => ({ id: d.id, ...d.data() }) as business);
      }

      setData(rows);
      setMarkers(rows.filter(r => r.latitude && r.longitude).map(r => ({
        id: r.id, lat: r.latitude!, lng: r.longitude!, label: r.name, type: 'business' as const,
      })));
    } catch (err) {
      console.error('Error loading businesses:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [cityId, isOpsView]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      const d = snap.data() as City | undefined;
      setNeighborhoods((d?.neighborhoods ?? []).sort(new Intl.Collator('he').compare));
      setCityName(d?.name ?? '');
      setCityCoords({ lat: d?.latitude, lon: d?.longitude });
    });
    getDocs(query(collection(db, 'areas'), where('cityId', '==', cityId))).then(snap => {
      setAreas(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Area)
        .sort((a, b) => a.name.localeCompare(b.name, 'he')));
    });
    setAreaFilter('');
  }, [cityId]);

  const handleAddNeighborhood = async () => {
    const text = newNeighborhoodText.trim();
    if (!text || !cityId) return;
    await updateDoc(doc(db, 'cities', cityId), { neighborhoods: arrayUnion(text) });
    setNeighborhoods(prev => [...prev, text].sort(new Intl.Collator('he').compare));
    setForm(p => ({ ...p, neighborhood: text }));
    setNewNeighborhoodText('');
    setAddingNeighborhood(false);
  };

  // ── Modal open helpers ──────────────────────────────────────────────────────

  const openAdd = () => {
    const id = nanoid();
    setEditing(null);
    imageTracker.reset();
    setPendingId(id);
    setForm(EMPTY_FORM);
    setCerts([]);
    setDepartments([]);
    setCertEditId(null);
    setImages([]);
    setImageCrop(undefined);
    setContacts([]);
    setPendingPick(null);
    setModalOpen(true);
  };

  const openEdit = (row: business) => {
    // Merge imageUrl (primary) + images (gallery) into one ordered list
    const allImages = [
      ...(row.imageUrl ? [row.imageUrl] : []),
      ...(row.images ?? []).filter(u => u !== row.imageUrl),
    ];
    imageTracker.reset();
    setEditing(row);
    setPendingId(row.id);
    setForm({
      name: row.name, categories: allCategoryKeys(row), businessTypes: businessTypesOf(row), neighborhood: row.neighborhood ?? '',
      areaId: row.areaId ?? '',
      address: row.address ?? '', phone: row.phone ?? '', website: row.website ?? '',
      description: row.description ?? '', isHidden: row.isHidden ?? false,
      latitude: row.latitude, longitude: row.longitude,
      openingHours: (row.openingHours as any) ?? {},
    });
    setCerts(row.kosherCertificates ?? []);
    setDepartments(row.departments ?? []);
    setCertEditId(null);
    setImages(allImages);
    setImageCrop(row.imageCrop);
    setContacts(row.contacts?.map(c => ({ name: c.name, phone: c.phone ?? '' })) ?? []);
    setPendingPick(row.latitude != null && row.longitude != null ? { lat: row.latitude, lng: row.longitude } : null);
    setModalOpen(true);
  };

  // Closing without saving: drop files uploaded in this session (removed ones stay, the doc still uses them).
  const closeModal = () => { imageTracker.discard(); setModalOpen(false); };

  // ── Save ────────────────────────────────────────────────────────────────────

  const handleSave = async () => {
    if (canManageKash && !form.name.trim()) return;
    setSaving(true);
    try {
      const id = pendingId || nanoid();
      const oldCerts = editing?.kosherCertificates ?? [];
      const newCerts = canManageKash ? certs : oldCerts;
      const changes  = canManageKash && editing ? detectCertChanges(oldCerts, newCerts) : [];

      // Sync isHidden with the rabbanut cert's active state, same as kehila-app's
      // ManageKosherScreen — otherwise the manual "הסתר מהאפליקציה" checkbox stays
      // stuck at whatever it was when the cert was last deactivated, even after
      // the admin reactivates it here.
      const rabbanutDeactivated = changes.some(c => c.certType === 'local_rabbanut' && c.direction === 'down' && c.tags.includes('הושבתה'));
      const rabbanutReactivated = changes.some(c => c.certType === 'local_rabbanut' && c.direction === 'up'   && c.tags.includes('הופעלה'));

      // `editing` carries the id the list added from the document's key. Most
      // documents have no such field, and writing it is refused by the rules.
      const { id: _key, ...stored } = editing ?? ({} as Partial<business>);
      const payload: Record<string, unknown> = {
        ...stored,
        ...(canManageKash ? {
          name: form.name, neighborhood: form.neighborhood,
          categories: form.categories,
          category: form.categories.find(c => !isLegacyFoodTypeKey(c)) ?? form.categories[0] ?? '',
          businessType: form.businessTypes[0],
          businessTypes: form.businessTypes,
          areaId: form.areaId || deleteField(),
          address: form.address,
          latitude:  form.latitude  ?? deleteField(),
          longitude: form.longitude ?? deleteField(),
          isHidden: rabbanutDeactivated ? true : rabbanutReactivated ? false : form.isHidden,
          departments: departments.filter(d => d.name.trim()).map(d => ({
            id: d.id, name: d.name.trim(), categories: d.categories ?? [],
            ...(d.foodTypes?.length ? { foodTypes: d.foodTypes } : {}),
            kosherLevel: d.kosherLevel.length ? d.kosherLevel : ['regular'],
            ...(d.mashgiachName?.trim() ? { mashgiachName: d.mashgiachName.trim() } : {}),
            ...(d.mashgiachPhone?.trim() ? { mashgiachPhone: d.mashgiachPhone.trim() } : {}),
          })),
          contacts: contacts.filter(c => c.name.trim()).map(c => ({ name: c.name, ...(c.phone ? { phone: c.phone } : {}) })),
        } : {}),
        ...(canManageOps ? {
          phone: form.phone, website: form.website,
          description: form.description, openingHours: form.openingHours,
          imageUrl: images[0] ?? '',
          // Kept even when default (cover); absent means the picture is shown whole.
          imageCrop: cropToStore(imageCrop, images[0], true) ?? deleteField(),
          images: images.slice(1),
        } : {}),
        ...(editing ? {} : { id }), cityId,
        kosherCertificates: newCerts,
        updatedAt: serverTimestamp(),
      };
      if (editing) {
        // The rules judge a save by the fields it changes, and refuse all of it
        // for one the role may not write — so leave out what the user did not
        // touch but the form would otherwise add or recompute.
        const had = editing as unknown as Record<string, unknown>;
        for (const [key, value] of Object.entries(payload)) {
          const empty = value === '' || value === false || (Array.isArray(value) && value.length === 0);
          if (empty && had[key] === undefined) delete payload[key];
        }
        if (form.businessTypes.join() === businessTypesOf(editing).join()) {
          payload.businessType = editing.businessType;
          payload.businessTypes = editing.businessTypes;
        }
        if (form.categories.join() === allCategoryKeys(editing).join()) {
          payload.categories = editing.categories;
          payload.category = editing.category;
        }
        for (const key of Object.keys(payload)) if (payload[key] === undefined) delete payload[key];
      }
      await setDoc(doc(db, 'businesses', id), payload, { merge: true });

      // Saved: now it is safe to delete pictures the document no longer references.
      imageTracker.commit([...images, ...newCerts.map(c => c.imageUrl ?? '')]);

      if (canManageKash && editing) {
        if (changes.length > 0) {
          // Business doc is already saved — this only decides whether to also
          // publish a kashrutUpdates entry + push. Keep the edit modal open
          // behind it until the admin decides.
          setCertAlertsToConfirm({ id, name: form.name, changes });
          setSelectedCertAlerts(new Set(changes.map((_, i) => i)));
          load();
          return;
        }
      }

      setModalOpen(false);
      load();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  function toggleCertAlert(i: number) {
    setSelectedCertAlerts(prev => {
      const next = new Set(prev);
      next.has(i) ? next.delete(i) : next.add(i);
      return next;
    });
  }

  // Publish the selected changes (kashrutUpdates entry + push per change).
  async function handlePublishCertAlerts() {
    if (!certAlertsToConfirm) return;
    setPublishingCertAlerts(true);
    try {
      const { id, name, changes } = certAlertsToConfirm;
      const toPublish = changes.filter((_, i) => selectedCertAlerts.has(i));
      for (const ch of toPublish) {
        await createKashrutUpdate({
          cityId, businessId: id, businessName: name,
          direction: ch.direction, certType: ch.certType, tags: ch.tags, note: ch.note,
        }).catch(() => {});
        await sendPush({
          cityId, cityName,
          title: `${name} — ${changeTitle(ch)}`,
          body: ch.note || changeDetail(ch),
          channel: 'general',
          sentBy: appUser?.uid ?? '',
          auto: true,
          data: { screen: 'Businesses' },
        }).catch(() => {});
      }
    } finally {
      setPublishingCertAlerts(false);
      setCertAlertsToConfirm(null);
      setModalOpen(false);
    }
  }

  // Declines to publish and closes out of editing this business.
  function handleSkipCertAlerts() {
    setCertAlertsToConfirm(null);
    setModalOpen(false);
  }

  // Dismisses the dialog only — the business stays open for further editing,
  // and the publish decision can be revisited by saving again.
  function handleCancelCertAlerts() {
    setCertAlertsToConfirm(null);
  }

  const handleDelete = async (id: string) => {
    await deleteDoc(doc(db, 'businesses', id));
    setDeleteId(null);
    load();
  };

  const handleImport = async (rows: Partial<business>[]) => {
    await Promise.all(rows.map(row => {
      const id = nanoid();
      const categories = parseCategories(String(row.category ?? ''));
      return setDoc(doc(db, 'businesses', id), {
        ...row, categories, category: categories[0] ?? '', id, cityId, kosherCertificates: [], openingHours: {}, updatedAt: serverTimestamp(),
      });
    }));
    load();
  };

  const handleExport = () => {
    exportToExcel(
      data.map(r => ({
        'שם': r.name, 'קטגוריה': categoryText(r), 'סוג עסק': businessTypesText(r), 'בשרי/חלבי': foodTypesText(r), 'שכונה': r.neighborhood ?? '',
        'כתובת': r.address, 'טלפון': r.phone ?? '', 'אתר': r.website ?? '',
        'מוסתר': r.isHidden ? 'כן' : 'לא',
        'תעודות': r.kosherCertificates.filter(c => c.isActive).map(c => c.issuedBy).join(', '),
        'קו רוחב': r.latitude ?? '', 'קו אורך': r.longitude ?? '',
      })),
      'עסקים_כשרים'
    );
  };

  // ── Certificate helpers ─────────────────────────────────────────────────────

  const startAddCert  = () => { setCertDraft(EMPTY_CERT); setCertNewId(nanoid()); setCertEditId('new'); };
  const startEditCert = (c: KosherCertificate) => {
    setCertDraft({ foodTypes: c.foodTypes ?? [], issuedBy: c.issuedBy, kosherLevel: [...c.kosherLevel], validFrom: c.validFrom, validUntil: c.validUntil, isActive: c.isActive, notes: c.notes ?? '', imageUrl: c.imageUrl ?? '' });
    setCertEditId(c.id);
  };
  const saveCert = () => {
    if (!certDraft.issuedBy.trim()) return;
    if (certEditId === 'new') {
      setCerts(p => [...p, { ...certDraft, id: certNewId || nanoid() }]);
    } else if (certEditId) {
      setCerts(p => p.map(c => c.id === certEditId ? { ...c, ...certDraft } : c));
    }
    setCertEditId(null);
  };
  const deleteCert = (id: string) => {
    const gone = certs.find(c => c.id === id);
    if (gone?.imageUrl) imageTracker.onRemoved(gone.imageUrl);
    setCerts(p => p.filter(c => c.id !== id));
  };

  // ── Table columns ───────────────────────────────────────────────────────────

  const areaName = (id?: string) => areas.find(a => a.id === id)?.name ?? '—';

  // Filtered by area BEFORE reaching DataTable — its own search box is
  // free-text over field values, not a dropdown filter, so this is a
  // separate, coarser cut applied first. Hidden entirely for a plain
  // single-area city — nothing to filter by.
  const filteredData = areaFilter ? data.filter(r => r.areaId === areaFilter) : data;

  const columns: Column<business>[] = [
    { key: 'name',     header: 'שם',       sortable: true },
    {
      key: 'businessType', header: 'סוג עסק', sortable: true, sortValue: businessTypesText,
      // The app lists a business with no stored type as a restaurant, so say which it is.
      render: r => r.businessType
        ? businessTypesText(r)
        : <span className="text-amber-600">{businessTypesText(r)} (ברירת מחדל)</span>,
    },
    { key: 'category', header: 'סוג אוכל', sortable: true, sortValue: categoryText, render: r => categoryText(r) || '—' },
    { key: 'foodTypes', header: 'בשרי/חלבי', sortable: true, sortValue: foodTypesText, render: r => foodTypesText(r) || '—' },
    { key: 'neighborhood', header: 'שכונה', sortable: true },
    ...(areas.length > 1 ? [{ key: 'areaId', header: 'יישוב', render: (r: business) => areaName(r.areaId) } as Column<business>] : []),
    { key: 'address',  header: 'כתובת' },
    {
      key: 'kosherCertificates', header: 'כשרות',
      render: r => (
        <div className="flex items-center gap-1">
          {r.kosherCertificates.filter(c => c.isActive).map(c => (
            <span key={c.id} className="flex items-center gap-1 text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full border border-green-100">
              <ShieldCheck size={11} /> {c.issuedBy}
            </span>
          ))}
        </div>
      )
    },
    {
      key: 'isHidden', header: 'סטטוס',
      render: r => r.isHidden
        ? <span className="flex items-center gap-1 text-xs text-slate-400"><EyeOff size={12} /> מוסתר</span>
        : <span className="text-xs text-green-600">פעיל</span>
    },
  ];

  const canEdit = (row: business) =>
    canManageKash || (isOpsView && (!isBizManager || myBizIds.includes(row.id)));

  const f = (k: string) =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
      setForm(p => ({ ...p, [k]: e.target.value }));

  // The locality whose official street list applies to whatever's in the
  // form right now — the area picked in the form, else the tenant's one
  // isDefault area (a plain city still has exactly one, its own).
  const formAreaCbsCode = (areas.find(a => a.id === form.areaId) ?? areas.find(a => a.isDefault))?.cbsCode;

  const pageTitle  = isOpsView ? 'בתי עסק' : 'כשרות';
  const modalTitle = editing
    ? (isOpsView ? 'עריכת פרטי עסק' : 'עריכת עסק')
    : 'הוספת עסק';

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="p-8" dir="rtl">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">{pageTitle}</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            {isOpsView && isBizManager
              ? (data.length === 1 ? 'העסק שלך' : `${data.length} עסקים שלך`)
              : `${data.length} עסקים`}
          </p>
        </div>
        {canManageKash && (
          <div className="flex items-center gap-2">
            {isAdmin && (
              <>
                <button onClick={() => setImportOpen(true)} className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
                  <Upload size={15} /> ייבוא Excel
                </button>
                <button onClick={handleExport} className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
                  <Download size={15} /> ייצוא Excel
                </button>
              </>
            )}
            <button onClick={openAdd} className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
              <Plus size={15} /> הוסף עסק
            </button>
          </div>
        )}
      </div>

      {/* Area filter — hidden for a plain single-area city */}
      {areas.length > 1 && (
        <div className="flex items-center gap-2 mb-3">
          <label className="text-xs font-semibold text-slate-500">יישוב:</label>
          <select value={areaFilter} onChange={e => setAreaFilter(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white">
            <option value="">כל הישובים</option>
            {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="text-center py-16 text-slate-400">טוען...</div>
      ) : isOpsView && isBizManager && data.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <p className="text-sm">לא נמצאו עסקים מקושרים לחשבון שלך.</p>
          <p className="text-xs mt-1 text-slate-300">פנה למנהל הכשרות לעדכון ההרשאות.</p>
        </div>
      ) : (
        <DataTable
          data={filteredData} columns={columns} searchKeys={['name', 'neighborhood', 'address']} searchText={listSearchText}
          onRowClick={row => canEdit(row) ? openEdit(row) : undefined}
          actionsHeader="מחיקה"
          actions={canManageKash ? (row => canEdit(row) ? (
            <button onClick={() => setDeleteId(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500">
              <Trash2 size={14} />
            </button>
          ) : null) : undefined}
        />
      )}

      {/* ── Edit / Add modal ── */}
      <Modal open={modalOpen} title={modalTitle} size="xl" onClose={closeModal}>
        <div className="space-y-4">

          {/* Ops view: read-only business name chip (no editing of the business name itself) */}
          {isOpsView && editing && (
            <div className="bg-slate-50 rounded-xl px-4 py-3 flex items-center gap-3 border border-slate-100">
              <span className="font-bold text-slate-800 text-sm">{editing.name}</span>
              <span className="text-slate-300">·</span>
              <span className="text-slate-500 text-xs">{categoryText(editing)}</span>
            </div>
          )}

          {/* ── Kashrut fields: name / category / neighborhood / address / location / hidden ── */}
          {canManageKash && (
            <div className="grid grid-cols-2 gap-4">
              <Field label="שם *" colSpan><input value={form.name} onChange={f('name')} className={inp} /></Field>
              <Field label="סוג עסק (אפשר כמה)" colSpan>
                {/* A business is at least one thing, so the last chip stays on. */}
                <Chips options={BUSINESS_TYPES} value={form.businessTypes}
                  onChange={businessTypes => { if (businessTypes.length) setForm(p => ({ ...p, businessTypes })); }} />
              </Field>
              <Field label={!form.businessTypes.includes('store') ? 'סוג אוכל' : form.businessTypes.length === 1 ? 'סוג חנות' : 'סוג אוכל / חנות'} colSpan>
                <Chips options={categoryChips(kindCategoriesFor(form.businessTypes))} value={form.categories}
                  onChange={categories => setForm(p => ({ ...p, categories }))} />
              </Field>
              {(form.businessTypes.includes('serving') || form.businessTypes.includes('catering')) && (
                <Field label="אפשרויות בתפריט" colSpan>
                  <Chips options={categoryChips(DIET_CATEGORIES)} value={form.categories}
                    onChange={categories => setForm(p => ({ ...p, categories }))} />
                </Field>
              )}
              <Field label="שכונה">
                {addingNeighborhood ? (
                  <div className="flex gap-1.5">
                    <input value={newNeighborhoodText} onChange={e => setNewNeighborhoodText(e.target.value)}
                      onKeyDown={e => e.key === 'Enter' && handleAddNeighborhood()} autoFocus placeholder="שם שכונה חדשה" className={inp} />
                    <button onClick={handleAddNeighborhood} className="px-3 py-1.5 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold">הוסף</button>
                    <button onClick={() => { setAddingNeighborhood(false); setNewNeighborhoodText(''); }} className="px-2 py-1.5 border border-slate-200 rounded-lg text-xs">×</button>
                  </div>
                ) : (
                  <div className="flex gap-1.5">
                    <select value={form.neighborhood} onChange={f('neighborhood')} className={`${inp} flex-1`}>
                      <option value="">-- בחר שכונה --</option>
                      {neighborhoods.map(n => <option key={n} value={n}>{n}</option>)}
                    </select>
                    {isAdmin && (
                      <button onClick={() => setAddingNeighborhood(true)} className="px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs text-blue-600 hover:bg-blue-50 whitespace-nowrap">+ חדשה</button>
                    )}
                  </div>
                )}
              </Field>
              {areas.length > 1 && (
                <Field label="יישוב">
                  <select value={form.areaId} onChange={f('areaId')} className={inp}>
                    <option value="">-- בחר יישוב --</option>
                    {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </Field>
              )}
              <Field label="כתובת" colSpan>
                <AddressGeocodeField
                  value={form.address}
                  onChange={v => setForm(p => ({ ...p, address: v }))}
                  onPick={r => setForm(p => ({ ...p, latitude: r.latitude, longitude: r.longitude }))}
                  cityName={cityName}
                  cityLat={cityCoords.lat}
                  cityLon={cityCoords.lon}
                  cbsCode={formAreaCbsCode}
                  inputClassName={inp}
                />
              </Field>

              {/* Location with map picker */}
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">מיקום</label>
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <input value={form.latitude ?? ''} type="number" step="any" placeholder="קו רוחב"
                      onChange={e => setForm(p => ({ ...p, latitude: parseFloat(e.target.value) || undefined }))} className={inp} />
                  </div>
                  <div className="flex-1">
                    <input value={form.longitude ?? ''} type="number" step="any" placeholder="קו אורך"
                      onChange={e => setForm(p => ({ ...p, longitude: parseFloat(e.target.value) || undefined }))} className={inp} />
                  </div>
                  <button type="button"
                    onClick={() => { setPendingPick(form.latitude != null && form.longitude != null ? { lat: form.latitude, lng: form.longitude } : null); setMapModalOpen(true); }}
                    className="flex items-center gap-1.5 px-3 py-2 border border-slate-200 rounded-lg text-sm text-blue-600 hover:bg-blue-50 whitespace-nowrap">
                    <MapPin size={14} /> בחר במפה
                  </button>
                </div>
              </div>

              {/* Contacts */}
              <div className="col-span-2">
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-600">אנשי קשר</label>
                  <button type="button" onClick={() => setContacts(p => [...p, { name: '', phone: '' }])}
                    className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-800 font-medium">
                    <Plus size={12} /> הוסף איש קשר
                  </button>
                </div>
                {contacts.length > 0 && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '6px', marginBottom: '4px' }}>
                    <label className="text-xs font-semibold text-slate-600">שם איש קשר</label>
                    <label className="text-xs font-semibold text-slate-600">טלפון</label>
                    <div />
                  </div>
                )}
                <div className="space-y-1.5">
                  {contacts.map((c, i) => (
                    <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', alignItems: 'center', gap: '6px' }}>
                      <input value={c.name} onChange={e => setContacts(p => p.map((r, j) => j === i ? { ...r, name: e.target.value } : r))} className={inp} placeholder="שם" />
                      <input value={c.phone} onChange={e => setContacts(p => p.map((r, j) => j === i ? { ...r, phone: e.target.value } : r))} type="tel" className={inp} placeholder="טלפון" />
                      <button type="button" onClick={() => setContacts(p => p.filter((_, j) => j !== i))} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="col-span-2 flex items-center gap-3">
                <input type="checkbox" id="isHidden" checked={form.isHidden}
                  onChange={e => setForm(p => ({ ...p, isHidden: e.target.checked }))} className="w-4 h-4 accent-blue-600" />
                <label htmlFor="isHidden" className="text-sm text-slate-600">הסתר מהאפליקציה (כשרות פגה / בהמתנה)</label>
              </div>
            </div>
          )}

          {/* ── Operational fields: phone / website / hours / description ── */}
          {canManageOps && (
            <div className={`grid grid-cols-2 gap-4${canManageKash ? ' pt-4 border-t border-slate-100' : ''}`}>
              <Field label="טלפון"><input value={form.phone} onChange={f('phone')} type="tel" className={inp} /></Field>
              <Field label="אתר אינטרנט"><input value={form.website} onChange={f('website')} type="url" className={inp} placeholder="https://" /></Field>
              <Field label="שעות פתיחה" colSpan>
                <div className="grid grid-cols-2 gap-2 mt-1">
                  {DAYS_EN.map((day, i) => (
                    <div key={day} className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 w-12">{DAYS_HE[i]}</span>
                      <input
                        value={(form.openingHours as any)[day] ?? ''}
                        onChange={e => setForm(p => ({ ...p, openingHours: { ...p.openingHours, [day]: e.target.value } }))}
                        placeholder="09:00–22:00"
                        className={`${inp} flex-1 text-xs`}
                      />
                    </div>
                  ))}
                </div>
              </Field>
              <Field label="תיאור" colSpan>
                <textarea value={form.description} onChange={f('description')} rows={2} className={`${inp} resize-none`} />
              </Field>
            </div>
          )}

          {/* ── Image gallery (ops managers) ── */}
          {canManageOps && (
            <div className="pt-4 border-t border-slate-100">
              <ImageUploadField
                fit="contain"
                dir={pendingId ? `businesses/${pendingId}/gallery` : ''}
                images={images}
                onChange={setImages}
                crop={{ value: imageCrop, onChange: setImageCrop, keepDefault: true }}
                tracker={imageTracker}
              />
            </div>
          )}

          {/* ── Certificate CRUD (kashrut managers + admin) ── */}
          {canManageKash && (
            <div className="pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-semibold text-slate-700">תעודות כשרות</span>
                {certEditId !== 'new' && (
                  <button onClick={startAddCert}
                    className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium">
                    <Plus size={13} /> הוסף תעודה
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {certs.map(cert =>
                  certEditId === cert.id ? (
                    <CertForm key={cert.id} imageDir={`businesses/${pendingId}/certificates/${cert.id}`} tracker={imageTracker} draft={certDraft} onChange={setCertDraft} onSave={saveCert} onCancel={() => setCertEditId(null)} />
                  ) : (
                    <div key={cert.id} className={`flex items-center gap-3 p-3 rounded-xl border ${cert.isActive ? 'bg-green-50 border-green-100' : 'bg-slate-50 border-slate-100'}`}>
                      <ShieldCheck size={15} className={cert.isActive ? 'text-green-600' : 'text-slate-300'} />
                      <div className="flex-1 min-w-0">
                        <div className={`text-sm font-medium ${cert.isActive ? 'text-green-800' : 'text-slate-400 line-through'}`}>
                          {cert.issuedBy}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {[foodTypeText(cert.foodTypes) || 'בשרי/חלבי לא צוין', ...cert.kosherLevel.map(l => KL_LABEL[l])].join(' · ')}
                          {cert.validUntil && ` · תוקף עד ${cert.validUntil}`}
                        </div>
                      </div>
                      <button onClick={() => startEditCert(cert)} className="p-1.5 rounded-lg hover:bg-white text-slate-400 hover:text-blue-600">
                        <Pencil size={13} />
                      </button>
                      <button onClick={() => deleteCert(cert.id)} className="p-1.5 rounded-lg hover:bg-white text-slate-400 hover:text-red-500">
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )
                )}

                {certs.length === 0 && certEditId !== 'new' && (
                  <p className="text-xs text-slate-400 text-center py-2">אין תעודות כשרות</p>
                )}

                {certEditId === 'new' && (
                  <CertForm imageDir={`businesses/${pendingId}/certificates/${certNewId}`} tracker={imageTracker} draft={certDraft} onChange={setCertDraft} onSave={saveCert} onCancel={() => setCertEditId(null)} isNew />
                )}
              </div>
            </div>
          )}

          {/* ── Departments with their own kashrut (supermarkets, chains) ── */}
          {canManageKash && (
            <div className="pt-4 border-t border-slate-100">
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-semibold text-slate-700">מחלקות עם כשרות נפרדת</span>
                <button onClick={() => setDepartments(p => [...p, { id: nanoid(), name: '', categories: [], kosherLevel: ['regular'] }])}
                  className="flex items-center gap-1.5 text-xs text-blue-600 hover:text-blue-800 font-medium">
                  <Plus size={13} /> הוסף מחלקה
                </button>
              </div>
              <div className="space-y-2">
                {departments.map(d => {
                  const patch = (x: Partial<BusinessDepartment>) => setDepartments(p => p.map(y => y.id === d.id ? { ...y, ...x } : y));
                  const toggle = (lvl: KosherLevel) => {
                    const has = d.kosherLevel.includes(lvl);
                    let next = has ? d.kosherLevel.filter(l => l !== lvl) : [...d.kosherLevel, lvl];
                    if (!has && lvl === 'mehadrin') next = next.filter(l => l !== 'regular');
                    if (!has && lvl === 'regular') next = next.filter(l => l !== 'mehadrin');
                    patch({ kosherLevel: next });
                  };
                  return (
                    <div key={d.id} className="p-3 rounded-xl border border-slate-200 space-y-2">
                      <div className="flex gap-2">
                        <input value={d.name} onChange={e => patch({ name: e.target.value })} placeholder="שם המחלקה (פירות וירקות, דגים...)" className={inp} />
                        <button onClick={() => setDepartments(p => p.filter(y => y.id !== d.id))} className="p-1.5 rounded-lg hover:bg-slate-50 text-slate-400 hover:text-red-500">
                          <Trash2 size={14} />
                        </button>
                      </div>
                      <Chips options={FOOD_TYPES} value={d.foodTypes ?? []} onChange={foodTypes => patch({ foodTypes })} />
                      <div className="flex flex-wrap gap-1.5">
                        {KOSHER_LEVELS.map(l => (
                          <button key={l.value} onClick={() => toggle(l.value)}
                            className={`px-2.5 py-1 rounded-lg text-xs border ${d.kosherLevel.includes(l.value) ? 'bg-green-600 text-white border-green-600' : 'bg-white text-slate-600 border-slate-200'}`}>
                            {l.label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <input value={d.mashgiachName ?? ''} onChange={e => patch({ mashgiachName: e.target.value })} placeholder="שם המשגיח" className={inp} />
                        <input value={d.mashgiachPhone ?? ''} onChange={e => patch({ mashgiachPhone: e.target.value })} placeholder="טלפון המשגיח" className={inp} dir="ltr" />
                      </div>
                    </div>
                  );
                })}
                {departments.length === 0 && <p className="text-xs text-slate-400 text-center py-2">אין מחלקות — העסק מוצג עם כשרות אחת</p>}
              </div>
            </div>
          )}
        </div>

        <div className="flex gap-3 pt-4 border-t border-slate-100 mt-4">
          <button
            onClick={handleSave}
            disabled={saving || (canManageKash && !form.name.trim())}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50"
          >
            {saving ? 'שומר...' : editing ? 'שמור שינויים' : 'הוסף'}
          </button>
          <button onClick={closeModal} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">
            ביטול
          </button>
        </div>

      </Modal>

      {/* Kashrut change publish confirmation — business is already saved by now,
          this only decides whether to also publish an alert about it. */}
      <Modal open={!!certAlertsToConfirm} title="עדכוני כשרות לפרסום" onClose={handleCancelCertAlerts} size="md">
        <p className="text-slate-500 text-sm mb-4">בחר אילו שינויים לפרסם לציבור</p>
        <div className="space-y-2 mb-4">
          {(certAlertsToConfirm?.changes ?? []).map((ch, i) => {
            const sel  = selectedCertAlerts.has(i);
            const down = ch.direction === 'down';
            return (
              <button
                key={i}
                onClick={() => toggleCertAlert(i)}
                className={`w-full flex items-start gap-3 p-3 rounded-xl border text-right transition-colors ${sel ? 'border-blue-300 bg-blue-50' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                {sel ? <CheckSquare size={18} className="text-blue-600 shrink-0 mt-0.5" /> : <Square size={18} className="text-slate-300 shrink-0 mt-0.5" />}
                {down ? <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" /> : <ArrowUpCircle size={16} className="text-emerald-500 shrink-0 mt-0.5" />}
                <div className="flex-1">
                  <div className={`text-sm font-bold ${down ? 'text-red-600' : 'text-emerald-600'}`}>{changeTitle(ch)}</div>
                  <div className="text-xs text-slate-500 mt-0.5">{changeDetail(ch)}</div>
                  {ch.note && (
                    <div className="text-xs text-emerald-600 mt-1 flex items-center gap-1">
                      <ShieldCheck size={11} /> {ch.note}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        <button
          onClick={handlePublishCertAlerts}
          disabled={publishingCertAlerts || selectedCertAlerts.size === 0}
          className="w-full bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40"
        >
          {publishingCertAlerts
            ? 'מפרסם...'
            : selectedCertAlerts.size > 0
              ? `פרסם ${selectedCertAlerts.size} ${selectedCertAlerts.size === 1 ? 'עדכון' : 'עדכונים'}`
              : 'לא נבחרו עדכונים'}
        </button>
        <div className="flex gap-3 mt-2">
          <button onClick={handleSkipCertAlerts} disabled={publishingCertAlerts} className="flex-1 px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50 disabled:opacity-40">
            דלג על הפרסום
          </button>
          <button onClick={handleCancelCertAlerts} disabled={publishingCertAlerts} className="flex-1 px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50 disabled:opacity-40">
            ביטול
          </button>
        </div>
      </Modal>

      {/* Map picker modal */}
      <Modal open={mapModalOpen} title="בחר מיקום על המפה" onClose={() => setMapModalOpen(false)} size="xl">
        <div style={{ height: 480 }}>
          <MapPicker lat={pendingPick?.lat ?? null} lng={pendingPick?.lng ?? null} onPick={(lat, lng) => setPendingPick({ lat, lng })} />
        </div>
        {pendingPick && (
          <p className="text-xs text-slate-400 mt-2 text-center">{pendingPick.lat.toFixed(6)}, {pendingPick.lng.toFixed(6)}</p>
        )}
        <div className="flex gap-3 pt-4">
          <button onClick={() => { if (pendingPick) setForm(p => ({ ...p, latitude: pendingPick.lat, longitude: pendingPick.lng })); setMapModalOpen(false); }}
            disabled={!pendingPick} className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40">
            אישור
          </button>
          <button onClick={() => setMapModalOpen(false)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>

      {/* Delete confirm */}
      <Modal open={!!deleteId} title="מחיקת עסק" onClose={() => setDeleteId(null)} size="md">
        <p className="text-slate-600 text-sm mb-6">האם למחוק את העסק?</p>
        <div className="flex gap-3">
          <button onClick={() => deleteId && handleDelete(deleteId)} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-red-600">מחק</button>
          <button onClick={() => setDeleteId(null)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>

      <ExcelImportModal<business>
        neighborhoods={{ cityId, known: neighborhoods }}
        open={importOpen} onClose={() => setImportOpen(false)}
        title="ייבוא עסקים מ-Excel" templateFilename="עסקים_כשרים"
        fields={[
          { key: 'name', label: 'שם', required: true },
          { key: 'category', label: 'קטגוריה' },
          { key: 'neighborhood', label: 'שכונה' },
          { key: 'address', label: 'כתובת', required: true },
          { key: 'phone', label: 'טלפון' },
          { key: 'website', label: 'אתר' },
          { key: 'latitude',  label: 'קו רוחב',  transform: v => parseFloat(v) || undefined },
          { key: 'longitude', label: 'קו אורך',  transform: v => parseFloat(v) || undefined },
        ]}
        onImport={handleImport}
      />
    </div>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const inp = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-white';

function Field({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return (
    <div className={colSpan ? 'col-span-2' : ''}>
      <label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>
      {children}
    </div>
  );
}
