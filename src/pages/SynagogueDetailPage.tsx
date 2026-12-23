import 'leaflet/dist/leaflet.css';
import { useCanAddNeighborhood } from '../utils/useCanAddNeighborhood';
import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { doc, getDoc, getDocs, addDoc, collection, query, where, updateDoc, serverTimestamp, arrayUnion, deleteField } from 'firebase/firestore';
import { db } from '../firebase';
import type {
  Synagogue, PrayerTimeSlot, ZmanimAnchor, SeasonTiming,
  WeeklySchedule, ShabbatSchedule, ScheduleException, Shiur, StudyFramework, SynagogueAnnouncement, SynagogueEventCategory,
  Area,
} from '../types';
import AddressGeocodeField from '../components/AddressGeocodeField';
import Modal from '../components/Modal';
import { matchNusach, suggestNusach, useNusachList } from '../utils/nusach';
import MultiSelectDropdown from '../components/MultiSelectDropdown';
import { Plus, Trash2, Pencil, MapPin } from 'lucide-react';
import { MapContainer, Marker, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { useMapSync } from '../contexts/MapSyncContext';
import { useAuth } from '../contexts/AuthContext';
import { nanoid } from '../utils/nanoid';
import ImageUploadField from '../components/ImageUploadField';
import { useImageTracker } from '../utils/useImageTracker';
import { cropToStore, type MoodCrop } from '../utils/moodCrop';
import MapTiles from '../components/MapTiles';
import TranslationsEditor from '../components/TranslationsEditor';
import ChangeHistory from '../components/ChangeHistory';
import { DetailHeader, SaveBar, Tabs } from '../components/detail';
import ZmanimMethodEditor from '../components/ZmanimMethodEditor';
import ScheduleExceptionsEditor from '../components/ScheduleExceptionsEditor';
import { PRESET_RAV_OVADIA, ZMANIM_PRESETS, withPresetDefaults } from '../utils/zmanim';
import type { ZmanimSettings } from '../utils/zmanim';
import { appAlert, appError } from '../utils/dialogs';
import SynagogueHallSection from '../components/SynagogueHallSection';
import SynagogueLinksCard from '../components/SynagogueLinksCard';
import CommunityAccessCard from '../components/CommunityAccessCard';
import CommunityManager from '../components/CommunityManager';

// ─── Constants ────────────────────────────────────────────────────────────────


const WEEKDAYS = [
  { num: 1, label: 'א׳' }, { num: 2, label: 'ב׳' }, { num: 3, label: 'ג׳' },
  { num: 4, label: 'ד׳' }, { num: 5, label: 'ה׳' }, { num: 6, label: 'ו׳' },
];
const ALL_DAYS = [...WEEKDAYS, { num: 7, label: 'ש׳' }];

const ANCHORS: { key: ZmanimAnchor; label: string }[] = [
  { key: 'netz', label: 'הנץ' }, { key: 'shkia', label: 'שקיעה' }, { key: 'tzeit', label: 'צאת הכוכבים' },
  { key: 'chatzot', label: 'חצות' }, { key: 'plagHamincha', label: 'פלג המנחה (גר"א)' }, { key: 'plagHaminchaMga', label: 'פלג המנחה (מג"א)' }, { key: 'plagHaminchaBeforeTzet', label: 'פלג המנחה (אור החיים)' },
  { key: 'minchaGedola', label: 'מנחה גדולה' }, { key: 'minchaKetana', label: 'מנחה קטנה' },
];

const PRAYER_TYPES: { key: keyof WeeklySchedule & string; label: string; color: string }[] = [
  { key: 'shacharit', label: 'שחרית', color: 'text-orange-600 bg-orange-50 border-orange-200' },
  { key: 'mincha',    label: 'מנחה',  color: 'text-blue-600 bg-blue-50 border-blue-200' },
  { key: 'maariv',   label: 'ערבית', color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
  { key: 'selichot', label: 'סליחות', color: 'text-amber-700 bg-amber-50 border-amber-200' },
];

const SHABBAT_TYPES: { key: keyof ShabbatSchedule & string; label: string; color: string }[] = [
  { key: 'minchaFriday', label: 'מנחה ע"ש', color: 'text-amber-600 bg-amber-50 border-amber-200' },
  { key: 'shacharit',    label: 'שחרית',     color: 'text-orange-600 bg-orange-50 border-orange-200' },
  { key: 'mincha',       label: 'מנחה',      color: 'text-blue-600 bg-blue-50 border-blue-200' },
  { key: 'maariv',       label: 'ערבית',     color: 'text-indigo-600 bg-indigo-50 border-indigo-200' },
];

const EVENT_CATEGORIES: { key: SynagogueEventCategory; label: string }[] = [
  { key: 'announcement', label: 'הודעה' }, { key: 'alert', label: 'דחוף' },
  { key: 'shiur', label: 'שיעור' }, { key: 'community', label: 'קהילה' },
  { key: 'youth', label: 'נוער' }, { key: 'charity', label: 'צדקה' }, { key: 'holiday', label: 'חגים' },
];

// ─── Slot label helper ────────────────────────────────────────────────────────
function slotLabel(s: PrayerTimeSlot) {
  if (s.anchor) {
    const a = ANCHORS.find(x => x.key === s.anchor)?.label ?? s.anchor;
    if (!s.offsetMin) return a;
    const suffix = s.proportional ? 'ז׳' : '׳';
    return `${a} ${s.offsetMin > 0 ? '+' : ''}${s.offsetMin}${suffix}`;
  }
  return s.time || '—';
}

const SEASON_LABEL = { summer: 'שעון קיץ', winter: 'שעון חורף' } as const;

function daysLabel(days: number[] | undefined, all: typeof ALL_DAYS) {
  if (!days || days.length === all.length) return 'כל הימים';
  return days.map(d => all.find(x => x.num === d)?.label ?? d).join(' ');
}

// ─── Slot edit modal ──────────────────────────────────────────────────────────
/** One side of a slot's timing while it is being edited. */
interface SlotTiming { mode: 'fixed' | 'anchor'; time: string; anchor: ZmanimAnchor; offset: number; proportional: boolean }
const timingToDraft = (t: SeasonTiming): SlotTiming => ({
  mode: t.anchor ? 'anchor' : 'fixed', time: t.time ?? '', anchor: t.anchor ?? 'shkia', offset: t.offsetMin ?? 0, proportional: t.proportional ?? false,
});
const timingToStored = (t: SlotTiming): SeasonTiming => t.mode === 'fixed'
  ? { time: t.time }
  : { time: '', anchor: t.anchor, offsetMin: t.offset, ...(t.proportional ? { proportional: true } : {}) };
const timingOk = (t: SlotTiming) => t.mode === 'anchor' || /^\d{1,2}:\d{2}$/.test(t.time);
function SlotModal({
  open, slot, onSave, onClose, hideWeekdays = false,
}: {
  open: boolean;
  slot: PrayerTimeSlot | null;
  onSave: (s: PrayerTimeSlot) => void;
  onClose: () => void;
  hideWeekdays?: boolean;
}) {
  const dayOptions = hideWeekdays ? [] : WEEKDAYS;
  const [mode, setMode] = useState<'fixed' | 'anchor'>('fixed');
  const [time, setTime] = useState('');
  const [anchor, setAnchor] = useState<ZmanimAnchor>('shkia');
  const [offset, setOffset] = useState(0);
  const [proportional, setProportional] = useState(false);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [notes, setNotes] = useState('');
  const [season, setSeason] = useState<PrayerTimeSlot['season']>(undefined);
  // One entry may hold a summer and a winter timing: the fields edit `side`,
  // the other side waits in `other`.
  const [split, setSplit] = useState(false);
  const [side, setSide] = useState<'summer' | 'winter'>('summer');
  const [other, setOther] = useState<SlotTiming | undefined>(undefined);
  // Sunrise minyan that merges with a nearby one (see PrayerTimeSlot.mergeNearby).
  const [merge, setMerge] = useState<PrayerTimeSlot['mergeNearby']>(undefined);

  useEffect(() => {
    if (!open) return;
    setMerge(slot?.mergeNearby);
    setSeason(slot?.season);
    setSplit(!!slot?.winter);
    setSide('summer');
    setOther(slot?.winter ? timingToDraft(slot.winter) : undefined);
    if (slot) {
      setMode(slot.anchor ? 'anchor' : 'fixed');
      setTime(slot.time || '');
      setAnchor(slot.anchor ?? 'shkia');
      setOffset(slot.offsetMin ?? 0);
      setProportional(slot.proportional ?? false);
      setDays(slot.days ?? [1, 2, 3, 4, 5, 6]);
      setNotes(slot.notes ?? '');
    } else {
      setMode('fixed'); setTime(''); setAnchor('shkia'); setOffset(0);
      setProportional(false); setDays([1, 2, 3, 4, 5, 6]); setNotes('');
    }
  }, [open, slot]);

  const toggleDay = (d: number) =>
    setDays(p => p.includes(d) ? p.filter(x => x !== d) : [...p, d].sort((a, b) => a - b));

  const cur = (): SlotTiming => ({ mode, time, anchor, offset, proportional });
  const load = (t: SlotTiming) => { setMode(t.mode); setTime(t.time); setAnchor(t.anchor); setOffset(t.offset); setProportional(t.proportional); };
  const summerSide = side === 'summer' ? cur() : (other ?? cur());
  const winterSide = side === 'summer' ? (other ?? cur()) : cur();
  const pickSeason = (key: 'all' | 'summer' | 'winter' | 'split') => {
    if (key === 'split') {
      if (split) return;
      setSplit(true); setSide('summer'); setOther(cur()); setSeason(undefined);
      return;
    }
    setSplit(false); setSide('summer'); setOther(undefined); setSeason(key === 'all' ? undefined : key);
  };
  const switchSide = (next: 'summer' | 'winter') => {
    if (next === side) return;
    const now = cur();
    load(other ?? now);
    setOther(now);
    setSide(next);
  };

  const isNetz = (t: SlotTiming) => t.mode === 'anchor' && t.anchor === 'netz';
  const hasNetz = split ? isNetz(summerSide) || isNetz(winterSide) : isNetz(cur());

  const handleSave = () => {
    const s: PrayerTimeSlot = {
      ...timingToStored(summerSide),
      ...(split ? { winter: timingToStored(winterSide) } : {}),
      ...(!hideWeekdays ? { days } : {}),
      ...(!split && season ? { season } : {}),
      ...(notes ? { notes } : {}),
      ...(hasNetz && merge ? { mergeNearby: merge } : {}),
    };
    onSave(s);
    onClose();
  };

  const valid = split ? timingOk(summerSide) && timingOk(winterSide) : timingOk(cur());

  return (
    <Modal open={open} title={slot ? 'עריכת זמן' : 'הוספת זמן'} onClose={onClose} size="md">
      <div className="flex flex-col gap-4">
        {/* Season — one entry holds a summer and a winter time, so a minyan that
            moves with the clock change is entered once. */}
        <div>
          <label className={lbl}>באיזו עונה</label>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden">
            {([
              { key: 'all', label: 'כל השנה', active: !split && !season },
              { key: 'summer', label: 'קיץ בלבד', active: !split && season === 'summer' },
              { key: 'winter', label: 'חורף בלבד', active: !split && season === 'winter' },
              { key: 'split', label: 'שונה בקיץ ובחורף', active: split },
            ] as const).map(({ key, label, active }) => (
              <button key={key} type="button" onClick={() => pickSeason(key)}
                className={`flex-1 py-2 text-sm font-medium transition-colors ${active ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                {label}
              </button>
            ))}
          </div>
          {split && (
            <div className="flex rounded-lg border border-slate-200 overflow-hidden mt-2">
              {(['summer', 'winter'] as const).map(k => (
                <button key={k} type="button" onClick={() => switchSide(k)}
                  className={`flex-1 py-2 text-sm font-medium transition-colors ${side === k ? 'bg-amber-500 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                  {SEASON_LABEL[k]}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Mode toggle */}
        <div className="flex rounded-lg border border-slate-200 overflow-hidden">
          {(['fixed', 'anchor'] as const).map(m => (
            <button key={m} onClick={() => setMode(m)}
              className={`flex-1 py-2 text-sm font-medium transition-colors ${mode === m ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
              {m === 'fixed' ? 'זמן קבוע' : 'יחסי לזמן הלכתי'}
            </button>
          ))}
        </div>

        {mode === 'fixed' ? (
          <div>
            <label className={lbl}>שעה (HH:MM)</label>
            <input value={time} onChange={e => setTime(e.target.value)} placeholder="07:30" className={inp} />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={lbl}>עוגן</label>
                <select value={anchor} onChange={e => setAnchor(e.target.value as ZmanimAnchor)} className={inp}>
                  {ANCHORS.map(a => <option key={a.key} value={a.key}>{a.label}</option>)}
                </select>
              </div>
              <div>
                <label className={lbl}>הפרש (דקות, שלילי = לפני)</label>
                <input type="number" value={offset} onChange={e => setOffset(parseInt(e.target.value) || 0)} className={inp} />
              </div>
            </div>
            {/* Minute type toggle */}
            <div>
              <label className={lbl}>סוג דקות</label>
              <div className="flex rounded-lg border border-slate-200 overflow-hidden">
                {([false, true] as const).map(isProportional => (
                  <button
                    key={String(isProportional)}
                    type="button"
                    onClick={() => setProportional(isProportional)}
                    className={`flex-1 py-2 text-sm font-medium transition-colors ${proportional === isProportional ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}
                  >
                    {isProportional ? 'דקות זמניות' : 'דקות שוות'}
                  </button>
                ))}
              </div>
              {proportional && (
                <p className="text-xs text-slate-400 mt-1">דקה זמנית = שעה זמנית ÷ 60 (משתנה לפי עונה)</p>
              )}
            </div>
          </>
        )}

        {/* A sunrise minyan often coincides with a fixed one a few minutes away. */}
        {hasNetz && (
          <div>
            <label className={lbl}>האם יש איחוד עם מניין סמוך בזמן?</label>
            <div className="flex rounded-lg border border-slate-200 overflow-hidden">
              {([false, true] as const).map(on => (
                <button key={String(on)} type="button"
                  onClick={() => setMerge(on ? (merge ?? { withinMin: 10, keep: 'netz' }) : undefined)}
                  className={`flex-1 py-2 text-sm font-medium transition-colors ${!!merge === on ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                  {on ? 'כן' : 'לא'}
                </button>
              ))}
            </div>
            {merge && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <div>
                  <label className={lbl}>מרווח מקסימלי לאיחוד (דקות)</label>
                  <input type="number" min={1} max={60} value={merge.withinMin}
                    onChange={e => setMerge({ ...merge, withinMin: Math.min(60, Math.max(1, parseInt(e.target.value) || 1)) })}
                    className={inp} />
                </div>
                <div>
                  <label className={lbl}>איזה מניין להציג</label>
                  <select value={merge.keep} onChange={e => setMerge({ ...merge, keep: e.target.value as 'netz' | 'other' })} className={inp}>
                    <option value="netz">מניין הנץ</option>
                    <option value="other">המניין הסמוך</option>
                  </select>
                </div>
              </div>
            )}
            <p className="text-xs text-slate-400 mt-1">מניינים של אותה תפילה שהזמנים שלהם צמודים עד המרווח שנבחר יוצגו כמניין אחד.</p>
          </div>
        )}

        {!hideWeekdays && dayOptions.length > 0 && (
          <div>
            <label className={lbl}>ימים</label>
            <div className="flex gap-2 flex-wrap">
              {dayOptions.map(d => (
                <button key={d.num} onClick={() => toggleDay(d.num)}
                  className={`w-9 h-9 rounded-full text-sm font-bold border transition-colors ${days.includes(d.num) ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-500 hover:border-slate-400'}`}>
                  {d.label}
                </button>
              ))}
              <button onClick={() => setDays(dayOptions.map(d => d.num))}
                className="px-3 h-9 rounded-full text-xs text-slate-500 border border-slate-200 hover:bg-slate-50">כל</button>
              <button onClick={() => setDays([])}
                className="px-3 h-9 rounded-full text-xs text-slate-500 border border-slate-200 hover:bg-slate-50">נקה</button>
            </div>
          </div>
        )}

        <div>
          <label className={lbl}>הערה (אופציונלי)</label>
          <input value={notes} onChange={e => setNotes(e.target.value)} placeholder="למשל: קבלת שבת בקיץ" className={inp} />
        </div>

        <div className="flex gap-3 pt-2">
          <button onClick={handleSave} disabled={!valid}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">
            שמור
          </button>
          <button onClick={onClose} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Prayer section (one prayer type) ────────────────────────────────────────
function PrayerSection({
  label, color, slots, onChange, hideWeekdays = false,
}: {
  label: string; color: string; slots: PrayerTimeSlot[];
  onChange: (s: PrayerTimeSlot[]) => void;
  hideWeekdays?: boolean;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const [editIdx, setEditIdx] = useState<number | null>(null);

  const openAdd = () => { setEditIdx(null); setModalOpen(true); };
  const openEdit = (i: number) => { setEditIdx(i); setModalOpen(true); };
  const handleSave = (s: PrayerTimeSlot) => {
    if (editIdx === null) onChange([...slots, s]);
    else onChange(slots.map((x, i) => (i === editIdx ? s : x)));
  };
  const remove = (i: number) => onChange(slots.filter((_, j) => j !== i));

  return (
    <div className={`rounded-xl border ${color} p-4`}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <span className="font-bold text-sm">{label}</span>
        <button onClick={openAdd} className="flex items-center gap-1 text-xs font-medium opacity-70 hover:opacity-100">
          <Plus size={13} /> הוסף זמן
        </button>
      </div>
      {slots.length === 0 && <p className="text-xs opacity-50 italic">אין זמנים</p>}
      <div className="flex flex-col gap-2">
        {slots.map((s, i) => (
          <div key={i} className="flex items-center justify-between bg-white/70 rounded-lg px-3 py-2">
            <div>
              <span className="text-sm font-semibold">{s.winter ? `${slotLabel(s)} · ${slotLabel(s.winter)}` : slotLabel(s)}</span>
              {!hideWeekdays && s.days && s.days.length < 6 && (
                <span className="text-xs opacity-60 mr-2">{daysLabel(s.days, WEEKDAYS)}</span>
              )}
              {(s.winter || s.season) && (
                <span className="text-xs mr-2 px-1.5 py-0.5 rounded-full border border-current opacity-70">{s.winter ? 'קיץ / חורף' : SEASON_LABEL[s.season!]}</span>
              )}
              {s.notes && <span className="text-xs opacity-60 mr-2">· {s.notes}</span>}
            </div>
            <div className="flex gap-1">
              <button onClick={() => openEdit(i)} className="p-1 rounded hover:bg-black/5 opacity-50 hover:opacity-100"><Pencil size={12} /></button>
              <button onClick={() => remove(i)} className="p-1 rounded hover:bg-red-50 text-red-500 opacity-50 hover:opacity-100"><Trash2 size={12} /></button>
            </div>
          </div>
        ))}
      </div>
      <SlotModal
        open={modalOpen} slot={editIdx !== null ? slots[editIdx] : null}
        onSave={handleSave} onClose={() => setModalOpen(false)}
        hideWeekdays={hideWeekdays}
      />
    </div>
  );
}

// ─── Kollel / midrashia modal ─────────────────────────────────────────────────
const FW_KIND = { kollel: 'כולל', midrashia: 'מדרשיה' } as const;
const FW_AUD = { 'baalei-batim': 'בעלי בתים', avrechim: 'אברכים', all: 'כולם' } as const;
function FrameworkModal({ open, fw, onSave, onClose }: {
  open: boolean; fw: StudyFramework | null;
  onSave: (f: StudyFramework) => void; onClose: () => void;
}) {
  const [kind, setKind] = useState<StudyFramework['kind']>('kollel');
  const [audience, setAudience] = useState<NonNullable<StudyFramework['audience']>>('baalei-batim');
  const [title, setTitle] = useState('');
  const [rabbi, setRabbi] = useState('');
  const [time, setTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [daily, setDaily] = useState(false);
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    if (!open) return;
    setKind(fw?.kind ?? 'kollel'); setAudience(fw?.audience ?? 'baalei-batim');
    setTitle(fw?.title ?? ''); setRabbi(fw?.rabbi ?? '');
    setTime(fw?.time ?? ''); setEndTime(fw?.endTime ?? '');
    setDaily(fw?.days === 'daily'); setDays(Array.isArray(fw?.days) ? fw!.days as number[] : [1, 2, 3, 4, 5]);
    setNotes(fw?.notes ?? '');
  }, [open, fw]);

  const toggleDay = (d: number) =>
    setDays(p => p.includes(d) ? p.filter(x => x !== d) : [...p, d].sort((a, b) => a - b));
  const valid = /^\d{1,2}:\d{2}$/.test(time) && (!endTime || /^\d{1,2}:\d{2}$/.test(endTime));
  const pad = (v: string) => v.split(':').map(x => x.padStart(2, '0')).join(':');

  const handleSave = () => {
    if (!valid) return;
    onSave({
      ...fw, id: fw?.id ?? nanoid(), kind, audience,
      title: title.trim() || FW_KIND[kind], rabbi: rabbi.trim() || undefined,
      time: pad(time), endTime: endTime ? pad(endTime) : undefined,
      days: daily ? 'daily' : days, notes: notes.trim() || undefined,
    });
    onClose();
  };

  const pill = (on: boolean) => `px-3 py-1.5 rounded-full text-sm font-semibold border transition-colors ${on ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-500 hover:border-slate-400'}`;
  return (
    <Modal open={open} title={fw ? 'עריכה' : 'הוספת כולל / מדרשיה'} onClose={onClose} size="md">
      <div className="flex flex-col gap-4">
        <div>
          <label className={lbl}>סוג</label>
          <div className="flex gap-2">
            {(Object.keys(FW_KIND) as (keyof typeof FW_KIND)[]).map(k =>
              <button key={k} onClick={() => setKind(k)} className={pill(kind === k)}>{FW_KIND[k]}</button>)}
          </div>
        </div>
        <div>
          <label className={lbl}>מיועד ל</label>
          <div className="flex gap-2">
            {(Object.keys(FW_AUD) as (keyof typeof FW_AUD)[]).map(a =>
              <button key={a} onClick={() => setAudience(a)} className={pill(audience === a)}>{FW_AUD[a]}</button>)}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={lbl}>שם (לא חובה)</label><input value={title} onChange={e => setTitle(e.target.value)} className={inp} /></div>
          <div><label className={lbl}>רב</label><input value={rabbi} onChange={e => setRabbi(e.target.value)} className={inp} /></div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div><label className={lbl}>שעת התחלה *</label><input value={time} onChange={e => setTime(e.target.value)} placeholder="09:00" className={inp} /></div>
          <div><label className={lbl}>שעת סיום</label><input value={endTime} onChange={e => setEndTime(e.target.value)} placeholder="13:00" className={inp} /></div>
        </div>
        <div>
          <div className="flex items-center gap-3 mb-2">
            <input type="checkbox" id="fwdaily" checked={daily} onChange={e => setDaily(e.target.checked)} className="w-4 h-4 accent-blue-600" />
            <label htmlFor="fwdaily" className={lbl + ' mb-0 cursor-pointer'}>יומי</label>
          </div>
          {!daily && (
            <div className="flex gap-2 flex-wrap">
              {ALL_DAYS.map(d => (
                <button key={d.num} onClick={() => toggleDay(d.num)}
                  className={`w-9 h-9 rounded-full text-sm font-bold border transition-colors ${days.includes(d.num) ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-500 hover:border-slate-400'}`}>
                  {d.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div><label className={lbl}>הערות</label><input value={notes} onChange={e => setNotes(e.target.value)} className={inp} /></div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 rounded-xl text-sm text-slate-500 hover:bg-slate-100">ביטול</button>
          <button onClick={handleSave} disabled={!valid} className="px-4 py-2 rounded-xl text-sm font-semibold bg-[#1B3A6B] text-white disabled:opacity-40">שמור</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Shiur modal ──────────────────────────────────────────────────────────────
// Mirrors SHIUR_TOPICS in the app (src/utils/shiurim.ts) — keep the two lists equal.
const SHIUR_TOPICS = ['גמרא', 'דף יומי', 'הלכה', 'פרשת שבוע', 'מוסר ומחשבה', 'תנ"ך', 'חסידות', 'אמונה', 'אחר'];
function ShiurModal({ open, shiur, onSave, onClose }: {
  open: boolean; shiur: Shiur | null;
  onSave: (s: Shiur) => void; onClose: () => void;
}) {
  const [title, setTitle] = useState('');
  const [rabbi, setRabbi] = useState('');
  const [time, setTime] = useState('');
  const [endTime, setEndTime] = useState('');
  const [daily, setDaily] = useState(false);
  const [days, setDays] = useState<number[]>([]);
  const [desc, setDesc] = useState('');
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState<'men' | 'women' | 'all' | 'baalei-batim'>('all');
  const [season, setSeason] = useState<Shiur['season']>(undefined);
  // One entry may hold a summer and a winter time: time/endTime edit `side`, the other waits in `other`.
  const [split, setSplit] = useState(false);
  const [side, setSide] = useState<'summer' | 'winter'>('summer');
  const [other, setOther] = useState<{ time: string; endTime: string } | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    setSeason(shiur?.season);
    setSplit(!!shiur?.winter);
    setSide('summer');
    setOther(shiur?.winter ? { time: shiur.winter.time ?? '', endTime: shiur.winter.endTime ?? '' } : undefined);
    setTopic(shiur?.topic ?? '');
    setAudience(shiur?.audience ?? 'all');
    if (shiur) {
      setTitle(shiur.title); setRabbi(shiur.rabbi); setTime(shiur.time); setEndTime(shiur.endTime ?? '');
      setDaily(shiur.days === 'daily');
      setDays(Array.isArray(shiur.days) ? shiur.days : []);
      setDesc(shiur.description ?? '');
    } else {
      setTitle(''); setRabbi(''); setTime(''); setEndTime(''); setDaily(false); setDays([]); setDesc('');
    }
  }, [open, shiur]);

  const toggleDay = (d: number) =>
    setDays(p => p.includes(d) ? p.filter(x => x !== d) : [...p, d].sort((a, b) => a - b));

  const cur = { time, endTime };
  const summerSide = side === 'summer' ? cur : (other ?? cur);
  const winterSide = side === 'summer' ? (other ?? cur) : cur;
  const pickSeason = (key: 'all' | 'summer' | 'winter' | 'split') => {
    if (key === 'split') {
      if (split) return;
      setSplit(true); setSide('summer'); setOther(cur); setSeason(undefined);
      return;
    }
    setSplit(false); setSide('summer'); setOther(undefined); setSeason(key === 'all' ? undefined : key);
  };
  const switchSide = (next: 'summer' | 'winter') => {
    if (next === side) return;
    const now = cur;
    const o = other ?? now;
    setTime(o.time); setEndTime(o.endTime);
    setOther(now);
    setSide(next);
  };
  const timeOk = (t: string) => /^\d{1,2}:\d{2}$/.test(t.trim());

  const handleSave = () => {
    if (split) {
      if (!timeOk(summerSide.time) || !timeOk(winterSide.time)) { window.alert('יש להזין שעה (למשל 20:00) גם לקיץ וגם לחורף.'); return; }
    } else if (!time.trim() && !shiur?.anchor &&
        !window.confirm('בלי זמן, השיעור לא יוצג ברשימת השיעורים היומית שמוצגת לציבור, כי היא תלויה בזמן. הוא יוצג רק בדף בית הכנסת.\n\nלשמור בלי זמן?')) return;
    // Spread first: a shiur may carry fields this form has no input for (anchor,
    // offsetMin, lastPushAt) and rebuilding it from scratch would drop them.
    onSave({ ...shiur, id: shiur?.id ?? nanoid(), title, rabbi, time: summerSide.time, endTime: summerSide.endTime || undefined,
      winter: split ? { time: winterSide.time, endTime: winterSide.endTime || undefined } : undefined,
      season: split ? undefined : season, days: daily ? 'daily' : days, description: desc || undefined, topic: topic || undefined, audience });
    onClose();
  };

  return (
    <Modal open={open} title={shiur ? 'עריכת שיעור' : 'הוספת שיעור'} onClose={onClose} size="md">
      <div className="flex flex-col gap-4">
        <div>
          <label className={lbl}>כותרת *</label>
          <input value={title} onChange={e => setTitle(e.target.value)} className={inp} />
        </div>
        {/* Season — one entry holds a summer and a winter time, so a minyan that
            moves with the clock change is entered once. */}
        <div>
          <label className={lbl}>באיזו עונה</label>
          <div className="flex rounded-lg border border-slate-200 overflow-hidden">
            {([
              { key: 'all', label: 'כל השנה', active: !split && !season },
              { key: 'summer', label: 'קיץ בלבד', active: !split && season === 'summer' },
              { key: 'winter', label: 'חורף בלבד', active: !split && season === 'winter' },
              ...(shiur?.anchor ? [] : [{ key: 'split', label: 'שונה בקיץ ובחורף', active: split }]),
            ] as { key: 'all' | 'summer' | 'winter' | 'split'; label: string; active: boolean }[]).map(({ key, label, active }) => (
              <button key={key} type="button" onClick={() => pickSeason(key)}
                className={`flex-1 py-2 text-sm font-medium transition-colors ${active ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                {label}
              </button>
            ))}
          </div>
          {split && (
            <div className="flex rounded-lg border border-slate-200 overflow-hidden mt-2">
              {(['summer', 'winter'] as const).map(k => (
                <button key={k} type="button" onClick={() => switchSide(k)}
                  className={`flex-1 py-2 text-sm font-medium transition-colors ${side === k ? 'bg-amber-500 text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
                  {SEASON_LABEL[k]}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={lbl}>שם הרב</label>
            <input value={rabbi} onChange={e => setRabbi(e.target.value)} className={inp} />
          </div>
          <div>
            <label className={lbl}>שעה{split ? ` — ${SEASON_LABEL[side]}` : ''}</label>
            <div className="flex items-center gap-2">
              <input value={time} onChange={e => setTime(e.target.value)} placeholder="20:00" className={inp} />
              <span className="text-slate-400">–</span>
              <input value={endTime} onChange={e => setEndTime(e.target.value)} placeholder="סיום" className={inp} />
            </div>
          </div>
        </div>
        <div>
          <div className="flex items-center gap-3 mb-2">
            <input type="checkbox" id="daily" checked={daily} onChange={e => setDaily(e.target.checked)} className="w-4 h-4 accent-blue-600" />
            <label htmlFor="daily" className={lbl + ' mb-0 cursor-pointer'}>יומי</label>
          </div>
          {!daily && (
            <div className="flex gap-2 flex-wrap">
              {ALL_DAYS.map(d => (
                <button key={d.num} onClick={() => toggleDay(d.num)}
                  className={`w-9 h-9 rounded-full text-sm font-bold border transition-colors ${days.includes(d.num) ? 'bg-[#1B3A6B] text-white border-[#1B3A6B]' : 'border-slate-200 text-slate-500 hover:border-slate-400'}`}>
                  {d.label}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={lbl}>נושא</label>
            <select value={topic} onChange={e => setTopic(e.target.value)} className={inp}>
              <option value="">(לפי הכותרת)</option>
              {SHIUR_TOPICS.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div>
            <label className={lbl}>קהל יעד</label>
            <select value={audience} onChange={e => setAudience(e.target.value as 'men' | 'women' | 'all' | 'baalei-batim')} className={inp}>
              <option value="all">כולם</option>
              <option value="men">גברים</option>
              <option value="women">נשים</option>
              <option value="baalei-batim">בעלי בתים</option>
            </select>
          </div>
        </div>
        <div>
          <label className={lbl}>תיאור (אופציונלי)</label>
          <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={2} className={`${inp} resize-none`} />
        </div>
        <div className="flex gap-3 pt-2">
          <button onClick={handleSave} disabled={!title.trim()}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">
            שמור
          </button>
          <button onClick={onClose} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Announcement modal ───────────────────────────────────────────────────────
function AnnouncementModal({ open, item, onSave, onClose }: {
  open: boolean; item: SynagogueAnnouncement | null;
  onSave: (a: SynagogueAnnouncement, submitForApproval: boolean) => void; onClose: () => void;
}) {
  const [submitForApproval, setSubmitForApproval] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [category, setCategory] = useState<SynagogueEventCategory>('announcement');
  const [startDate, setStartDate] = useState('');
  const [location, setLocation] = useState('');
  const [isAlert, setIsAlert] = useState(false);

  useEffect(() => {
    if (!open) return;
    setSubmitForApproval(false);
    if (item) {
      setTitle(item.title); setDesc(item.description); setCategory(item.category);
      setStartDate(item.startDate ? item.startDate.slice(0, 16) : '');
      setLocation(item.location ?? ''); setIsAlert(item.isAlert);
    } else {
      setTitle(''); setDesc(''); setCategory('announcement'); setStartDate(''); setLocation(''); setIsAlert(false);
    }
  }, [open, item]);

  const handleSave = () => {
    onSave({ id: item?.id ?? nanoid(), title, description: desc, category, startDate, location: location || undefined, isAlert, createdAt: item?.createdAt ?? new Date().toISOString() }, submitForApproval);
    onClose();
  };

  return (
    <Modal open={open} title={item ? 'עריכת אירוע' : 'אירוע חדש'} onClose={onClose} size="md">
      <div className="flex flex-col gap-4">
        <div>
          <label className={lbl}>כותרת *</label>
          <input value={title} onChange={e => setTitle(e.target.value)} className={inp} />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={lbl}>קטגוריה</label>
            <select value={category} onChange={e => setCategory(e.target.value as SynagogueEventCategory)} className={inp}>
              {EVENT_CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
          </div>
          <div>
            <label className={lbl}>תאריך ושעה</label>
            <input type="datetime-local" value={startDate} onChange={e => setStartDate(e.target.value)} className={inp} />
          </div>
        </div>
        <div>
          <label className={lbl}>מיקום (אופציונלי)</label>
          <input value={location} onChange={e => setLocation(e.target.value)} className={inp} />
        </div>
        <div>
          <label className={lbl}>תיאור</label>
          <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={3} className={`${inp} resize-none`} />
        </div>
        <div className="flex items-center gap-3">
          <input type="checkbox" id="isAlert" checked={isAlert} onChange={e => setIsAlert(e.target.checked)} className="w-4 h-4 accent-red-600" />
          <label htmlFor="isAlert" className="text-sm text-slate-600 cursor-pointer">סמן כהודעה דחופה</label>
        </div>
        <div className="flex items-start gap-3 border-t border-slate-100 pt-3">
          <input type="checkbox" id="submitForApproval" checked={submitForApproval} onChange={e => setSubmitForApproval(e.target.checked)} className="w-4 h-4 mt-0.5 accent-blue-600" />
          <label htmlFor="submitForApproval" className="text-sm text-slate-600 cursor-pointer">
            הגש לפרסום קהילתי
            <span className="block text-xs text-slate-400">
              {submitForApproval ? 'האירוע יופיע בדף בית הכנסת וישלח לאישור מנהל האירועים או מנהל העיר לפרסום בפיד הקהילתי' : 'האירוע יופיע רק בדף בית הכנסת'}
            </span>
          </label>
        </div>
        <div className="flex gap-3 pt-2">
          <button onClick={handleSave} disabled={!title.trim()}
            className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50">
            שמור
          </button>
          <button onClick={onClose} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">ביטול</button>
        </div>
      </div>
    </Modal>
  );
}

// ─── Map picker ───────────────────────────────────────────────────────────────
const PIN_ICON = L.divIcon({
  className: '',
  html: `<div style="width:22px;height:22px;background:#1B3A6B;border:3px solid white;border-radius:50%;box-shadow:0 2px 8px rgba(0,0,0,0.4)"></div>`,
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

export function MapClickHandler({ onPick }: { onPick: (lat: number, lng: number) => void }) {
  useMapEvents({ click: e => onPick(e.latlng.lat, e.latlng.lng) });
  return null;
}

export function MapPicker({ lat, lng, onPick }: { lat: number | null; lng: number | null; onPick: (lat: number, lng: number) => void }) {
  const center: [number, number] = (lat && lng) ? [lat, lng] : [31.7683, 35.2137];
  return (
    <MapContainer center={center} zoom={(lat && lng) ? 16 : 11} className="w-full h-full rounded-xl" zoomControl>
      <MapTiles defaultSatellite />
      <MapClickHandler onPick={onPick} />
      {lat !== null && lng !== null && <Marker position={[lat, lng]} icon={PIN_ICON} />}
    </MapContainer>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
type Tab = 'info' | 'weekday' | 'shabbat' | 'zmanim' | 'shiurim' | 'announcements' | 'community' | 'translations' | 'history';

export default function SynagogueDetailPage() {
  const { id, cityId } = useParams<{ id: string; cityId: string }>();
  const navigate = useNavigate();

  const { setMarkers, setSelectedId } = useMapSync();
  const { appUser } = useAuth();
  const roles = appUser?.roles ?? (appUser?.role ? [appUser.role] : []);
  // Correcting the app's translations is for the dev team and super admins only.
  const canEditTranslations = roles.includes('super_admin') || roles.includes('dev');
  const [syn, setSyn] = useState<Synagogue | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>('info');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const { list: nusachList, options: nusachOptions } = useNusachList();
  // Nusachim this user proposed for this shul that the team has not ruled on yet.
  const [pendingNusach, setPendingNusach] = useState<string[]>([]);
  const [addingNusach, setAddingNusach] = useState(false);
  const [newNusachLabel, setNewNusachLabel] = useState('');
  const [neighborhoods, setNeighborhoods] = useState<string[]>([]);
  const [cityName, setCityName] = useState('');
  const [cityCoords, setCityCoords] = useState<{ lat?: number; lon?: number }>({});
  const [cityTimezone, setCityTimezone] = useState('Asia/Jerusalem');
  // The city's own method, shown as what "follow the city" means; the shul's own
  // choice is `synZmanim` (null = follow the city).
  const [cityZmanim, setCityZmanim] = useState<ZmanimSettings>(PRESET_RAV_OVADIA);
  const [synZmanim, setSynZmanim] = useState<ZmanimSettings | null>(null);
  const [addingNeighborhood, setAddingNeighborhood] = useState(false);
  const canAddHood = useCanAddNeighborhood(cityId!);
  const [newNeighborhoodText, setNewNeighborhoodText] = useState('');
  // Areas — a regional council's settlements, or a plain city's own one (in
  // which case the field below stays hidden — the "golden rule").
  const [areas, setAreas] = useState<Area[]>([]);

  const [mapModalOpen, setMapModalOpen] = useState(false);
  const [pendingPick, setPendingPick] = useState<{ lat: number; lng: number } | null>(null);

  // Info form state
  const [info, setInfo] = useState({
    name: '', nusach: [] as string[], neighborhood: '', areaId: '',
    addressHe: '', rabbi: '', rabbiPhone: '',
    gabbaim: [] as { name: string; phone: string }[], notes: '',
    latitude: '', longitude: '',
  });

  // Pictures: ordered, [0] = primary (imageUrl), the rest go to images[]
  const [images, setImages] = useState<string[]>([]);
  const [imageCrop, setImageCrop] = useState<MoodCrop | undefined>(undefined);
  const imageTracker = useImageTracker();
  // Leaving the page with unsaved uploads: don't strand them in Storage.
  useEffect(() => () => imageTracker.discard(), [imageTracker]);

  // Prayer schedules
  const [weekly, setWeekly] = useState<WeeklySchedule>({ shacharit: [], mincha: [], maariv: [], selichot: [] });
  const [weeklyNotes, setWeeklyNotes] = useState('');
  const [exceptions, setExceptions] = useState<ScheduleException[]>([]);
  const [shabbat, setShabbatSchedule] = useState<ShabbatSchedule>({});
  const [shabbatNotes, setShabbatNotes] = useState('');

  // Shiurim
  const [shiurim, setShiurim] = useState<Shiur[]>([]);
  const [frameworks, setFrameworks] = useState<StudyFramework[]>([]);
  const [fwModal, setFwModal] = useState(false);
  const [editFw, setEditFw] = useState<StudyFramework | null>(null);
  const [shiurModal, setShiurModal] = useState(false);
  const [editShiur, setEditShiur] = useState<Shiur | null>(null);

  // Announcements
  const [announcements, setAnnouncements] = useState<SynagogueAnnouncement[]>([]);
  const [annModal, setAnnModal] = useState(false);
  const [editAnn, setEditAnn] = useState<SynagogueAnnouncement | null>(null);
  // Announcement ids the gabbai flagged for city-wide approval; submitted on save.
  const [approvalQueue, setApprovalQueue] = useState<string[]>([]);
  const [annView, setAnnView] = useState<'upcoming' | 'archive'>('upcoming');

  useEffect(() => {
    if (!cityId) return;
    getDoc(doc(db, 'cities', cityId)).then(snap => {
      const data = snap.data();
      const hoods = data?.neighborhoods as string[] | undefined;
      if (hoods?.length) setNeighborhoods(hoods);
      setCityName((data?.name as string) ?? '');
      setCityCoords({ lat: data?.latitude as number | undefined, lon: data?.longitude as number | undefined });
      setCityTimezone((data?.timezone as string) || 'Asia/Jerusalem');
      setCityZmanim(withPresetDefaults((data?.zmanimSettings as ZmanimSettings | undefined) ?? PRESET_RAV_OVADIA));
    });
    getDocs(query(collection(db, 'areas'), where('cityId', '==', cityId))).then(snap => {
      setAreas(snap.docs.map(d => ({ id: d.id, ...d.data() }) as Area).sort((a, b) => a.name.localeCompare(b.name, 'he')));
    });
  }, [cityId]);

  useEffect(() => {
    if (!id || !appUser?.uid) return;
    getDocs(query(collection(db, 'nusachSuggestions'),
      where('synagogueId', '==', id), where('submittedBy', '==', appUser.uid), where('status', '==', 'pending')))
      .then(snap => setPendingNusach(snap.docs.map(d => d.data().label as string)))
      .catch(() => { /* not critical: only the "waiting" chips */ });
  }, [id, appUser?.uid]);

  /** The list is shared and kept by the קהילה team: a nusach already on it is
   *  simply selected; anything else goes to the team as a suggestion. */
  const handleAddNusach = async () => {
    const typed = newNusachLabel.trim();
    if (!typed || !id || !cityId || !appUser) return;
    const existing = matchNusach(typed, nusachList);
    if (existing) {
      setInfo(p => ({ ...p, nusach: [...new Set([...(p.nusach ?? []), existing])] }));
      setNewNusachLabel('');
      setAddingNusach(false);
      appAlert(`"${existing}" כבר ברשימה, וסומן עבור בית הכנסת.`, { title: 'הנוסח קיים' });
      return;
    }
    try {
      await suggestNusach({
        label: typed, synagogueId: id, synagogueName: info.name, cityId,
        submittedBy: appUser.uid, submittedByName: appUser.displayName || appUser.email || '',
      });
      setPendingNusach(p => [...p, typed]);
      setNewNusachLabel('');
      setAddingNusach(false);
      appAlert(`"${typed}" נשלח לצוות קהילה לאישור. אחרי האישור הוא יתווסף לרשימה ויסומן עבור בית הכנסת.`, { title: 'ההצעה נשלחה' });
    } catch (e) {
      appError(e, 'שגיאה בשליחת ההצעה');
    }
  };

  const handleAddNeighborhood = async () => {
    const trimmed = newNeighborhoodText.trim();
    if (!trimmed || !cityId || neighborhoods.includes(trimmed)) return;
    try {
      await updateDoc(doc(db, 'cities', cityId), { neighborhoods: arrayUnion(trimmed) });
      const updated = [...neighborhoods, trimmed].sort((a, b) => a.localeCompare(b, 'he'));
      setNeighborhoods(updated);
      setInfo(p => ({ ...p, neighborhood: trimmed }));
      setNewNeighborhoodText('');
      setAddingNeighborhood(false);
    } catch (e: any) {
      appError(e, 'שגיאה בהוספת שכונה');
    }
  };

  const toArr = (v: unknown): string[] =>
    Array.isArray(v) ? v : (typeof v === 'string' && v ? [v] : []);

  const nusachDisplay = (keys: unknown) =>
    toArr(keys).map(k => nusachOptions.find(o => o.key === k)?.label ?? k).join(' / ');

  const toggleNusach = (key: string) =>
    setInfo(p => ({
      ...p,
      nusach: (p.nusach ?? []).includes(key)
        ? (p.nusach ?? []).filter(k => k !== key)
        : [...(p.nusach ?? []), key],
    }));

  useEffect(() => {
    if (!id) return;
    getDoc(doc(db, 'synagogues', id)).then(snap => {
      if (!snap.exists()) { navigate(`/cities/${cityId}/synagogues`); return; }
      const data = { id: snap.id, ...snap.data() } as Synagogue;
      setSyn(data);
      // Show this synagogue's marker on the city map
      if (data.latitude && data.longitude) {
        setMarkers([{ id: data.id, lat: data.latitude, lng: data.longitude, label: data.name, type: 'synagogue' }]);
        setSelectedId(data.id);
      }
      setInfo({
        name: data.name, nusach: toArr(data.nusach), neighborhood: data.neighborhood ?? '',
        areaId: data.areaId ?? '',
        addressHe: data.address?.he ?? '', rabbi: data.rabbi ?? '',
        rabbiPhone: data.rabbiPhone ?? '',
        gabbaim: data.gabbaim?.length
          ? data.gabbaim.map(g => ({ name: g.name, phone: g.phone ?? '' }))
          : (data.gabbaiName ? [{ name: data.gabbaiName, phone: data.gabbaiPhone ?? '' }] : []),
        notes: data.notes ?? '',
        latitude: String(data.latitude ?? ''), longitude: String(data.longitude ?? ''),
      });
      imageTracker.reset();
      setImages([...(data.imageUrl ? [data.imageUrl] : []), ...(data.images ?? []).filter(u => u !== data.imageUrl)]);
      setImageCrop(data.imageCrop);
      const ws = data.weeklySchedule ?? { shacharit: [], mincha: [], maariv: [] };
      setWeekly({ shacharit: ws.shacharit ?? [], mincha: ws.mincha ?? [], maariv: ws.maariv ?? [], selichot: ws.selichot ?? [] });
      setWeeklyNotes(ws.notes ?? '');
      setExceptions(data.scheduleExceptions ?? []);
      const ss = data.shabbatSchedule ?? {};
      setShabbatSchedule({ minchaFriday: ss.minchaFriday ?? [], shacharit: ss.shacharit ?? [], mincha: ss.mincha ?? [], maariv: ss.maariv ?? [] });
      setShabbatNotes(ss.notes ?? '');
      setShiurim(data.shiurim ?? []);
      setFrameworks(data.studyFrameworks ?? []);
      setAnnouncements(data.synagogueEvents ?? []);
      setSynZmanim(data.zmanimSettings ? withPresetDefaults(data.zmanimSettings) : null);
      setLoading(false);
    });
  }, [id]);

  const flash = () => { setSaved(true); setTimeout(() => setSaved(false), 2000); };

  const saveInfo = async () => {
    if (!id || !info.name.trim()) return;
    setSaving(true);
    try {
      const firstGabbai = info.gabbaim[0];
      await updateDoc(doc(db, 'synagogues', id), {
        name: info.name, nusach: info.nusach, neighborhood: info.neighborhood,
        areaId: info.areaId,
        address: { he: info.addressHe },
        rabbi: info.rabbi, rabbiPhone: info.rabbiPhone,
        gabbaim: info.gabbaim,
        gabbaiName: firstGabbai?.name ?? '',
        gabbaiPhone: firstGabbai?.phone ?? '',
        notes: info.notes,
        latitude: parseFloat(info.latitude) || null,
        longitude: parseFloat(info.longitude) || null,
        imageUrl: images[0] ?? '',
        images: images.slice(1),
        imageCrop: cropToStore(imageCrop, images[0]) ?? deleteField(),
        updatedAt: serverTimestamp(),
      });
      imageTracker.commit(images);
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const saveZmanim = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), {
        // null = follow the city. JSON round-trip drops rules switched off
        // (`undefined`), which Firestore refuses.
        zmanimSettings: synZmanim ? JSON.parse(JSON.stringify(synZmanim)) : null,
        updatedAt: serverTimestamp(),
      });
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const saveWeekly = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), {
        weeklySchedule: { ...weekly, notes: weeklyNotes },
        scheduleExceptions: exceptions,
        updatedAt: serverTimestamp(),
      });
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const saveShabbat = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), {
        shabbatSchedule: { ...shabbat, notes: shabbatNotes },
        updatedAt: serverTimestamp(),
      });
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  // Shiurim and events are staged locally like the prayer tabs — nothing is
  // written until the gabbai presses "שמור שינויים".
  const saveShiurim = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), { shiurim, studyFrameworks: frameworks, updatedAt: serverTimestamp() });
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const saveAnnouncements = async () => {
    if (!id) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'synagogues', id), { synagogueEvents: announcements, updatedAt: serverTimestamp() });
      // Events flagged "send for city approval" are submitted only now, on save.
      const toSubmit = announcements.filter(a => approvalQueue.includes(a.id));
      if (toSubmit.length && cityId) {
        for (const a of toSubmit) {
          // Same payload the app's gabbai screen submits; event_manager / city admin approve it in the Events page.
          await addDoc(collection(db, 'pending_events'), {
            status: 'pending', submittedAt: serverTimestamp(),
            cityId, synagogueId: id, synagogueName: syn?.name ?? '',
            submittedBy: appUser?.uid ?? '', submittedByName: appUser?.displayName ?? '',
            title: a.title, description: a.description, category: a.category, startDate: a.startDate,
            ...(a.location ? { location: a.location } : {}),
            organizer: syn?.name ?? '', isAlert: a.isAlert, audience: 'all',
          });
        }
        setApprovalQueue([]);
        appAlert('האירועים נשמרו ונשלחו לאישור מנהל האירועים או מנהל העיר לפרסום קהילתי.');
      }
      flash();
    } catch (e: any) {
      appError(e, 'שגיאה בשמירה');
    } finally {
      setSaving(false);
    }
  };

  const handleShiurSave = (s: Shiur) => {
    setShiurim(editShiur ? shiurim.map(x => (x.id === s.id ? s : x)) : [...shiurim, s]);
  };
  const deleteShiur = (id: string) => setShiurim(shiurim.filter(x => x.id !== id));

  const handleAnnSave = (a: SynagogueAnnouncement, submitForApproval = false) => {
    setAnnouncements(editAnn ? announcements.map(x => (x.id === a.id ? a : x)) : [...announcements, a]);
    setApprovalQueue(q => submitForApproval ? [...q.filter(x => x !== a.id), a.id] : q.filter(x => x !== a.id));
  };
  const deleteAnn = (id: string) => {
    setAnnouncements(announcements.filter(x => x.id !== id));
    setApprovalQueue(q => q.filter(x => x !== id));
  };

  if (loading) return <div className="flex items-center justify-center h-64 text-slate-400">טוען...</div>;

  const TABS: { key: Tab; label: string }[] = [
    { key: 'info',          label: 'פרטים' },
    { key: 'weekday',       label: 'תפילות שבועיות' },
    { key: 'shabbat',       label: 'שבת' },
    { key: 'zmanim',        label: 'שיטת זמנים' },
    { key: 'shiurim',       label: `שיעורים (${shiurim.length})` },
    { key: 'announcements', label: `אירועים (${announcements.length})` },
    ...(syn?.communityEnabled ? [{ key: 'community' as const, label: 'קהילה' }] : []),
    ...(canEditTranslations ? [{ key: 'translations' as const, label: 'תרגומים' }] : []),
    ...(id && (canEditTranslations || roles.includes('city_admin')) ? [{ key: 'history' as const, label: 'היסטוריה' }] : []),
  ];

  // The locality whose official street list applies to whatever's in the
  // form right now — the area picked in the form, else the tenant's one
  // isDefault area (a plain city still has exactly one, its own).
  const infoAreaCbsCode = (areas.find(a => a.id === info.areaId) ?? areas.find(a => a.isDefault))?.cbsCode;

  return (
    <div className="p-4 sm:p-6 lg:p-8" dir="rtl">
      <DetailHeader title={syn?.name ?? ''} subtitle={`${syn?.neighborhood ?? ''} · ${nusachDisplay(syn?.nusach ?? [])}`}
        saved={saved} onBack={() => navigate(`/cities/${cityId}/synagogues`)} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />

      {/* ── Basic info ─────────────────────────────────────────────────────────── */}
      {tab === 'info' && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6 max-w-2xl">
          <div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                {/* Name */}
                <InfoField label="שם *" colSpan>
                  <input value={info.name} onChange={e => setInfo(p => ({ ...p, name: e.target.value }))} className={inp} />
                </InfoField>

                {/* Nusach */}
                <InfoField label="נוסח">
                  <MultiSelectDropdown
                    options={nusachOptions}
                    value={info.nusach ?? []}
                    onToggle={toggleNusach}
                    placeholder="בחרו נוסח"
                    onAddNew={() => { setAddingNusach(true); setNewNusachLabel(''); }}
                    addLabel="נוסח שלא ברשימה"
                  />
                  {pendingNusach.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {pendingNusach.map(n => (
                        <span key={n} title="נשלח לצוות קהילה, ממתין לאישור"
                          className="px-3 py-1 text-xs rounded-full border border-dashed border-amber-300 bg-amber-50 text-amber-700">
                          {n} · ממתין לאישור
                        </span>
                      ))}
                    </div>
                  )}
                  {addingNusach && (
                    <div className="flex gap-1.5 items-center mt-1.5">
                      <input autoFocus value={newNusachLabel} onChange={e => setNewNusachLabel(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddNusach(); if (e.key === 'Escape') setAddingNusach(false); }}
                        placeholder="שם הנוסח" className={`${inp} flex-1`} />
                      <button type="button" onClick={handleAddNusach}
                        className="px-3 py-1.5 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold whitespace-nowrap">שליחה לאישור</button>
                      <button type="button" onClick={() => setAddingNusach(false)}
                        className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-500">ביטול</button>
                    </div>
                  )}
                  {addingNusach && (
                    <p className="text-[11px] text-slate-400 mt-1">רשימת הנוסחים משותפת לכל הרשויות. נוסח חדש נבדק על ידי צוות קהילה לפני שהוא נכנס לרשימה ולסינון באפליקציה.</p>
                  )}
                </InfoField>

                {/* Neighborhood */}
                <div>
                  <label className={lbl}>שכונה</label>
                  <select
                    value={info.neighborhood}
                    onChange={e => setInfo(p => ({ ...p, neighborhood: e.target.value }))}
                    className={inp}
                  >
                    <option value="">— בחר שכונה —</option>
                    {info.neighborhood && !neighborhoods.includes(info.neighborhood) && (
                      <option value={info.neighborhood}>{info.neighborhood}</option>
                    )}
                    {neighborhoods.map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                  {canAddHood && !addingNeighborhood && (
                    <button
                      type="button"
                      onClick={() => { setAddingNeighborhood(true); setNewNeighborhoodText(''); }}
                      className="mt-1.5 flex items-center gap-1 text-xs text-slate-400 hover:text-slate-600 transition-colors"
                    >
                      <Plus size={11} /> הוסף שכונה
                    </button>
                  )}
                  {canAddHood && addingNeighborhood && (
                    <div className="flex gap-1.5 items-center mt-1.5">
                      <input
                        autoFocus
                        value={newNeighborhoodText}
                        onChange={e => setNewNeighborhoodText(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') handleAddNeighborhood(); if (e.key === 'Escape') setAddingNeighborhood(false); }}
                        placeholder="שם שכונה חדשה"
                        className={`${inp} flex-1`}
                      />
                      <button type="button" onClick={handleAddNeighborhood}
                        className="px-3 py-1.5 bg-[#1B3A6B] text-white rounded-lg text-xs font-semibold">הוסף</button>
                      <button type="button" onClick={() => setAddingNeighborhood(false)}
                        className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs text-slate-500">ביטול</button>
                    </div>
                  )}
                </div>

                {/* Area — hidden for a plain single-area city, the "golden rule" */}
                {areas.length > 1 && (
                  <div>
                    <label className={lbl}>יישוב</label>
                    <select
                      value={info.areaId}
                      onChange={e => setInfo(p => ({ ...p, areaId: e.target.value }))}
                      className={inp}
                    >
                      <option value="">— בחר יישוב —</option>
                      {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select>
                  </div>
                )}

                {/* Address */}
                <InfoField label="כתובת" colSpan>
                  <AddressGeocodeField
                    value={info.addressHe}
                    onChange={v => setInfo(p => ({ ...p, addressHe: v }))}
                    onPick={r => setInfo(p => ({ ...p, latitude: String(r.latitude), longitude: String(r.longitude) }))}
                    cityName={cityName}
                    cityLat={cityCoords.lat}
                    cityLon={cityCoords.lon}
                    cbsCode={infoAreaCbsCode}
                    inputClassName={inp}
                  />
                </InfoField>

                {/* Location — lat + lng on same row + map toggle */}
                <div className="sm:col-span-2">
                  <label className={lbl}>מיקום</label>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <input
                        value={info.latitude} onChange={e => setInfo(p => ({ ...p, latitude: e.target.value }))}
                        type="number" step="any" placeholder="קו רוחב" className={inp}
                      />
                    </div>
                    <div className="flex-1">
                      <input
                        value={info.longitude} onChange={e => setInfo(p => ({ ...p, longitude: e.target.value }))}
                        type="number" step="any" placeholder="קו אורך" className={inp}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const lat = parseFloat(info.latitude);
                        const lng = parseFloat(info.longitude);
                        setPendingPick((lat && lng) ? { lat, lng } : null);
                        setMapModalOpen(true);
                      }}
                      className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 text-slate-600 hover:bg-slate-50 transition-colors flex-shrink-0"
                    >
                      <MapPin size={13} />
                      בחר במפה
                    </button>
                  </div>
                </div>

                {/* Rabbi — name + phone on same row */}
                <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <InfoField label="שם הרב">
                    <input value={info.rabbi} onChange={e => setInfo(p => ({ ...p, rabbi: e.target.value }))} className={inp} />
                  </InfoField>
                  <InfoField label="טלפון הרב">
                    <input value={info.rabbiPhone} onChange={e => setInfo(p => ({ ...p, rabbiPhone: e.target.value }))} type="tel" className={inp} />
                  </InfoField>
                </div>

                {/* Gabbaim list */}
                <div className="sm:col-span-2">
                  {/* Column headers — same layout as the grid below */}
                  <div className="grid gap-2 mb-1.5" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
                    <label className={lbl}>שם גבאי</label>
                    <label className={lbl}>טלפון גבאי</label>
                    <div />
                  </div>
                  {info.gabbaim.map((g, i) => (
                    <div key={i} className="grid gap-2 mb-2 items-center" style={{ gridTemplateColumns: '1fr 1fr auto' }}>
                      <input
                        value={g.name}
                        onChange={e => setInfo(p => ({ ...p, gabbaim: p.gabbaim.map((x, j) => j === i ? { ...x, name: e.target.value } : x) }))}
                        className={inp}
                      />
                      <input
                        value={g.phone}
                        onChange={e => setInfo(p => ({ ...p, gabbaim: p.gabbaim.map((x, j) => j === i ? { ...x, phone: e.target.value } : x) }))}
                        type="tel"
                        className={inp}
                      />
                      <button
                        type="button"
                        onClick={() => setInfo(p => ({ ...p, gabbaim: p.gabbaim.filter((_, j) => j !== i) }))}
                        className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => setInfo(p => ({ ...p, gabbaim: [...p.gabbaim, { name: '', phone: '' }] }))}
                    className="flex items-center gap-1.5 text-xs border border-dashed border-slate-300 text-slate-500 px-3 py-1.5 rounded-lg hover:bg-slate-50 transition-colors mt-1"
                  >
                    <Plus size={12} /> הוסף גבאי
                  </button>
                </div>

                {/* Pictures */}
                <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                  <ImageUploadField
                    dir={id ? `synagogues/${id}/gallery` : ''}
                    images={images}
                    onChange={setImages}
                    crop={{ value: imageCrop, onChange: setImageCrop }}
                    tracker={imageTracker}
                  />
                  <p className="text-[11px] text-slate-400 mt-2">השינויים בתמונות נשמרים בלחיצה על "שמור שינויים".</p>
                </div>

                {/* Notes */}
                <InfoField label="הערות" colSpan>
                  <textarea value={info.notes} onChange={e => setInfo(p => ({ ...p, notes: e.target.value }))} rows={3} className={`${inp} resize-none`} />
                </InfoField>

              </div>
              <SaveBar onSave={saveInfo} saving={saving} />
          </div>

          {/* Map modal */}
          <Modal open={mapModalOpen} title="בחר מיקום על המפה" onClose={() => setMapModalOpen(false)} size="xl">
            <div style={{ height: 480 }}>
              <MapPicker
                lat={pendingPick?.lat ?? null}
                lng={pendingPick?.lng ?? null}
                onPick={(lat, lng) => setPendingPick({ lat, lng })}
              />
            </div>
            {pendingPick && (
              <p className="text-xs text-slate-400 mt-2 text-center">
                {pendingPick.lat.toFixed(6)}, {pendingPick.lng.toFixed(6)}
              </p>
            )}
            <div className="flex gap-3 pt-4">
              <button
                onClick={() => {
                  if (pendingPick) {
                    setInfo(p => ({
                      ...p,
                      latitude: pendingPick.lat.toFixed(6),
                      longitude: pendingPick.lng.toFixed(6),
                    }));
                  }
                  setMapModalOpen(false);
                }}
                disabled={!pendingPick}
                className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-40"
              >
                אישור
              </button>
              <button
                onClick={() => setMapModalOpen(false)}
                className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50"
              >
                ביטול
              </button>
            </div>
          </Modal>
        </div>
      )}

      {/* Hidden rather than unmounted, so what was typed survives a tab switch. */}
      {id && cityId && (
        <div hidden={tab !== 'info'}>
          <SynagogueHallSection key={id} cityId={cityId} synagogueId={id} name={info.name} neighborhood={info.neighborhood} />
        </div>
      )}

      {/* ── Zmanim method ──────────────────────────────────────────────────────── */}
      {tab === 'zmanim' && (() => {
        const cityLabel = ZMANIM_PRESETS.find(p => p.key === cityZmanim.presetKey)?.label ?? 'שיטת העיר';
        const options = [
          { custom: false, title: 'לפי העיר', sub: cityLabel },
          { custom: true,  title: 'שיטה משלנו', sub: 'בחירה והתאמה של שיטה לבית הכנסת' },
        ];
        return (
          <div className="max-w-6xl flex flex-col gap-4">
            <p className="text-sm text-slate-500 leading-relaxed">
              השיטה שלפיה נמדדים זמני תפילה שמוגדרים לפי שקיעה, צאת הכוכבים וכד' ("חצי שעה לפני שקיעה").
              משפיעה רק על בית הכנסת הזה — שעות קבועות והמסך האישי של כל תושב אינם משתנים.
            </p>
            <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
              {options.map(o => {
                const on = !!synZmanim === o.custom;
                return (
                  <button key={o.title} type="button"
                    onClick={() => setSynZmanim(o.custom ? (synZmanim ?? cityZmanim) : null)}
                    className="w-full flex items-center gap-3 px-5 py-3.5 text-right">
                    <span className={`h-4 w-4 rounded-full border-2 flex items-center justify-center ${on ? 'border-[#1B3A6B]' : 'border-slate-300'}`}>
                      {on && <span className="h-2 w-2 rounded-full bg-[#1B3A6B]" />}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-slate-800">{o.title}</span>
                      <span className="block text-xs text-slate-500">{o.sub}</span>
                    </span>
                  </button>
                );
              })}
            </div>
            {synZmanim && (
              <ZmanimMethodEditor
                value={synZmanim}
                onChange={setSynZmanim}
                point={cityCoords.lat != null && cityCoords.lon != null
                  ? { latitude: cityCoords.lat, longitude: cityCoords.lon, timezone: cityTimezone }
                  : null}
              />
            )}
            <SaveBar onSave={saveZmanim} saving={saving} />
          </div>
        );
      })()}

      {/* ── Weekday prayers ────────────────────────────────────────────────────── */}
      {tab === 'weekday' && (
        <div className="max-w-2xl flex flex-col gap-4">
          {PRAYER_TYPES.map(pt => (
            <PrayerSection
              key={pt.key} label={pt.label} color={pt.color}
              slots={(weekly as any)[pt.key] ?? []}
              onChange={s => setWeekly(p => ({ ...p, [pt.key]: s }))}
            />
          ))}
          <ScheduleExceptionsEditor value={exceptions} onChange={setExceptions} weekly={weekly} slotLabel={slotLabel} />
          <div>
            <label className={lbl}>הערות כלליות</label>
            <textarea value={weeklyNotes} onChange={e => setWeeklyNotes(e.target.value)} rows={2} className={`${inp} resize-none`} placeholder="למשל: בחגים — לפי לוח שנה" />
          </div>
          <SaveBar onSave={saveWeekly} saving={saving} />
        </div>
      )}

      {/* ── Shabbat ────────────────────────────────────────────────────────────── */}
      {tab === 'shabbat' && (
        <div className="max-w-2xl flex flex-col gap-4">
          {SHABBAT_TYPES.map(pt => (
            <PrayerSection
              key={pt.key} label={pt.label} color={pt.color}
              slots={(shabbat as any)[pt.key] ?? []}
              onChange={s => setShabbatSchedule(p => ({ ...p, [pt.key]: s }))}
              hideWeekdays
            />
          ))}
          <div>
            <label className={lbl}>הערות שבת</label>
            <textarea value={shabbatNotes} onChange={e => setShabbatNotes(e.target.value)} rows={2} className={`${inp} resize-none`} />
          </div>
          <SaveBar onSave={saveShabbat} saving={saving} />
        </div>
      )}

      {/* ── Shiurim ────────────────────────────────────────────────────────────── */}
      {tab === 'shiurim' && (
        <div className="max-w-2xl">
          <div className="flex justify-end mb-4">
            <button onClick={() => { setEditShiur(null); setShiurModal(true); }}
              className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
              <Plus size={15} /> הוסף שיעור
            </button>
          </div>
          {shiurim.length === 0 && <p className="text-slate-400 text-sm">אין שיעורים</p>}
          <div className="flex flex-col gap-3">
            {shiurim.map(s => (
              <div key={s.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 flex items-start justify-between">
                <div>
                  <div className="font-semibold text-slate-800">נושא: {s.title}</div>
                  <div className="text-sm text-slate-500 mt-0.5">
                    {s.rabbi && <span className="ml-3">מוסר השיעור: {s.rabbi}</span>}
                    <span className="ml-3">⏰ {s.endTime ? `${s.time}–${s.endTime}` : s.time}</span>
                    {s.season && <span className="ml-3">{SEASON_LABEL[s.season]}</span>}
                    <span>{s.days === 'daily' ? 'יומי' : daysLabel(s.days, ALL_DAYS)}</span>
                  </div>
                  {s.description && <p className="text-xs text-slate-400 mt-1">הערות: {s.description}</p>}
                  {!s.anchor && !/^\d{1,2}:\d{2}$/.test(s.time ?? '') && (
                    <p className="text-xs text-amber-600 font-medium mt-1">⚠ חסר זמן — בלי זמן השיעור לא יוצג ברשימת השיעורים היומית של הציבור</p>
                  )}
                  {!s.rabbi?.trim() && <p className="text-xs text-amber-600 font-medium mt-1">⚠ חסר שם מוסר השיעור</p>}
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button onClick={() => { setEditShiur(s); setShiurModal(true); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
                  <button onClick={() => deleteShiur(s.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <ShiurModal open={shiurModal} shiur={editShiur} onSave={handleShiurSave} onClose={() => setShiurModal(false)} />

          <div className="flex items-center justify-between mt-8 mb-3">
            <h3 className="font-bold text-slate-700">כוללים ומדרשיות</h3>
            <button onClick={() => { setEditFw(null); setFwModal(true); }}
              className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
              <Plus size={15} /> הוסף כולל / מדרשיה
            </button>
          </div>
          {frameworks.length === 0 && <p className="text-slate-400 text-sm">אין כוללים</p>}
          <div className="flex flex-col gap-3">
            {frameworks.map(f => (
              <div key={f.id} className="bg-white rounded-xl border border-slate-100 shadow-sm p-4 flex items-start justify-between">
                <div>
                  <div className="font-semibold text-slate-800">{f.title} <span className="text-xs font-normal text-slate-400">· {FW_KIND[f.kind]}{f.audience ? ` · ל${FW_AUD[f.audience]}` : ''}</span></div>
                  <div className="text-sm text-slate-500 mt-0.5">
                    {f.rabbi && <span className="ml-3">{f.rabbi}</span>}
                    <span className="ml-3">⏰ {f.endTime ? `${f.time}–${f.endTime}` : f.time}</span>
                    <span>{f.days === 'daily' ? 'יומי' : daysLabel(f.days, ALL_DAYS)}</span>
                  </div>
                  {f.notes && <p className="text-xs text-slate-400 mt-1">{f.notes}</p>}
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button onClick={() => { setEditFw(f); setFwModal(true); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
                  <button onClick={() => setFrameworks(frameworks.filter(x => x.id !== f.id))} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <FrameworkModal open={fwModal} fw={editFw}
            onSave={f => setFrameworks(editFw ? frameworks.map(x => (x.id === f.id ? f : x)) : [...frameworks, f])}
            onClose={() => setFwModal(false)} />
          <SaveBar onSave={saveShiurim} saving={saving} />
        </div>
      )}

      {/* ── Announcements ──────────────────────────────────────────────────────── */}
      {tab === 'community' && syn?.communityEnabled && id && <CommunityManager synagogueId={id} />}
      {tab === 'translations' && canEditTranslations && id && <TranslationsEditor collectionName="synagogues" docId={id} />}
      {tab === 'history' && id && cityId && <ChangeHistory cityId={cityId} docId={id} />}

      {tab === 'announcements' && (() => {
        // Announcements without a startDate can't be judged past, so they stay "upcoming".
        const now = new Date();
        const upcomingAnn = announcements.filter(a => !a.startDate || new Date(a.startDate) >= now);
        const archiveAnn  = announcements.filter(a => a.startDate && new Date(a.startDate) < now);
        const visibleAnn  = annView === 'upcoming' ? upcomingAnn : archiveAnn;

        return (
        <div className="max-w-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit">
              {([['upcoming', 'פעילות', upcomingAnn.length], ['archive', 'ארכיון', archiveAnn.length]] as const).map(([v, label, count]) => (
                <button key={v} onClick={() => setAnnView(v)}
                  className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${annView === v ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>
                  {label} <span className="text-xs text-slate-400">({count})</span>
                </button>
              ))}
            </div>
            <button onClick={() => { setEditAnn(null); setAnnModal(true); }}
              className="flex items-center gap-2 px-4 py-2 bg-[#1B3A6B] text-white rounded-xl text-sm font-semibold hover:bg-[#15306a]">
              <Plus size={15} /> אירוע חדש
            </button>
          </div>
          {visibleAnn.length === 0 && (
            <p className="text-slate-400 text-sm">{annView === 'upcoming' ? 'אין אירועים פעילים' : 'אין אירועים בארכיון'}</p>
          )}
          <div className="flex flex-col gap-3">
            {[...visibleAnn].sort((a, b) => b.startDate.localeCompare(a.startDate)).map(a => (
              <div key={a.id} className={`bg-white rounded-xl border shadow-sm p-4 flex items-start justify-between ${a.isAlert ? 'border-red-200' : 'border-slate-100'}`}>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-800">{a.title}</span>
                    {a.isAlert && <span className="text-xs bg-red-100 text-red-600 px-2 py-0.5 rounded-full">דחוף</span>}
                    <span className="text-xs text-slate-400">{EVENT_CATEGORIES.find(c => c.key === a.category)?.label}</span>
                  </div>
                  {a.startDate && <div className="text-xs text-slate-400 mt-0.5">{new Date(a.startDate).toLocaleString('he-IL')}</div>}
                  {a.location && <div className="text-xs text-slate-400">{a.location}</div>}
                  <p className="text-sm text-slate-600 mt-1 line-clamp-2">{a.description}</p>
                </div>
                <div className="flex gap-1 flex-shrink-0">
                  <button onClick={() => { setEditAnn(a); setAnnModal(true); }} className="p-1.5 rounded-lg hover:bg-blue-50 text-slate-400 hover:text-blue-600"><Pencil size={14} /></button>
                  <button onClick={() => deleteAnn(a.id)} className="p-1.5 rounded-lg hover:bg-red-50 text-slate-400 hover:text-red-500"><Trash2 size={14} /></button>
                </div>
              </div>
            ))}
          </div>
          <AnnouncementModal open={annModal} item={editAnn} onSave={handleAnnSave} onClose={() => setAnnModal(false)} />
          <SaveBar onSave={saveAnnouncements} saving={saving} />
        </div>
        );
      })()}

      {tab === 'info' && syn && (
        <SynagogueLinksCard id={syn.id} name={syn.name} kehilinkSlug={syn.kehilinkSlug}
          canEditSlug={canEditTranslations}
          onSlugSaved={(kehilinkSlug) => setSyn((p) => (p ? { ...p, kehilinkSlug } : p))} />
      )}
      {tab === 'info' && syn && canEditTranslations && (
        <CommunityAccessCard id={syn.id} enabled={!!syn.communityEnabled}
          onSaved={(communityEnabled) => setSyn((p) => (p ? { ...p, communityEnabled } : p))} />
      )}
    </div>
  );
}

// ─── Shared helpers ───────────────────────────────────────────────────────────
const inp = 'w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400 bg-white';
const lbl = 'block text-xs font-semibold text-slate-600 mb-1.5';

function InfoField({ label, children, colSpan }: { label: string; children: React.ReactNode; colSpan?: boolean }) {
  return <div className={colSpan ? 'sm:col-span-2' : ''}><label className={lbl}>{label}</label>{children}</div>;
}
