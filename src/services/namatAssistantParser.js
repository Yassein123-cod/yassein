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
  const normalized = normalizeDigits(String(value ?? '').trim());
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

function stripActionPrefix(value) {
  return value
    .replace(/^(?:(?:من فضلك|لو سمحت)\s*)?(?:عايز\s+(?:(?:أضف|اضف|أضيف|اضيف|ضيف|سجل)\s*)?|أضف|اضف|أضيف|اضيف|ضيف|إضافة|اضافة|أنشئ|انشئ|سجل|سجّل|أريد|اريد|عايز|هات|add|create|new|record)\s*/i, '')
    .replace(/^(?:لي\s*)?(?:صنف|منتج|خدمة|item|product|service)\s*/i, '')
    .replace(/^(?:جديد(?:ة)?\s*)/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseLocalAssistantIntent(message) {
  const text = String(message || '').trim();
  const normalized = normalizeArabic(text);
  if (!text) return { type: 'unknown' };

  const wantsPrint = /(?:^|\s)(?:اطبع|طباعه|print)(?:\s|$)/i.test(normalized);
  const incomeStatementRequested = /(?:قايمه\s*الدخل|income\s*statement)/i.test(normalized);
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

  if (/(?:كيف|طريقه|شرح|اشرح)|\b(?:help|how|guide|explain)\b/i.test(normalized)) {
    return { type: 'guide', query: text };
  }

  if (/(?:مصروف|سند\s*صرف|expense|payment\s+voucher|record\s+(?:an?\s+)?expense)/i.test(normalized)) {
    const extracted = extractTrailingAmount(text);
    if (!extracted) return { type: 'clarify', prompt: 'expense-amount' };

    const description = stripActionPrefix(
      extracted.textWithoutAmount
        .replace(/(?:مصروف|سند\s*صرف|expense|payment\s+voucher|record)\s*/ig, '')
        .replace(/^(?:an?\s+|for\s+|of\s+)/i, '')
        .replace(/^(?:for|of)\s+/i, '')
        .replace(/\s+for$/i, '')
        .trim()
    );
    if (!description) return { type: 'clarify', prompt: 'expense-description' };

    return {
      type: 'add-expense',
      amount: extracted.amount,
      description: description.replace(/[،,;؛]+$/g, '').trim()
    };
  }

  if (/(?:ايراد|مصروفات|صافي\s*الربح|ربح|سيوله|ارصده|رصيد|كشف\s*مالي|استعلام\s*مالي|financial|revenue|expenses|profit|cash\s*balance|balances)/i.test(normalized)) {
    return { type: 'financial-query' };
  }

  if (/(?:^|\s)(?:اضف|اضيف|اضافه|ضيف|سجل|انشئ|انشاء|عايز|هات|add|create|new)(?=\s|$)/i.test(normalized) &&
      /(?:صنف|منتج|خدمه|item|product|service)/i.test(normalized)) {
    const extracted = extractTrailingAmount(text);
    const itemType = /(?:خدمه|service)/i.test(normalized) ? 'service' : 'product';
    const name = stripActionPrefix(
      (extracted?.textWithoutAmount || text)
        .replace(/(?:صنف|منتج|خدمة|خدمه|item|product|service)/ig, '')
        .trim()
    );
    if (!name) return { type: 'clarify', prompt: 'item-name' };

    return {
      type: 'add-item',
      itemName: name.replace(/[،,;؛]+$/g, '').trim(),
      salePrice: extracted?.amount ?? null,
      itemType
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
    if (!String(result.itemName || '').trim() || !Number.isFinite(salePrice) || salePrice <= 0) {
      return { type: 'unknown' };
    }
    return {
      type: 'add-item',
      itemName: String(result.itemName).trim().slice(0, 120),
      salePrice,
      itemType: result.itemType === 'product' ? 'product' : 'service'
    };
  }

  if (result.type === 'add-expense') {
    const amount = Number(result.amount);
    const description = String(result.description || '').trim();
    if (!description || !Number.isFinite(amount) || amount <= 0) return { type: 'unknown' };
    return {
      type: 'add-expense',
      description: description.slice(0, 180),
      amount
    };
  }

  if (result.type === 'financial-query') return result;
  if (result.type === 'guide') {
    const allowedTargets = new Set(['pos', 'items', 'expenses', 'journal', 'branches', 'settings', 'reports']);
    return allowedTargets.has(result.target) ? result : { type: 'unknown' };
  }

  return { type: 'unknown' };
}
