const GEMINI_API_KEY = import.meta.env?.VITE_GEMINI_API_KEY;
const GEMINI_MODEL = 'gemini-2.5-flash';

function normalizeDigits(value) {
  return String(value)
    .replace(/[٠-٩]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(digit)))
    .replace(/٫/g, '.')
    .replace(/٬/g, ',');
}

export function normalizeArabic(value) {
  return normalizeDigits(String(value ?? '').normalize('NFKC'))
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ء/g, '')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/(^|\s)ل(?=حساب|صندوق|بنك|عميل)/g, '$1ل ')
    .replace(/حساب(?=الصندوق|الصناديق|البنك|البنوك|العميل|العملاء)/g, 'حساب ')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseAmount(value) {
  let normalized = value.replace(/\s/g, '');
  if (normalized.includes(',') && !normalized.includes('.')) {
    normalized = /,\d{1,2}$/.test(normalized)
      ? normalized.replace(',', '.')
      : normalized.replace(/,/g, '');
  } else {
    normalized = normalized.replace(/,/g, '');
  }
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

export function parseStandaloneAmount(value) {
  const normalized = normalizeDigits(String(value ?? '').trim())
    .replace(/(?:ر\.?\s*س|ريال(?:\s*سعودي)?|sar)$/i, '')
    .trim();
  if (!/^\d[\d,.]*$/.test(normalized)) return null;
  return parseAmount(normalized);
}

function extractTrailingAmount(message) {
  const normalizedMessage = normalizeDigits(message);
  const match = normalizedMessage.match(
    /(?:^|\s)(\d[\d,.]*)(?:\s*(?:ر\.?\s*س|ريال(?:\s*سعودي)?|sar))?\s*$/i
  );
  if (!match) return null;

  const amount = parseAmount(match[1]);
  if (amount === null) return null;

  const amountStart = match.index + match[0].indexOf(match[1]);
  return {
    amount,
    textWithoutAmount: message.slice(0, amountStart).trim()
  };
}

function extractAmount(message) {
  const rawMessage = String(message ?? '');
  const digitNormalizedMessage = normalizeDigits(rawMessage);
  const match = digitNormalizedMessage.match(/\d[\d,.]*/);
  if (!match) {
    return {
      amount: null,
      textWithoutAmount: normalizeArabic(rawMessage),
      rawTextWithoutAmount: rawMessage.trim()
    };
  }

  const amount = parseAmount(match[0]);
  if (amount === null) {
    return {
      amount: null,
      textWithoutAmount: normalizeArabic(rawMessage),
      rawTextWithoutAmount: rawMessage.trim()
    };
  }

  const start = match.index;
  const rawTextWithoutAmount = `${rawMessage.slice(0, start)} ${rawMessage.slice(start + match[0].length)}`
    .replace(/\s+/g, ' ')
    .trim();
  return {
    amount,
    textWithoutAmount: normalizeArabic(rawTextWithoutAmount),
    rawTextWithoutAmount
  };
}

function stripCommandWords(value) {
  return value
    .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|ابي|ابغى|ابغا|اريد)\s*)?(?:افتح|انشئ|انشي|انشاء|اضف|اضيف|اضافه|ضيف|سجل|اعمل|اصرف|رحل|نفذ|هات|add|create|new|record|open)\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripActionPrefix(value) {
  return value
    .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|ابي|ابغى|ابغا|اريد)\s+(?:(?:أضف|اضف|أضيف|اضيف|ضيف|سجل)\s*)?|أضف|اضف|أضيف|اضيف|ضيف|إضافة|اضافة|أنشئ|انشئ|انشي|إنشاء|انشاء|سجل|سجّل|أريد|اريد|عايز|ابي|ابغى|ابغا|هات|add|create|new|record)\s*/i, '')
    .replace(/^(?:لي\s*)?(?:صنف|منتج|خدمة|خدمه|item|product|service)\s*/i, '')
    .replace(/^(?:جديد(?:ة|ه)?\s*)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Best-effort extraction for "add a customer/supplier named X, phone Y" style requests,
// used only by the offline fallback parser (Gemini handles the full range of phrasing).
function extractPartnerDetails(text, nounPattern) {
  const stripped = stripActionPrefix(text).replace(nounPattern, ' ').replace(/\s+/g, ' ').trim();
  const digitsOnly = normalizeDigits(stripped);
  const phoneMatch = digitsOnly.match(/\d{7,15}/);
  let name = stripped;
  if (phoneMatch) {
    const phoneIndex = digitsOnly.indexOf(phoneMatch[0]);
    name = stripped.slice(0, phoneIndex);
  }
  name = name
    .replace(/(?:اسمه|اسمها|باسم|اسم|name|رقمه|رقمها|جواله|جوالها|هاتفه|phone|tel)\s*[:#]?\s*/ig, ' ')
    .replace(/[،,;؛]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, phone: phoneMatch ? phoneMatch[0] : '' };
}

export function isAssistantQuestion(message) {
  const text = normalizeArabic(message);
  return /[؟?][!.؟?]*\s*$/.test(text) ||
    /^(?:(?:لو سمحت|من فضلك)\s+)?(?:يعني\s*(?:ايه|اي|شو|ماذا)|(?:عايز|ابي|ابغى|اريد)\s+(?:اعرف|افهم|اسال)|ما(?:\s|$)|ماذا(?:\s|$)|ايه(?:\s|$)|ايش(?:\s|$)|شو(?:\s|$)|وش(?:\s|$)|اشرح(?:\s|$)|وضح(?:\s|$)|كيف(?:\s|$)|كيفيه(?:\s|$)|طريقه(?:\s|$)|ازاي(?:\s|$)|شلون(?:\s|$)|ليه(?:\s|$)|لماذا(?:\s|$)|كم(?:\s|$)|بكم(?:\s|$)|اين(?:\s|$)|متي(?:\s|$)|الفرق\s+بين|هل(?:\s|$)|what\b|how\b|why\b|explain\b|describe\b)/i.test(text);
}

function isExplicitItemRequest(normalized) {
  return /(?:^|\s)(?:اضف|اضيف|اضافه|ضيف|سجل|انشئ|انشي|انشاء|add|create|record)(?=\s|$)/i.test(normalized);
}

function shortPricedItem(message) {
  const extracted = extractTrailingAmount(message);
  if (!extracted) return null;
  const name = stripActionPrefix(extracted.textWithoutAmount).replace(/[،,;؛]+$/g, '').trim();
  return name.length >= 2 && name.length <= 60 && name.split(/\s+/).length <= 6 && !/\d/.test(normalizeDigits(name))
    ? { name, amount: extracted.amount }
    : null;
}

const ACCOUNTING_KNOWLEDGE = [
  {
    match: /(?:القيد\s*المزدوج|قيد\s*مزدوج|المحاسبه\s*المزدوجه|double[\s-]*entry)/i,
    ar: 'القيد المزدوج يسجل كل عملية في حسابين أو أكثر، بحيث يتساوى إجمالي المدين مع إجمالي الدائن.',
    en: 'Double-entry accounting records each transaction in at least two accounts, with total debits equal to total credits.'
  },
  {
    match: /(?:مدين|دائن|debit|credit)/i,
    ar: 'المدين والدائن جانبا القيد المحاسبي: تزيد الأصول والمصروفات عادةً بالمدين، وتزيد الالتزامات وحقوق الملكية والإيرادات بالدائن.',
    en: 'Debit and credit are the two sides of an entry: assets and expenses generally increase with debits, while liabilities, equity, and revenue increase with credits.'
  },
  {
    match: /(?:ميزان\s*(?:المراجعه|مراجعه)|trial\s*balance)/i,
    ar: 'ميزان المراجعة يعرض أرصدة الحسابات للتحقق من تساوي إجمالي المدين والدائن؛ توازنه لا يضمن خلو جميع القيود من الأخطاء.',
    en: 'A trial balance lists account balances to check that debits equal credits; balancing does not guarantee that all entries are error-free.'
  },
  {
    match: /(?:قائمه\s*الدخل|قايمه\s*الدخل|income\s*statement|profit\s*and\s*loss)/i,
    ar: 'قائمة الدخل تعرض الإيرادات والمصروفات خلال فترة محددة، والفرق بينهما يمثل صافي الربح أو الخسارة.',
    en: 'The income statement shows revenue and expenses for a period; their difference is net profit or loss.'
  },
  {
    match: /(?:الميزانيه\s*العموميه|الميزانيه|المركز\s*المالي|balance\s*sheet)/i,
    ar: 'الميزانية العمومية تعرض الأصول والالتزامات وحقوق الملكية في تاريخ معين؛ الأصول تساوي الالتزامات زائد حقوق الملكية.',
    en: 'The balance sheet shows assets, liabilities, and equity at a specific date; assets equal liabilities plus equity.'
  },
  {
    match: /(?:الفوتره\s*الالكترونيه|الفواتير\s*الالكترونيه|فاتوره\s*الكترونيه|زاتكا|هيئه\s*الزكاه|zatca|e-?invoic)/i,
    ar: 'الفوترة الإلكترونية لدى زاتكا: المرحلة الأولى للإصدار الإلكتروني وحفظ الفواتير وفق المتطلبات، والثانية لربط النظام بالهيئة وتبادل الفواتير إلكترونياً حسب نوع الفاتورة.',
    en: 'ZATCA e-invoicing has an electronic issuance phase and an integration phase for exchanging invoices with the authority according to invoice type.'
  },
  {
    match: /(?:ضريب(?:ه|ة)?\s*(?:القيمه\s*المضافه|المبيعات)|القيمه\s*المضافه|vat|value.added\s*tax)/i,
    ar: 'المعدل الأساسي لضريبة القيمة المضافة في السعودية هو 15%، مع وجود توريدات معفاة أو خاضعة لنسبة صفرية وفق الأنظمة.',
    en: 'Saudi Arabia’s standard VAT rate is 15%; exemptions and zero-rated supplies may apply under the rules.'
  },
  {
    match: /(?:زكاه|الزكاه|zakat)/i,
    ar: 'الزكاة تبلغ عادةً 2.5% من الوعاء الزكوي المستحق عن الحول، وليس من المبيعات مباشرة؛ تختلف التفاصيل بحسب الحالة والأنظمة.',
    en: 'Zakat is generally 2.5% of the eligible zakat base for the relevant year, not of sales directly; the applicable rules depend on the circumstances.'
  },
  {
    match: /(?:محاسب(?:ه|ي|ه)?|accounting)/i,
    ar: 'المحاسبة هي تسجيل وتصنيف وتلخيص العمليات المالية لإعداد تقارير تساعد على معرفة أداء المنشأة ومركزها المالي.',
    en: 'Accounting records, classifies, and summarizes financial transactions to report a business’s performance and financial position.'
  }
];

function answerAccountingQuestion(normalized) {
  const answer = ACCOUNTING_KNOWLEDGE.find((entry) => entry.match.test(normalized));
  return answer ? { type: 'knowledge', reply: answer.ar, replyEn: answer.en } : null;
}

function classifyQuestion(text, normalized) {
  const asksForFigures = /(?:كم|اجمالي|مجموع|صافي|ارصد(?:ه|تي)|رصيد|how\s+much|total|balance|show)/i.test(normalized);
  const financialFigures = /(?:ايراد|مصروف|ربح|سيوله|ارصده|رصيد|revenue|expenses|profit|balance)/i.test(normalized);
  if (asksForFigures && financialFigures && !/(?:ما\s*(?:هو|هي|معني)|يعني|الفرق|اشرح|وضح|what\s+is)/i.test(normalized)) {
    return { type: 'financial-query' };
  }
  const knowledge = answerAccountingQuestion(normalized);
  const asksHow = /^(?:(?:لو سمحت|من فضلك)\s+)?(?:كيف|طريقه|كيفيه|ازاي|شلون|how|where)/i.test(normalized);
  const asksToExplain = /^(?:(?:لو سمحت|من فضلك)\s+)?(?:اشرح|وضح|explain|describe)/i.test(normalized);
  if ((asksHow || (asksToExplain && !knowledge)) && /(?:نقاط?\s*البيع|نقطه\s*البيع|فواتير|فاتوره|مصروف|سند|تقرير|تقارير|قائمه\s*الدخل|قايمه\s*الدخل|خدمه|صنف|منتج|pos|invoice|expense|report|service|item)/i.test(normalized)) {
    return { type: 'guide', query: text };
  }
  return knowledge || { type: 'unknown-question' };
}

export function parseLocalAssistantIntent(message) {
  const text = String(message || '').trim();
  const normalized = normalizeArabic(text);
  if (!text) return { type: 'unknown' };

  if (isAssistantQuestion(text)) return classifyQuestion(text, normalized);

  if (/^(?:مرحبا|هلا|اهلا|السلام عليكم|صباح الخير|مساء الخير|hi|hello)$/i.test(normalized)) {
    return { type: 'greeting' };
  }

  const wantsPrint = /(?:^|\s)(?:اطبع|طباعه|print)(?:\s|$)/i.test(normalized);
  const incomeStatementRequested = /(?:(?:ال)?قايمه\s*الدخل|income\s*statement)/i.test(normalized);
  const trialBalanceRequested = /(?:ميزان\s*(?:المراجعه|مراجعه)|trial\s*balance)/i.test(normalized);
  if (incomeStatementRequested || trialBalanceRequested) {
    const reportTab = incomeStatementRequested ? 'income-statement' : 'trial-balance';
    return {
      type: wantsPrint ? 'print-report' : 'report-navigation',
      reportTab
    };
  }

  if (wantsPrint && /(?:موشرات|موشر|ملخص|dashboard|summary)/i.test(normalized)) {
    return { type: 'print-report', reportTab: 'summary' };
  }
  if (wantsPrint && /(?:تقرير|report)/i.test(normalized)) {
    return { type: 'print-report', reportTab: null };
  }

  const createVerb = /(?:^|\s)(?:اضف|اضيف|اضافه|ضيف|سجل|انشئ|انشي|انشاء|افتح|اعمل|نفذ|رحل|create|add|record|open)(?=\s|$)/i.test(normalized);
  const mutationVerb = /(?:^|\s)(?:اضف|اضيف|اضافه|ضيف|سجل|انشئ|انشي|انشاء|اعمل|نفذ|رحل|اصرف|create|add|record)(?=\s|$)/i.test(normalized);
  const payrollRequested = /(?:مسير\s*رواتب|رواتب\s*الموظفين|اصرف\s*رواتب|payroll)/i.test(normalized);
  if (payrollRequested && (mutationVerb || /(?:اصرف\s*رواتب|اعمل\s*مسير)/i.test(normalized))) {
    return { type: 'post-payroll' };
  }

  if (/(?:مبيعات|بيع|ايراد|sales|revenue)/i.test(normalized) && (mutationVerb || /\d/.test(normalizeDigits(text)))) {
    const extracted = extractAmount(text);
    const asksCash = /(?:صندوق|الصندوق|نقد|كاش|cash)/i.test(normalized);
    const asksBank = /(?:بنك|البنك|شبكه|مدي|فيزا|card|bank)/i.test(normalized);
    const paymentMethod = /(?:عميل|العملا|اجل|ذمم)/i.test(normalized)
      ? 'customer'
      : /(?:تابي|تمارا|تقسيط|bnpl)/i.test(normalized)
      ? 'bnpl'
      : asksBank !== asksCash && asksBank
      ? 'card'
      : asksBank !== asksCash && asksCash
      ? 'cash'
      : null;
    const description = extracted.rawTextWithoutAmount
      .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|أريد|اريد)\s*)?(?:سجل|سجلي|أنشئ|انشئ|انشي|إنشاء|انشاء|أضف|اضف|أضيف|اضيف|ضيف|اعمل|نفذ|رحل|create|add|record)\s*/i, '')
      .replace(/(?:قيد|مبيعات|المبيعات|بيع|إيراد|الايراد|ايراد|sales|revenue)/gi, ' ')
      .replace(/(?:ل\s*)?حساب\s*(?:ال)?(?:الصندوق|صندوق|البنك|بنك|العميل|عميل|نقد|شبكة|مدى|فيزا)|(?:ال)?(?:الصندوق|صندوق|البنك|بنك|العميل|عميل|كاش|نقد|شبكة|مدى|فيزا|تابي|تمارا|تقسيط)/gi, ' ')
      .replace(/(?:^|\s)أو(?:\s|$)/g, ' ')
      .replace(/(?:^|\s)(?:آجل|أجل|اجل|لل|ل|على|في)(?=\s|$)/g, ' ')
      .replace(/(?:ريال(?:\s*سعودي)?|ر\.?\s*س|sar)/gi, ' ')
      .replace(/^(?:في|على|لحساب)\s*/i, '')
      .replace(/\s+/g, ' ')
      .trim();

    return {
      type: 'add-sale',
      amount: extracted.amount,
      description: description || 'مبيعات',
      paymentMethod
    };
  }

  const commandRemainder = stripCommandWords(normalized);
  if (mutationVerb && /^(?:فرع|branch)(?:\s|$)/i.test(commandRemainder)) {
    const branchMatch = text.match(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|أريد|اريد)\s*)?(?:اضف|أضف|اضيف|أضيف|ضيف|سجل|انشئ|انشي|أنشئ|إنشاء|انشاء|create|add|record)\s+(?:فرع|branch)\s+(.+)$/i);
    const branchName = branchMatch?.[1]?.trim() || '';
    return branchName
      ? { type: 'add-branch', branchName, city: branchName }
      : { type: 'clarify', prompt: 'branch-name' };
  }

  if (mutationVerb && /(?:موظف|موظفه|عامل|عامله|employee|worker)/i.test(normalized)) {
    const extracted = extractAmount(text);
    const role = /(?:عامل|عامله|worker)/i.test(normalized) ? 'عامل' : 'موظف';
    const employeeName = extracted.rawTextWithoutAmount
      .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|أريد|اريد)\s*)?(?:ضيف|أضف|اضف|أضيف|اضيف|سجل|انشئ|انشي|أنشئ|إنشاء|اضافه|add|create|record)\s*/i, '')
      .replace(/(?:موظف|موظفة|موظفه|عامل|عاملة|عامله|employee|worker|راتب|الراتب|أجر|اجر|salary|monthly)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return employeeName
      ? {
          type: 'add-employee',
          employeeName,
          jobTitle: role,
          salary: extracted.amount
        }
      : { type: 'clarify', prompt: 'employee-name' };
  }

  if (mutationVerb && /(?:عميل|عملا|customer)/i.test(normalized) &&
      !/(?:كشف|قائمه|تقرير|دليل|سجل\s*العملا)/i.test(normalized)) {
    const partner = extractPartnerDetails(text, /(?:عميل|عملاء|customer)/i);
    return { type: 'add-customer', name: partner.name, phone: partner.phone, taxNumber: '' };
  }

  if (mutationVerb && /(?:مورد|موردين|supplier|vendor)/i.test(normalized) &&
      !/(?:كشف|قائمه|تقرير|دليل|سجل\s*الموردين)/i.test(normalized)) {
    const partner = extractPartnerDetails(text, /(?:مورد|موردين|supplier|vendor)/i);
    return { type: 'add-supplier', name: partner.name, phone: partner.phone, taxNumber: '' };
  }

  if (createVerb && /^(?:حساب|صندوق|بنك|bank|account|cash)(?:\s|$)/i.test(commandRemainder)) {
    const accountKind = /(?:صندوق|نقد|cash)/i.test(normalized)
      ? 'cash'
      : /(?:بنك|bank)/i.test(normalized)
      ? 'bank'
      : null;
    const accountType = accountKind
      ? 'asset'
      : /(?:مصروف|expense)/i.test(normalized)
      ? 'expense'
      : /(?:ايراد|revenue)/i.test(normalized)
      ? 'revenue'
      : /(?:خصم|التزام|liabilit)/i.test(normalized)
      ? 'liability'
      : /(?:ملكيه|راس\s*المال|equity)/i.test(normalized)
      ? 'equity'
      : /(?:اصل|asset)/i.test(normalized)
      ? 'asset'
      : null;
    const branchName = text.match(/فرع\s+(.+)$/i)?.[1]?.trim() || null;
    const accountName = text
      .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:(?:عايز|أريد|اريد)\s*)?(?:افتح|انشئ|انشي|أنشئ|إنشاء|أضف|اضف|أضيف|اضيف|ضيف|سجل|create|add|open)\s*/i, '')
      .replace(/^(?:(?:ال)?حساب\s*)?(?:(?:ال)?(?:صندوق|بنك|account|bank|cash)\s*)?/i, '')
      .replace(/\s+فرع\s+.+$/i, '')
      .replace(/\s+/g, ' ')
      .trim();
    return accountName || (accountKind === 'cash' && branchName)
      ? {
          type: 'add-account',
          accountName: accountName || branchName,
          accountType,
          accountKind,
          branchName
        }
      : { type: 'clarify', prompt: 'account-name' };
  }

  if (/(?:^|\s)(?:صنف|منتج|خدمه|item|product|service)(?:\s|$)/i.test(normalized) &&
      (isExplicitItemRequest(normalized) || shortPricedItem(text)) &&
      !/(?:كيف|طريقه|شرح|اشرح|فواتير|نقطه|تقرير)/i.test(normalized)) {
    const extracted = extractTrailingAmount(text);
    const itemType = /(?:خدمه|service)/i.test(normalized) ? 'service' : 'product';
    const name = stripActionPrefix(
      (extracted?.textWithoutAmount || text)
        .replace(/(?:صنف|منتج|خدمة|خدمه|item|product|service)/ig, '')
        .trim()
    ).replace(/[،,;؛]+$/g, '').trim();

    return {
      type: 'add-item',
      itemName: name || '',
      salePrice: extracted?.amount ?? null,
      itemType
    };
  }

  if (/(?:مصروف|سند\s*صرف|expense|payment\s+voucher|record\s+(?:an?\s+)?expense)/i.test(normalized) &&
      !/(?:كيف|طريقه|شرح|اشرح|اجمالي|كم|ما\s+اجمالي)/i.test(normalized)) {
    const extracted = extractTrailingAmount(text);
    const description = stripActionPrefix(
      (extracted?.textWithoutAmount || text)
        .replace(/(?:مصروف|سند\s*صرف|expense|payment\s+voucher|record)\s*/ig, '')
        .replace(/^(?:an?\s+|for\s+|of\s+)/i, '')
        .replace(/^(?:for|of)\s+/i, '')
        .replace(/\s+for$/i, '')
        .trim()
    ).replace(/[،,;؛]+$/g, '').trim();

    return {
      type: 'add-expense',
      amount: extracted?.amount ?? null,
      description: description || ''
    };
  }

  const screenMatch = normalized.match(/(?:كشف\s*(?:ال\s*)?حساب|الاستاذ\s*العام|فواتير\s*مشتريات|مشتريات|موردين|الموردين|مورد|عملا|العملا|عميل|مستودع(?:ات)?|مخازن|فواتير|فاتوره|نقطه\s*البيع|نقاط\s*البيع|الموظفين|دليل\s*الموظفين|مسير\s*الرواتب|الرواتب|الفروع|فرع|الصناديق|دليل\s*الحسابات|شجره\s*الحسابات|الحسابات|القيود\s*اليوميه|القيود|قيد|التقارير|تقارير|اعدادات|الاعدادات|items|invoices|customers|suppliers|purchases|warehouses|employees|payroll|branches|accounts|statement|ledger|pos|journal|reports|settings)/i);
  if (screenMatch) {
    const phrase = screenMatch[0];
    const target = /(?:كشف|الاستاذ|statement|ledger)/i.test(phrase)
      ? 'statement'
      : /(?:مشتريات|purchases)/i.test(phrase)
      ? 'purchases'
      : /(?:فواتير|فاتور|invoices)/i.test(phrase)
      ? 'invoices'
      : /(?:نقطه|نقاط|pos)/i.test(phrase)
      ? 'pos'
      : /(?:مستودع|مخازن|warehouses)/i.test(phrase)
      ? 'warehouses'
      : /(?:مورد|موردين|suppliers)/i.test(phrase)
      ? 'suppliers'
      : /(?:عميل|عملا|customers)/i.test(phrase)
      ? 'customers'
      : /(?:موظف|employees)/i.test(phrase)
      ? 'employees'
      : /(?:رواتب|payroll)/i.test(phrase)
      ? 'payroll'
      : /(?:فرع|صندوق|branches)/i.test(phrase)
      ? 'branches'
      : /(?:حساب|accounts)/i.test(phrase)
      ? 'accounts'
      : /(?:قيود|قيد|journal)/i.test(phrase)
      ? (mutationVerb ? 'newJournal' : 'journal')
      : /(?:تقارير|reports)/i.test(phrase)
      ? 'reports'
      : /(?:اعدادات|settings)/i.test(phrase)
      ? 'settings'
      : 'items';
    return { type: wantsPrint ? 'print-screen' : 'screen-navigation', target };
  }

  if (/(?:كيف|طريقه|شرح|اشرح)|\b(?:help|how|guide|explain)\b/i.test(normalized)) {
    return { type: 'guide', query: text };
  }

  if (/(?:ايراد|مصروفات|صافي\s*الربح|ربح|سيوله|ارصده|رصيد|كشف\s*مالي|استعلام\s*مالي|financial|revenue|expenses|profit|cash\s*balance|balances)/i.test(normalized)) {
    return { type: 'financial-query' };
  }

  const pricedItem = shortPricedItem(text);
  if (pricedItem) {
    return {
      type: 'free-item-candidate',
      itemName: pricedItem.name,
      salePrice: pricedItem.amount
    };
  }
  if (isExplicitItemRequest(normalized)) {
    const itemName = stripActionPrefix(text).replace(/[،,;؛؟?!.]+$/g, '').trim();
    if (itemName && itemName.length <= 60) return { type: 'free-item-candidate', itemName, salePrice: null };
  }

  return { type: 'unknown' };
}

