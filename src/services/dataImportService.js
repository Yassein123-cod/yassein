export const MAX_IMPORT_ROWS = 1000;
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

const IMPORT_SCHEMAS = {
  items: [
    {
      key: 'name',
      aliases: ['name', 'name_ar', 'item', 'item name', 'item or service name', 'اسم الصنف', 'اسم الصنف أو الخدمة', 'اسم المنتج', 'اسم الخدمة', 'الاسم']
    },
    {
      key: 'price',
      aliases: ['price', 'sale price', 'sale_price', 'السعر', 'سعر البيع']
    },
    {
      key: 'category',
      aliases: ['category', 'type', 'item_type', 'التصنيف', 'الفئة', 'النوع']
    },
    {
      key: 'tax',
      aliases: ['tax', 'tax rate', 'tax_rate', 'vat', 'الضريبة', 'نسبة الضريبة']
    }
  ],
  partners: [
    {
      key: 'name',
      aliases: ['name', 'partner name', 'customer/supplier name', 'اسم العميل/المورد', 'اسم العميل', 'اسم المورد', 'الاسم']
    },
    {
      key: 'type',
      aliases: ['type', 'partner type', 'النوع', 'نوع الطرف']
    },
    {
      key: 'phone',
      aliases: ['phone', 'mobile', 'phone number', 'mobile number', 'رقم الجوال', 'الجوال', 'الهاتف']
    },
    {
      key: 'taxNumber',
      aliases: ['tax number', 'tax_number', 'vat number', 'vat_number', 'الرقم الضريبي', 'رقم التسجيل الضريبي']
    }
  ],
  opening: [
    {
      key: 'accountCode',
      aliases: ['account code', 'account_code', 'code', 'رمز الحساب', 'كود الحساب']
    },
    {
      key: 'accountName',
      aliases: ['account name', 'account_name', 'اسم الحساب']
    },
    {
      key: 'debit',
      aliases: ['debit', 'مدين']
    },
    {
      key: 'credit',
      aliases: ['credit', 'دائن']
    }
  ]
};

const TEMPLATE_DEFINITIONS = {
  items: {
    fileName: 'namat-items-template',
    headers: ['اسم الصنف أو الخدمة', 'السعر', 'التصنيف', 'نسبة الضريبة %'],
    headersEn: ['Item or service name', 'Price', 'Category', 'Tax rate %'],
    sample: ['مثال: خدمة استشارة', 150, 'خدمة', 15],
    sampleEn: ['Example: Consulting service', 150, 'service', 15],
    guide: ['املأ ورقة Data واحذف صفوف المثال قبل الرفع.', 'التصنيف المقبول: منتج أو خدمة. السعر يجب أن يكون أكبر من صفر والضريبة بين 0 و100.'],
    guideEn: ['Fill in the Data sheet and remove example rows before uploading.', 'Category must be product or service. Price must be greater than zero and tax must be between 0 and 100.']
  },
  partners: {
    fileName: 'namat-partners-template',
    headers: ['اسم العميل/المورد', 'النوع', 'رقم الجوال', 'الرقم الضريبي'],
    headersEn: ['Customer/supplier name', 'Type', 'Mobile number', 'Tax number'],
    sample: ['مثال: شركة النور', 'مورد', '0501234567', ''],
    sampleEn: ['Example: Al Noor Trading', 'supplier', '0501234567', ''],
    guide: ['الاسم والنوع مطلوبان. يمكن ترك رقم الجوال والرقم الضريبي فارغين.', 'استخدم عميل أو مورد في عمود النوع.'],
    guideEn: ['Name and type are required. Mobile and tax number can be left blank.', 'Use customer or supplier in the type column.']
  },
  opening: {
    fileName: 'namat-opening-balance-template',
    headers: ['رمز الحساب', 'اسم الحساب', 'مدين', 'دائن'],
    headersEn: ['Account code', 'Account name', 'Debit', 'Credit'],
    sample: ['110101', 'الصندوق', 2500, 0],
    sampleEn: ['110101', 'Cash drawer', 2500, 0],
    guide: ['أدخل رمز الحساب الموجود في دليل حسابات نمط واسم الحساب من ميزان المراجعة السابق.', 'أدخل مبلغاً في المدين أو الدائن لكل صف، وتأكد من تساوي إجمالي الطرفين.'],
    guideEn: ['Use account codes from the Namat chart of accounts and account names from your previous trial balance.', 'Enter an amount on either debit or credit for each row and ensure both totals balance.']
  }
};

function localizedText(language, arabicText, englishText) {
  return language === 'en' ? englishText : arabicText;
}

function normalizeHeader(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '');
}

function normalizeDigits(value) {
  return String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x6f0));
}

