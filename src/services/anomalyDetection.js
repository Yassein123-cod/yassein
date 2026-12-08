export const SPIKE_THRESHOLD_PERCENT = 25;
export const SPIKE_MIN_SAMPLES = 3;
export const SPIKE_WINDOW_MONTHS = 3;
export const TOTAL_TOLERANCE = 0.01;

const ALERT_TYPES = ['duplicate_invoice', 'amount_spike', 'total_mismatch', 'posted_total_mismatch'];
export const PERSISTED_SEVERITIES = ['warning', 'critical'];

const round2 = (value) => Math.round(value * 100) / 100;

function toLatinDigits(value) {
  return String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
}

// "INV-001", "inv 001" and "٠٠١" style variations of one number compare equal; leading zeros are ignored.
export function normalizeInvoiceNumber(value) {
  return toLatinDigits(value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
    .replace(/^0+(?=.)/, '');
}

export function normalizePartyName(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');
}

export function normalizeTaxNumber(value) {
  return toLatinDigits(value).replace(/\D/g, '');
}

export function isSameSupplier(left, right) {
  if (left.id && right.id && left.id === right.id) return true;
  const leftTax = normalizeTaxNumber(left.taxNumber);
  const rightTax = normalizeTaxNumber(right.taxNumber);
  if (leftTax && rightTax) return leftTax === rightTax;
  const leftName = normalizePartyName(left.name);
  const rightName = normalizePartyName(right.name);
  if (!leftName || !rightName) return false;
  if (leftName === rightName) return true;
  const [shorter, longer] = leftName.length <= rightName.length ? [leftName, rightName] : [rightName, leftName];
  return shorter.length >= 5 && longer.includes(shorter);
}

// candidates: [{source, id, reference, date, total, invoiceNumber, supplier:{id,name,taxNumber}}]
export function detectDuplicateInvoices({ invoiceNumber, supplier, candidates }) {
  const wanted = normalizeInvoiceNumber(invoiceNumber);
  if (!wanted) return null;

  const matches = candidates
    .filter((candidate) => normalizeInvoiceNumber(candidate.invoiceNumber) === wanted)
    .map((candidate) => ({
      source: candidate.source,
      id: candidate.id,
      reference: candidate.reference || '',
      date: candidate.date || '',
      total: candidate.total ?? null,
      supplierName: candidate.supplier?.name || '',
      sameSupplier: isSameSupplier(supplier, candidate.supplier || {})
    }));
  if (!matches.length) return null;

  const sameSupplier = matches.some((match) => match.sameSupplier);
  return {
    type: 'duplicate_invoice',
    severity: sameSupplier ? 'critical' : 'warning',
    details: { invoiceNumber: String(invoiceNumber).trim(), sameSupplier, matches: matches.slice(0, 5) }
  };
}

export function detectAmountSpike({ netAmount, baseline, thresholdPercent = SPIKE_THRESHOLD_PERCENT, minSamples = SPIKE_MIN_SAMPLES }) {
  const net = Number(netAmount);
  const average = Number(baseline?.averageAmount);
  const sampleCount = Number(baseline?.sampleCount);
  if (!Number.isFinite(net) || !Number.isFinite(average) || !Number.isFinite(sampleCount)) return null;
  if (sampleCount < minSamples || average <= 0) return null;

  const percentAbove = ((net - average) / average) * 100;
  if (percentAbove <= thresholdPercent) return null;
  return {
    type: 'amount_spike',
    severity: 'warning',
    details: {
      netAmount: round2(net),
      averageAmount: round2(average),
      sampleCount,
      percentAbove: Math.round(percentAbove * 10) / 10,
      windowMonths: SPIKE_WINDOW_MONTHS
    }
  };
}

// Only meaningful when all three figures were printed on the invoice (none derived).
export function detectTotalMismatch({ net, tax, total }) {
  if (![net, tax, total].every((value) => Number.isFinite(Number(value)) && value !== null)) return null;
  const expected = round2(Number(net) + Number(tax));
  const difference = round2(expected - Number(total));
  if (Math.abs(difference) <= TOTAL_TOLERANCE) return null;
  return {
    type: 'total_mismatch',
    severity: 'warning',
    details: { net: round2(Number(net)), tax: round2(Number(tax)), total: round2(Number(total)), expectedTotal: expected, difference }
  };
}

// The total that will be posted (net + the organization's VAT) differs from the invoice's printed total.
export function detectPostedTotalMismatch({ invoiceTotal, postedTotal }) {
  if (invoiceTotal === null || invoiceTotal === undefined || postedTotal === null || postedTotal === undefined) return null;
  const printed = Number(invoiceTotal);
  const posted = Number(postedTotal);
  if (!Number.isFinite(printed) || !Number.isFinite(posted)) return null;
  const difference = round2(posted - printed);
  if (Math.abs(difference) <= TOTAL_TOLERANCE) return null;
  return {
    type: 'posted_total_mismatch',
    severity: 'warning',
    details: { invoiceTotal: round2(printed), postedTotal: round2(posted), difference }
  };
}

export function buildAlerts({ invoiceNumber, supplier, candidates = [], netAmount, baseline, ocr, postedTotal }) {
  const alerts = [
    detectDuplicateInvoices({ invoiceNumber, supplier, candidates }),
    detectAmountSpike({ netAmount, baseline }),
    ocr?.hasAllThree ? detectTotalMismatch({ net: ocr.netAmount, tax: ocr.taxAmount, total: ocr.totalAmount }) : null,
    ocr && ocr.totalAmount !== null ? detectPostedTotalMismatch({ invoiceTotal: ocr.totalAmount, postedTotal }) : null
  ].filter(Boolean);
  const rank = { critical: 0, warning: 1 };
  return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

// Stable text for "has the user already acknowledged exactly these warnings?"
export function alertsSignature(alerts) {
  return alerts.map((alert) => `${alert.type}:${JSON.stringify(alert.details)}`).join('|');
}

export function toPersistedAlerts(alerts) {
  return alerts
    .filter((alert) => PERSISTED_SEVERITIES.includes(alert.severity) && ALERT_TYPES.includes(alert.type))
    .map((alert) => ({ alert_type: alert.type, severity: alert.severity, details: alert.details }));
}

// Localised, human-readable text for both fresh and stored alerts. `money(number)` formats amounts.
export function describeAlert(alert, t, money) {
  const details = alert.details || {};
  switch (alert.type || alert.alert_type) {
    case 'duplicate_invoice': {
      const first = (details.matches || [])[0] || {};
      const where = first.source === 'purchase_invoice'
        ? t('فاتورة مشتريات', 'a purchase invoice')
        : t('سند صرف', 'an expense voucher');
      const reference = first.reference ? ` (${first.reference})` : '';
      return details.sameSupplier
        ? {
          title: t('رقم فاتورة مكرر لنفس المورد', 'Duplicate invoice number for the same supplier'),
          body: t(
            `الرقم «${details.invoiceNumber}» مسجل مسبقاً في ${where}${reference}. تأكد أنها ليست دفعة مزدوجة.`,
            `Number “${details.invoiceNumber}” was already recorded in ${where}${reference}. Make sure this is not a double payment.`
          )
        }
        : {
          title: t('رقم الفاتورة مستخدم مع مورد آخر', 'Invoice number used with another supplier'),
          body: t(
            `الرقم «${details.invoiceNumber}» مسجل مسبقاً${first.supplierName ? ` للمورد ${first.supplierName}` : ''} في ${where}${reference}.`,
            `Number “${details.invoiceNumber}” was already recorded${first.supplierName ? ` for ${first.supplierName}` : ''} in ${where}${reference}.`
          )
        };
    }
    case 'amount_spike':
      return {
        title: t('ارتفاع غير معتاد في قيمة المصروف', 'Unusually high expense amount'),
        body: t(
          `الصافي ${money(details.netAmount)} أعلى بنسبة ${details.percentAbove}% من متوسط هذا البند للفرع خلال آخر ${details.windowMonths} أشهر (${money(details.averageAmount)} من ${details.sampleCount} عمليات).`,
          `The net ${money(details.netAmount)} is ${details.percentAbove}% above this item's branch average over the last ${details.windowMonths} months (${money(details.averageAmount)} from ${details.sampleCount} entries).`
        )
      };
    case 'total_mismatch':
      return {
        title: t('فرق حسابي داخل الفاتورة', 'Arithmetic difference on the invoice'),
        body: t(
          `الصافي ${money(details.net)} + الضريبة ${money(details.tax)} = ${money(details.expectedTotal)} بينما الإجمالي المكتوب ${money(details.total)} (الفرق ${money(details.difference)}).`,
          `Net ${money(details.net)} + tax ${money(details.tax)} = ${money(details.expectedTotal)}, but the printed total is ${money(details.total)} (difference ${money(details.difference)}).`
        )
      };
    case 'posted_total_mismatch':
      return {
        title: t('الإجمالي المرحّل يختلف عن إجمالي الفاتورة', 'Posted total differs from the invoice total'),
        body: t(
          `إجمالي الفاتورة ${money(details.invoiceTotal)} بينما الإجمالي الذي سيُرحَّل ${money(details.postedTotal)} (الفرق ${money(details.difference)}). راجع نسبة الضريبة.`,
          `The invoice total is ${money(details.invoiceTotal)} but the total to be posted is ${money(details.postedTotal)} (difference ${money(details.difference)}). Check the tax rate.`
        )
      };
    default:
      return { title: t('تنبيه مراجعة', 'Review alert'), body: '' };
  }
}
