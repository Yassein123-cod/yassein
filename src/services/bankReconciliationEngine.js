export const DEFAULT_TOLERANCE_DAYS = 3;
export const DEFAULT_MAX_COMMISSION_PERCENT = 3;
export const MAX_STATEMENT_ROWS = 5000;
export const MAX_STATEMENT_FILE_BYTES = 10 * 1024 * 1024;

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- text / number / date helpers ----------

function normalizeDigits(value) {
  return String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
}

function normalizeHeaderText(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

const pad = (number) => String(number).padStart(2, '0');
const toIso = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;

function isValidYmd(year, month, day) {
  if (year < 1900 || year > 2100) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

const MONTH_NAMES = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

export function toDayNumber(isoDate) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

export function addDaysIso(isoDate, days) {
  const [year, month, day] = isoDate.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day) + days * DAY_MS).toISOString().slice(0, 10);
}

// Returns YYYY-MM-DD or null. Text dates are read day-first (dd/mm/yyyy) unless that is impossible.
export function parseStatementDate(value) {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    if (value >= 19000101 && value <= 21001231) {
      const text = String(Math.trunc(value));
      const year = Number(text.slice(0, 4));
      const month = Number(text.slice(4, 6));
      const day = Number(text.slice(6, 8));
      return isValidYmd(year, month, day) ? toIso(year, month, day) : null;
    }
    if (value < 1 || value > 2958465) return null;
    return new Date(Date.UTC(1899, 11, 30) + Math.floor(value) * DAY_MS).toISOString().slice(0, 10);
  }

  const text = normalizeDigits(value).trim();
  let match = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:\D.*)?$/);
  if (match) {
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    return isValidYmd(year, month, day) ? toIso(year, month, day) : null;
  }

  match = text.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?:\D.*)?$/);
  if (match) {
    const first = Number(match[1]);
    const second = Number(match[2]);
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    if (isValidYmd(year, second, first)) return toIso(year, second, first);
    if (isValidYmd(year, first, second)) return toIso(year, first, second);
    return null;
  }

  match = text.match(/^(\d{1,2})[\s\-/.]+([A-Za-z]{3,9})[\s\-/.,]+(\d{4}|\d{2})(?:\D.*)?$/);
  if (match) {
    const month = MONTH_NAMES[match[2].slice(0, 3).toLowerCase()];
    const year = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3]);
    const day = Number(match[1]);
    return month && isValidYmd(year, month, day) ? toIso(year, month, day) : null;
  }

  if (/^\d{8}$/.test(text)) {
    const year = Number(text.slice(0, 4));
    const month = Number(text.slice(4, 6));
    const day = Number(text.slice(6, 8));
    return isValidYmd(year, month, day) ? toIso(year, month, day) : null;
  }
  return null;
}

// Returns integer cents (signed), undefined for blank cells and null for unreadable values.
export function parseAmountCents(value) {
  if (value === null || value === undefined) return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? Math.round(value * 100) || 0 : null;

  let text = normalizeDigits(value).replace(/٫/g, '.').replace(/٬/g, ',').trim();
  if (text === '' || text === '-') return undefined;

  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  const suffix = text.match(/\s*(dr|cr)\.?$/i);
  if (suffix) {
    negative = negative || suffix[1].toLowerCase() === 'dr';
    text = text.slice(0, suffix.index);
  }
  if (/-\s*$/.test(text)) {
    negative = true;
    text = text.replace(/-\s*$/, '');
  }
  const sign = text.match(/^\s*([+-])/);
  if (sign) {
    negative = negative || sign[1] === '-';
    text = text.slice(sign[0].length);
  }

  text = text.replace(/[^\d.,]/g, '');
  if (!text) return null;

  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  let normalized = text;
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const thousands = decimal === '.' ? ',' : '.';
    normalized = text.split(thousands).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    const digitsAfter = text.length - lastComma - 1;
    normalized = text.split(',').length > 2 || digitsAfter === 3
      ? text.replace(/,/g, '')
      : text.replace(',', '.');
  } else if (text.split('.').length > 2) {
    normalized = text.replace(/\./g, '');
  }

  if (!/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const cents = Math.round(Number(normalized) * 100);
  if (!Number.isFinite(cents)) return null;
  return negative && cents !== 0 ? -cents : cents;
}

