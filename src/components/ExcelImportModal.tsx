import { useState, useRef } from 'react';
import { FileSpreadsheet, AlertCircle, AlertTriangle, CheckCircle2, Download } from 'lucide-react';
import { arrayUnion, doc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import Modal from './Modal';
import { useCanAddNeighborhood } from '../utils/useCanAddNeighborhood';
import { parseExcelFile, downloadTemplate } from '../utils/excel';

export interface ImportField {
  key: string;
  label: string;
  required?: boolean;
  transform?: (val: string) => unknown;
  /** Known values: the template gets a drop-down that accepts nothing else. */
  options?: string[];
}

interface Props<T> {
  open: boolean;
  onClose: () => void;
  title: string;
  fields: ImportField[];
  onImport: (rows: Partial<T>[]) => Promise<void>;
  templateFilename: string;
  /**
   * The city's neighbourhood list, for imports with a `neighborhood` field.
   * Names not on it are flagged in the preview (a typo would otherwise become
   * a second neighbourhood unnoticed). When the user may edit the city they are
   * added to the list on import, to be renamed or merged in the city settings.
   */
  neighborhoods?: { cityId: string; known: string[] };
  /** Page-specific notes on the file, shown in the preview (e.g. values that will be dropped). */
  warnings?: (rows: Record<string, string>[]) => string[];
}

export default function ExcelImportModal<T>({ open, onClose, title, fields, onImport, templateFilename, neighborhoods, warnings }: Props<T>) {
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapped, setMapped] = useState<Partial<T>[]>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [step, setStep] = useState<'upload' | 'preview' | 'done'>('upload');
  const [saving, setSaving] = useState(false);
  const canAddHoods = useCanAddNeighborhood(neighborhoods?.cityId ?? '');
  const inputRef = useRef<HTMLInputElement>(null);

  const reset = () => { setRows([]); setMapped([]); setErrors([]); setStep('upload'); };
  const handleClose = () => { reset(); onClose(); };

  const handleFile = async (file: File) => {
    try {
      const data = await parseExcelFile(file);
      setRows(data);

      const errs: string[] = [];
      const result: Partial<T>[] = data.map((row, i) => {
        const obj: Record<string, unknown> = {};
        fields.forEach(f => {
          const val = row[f.label]?.trim() ?? '';
          if (f.required && !val) errs.push(`שורה ${i + 2}: שדה "${f.label}" חסר`);
          obj[f.key] = f.transform ? f.transform(val) : val || undefined;
        });
        return obj as Partial<T>;
      });

      setErrors(errs);
      setMapped(result);
      setStep('preview');
    } catch (err) {
      console.error('Excel import failed', err);
      const detail = err instanceof Error ? err.message : String(err);
      setErrors([`שגיאה בקריאת הקובץ: ${detail}`]);
      setStep('preview');
    }
  };

  // Unknown neighbourhood name → how many rows use it.
  const unknownHoods = (() => {
    if (!neighborhoods) return [] as [string, number][];
    const known = new Set(neighborhoods.known);
    const counts = new Map<string, number>();
    mapped.forEach(r => {
      const n = ((r as Record<string, unknown>).neighborhood as string | undefined)?.trim();
      if (n && !known.has(n)) counts.set(n, (counts.get(n) ?? 0) + 1);
    });
    return [...counts.entries()];
  })();

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await onImport(mapped);
      if (neighborhoods && unknownHoods.length && canAddHoods) {
        await updateDoc(doc(db, 'cities', neighborhoods.cityId), {
          neighborhoods: arrayUnion(...unknownHoods.map(([n]) => n)),
        });
      }
      setStep('done');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} title={title} onClose={handleClose} size="xl">
      {step === 'upload' && (
        <div className="flex flex-col gap-5">
          <button
            onClick={() => downloadTemplate(fields.map(f => ({ key: f.key, label: f.label })), templateFilename,
              Object.fromEntries(fields.filter(f => f.options?.length).map(f => [f.label, f.options!])))}
            className="flex items-center gap-2 text-sm text-blue-600 hover:text-blue-800 font-medium"
          >
            <Download size={15} />
            הורד תבנית Excel
          </button>

          <div
            className="border-2 border-dashed border-slate-200 rounded-xl p-12 flex flex-col items-center gap-3 cursor-pointer hover:border-blue-400 hover:bg-blue-50/40 transition-colors"
            onClick={() => inputRef.current?.click()}
            onDragOver={e => e.preventDefault()}
            onDrop={e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) handleFile(f); }}
          >
            <FileSpreadsheet size={40} className="text-slate-300" />
            <div className="text-slate-500 text-sm font-medium">גרור קובץ Excel לכאן, או לחץ לבחירה</div>
            <div className="text-slate-400 text-xs">.xlsx, .xls</div>
          </div>
          <input ref={inputRef} type="file" accept=".xlsx,.xls" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />

          <div className="bg-slate-50 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-600 mb-2">עמודות נדרשות:</div>
            <div className="flex flex-wrap gap-2">
              {fields.map(f => (
                <span key={f.key} className={`text-xs px-2 py-1 rounded-full ${f.required ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-500'}`}>
                  {f.label}{f.required ? ' *' : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {step === 'preview' && (
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-medium text-slate-700">{rows.length} שורות נמצאו בקובץ</div>
            <button onClick={reset} className="text-xs text-blue-600 hover:underline">← החלף קובץ</button>
          </div>

          {errors.length > 0 && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex flex-col gap-1">
              <div className="flex items-center gap-2 text-red-700 font-semibold text-sm mb-1">
                <AlertCircle size={15} /> {errors.length} שגיאות
              </div>
              {errors.slice(0, 5).map((e, i) => <div key={i} className="text-xs text-red-600">{e}</div>)}
              {errors.length > 5 && <div className="text-xs text-red-400">...ועוד {errors.length - 5}</div>}
            </div>
          )}

          {warnings?.(rows).map((w, i) => (
            <div key={i} className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-2 text-xs text-amber-800">
              <AlertTriangle size={15} className="shrink-0 mt-0.5" /> <span>{w}</span>
            </div>
          ))}

          {unknownHoods.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex flex-col gap-1">
              <div className="flex items-center gap-2 text-amber-800 font-semibold text-sm mb-1">
                <AlertTriangle size={15} /> {unknownHoods.length} שכונות שאינן ברשימת השכונות של העיר
              </div>
              <div className="text-xs text-amber-700">
                {unknownHoods.map(([n, c]) => `${n} (${c})`).join(' · ')}
              </div>
              <div className="text-xs text-amber-600 mt-1">
                אם זו טעות הקלדה, תקנו בקובץ והעלו שוב. {canAddHoods
                  ? 'אחרת הן יתווספו לרשימה, ואפשר לשנות את שמן או לאחד אותן בהגדרות העיר.'
                  : 'אחרת הרשומות יישמרו עם השם הזה, והוספה לרשימת השכונות נעשית על ידי מנהל העיר.'}
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-72">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                <tr>
                  {fields.map(f => <th key={f.key} className="text-right px-3 py-2 font-semibold text-slate-600">{f.label}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 10).map((row, i) => (
                  <tr key={i} className="border-b border-slate-100">
                    {fields.map(f => <td key={f.key} className="px-3 py-2 text-slate-700 max-w-32 truncate">{row[f.label] || '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length > 10 && <div className="text-center text-xs text-slate-400 py-2">...ועוד {rows.length - 10} שורות</div>}
          </div>

          <div className="flex gap-3 pt-2">
            <button
              onClick={handleConfirm}
              disabled={saving || (errors.length > 0 && mapped.length === 0)}
              className="flex-1 bg-[#1B3A6B] text-white py-2.5 rounded-xl font-semibold text-sm hover:bg-[#15306a] disabled:opacity-50 transition-colors"
            >
              {saving ? 'שומר...' : `ייבוא ${mapped.length} רשומות`}
            </button>
            <button onClick={handleClose} className="px-5 py-2.5 border border-slate-200 rounded-xl text-sm hover:bg-slate-50">
              ביטול
            </button>
          </div>
        </div>
      )}

      {step === 'done' && (
        <div className="flex flex-col items-center gap-4 py-8">
          <CheckCircle2 size={48} className="text-green-500" />
          <div className="text-lg font-bold text-slate-800">הייבוא הושלם!</div>
          <div className="text-sm text-slate-500">{mapped.length} רשומות יובאו בהצלחה</div>
          <button onClick={handleClose} className="mt-2 px-8 py-2.5 bg-[#1B3A6B] text-white rounded-xl font-semibold text-sm hover:bg-[#15306a]">
            סגור
          </button>
        </div>
      )}
    </Modal>
  );
}
