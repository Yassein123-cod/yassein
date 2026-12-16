import { buildBranchProfitLoss, UNASSIGNED_BRANCH } from './branchProfitLoss.js';

const TIME_ZONES = { SA: 'Asia/Riyadh', EG: 'Africa/Cairo' };
const PAYMENT_METHODS = ['cash', 'card', 'transfer', 'bnpl', 'customer', 'other'];
const toCents = (value) => {
  if (value === null || value === undefined || value === '') throw new Error('INVALID_SUMMARY_AMOUNT');
  const amount = Number(value);
  if (!Number.isFinite(amount)) throw new Error('INVALID_SUMMARY_AMOUNT');
  return Math.round(amount * 100);
};

export function dailySummaryLocalTime(countryCode, now = new Date()) {
  const timeZone = TIME_ZONES[countryCode];
  if (!timeZone) throw new Error('UNSUPPORTED_SUMMARY_COUNTRY');
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function previousSummaryDate(date) {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    throw new Error('INVALID_SUMMARY_DATE');
  }
  parsed.setUTCDate(parsed.getUTCDate() - 1);
  return parsed.toISOString().slice(0, 10);
}

export function scheduledSummaryDate(countryCode, sendTime, now = new Date()) {
  const local = dailySummaryLocalTime(countryCode, now);
  const skippedMidnight = sendTime === '00:00' &&
    dailySummaryLocalTime(countryCode, new Date(now.getTime() - 60000)).date !== local.date;
  if (local.time !== sendTime && !skippedMidnight) return null;
  return sendTime === '00:00' ? previousSummaryDate(local.date) : local.date;
}

export function isValidWhatsAppPhone(value) {
  return /^(\+9665\d{8}|\+201[0125]\d{8})$/.test(value);
}

export function buildDailyWhatsAppSummary({ branches, accounts, lines, entries, invoices, date }) {
  previousSummaryDate(date);
  const entryBalances = new Map(entries.map((entry) => [entry.id, { debit: 0, credit: 0, count: 0 }]));
  for (const line of lines) {
    const balance = entryBalances.get(line.journal_entries?.id);
    if (!balance) throw new Error('SUMMARY_ENTRY_CHANGED');
    balance.debit += toCents(line.debit);
    balance.credit += toCents(line.credit);
    balance.count += 1;
  }
  if ([...entryBalances.values()].some((balance) => !balance.count || balance.debit !== balance.credit)) {
    throw new Error('UNBALANCED_SUMMARY_ENTRY');
  }
  const report = buildBranchProfitLoss({ branches, accounts, lines });
  const branchesById = new Map(report.columns.map((branch) => [branch.id, {
    id: branch.id, name: branch.name, revenue: branch.revenue,
    expenses: branch.expenses, profit: branch.profit,
    salesGross: 0, salesNet: 0, tax: 0,
    payments: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0]))
  }]));
  const invoicesById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const revenueByEntry = new Map();
  for (const line of lines) {
    const account = accountById.get(line.account_id);
    if (!account) throw new Error('UNKNOWN_JOURNAL_ACCOUNT');
    if (account.account_type === 'revenue') {
      const id = line.journal_entries.id;
      revenueByEntry.set(id, (revenueByEntry.get(id) || 0) + toCents(line.credit) - toCents(line.debit));
    }
  }
  const seen = new Set();
  for (const entry of entries) {
    if (entry.reference_type !== 'invoice') continue;
    if (!entry.reference_id || seen.has(entry.reference_id)) throw new Error('DUPLICATE_OR_MISSING_INVOICE_REFERENCE');
    seen.add(entry.reference_id);
    const invoice = invoicesById.get(entry.reference_id);
    if (!invoice || invoice.branch_id !== entry.branch_id) throw new Error('INVOICE_ENTRY_MISMATCH');
    const net = toCents(invoice.subtotal);
    const tax = toCents(invoice.vat_amount);
    const gross = toCents(invoice.total_amount);
    if (net + tax !== gross || (revenueByEntry.get(entry.id) || 0) !== net) {
      throw new Error('INVOICE_ENTRY_AMOUNT_MISMATCH');
    }
    const branchId = branchesById.has(entry.branch_id) ? entry.branch_id : UNASSIGNED_BRANCH;
    if (!branchesById.has(branchId)) {
      branchesById.set(branchId, {
        id: branchId, name: null, revenue: 0, expenses: 0, profit: 0,
        salesGross: 0, salesNet: 0, tax: 0,
        payments: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0]))
      });
    }
    const branch = branchesById.get(branchId);
    const method = PAYMENT_METHODS.includes(invoice.payment_method) ? invoice.payment_method : 'other';
    branch.salesGross += gross;
    branch.salesNet += net;
    branch.tax += tax;
    branch.payments[method] += gross;
  }
  const columns = [...branchesById.values()];
  const totals = columns.reduce((result, branch) => {
    for (const key of ['revenue', 'expenses', 'profit', 'salesGross', 'salesNet', 'tax']) result[key] += branch[key];
    for (const method of PAYMENT_METHODS) result.payments[method] += branch.payments[method];
    return result;
  }, {
    revenue: 0, expenses: 0, profit: 0, salesGross: 0, salesNet: 0, tax: 0,
    payments: Object.fromEntries(PAYMENT_METHODS.map((method) => [method, 0]))
  });
  return { date, branches: columns, totals };
}

