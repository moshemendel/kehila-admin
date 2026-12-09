import { useState, useMemo, useRef, useLayoutEffect, type RefObject } from 'react';
import { Search, ChevronUp, ChevronDown, ChevronsUpDown } from 'lucide-react';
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

/** Kept under the table: the pagination row and the page's bottom padding. */
const BELOW = 80;
const MIN_HEIGHT = 320;

/**
 * The height left for the table inside the page's scroll area, so that the table
 * scrolls and the page does not. What sits above it differs from page to page
 * (and loads late), so it is measured rather than assumed.
 */
function useRoomForTable(frame: RefObject<HTMLDivElement | null>) {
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
  }, [frame]);
  return height;
}

export default function DataTable<T extends { id: string }>({
  data, columns, onRowClick, searchKeys = [], searchText, actions, actionsHeader = 'פעולות', pageSize = 20,
  rowId, highlightId,
}: Props<T>) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(0);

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

  const pages = Math.ceil(sorted.length / pageSize);
  const pageData = sorted.slice(page * pageSize, (page + 1) * pageSize);

  const toggleSort = (key: string) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('asc'); }
    setPage(0);
  };

  const handleSearch = (v: string) => { setQuery(v); setPage(0); };

  const keys = [...columns.map(c => String(c.key)), ...(actions ? ['_actions'] : [])];
  const { widths, total, handle, fit, reset } = useColumnWidths(keys);
  const frame = useRef<HTMLDivElement>(null);
  const height = useRoomForTable(frame);
  // Sticks to the top of the table's own scroll area.
  const head = 'sticky top-0 z-10 bg-slate-50 shadow-[inset_0_-1px_0_#e2e8f0] text-right px-4 py-3 font-semibold text-slate-600';

  return (
    <div className="flex flex-col gap-3">
      {/* Search */}
      <div className="relative w-full sm:w-72">
        <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={e => handleSearch(e.target.value)}
          placeholder="חיפוש..."
          className="w-full pr-9 pl-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-400"
        />
      </div>

      {/* Count */}
      <div className="flex items-center justify-between text-xs text-slate-400">
        <span>{filtered.length} רשומות</span>
        {widths ? (
          <span className="hidden md:flex gap-3">
            <button type="button" onClick={() => frame.current && fit(frame.current.clientWidth)} className="text-blue-600 hover:underline">התאם לרוחב הדף</button>
            <button type="button" onClick={reset} className="text-blue-600 hover:underline">איפוס רוחב העמודות</button>
          </span>
        ) : <span className="hidden md:inline">גוררים את קצה הכותרת לשינוי רוחב עמודה</span>}
      </div>

      {/* Table */}
      {/* Scrolls in both directions inside the page, so the header and the sideways scrollbar stay in view. */}
      <div ref={frame} style={{ maxHeight: height }} className="overflow-auto rounded-xl border border-slate-200 bg-white shadow-sm">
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

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center gap-2 justify-center text-sm">
          <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0}
            className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-100">
            הקודם
          </button>
          <span className="text-slate-500">{page + 1} / {pages}</span>
          <button onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1}
            className="px-3 py-1 rounded-lg border border-slate-200 disabled:opacity-40 hover:bg-slate-100">
            הבא
          </button>
        </div>
      )}
    </div>
  );
}
