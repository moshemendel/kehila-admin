import { useEffect, useState } from 'react';
import { collection, getDocs, query, where, doc, setDoc, deleteDoc, serverTimestamp, documentId } from 'firebase/firestore';
import { db } from '../firebase';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useMapSync } from '../contexts/MapSyncContext';
import type { business, BusinessType } from '../types';
import DataTable, { type Column } from '../components/DataTable';
import ManagersCell from '../components/ManagersCell';
import InviteHost from '../components/InviteHost';
import { useCityManagers } from '../utils/useCityManagers';
import Modal from '../components/Modal';
import ExcelImportModal from '../components/ExcelImportModal';
import BusinessGridEditor from '../components/BusinessGridEditor';
import { certChoiceOf, certChoices, certFromChoice, mainCert, rabbanutName } from '../utils/certChoice';
import { exportToExcel } from '../utils/excel';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { Plus, Trash2, Upload, Download, ShieldCheck, EyeOff, Table2 } from 'lucide-react';
import { nanoid } from '../utils/nanoid';
import { appError } from '../utils/dialogs';
import { BUSINESS_TYPES, categoryText, parseCategories, businessTypesText, foodTypesText } from '../utils/businessCategories';
import { Field } from '../components/detail';
import { inp } from '../components/formStyles';
import { NeighborhoodFields, useCityPlaces } from '../components/placeFields';
import { Chips } from '../components/kashrutForms';
import TranslationsButton from '../components/TranslationsButton';
import PendingKashrutChanges from '../components/PendingKashrutChanges';
import { usePendingKashrutChanges } from '../utils/kashrutChanges';

/** The computed list columns, so the search box finds what they show. */
const listSearchText = (r: business) => [businessTypesText(r), categoryText(r), foodTypesText(r)].join(' ');

const EMPTY_FORM = { name: '', businessTypes: ['serving'] as BusinessType[], neighborhood: '', areaId: '', address: '' };

// ─── Main page ────────────────────────────────────────────────────────────────