export function formatWhatsAppSummaryMessage(summary, { organizationName, currency, language = 'ar' }) {
  const ar = language === 'ar';
  const text = (arabic, english) => ar ? arabic : english;
  const money = (amount) => `${(amount / 100).toLocaleString(ar ? 'ar-SA' : 'en-US', {
    minimumFractionDigits: 2, maximumFractionDigits: 2
  })} ${currency}`;
  const payments = (values) => [
    `${text('نقدي', 'Cash')}: ${money(values.cash)}`,
    `${text('شبكة / مدى', 'Card')}: ${money(values.card)}`,
    `${text('تحويل', 'Transfer')}: ${money(values.transfer)}`,
    `${text('تقسيط', 'Installments')}: ${money(values.bnpl)}`,
    `${text('آجل', 'Credit')}: ${money(values.customer)}`,
    `${text('أخرى', 'Other')}: ${money(values.other)}`
  ].join(' | ');
  const section = (values) => [
    `💰 ${text('المبيعات شاملة الضريبة', 'Sales including tax')}: ${money(values.salesGross)}`,
    `${text('المبيعات قبل الضريبة', 'Sales before tax')}: ${money(values.salesNet)} | ${text('ضريبة المبيعات', 'Sales tax')}: ${money(values.tax)}`,
    payments(values.payments),
    `${text('الإيرادات المحاسبية قبل الضريبة', 'Accounting revenue before tax')}: ${money(values.revenue)}`,
    `📉 ${text('المصروفات', 'Expenses')}: ${money(values.expenses)}`,
    `✅ ${text('الربح / الخسارة المحاسبية', 'Accounting profit / loss')}: ${money(values.profit)}`
  ].join('\n');
  const sections = [
    `📊 ${text('الملخص اليومي', 'Daily summary')} — ${organizationName}`,
    `${text('تاريخ القيد', 'Posting date')}: ${summary.date}`,
    ...summary.branches.map((branch) => `🏢 ${branch.name || text('غير محدد الفرع', 'Unassigned branch')}\n${section(branch)}`),
    `🏢 ${text('إجمالي المنشأة', 'Organization total')}\n${section(summary.totals)}`,
    text('الربح المحاسبي ليس تدفقاً نقدياً؛ المبالغ الآجلة والتقسيط ليست نقداً محصلاً.', 'Accounting profit is not cash flow; credit and installment sales are not cash received.')
  ];
  return sections.join('\n\n');
}

export function formatWhatsAppTemplateParameter(summary, options) {
  return formatWhatsAppSummaryMessage(summary, options).replace(/\s+/g, ' ').trim();
}