// ---------- statement file reading and column mapping ----------

function decodeCsv(arrayBuffer) {
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(arrayBuffer);
  } catch {
    text = new TextDecoder('windows-1256').decode(arrayBuffer);
  }
  return text.replace(/^\uFEFF/, '');
}

export async function readStatementGrid(arrayBuffer, fileName) {
  const XLSX = await import('xlsx');
  const isCsv = /\.csv$/i.test(fileName);
  // raw keeps CSV dates as text so dd/mm/yyyy is never reinterpreted as mm/dd/yyyy.
  const workbook = isCsv
    ? XLSX.read(decodeCsv(arrayBuffer), { type: 'string', raw: true, cellFormula: false })
    : XLSX.read(arrayBuffer, { type: 'array', cellFormula: false, WTF: false });

  for (const sheetName of workbook.SheetNames) {
    const grid = XLSX.utils
      .sheet_to_json(workbook.Sheets[sheetName], { header: 1, raw: true, defval: '' })
      .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
    if (grid.length) {
      if (grid.length > MAX_STATEMENT_ROWS + 100) {
        throw new Error('ROW_LIMIT');
      }
      return { grid, sheetName };
    }
  }
  throw new Error('EMPTY_FILE');
}

const FIELD_ALIASES = {
  date: ['date', 'transaction date', 'value date', 'posting date', 'txn date', 'التاريخ', 'تاريخ', 'تاريخ العملية', 'تاريخ الحركة', 'تاريخ المعاملة', 'تاريخ القيمة', 'تاريخ الترحيل'],
  description: ['description', 'details', 'narration', 'particulars', 'transaction details', 'remarks', 'البيان', 'الوصف', 'التفاصيل', 'شرح العملية', 'شرح', 'ملاحظات', 'reference', 'المرجع'],
  credit: ['credit', 'cr', 'deposit', 'deposits', 'credit amount', 'دائن', 'ايداع', 'إيداع', 'وارد', 'له', 'مبلغ دائن'],
  debit: ['debit', 'dr', 'withdrawal', 'withdrawals', 'debit amount', 'مدين', 'سحب', 'صادر', 'منه', 'مبلغ مدين'],
  amount: ['amount', 'net amount', 'transaction amount', 'المبلغ', 'الصافي', 'صافي', 'القيمة', 'مبلغ العملية']
};
const ALIAS_SETS = Object.fromEntries(
  Object.entries(FIELD_ALIASES).map(([field, aliases]) => [field, aliases.map(normalizeHeaderText)])
);

export function columnLabel(index) {
  let label = '';
  let n = index + 1;
  while (n > 0) {
    const remainder = (n - 1) % 26;
    label = String.fromCharCode(65 + remainder) + label;
    n = Math.floor((n - 1) / 26);
  }
  return label;
}

export function detectHeaderRow(grid) {
  const scan = Math.min(grid.length, 40);
  let best = { index: -1, score: 0 };
  for (let index = 0; index < scan; index += 1) {
    const cells = grid[index].map(normalizeHeaderText);
    const score = Object.values(ALIAS_SETS)
      .filter((aliases) => cells.some((cell) => cell && aliases.includes(cell))).length;
    if (score > best.score) best = { index, score };
  }
  if (best.score >= 2) return best.index;
  const firstFilled = grid.findIndex((row) => row.some((cell) => String(cell ?? '').trim() !== ''));
  return Math.max(firstFilled, 0);
}

export function detectMapping(headerRow = []) {
  const cells = headerRow.map(normalizeHeaderText);
  const used = new Set();
  const find = (field) => {
    for (const alias of ALIAS_SETS[field]) {
      const index = cells.findIndex((cell, position) => cell === alias && !used.has(position));
      if (index >= 0) {
        used.add(index);
        return index;
      }
    }
    return -1;
  };
  const date = find('date');
  const credit = find('credit');
  const debit = find('debit');
  const amount = find('amount');
  const description = find('description');
  const mode = credit >= 0 && debit >= 0 ? 'split' : amount >= 0 ? 'net' : (credit >= 0 || debit >= 0 ? 'split' : 'net');
  return { date, description, amount, credit, debit, mode };
}

