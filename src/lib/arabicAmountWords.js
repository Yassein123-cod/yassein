const ONES = [
  '',
  'واحد',
  'اثنان',
  'ثلاثة',
  'أربعة',
  'خمسة',
  'ستة',
  'سبعة',
  'ثمانية',
  'تسعة'
];
const TEENS = [
  'عشرة',
  'أحد عشر',
  'اثنا عشر',
  'ثلاثة عشر',
  'أربعة عشر',
  'خمسة عشر',
  'ستة عشر',
  'سبعة عشر',
  'ثمانية عشر',
  'تسعة عشر'
];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = [
  '',
  'مائة',
  'مائتان',
  'ثلاثمائة',
  'أربعمائة',
  'خمسمائة',
  'ستمائة',
  'سبعمائة',
  'ثمانمائة',
  'تسعمائة'
];

const ENGLISH_ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen'
];
const ENGLISH_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function underThousandToArabic(number) {
  const parts = [];
  const hundreds = Math.floor(number / 100);
  const remainder = number % 100;
  if (hundreds) parts.push(HUNDREDS[hundreds]);
  if (remainder >= 10 && remainder < 20) {
    parts.push(TEENS[remainder - 10]);
  } else {
    const ones = remainder % 10;
    const tens = Math.floor(remainder / 10);
    if (ones) parts.push(ONES[ones]);
    if (tens) parts.push(TENS[tens]);
  }
  return parts.join(' و');
}

function underThousandToEnglish(number) {
  const parts = [];
  const hundreds = Math.floor(number / 100);
  const remainder = number % 100;
  if (hundreds) {
    parts.push(`${ENGLISH_ONES[hundreds]} hundred`);
    if (remainder) parts.push('and');
  }
  if (remainder < 20) {
    if (remainder) parts.push(ENGLISH_ONES[remainder]);
  } else {
    const tens = Math.floor(remainder / 10);
    const ones = remainder % 10;
    parts.push(ones ? `${ENGLISH_TENS[tens]}-${ENGLISH_ONES[ones]}` : ENGLISH_TENS[tens]);
  }
  return parts.join(' ');
}

function numberToArabicWords(number) {
  if (!number) return 'صفر';
  const groups = [
    { value: 1000000000, one: 'مليار', two: 'ملياران', plural: 'مليارات', singular: 'ملياراً' },
    { value: 1000000, one: 'مليون', two: 'مليونان', plural: 'ملايين', singular: 'مليوناً' },
    { value: 1000, one: 'ألف', two: 'ألفان', plural: 'آلاف', singular: 'ألفاً' },
    { value: 1, one: '', two: '', plural: '' }
  ];
  let remainder = number;
  const parts = [];

  groups.forEach((group) => {
    const count = Math.floor(remainder / group.value);
    if (!count) return;
    remainder %= group.value;
    if (group.value === 1) {
      parts.push(underThousandToArabic(count));
    } else if (count === 1) {
      parts.push(group.one);
    } else if (count === 2) {
      parts.push(group.two);
    } else if (count <= 10) {
      parts.push(`${underThousandToArabic(count)} ${group.plural}`);
    } else {
      parts.push(`${underThousandToArabic(count)} ${group.singular}`);
    }
  });

  return parts.join(' و');
}

function numberToEnglishWords(number) {
  if (!number) return ENGLISH_ONES[0];
  const groups = [
    { value: 1000000000, label: 'billion' },
    { value: 1000000, label: 'million' },
    { value: 1000, label: 'thousand' },
    { value: 1, label: '' }
  ];
  let remainder = number;
  const parts = [];

  groups.forEach((group) => {
    const count = Math.floor(remainder / group.value);
    if (!count) return;
    remainder %= group.value;
    const words = underThousandToEnglish(count);
    parts.push(group.label ? `${words} ${group.label}` : words);
  });

  return parts.join(' ');
}

export function amountInArabicWords(value) {
  const amount = Math.round(Number(value || 0) * 100) / 100;
  const riyals = Math.floor(amount);
  const halalas = Math.round((amount - riyals) * 100);
  const halalaText = halalas ? ` و${numberToArabicWords(halalas)} هللة` : '';
  return `فقط ${numberToArabicWords(riyals)} ريالاً سعودياً${halalaText} لا غير`;
}

export function amountInEnglishWords(value) {
  const minorUnits = Math.round(Number(value || 0) * 100);
  const absoluteMinorUnits = Math.abs(minorUnits);
  const riyals = Math.floor(absoluteMinorUnits / 100);
  const halalas = absoluteMinorUnits % 100;
  const currency = riyals === 1 ? 'Saudi riyal' : 'Saudi riyals';
  const parts = [`Only ${numberToEnglishWords(riyals)} ${currency}`];

  if (halalas) {
    parts.push('and', `${numberToEnglishWords(halalas)} ${halalas === 1 ? 'halala' : 'halalas'}`);
  }

  const words = parts.join(' ');
  return `${minorUnits < 0 ? 'Minus ' : ''}${words} only`;
}

export function amountInWords(value, language, org) {
  if (org && (org.currency_code ?? org.currency ?? 'SAR') !== 'SAR') {
    const minorUnits = Math.round(Math.abs(Number(value)) * 100);
    const whole = Math.floor(minorUnits / 100);
    const fraction = minorUnits % 100;
    const label = language === 'en' ? org.currency_code : org.currency_symbol;
    if (language === 'en') {
      return `Only ${numberToEnglishWords(whole)} ${label}${fraction ? ` and ${fraction}/100` : ''} only`;
    }
    return `فقط ${numberToArabicWords(whole)} ${label}${fraction ? ` و${fraction}/100` : ''} لا غير`;
  }
  return language === 'en' ? amountInEnglishWords(value) : amountInArabicWords(value);
}
