import type { MikvehAudience } from '../types';
import { AUDIENCES, AUDIENCE_LABELS } from '../utils/mikveh';

/** Which of women / men / utensils a mikveh serves — any combination, at least one. */
export default function MikvehAudiencePicker({ value, onChange }: { value: MikvehAudience[]; onChange: (v: MikvehAudience[]) => void }) {
  return (
    <div className="flex flex-wrap gap-4 py-1.5">
      {AUDIENCES.map(a => (
        <label key={a} className="flex items-center gap-1.5 text-sm cursor-pointer">
          <input type="checkbox" checked={value.includes(a)}
            onChange={e => {
              const next = e.target.checked ? [...value, a] : value.filter(x => x !== a);
              if (next.length) onChange(AUDIENCES.filter(x => next.includes(x)));
            }} />
          {AUDIENCE_LABELS[a]}
        </label>
      ))}
    </div>
  );
}