export function isMappingComplete(mapping) {
  if (!mapping || mapping.date < 0) return false;
  return mapping.mode === 'split' ? mapping.credit >= 0 || mapping.debit >= 0 : mapping.amount >= 0;
}

const isBlankRow = (row) => row.every((cell) => String(cell ?? '').trim() === '');

// Positive cents = money into the account (deposit); negative = withdrawal.
export function convertStatementRows(grid, { headerRowIndex, mapping, reverse = false }) {
  const rows = [];
  const errors = [];
  let ignored = 0;

  for (let rowIndex = headerRowIndex + 1; rowIndex < grid.length; rowIndex += 1) {
    const row = grid[rowIndex];
    if (isBlankRow(row)) continue;

    let cents;
    let invalidAmount = false;
    if (mapping.mode === 'split') {
      const credit = mapping.credit >= 0 ? parseAmountCents(row[mapping.credit]) : undefined;
      const debit = mapping.debit >= 0 ? parseAmountCents(row[mapping.debit]) : undefined;
      if (credit === null || debit === null) invalidAmount = true;
      else if (credit !== undefined || debit !== undefined) {
        cents = Math.abs(credit ?? 0) - Math.abs(debit ?? 0);
      }
    } else {
      const net = parseAmountCents(row[mapping.amount]);
      if (net === null) invalidAmount = true;
      else cents = net;
    }

    if (!invalidAmount && cents === undefined) {
      ignored += 1;
      continue;
    }

    const date = parseStatementDate(row[mapping.date]);
    if (invalidAmount || !date) {
      errors.push({ rowNumber: rowIndex + 1, reason: invalidAmount ? 'amount' : 'date' });
      continue;
    }
    if (cents === 0) {
      ignored += 1;
      continue;
    }
    if (reverse) cents = -cents;

    rows.push({
      id: `b${rows.length}`,
      rowNumber: rowIndex + 1,
      date,
      description: mapping.description >= 0 ? String(row[mapping.description] ?? '').trim() : '',
      cents
    });
  }

  if (rows.length > MAX_STATEMENT_ROWS) throw new Error('ROW_LIMIT');
  return { rows, errors, ignored };
}

// Stable identity of a statement line, used to stop the same line being reconciled twice.
export function assignRowKeys(rows) {
  const seen = new Map();
  return rows.map((row) => {
    const base = `${row.date}|${row.cents}|${row.description.toLowerCase().replace(/\s+/g, ' ').trim()}`;
    const occurrence = (seen.get(base) || 0) + 1;
    seen.set(base, occurrence);
    return { ...row, key: `${base}|${occurrence}` };
  });
}

// ---------- matching ----------

function commissionAllowed(diff, systemCents, maxCommissionPercent) {
  return diff * 10000 <= Math.round(maxCommissionPercent * 100) * systemCents;
}

function bucketByDay(items) {
  const buckets = new Map();
  items.forEach((item, index) => {
    if (!buckets.has(item.day)) buckets.set(item.day, []);
    buckets.get(item.day).push(index);
  });
  return buckets;
}

function collectCandidates(bank, system, buckets, bankUsed, systemUsed, tolerance, accept) {
  const candidates = [];
  bank.forEach((bankRow, bankIndex) => {
    if (bankUsed.has(bankIndex)) return;
    for (let day = bankRow.day - tolerance; day <= bankRow.day + tolerance; day += 1) {
      (buckets.get(day) || []).forEach((systemIndex) => {
        if (systemUsed.has(systemIndex)) return;
        const candidate = accept(bankRow, system[systemIndex]);
        if (candidate) {
          candidates.push({
            bankIndex,
            systemIndex,
            dayDiff: Math.abs(bankRow.day - system[systemIndex].day),
            ...candidate
          });
        }
      });
    }
  });
  return candidates;
}

function withoutDay(item) {
  const copy = { ...item };
  delete copy.day;
  return copy;
}

