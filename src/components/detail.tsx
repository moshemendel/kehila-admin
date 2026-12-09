/**
 * The shared shell of a per-object page (synagogue, mikveh, business,
 * kashrut): back + title, tabs, white cards, and a save bar per tab. Each tab
 * saves only its own fields.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Save } from 'lucide-react';
import { inp, lbl } from './formStyles';
import { appConfirm } from '../utils/dialogs';
import { useUnloadWarning } from '../utils/useRecord';

export function Field({ label, children, colSpan }: { label: string; children: ReactNode; colSpan?: boolean }) {
  return <div className={colSpan ? 'sm:col-span-2' : ''}><label className={lbl}>{label}</label>{children}</div>;
}

export function DetailHeader({ title, subtitle, saved, onBack, children }: {
  title: string; subtitle?: string; saved: boolean; onBack: () => void; children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 mb-6">
      <button onClick={onBack} title="חזרה לרשימה"
        className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors">
        <ArrowRight size={18} />
      </button>
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-slate-800">{title}</h1>
        {subtitle && <p className="text-slate-400 text-sm">{subtitle}</p>}
      </div>
      <div className="mr-auto flex items-center gap-2">
        {saved && <span className="text-xs bg-green-100 text-green-700 px-3 py-1 rounded-full font-medium">נשמר ✓</span>}
        {children}
      </div>
    </div>
  );
}

export function Tabs<K extends string>({ tabs, value, onChange }: {
  tabs: { key: K; label: string; dirty?: boolean }[]; value: K; onChange: (key: K) => void;
}) {
  return (
    <div className="flex gap-1 bg-slate-100 rounded-xl p-1 w-fit mb-6 flex-wrap">
      {tabs.map(t => (
        <button key={t.key} type="button" onClick={() => onChange(t.key)}
          className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${value === t.key ? 'bg-white shadow-sm text-slate-800' : 'text-slate-500 hover:text-slate-700'}`}>
          {t.label}
          {t.dirty && <span title="יש שינויים שלא נשמרו" className="inline-block h-1.5 w-1.5 rounded-full bg-amber-500 mr-1.5 align-middle" />}
        </button>
      ))}
    </div>
  );
}

/** The open tab lives in the URL, so a refresh or a shared link keeps it. */
export function useTabParam<K extends string>(tabs: { key: K }[], fallback?: K): [K, (key: K) => void] {
  const [params, setParams] = useSearchParams();
  const value = tabs.find(t => t.key === params.get('tab'))?.key ?? fallback ?? tabs[0]?.key;
  const set = (key: K) => setParams({ tab: key }, { replace: true });
  return [value, set];
}

export function Card({ children }: { children: ReactNode }) {
  return <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-6">{children}</div>;
}

export function SaveBar({ onSave, saving, disabled }: { onSave: () => void; saving: boolean; disabled?: boolean }) {
  return (
    <div className="pt-4 border-t border-slate-100 mt-2">
      <button type="button" onClick={onSave} disabled={saving || disabled}
        className="flex items-center gap-2 px-6 py-2.5 bg-[#1B3A6B] text-white rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50 transition-colors">
        <Save size={15} />
        {saving ? 'שומר...' : 'שמור שינויים'}
      </button>
    </div>
  );
}

/** "Saved ✓" for two seconds, and the busy flag around a save. */
export function useSaver(onError: (e: unknown) => void) {
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 2000);
    return () => clearTimeout(t);
  }, [saved]);
  const run = useCallback(async (write: () => Promise<void>) => {
    setSaving(true);
    try { await write(); setSaved(true); }
    catch (e) { onError(e); }
    finally { setSaving(false); }
  }, [onError]);
  return { saving, saved, run };
}

/** Back to the list, asking first when a tab still has unsaved changes. */
export function useLeave(dirty: boolean, to: string) {
  const navigate = useNavigate();
  useUnloadWarning(dirty);
  return async () => {
    if (dirty && !(await appConfirm({ title: 'יציאה בלי לשמור', message: 'יש שינויים שלא נשמרו. לצאת בכל זאת?', confirmLabel: 'צא בלי לשמור', danger: true }))) return;
    navigate(to);
  };
}

export { inp, lbl };