function parseAmount(value) {
  const normalized = normalizeDigits(value)
    .trim()
    .replace(/[٬,]/g, '')
    .replace(/٫/g, '.')
    .replace(/[^\d.+-]/g, '');
  if (!normalized || !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const amount = Number(normalized);
  if (!Number.isFinite(amount) || amount < 0 || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) {
    return null;
  }
  return amount;
}

function parseItemType(value) {
  const normalized = normalizeHeader(value);
  if (['service', 'services', 'خدمة', 'خدمات'].includes(normalized)) return 'service';
  if (['product', 'products', 'item', 'goods', 'منتج', 'منتجات', 'سلعة', 'بضاعة'].includes(normalized)) {
    return 'product';
  }
  return null;
}

function parsePartnerType(value) {
  const normalized = normalizeHeader(value);
  if (['customer', 'client', 'عميل', 'عملاء'].includes(normalized)) return 'customer';
  if (['supplier', 'vendor', 'مورد', 'موردين', 'موردون'].includes(normalized)) return 'supplier';
  return null;
}

function getWorksheet(workbook, language) {
  const dataSheetName = workbook.SheetNames.find((name) =>
    ['data', 'البيانات'].includes(normalizeHeader(name))
  );
  const sheetName = dataSheetName || workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error(localizedText(language, 'الملف لا يحتوي على أوراق بيانات.', 'The workbook contains no data sheets.'));
  }
  return workbook.Sheets[sheetName];
}

function findHeaderRow(grid, schema, language) {
  const aliasSets = schema.map((field) => new Set(field.aliases.map(normalizeHeader)));
  const maxHeaderScan = Math.min(grid.length, 25);
  for (let rowIndex = 0; rowIndex < maxHeaderScan; rowIndex += 1) {
    const headerIndexes = schema.map((field, fieldIndex) =>
      grid[rowIndex].findIndex((cell) => aliasSets[fieldIndex].has(normalizeHeader(cell)))
    );
    if (headerIndexes.every((columnIndex) => columnIndex >= 0)) {
      return { rowIndex, headerIndexes };
    }
  }
  throw new Error(localizedText(
    language,
    'لم يتم العثور على صف العناوين المطلوبة. استخدم قالب الاستيراد أو تحقق من أسماء الأعمدة.',
    'Required column headers were not found. Use the template or check the column names.'
  ));
}

function isBlankRow(values) {
  return values.every((value) => String(value ?? '').trim() === '');
}

function resolveAccount(accounts, code) {
  const normalizedCode = normalizeDigits(code).trim().replace(/\.0$/, '');
  const matchingAccounts = accounts.filter((account) => String(account.code).trim() === normalizedCode);
  return matchingAccounts.length === 1 ? matchingAccounts[0] : null;
}

function convertRow(type, values, rowNumber, accounts, language) {
  const errors = [];
  const message = (arabicText, englishText) => localizedText(language, arabicText, englishText);
  if (type === 'items') {
    const name = String(values.name ?? '').trim();
    const salePrice = parseAmount(values.price);
    const taxRate = parseAmount(values.tax);
    const itemType = parseItemType(values.category);
    if (!name) errors.push(message('اسم الصنف مطلوب.', 'Item name is required.'));
    if (salePrice === null || salePrice <= 0) errors.push(message(
      'السعر يجب أن يكون أكبر من صفر وبدقتين عشريتين كحد أقصى.',
      'Price must be greater than zero with no more than two decimal places.'
    ));
    if (taxRate === null || taxRate > 100) errors.push(message(
      'نسبة الضريبة يجب أن تكون بين 0 و100.',
      'Tax rate must be between 0 and 100.'
    ));
    if (!itemType) errors.push(message(
      'التصنيف يجب أن يكون منتجاً أو خدمة.',
      'Category must be product or service.'
    ));
    return { rowNumber, name, salePrice, taxRate, itemType, errors };
  }

  if (type === 'employees') {
    const fullName = String(values.fullName ?? '').trim();
    const jobTitle = String(values.jobTitle ?? '').trim() || message('موظف', 'Employee');
    const salary = parseAmount(values.salary);
    const branchName = String(values.branchName ?? '').trim();
    if (!fullName) errors.push(message('اسم الموظف مطلوب.', 'Employee name is required.'));
    if (salary === null || salary < 0) errors.push(message(
      'الراتب الأساسي يجب أن يكون رقماً غير سالب بدقتين عشريتين كحد أقصى.',
      'Basic salary must be a non-negative number with up to two decimal places.'
    ));
    return {
      rowNumber,
      fullName,
      jobTitle,
      salary,
      branchName,
      errors
    };
  }

  if (type === 'partners') {
    const name = String(values.name ?? '').trim();
    const partnerType = parsePartnerType(values.type);
    if (!name) errors.push(message('اسم العميل أو المورد مطلوب.', 'Customer or supplier name is required.'));
    if (!partnerType) errors.push(message('النوع يجب أن يكون عميل أو مورد.', 'Type must be customer or supplier.'));
    return {
      rowNumber,
      name,
      partnerType,
      phone: String(values.phone ?? '').trim(),
      taxNumber: String(values.taxNumber ?? '').trim(),
      errors
    };
  }

  const accountCode = normalizeDigits(values.accountCode).trim().replace(/\.0$/, '');
  const accountName = String(values.accountName ?? '').trim();
  const debit = String(values.debit ?? '').trim() ? parseAmount(values.debit) : 0;
  const credit = String(values.credit ?? '').trim() ? parseAmount(values.credit) : 0;
  const account = resolveAccount(accounts, accountCode);
  if (!accountCode) errors.push(message('رمز الحساب مطلوب.', 'Account code is required.'));
  else if (!account) errors.push(message(
    'رمز الحساب غير موجود أو غير فريد في دليل حسابات المنشأة.',
    'Account code was not found or is not unique in this organization’s chart.'
  ));
  if (!accountName) errors.push(message('اسم الحساب مطلوب.', 'Account name is required.'));
  if (debit === null || credit === null) errors.push(message(
    'أدخل مبالغ صحيحة بدقتين عشريتين كحد أقصى.',
    'Enter valid amounts with no more than two decimal places.'
  ));
  else if ((debit > 0) === (credit > 0)) errors.push(message(
    'يجب إدخال مبلغ في المدين أو الدائن فقط.',
    'Enter an amount on either debit or credit, but not both.'
  ));
  return {
    rowNumber,
    accountCode,
    accountName,
    account,
    debit,
    credit,
    debitCents: debit === null ? 0 : Math.round(debit * 100),
    creditCents: credit === null ? 0 : Math.round(credit * 100),
    errors
  };
}

