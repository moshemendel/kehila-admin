import { useMemo, useRef, useState } from 'react';
import { deleteField, doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { Plus, Save, Undo2, X } from 'lucide-react';
import { db } from '../firebase';
import type { business, BusinessType } from '../types';
import {
  CATEGORY_LABELS, DIET_CATEGORIES, allCategoryKeys, businessTypesOf, categoryText, isLegacyFoodTypeKey, kindCategoriesFor,
} from '../utils/businessCategories';
import { certChoiceOf, certFromChoice, mainCert } from '../utils/certChoice';
import { appConfirm, appError } from '../utils/dialogs';
import { nanoid } from '../utils/nanoid';
import { useUnloadWarning } from '../utils/useRecord';
import MultiSelectDropdown from './MultiSelectDropdown';

/** The single-value details of a business, one row each. More certificates, hours and departments stay on the business's page. */
const COLS = [
  { key: 'name', label: 'שם', required: true, width: 'min-w-44' },
  { key: 'category', label: 'קטגוריה', width: 'min-w-48' },
  { key: 'neighborhood', label: 'שכונה', width: 'min-w-32' },
  { key: 'address', label: 'כתובת', required: true, width: 'min-w-44' },
  { key: 'phone', label: 'טלפון', width: 'min-w-28' },
  { key: 'website', label: 'אתר', width: 'min-w-36' },
  { key: 'issuer', label: 'רמת כשרות', width: 'min-w-40' },
  { key: 'latitude', label: 'קו רוחב', width: 'min-w-28' },
  { key: 'longitude', label: 'קו אורך', width: 'min-w-28' },
] as const;
type ColKey = (typeof COLS)[number]['key'];
type Cells = Record<ColKey, string>;

const KNOWN_LABELS = new Set(Object.values(CATEGORY_LABELS));
const LABEL_TO_KEY = Object.fromEntries(Object.entries(CATEGORY_LABELS).map(([k, l]) => [l, k]));
const labelsOf = (cell: string) => cell.split(/[,;]/).map(w => w.trim()).filter(Boolean);

const cellsOf = (b: business): Cells => ({
  name: b.name ?? '', category: categoryText(b), neighborhood: b.neighborhood ?? '', address: b.address ?? '',
  phone: b.phone ?? '', website: b.website ?? '', issuer: certChoiceOf(mainCert(b)),
  latitude: b.latitude == null ? '' : String(b.latitude), longitude: b.longitude == null ? '' : String(b.longitude),
});
const blank = (): Cells => ({ name: '', category: '', neighborhood: '', address: '', phone: '', website: '', issuer: '', latitude: '', longitude: '' });

interface NewRow { tempId: string; cells: Cells }

/** What is wrong with a cell, or ''. */
function problem(key: ColKey, value: string, row: Cells, original?: business): string {
  const v = value.trim();
  if ((key === 'name' || key === 'address') && !v) return 'שדה חובה';
  if (key === 'category') {
    const bad = labelsOf(v).filter(w => !KNOWN_LABELS.has(w));
    if (bad.length) return `קטגוריה לא מוכרת: ${bad.join(', ')}`;
  }
  if ((key === 'latitude' || key === 'longitude') && v) {
    const n = Number(v);
    if (!Number.isFinite(n)) return 'מספר בלבד';
    if (key === 'latitude' && (n < -90 || n > 90)) return 'קו רוחב בין -90 ל-90';
    if (key === 'longitude' && (n < -180 || n > 180)) return 'קו אורך בין -180 ל-180';
  }
  if (key === 'issuer' && !v && original && original.kosherCertificates.length > 0) return 'להסרת תעודה היכנס לכרטיס העסק';
  if (key === 'latitude' && !!row.longitude.trim() !== !!v) return 'חסר הצמד (רוחב ואורך יחד)';
  return '';
}

export default function BusinessGridEditor({ rows, cityId, neighborhoods, issuers, rabbanut, onClose, onSaved }: {
  rows: business[]; cityId: string; neighborhoods: string[]; issuers: string[]; rabbanut: string;
  /** Leave the grid; nothing was saved. */
  onClose: () => void;
  /** Leave the grid after something was saved, so the list reloads. */
  onSaved: () => void;
}) {
  // The rows as saved so far: a row saved on its own becomes the new baseline, so the other rows' edits survive.
  const [base, setBase] = useState(rows);
  const originals = useMemo(() => new Map(base.map(r => [r.id, r])), [base]);
  const [edits, setEdits] = useState<Record<string, Partial<Cells>>>({});
  const [added, setAdded] = useState<NewRow[]>([]);
  const [saving, setSaving] = useState<string | 'all' | null>(null);
  const [savedAny, setSavedAny] = useState(false);
  const [filter, setFilter] = useState('');
  const gridRef = useRef<HTMLTableElement>(null);

  const valueOf = (b: business, key: ColKey) => edits[b.id]?.[key] ?? cellsOf(b)[key];
  const rowCells = (b: business): Cells => Object.fromEntries(COLS.map(c => [c.key, valueOf(b, c.key)])) as Cells;
  const isChanged = (b: business, key: ColKey) => edits[b.id]?.[key] !== undefined && edits[b.id]![key] !== cellsOf(b)[key];
  const rowChanged = (b: business) => COLS.some(c => isChanged(b, c.key));
  const newFilled = (n: NewRow) => COLS.some(c => n.cells[c.key].trim());

  const changedRows = base.filter(rowChanged);
  const filledNew = added.filter(newFilled);
  const total = changedRows.length + filledNew.length;
  useUnloadWarning(total > 0);

  const multiCert = (b: business) => b.kosherCertificates.length > 1;

  const rowErrors = (cells: Cells, b?: business) => COLS.filter(c => problem(c.key, cells[c.key], cells, b)).length;
  const errorCount = changedRows.reduce((n, b) => n + rowErrors(rowCells(b), b), 0)
    + filledNew.reduce((n, r) => n + rowErrors(r.cells), 0);

  const setCell = (id: string, key: ColKey, value: string) => {
    if (id.startsWith('new:')) setAdded(a => a.map(n => (n.tempId === id ? { ...n, cells: { ...n.cells, [key]: value } } : n)));
    else setEdits(e => ({ ...e, [id]: { ...e[id], [key]: value } }));
  };

  // Pasting a block from Excel (tab/newline separated) fills the cells from the one pasted into.
  const onPaste = (ev: React.ClipboardEvent, visibleIds: string[], rowIdx: number, colIdx: number) => {
    const text = ev.clipboardData.getData('text');
    if (!/[\t\n]/.test(text.replace(/\n$/, ''))) return;
    ev.preventDefault();
    text.replace(/\r/g, '').replace(/\n$/, '').split('\n').forEach((line, i) => {
      const id = visibleIds[rowIdx + i];
      if (!id) return;
      line.split('\t').forEach((val, j) => {
        const col = COLS[colIdx + j];
        if (!col) return;
        const b = originals.get(id);
        if (b && col.key === 'issuer' && multiCert(b)) return;
        setCell(id, col.key, val.trim());
      });
    });
  };

  const onKey = (ev: React.KeyboardEvent, rowIdx: number, colIdx: number) => {
    const move = (r: number, c: number) => gridRef.current?.querySelector<HTMLElement>(`[data-r="${r}"][data-c="${c}"]`)?.focus();
    const select = (ev.target as HTMLElement).tagName === 'SELECT';
    if (ev.key === 'Enter') { ev.preventDefault(); move(rowIdx + (ev.shiftKey ? -1 : 1), colIdx); }
    if (!select && ev.key === 'ArrowDown') { ev.preventDefault(); move(rowIdx + 1, colIdx); }
    if (!select && ev.key === 'ArrowUp') { ev.preventDefault(); move(rowIdx - 1, colIdx); }
  };

  /** What one changed row writes, and what it looks like afterwards. */
  const patchFor = (b: business) => {
    const write: Record<string, unknown> = { updatedAt: serverTimestamp() };
    const local: Partial<business> = {};
    for (const c of COLS) {
      if (!isChanged(b, c.key)) continue;
      const v = edits[b.id]![c.key]!.trim();
      if (c.key === 'category') {
        const keys = labelsOf(v).map(w => LABEL_TO_KEY[w]).filter(Boolean);
        // meat/dairy/pareve once lived in categories: kept, never shown.
        const categories = [...keys, ...allCategoryKeys(b).filter(isLegacyFoodTypeKey)];
        Object.assign(write, { categories, category: keys[0] ?? '' });
        Object.assign(local, { categories, category: keys[0] ?? '' });
      } else if (c.key === 'issuer') {
        const certs = b.kosherCertificates;
        const at = certs.length ? Math.max(0, certs.findIndex(x => x.isActive)) : -1;
        const next = at < 0 ? [certFromChoice(v, rabbanut)] : certs.map((x, i) => (i === at ? certFromChoice(v, rabbanut, x) : x));
        write.kosherCertificates = next;
        local.kosherCertificates = next;
      } else if (c.key === 'latitude' || c.key === 'longitude') {
        write[c.key] = v ? Number(v) : deleteField();
        local[c.key] = v ? Number(v) : undefined;
      } else {
        write[c.key] = v || deleteField();
        (local as Record<string, unknown>)[c.key] = v || undefined;
      }
    }
    return { write, local };
  };

  const newDoc = (n: NewRow) => {
    const v = (k: ColKey) => n.cells[k].trim();
    const keys = labelsOf(n.cells.category).map(w => LABEL_TO_KEY[w]).filter(Boolean);
    const id = nanoid();
    const data: Record<string, unknown> = {
      id, cityId, name: v('name'), address: v('address'), businessType: 'serving', businessTypes: ['serving'],
      categories: keys, category: keys[0] ?? '',
      ...(v('neighborhood') ? { neighborhood: v('neighborhood') } : {}),
      ...(v('phone') ? { phone: v('phone') } : {}), ...(v('website') ? { website: v('website') } : {}),
      ...(v('latitude') ? { latitude: Number(v('latitude')), longitude: Number(v('longitude')) } : {}),
      kosherCertificates: v('issuer') ? [certFromChoice(v('issuer'), rabbanut)] : [], openingHours: {},
    };
    return { id, data };
  };

  /** Saves the given rows in one go; rows not in the list keep their unsaved edits. */
  const saveRows = async (toSave: { existing?: business; fresh?: NewRow }[], who: string | 'all') => {
    setSaving(who);
    try {
      const batch = writeBatch(db);
      const savedLocal = new Map<string, Partial<business>>();
      const created: { tempId: string; row: business }[] = [];
      for (const r of toSave) {
        if (r.existing) {
          const { write, local } = patchFor(r.existing);
          batch.update(doc(db, 'businesses', r.existing.id), write);
          savedLocal.set(r.existing.id, local);
        } else if (r.fresh) {
          const { id, data } = newDoc(r.fresh);
          batch.set(doc(db, 'businesses', id), { ...data, updatedAt: serverTimestamp() });
          created.push({ tempId: r.fresh.tempId, row: data as unknown as business });
        }
      }
      await batch.commit();
      setBase(prev => [...prev.map(b => (savedLocal.has(b.id) ? { ...b, ...savedLocal.get(b.id) } : b)), ...created.map(c => c.row)]);
      setEdits(e => Object.fromEntries(Object.entries(e).filter(([id]) => !savedLocal.has(id))));
      setAdded(a => a.filter(n => !created.some(c => c.tempId === n.tempId)));
      setSavedAny(true);
      return true;
    } catch (e) {
      appError(e, 'שגיאה בשמירה');
      return false;
    } finally {
      setSaving(null);
    }
  };

  const saveOne = (b?: business, fresh?: NewRow) => {
    const cells = b ? rowCells(b) : fresh!.cells;
    if (rowErrors(cells, b) > 0) { appError(new Error('יש תאים לא תקינים בשורה הזו (מסומנים באדום).'), 'לא ניתן לשמור'); return; }
    void saveRows([{ existing: b, fresh }], b?.id ?? fresh!.tempId);
  };

  const saveAll = async () => {
    if (errorCount > 0) { appError(new Error(`יש ${errorCount} תאים לא תקינים (מסומנים באדום). תקן, שמור שורה-שורה את התקינות, או בטל את השינוי.`), 'לא ניתן לשמור'); return; }
    const ok = await appConfirm({
      title: 'שמירת כל השינויים',
      message: `${changedRows.length ? `יעודכנו ${changedRows.length} עסקים` : ''}${changedRows.length && filledNew.length ? ', ' : ''}${filledNew.length ? `ייווצרו ${filledNew.length} עסקים חדשים` : ''}. השינויים נרשמים ביומן השינויים. להמשיך?`,
      confirmLabel: 'שמור',
    });
    if (!ok) return;
    if (await saveRows([...changedRows.map(existing => ({ existing })), ...filledNew.map(fresh => ({ fresh }))], 'all')) onSaved();
  };

  const leave = async () => {
    if (total > 0 && !(await appConfirm({ title: 'יציאה בלי לשמור', message: `${total} שינויים לא יישמרו. לצאת בכל זאת?`, confirmLabel: 'צא בלי לשמור', danger: true }))) return;
    if (savedAny) onSaved(); else onClose();
  };

  const q = filter.trim();
  const shownExisting = base.filter(b => !q || [b.name, b.address, b.neighborhood].some(x => x?.includes(q)));
  const visible = [
    ...shownExisting.map(b => ({ id: b.id, original: b as business | undefined, cells: rowCells(b), fresh: undefined as NewRow | undefined })),
    ...added.map(n => ({ id: n.tempId, original: undefined as business | undefined, cells: n.cells, fresh: n })),
  ];
  const visibleIds = visible.map(v => v.id);

  const input = 'w-full px-2 py-1.5 text-sm bg-transparent outline-none focus:bg-blue-50 focus:ring-2 focus:ring-blue-300 rounded';
  const busy = saving !== null;

  return (
    <div>
      <div className="sticky top-0 z-10 bg-white/95 backdrop-blur border border-slate-200 rounded-xl p-3 mb-3 flex items-center gap-3 flex-wrap shadow-sm">
        <input value={filter} onChange={e => setFilter(e.target.value)} placeholder="סינון לפי שם, כתובת או שכונה"
          className="px-3 py-1.5 text-sm border border-slate-200 rounded-lg w-64" />
        <button type="button" onClick={() => setAdded(a => [...a, { tempId: `new:${nanoid()}`, cells: blank() }])}
          className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-200 rounded-lg hover:bg-slate-50">
          <Plus size={14} /> שורה חדשה
        </button>
        <span className="text-xs text-slate-400">אפשר להדביק גוש תאים מאקסל · Enter יורד שורה</span>
        <div className="mr-auto flex items-center gap-2">
          {errorCount > 0 && <span className="text-xs text-red-600 font-medium">{errorCount} תאים לא תקינים</span>}
          <span className="text-sm text-slate-500">{total ? `${total} שורות ששונו` : 'אין שינויים'}</span>
          {total > 0 && (
            <button type="button" onClick={() => { setEdits({}); setAdded([]); }} disabled={busy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50">
              <Undo2 size={14} /> בטל הכול
            </button>
          )}
          <button type="button" onClick={saveAll} disabled={busy || total === 0}
            className="flex items-center gap-1.5 px-4 py-1.5 text-sm bg-[#1B3A6B] text-white rounded-lg font-semibold hover:bg-[#15306a] disabled:opacity-50">
            <Save size={14} /> {saving === 'all' ? 'שומר...' : total > 1 ? `שמור את כל ${total} השורות` : 'שמור'}
          </button>
          <button type="button" onClick={leave} className="flex items-center gap-1.5 px-3 py-1.5 text-sm border border-slate-200 rounded-lg hover:bg-slate-50">
            <X size={14} /> סגור
          </button>
        </div>
      </div>

      <div className="overflow-auto border border-slate-200 rounded-xl bg-white max-h-[70vh]">
        <table ref={gridRef} className="w-full text-right border-collapse">
          <thead className="sticky top-0 bg-slate-50 z-[1]">
            <tr>
              <th className="w-24 px-2 py-2 border-b border-slate-200" />
              {COLS.map(c => (
                <th key={c.key} className={`px-2 py-2 text-xs font-semibold text-slate-500 border-b border-slate-200 ${c.width}`}>
                  {c.label}{'required' in c && c.required ? ' *' : ''}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row, ri) => {
              const b = row.original;
              const dirty = b ? rowChanged(b) : newFilled(row.fresh!);
              const bad = dirty ? rowErrors(row.cells, b) : 0;
              return (
                <tr key={row.id} className={dirty ? (bad > 0 ? 'bg-red-50/50' : row.fresh ? 'bg-green-50' : 'bg-amber-50/70') : ''}>
                  <td className={`border-b border-slate-100 px-1 text-center align-middle border-r-4 ${dirty ? (bad > 0 ? 'border-r-red-400' : row.fresh ? 'border-r-green-500' : 'border-r-amber-400') : 'border-r-transparent'}`}>
                    {dirty && <div className={`text-[10px] font-semibold mb-0.5 ${bad > 0 ? 'text-red-600' : row.fresh ? 'text-green-700' : 'text-amber-700'}`}>{bad > 0 ? 'לא תקין' : row.fresh ? 'חדש' : 'שונה'}</div>}
                    {dirty && (
                      <button type="button" onClick={() => saveOne(b, row.fresh)} disabled={busy || bad > 0}
                        title={bad > 0 ? 'יש תאים לא תקינים בשורה' : 'שמור רק את השורה הזו'}
                        className="flex items-center gap-1 mx-auto px-2 py-1 text-xs rounded-md bg-[#1B3A6B] text-white hover:bg-[#15306a] disabled:opacity-40">
                        <Save size={11} /> {saving === row.id ? '...' : 'שמור'}
                      </button>
                    )}
                  </td>
                  {COLS.map((c, ci) => {
                    const value = row.cells[c.key];
                    const changed = b ? isChanged(b, c.key) : !!value.trim();
                    const readOnly = !!b && c.key === 'issuer' && multiCert(b);
                    const err = !b || changed ? problem(c.key, value, row.cells, b) : '';
                    const hoods = c.key === 'neighborhood' ? (value && !neighborhoods.includes(value) ? [value, ...neighborhoods] : neighborhoods) : null;
                    const levels = c.key === 'issuer' ? (value && !issuers.includes(value) ? [value, ...issuers] : issuers) : null;
                    const select = hoods ?? levels;

                    let control;
                    if (readOnly) {
                      control = (
                        <div className="px-2 py-1.5 text-sm text-slate-400" title="יש כמה תעודות: עריכה בכרטיס העסק">
                          {value} <span className="text-xs">(+{b!.kosherCertificates.length - 1})</span>
                        </div>
                      );
                    } else if (c.key === 'category') {
                      const types: BusinessType[] = b ? businessTypesOf(b) : ['serving'];
                      const known = [...kindCategoriesFor(types), ...DIET_CATEGORIES];
                      const have = labelsOf(value).map(w => LABEL_TO_KEY[w] ?? w);
                      const keys = [...new Set([...known, ...have.filter(k => CATEGORY_LABELS[k])])];
                      control = (
                        <MultiSelectDropdown
                          options={keys.map(k => ({ key: k, label: CATEGORY_LABELS[k] }))}
                          value={have.filter(k => CATEGORY_LABELS[k])}
                          placeholder="קטגוריות"
                          onToggle={k => {
                            const cur = have.filter(x => CATEGORY_LABELS[x]);
                            const next = cur.includes(k) ? cur.filter(x => x !== k) : [...cur, k];
                            setCell(row.id, 'category', next.map(x => CATEGORY_LABELS[x]).join(', '));
                          }}
                        />
                      );
                    } else if (select) {
                      control = (
                        <select data-r={ri} data-c={ci} value={value} onChange={e => setCell(row.id, c.key, e.target.value)}
                          onKeyDown={e => onKey(e, ri, ci)} className={input}>
                          <option value="" />
                          {select.map(o => <option key={o} value={o}>{o}</option>)}
                        </select>
                      );
                    } else {
                      control = (
                        <input data-r={ri} data-c={ci} value={value}
                          dir={c.key === 'website' || c.key === 'latitude' || c.key === 'longitude' ? 'ltr' : 'rtl'}
                          onChange={e => setCell(row.id, c.key, e.target.value)} onKeyDown={e => onKey(e, ri, ci)}
                          onPaste={e => onPaste(e, visibleIds, ri, ci)} className={input} />
                      );
                    }

                    return (
                      <td key={c.key} title={err || undefined}
                        className={`border-b border-slate-100 p-0 ${changed ? 'bg-amber-50' : ''} ${err ? 'bg-red-50 outline outline-1 outline-red-300 -outline-offset-1' : ''} ${c.key === 'category' ? 'px-1 py-0.5' : ''}`}>
                        {control}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-slate-400 mt-2">
        תעודות נוספות, סוג כשרות (בשרי/חלבי/פרווה), שעות פתיחה, מחלקות ותמונות נערכים בכרטיס העסק. תא צהוב = שינוי שעדיין לא נשמר.
      </p>
    </div>
  );
}