export default function BusinessesPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { appUser }     = useAuth();
  const { setMarkers }  = useMapSync();

  const cat            = useRoleCatalogue();
  // A user can hold several roles — check the full array, not just the primary role.
  const roles          = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  // Content authority, as managesContentIn() in firestore.rules.
  const isAdmin        = roles.some(r => cat.byKey(r)?.content);
  // The city-wide kashrut authority adds, removes and sees every business.
  const canManage      = isAdmin || roles.includes('kosher_manager');
  // Everyone else sees the shops they run, and a mashgiach the ones they supervise.
  const ownedIds       = appUser?.managedRestaurantIds ?? [];
  const supervisedIds  = roles.includes('mashgiach') ? appUser?.supervisedBusinessIds ?? [] : [];
  const myIds          = [...new Set([...ownedIds, ...supervisedIds])];
  // What the signed-in user is to this shop — it decides what they may edit in it.
  const myRoleText = (r: business) => [
    ownedIds.includes(r.id) ? 'בעלים' : '',
    supervisedIds.includes(r.id) ? 'משגיח' : '',
  ].filter(Boolean).join(', ');

  const navigate = useNavigate();
  const places = useCityPlaces(cityId);
  const { areas, neighborhoods } = places;
  const pending = usePendingKashrutChanges(cityId, canManage, supervisedIds);

  const [data,       setData]       = useState<business[]>([]);
  const [loading,    setLoading]    = useState(true);
  const [modalOpen,  setModalOpen]  = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [gridMode,   setGridMode]   = useState(false);
  const [form,       setForm]       = useState(EMPTY_FORM);
  const [saving,     setSaving]     = useState(false);
  const [deleteId,   setDeleteId]   = useState<string | null>(null);
  const [areaFilter, setAreaFilter] = useState('');

  // ── Data loading ────────────────────────────────────────────────────────────

  const load = async () => {
    if (!cityId) return;
    setLoading(true);
    try {
      let rows: business[] = [];

      if (canManage) {
        const snap = await getDocs(query(collection(db, 'businesses'), where('cityId', '==', cityId)));
        rows = snap.docs.map(d => ({ id: d.id, ...d.data() }) as business);
      } else {
        // An "in" query takes at most 30 ids.
        for (let i = 0; i < myIds.length; i += 30) {
          const snap = await getDocs(query(collection(db, 'businesses'), where(documentId(), 'in', myIds.slice(i, i + 30))));
          rows.push(...snap.docs.map(d => ({ id: d.id, ...d.data() }) as business));
        }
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

  useEffect(() => { load(); }, [cityId, canManage]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAreaFilter(''); }, [cityId]);

  const openAdd = () => { setForm(EMPTY_FORM); setModalOpen(true); };

  // Creates the listing with the basics, then opens its page for the rest.
  const handleCreate = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const id = nanoid();
      const { areaId, ...rest } = form;
      await setDoc(doc(db, 'businesses', id), {
        ...rest, ...(areaId ? { areaId } : {}), id, cityId,
        businessType: form.businessTypes[0], category: '', categories: [],
        kosherCertificates: [], openingHours: {}, updatedAt: serverTimestamp(),
      });
      setModalOpen(false);
      navigate(`/cities/${cityId}/businesses/${id}`);
    } catch (e) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteDoc(doc(db, 'businesses', id));
    setDeleteId(null);
    load();
  };

  const handleImport = async (rows: Partial<business>[]) => {
    await Promise.all(rows.map(row => {
      const id = nanoid();
      const categories = parseCategories(String(row.category ?? ''));
      const { certIssuer, ...rest } = row as typeof row & { certIssuer?: string };
      // One certificate from the issuer named; more are added on the business's own page.
      const kosherCertificates = certIssuer ? [certFromChoice(certIssuer, localName)] : [];
      return setDoc(doc(db, 'businesses', id), {
        ...rest, categories, category: categories[0] ?? '', id, cityId, kosherCertificates, openingHours: {}, updatedAt: serverTimestamp(),
      });
    }));
    load();
  };

  // The single-value details the import accepts, so an export can be edited and imported back.
  const issuers = certChoices(data);
  const localName = rabbanutName(data);
  const mainIssuer = (r: business) => certChoiceOf(mainCert(r));

  const handleExport = () => {
    exportToExcel(
      data.map(r => ({
        'שם': r.name, 'קטגוריה': categoryText(r), 'שכונה': r.neighborhood ?? '',
        'כתובת': r.address, 'טלפון': r.phone ?? '', 'אתר': r.website ?? '',
        'רמת כשרות': mainIssuer(r),
        'קו רוחב': r.latitude ?? '', 'קו אורך': r.longitude ?? '',
      })),
      'עסקים_כשרים', 'נתונים',
      { 'שכונה': neighborhoods, 'רמת כשרות': issuers },
    );
  };

  // ── Table columns ───────────────────────────────────────────────────────────

  const areaName = (id?: string) => areas.find(a => a.id === id)?.name ?? '—';

  // Filtered by area BEFORE reaching DataTable — its own search box is
  // free-text over field values, not a dropdown filter, so this is a
  // separate, coarser cut applied first. Hidden entirely for a plain
  // single-area city — nothing to filter by.
  const filteredData = areaFilter ? data.filter(r => r.areaId === areaFilter) : data;

  const cm = useCityManagers(cityId);
  const columns: Column<business>[] = [
    { key: 'name',     header: 'שם',       sortable: true },
    // Only for an account tied to particular shops.
    ...(myIds.length ? [{
      key: 'myRole', header: 'התפקיד שלי', sortable: true, sortValue: myRoleText,
      render: (r: business) => myRoleText(r)
        ? <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded-full border border-blue-100 whitespace-nowrap">{myRoleText(r)}</span>
        : '—',
    } as Column<business>] : []),
    { key: 'neighborhood', header: 'שכונה', sortable: true },
    ...(areas.length > 1 ? [{ key: 'areaId', header: 'יישוב', render: (r: business) => areaName(r.areaId) } as Column<business>] : []),
    { key: 'address',  header: 'כתובת' },
    {
      key: 'businessType', header: 'סוג עסק', sortable: true, sortValue: businessTypesText,
      // The app lists a business with no stored type as a restaurant, so say which it is.
      render: r => r.businessType
        ? businessTypesText(r)
        : <span className="text-amber-600">{businessTypesText(r)} (ברירת מחדל)</span>,
    },
    { key: 'category', header: 'סוג אוכל', sortable: true, sortValue: categoryText, render: r => categoryText(r) || '—' },
    { key: 'foodTypes', header: 'סוג כשרות', sortable: true, sortValue: foodTypesText, render: r => foodTypesText(r) || '—' },
    {
      key: 'kosherCertificates', header: 'רמת כשרות',
      render: r => (
        // One certificate to a line, each name whole.
        <div className="flex flex-col items-start gap-1">
          {r.kosherCertificates.filter(c => c.isActive).map(c => (
            <span key={c.id} className="flex items-center gap-1 whitespace-nowrap text-xs bg-green-50 text-green-700 px-2 py-0.5 rounded-full border border-green-100">
              <ShieldCheck size={11} className="shrink-0" /> {c.issuedBy}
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
    ...(cm.allowed ? [{ key: 'managers', header: 'מנהל באפליקציה', sortable: true, sortValue: (r: any) => cm.sortKey('business', r.id),
      render: (r: business) => <ManagersCell cm={cm} cityId={cityId} kind="business" id={r.id} name={r.name} /> } as Column<business>] : []),
  ];

  // ── Render ──────────────────────────────────────────────────────────────────

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">עסקים וכשרות</h1>
          <p className="text-slate-400 text-sm mt-0.5">
            {canManage ? `${data.length} עסקים` : data.length === 1 ? 'העסק שלך' : `${data.length} עסקים שלך`}
          </p>
        </div>
        {canManage && (
          <div className="flex items-center gap-2">
            {/* canManage, not isAdmin: the kosher_manager may create and update every
                business (firestore.rules), so bulk edit by Excel is theirs too. */}
            <button onClick={() => setGridMode(g => !g)} className={`flex items-center gap-2 px-4 py-2 border rounded-xl text-sm font-medium ${gridMode ? 'border-blue-300 bg-blue-50 text-blue-700' : 'border-slate-200 hover:bg-slate-50'}`}>
              <Table2 size={15} /> עריכה בטבלה
            </button>
            <button onClick={() => setImportOpen(true)} className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
              <Upload size={15} /> ייבוא Excel
            </button>
            <button onClick={handleExport} className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
              <Download size={15} /> ייצוא Excel
            </button>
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

      <PendingKashrutChanges changes={pending} manager={canManage}
        mayPublish={places.city?.permissions?.mashgiachPublishKashrut === true}
        onOpen={bizId => navigate(`/cities/${cityId}/businesses/${bizId}?tab=kashrut`)} />

      {/* Table */}
      {loading ? (
        <div className="text-center py-16 text-slate-400">טוען...</div>
      ) : !canManage && data.length === 0 ? (
        <div className="text-center py-16 text-slate-400">
          <p className="text-sm">לא נמצאו עסקים מקושרים לחשבון שלך.</p>
          <p className="text-xs mt-1 text-slate-300">פנה למנהל הכשרות לעדכון ההרשאות.</p>
        </div>
      ) : gridMode && canManage ? (
        <BusinessGridEditor rows={filteredData} cityId={cityId} neighborhoods={neighborhoods} issuers={issuers} rabbanut={localName}
          onClose={() => setGridMode(false)} onSaved={() => { setGridMode(false); load(); }} />
      ) : (
        <DataTable
          data={filteredData} columns={columns} searchKeys={['name', 'neighborhood', 'address']} searchText={listSearchText}
          onRowClick={row => navigate(`/cities/${cityId}/businesses/${row.id}`)}
          actions={canManage ? (row => (
            <div className="flex items-center gap-1">
              <TranslationsButton collectionName="businesses" docId={row.id} name={row.name} />
              <button onClick={() => setDeleteId(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500" title="מחיקה">
                <Trash2 size={14} />
              </button>
            </div>
          )) : undefined}
        />
      )}

      <InviteHost cm={cm} cityId={cityId} />
      <Modal open={modalOpen} title="הוספת עסק" onClose={() => setModalOpen(false)}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="שם *" colSpan>
            <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className={inp} />
          </Field>
          <Field label="סוג עסק (אפשר כמה)" colSpan>
            <Chips options={BUSINESS_TYPES} value={form.businessTypes}
              onChange={businessTypes => { if (businessTypes.length) setForm(p => ({ ...p, businessTypes })); }} />
          </Field>
          <NeighborhoodFields places={places} neighborhood={form.neighborhood} areaId={form.areaId}
            onChange={patch => setForm(p => ({ ...p, ...patch }))} />
          <Field label="כתובת" colSpan>
            <input value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className={inp} />
          </Field>
          <p className="sm:col-span-2 text-xs text-slate-400 -mt-1">
            שאר הפרטים — מיקום, תעודות כשרות, סוג אוכל, שעות, אנשי קשר ותמונות — נערכים בעמוד העסק, שייפתח מיד לאחר ההוספה.
          </p>
        </div>
        <div className="flex gap-3 pt-4 border-t border-slate-100 mt-4">
          <button onClick={handleCreate} disabled={saving || !form.name.trim()}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">
            {saving ? 'שומר...' : 'הוסף והמשך לעריכה'}
          </button>
          <button onClick={() => setModalOpen(false)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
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
          { key: 'neighborhood', label: 'שכונה', options: neighborhoods },
          { key: 'address', label: 'כתובת', required: true },
          { key: 'phone', label: 'טלפון' },
          { key: 'certIssuer', label: 'רמת כשרות', options: issuers },
          { key: 'website', label: 'אתר' },
          { key: 'latitude',  label: 'קו רוחב',  transform: v => parseFloat(v) || undefined },
          { key: 'longitude', label: 'קו אורך',  transform: v => parseFloat(v) || undefined },
        ]}
        onImport={handleImport}
      />
    </div>
  );
}
