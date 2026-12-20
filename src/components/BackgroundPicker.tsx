import { useEffect, useRef, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { IMAGE_ACCEPT } from '../utils/uploadImage';
import { type Background, type Display, type DisplayData, type Holiday, BACKGROUND_LABELS, HOLIDAY_LABELS } from '../utils/displays';

type Tone = 'light' | 'dark';

/** Small stand-ins for the backgrounds the screen draws itself. */
const DRAWN: Partial<Record<Background, CSSProperties>> = {
  glow: { backgroundImage: 'radial-gradient(ellipse at 50% 0%, #2b4a7a, #0b1a33 75%)' },
  plain: { backgroundColor: '#0b1a33' },
  stripes: { backgroundImage: 'repeating-linear-gradient(135deg, #1d355c 0 3px, #0b1a33 3px 12px)' },
  stars: { backgroundColor: '#0b1a33', backgroundImage: 'radial-gradient(#9bb0d4 1px, transparent 1.5px)', backgroundSize: '12px 12px' },
  arches: { backgroundColor: '#0b1a33', backgroundImage: 'radial-gradient(circle at 50% 100%, transparent 7px, #2b4a7a 8px 10px, transparent 11px)', backgroundSize: '20px 14px' },
};

/** Each picture comes in two tones; `own` is the tone of the file without a suffix. */
const PICTURES: { key: Background; tone: Tone; own: Tone; label: string }[] = [
  { key: 'stone', tone: 'dark', own: 'dark', label: 'אבן ירושלמית' },
  { key: 'stone', tone: 'light', own: 'dark', label: 'אבן בהירה' },
  { key: 'velvet', tone: 'dark', own: 'dark', label: 'פרוכת קטיפה' },
  { key: 'velvet', tone: 'light', own: 'dark', label: 'קטיפה בהירה' },
  { key: 'parchment', tone: 'light', own: 'light', label: 'קלף ועלי זית' },
  { key: 'parchment', tone: 'dark', own: 'light', label: 'קלף כהה' },
];

/** The picture a display is showing now, if it shows one of the built-in ones. */
function current(display: Display) {
  const all = PICTURES.filter((p) => p.key === display.background);
  return all.find((p) => p.tone === display.theme) ?? all.find((p) => p.tone === p.own);
}

const file = (screen: string, p: (typeof PICTURES)[number], tall: boolean) =>
  new URL(`backgrounds/${p.key}${p.tone === p.own ? '' : `-${p.tone}`}${tall ? '-portrait' : ''}.jpeg`, screen).toString();

export function backgroundName(display: Display) {
  return display.imageUrl ? 'תמונה שלי' : current(display)?.label ?? BACKGROUND_LABELS[display.background];
}

export function backgroundStyle(display: Display, screen: string): CSSProperties {
  if (display.imageUrl) return { backgroundImage: `url(${display.imageUrl})` };
  const picture = current(display);
  return picture ? { backgroundImage: `url(${file(screen, picture, display.orientation === 'portrait')})` } : DRAWN[display.background] ?? {};
}

const tile = (chosen: boolean) => `block w-full rounded-xl border-2 p-1 text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-[#1B3A6B] focus-within:ring-2 focus-within:ring-[#1B3A6B]/40 ${chosen ? 'border-[#1B3A6B] bg-blue-50' : 'border-transparent hover:border-slate-300'}`;

export default function BackgroundPicker({ display, screen, uploading, onSave, onUpload, onClose }: {
  display: Display; screen: string; uploading: boolean;
  onSave: (patch: Partial<DisplayData>) => void; onUpload: (file: File | undefined) => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (!dialog.current?.open) dialog.current?.showModal(); }, []);

  const tall = display.orientation === 'portrait';
  const shape = tall ? 'aspect-[9/16]' : 'aspect-video';
  const grid = `grid gap-2 ${tall ? 'grid-cols-3 sm:grid-cols-5' : 'grid-cols-2 sm:grid-cols-4'}`;
  const now = display.imageUrl ? undefined : current(display);
  const holidays = display.holidays ?? [];
  const all = Object.keys(HOLIDAY_LABELS) as Holiday[];
  const tone: Tone = display.theme === 'light' ? 'light' : 'dark';
  const pick = (patch: Partial<DisplayData>) => { onSave({ ...patch, imageUrl: '' }); onClose(); };

  return (
    <dialog ref={dialog} aria-label="בחירת רקע" onClose={onClose} onClick={(e) => { if (e.target === dialog.current) onClose(); }}
      className="m-auto w-[min(60rem,94vw)] max-h-[90vh] rounded-2xl p-0 shadow-2xl backdrop:bg-slate-900/60">
      <div className="p-5 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-800">בחירת רקע</h2>
          <button type="button" aria-label="סגירה" onClick={onClose} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button>
        </div>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">תמונות</h3>
          <div className={grid}>
            {PICTURES.map((p) => (
              <button key={p.label} type="button" aria-pressed={p === now} className={tile(p === now)} onClick={() => pick({ background: p.key, theme: p.tone })}>
                <img src={file(screen, p, tall)} alt="" loading="lazy" className={`${shape} w-full rounded-lg object-cover`} />
                <span className="block py-1 text-sm font-semibold text-slate-700">{p === now && '✓ '}{p.label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">דוגמאות פשוטות</h3>
          <div className={grid}>
            {(Object.keys(DRAWN) as Background[]).map((k) => {
              const chosen = !display.imageUrl && display.background === k;
              return (
                <button key={k} type="button" aria-pressed={chosen} className={tile(chosen)} onClick={() => pick({ background: k })}>
                  <span className={`block ${shape} w-full rounded-lg`} style={DRAWN[k]} />
                  <span className="block py-1 text-sm font-semibold text-slate-700">{chosen && '✓ '}{BACKGROUND_LABELS[k]}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-semibold text-slate-700">תמונה משלכם</h3>
          <div className="flex flex-wrap items-center gap-3">
            {display.imageUrl && <img src={display.imageUrl} alt="הרקע שהועלה" className="h-20 rounded-lg border-2 border-[#1B3A6B]" />}
            <label className="cursor-pointer rounded-lg border border-slate-200 px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50">
              {uploading ? 'מעלה...' : display.imageUrl ? 'החלפת התמונה' : 'העלאת תמונה'}
              <input type="file" accept={IMAGE_ACCEPT} className="sr-only" disabled={uploading}
                onChange={(e) => { onUpload(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {display.imageUrl && (
              <label className="flex items-center gap-2 text-xs text-slate-500">
                עמעום
                <input key={display.dim} type="range" min={0} max={90} step={5} defaultValue={display.dim}
                  onPointerUp={(e) => onSave({ dim: Number(e.currentTarget.value) })}
                  onKeyUp={(e) => onSave({ dim: Number(e.currentTarget.value) })} />
              </label>
            )}
          </div>
        </section>

        <section className="space-y-2 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-700">חגים ומועדים</h3>
            <button type="button" className="text-sm font-semibold text-[#1B3A6B] hover:underline"
              onClick={() => onSave({ holidays: holidays.length === all.length ? [] : all })}>
              {holidays.length === all.length ? 'ביטול הכול' : 'בחירת הכול'}
            </button>
          </div>
          <p className="text-xs text-slate-500">במועדים שתסמנו, הרקע יתחלף לבד ותוצג ברכה, ואחריו יחזור הרקע הרגיל.</p>
          <div className={grid}>
            {all.map((k) => {
              const on = holidays.includes(k);
              return (
                <label key={k} className={tile(on)}>
                  <img src={new URL(`backgrounds/holidays/${k}-${tone}${tall ? '-portrait' : ''}.jpeg`, screen).toString()} alt="" loading="lazy" className={`${shape} w-full rounded-lg object-cover`} />
                  <span className="flex items-center justify-center gap-1.5 py-1 text-sm font-semibold text-slate-700">
                    <input type="checkbox" checked={on} onChange={(e) => onSave({ holidays: e.target.checked ? [...holidays, k] : holidays.filter((h) => h !== k) })} />
                    {HOLIDAY_LABELS[k]}
                  </span>
                </label>
              );
            })}
          </div>
        </section>
      </div>
    </dialog>
  );
}
