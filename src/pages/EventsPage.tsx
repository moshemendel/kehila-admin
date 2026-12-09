import { useEffect, useState } from 'react';
import { collection, getDocs, query, where, doc, deleteDoc, updateDoc, addDoc, setDoc, deleteField, serverTimestamp, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { useParams } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import type { CommunityEvent, EventCategory, PendingCommunityEvent, City, Area } from '../types';
import DataTable, { type Column } from '../components/DataTable';
import Modal from '../components/Modal';
import { Plus, Trash2, CheckCircle2, XCircle, Pencil, BellRing } from 'lucide-react';
import { sendPush } from '../utils/push';
import { nanoid } from '../utils/nanoid';
import ImageUploadField from '../components/ImageUploadField';
import { useImageTracker } from '../utils/useImageTracker';
import { cropToStore, type MoodCrop } from '../utils/moodCrop';
import { deleteImageByUrl } from '../utils/uploadImage';
import { appError } from '../utils/dialogs';
import TranslationsButton from '../components/TranslationsButton';

const CATEGORY_LABELS: Record<EventCategory, string> = {
  shiur: 'שיעור', community: 'קהילה', youth: 'נוער', charity: 'צדקה',
  holiday: 'חגים', announcement: 'הודעה', alert: 'דחוף',
};

const EMPTY_FORM = {
  title: '', description: '', category: 'shiur' as EventCategory,
  startDate: '', location: '', isAlert: false, areaId: '',
  audience: 'all' as 'men' | 'women' | 'all',
};

const AUDIENCE_LABELS = { all: 'כולם', men: 'גברים', women: 'נשים' } as const;

/** What sendPush wants: 'all' / absent means no gender filter. */
const pushAudience = (a?: 'men' | 'women' | 'all') => (a === 'men' || a === 'women' ? a : null);

interface PendingEvent extends PendingCommunityEvent { id: string; }

// `createdAt` is typed as Date but is actually stored (and read back) as a Firestore Timestamp.
function toMillis(v: unknown): number {
  if (v && typeof (v as { toMillis?: () => number }).toMillis === 'function') {
    return (v as { toMillis: () => number }).toMillis();
  }
  if (v instanceof Date) return v.getTime();
  return 0;
}

export default function EventsPage() {
  const { cityId = '' } = useParams<{ cityId: string }>();
  const { appUser } = useAuth();

  const [events, setEvents] = useState<CommunityEvent[]>([]);
  const [pending, setPending] = useState<PendingEvent[]>([]);
  const [tab, setTab] = useState<'published' | 'expired' | 'pending'>('published');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pushEvent, setPushEvent] = useState<CommunityEvent | null>(null);
  const [pushing, setPushing] = useState(false);
  const [cityName, setCityName] = useState('');
  const [submitAttempted, setSubmitAttempted] = useState(false);
  // One picture per event. The id is allocated before the first save so the upload has a folder
  // (events/<id>/image/) and abandoning the form leaves neither a document nor a file behind.
  const [images, setImages] = useState<string[]>([]);
  const [pendingId, setPendingId] = useState('');
  const [imageCrop, setImageCrop] = useState<MoodCrop | undefined>(undefined);
  const imageTracker = useImageTracker();
  // Areas — a regional council's settlements, or a plain city's own one (in
  // which case this whole layer stays hidden — the "golden rule").
  const [areas, setAreas] = useState<Area[]>([]);
  const [areaFilter, setAreaFilter] = useState('');

  const load = async () => {
    if (!cityId) return;
    setLoading(true);
    setError(null);
    try {
      // Sorted client-side rather than combining `where` + `orderBy` on different
      // fields, which needs a composite index that isn't guaranteed to exist.
      const [eSnap, pSnap] = await Promise.all([
        getDocs(query(collection(db, 'events'), where('cityId', '==', cityId))),
        getDocs(query(collection(db, 'pending_events'), where('cityId', '==', cityId), where('status', '==', 'pending'))),
      ]);
      const loadedEvents = eSnap.docs.map(d => ({ id: d.id, ...d.data() }) as CommunityEvent);
      loadedEvents.sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
      setEvents(loadedEvents);
      setPending(pSnap.docs.map(d => ({ id: d.id, ...d.data() }) as PendingEvent));
    } catch (err) {
      console.error('Failed to load events', err);
      setError(err instanceof Error ? err.message : 'שגיאה בטעינת האירועים');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, [cityId]);

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      const d = snap.data() as City | undefined;
      setCityName(d?.name ?? '');
    });
    getDocs(query(collection(db, 'areas'), where('cityId', '==', cityId))).then(snap => {
      setAreas(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Area).sort((a, b) => a.name.localeCompare(b.name, 'he')));
    });
    setAreaFilter('');
  }, [cityId]);

  const openAdd = () => {
    imageTracker.reset();
    setPendingId(nanoid());
    setImages([]);
    setImageCrop(undefined);
    setModalOpen(true);
  };

  const closeCreateModal = () => {
    imageTracker.discard();
    setModalOpen(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setSubmitAttempted(false);
  };

  const openEdit = (ev: CommunityEvent) => {
    imageTracker.reset();
    setPendingId(ev.id);
    setImages(ev.imageUrl ? [ev.imageUrl] : []);
    setImageCrop(ev.imageCrop);
    setEditingId(ev.id);
    setForm({
      title: ev.title ?? '', description: ev.description ?? '',
      category: ev.category ?? 'community', startDate: ev.startDate ?? '',
      location: ev.location ?? '', isAlert: !!ev.isAlert, areaId: ev.areaId ?? '',
      audience: ev.audience ?? 'all',
    });
    setModalOpen(true);
  };

  const handleSendPush = async () => {
    if (!pushEvent) return;
    setPushing(true);
    try {
      await sendPush({
        cityId, cityName,
        title: `📢 ${pushEvent.title.trim()}`,
        body: (pushEvent.description ?? '').trim().slice(0, 120) || pushEvent.location || '',
        channel: 'general',
        sentBy: appUser?.uid ?? '',
        data: { screen: 'EventDetail', params: { eventId: pushEvent.id } },
        audience: pushAudience(pushEvent.audience),
      });
      await updateDoc(doc(db, 'events', pushEvent.id), { lastPushAt: serverTimestamp() });
      setPushEvent(null);
      load();
    } catch (err) {
      appError(err, 'שגיאה בשליחת ההתראה');
    } finally {
      setPushing(false);
    }
  };

  const handleCreate = async () => {
    // Previously this just silently `return`ed with the Publish button disabled
    // and no explanation — looked like the form was stuck if the required field
    // wasn't obviously highlighted. Now missing fields get a red outline instead.
    if (!form.title.trim() || !form.startDate || !form.location.trim()) {
      setSubmitAttempted(true);
      return;
    }
    setSaving(true);
    try {
      if (editingId) {
        await updateDoc(doc(db, 'events', editingId), {
          title: form.title.trim(), description: form.description, category: form.category,
          startDate: form.startDate, location: form.location, isAlert: form.isAlert,
          areaId: form.areaId, audience: form.audience,
          imageUrl: images[0] ?? '',
          imageCrop: cropToStore(imageCrop, images[0]) ?? deleteField(),
        });
        imageTracker.commit(images);
        closeCreateModal();
        load();
        return;
      }
      await setDoc(doc(db, 'events', pendingId || nanoid()), {
        ...form, cityId, createdBy: appUser?.uid ?? '',
        createdAt: serverTimestamp(), isAlert: form.isAlert,
        imageUrl: images[0] ?? '',
        // setDoc without merge cannot carry deleteField(); a new event simply omits the crop.
        ...(cropToStore(imageCrop, images[0]) ? { imageCrop: cropToStore(imageCrop, images[0]) } : {}),
      });
      imageTracker.commit(images);
      // Only urgent (isAlert) events broadcast a push to the whole city — regular
      // events used to push everyone regardless, which felt spammy for the pilot.
      if (form.isAlert) {
        sendPush({
          cityId, cityName,
          title: `📢 ${form.title.trim()}`,
          body: form.description.trim().slice(0, 120),
          channel: 'general',
          sentBy: appUser?.uid ?? '',
          auto: true,
          data: { screen: 'Events' },
          audience: pushAudience(form.audience),
        }).catch(() => {});
      }
      closeCreateModal();
      load();
    } catch (err) {
      appError(err, 'שגיאה בשמירת האירוע');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    const picture = events.find(e => e.id === id)?.imageUrl;
    await deleteDoc(doc(db, 'events', id));
    if (picture) void deleteImageByUrl(picture);
    setDeleteId(null);
    load();
  };

  const handleApprovePending = async (p: PendingEvent) => {
    try {
      await addDoc(collection(db, 'events'), {
        cityId, title: p.title, description: p.description, category: p.category,
        startDate: p.startDate, endDate: p.endDate, location: p.location,
        organizer: p.organizer, isAlert: p.isAlert,
        // Firestore rejects undefined, so an old pending event with no audience
        // is stored as 'all'.
        audience: p.audience ?? 'all',
        createdBy: p.submittedBy, createdAt: serverTimestamp(),
        synagogueId: p.synagogueId,
      });
      await updateDoc(doc(db, 'pending_events', p.id), { status: 'approved' });
      if (p.isAlert) {
        sendPush({
          cityId, cityName,
          title: `📢 ${p.title}`,
          body: p.description.slice(0, 120),
          channel: 'general',
          sentBy: appUser?.uid ?? '',
          auto: true,
          data: { screen: 'Events' },
          audience: pushAudience(p.audience),
        }).catch(() => {});
      }
      load();
    } catch (err) {
      appError(err, 'שגיאה באישור האירוע');
    }
  };

  const handleRejectPending = async (id: string) => {
    try {
      await updateDoc(doc(db, 'pending_events', id), { status: 'rejected' });
      load();
    } catch (err) {
      appError(err, 'שגיאה בדחיית האירוע');
    }
  };

  const areaName = (id?: string) => areas.find(a => a.id === id)?.name ?? '—';

  const columns: Column<CommunityEvent>[] = [
    { key: 'title', header: 'כותרת', sortable: true },
    { key: 'category', header: 'קטגוריה', render: r => CATEGORY_LABELS[r.category] ?? r.category },
    ...(areas.length > 1 ? [{ key: 'areaId', header: 'יישוב', render: (r: CommunityEvent) => areaName(r.areaId) } as Column<CommunityEvent>] : []),
    { key: 'startDate', header: 'תאריך', render: r => r.startDate ? new Date(r.startDate).toLocaleDateString('he-IL') : '—' },
    { key: 'location', header: 'מיקום' },
    { key: 'isAlert', header: 'דחוף', render: r => r.isAlert ? <span className="text-xs bg-red-50 text-red-600 px-2 py-0.5 rounded-full border border-red-100">דחוף</span> : null },
    { key: 'audience', header: 'קהל', render: r => r.audience && r.audience !== 'all' ? AUDIENCE_LABELS[r.audience] : 'כולם' },
  ];

  const pendingColumns: Column<PendingEvent>[] = [
    { key: 'title', header: 'כותרת' },
    { key: 'synagogueName', header: 'בית כנסת', render: r => (r as any).synagogueName ?? '—' },
    { key: 'submittedByName', header: 'הוגש ע"י', render: r => (r as any).submittedByName ?? '—' },
    { key: 'category', header: 'קטגוריה', render: r => CATEGORY_LABELS[r.category] ?? r.category },
    { key: 'startDate', header: 'תאריך', render: r => r.startDate ? new Date(r.startDate).toLocaleDateString('he-IL') : '—' },
  ];

  const f = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(p => ({ ...p, [k]: e.target.value }));

  const fieldCls = (invalid: boolean) => invalid ? `${inp} border-red-400 ring-1 ring-red-200` : inp;
  const missingTitle    = submitAttempted && !form.title.trim();
  const missingStartDate = submitAttempted && !form.startDate;
  const missingLocation = submitAttempted && !form.location.trim();

  // Events without a start date can't be judged expired, so they stay in "upcoming".
  const now = new Date();
  const areaFiltered = (list: CommunityEvent[]) => areaFilter ? list.filter(e => e.areaId === areaFilter) : list;
  const upcomingEvents = areaFiltered(events.filter(e => !e.startDate || new Date(e.startDate) >= now));
  const expiredEvents  = areaFiltered(events.filter(e => e.startDate && new Date(e.startDate) < now));

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-800">אירועים</h1>
          <p className="text-slate-400 text-sm mt-0.5">{upcomingEvents.length} אירועים פעילים</p>
        </div>
        <button onClick={openAdd}
          className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
          <Plus size={15} /> אירוע חדש
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit mb-5">
        {([['published', 'פורסם', upcomingEvents.length], ['pending', 'ממתין לאישור', pending.length], ['expired', 'ארכיון', 0]] as const).map(([t, label, count]) => (
          <button key={t} onClick={() => setTab(t)}
            className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${tab === t ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>
            {label} {count > 0 && <span className={`mr-1 text-xs px-1.5 py-0.5 rounded-full ${t === 'pending' ? 'bg-orange-100 text-orange-600' : 'bg-slate-200 text-slate-600'}`}>{count}</span>}
          </button>
        ))}
      </div>

      {/* Area filter — hidden for a plain single-area city */}
      {areas.length > 1 && (
        <div className="flex items-center gap-2 mb-4">
          <label className="text-xs font-semibold text-slate-500">יישוב:</label>
          <select value={areaFilter} onChange={e => setAreaFilter(e.target.value)}
            className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white">
            <option value="">כל הישובים</option>
            {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </div>
      )}

      {error ? (
        <div className="text-center py-16 text-red-500 text-sm">
          שגיאה בטעינת האירועים: {error}
          <div className="mt-3">
            <button onClick={() => load()} className="px-4 py-1.5 border border-slate-200 rounded-lg text-sm hover:bg-slate-50">נסה שוב</button>
          </div>
        </div>
      ) : loading ? <div className="text-center py-16 text-slate-400">טוען...</div> : (
        tab === 'published' ? (
          <DataTable data={upcomingEvents} columns={columns} searchKeys={['title', 'location']}
            actionsHeader="פעולות"
            actions={row => (
              <div className="flex items-center gap-1">
                <TranslationsButton collectionName="events" docId={row.id} name={row.title} />
                <button onClick={() => setPushEvent(row)} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600" title="שלח התראה"><BellRing size={14} /></button>
                <button onClick={() => openEdit(row)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700" title="עריכה"><Pencil size={14} /></button>
                <button onClick={() => setDeleteId(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500" title="מחיקה"><Trash2 size={14} /></button>
              </div>
            )}
          />
        ) : tab === 'expired' ? (
          <DataTable data={expiredEvents} columns={columns} searchKeys={['title', 'location']}
            actionsHeader="פעולות"
            actions={row => (
              <div className="flex items-center gap-1">
                <TranslationsButton collectionName="events" docId={row.id} name={row.title} />
                <button onClick={() => setPushEvent(row)} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600" title="שלח התראה"><BellRing size={14} /></button>
                <button onClick={() => openEdit(row)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-700" title="עריכה"><Pencil size={14} /></button>
                <button onClick={() => setDeleteId(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500" title="מחיקה"><Trash2 size={14} /></button>
              </div>
            )}
          />
        ) : (
          <DataTable data={pending} columns={pendingColumns} searchKeys={['title']}
            actions={row => (
              <div className="flex items-center gap-1">
                <button onClick={() => handleApprovePending(row)} className="p-1.5 rounded-lg hover:bg-green-50 text-slate-400 hover:text-green-600" title="אשר">
                  <CheckCircle2 size={16} />
                </button>
                <button onClick={() => handleRejectPending(row.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500" title="דחה">
                  <XCircle size={16} />
                </button>
              </div>
            )}
          />
        )
      )}

      {/* Create event modal */}
      <Modal open={modalOpen} title={editingId ? 'עריכת אירוע' : 'אירוע חדש'} onClose={closeCreateModal}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="כותרת *" colSpan><input value={form.title} onChange={f('title')} className={fieldCls(missingTitle)} /></Field>
          <Field label="קטגוריה">
            <select value={form.category} onChange={f('category')} className={inp}>
              {Object.entries(CATEGORY_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="תאריך ושעה *">
            <input value={form.startDate} onChange={f('startDate')} type="datetime-local" className={fieldCls(missingStartDate)} />
          </Field>
          <Field label="מיקום *" colSpan><input value={form.location} onChange={f('location')} className={fieldCls(missingLocation)} /></Field>
          {areas.length > 1 && (
            <Field label="יישוב">
              <select value={form.areaId} onChange={f('areaId')} className={inp}>
                <option value="">-- בחר יישוב --</option>
                {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="למי מיועד">
            <select value={form.audience} onChange={f('audience')} className={inp}>
              {Object.entries(AUDIENCE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="תיאור" colSpan>
            <textarea value={form.description} onChange={f('description')} rows={3} className={`${inp} resize-none`} />
          </Field>
          <div className="sm:col-span-2">
            <ImageUploadField
              single
              aspect="360 / 200"
              title="תמונה"
              dir={pendingId ? `events/${pendingId}/image` : ''}
              images={images}
              onChange={setImages}
              crop={{ value: imageCrop, onChange: setImageCrop }}
              tracker={imageTracker}
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-3">
            <input type="checkbox" id="isAlert" checked={form.isAlert}
              onChange={e => setForm(p => ({ ...p, isAlert: e.target.checked }))} className="w-4 h-4 accent-red-600" />
            <label htmlFor="isAlert" className="text-sm text-slate-600">סמן כהודעה דחופה</label>
          </div>
        </div>
        <div className="flex gap-3 pt-4 border-t border-slate-100 mt-4">
          <button onClick={handleCreate} disabled={saving}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">
            {saving ? 'שומר...' : editingId ? 'שמור שינויים' : 'פרסם אירוע'}
          </button>
          <button onClick={closeCreateModal} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>

      <Modal open={!!pushEvent} title="שליחת התראה" onClose={() => setPushEvent(null)} size="md">
        <p className="text-slate-700 text-sm mb-2">לשלוח התראה על &quot;{pushEvent?.title}&quot;{cityName ? ` לתושבי ${cityName}` : ''}?</p>
        <p className="text-slate-400 text-xs mb-2">
          קהל: {pushEvent?.audience && pushEvent.audience !== 'all' ? AUDIENCE_LABELS[pushEvent.audience] : 'כולם'}. לחיצה על ההתראה תפתח את האירוע. לא ניתן לבטל לאחר השליחה.
        </p>
        {(pushEvent as any)?.lastPushAt && (
          <p className="text-orange-600 text-xs mb-2">שים לב: כבר נשלחה התראה על אירוע זה ב-{toMillis((pushEvent as any).lastPushAt) ? new Date(toMillis((pushEvent as any).lastPushAt)).toLocaleString('he-IL') : 'בעבר'}.</p>
        )}
        <div className="flex gap-3 mt-4">
          <button onClick={handleSendPush} disabled={pushing} className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">{pushing ? 'שולח...' : 'שלח התראה'}</button>
          <button onClick={() => setPushEvent(null)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>

      <Modal open={!!deleteId} title="מחיקת אירוע" onClose={() => setDeleteId(null)} size="md">
        <p className="text-slate-600 text-sm mb-6">האם למחוק את האירוע?</p>
        <div className="flex gap-3">
          <button onClick={() => deleteId && handleDelete(deleteId)} className="flex-1 bg-red-500 text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-red-600">מחק</button>
          <button onClick={() => setDeleteId(null)} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </Modal>
    </div>
  );
}

const inp = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-white';
function Field({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return <div className={colSpan ? 'sm:col-span-2' : ''}><label className="block text-xs font-semibold text-slate-600 mb-1.5">{label}</label>{children}</div>;
}
