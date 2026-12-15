import * as XLSX from 'xlsx';

/** Drop-down lists for columns, keyed by the column's header. */
export type ColumnLists = Record<string, string[]>;

const VALIDATED_ROWS = 2000;

/**
 * Writes the sheet with exceljs rather than SheetJS: the free SheetJS cannot
 * write data validation, and a column that only accepts known values is what
 * keeps an edited file importable. The lists live on a hidden sheet, so there
 * is no length limit and the cells just point at them.
 */
async function writeSheet(
  rows: Record<string, unknown>[], headers: string[], filename: string, sheetName: string, lists: ColumnLists = {},
) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  ws.columns = headers.map(h => ({ header: h, key: h, width: Math.max(12, h.length + 4) }));
  ws.getRow(1).font = { bold: true };
  rows.forEach(r => ws.addRow(headers.map(h => r[h] ?? '')));

  const listSheet = Object.keys(lists).length ? wb.addWorksheet('רשימות', { state: 'hidden' }) : null;
  let listCol = 0;
  headers.forEach((h, c) => {
    const options = lists[h];
    if (!options?.length || !listSheet) return;
    listCol += 1;
    options.forEach((o, i) => { listSheet.getCell(i + 1, listCol).value = o; });
    const letter = listSheet.getColumn(listCol).letter;
    const ref = `'רשימות'!$${letter}$1:$${letter}$${options.length}`;
    for (let r = 2; r <= VALIDATED_ROWS; r++) {
      ws.getCell(r, c + 1).dataValidation = {
        type: 'list', allowBlank: true, formulae: [ref], showErrorMessage: true, errorStyle: 'stop',
        errorTitle: h, error: 'בחר ערך מהרשימה',
      };
    }
  });

  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filename}.xlsx`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function exportToExcel<T extends object>(data: T[], filename: string, sheetName = 'נתונים', lists: ColumnLists = {}) {
  const rows = data as Record<string, unknown>[];
  const headers = [...new Set(rows.flatMap(r => Object.keys(r)))];
  await writeSheet(rows, headers, filename, sheetName, lists);
}

export function parseExcelFile(file: File): Promise<Record<string, string>[]> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target!.result as ArrayBuffer);
        const wb = XLSX.read(data, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
        // Excel stores numbers (coordinates, phones, ids) as numbers and dates as
        // Date objects; every consumer expects text, so a file exported from the
        // console must come back in as the same text it was written from.
        const rows = raw.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [
          k, v instanceof Date ? v.toISOString() : v == null ? '' : String(v),
        ])));
        resolve(rows);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });
}

export async function downloadTemplate(headers: { key: string; label: string }[], filename: string, lists: ColumnLists = {}) {
  await writeSheet([], headers.map(h => h.label), `${filename}_template`, 'תבנית', lists);
}
