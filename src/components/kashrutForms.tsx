/** Chips and the certificate form used on the kashrut pages. */
import type { KosherCertificate, KosherLevel } from '../types';
import ImageUploadField from './ImageUploadField';
import type { ImageTracker } from '../utils/useImageTracker';
import { CATEGORY_LABELS, FOOD_TYPES } from '../utils/businessCategories';
import { KOSHER_LEVELS } from '../utils/kashrut';
import { inp } from './formStyles';

/** Multi-choice pill buttons. */
export function Chips<K extends string>({ options, value, onChange }: {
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

export const categoryChips = (keys: string[]) => keys.map(key => ({ key, label: CATEGORY_LABELS[key] ?? key }));

export type CertDraft = Omit<KosherCertificate, 'id'>;

export const EMPTY_CERT: CertDraft = {
  issuedBy: '', kosherLevel: [], validFrom: '', validUntil: '', isActive: true, notes: '', imageUrl: '',
};


// ─── CertForm component ───────────────────────────────────────────────────────

export function CertForm({ draft, onChange, onSave, onCancel, isNew, imageDir, tracker }: {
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
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2">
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
        <label className="block text-xs font-semibold text-slate-600 mb-2">סוג כשרות: בשרי / חלבי / פרווה</label>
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
