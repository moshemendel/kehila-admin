import type { MikvehFeature } from '../types';
import { FEATURES, FEATURE_LABELS } from '../utils/mikveh';

/** The amenity tags of a mikveh — any combination, or none. */
export default function MikvehFeaturePicker({ value, onChange }: { value: MikvehFeature[]; onChange: (v: MikvehFeature[]) => void }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2 py-1.5">
      {FEATURES.map(f => (
        <label key={f} className="flex items-center gap-1.5 text-sm cursor-pointer">
          <input type="checkbox" checked={value.includes(f)}
            onChange={e => onChange(FEATURES.filter(x => (x === f ? e.target.checked : value.includes(x))))} />
          {FEATURE_LABELS[f]}
        </label>
      ))}
    </div>
  );
}