export function matchTransactions(bankRows, systemLines, options = {}) {
  const tolerance = options.toleranceDays ?? DEFAULT_TOLERANCE_DAYS;
  const maxCommissionPercent = options.maxCommissionPercent ?? DEFAULT_MAX_COMMISSION_PERCENT;
  const bank = bankRows.map((row) => ({ ...row, day: toDayNumber(row.date) }));
  const system = systemLines.map((line) => ({ ...line, day: toDayNumber(line.date) }));
  const buckets = bucketByDay(system);
  const bankUsed = new Set();
  const systemUsed = new Set();
  const matches = [];

  const assign = (candidates, kind) => {
    candidates.sort((a, b) =>
      a.dayDiff - b.dayDiff || a.ratio - b.ratio || a.bankIndex - b.bankIndex || a.systemIndex - b.systemIndex);
    candidates.forEach((candidate) => {
      if (bankUsed.has(candidate.bankIndex) || systemUsed.has(candidate.systemIndex)) return;
      bankUsed.add(candidate.bankIndex);
      systemUsed.add(candidate.systemIndex);
      const bankRow = withoutDay(bank[candidate.bankIndex]);
      const systemLine = withoutDay(system[candidate.systemIndex]);
      matches.push({
        id: `m${matches.length}`,
        kind,
        method: 'auto',
        bank: bankRow,
        system: systemLine,
        differenceCents: systemLine.cents - bankRow.cents,
        dayDiff: candidate.dayDiff
      });
    });
  };

  assign(
    collectCandidates(bank, system, buckets, bankUsed, systemUsed, tolerance,
      (b, s) => (b.cents === s.cents ? { ratio: 0 } : null)),
    'matched'
  );

  assign(
    collectCandidates(bank, system, buckets, bankUsed, systemUsed, tolerance, (b, s) => {
      if (b.cents <= 0 || s.cents <= 0 || b.cents >= s.cents) return null;
      const diff = s.cents - b.cents;
      return commissionAllowed(diff, s.cents, maxCommissionPercent) ? { ratio: diff / s.cents } : null;
    }),
    'commission'
  );

  const inPeriod = (line) =>
    (!options.periodFrom || line.date >= options.periodFrom) && (!options.periodTo || line.date <= options.periodTo);

  return {
    matches,
    bankOnly: bank.filter((_, index) => !bankUsed.has(index)).map(withoutDay),
    systemOnly: system.filter((line, index) => !systemUsed.has(index) && inPeriod(line)).map(withoutDay)
  };
}

// Reasons: direction | exceeds | withdrawal | cap
export function buildManualMatch(bank, system, options = {}) {
  const maxCommissionPercent = options.maxCommissionPercent ?? DEFAULT_MAX_COMMISSION_PERCENT;
  if (Math.sign(bank.cents) !== Math.sign(system.cents)) return { ok: false, reason: 'direction' };

  const differenceCents = system.cents - bank.cents;
  let kind = 'matched';
  if (differenceCents !== 0) {
    if (system.cents < 0) return { ok: false, reason: 'withdrawal' };
    if (bank.cents > system.cents) return { ok: false, reason: 'exceeds' };
    if (!commissionAllowed(differenceCents, system.cents, maxCommissionPercent)) return { ok: false, reason: 'cap' };
    kind = 'commission';
  }

  return {
    ok: true,
    match: {
      id: `manual-${bank.id}-${system.id}`,
      kind,
      method: 'manual',
      bank,
      system,
      differenceCents,
      dayDiff: Math.abs(toDayNumber(bank.date) - toDayNumber(system.date))
    }
  };
}

export function commissionTotalCents(matches) {
  return matches.reduce((total, match) => total + (match.kind === 'commission' ? match.differenceCents : 0), 0);
}

export function toReconciliationItems(matches) {
  return matches.map((match) => ({
    journal_line_id: match.system.id,
    bank_row_key: match.bank.key,
    bank_date: match.bank.date,
    bank_description: match.bank.description.slice(0, 300),
    bank_amount: match.bank.cents / 100,
    match_type: match.method
  }));
}
