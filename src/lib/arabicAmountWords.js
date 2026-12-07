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

export function amountInArabicWords(value) {
  const amount = Math.round(Number(value || 0) * 100) / 100;
  const riyals = Math.floor(amount);
  const halalas = Math.round((amount - riyals) * 100);
  const halalaText = halalas ? ` و${numberToArabicWords(halalas)} هللة` : '';
  return `فقط ${numberToArabicWords(riyals)} ريالاً سعودياً${halalaText} لا غير`;
}