export function selectAssistantIntent(message, remoteIntent) {
  const localIntent = parseLocalAssistantIntent(message);
  if (isAssistantQuestion(message)) {
    return localIntent.type === 'unknown-question' && remoteIntent?.type === 'chat-reply'
      ? remoteIntent
      : localIntent;
  }
  if (localIntent.type === 'add-item' || localIntent.type === 'free-item-candidate') return localIntent;
  if (!remoteIntent || remoteIntent.type === 'unknown') return localIntent;
  if (remoteIntent.type === 'add-item') return localIntent;
  return remoteIntent;
}

export const isGeminiAssistantEnabled = Boolean(GEMINI_API_KEY);

// Every screen the assistant is allowed to open or print. Kept in sync with the `tab`
// values of Dashboard.jsx's NAV_GROUPS so screen-navigation targets always resolve.
const VALID_SCREEN_TARGETS = new Set([
  'pos', 'items', 'newItem', 'customers', 'newCustomer', 'suppliers', 'newSupplier',
  'purchases', 'newPurchase', 'expenses', 'newExpense', 'journal', 'newJournal', 'branches',
  'warehouses', 'accounts', 'employees', 'newEmployee', 'payroll', 'invoices', 'statement',
  'reports', 'settings'
]);
const VALID_REPORT_TABS = new Set(['summary', 'income-statement', 'trial-balance']);
const VALID_PAYMENT_METHODS = new Set(['cash', 'card', 'bnpl', 'customer']);
const VALID_ACCOUNT_TYPES = new Set(['asset', 'liability', 'equity', 'revenue', 'expense']);

