import { useEffect, useState } from 'react';
import { collection, getDocs, query, where, doc, setDoc, deleteDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { useNavigate, useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import { useMapSync } from '../contexts/MapSyncContext';
import type { Mikveh, MikvehAudience } from '../types';
import MikvehAudiencePicker from '../components/MikvehAudiencePicker';
import DataTable, { type Column } from '../components/DataTable';
import ManagersCell from '../components/ManagersCell';
import InviteHost from '../components/InviteHost';
import { useCityManagers } from '../utils/useCityManagers';
import Modal from '../components/Modal';
import ExcelImportModal from '../components/ExcelImportModal';
import { exportToExcel } from '../utils/excel';
import { Plus, Trash2, Upload, Download, Copy, Users } from 'lucide-react';
import { nanoid } from '../utils/nanoid';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { appError } from '../utils/dialogs';
import { audiencesLabel, mikvehAudiences, typeFromAudiences } from '../utils/mikveh';
import { Field } from '../components/detail';
import { inp } from '../components/formStyles';
import { NeighborhoodFields, useCityPlaces } from '../components/placeFields';
import TranslationsButton from '../components/TranslationsButton';

const EMPTY_FORM = { name: '', audiences: ['women'] as MikvehAudience[], neighborhood: '', areaId: '', address: '' };

export default function MikvehPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { appUser } = useAuth();
  const { setMarkers } = useMapSync();
  const cat = useRoleCatalogue();

  // A user can hold several roles at once — check the full array (falling back
  // to the single primary role for accounts saved before roles[] existed).
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  // Content authority, or mikveh_manager (the city-wide rung) — mirrors the
  // mikvaot rule's two admin branches. Was a hardcoded list that had
  // mikveh_manager but not content_admin.
  const isAdmin = roles.some((r) => cat.byKey(r)?.content) || roles.includes('mikveh_manager');
  // mikveh_attendant is the per-mikveh rung (attendsMikveh in the rules) — the
  // same shape as gabbai/managedSynagogueIds on SynagoguesPage. There was no
  // equivalent here at all: an attendant's only path to her own mikveh was an
  // unconditional row-click that happened to succeed because the rule allows
  // it, with no indication which mikveh was hers and no distinct affordance.
  const isAttendant = roles.includes('mikveh_attendant');
  const myMikvehIds = appUser?.managedMikvehIds ?? [];
  const canEdit = (row: Mikveh) => isAdmin || (isAttendant && myMikvehIds.includes(row.id));

  const navigate = useNavigate();
  const places = useCityPlaces(cityId);
  const { areas, neighborhoods } = places;

  const [data, setData] = useState<Mikveh[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // The mikveh being duplicated, whose shared settings the new one starts with.
  const [source, setSource] = useState<Mikveh | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [areaFilter, setAreaFilter] = useState('');

  const load = async () => {
    if (!cityId) return;
    setLoading(true);
    const snap = await getDocs(query(collection(db, 'mikvaot'), where('cityId', '==', cityId)));
    const rows = snap.docs.map(d => ({ id: d.id, ...d.data() }) as Mikveh);
    setData(rows);
    setMarkers(rows.filter(m => m.latitude && m.longitude).map(m => ({
      id: m.id, lat: m.latitude!, lng: m.longitude!, label: m.name, type: 'mikveh' as const,
    })));
    setLoading(false);
  };

  useEffect(() => { load(); setAreaFilter(''); }, [cityId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openAdd = () => { setSource(null); setForm(EMPTY_FORM); setModalOpen(true); };

  // Hours, type and appointment settings are usually the same across a city's
  // mikvaot, so a copy starts with them; name, address and contacts are its own.
  const handleDuplicate = (row: Mikveh) => {
    setSource(row);
    setForm({ ...EMPTY_FORM, name: `${row.name} (העתק)`, audiences: mikvehAudiences(row) });
    setModalOpen(true);
  };

  // Creates the record with the basics, then opens its page for the rest.
  const handleCreate = async () => {
    if (!form.name.trim()) return;
    setSaving(true);
    try {
      const id = nanoid();
      await setDoc(doc(db, 'mikvaot', id), {
        ...form, type: typeFromAudiences(form.audiences), id, cityId, updatedAt: serverTimestamp(),
        requiresAppointment: source?.requiresAppointment ?? false,
        hoursSchedule: source?.hoursSchedule ?? [],
        appointmentConfig: source?.requiresAppointment ? source.appointmentConfig ?? null : null,
      });
      setModalOpen(false);
      navigate(`/cities/${cityId}/mikvaot/${id}`);
    } catch (e) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    await deleteDoc(doc(db, 'mikvaot', id));
    setDeleteId(null);
    load();
  };

  const handleImport = async (rows: Partial<Mikveh>[]) => {
    await Promise.all(rows.map(row => {
      const id = nanoid();
      return setDoc(doc(db, 'mikvaot', id), {
        ...row, id, cityId, hoursSchedule: [], requiresAppointment: false, updatedAt: serverTimestamp(),
      });
    }));
    load();
  };

  const handleExport = () => {
    exportToExcel(
      data.map(m => ({
        'שם': m.name, 'סוג': audiencesLabel(m), 'שכונה': m.neighborhood ?? '',
        'כתובת': m.address, 'טלפון': m.phone ?? '',
        'דורש תיאום': m.requiresAppointment ? 'כן' : 'לא',
        'קו רוחב': m.latitude ?? '', 'קו אורך': m.longitude ?? '', 'הערות': m.notes ?? '',
      })),
      'מקואות'
    );
  };

  const areaName = (id?: string) => areas.find(a => a.id === id)?.name ?? '—';

  // Filtered by area BEFORE reaching DataTable — its own search box is
  // free-text, not a dropdown filter.
  const filteredData = areaFilter ? data.filter(r => r.areaId === areaFilter) : data;

  const cm = useCityManagers(cityId);
  const columns: Column<Mikveh>[] = [
    { key: 'name', header: 'שם', sortable: true },
    { key: 'type', header: 'סוג', render: r => audiencesLabel(r) },
    { key: 'neighborhood', header: 'שכונה', sortable: true },
    ...(areas.length > 1 ? [{ key: 'areaId', header: 'יישוב', render: (r: Mikveh) => areaName(r.areaId) } as Column<Mikveh>] : []),
    { key: 'address', header: 'כתובת' },
    { key: 'phone', header: 'טלפון' },
    { key: 'contactName', header: 'איש קשר', render: r => r.contacts?.[0]?.name || '—' },
    { key: 'contactPhone', header: 'טלפון איש קשר', render: r => r.contacts?.[0]?.phone || '—' },
    { key: 'requiresAppointment', header: 'תיאום', render: r => r.requiresAppointment ? 'נדרש' : 'לא נדרש' },
    ...(cm.allowed ? [{ key: 'managers', header: 'מנהל באפליקציה', sortable: true, sortValue: (r: any) => cm.sortKey('mikveh', r.id),
      render: (r: Mikveh) => <ManagersCell cm={cm} cityId={cityId} kind="mikveh" id={r.id} name={r.name} /> } as Column<Mikveh>] : []),
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">מקואות</h1>
          <p className="text-slate-400 text-sm mt-0.5">{data.length} מקואות</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* A city-wide list, so not an attendant's: mirrors the cities rule. */}
          {isAdmin && (
            <button onClick={() => navigate(`/cities/${cityId}/mikvaot/rabbis`)}
              className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
              <Users size={15} /> מורי הוראה
            </button>
          )}
          <button onClick={() => setImportOpen(true)}
            className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
            <Upload size={15} /> ייבוא Excel
          </button>
          <button onClick={handleExport}
            className="flex items-center gap-2 px-4 py-2 border border-slate-200 rounded-xl text-sm font-medium hover:bg-slate-50">
            <Download size={15} /> ייצוא Excel
          </button>
          <button onClick={openAdd}
            className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
            <Plus size={15} /> הוסף מקווה
          </button>
        </div>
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

      {loading ? <div className="text-center py-16 text-slate-400">טוען...</div> : (
        <DataTable data={filteredData} columns={columns} searchKeys={['name', 'neighborhood', 'address']}
          onRowClick={row => canEdit(row) ? navigate(`/cities/${cityId}/mikvaot/${row.id}`) : undefined}
          actions={isAdmin ? (row => (
            <div className="flex items-center gap-1">
              <TranslationsButton collectionName="mikvaot" docId={row.id} name={row.name} />
              <button onClick={() => handleDuplicate(row)} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600" title="שכפל"><Copy size={14} /></button>
              <button onClick={() => setDeleteId(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
            </div>
          )) : undefined}
        />
      )}

      <InviteHost cm={cm} cityId={cityId} />
      <Modal open={modalOpen} title="הוספת מקווה" onClose={() => setModalOpen(false)}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="שם *" colSpan>
            <input value={form.name} onChange={e => setForm(p => ({ ...p, name: e.target.value }))} className={inp} />
          </Field>
          <Field label="למי המקווה" colSpan>
            <MikvehAudiencePicker value={form.audiences} onChange={audiences => setForm(p => ({ ...p, audiences }))} />
          </Field>
          <NeighborhoodFields places={places} neighborhood={form.neighborhood} areaId={form.areaId}
            onChange={patch => setForm(p => ({ ...p, ...patch }))} />
          <Field label="כתובת" colSpan>
            <input value={form.address} onChange={e => setForm(p => ({ ...p, address: e.target.value }))} className={inp} />
          </Field>
          <p className="sm:col-span-2 text-xs text-slate-400 -mt-1">
            שאר הפרטים — מיקום, אנשי קשר, שעות, תורים ותמונות — נערכים בעמוד המקווה, שייפתח מיד לאחר ההוספה.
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

      <Modal open={!!deleteId} title="מחיקת מקווה" onClose={() => setDeleteId(null)} size="md">
        <p className="text-slate-600 text-sm mb-6">האם למחוק את המקווה?</p>
        <div className="flex gap-3">
          <button onClick={() => deleteId && handleDelete(deleteId)} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-red-600">מחק</button>
          <button onClick={() => setDeleteId(null)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>

      <ExcelImportModal<Mikveh>
        neighborhoods={{ cityId, known: neighborhoods }}
        open={importOpen} onClose={() => setImportOpen(false)}
        title="ייבוא מקואות מ-Excel" templateFilename="מקואות"
        fields={[
          { key: 'name', label: 'שם', required: true },
          { key: 'type', label: 'סוג', transform: v => (['women','men','both'].includes(v) ? v : 'women') },
          // Import keeps the three legacy kinds; utensils are added in the editor.

          { key: 'neighborhood', label: 'שכונה' },
          { key: 'address', label: 'כתובת', required: true },
          { key: 'phone', label: 'טלפון' },
          { key: 'latitude', label: 'קו רוחב', transform: v => parseFloat(v) || undefined },
          { key: 'longitude', label: 'קו אורך', transform: v => parseFloat(v) || undefined },
          { key: 'notes', label: 'הערות' },
        ]}
        onImport={handleImport}
      />
    </div>
  );
}

