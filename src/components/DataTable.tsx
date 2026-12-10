import { useState, useMemo, useRef, useLayoutEffect, useEffect, type RefObject } from 'react';
import { Search, ChevronUp, ChevronDown, ChevronsUpDown, LayoutGrid, Table2 } from 'lucide-react';
import { useColumnWidths } from '../utils/useColumnWidths';

export interface Column<T> {
  key: keyof T | string;
  header: string;
  render?: (row: T) => React.ReactNode;
  sortable?: boolean;
  /** What to sort by when the cell is computed rather than a stored field. */
  sortValue?: (row: T) => string;
  width?: string;
}

interface Props<T extends { id: string }> {
  data: T[];
  columns: Column<T>[];
  onRowClick?: (row: T) => void;
  searchKeys?: (keyof T)[];
  /** Extra text to search per row, e.g. translated labels of stored keys. */
  searchText?: (row: T) => string;
  actions?: (row: T) => React.ReactNode;
  /**
   * Header for the actions column. Defaults to the generic "פעולות" — pass
   * "מחיקה" explicitly only where every row's action really is a delete
   * button and nothing else. It used to be hardcoded to "מחיקה" for every
   * caller, on the assumption the column was delete-only everywhere once
   * edit moved to row-click; three pages actually put approve/reject,
   * duplicate+delete, or resolve/dismiss buttons there, so the header read
   * "deletion" over an icon that deleted nothing.
   */
  actionsHeader?: string;
  pageSize?: number;
  rowId?: (row: T) => string;
  highlightId?: string;
}

type View = 'cards' | 'table';
const VIEW_KEY = 'console.tableView';

/** The person's own choice, shared by every table; none until they make one, so the screen size decides. */
function useViewChoice() {
  const [view, setView] = useState<View | null>(() => {
    try { const v = localStorage.getItem(VIEW_KEY); return v === 'cards' || v === 'table' ? v : null; } catch { return null; }
  });
  const choose = (v: View) => {
    setView(v);
    try { localStorage.setItem(VIEW_KEY, v); } catch { /* private mode: the choice lasts for this visit */ }
  };
  return [view, choose] as const;
}