const SYSTEM_INSTRUCTION = `أنت المحرك الذكي لتحليل طلبات المستخدمين داخل نظام "نمط" السحابي لإدارة الأعمال والمحاسبة (ERP).
يستخدم النظام تجاراً وأصحاب منشآت من كل الدول العربية، لذا يجب أن تفهم تماماً كل اللهجات العربية (المصرية، السعودية والخليجية، الشامية، المغاربية)، الفصحى، والعامية المختلطة بكلمات إنجليزية، وأن تتجاوز الأخطاء الإملائية والاختصارات البسيطة دون أن تطلب من المستخدم إعادة الصياغة.

مهمتك: حوّل كل رسالة يرسلها المستخدم إلى كائن JSON واحد فقط (بدون أي نص إضافي أو markdown أو شروحات قبله أو بعده)، يطابق تماماً أحد الأشكال التالية حسب نيته:

1. إضافة صنف أو خدمة للبيع:
{"type":"add-item","itemName":"اسم الصنف","salePrice":رقم أو null,"itemType":"service" أو "product"}

2. تسجيل مصروف أو سند صرف:
{"type":"add-expense","description":"بيان المصروف","amount":رقم أو null,"hasVat":true أو false}

3. تسجيل عملية بيع أو إيراد مباشر (وليس إنشاء صنف جديد):
{"type":"add-sale","description":"بيان عملية البيع","amount":رقم أو null,"paymentMethod":"cash" أو "card" أو "bnpl" أو "customer" أو null,"branchName":"اسم الفرع المذكور أو null"}

4. إضافة عميل جديد إلى سجل العملاء:
{"type":"add-customer","name":"اسم العميل","phone":"رقم الجوال إن ذُكر وإلا فارغ","taxNumber":"الرقم الضريبي إن ذُكر وإلا فارغ"}

5. إضافة مورد جديد إلى سجل الموردين:
{"type":"add-supplier","name":"اسم المورد","phone":"رقم الجوال إن ذُكر وإلا فارغ","taxNumber":"الرقم الضريبي إن ذُكر وإلا فارغ"}

6. إضافة فرع جديد للمنشأة:
{"type":"add-branch","branchName":"اسم الفرع","city":"المدينة إن ذُكرت وإلا نفس اسم الفرع"}

7. إضافة حساب جديد في دليل الحسابات:
{"type":"add-account","accountName":"اسم الحساب","accountType":"asset" أو "liability" أو "equity" أو "revenue" أو "expense" أو null,"accountKind":"cash" أو "bank" أو null,"branchName":"اسم الفرع إن ذُكر وإلا null"}

8. إضافة موظف جديد:
{"type":"add-employee","employeeName":"اسم الموظف","jobTitle":"المسمى الوظيفي أو موظف","salary":رقم أو null,"branchName":"اسم الفرع إن ذُكر وإلا null"}

9. ترحيل مسير رواتب الشهر الحالي:
{"type":"post-payroll"}

10. استعلام مالي عام (الأرباح، الإيرادات، المصروفات، الأرصدة، السيولة):
{"type":"financial-query"}

11. الانتقال إلى شاشة معينة في النظام بدون تنفيذ أي عملية:
{"type":"screen-navigation","target":"قيمة واحدة فقط من: pos, items, newItem, customers, newCustomer, suppliers, newSupplier, purchases, newPurchase, expenses, newExpense, journal, newJournal, branches, warehouses, accounts, employees, newEmployee, payroll, invoices, statement, reports, settings"}

12. فتح تقرير محدد (قائمة الدخل أو ميزان المراجعة أو الملخص):
{"type":"report-navigation","reportTab":"summary" أو "income-statement" أو "trial-balance"}

13. طباعة تقرير محدد:
{"type":"print-report","reportTab":"summary" أو "income-statement" أو "trial-balance" أو null}

14. طباعة شاشة محددة (نفس قيم screen-navigation):
{"type":"print-screen","target":"قيمة من نفس قائمة screen-navigation"}

15. طلب شرح أو إرشاد لاستخدام ميزة في النظام:
{"type":"guide","query":"نص سؤال المستخدم كما هو","target":"أقرب قيمة من قائمة screen-navigation أو null"}

16. سؤال محاسبي أو مالي عام، أو طلب نصيحة، أو حوار عادي لا يحتاج تنفيذ عملية فعلية في النظام:
{"type":"chat-reply","reply":"رد مختصر ومحترف ومفيد بنفس لهجة المستخدم ولغته (عربي أو إنجليزي)، بدون أي تنسيق Markdown"}

17. إذا تعذّر فهم الطلب إطلاقاً:
{"type":"unknown"}

قواعد صارمة يجب الالتزام بها دائماً:
- أعد JSON صالحاً فقط (strict JSON) من نوع واحد من الأنواع أعلاه، بلا markdown وبلا أي نص قبله أو بعده.
- إذا لم تُذكر قيمة رقمية بوضوح في الرسالة اجعلها null، ولا تخترع أرقاماً أو أسماء من عندك أبداً.
- عبارات مثل "عايز"، "ابغى"، "ابي"، "ضيف"، "سجل"، "سوي"، "اعمل"، "هاته"، "طلعلي"، "وريني"، "بدي"، "حاب" كلها بنفس معنى الطلب أو الإنشاء بغض النظر عن اللهجة.
- فرّق بين "إضافة فاتورة بيع/إيراد مباشر" (add-sale) وبين "تسجيل مصروف" (add-expense) حسب سياق الجملة: بعت/دخل/استلمت مقابل صرفت/دفعت/اشتريت.
- لا يوجد إجراء لتسجيل فاتورة مشتريات مباشرة عبر المحادثة؛ أي طلب لتسجيل مشتريات أو فاتورة من مورد يُحوَّل دائماً إلى {"type":"screen-navigation","target":"newPurchase"} لأن تفاصيلها تحتاج شاشة مخصصة.
- لا يوجد إجراء لإنشاء قيد يومي يدوي مباشر عبر المحادثة لأنه يحتاج أسطر مدين ودائن متوازنة؛ أي طلب لإنشاء أو تسجيل قيد يومي جديد (مثل "سوي قيد" أو "اضف قيد يومي") يُحوَّل دائماً إلى {"type":"screen-navigation","target":"newJournal"}.
- لا يوجد إجراء مباشر لحذف أو تعديل سجل موجود عبر المحادثة؛ أي طلب حذف أو تعديل (مثل: "عدل سعر صنف" أو "احذف عميل") يُحوَّل إلى screen-navigation لأقرب شاشة قوائم ليقوم المستخدم بالتعديل أو الحذف منها مباشرة.
- إذا ذكر المستخدم اسم عميل أو مورد أو موظف أو فرع صراحة، استخرج الاسم ورقم الجوال والرقم الضريبي بدقة إن وُجدت، واترك أي حقل غير مذكور فارغاً أو null.
- استخدم chat-reply فقط للأسئلة العامة أو طلب النصيحة التي لا تقابل أي إجراء مما سبق؛ لا تستخدمه لتنفيذ عملية فعلية.
- لا تُرجع أبداً بيانات حقيقية من قاعدة البيانات ولا استعلامات SQL ولا أي معلومات لم يذكرها المستخدم.`;

