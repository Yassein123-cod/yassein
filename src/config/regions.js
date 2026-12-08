export const REGIONS = {
  SA: { nameAr: 'السعودية', nameEn: 'Saudi Arabia', currency_code: 'SAR', currency_symbol: 'ر.س', tax_rate: 15, zatca: true },
  EG: { nameAr: 'مصر', nameEn: 'Egypt', currency_code: 'EGP', currency_symbol: 'ج.م', tax_rate: 14, zatca: false },
  AE: { nameAr: 'الإمارات', nameEn: 'United Arab Emirates', currency_code: 'AED', currency_symbol: 'د.إ', tax_rate: 5, zatca: false },
  KW: { nameAr: 'الكويت', nameEn: 'Kuwait', currency_code: 'KWD', currency_symbol: 'د.ك', tax_rate: 0, zatca: false },
  OTHER: { nameAr: 'دولة أخرى', nameEn: 'Other country', currency_code: '', currency_symbol: '', tax_rate: 0, zatca: false }
};

export function regionDefaults(countryCode) {
  const region = REGIONS[countryCode];
  if (!region) throw new Error('Invalid country code');
  return {
    country_code: countryCode,
    currency_code: region.currency_code,
    currency_symbol: region.currency_symbol,
    tax_rate: region.tax_rate
  };
}

export function organizationRegion(org) {
  return {
    country_code: org.country_code ?? 'SA',
    currency_code: org.currency_code ?? org.currency ?? 'SAR',
    currency_symbol: org.currency_symbol ?? 'ر.س',
    tax_rate: Number(org.tax_rate ?? 15)
  };
}

export function currencyLabel(org, language) {
  const region = organizationRegion(org);
  return language === 'ar' ? region.currency_symbol : region.currency_code;
}

export function validRegion(region) {
  return Boolean(REGIONS[region.country_code]) &&
    /^[A-Z]{3}$/.test(region.currency_code.trim()) &&
    Boolean(region.currency_symbol.trim()) &&
    region.tax_rate !== '' &&
    Number.isFinite(Number(region.tax_rate)) &&
    Number(region.tax_rate) >= 0 && Number(region.tax_rate) <= 100;
}