export async function parseImportWorkbook(arrayBuffer, type, accounts = [], language = 'ar') {
  const XLSX = await import('xlsx');
  const workbook = XLSX.read(arrayBuffer, {
    type: 'array',
    cellDates: false,
    cellFormula: false,
    WTF: false
  });
  const worksheet = getWorksheet(workbook, language);
  const grid = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: '', raw: false });
  const schema = IMPORT_SCHEMAS[type];
  if (!schema) {
    throw new Error(localizedText(language, 'نوع الاستيراد غير مدعوم.', 'Unsupported import type.'));
  }
  const { rowIndex, headerIndexes } = findHeaderRow(grid, schema, language);
  const dataRows = grid
    .slice(rowIndex + 1)
    .map((row, index) => ({
      values: Object.fromEntries(schema.map((field, fieldIndex) => [
        field.key,
        row[headerIndexes[fieldIndex]] ?? ''
      ])),
      rowNumber: rowIndex + index + 2
    }))
    .filter(({ values }) => !isBlankRow(Object.values(values)));

  if (!dataRows.length) {
    throw new Error(localizedText(language, 'لا توجد صفوف بيانات للاستيراد.', 'There are no data rows to import.'));
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(localizedText(
      language,
      `الحد الأقصى للاستيراد ${MAX_IMPORT_ROWS} صف لكل ملف.`,
      `The maximum import size is ${MAX_IMPORT_ROWS} rows per file.`
    ));
  }
  return dataRows.map(({ values, rowNumber }) => convertRow(type, values, rowNumber, accounts, language));
}

function addWorksheet(workbook, name, rows, widths) {
  const worksheet = XLSX.utils.aoa_to_sheet(rows);
  worksheet['!cols'] = widths.map((wch) => ({ wch }));
  worksheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(widths.length - 1)}1` };
  XLSX.utils.book_append_sheet(workbook, worksheet, name);
}

export async function downloadImportTemplate(type, language) {
  const XLSX = await import('xlsx');
  const definition = TEMPLATE_DEFINITIONS[type];
  if (!definition) {
    throw new Error(localizedText(language, 'نوع القالب غير مدعوم.', 'Unsupported template type.'));
  }
  const isEnglish = language === 'en';
  const workbook = XLSX.utils.book_new();
  const headers = isEnglish ? definition.headersEn : definition.headers;
  const sample = isEnglish ? definition.sampleEn : definition.sample;
  const guide = isEnglish ? definition.guideEn : definition.guide;

  addWorksheet(workbook, 'Data', [headers], headers.map((header) => Math.max(18, header.length + 4)));
  addWorksheet(workbook, 'Example', [headers, sample], headers.map((header) => Math.max(18, header.length + 4)));
  addWorksheet(
    workbook,
    isEnglish ? 'Instructions' : 'تعليمات',
    [
      [isEnglish ? 'Namat Cloud ERP - Import template' : 'نظام نمط السحابي - قالب الاستيراد'],
      ...guide.map((instruction, index) => [`${index + 1}. ${instruction}`]),
      [isEnglish ? 'Fill the Data sheet. Example rows are for reference only.' : 'املأ ورقة Data فقط. صف المثال للشرح ولا يتم استيراده.']
    ],
    [100]
  );
  XLSX.writeFile(workbook, `${definition.fileName}-${language}.xlsx`);
}