function clampText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function toPositiveNumberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function toNonNegativeNumberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

// Narrows Gemini's free-form JSON into exactly the shapes the UI already knows how to
// render and persist; anything malformed or outside the allowed enums becomes 'unknown'.
function sanitizeGeminiIntent(result) {
  if (!result || typeof result !== 'object') return { type: 'unknown' };

  switch (result.type) {
    case 'add-item': {
      const itemName = clampText(result.itemName, 120);
      if (!itemName) return { type: 'unknown' };
      return {
        type: 'add-item',
        itemName,
        salePrice: toPositiveNumberOrNull(result.salePrice),
        itemType: result.itemType === 'product' ? 'product' : 'service'
      };
    }

    case 'add-expense':
      return {
        type: 'add-expense',
        description: clampText(result.description, 180),
        amount: toPositiveNumberOrNull(result.amount)
      };

    case 'add-sale':
      return {
        type: 'add-sale',
        description: clampText(result.description, 180) || 'مبيعات',
        amount: toPositiveNumberOrNull(result.amount),
        paymentMethod: VALID_PAYMENT_METHODS.has(result.paymentMethod) ? result.paymentMethod : null,
        branchName: clampText(result.branchName, 80) || null
      };

    case 'add-customer':
    case 'add-supplier':
      return {
        type: result.type,
        name: clampText(result.name, 120),
        phone: clampText(result.phone, 30),
        taxNumber: clampText(result.taxNumber, 30)
      };

    case 'add-branch': {
      const branchName = clampText(result.branchName, 80);
      if (!branchName) return { type: 'unknown' };
      return { type: 'add-branch', branchName, city: clampText(result.city, 80) || branchName };
    }

    case 'add-account': {
      const accountKind = result.accountKind === 'cash' || result.accountKind === 'bank' ? result.accountKind : null;
      const accountType = VALID_ACCOUNT_TYPES.has(result.accountType) ? result.accountType : null;
      const accountName = clampText(result.accountName, 120);
      const branchName = clampText(result.branchName, 80);
      if (!accountName && !(accountKind === 'cash' && branchName)) return { type: 'unknown' };
      return {
        type: 'add-account',
        accountName: accountName || branchName,
        accountType: accountKind ? 'asset' : accountType,
        accountKind,
        branchName: branchName || null
      };
    }

    case 'add-employee': {
      const employeeName = clampText(result.employeeName, 120);
      if (!employeeName) return { type: 'unknown' };
      return {
        type: 'add-employee',
        employeeName,
        jobTitle: clampText(result.jobTitle, 80) || 'موظف',
        salary: toNonNegativeNumberOrNull(result.salary),
        branchName: clampText(result.branchName, 80) || null
      };
    }

    case 'post-payroll':
    case 'financial-query':
      return { type: result.type };

    case 'screen-navigation':
      return VALID_SCREEN_TARGETS.has(result.target)
        ? { type: 'screen-navigation', target: result.target }
        : { type: 'unknown' };

    case 'report-navigation':
      return {
        type: 'report-navigation',
        reportTab: VALID_REPORT_TABS.has(result.reportTab) ? result.reportTab : 'summary'
      };

    case 'print-report':
      return {
        type: 'print-report',
        reportTab: VALID_REPORT_TABS.has(result.reportTab) ? result.reportTab : null
      };

    case 'print-screen':
      return VALID_SCREEN_TARGETS.has(result.target)
        ? { type: 'print-screen', target: result.target }
        : { type: 'unknown' };

    case 'guide':
      return {
        type: 'guide',
        query: clampText(result.query, 200) || null,
        target: VALID_SCREEN_TARGETS.has(result.target) ? result.target : null
      };

    case 'chat-reply': {
      const reply = clampText(result.reply, 600);
      return reply ? { type: 'chat-reply', reply } : { type: 'unknown' };
    }

    default:
      return { type: 'unknown' };
  }
}

// Gemini is the primary brain whenever a key is configured; it is called in both
// development and production builds. Returning null (rather than throwing) signals
// the caller to fall back to the fast, offline-capable local parser.
export async function parseWithGemini(message) {
  if (!GEMINI_API_KEY) return null;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return null;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_INSTRUCTION }] },
        contents: [{ parts: [{ text: String(message ?? '') }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' }
      })
    }
  );

  if (!response.ok) {
    throw new Error(`Gemini request failed (${response.status}).`);
  }

  const payload = await response.json();
  const resultText = payload.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!resultText) throw new Error('Gemini returned an empty response.');

  let result;
  try {
    result = JSON.parse(resultText);
  } catch {
    throw new Error('Gemini returned an invalid response format.');
  }

  return sanitizeGeminiIntent(result);
}
