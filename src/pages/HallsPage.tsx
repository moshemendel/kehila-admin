import { useEffect, useState } from 'react';
import { collection, deleteDoc, doc, getDoc, getDocs, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '../firebase';
import { useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import type { Hall, HallFood, Synagogue } from '../types';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import { Plus, Trash2, PartyPopper } from 'lucide-react';
import { useRoleCatalogue } from '../utils/roleCatalogue';
import { appError } from '../utils/dialogs';
import TranslationsButton from '../components/TranslationsButton';

// Event halls WITHOUT a kashrut certificate. A certified hall is a business
// (type "אולם אירועים") and is edited in the businesses / kashrut pages.

const FOOD: { key: HallFood; label: string }[] = [
  { key: 'caterer', label: 'קייטרינג חיצוני' },
  { key: 'self', label: 'מביאים אוכל באופן עצמאי' },
];

const EMPTY_FORM = {
  kind: 'synagogue' as Hall['kind'], synagogueId: '', name: '', neighborhood: '', address: '',
  contactName: '', phone: '', food: [] as HallFood[], capacity: '', notes: '',
};

const inp = 'w-full px-3 py-2 border border-slate-200 rounded-lg text-sm bg-white';

export default function HallsPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { appUser } = useAuth();
  const cat = useRoleCatalogue();
  // Mirrors the halls rules: content managers write everything here. A gabbai
  // edits their own shul's hall in the app.
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  const isAdmin = roles.some(r => cat.byKey(r)?.content);

  const [halls, setHalls] = useState<Hall[]>([]);
  const [synagogues, setSynagogues] = useState<Synagogue[]>([]);
  const [neighborhoods, setNeighborhoods] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState(EMPTY_FORM);
  const [editId, setEditId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!cityId) return;
    setLoading(true);
    try {
      const [h, s, c] = await Promise.all([
        getDocs(query(collection(db, 'halls'), where('cityId', '==', cityId))),
        getDocs(query(collection(db, 'synagogues'), where('cityId', '==', cityId))),
        getDoc(doc(db, 'cities', cityId)),
      ]);
      const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'he');
      setHalls(h.docs.map(d => ({ ...d.data(), id: d.id }) as Hall).sort(byName));
      setSynagogues(s.docs.map(d => ({ ...d.data(), id: d.id }) as Synagogue).sort(byName));
      setNeighborhoods([...((c.data()?.neighborhoods as string[] | undefined) ?? [])].sort((a, b) => a.localeCompare(b, 'he')));
    } catch (e) {
      appError(e, 'שגיאה בטעינה');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { load(); }, [cityId]); // eslint-disable-line react-hooks/exhaustive-deps

  const openAdd = () => { setForm(EMPTY_FORM); setEditId(null); setModalOpen(true); };
  const openEdit = (h: Hall) => {
    setForm({
      kind: h.kind, synagogueId: h.synagogueId ?? '', name: h.name, neighborhood: h.neighborhood ?? '',
      address: h.address ?? '', contactName: h.contactName ?? '', phone: h.phone ?? '',
      food: h.food ?? [], capacity: h.capacity ? String(h.capacity) : '', notes: h.notes ?? '',
    });
    setEditId(h.id);
    setModalOpen(true);
  };

  const pickSynagogue = (id: string) => {
    const s = synagogues.find(x => x.id === id);
    setForm(p => ({ ...p, synagogueId: id, name: s?.name ?? '', neighborhood: s?.neighborhood ?? '' }));
  };

  const isShul = form.kind === 'synagogue';
  const canSave = !!form.name.trim() && !!form.phone.trim() && (!isShul || !!form.synagogueId);

  const handleSave = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      // A synagogue's hall lives under the synagogue's id — one per shul.
      const id = editId ?? (isShul ? form.synagogueId : doc(collection(db, 'halls')).id);
      if (!editId && halls.some(h => h.id === id)) throw new Error('לבית הכנסת הזה כבר רשום אולם');
      const data = {
        cityId, kind: form.kind, name: form.name.trim(),
        synagogueId: isShul ? form.synagogueId : '',
        neighborhood: form.neighborhood, address: isShul ? '' : form.address.trim(),
        contactName: form.contactName.trim(), phone: form.phone.trim(),
        food: isShul ? [] : form.food, capacity: Number(form.capacity) || 0, notes: form.notes.trim(),
      };
      await setDoc(doc(db, 'halls', id), {
        ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== '' && v !== 0 && !(Array.isArray(v) && !v.length))),
        updatedAt: serverTimestamp(),
      });
      setModalOpen(false);
      await load();
    } catch (e) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    try {
      await deleteDoc(doc(db, 'halls', deleteId));
      setDeleteId(null);
      await load();
    } catch (e) {
      appError(e, 'שגיאה במחיקה');
    }
  };

  const columns: Column<Hall>[] = [
    { key: 'name', header: 'שם' },
    { key: 'kind', header: 'סוג', render: h => h.kind === 'synagogue' ? 'אולם בית כנסת' : 'אולם אירועים' },
    { key: 'neighborhood', header: 'שכונה', render: h => h.neighborhood ?? '—' },
    { key: 'contactName', header: 'איש קשר', render: h => h.contactName ?? '—' },
    { key: 'phone', header: 'טלפון', render: h => h.phone ?? '—' },
    { key: 'food', header: 'אוכל', render: h => FOOD.filter(f => h.food?.includes(f.key)).map(f => f.label).join(', ') || '—' },
  ];

  const field = (key: 'name' | 'address' | 'contactName' | 'phone' | 'capacity' | 'notes', label: string, type = 'text') => (
    <label className="block">
      <span className="block text-xs font-semibold text-slate-500 mb-1">{label}</span>
      <input type={type} value={form[key]} onChange={e => setForm(p => ({ ...p, [key]: e.target.value }))} className={inp} />
    </label>
  );

  return (
    <div className="p-4 sm:p-6 space-y-6" dir="rtl">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <PartyPopper className="text-[#1B3A6B]" size={24} />
          <div>
            <h1 className="text-2xl font-bold text-slate-800">אולמות</h1>
            <p className="text-sm text-slate-500">אולמות ללא תעודת כשרות. אולם עם תעודה מוגדר כבית עסק.</p>
          </div>
        </div>
        {isAdmin && (
          <button onClick={openAdd} className="flex items-center gap-2 bg-[#1B3A6B] text-white px-4 py-2 rounded-lg text-sm font-semibold">
            <Plus size={16} /> הוסף אולם
          </button>
        )}
      </div>

      {loading ? <div className="text-center py-16 text-slate-400">טוען...</div> : (
        <DataTable
          columns={columns}
          data={halls}
          onRowClick={isAdmin ? openEdit : undefined}
          actions={isAdmin ? (h) => (
            <div className="flex items-center gap-1">
              <TranslationsButton collectionName="halls" docId={h.id} name={h.name} />
              <button onClick={() => setDeleteId(h.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500" title="מחיקה"><Trash2 size={14} /></button>
            </div>
          ) : undefined}
        />
      )}

      {modalOpen && (
        <Modal open title={editId ? 'עריכת אולם' : 'אולם חדש'} onClose={() => setModalOpen(false)}>
          <div className="space-y-3" dir="rtl">
            {!editId && (
              <select value={form.kind} onChange={e => setForm({ ...EMPTY_FORM, kind: e.target.value as Hall['kind'] })} className={inp}>
                <option value="synagogue">אולם בית כנסת</option>
                <option value="event">אולם אירועים (ללא תעודת כשרות)</option>
              </select>
            )}
            {isShul ? (
              <select value={form.synagogueId} disabled={!!editId} onChange={e => pickSynagogue(e.target.value)} className={inp}>
                <option value="">בחרו בית כנסת</option>
                {synagogues.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            ) : (
              <>
                {field('name', 'שם האולם')}
                {field('address', 'כתובת')}
                <select value={form.neighborhood} onChange={e => setForm(p => ({ ...p, neighborhood: e.target.value }))} className={inp}>
                  <option value="">שכונה</option>
                  {neighborhoods.map(n => <option key={n} value={n}>{n}</option>)}
                </select>
                <div className="flex flex-wrap gap-4">
                  {FOOD.map(f => (
                    <label key={f.key} className="flex items-center gap-1.5 text-sm text-slate-600">
                      <input type="checkbox" checked={form.food.includes(f.key)}
                        onChange={e => setForm(p => ({ ...p, food: e.target.checked ? [...p.food, f.key] : p.food.filter(x => x !== f.key) }))} />
                      {f.label}
                    </label>
                  ))}
                </div>
              </>
            )}
            {field('contactName', 'איש קשר')}
            {field('phone', 'טלפון', 'tel')}
            {field('capacity', 'מספר מקומות', 'number')}
            {field('notes', 'הערות')}
            <button onClick={handleSave} disabled={!canSave || saving}
              className="w-full bg-[#1B3A6B] text-white py-2 rounded-lg text-sm font-semibold disabled:opacity-40">
              {saving ? 'שומר...' : 'שמור'}
            </button>
          </div>
        </Modal>
      )}

      {deleteId && (
        <Modal open size="md" title="מחיקת אולם" onClose={() => setDeleteId(null)}>
          <div className="space-y-3" dir="rtl">
            <p className="text-sm text-slate-600">להסיר את האולם מהרשימה?</p>
            <button onClick={handleDelete} className="w-full bg-red-600 text-white py-2 rounded-lg text-sm font-semibold">מחק</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
