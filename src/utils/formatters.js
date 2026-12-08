const DEFAULT_NUMBER_OPTIONS = {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
};

function getDateLocale(language) {
  return language === 'ar' ? 'ar-SA-u-nu-latn' : 'en-US';
}

export function formatNumber(value, options = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';

  return new Intl.NumberFormat('en-US', {
    ...DEFAULT_NUMBER_OPTIONS,
    ...options,
    numberingSystem: 'latn'
  }).format(number);
}

export function formatCurrency(value, language = 'ar', options = {}) {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';

  const { currencySymbol, currency = 'SAR', ...numberOptions } = options;
  if (currencySymbol) {
    const amount = formatNumber(number, numberOptions);
    return `${amount} ${language === 'ar' ? currencySymbol : currency}`;
  }
  return new Intl.NumberFormat(getDateLocale(language), {
    style: 'currency',
    currency,
    ...DEFAULT_NUMBER_OPTIONS,
    ...numberOptions,
    numberingSystem: 'latn'
  }).format(number);
}

export function formatDate(value, language = 'ar', options = {}) {
  if (!value) return '—';

  const date = value instanceof Date
    ? value
    : /^\d{4}-\d{2}-\d{2}$/.test(String(value))
      ? new Date(`${value}T00:00:00+03:00`)
      : new Date(value);

  if (Number.isNaN(date.getTime())) return String(value);

  return new Intl.DateTimeFormat(getDateLocale(language), {
    dateStyle: 'medium',
    calendar: 'gregory',
    timeZone: 'Asia/Riyadh',
    ...options,
    numberingSystem: 'latn'
  }).format(date);
}

export function formatDateTime(value, language = 'ar', options = {}) {
  return formatDate(value, language, {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...options
  });
}

export function formatTime(value, language = 'ar', options = {}) {
  if (!value) return '—';

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);

  return new Intl.DateTimeFormat(getDateLocale(language), {
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh',
    ...options,
    numberingSystem: 'latn'
  }).format(date);
}
