const GEMINI_API_KEY = import.meta.env?.DEV ? import.meta.env?.VITE_GEMINI_API_KEY : '';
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

export function parseLocalAssistantIntent(message) {
  const text = String(message || '').trim();
  const normalized = normalizeArabic(text);
  if (!text) return { type: 'unknown' };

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
    const paymentMethod = /(?:عميل|العملاء|اجل|ذمم)/i.test(normalized)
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

  const screenMatch = normalized.match(/(?:كشف\s*(?:ال\s*)?حساب|الاستاذ\s*العام|فواتير|فاتوره|نقطه\s*البيع|نقاط\s*البيع|الموظفين|دليل\s*الموظفين|مسير\s*الرواتب|الرواتب|الفروع|فرع|الصناديق|دليل\s*الحسابات|شجره\s*الحسابات|الحسابات|القيود\s*اليوميه|القيود|items|invoices|employees|payroll|branches|accounts|statement|ledger|pos|journal)/i);
  if (screenMatch) {
    const phrase = screenMatch[0];
    const target = /(?:كشف|الاستاذ|statement|ledger)/i.test(phrase)
      ? 'statement'
      : /(?:فواتير|فاتور|invoices)/i.test(phrase)
      ? 'invoices'
      : /(?:نقطه|نقاط|pos)/i.test(phrase)
      ? 'pos'
      : /(?:موظف|employees)/i.test(phrase)
      ? 'employees'
      : /(?:رواتب|payroll)/i.test(phrase)
      ? 'payroll'
      : /(?:فرع|صندوق|branches)/i.test(phrase)
      ? 'branches'
      : /(?:حساب|accounts)/i.test(phrase)
      ? 'accounts'
      : /(?:قيد|journal)/i.test(phrase)
      ? 'journal'
      : 'items';
    return { type: wantsPrint ? 'print-screen' : 'screen-navigation', target };
  }

  if (/(?:كيف|طريقه|شرح|اشرح)|\b(?:help|how|guide|explain)\b/i.test(normalized)) {
    return { type: 'guide', query: text };
  }

  if (/(?:ايراد|مصروفات|صافي\s*الربح|ربح|سيوله|ارصده|رصيد|كشف\s*مالي|استعلام\s*مالي|financial|revenue|expenses|profit|cash\s*balance|balances)/i.test(normalized)) {
    return { type: 'financial-query' };
  }

  const extractedFreeText = extractTrailingAmount(text);
  const candidateName = stripActionPrefix(extractedFreeText?.textWithoutAmount || text)
    .replace(/[،,;؛؟?!.]+$/g, '')
    .trim();

  if (candidateName && candidateName.length >= 2 && candidateName.length <= 60 && !/[؟?]/.test(text)) {
    return {
      type: 'free-item-candidate',
      itemName: candidateName,
      salePrice: extractedFreeText?.amount ?? null
    };
  }

  return { type: 'unknown' };
}

export const isGeminiAssistantEnabled = Boolean(GEMINI_API_KEY);

export async function parseWithGemini(message) {
  if (!GEMINI_API_KEY) return null;

  const response = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [{
            text: [
              'Classify the user request for an Arabic/English accounting application.',
              'Return exactly one JSON object with type: add-item, add-expense, financial-query, guide, or unknown.',
              'For add-item include itemName, salePrice, itemType (service or product).',
              'For add-expense include description and amount.',
              'For guide include target as one of pos, items, expenses, journal, branches, settings, reports.',
              'Never include explanations, markdown, database data, or SQL.',
              `User request: ${message}`
            ].join('\n')
          }]
        }],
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

  if (result.type === 'add-item') {
    const salePrice = Number(result.salePrice);
    if (!String(result.itemName || '').trim()) {
      return { type: 'unknown' };
    }
    return {
      type: 'add-item',
      itemName: String(result.itemName).trim().slice(0, 120),
      salePrice: Number.isFinite(salePrice) && salePrice > 0 ? salePrice : null,
      itemType: result.itemType === 'product' ? 'product' : 'service'
    };
  }

  if (result.type === 'add-expense') {
    const amount = Number(result.amount);
    const description = String(result.description || '').trim();
    if (!description) return { type: 'unknown' };
    return {
      type: 'add-expense',
      description: description.slice(0, 180),
      amount: Number.isFinite(amount) && amount > 0 ? amount : null
    };
  }

  if (result.type === 'financial-query') return result;
  if (result.type === 'guide') {
    const allowedTargets = new Set(['pos', 'items', 'expenses', 'journal', 'branches', 'settings', 'reports']);
    return allowedTargets.has(result.target) ? result : { type: 'unknown' };
  }

  return { type: 'unknown' };
}
