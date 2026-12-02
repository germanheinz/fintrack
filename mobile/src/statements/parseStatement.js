// Bank statement parser: spreadsheet rows (xlsx/xls/csv) -> normalized transactions.
// Tuned for BBVA Spain exports (title rows before the header, dd/mm/yyyy dates,
// comma decimals, signed "Importe"), but detects columns by header name so other
// banks with similar layouts work too.
import * as XLSX from 'xlsx';

const round2 = (n) => Math.round(n * 100) / 100;

const normalize = (value) =>
  String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();

const pad = (n) => String(n).padStart(2, '0');
const isoDate = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

export function parseDate(value) {
  if (value == null || value === '') return null;

  if (typeof value === 'number') {
    const parts = XLSX.SSF.parse_date_code(value);
    return parts && parts.y > 1990 ? isoDate(parts.y, parts.m, parts.d) : null;
  }
  if (value instanceof Date) {
    return isoDate(value.getFullYear(), value.getMonth() + 1, value.getDate());
  }

  const text = String(value).trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  if (m) return isoDate(+m[1], +m[2], +m[3]);

  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(text);
  if (m) {
    const year = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    if (+m[2] < 1 || +m[2] > 12 || +m[1] < 1 || +m[1] > 31) return null;
    return isoDate(year, +m[2], +m[1]);
  }
  return null;
}

export function parseAmount(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? round2(value) : null;
  if (value == null) return null;

  let text = String(value).replace(/[\s€$£]|EUR|USD/gi, '').replace(/[−–]/g, '-');
  if (!text) return null;

  let negative = false;
  if (/^\(.*\)$/.test(text)) { negative = true; text = text.slice(1, -1); }
  if (text.endsWith('-')) { negative = true; text = text.slice(0, -1); }
  if (text.startsWith('-')) { negative = true; text = text.slice(1); }
  if (text.startsWith('+')) text = text.slice(1);
  if (!/^[\d.,]+$/.test(text)) return null;

  const lastComma = text.lastIndexOf(',');
  const lastDot = text.lastIndexOf('.');
  let normalized;
  if (lastComma >= 0 && lastDot >= 0) {
    // Whichever separator comes last is the decimal one.
    normalized = lastComma > lastDot
      ? text.replace(/\./g, '').replace(',', '.')
      : text.replace(/,/g, '');
  } else if (lastComma >= 0) {
    // Bank amounts always have 2 decimals, so ",ddd" groups mean thousands.
    normalized = /^\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, '') : text.replace(',', '.');
  } else if (lastDot >= 0) {
    normalized = /^\d{1,3}(\.\d{3})+$/.test(text) ? text.replace(/\./g, '') : text;
  } else {
    normalized = text;
  }

  const n = parseFloat(normalized);
  if (!Number.isFinite(n)) return null;
  return round2(negative ? -n : n);
}

// "Fecha valor" is only a fallback: the operation date is what the user remembers.
const DATE_HEADERS = [/^fecha( de)?( operacion| contable| movimiento)?$/, /^date$/, /^f\.? ?operacion$/, /^fecha valor$/, /^f\.? ?valor$/];
const DESCRIPTION_HEADERS = [/^concepto$/, /^descripcion/, /^description$/, /^detalle/, /^movimiento$/, /^referencia$/];
const AMOUNT_HEADERS = [/^importe/, /^amount$/, /^cantidad$/, /^monto$/];
const DEBIT_HEADERS = [/^cargo/, /^debe$/, /^debit/, /^gasto/, /^salida/];
const CREDIT_HEADERS = [/^abono/, /^haber$/, /^credit/, /^ingreso/, /^entrada/];

const findColumn = (headers, patterns) => {
  for (const pattern of patterns) {
    const index = headers.findIndex((h) => pattern.test(h));
    if (index >= 0) return index;
  }
  return -1;
};

function detectColumns(rows) {
  const limit = Math.min(rows.length, 60);
  for (let r = 0; r < limit; r++) {
    const headers = rows[r].map(normalize);
    const date = findColumn(headers, DATE_HEADERS);
    if (date < 0) continue;
    const amount = findColumn(headers, AMOUNT_HEADERS);
    const debit = findColumn(headers, DEBIT_HEADERS);
    const credit = findColumn(headers, CREDIT_HEADERS);
    if (amount < 0 && debit < 0 && credit < 0) continue;
    return {
      headerRow: r,
      date,
      description: findColumn(headers, DESCRIPTION_HEADERS),
      amount,
      debit,
      credit,
    };
  }
  return null;
}

export function parseStatementRows(rows) {
  const cols = detectColumns(rows);
  if (!cols) {
    throw new Error(
      'Could not find the transactions table. Expected columns like Fecha, Concepto and Importe.'
    );
  }

  const transactions = [];
  let skipped = 0;

  for (let r = cols.headerRow + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row || row.every((cell) => cell === '' || cell == null)) continue;

    const date = parseDate(row[cols.date]);
    let signed = null;
    if (cols.amount >= 0) {
      signed = parseAmount(row[cols.amount]);
    } else {
      const debit = cols.debit >= 0 ? parseAmount(row[cols.debit]) : null;
      const credit = cols.credit >= 0 ? parseAmount(row[cols.credit]) : null;
      if (debit) signed = -Math.abs(debit);
      else if (credit) signed = Math.abs(credit);
    }

    if (!date || signed == null || signed === 0) { skipped++; continue; }

    const description = cols.description >= 0
      ? String(row[cols.description] ?? '').replace(/\s+/g, ' ').trim()
      : '';

    transactions.push({
      date,
      description,
      amount: Math.abs(signed),
      type: signed < 0 ? 'EXPENSE' : 'INCOME',
    });
  }

  if (transactions.length === 0) throw new Error('No transactions found in the file');
  return { transactions, skipped };
}

// `content` is base64 for spreadsheets and plain text for CSV.
export function parseStatementFile(content, { isText }) {
  const workbook = isText
    ? XLSX.read(content, { type: 'string', raw: true })
    : XLSX.read(content, { type: 'base64' });

  let firstError = null;
  for (const name of workbook.SheetNames) {
    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[name], { header: 1, raw: true, defval: '' });
    try {
      return parseStatementRows(rows);
    } catch (e) {
      firstError = firstError || e;
    }
  }
  throw firstError || new Error('The file is empty');
}

// Re-importing the same statement must not duplicate anything, but two identical
// charges on the same day are legitimate — so compare occurrence counts, not presence.
const txKey = (t) => `${t.date}|${round2(t.amount)}|${t.type}|${normalize(t.description)}`;

export function splitDuplicates(parsed, existing) {
  const existingCount = new Map();
  for (const t of existing) {
    const key = txKey(t);
    existingCount.set(key, (existingCount.get(key) || 0) + 1);
  }

  const seenInFile = new Map();
  const fresh = [];
  let duplicates = 0;
  for (const t of parsed) {
    const key = txKey(t);
    const seen = (seenInFile.get(key) || 0) + 1;
    seenInFile.set(key, seen);
    if (seen <= (existingCount.get(key) || 0)) duplicates++;
    else fresh.push(t);
  }
  return { fresh, duplicates };
}