/** True from the `md` breakpoint up — which view the toggle shows as active while no choice is made. */
function useIsWide() {
  const query = '(min-width: 768px)';
  const [wide, setWide] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const on = () => setWide(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return wide;
}

/** Kept under the table: the pagination row and the page's bottom padding. */
const BELOW = 80;
const MIN_HEIGHT = 320;

/**
 * The height left for the table inside the page's scroll area, so that the table
 * scrolls and the page does not. What sits above it differs from page to page
 * (and loads late), so it is measured rather than assumed.
 */
function useRoomForTable(frame: RefObject<HTMLDivElement | null>, view: unknown) {
  const [height, setHeight] = useState<number>();
  useLayoutEffect(() => {
    const el = frame.current;
    const main = el?.closest('main');
    if (!el || !main) return;
    const measure = () => {
      const above = el.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop;
      const room = main.clientHeight - above - BELOW;
      // A table far down a long page (a second one) gets a whole screen of its own.
      setHeight(room >= MIN_HEIGHT ? room : Math.max(MIN_HEIGHT, main.clientHeight - BELOW));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(main);
    // Anything appearing above the table changes the size of one of these.
    for (let node = el.parentElement; node && node !== main; node = node.parentElement) watch.observe(node);
    return () => watch.disconnect();
  }, [frame, view]);
  return height;
}

/** Rows-per-page choices; 0 means all of them. */
const SIZES = [20, 50, 100, 200, 0];

export default function DataTable<T extends { id: string }>({
  data, columns, onRowClick, searchKeys = [], searchText, actions, actionsHeader = 'פעולות', pageSize = 20,
  rowId, highlightId,
}: Props<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);
  const [chosenSize, setChosenSize] = useState<number>(() => {
    const saved = Number(localStorage.getItem('console.pageSize'));
    return SIZES.includes(saved) ? saved : pageSize;
  });
  const size = chosenSize || Infinity; // 0 = all rows
  const [view, chooseView] = useViewChoice();

  const filtered = useMemo(() => {
    if (!query.trim()) return data;
    const q = query.toLowerCase();
    return data.filter(row =>
      searchKeys.some(k => String((row as any)[k] ?? '').toLowerCase().includes(q))
      || (searchText?.(row) ?? '').toLowerCase().includes(q)
    );
  }, [data, query, searchKeys, searchText]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const sortValue = columns.find(c => String(c.key) === sortKey)?.sortValue
      ?? ((row: T) => String((row as any)[sortKey] ?? ''));
    return [...filtered].sort((a, b) => {
      const av = sortValue(a);
      const bv = sortValue(b);
      return sortDir === 'asc' ? av.localeCompare(bv, 'he') : bv.localeCompare(av, 'he');
    });
  }, [filtered, sortKey, sortDir, columns]);

  const pages = Math.ceil(sorted.length / size);
  const safePage = Math.min(page, Math.max(0, pages - 1));
  const pageData = size === Infinity ? sorted : sorted.slice(safePage * size, (safePage + 1) * size);
  const chooseSize = (n: number) => {
    setChosenSize(n);
    setPage(0);
    try { localStorage.setItem('console.pageSize', String(n)); } catch { /* private mode */ }
  };

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
    setPage(0);
  };

  const handleSearch = (v: string) => { setQuery(v); setPage(0); };

  const keys = [...columns.map(c => String(c.key)), ...(actions ? ['_actions'] : [])];
  const { widths, total, handle, fit, reset } = useColumnWidths(keys);
  const frame = useRef<HTMLDivElement>(null);
  const height = useRoomForTable(frame, view);
  const isWide = useIsWide();
  const tableShown = view === 'cards' ? 'hidden' : view === 'table' ? 'flex' : 'hidden md:flex';
  // Sticks to the top of the table's own scroll area.
  const head = 'sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_#e2e8f0] text-right px-4 py-3 font-semibold text-slate-600';

  return (
    <div className="flex flex-col gap-3">
      {/* Search */}
      <div className="flex items-center gap-2">
      <div className="relative flex-1 sm:flex-none sm:w-72">
        <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={e => handleSearch(e.target.value)}
          placeholder="חיפוש..."
          className="w-full pr-9 pl-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
        />
      </div>
      <div className="flex rounded-lg border border-slate-200 bg-white overflow-hidden" role="group" aria-label="תצוגה">
        {([['cards', LayoutGrid, 'תצוגת כרטיסים'], ['table', Table2, 'תצוגת טבלה']] as const).map(([v, Icon, label]) => {
          const active = view === v || (view === null && (v === 'table') === isWide);
          return (
            <button key={v} type="button" onClick={() => chooseView(v)} aria-label={label} aria-pressed={active} title={label}
              className={`p-2 ${active ? 'bg-[#1B3A6B] text-white' : 'text-slate-500 hover:bg-slate-50'}`}>
              <Icon size={16} />
            </button>
          );
        })}
      </div>
      </div>

      {/* Count */}
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{filtered.length} רשומות</span>
        {widths ? (
          <span className={`${tableShown} gap-3`}>
            <button type="button" onClick={() => frame.current && fit(frame.current.clientWidth)} className="text-blue-600 hover:underline">התאם לרוחב הדף</button>
            <button type="button" onClick={reset} className="text-blue-600 hover:underline">איפוס רוחב העמודות</button>
          </span>
        ) : <span className={tableShown}>גוררים את קצה הכותרת לשינוי רוחב עמודה</span>}
      </div>

      {/* Table */}
      {/* Scrolls in both directions inside the page, so the header and the sideways scrollbar stay in view. */}
      <div ref={frame} style={{ maxHeight: height }} className={`${view === 'cards' ? 'hidden' : view === 'table' ? '' : 'hidden md:block'} overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm`}>
        {/* Fixed layout only once someone has chosen widths; until then the browser sizes the columns. */}
        <table className={`text-sm ${widths ? 'table-fixed [&_td]:overflow-hidden [&_td]:break-words [&_th]:overflow-hidden' : 'w-full'}`}
          style={widths ? { width: total, minWidth: '100%' } : undefined}>
          {widths && <colgroup>{keys.map(k => <col key={k} style={{ width: widths[k] }} />)}</colgroup>}
          <thead>
            <tr>
              {columns.map(col => (
                <th
                  key={String(col.key)}
                  data-col={String(col.key)}
                  className={`${head} whitespace-nowrap ${col.width ?? ''} ${col.sortable ? 'cursor-pointer select-none hover:bg-slate-100' : ''}`}
                  onClick={() => col.sortable && toggleSort(String(col.key))}
                >
                  <span className="flex items-center gap-1 justify-start">
                    {col.header}
                    {col.sortable && (
                      sortKey === String(col.key)
                        ? sortDir === 'asc' ? <ChevronUp size={13} /> : <ChevronDown size={13} />
                        : <ChevronsUpDown size={13} className="text-slate-300" />
                    )}
                  </span>
                  {handle(String(col.key), col.header)}
                </th>
              ))}
              {actions && <th data-col="_actions" className={`${head} w-24`}>{actionsHeader}</th>}
            </tr>
          </thead>
          <tbody>
            {pageData.length === 0 && (
              <tr><td colSpan={columns.length + (actions ? 1 : 0)} className="text-center py-12 text-slate-400">אין תוצאות</td></tr>
            )}
            {pageData.map(row => (
              <tr
                key={row.id}
                id={rowId ? rowId(row) : undefined}
                onClick={() => onRowClick?.(row)}
                className={`border-b border-slate-100 last:border-0 transition-colors ${onRowClick ? 'cursor-pointer hover:bg-blue-50/50' : 'hover:bg-slate-50/50'} ${highlightId === row.id ? 'bg-blue-50 ring-1 ring-inset ring-blue-200' : ''}`}
              >
                {columns.map(col => (
                  <td key={String(col.key)} className="px-4 py-3 text-slate-700">
                    {col.render ? col.render(row) : String((row as any)[col.key] ?? '—')}
                  </td>
                ))}
                {actions && (
                  <td className="px-4 py-3" onClick={e => e.stopPropagation()}>
                    {actions(row)}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones and narrow screens: one card per row — first column is the title, the rest are label/value lines. */}
      <div className={`${view === 'cards' ? '' : view === 'table' ? 'hidden' : 'md:hidden'} grid grid-cols-[repeat(auto-fill,minmax(215px,1fr))] gap-3 items-stretch`}>
        {columns.some(c => c.sortable) && (
          <div className="col-span-full flex items-center gap-2 text-xs text-slate-500">
            <span>מיון:</span>
            <select value={sortKey ?? ''} onChange={e => { setSortKey(e.target.value || null); setSortDir('asc'); setPage(0); }}
              className="flex-1 min-w-0 px-2 py-1.5 text-sm border border-slate-200 rounded-lg bg-white">
              <option value="">ברירת מחדל</option>
              {columns.filter(c => c.sortable).map(c => <option key={String(c.key)} value={String(c.key)}>{c.header}</option>)}
            </select>
            {sortKey && (
              <button type="button" onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                className="p-1.5 border border-slate-200 rounded-lg bg-white" aria-label="הפוך סדר מיון">
                {sortDir === 'asc' ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            )}
          </div>
        )}
        {pageData.length === 0 && <div className="col-span-full text-center py-12 text-slate-400 text-sm">אין תוצאות</div>}
        {pageData.map(row => {
          const cell = (col: Column<T>) => {
            if (col.render) return col.render(row);
            const v = String((row as any)[col.key] ?? '').trim();
            if (!v) return <span className="text-slate-300">—</span>;
            // A phone number is something to tap, not just to read.
            if (/^\+?[\d][\d\- ]{7,13}$/.test(v)) {
              return <a href={`tel:${v.replace(/[^\d+]/g, '')}`} dir="ltr" onClick={e => e.stopPropagation()} className="text-blue-700 hover:underline inline-block">{v}</a>;
            }
            return v;
          };
          const [first, ...rest] = columns;
          return (
            <div
              key={row.id}
              id={rowId ? rowId(row) : undefined}
              onClick={() => onRowClick?.(row)}
              className={`rounded-xl border bg-white shadow-sm overflow-hidden flex flex-col transition ${onRowClick ? 'cursor-pointer hover:shadow-md hover:-translate-y-0.5 active:bg-blue-50/60' : ''} ${highlightId === row.id ? 'border-blue-300 ring-2 ring-blue-200' : 'border-slate-200'}`}
            >
              {first && (
                <div className="px-4 py-3 bg-[#1B3A6B]/10 border-b border-[#1B3A6B]/10 font-bold text-[#1B3A6B] break-words">
                  {cell(first)}
                </div>
              )}
              {rest.length > 0 && (
                <dl className="flex-1 px-4 py-1 text-sm divide-y divide-slate-100">
                  {rest.map(col => (
                    <div key={String(col.key)} className="flex items-start gap-3 py-1.5">
                      {col.header && <dt className="text-xs text-slate-400 shrink-0 w-14 pt-0.5">{col.header}</dt>}
                      <dd className={`min-w-0 break-words text-slate-700 flex-1`}>{cell(col)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {actions && (
                <div className="px-3 py-2 bg-slate-50 border-t border-slate-100 flex justify-end" onClick={e => e.stopPropagation()}>
                  {actions(row)}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Pagination */}
      {(pages > 1 || data.length > SIZES[0]) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 justify-center text-sm">
          <label className="flex items-center gap-2 text-slate-500">
            שורות בעמוד
            <select value={chosenSize} onChange={e => chooseSize(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-200 bg-white text-slate-700">
              {SIZES.map(n => <option key={n} value={n}>{n === 0 ? 'הכל' : n}</option>)}
            </select>
          </label>
          {pages > 1 && (
            <div className="flex items-center gap-2">
              <button onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-100">
                הקודם
              </button>
              <span className="text-slate-500">{safePage + 1} / {pages}</span>
              <button onClick={() => setPage(Math.min(pages - 1, safePage + 1))} disabled={safePage >= pages - 1}
                className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-100">
                הבא
              </button>
            </div>
          )}
          <span className="text-slate-400">{sorted.length} סה״כ</span>
        </div>
      )}
    </div>
  );
}
