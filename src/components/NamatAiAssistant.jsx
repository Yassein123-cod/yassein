import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  ArrowUpRight,
  Bot,
  Check,
  CircleDollarSign,
  HelpCircle,
  Loader2,
  PackagePlus,
  Send,
  Sparkles,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatCurrency as formatLocalizedCurrency } from '../utils/formatters';
import { organizationRegion, currencyLabel } from '../config/regions';
import { createExpenseVoucherAndEntry } from '../services/voucherService';
import { createPosInvoiceAndEntry } from '../services/posService';
import { fetchBranchUsage } from '../services/branchLimitService';
import { branchLimitMessage, isBranchLimitError } from '../utils/branchLimits';
import {
  isGeminiAssistantEnabled,
  normalizeArabic,
  parseStandaloneAmount,
  parseLocalAssistantIntent,
  isAssistantQuestion,
  selectAssistantIntent,
  parseWithGemini
} from '../services/namatAssistantParser';
import './NamatAiAssistant.css';

const QUICK_PROMPTS = [
  {
    icon: PackagePlus,
    ar: 'أضف خدمة مساج 150 ريال',
    en: 'Add massage service for 150 SAR'
  },
  {
    icon: CircleDollarSign,
    ar: 'سجل مصروف كهرباء 500 ريال',
    en: 'Record electricity expense for 500 SAR'
  },
  {
    icon: CircleDollarSign,
    ar: 'ما إجمالي الإيرادات والمصروفات؟',
    en: 'Show revenue and expenses'
  },
  {
    icon: HelpCircle,
    ar: 'كيف أستخدم نقاط البيع؟',
    en: 'How do I use point of sale?'
  }
];

const GUIDE_TARGETS = [
  'pos', 'items', 'newItem', 'customers', 'newCustomer', 'suppliers', 'newSupplier',
  'purchases', 'newPurchase', 'expenses', 'newExpense', 'journal', 'newJournal', 'branches',
  'warehouses', 'accounts', 'employees', 'newEmployee', 'payroll', 'invoices', 'statement',
  'reports', 'settings'
];
const REPORT_PRINT_TARGETS = {
  summary: 'financial-summary',
  'income-statement': 'income-statement',
  'trial-balance': 'trial-balance'
};

function getPaymentMethodFromText(value) {
  const text = normalizeArabic(value);
  if (/(?:عميل|العملاء|اجل|ذمم)/i.test(text)) return 'customer';
  if (/(?:تابي|تمارا|تقسيط|bnpl)/i.test(text)) return 'bnpl';
  const asksBank = /(?:بنك|البنك|شبكه|مدي|فيزا|card|bank)/i.test(text);
  const asksCash = /(?:صندوق|الصندوق|نقد|كاش|cash)/i.test(text);
  if (asksBank !== asksCash) return asksBank ? 'card' : 'cash';
  return null;
}

function getAccountTypeFromText(value) {
  const text = normalizeArabic(value);
  if (/(?:مصروف|expense)/i.test(text)) return 'expense';
  if (/(?:ايراد|revenue)/i.test(text)) return 'revenue';
  if (/(?:خصم|التزام|liabilit)/i.test(text)) return 'liability';
  if (/(?:ملكيه|راس\s*المال|equity)/i.test(text)) return 'equity';
  if (/(?:اصل|asset|صندوق|بنك|نقد)/i.test(text)) return 'asset';
  return null;
}

function missingFieldForAction(action) {
  if (action.type === 'item' && !String(action.itemName || '').trim()) return 'itemName';
  if (action.type === 'customer' || action.type === 'supplier') {
    if (!String(action.name || '').trim()) return 'name';
  }
  if (action.type === 'sale') {
    if (action.amount === null || action.amount === undefined || action.amount === '' ||
        !Number.isFinite(Number(action.amount)) || Number(action.amount) <= 0) return 'amount';
    if (!action.paymentMethod) return 'paymentMethod';
    if (!action.branchId) return 'branchName';
  }
  if (action.type === 'employee') {
    if (action.salary === null || action.salary === undefined || action.salary === '' ||
        !Number.isFinite(Number(action.salary)) || Number(action.salary) < 0) return 'salary';
    if (!action.branchId) return 'branchName';
  }
  if (action.type === 'account') {
    if (!String(action.accountName || '').trim()) return 'accountName';
    if (!action.accountType) return 'accountType';
  }
  return null;
}

async function nextAccountCode(orgId, prefix, codeLength) {
  const { data, error } = await supabase
    .from('accounts')
    .select('code')
    .eq('org_id', orgId)
    .like('code', `${prefix}%`);
  if (error) throw error;

  const suffixLength = codeLength - prefix.length;
  const nextNumber = (data || [])
    .map((account) => String(account.code || ''))
    .filter((code) => code.length === codeLength && code.startsWith(prefix))
    .map((code) => Number(code.slice(prefix.length)))
    .filter((number) => Number.isInteger(number) && number >= 0)
    .reduce((highest, number) => Math.max(highest, number), 0) + 1;
  if (nextNumber >= 10 ** suffixLength) {
    throw new Error('لا توجد رموز حسابات متاحة ضمن هذا التصنيف.');
  }
  return `${prefix}${String(nextNumber).padStart(suffixLength, '0')}`;
}

// Resolves an optional, free-text branch name (as extracted by Gemini or the local
// parser) against the organization's actual branches, falling back silently to the
// currently active branch when nothing is mentioned or nothing matches.
async function resolveBranch(orgId, branchNameQuery, fallbackBranch) {
  const fallback = { id: fallbackBranch?.id || null, name: fallbackBranch?.name || '' };
  if (!branchNameQuery) return fallback;

  const normalizedQuery = normalizeArabic(branchNameQuery);
  const { data: branches, error } = await supabase
    .from('branches')
    .select('id, name')
    .eq('org_id', orgId);
  if (error) throw error;

  const match = (branches || []).find((branch) => normalizeArabic(branch.name) === normalizedQuery);
  return match ? { id: match.id, name: match.name } : fallback;
}

function createMessageId() {
  return globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`;
}

function getGuide(query, t) {
  const text = normalizeArabic(query);
  let target = 'reports';
  let title = t('استخدام التقارير المالية', 'Using financial reports');
  let steps = [
    t('افتح «التقارير والأرصدة» من القائمة الجانبية.', 'Open “Reports & balances” from the sidebar.'),
    t('اختر ملخص المؤشرات أو قائمة الدخل أو ميزان المراجعة.', 'Choose the KPI summary, income statement, or trial balance.'),
    t('استخدم زر الطباعة أو التحديث أعلى التقرير عند الحاجة.', 'Use the report’s print or refresh button when needed.')
  ];

  if (/(?:نقاط\s*البيع|نقطه\s*البيع|pos|point\s+of\s+sale)/i.test(text)) {
    target = 'pos';
    title = t('استخدام نقطة البيع', 'Using point of sale');
    steps = [
      t('افتح «نقاط البيع» من القائمة الجانبية.', 'Open “Point of sale” from the sidebar.'),
      t('اختر الأصناف لتضاف إلى الفاتورة، ثم راجع الكمية والإجمالي.', 'Select items to add them to the invoice, then review quantities and totals.'),
      t('حدد طريقة الدفع واضغط «إصدار الفاتورة وترحيل القيد».', 'Choose a payment method and select “Issue invoice and post entry”.')
    ];
  } else if (/(?:قيد|قيود|journal|entry)/i.test(text)) {
    target = 'newJournal';
    title = t('إدارة القيود اليومية', 'Managing journal entries');
    steps = [
      t('افتح «القيود اليومية» من القائمة الجانبية، ثم اضغط «إضافة قيد يومي يدوي».', 'Open “Journal entries” from the sidebar, then select “Add manual journal entry”.'),
      t('أدخل التاريخ والفرع والبيان وأسطر الحسابات.', 'Enter the date, branch, description, and account lines.'),
      t('تأكد من تساوي المدين والدائن قبل ترحيل القيد.', 'Make sure debits and credits balance before posting.')
    ];
  } else if (/(?:فرع|فروع|branch)/i.test(text)) {
    target = 'branches';
    title = t('إدارة الفروع والصناديق', 'Managing branches and cash accounts');
    steps = [
      t('افتح «الفروع والصناديق المستقلة» من القائمة الجانبية.', 'Open “Branches & cash accounts” from the sidebar.'),
      t('أدخل اسم الفرع والمدينة ثم احفظ.', 'Enter the branch name and city, then save.'),
      t('ينشئ النظام حساب صندوق مستقل للفرع الجديد.', 'The system creates a separate cash account for the new branch.')
    ];
  } else if (/(?:موظف|موظفين|عامل|employees|worker)/i.test(text)) {
    target = 'employees';
    title = t('إدارة الموظفين', 'Managing employees');
    steps = [
      t('افتح دليل الموظفين من القائمة.', 'Open the employee directory.'),
      t('أدخل الاسم والمسمى والفرع والراتب الأساسي.', 'Enter the name, job title, branch, and base salary.'),
      t('راجع البيانات ثم أكد الإضافة.', 'Review the details and confirm the addition.')
    ];
  } else if (/(?:راتب|رواتب|مسير|payroll|salary)/i.test(text)) {
    target = 'payroll';
    title = t('إعداد مسير الرواتب', 'Preparing payroll');
    steps = [
      t('افتح مسير الرواتب الشهري من القائمة.', 'Open monthly payroll.'),
      t('راجع عدد الموظفين والإجمالي وحساب الدفع.', 'Review employee count, total, and payment account.'),
      t('أكد الترحيل بعد التحقق من تفاصيل المسير.', 'Confirm posting after reviewing the run details.')
    ];
  } else if (/(?:كشف\s*الحساب|الاستاذ|statement|ledger)/i.test(text)) {
    target = 'statement';
    title = t('كشف الحساب', 'Account statement');
    steps = [
      t('افتح كشف الحساب من القائمة.', 'Open the account statement.'),
      t('حدد الحساب والفترة الزمنية.', 'Select an account and date range.'),
      t('استخدم زر الطباعة لتصدير الكشف.', 'Use Print to print the statement.')
    ];
  } else if (/(?:شجره\s*الحسابات|دليل\s*الحسابات|حساب|account)/i.test(text)) {
    target = 'accounts';
    title = t('دليل الحسابات', 'Chart of accounts');
    steps = [
      t('افتح دليل الحسابات من القائمة.', 'Open the chart of accounts.'),
      t('حدد اسم الحساب وتصنيفه المحاسبي.', 'Choose an account name and accounting type.'),
      t('راجع الرمز المقترح قبل تأكيد الإضافة.', 'Review the suggested account code before confirming.')
    ];
  } else if (/(?:فاتور|فواتير|invoice)/i.test(text)) {
    target = 'invoices';
    title = t('سجل الفواتير', 'Invoice register');
    steps = [
      t('افتح سجل الفواتير من القائمة.', 'Open the invoice register.'),
      t('اختر الفاتورة لمعاينتها أو طباعتها.', 'Select an invoice to review or print it.')
    ];
  } else if (/(?:ضريب|zatca|vat|tax)/i.test(text)) {
    target = 'settings';
    title = t('إعداد بيانات الضريبة', 'Setting up tax details');
    steps = [
      t('افتح «إعدادات المنشأة والضريبة» من القائمة الجانبية.', 'Open “Organization & tax settings” from the sidebar.'),
      t('أدخل الرقم الضريبي والعنوان وبيانات المنشأة.', 'Enter the VAT number, address, and organization details.'),
      t('احفظ التغييرات لتظهر في الفواتير والتقارير.', 'Save changes to use them on invoices and reports.')
    ];
  } else if (/(?:عميل|عملا|customer)/i.test(text)) {
    target = 'customers';
    title = t('إدارة سجل العملاء', 'Managing the customer directory');
    steps = [
      t('افتح «سجل العملاء» من القائمة الجانبية.', 'Open “Customer directory” from the sidebar.'),
      t('اضغط «إضافة عميل» وأدخل الاسم والجوال والرقم الضريبي.', 'Select “Add customer” and enter the name, mobile number, and tax number.'),
      t('يظهر العميل بعدها في فواتير المبيعات الآجلة وكشوف الحساب.', 'The customer then appears for credit sales invoices and account statements.')
    ];
  } else if (/(?:مورد|موردين|supplier|vendor)/i.test(text)) {
    target = 'suppliers';
    title = t('إدارة سجل الموردين', 'Managing the supplier directory');
    steps = [
      t('افتح «سجل الموردين» من القائمة الجانبية.', 'Open “Supplier directory” from the sidebar.'),
      t('اضغط «إضافة مورد» وأدخل الاسم والجوال والرقم الضريبي.', 'Select “Add supplier” and enter the name, mobile number, and tax number.'),
      t('يظهر المورد بعدها عند تسجيل فواتير المشتريات.', 'The supplier then appears when recording purchase invoices.')
    ];
  } else if (/(?:مشتريات|purchase)/i.test(text)) {
    target = 'purchases';
    title = t('تسجيل فواتير المشتريات', 'Recording purchase invoices');
    steps = [
      t('افتح «فواتير المشتريات» من القائمة الجانبية.', 'Open “Purchase invoices” from the sidebar.'),
      t('اضغط «فاتورة مشتريات جديدة» واختر المورد وحساب المصروف وحساب الدفع.', 'Select “New purchase invoice” and choose the supplier, expense account, and payment account.'),
      t('راجع ضريبة المدخلات والإجمالي قبل الحفظ والترحيل.', 'Review the input VAT and total before saving and posting.')
    ];
  } else if (/(?:مستودع|مخزن|warehouse)/i.test(text)) {
    target = 'warehouses';
    title = t('إدارة المستودعات', 'Managing warehouses');
    steps = [
      t('افتح «إدارة المستودعات» من القائمة الجانبية.', 'Open “Warehouse management” from the sidebar.'),
      t('اضغط «إضافة مستودع» واربطه بالفرع المناسب.', 'Select “Add warehouse” and link it to the right branch.')
    ];
  } else if (/(?:صنف|منتج|خدمه|مخزون|item|product|service|inventory)/i.test(text)) {
    target = 'items';
    title = t('إضافة صنف أو خدمة', 'Adding an item or service');
    steps = [
      t('افتح «المنتجات والخدمات» من القائمة الجانبية.', 'Open “Products & services” from the sidebar.'),
      t('أدخل الاسم وسعر البيع ونسبة الضريبة ونوع الصنف.', 'Enter the name, sale price, tax rate, and item type.'),
      t('احفظ الصنف؛ ستظهر الأصناف المفعّلة في نقطة البيع.', 'Save the item; active items will appear in point of sale.')
    ];
  } else if (/(?:مصروف|سند|تحويل|expense|voucher|transfer)/i.test(text)) {
    target = 'newExpense';
    title = t('تسجيل مصروف أو تحويل', 'Recording an expense or transfer');
    steps = [
      t('افتح «سندات الصرف والتحويلات» من القائمة الجانبية، ثم اضغط «سند جديد».', 'Open “Vouchers & transfers” from the sidebar, then select “New voucher”.'),
      t('اختر سند صرف أو تحويل نقدي، ثم حدد الحسابات والمبلغ.', 'Choose an expense voucher or cash transfer, then select accounts and amount.'),
      t('راجع البيان والضريبة قبل حفظ العملية وترحيل القيد.', 'Review the description and tax before saving and posting.')
    ];
  }

  return { type: 'guide', title, steps, target };
}

async function loadOrganizationAccounts(orgId) {
  const { data, error } = await supabase
    .from('accounts')
    .select('id, code, name_ar, account_type')
    .eq('org_id', orgId)
    .eq('is_active', true)
    .eq('is_group', false)
    .order('code', { ascending: true });

  if (error) throw error;
  return data || [];
}

async function loadFinancialSnapshot(orgId) {
  const { data: accounts, error: accountsError } = await supabase
    .from('accounts')
    .select('id, code, name_ar, account_type')
    .eq('org_id', orgId);
  if (accountsError) throw accountsError;

  const { data: entries, error: entriesError } = await supabase
    .from('journal_entries')
    .select('id')
    .eq('org_id', orgId)
    .eq('status', 'posted');
  if (entriesError) throw entriesError;

  const postedEntries = entries || [];
  const totals = new Map();
  if (postedEntries.length) {
    const { data: lines, error: linesError } = await supabase
      .from('journal_lines')
      .select('entry_id, account_id, debit, credit')
      .in('entry_id', postedEntries.map((entry) => entry.id));
    if (linesError) throw linesError;

    (lines || []).forEach((line) => {
      const current = totals.get(line.account_id) || { debit: 0, credit: 0 };
      current.debit += Number(line.debit || 0);
      current.credit += Number(line.credit || 0);
      totals.set(line.account_id, current);
    });
  }

  let revenue = 0;
  let expenses = 0;
  const cashBalances = [];
  (accounts || []).forEach((account) => {
    const movement = totals.get(account.id) || { debit: 0, credit: 0 };
    if (account.account_type === 'revenue') revenue += movement.credit - movement.debit;
    if (account.account_type === 'expense') expenses += movement.debit - movement.credit;

    const isCashAccount =
      (account.code.startsWith('1101') && account.code.length >= 6) ||
      account.code === '1102' ||
      account.code === '1103';
    if (isCashAccount) {
      cashBalances.push({
        accountName: account.name_ar,
        balance: movement.debit - movement.credit
      });
    }
  });

  return {
    revenue,
    expenses,
    netProfit: revenue - expenses,
    cashBalances
  };
}

export default function NamatAiAssistant({
  org,
  activeBranch,
  activeTab,
  activeReportTab,
  onNavigate,
  onPrintReport,
  onAccountsUpdated,
  onBranchesUpdated
}) {
  const { language, t } = useLanguage();
  const region = organizationRegion(org);
  const currency = currencyLabel(org, language);
  const formatCurrency = (value) => formatLocalizedCurrency(value, language, { currency: region.currency_code, currencySymbol: region.currency_symbol });
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState('');
  const [pendingAction, setPendingAction] = useState(null);
  const [actionError, setActionError] = useState('');
  const [saving, setSaving] = useState(false);
  const messagesEndRef = useRef(null);

  const fetchAccounts = useCallback(async () => {
    setAccountsLoading(true);
    setAccountsError('');
    try {
      const loadedAccounts = await loadOrganizationAccounts(org.id);
      setAccounts(loadedAccounts);
      return loadedAccounts;
    } catch (error) {
      setAccountsError(error.message || t('تعذر تحميل حسابات المنشأة.', 'Unable to load organization accounts.'));
      throw error;
    } finally {
      setAccountsLoading(false);
    }
  }, [org.id, t]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, pendingAction, busy]);

  const addAssistantMessage = (message) => {
    setMessages((current) => [...current, {
      id: createMessageId(),
      role: 'assistant',
      ...message
    }]);
  };

  const helpReplies = () => [
    t('اشرح المحاسبة', 'Explain accounting'),
    t('افتح التقارير', 'Open reports'),
    t('سجل مصروف', 'Record expense'),
    t('ضيف خدمة', 'Add service')
  ];

  const getGuideTarget = (query) => {
    const text = normalizeArabic(query);
    if (/(?:نقاط\s*البيع|نقطه\s*البيع|pos|point\s+of\s+sale)/i.test(text)) return 'pos';
    if (/(?:قيد|قيود|journal|entry)/i.test(text)) return 'newJournal';
    if (/(?:فرع|فروع|branch)/i.test(text)) return 'branches';
    if (/(?:موظف|موظفين|عامل|employees|worker)/i.test(text)) return 'employees';
    if (/(?:رواتب|مسير|payroll|salary)/i.test(text)) return 'payroll';
    if (/(?:كشف\s*الحساب|الاستاذ|statement|ledger)/i.test(text)) return 'statement';
    if (/(?:شجره\s*الحسابات|دليل\s*الحسابات|حساب|account)/i.test(text)) return 'accounts';
    if (/(?:فاتور|فواتير|invoice)/i.test(text)) return 'invoices';
    if (/(?:ضريب|zatca|vat|tax)/i.test(text)) return 'settings';
    if (/(?:عميل|عملا|customer)/i.test(text)) return 'customers';
    if (/(?:مورد|موردين|supplier|vendor)/i.test(text)) return 'suppliers';
    if (/(?:مشتريات|purchase)/i.test(text)) return 'purchases';
    if (/(?:مستودع|مخزن|warehouse)/i.test(text)) return 'warehouses';
    if (/(?:صنف|منتج|خدمه|مخزون|item|product|service|inventory)/i.test(text)) return 'items';
    if (/(?:مصروف|سند|تحويل|expense|voucher|transfer)/i.test(text)) return 'newExpense';
    return 'reports';
  };

  const prepareAction = async (intent) => {
    setActionError('');
    if (intent.type === 'add-item' || intent.type === 'free-item-candidate') {
      const salePrice = Number(intent.salePrice);
      const hasSalePrice = Number.isFinite(salePrice) && salePrice > 0;
      const action = {
        type: 'item',
        itemName: intent.itemName,
        salePrice: hasSalePrice ? String(salePrice) : '',
        itemType: intent.itemType || 'service',
        taxRate: String(region.tax_rate)
      };
      action.missingField = missingFieldForAction(action);
      setPendingAction(action);
      if (action.missingField) {
        addAssistantMessage({ text: t('ما اسم الصنف أو الخدمة؟', 'What is the item or service name?') });
      } else if (!hasSalePrice) {
        addAssistantMessage({
          text: t(
            `ما سعر بيع «${intent.itemName}»؟ أرسل السعر رقماً فقط.`,
            `What is the sale price for “${intent.itemName}”? Reply with the number only.`
          )
        });
      }
      return;
    }

    if (intent.type === 'add-customer' || intent.type === 'add-supplier') {
      const action = {
        type: intent.type === 'add-customer' ? 'customer' : 'supplier',
        name: String(intent.name || '').trim(),
        phone: String(intent.phone || '').trim(),
        taxNumber: String(intent.taxNumber || '').trim()
      };
      action.missingField = missingFieldForAction(action);
      setPendingAction(action);
      if (action.missingField) {
        addAssistantMessage({
          text: action.type === 'customer'
            ? t('ما اسم العميل؟', 'What is the customer name?')
            : t('ما اسم المورد؟', 'What is the supplier name?')
        });
      }
      return;
    }

    if (intent.type === 'add-branch') {
      setPendingAction({
        type: 'branch',
        branchName: intent.branchName,
        city: intent.city || intent.branchName
      });
      return;
    }

    if (intent.type === 'add-account') {
      const action = {
        type: 'account',
        accountName: intent.accountName,
        accountType: intent.accountType,
        accountKind: intent.accountKind,
        branchName: intent.branchName
      };
      action.missingField = missingFieldForAction(action);
      setPendingAction(action);
      if (action.missingField) {
        addAssistantMessage({
          text: action.missingField === 'accountType'
            ? t('ما تصنيف الحساب؟ اكتب مثلاً: مصروف أو إيراد أو أصل أو خصم.', 'What is the account type? Reply with expense, revenue, asset, liability, or equity.')
            : t('ما اسم الحساب؟', 'What is the account name?')
        });
      }
      return;
    }

    if (intent.type === 'add-employee') {
      const branch = await resolveBranch(org.id, intent.branchName, activeBranch);
      const action = {
        type: 'employee',
        employeeName: intent.employeeName,
        jobTitle: intent.jobTitle || 'موظف',
        salary: intent.salary,
        branchId: branch.id,
        branchName: branch.name
      };
      action.missingField = missingFieldForAction(action);
      setPendingAction(action);
      if (action.missingField) {
        addAssistantMessage({
          text: action.missingField === 'salary'
            ? t(`ما الراتب الأساسي للموظف «${action.employeeName}»؟ أرسل المبلغ رقماً فقط.`, `What is the base salary for “${action.employeeName}”? Reply with the amount only.`)
            : t('ما اسم الفرع الذي سيعمل فيه الموظف؟', 'Which branch should the employee be assigned to?')
        });
      }
      return;
    }

    if (intent.type === 'add-sale') {
      const branch = await resolveBranch(org.id, intent.branchName, activeBranch);
      const action = {
        type: 'sale',
        amount: intent.amount,
        description: intent.description,
        paymentMethod: intent.paymentMethod,
        branchId: branch.id,
        branchName: branch.name
      };
      action.missingField = missingFieldForAction(action);
      setPendingAction(action);
      if (action.missingField) {
        const prompt = action.missingField === 'amount'
          ? t('ما إجمالي مبلغ البيع شامل الضريبة؟ أرسل المبلغ رقماً فقط.', 'What is the sale total including VAT? Reply with the amount only.')
          : action.missingField === 'paymentMethod'
          ? t('حدد طريقة التحصيل: الصندوق، البنك/الشبكة، التقسيط، أو البيع الآجل على ذمم العملاء.', 'Choose cash, bank/card, installments, or customer credit.')
          : t('ما اسم الفرع المستخدم لإصدار الفاتورة؟', 'Which branch should issue the invoice?');
        addAssistantMessage({ text: prompt });
      }
      return;
    }

    if (intent.type === 'post-payroll') {
      const [{ data: branches, error: branchesError }, { data: employees, error: employeesError },
        { data: runs, error: runsError }, availableAccounts] = await Promise.all([
        supabase.from('branches').select('id, name, cash_account_id').eq('org_id', org.id).order('created_at'),
        supabase.from('employees').select('id, basic_salary, status').eq('org_id', org.id).eq('status', 'active'),
        supabase.from('payroll_runs').select('id').eq('org_id', org.id).eq('payroll_month', `${new Date().toISOString().slice(0, 7)}-01`),
        accounts.length ? Promise.resolve(accounts) : fetchAccounts()
      ]);
      if (branchesError) throw branchesError;
      if (employeesError) throw employeesError;
      if (runsError) throw runsError;

      const payrollMonth = `${new Date().toISOString().slice(0, 7)}-01`;
      if (runs?.length) {
        addAssistantMessage({ text: t('يوجد مسير رواتب مرحّل لهذا الشهر بالفعل.', 'A payroll run has already been posted for this month.') });
        return;
      }
      const activeEmployees = employees || [];
      const totalAmount = activeEmployees.reduce((sum, employee) => sum + Number(employee.basic_salary || 0), 0);
      if (!activeEmployees.length || totalAmount <= 0) {
        addAssistantMessage({ text: t('لا يوجد موظفون نشطون برواتب مستحقة لإنشاء المسير.', 'There are no active employees with payable salaries for a payroll run.') });
        return;
      }
      const branch = (branches || []).find((item) => item.id === activeBranch?.id) || branches?.[0];
      if (!branch) {
        addAssistantMessage({ text: t('أنشئ فرعاً أولاً قبل إعداد مسير الرواتب.', 'Create a branch before preparing payroll.') });
        return;
      }
      const paymentAccount = availableAccounts.find((account) => account.id === branch.cash_account_id) ||
        availableAccounts.find((account) => account.code === '1102') ||
        availableAccounts.find((account) => account.code === '110101');
      if (!paymentAccount || !availableAccounts.some((account) => account.code === '5101' && account.account_type === 'expense')) {
        addAssistantMessage({ text: t('يلزم وجود حساب مصروف الرواتب 5101 وحساب صندوق أو بنك قبل الترحيل.', 'Payroll requires expense account 5101 and a cash or bank account.') });
        return;
      }
      setPendingAction({
        type: 'payroll',
        branchId: branch.id,
        branchName: branch.name,
        payrollMonth,
        employeeCount: activeEmployees.length,
        totalAmount,
        paymentAccountId: paymentAccount.id,
        paymentAccountName: `${paymentAccount.code} - ${paymentAccount.name_ar}`
      });
      return;
    }

    const availableAccounts = accounts.length ? accounts : await fetchAccounts();
    const expenseAccounts = availableAccounts.filter(
      (account) => account.account_type === 'expense' && account.code.length >= 4
    );
    const liquidityAccounts = availableAccounts.filter(
      (account) =>
        (account.code.startsWith('1101') && account.code.length >= 6) ||
        account.code === '1102'
    );

    if (!expenseAccounts.length || !liquidityAccounts.length) {
      addAssistantMessage({
        text: t(
          'لا يمكن تجهيز سند الصرف: يلزم وجود حساب مصروف وحساب صندوق أو بنك في دليل الحسابات.',
          'Cannot prepare the expense voucher: the chart must contain an expense account and a cash or bank account.'
        )
      });
      return;
    }
    if (!activeBranch?.id) {
      addAssistantMessage({
        text: t('اختر فرعاً نشطاً قبل تسجيل المصروف.', 'Select an active branch before recording an expense.')
      });
      return;
    }

    const paymentAccount = liquidityAccounts.find(
      (account) => account.id === activeBranch.cash_account_id
    ) || liquidityAccounts[0];
    setPendingAction({
      type: 'expense',
      amount: String(intent.amount),
      description: intent.description,
      expenseAccountId: (expenseAccounts.find((a) => a.code !== '5101') || expenseAccounts[0]).id,
      paymentAccountId: paymentAccount.id,
      hasVat: false
    });
  };

  const handleIntent = async (intent, originalMessage) => {
    if ([
      'add-item',
      'free-item-candidate',
      'add-expense',
      'add-branch',
      'add-account',
      'add-employee',
      'add-sale',
      'add-customer',
      'add-supplier',
      'post-payroll'
    ].includes(intent.type)) {
      await prepareAction(intent);
      return;
    }

    if (intent.type === 'chat-reply') {
      addAssistantMessage({ text: intent.reply, ...(isAssistantQuestion(originalMessage) ? { quickReplies: helpReplies() } : {}) });
      return;
    }

    if (intent.type === 'knowledge') {
      addAssistantMessage({ text: t(intent.reply, intent.replyEn) });
      return;
    }

    if (intent.type === 'screen-navigation') {
      onNavigate(intent.target);
      addAssistantMessage({
        text: t('تم فتح الشاشة المطلوبة.', 'The requested screen is open.')
      });
      return;
    }

    if (intent.type === 'print-screen') {
      onNavigate(intent.target);
      addAssistantMessage({
        text: t('تم فتح الشاشة وبدء الطباعة.', 'The screen is open and printing will start.')
      });
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          if (intent.target === 'statement') {
            onPrintReport('account-statement');
          } else if (intent.target === 'invoices') {
            onPrintReport('invoice-history');
          } else {
            onPrintReport('active-screen');
          }
        });
      });
      return;
    }

    if (intent.type === 'report-navigation') {
      onNavigate('reports', intent.reportTab);
      if (intent.reportTab === 'income-statement') {
        const snapshot = await loadFinancialSnapshot(org.id);
        addAssistantMessage({
          type: 'financial',
          text: t('تم فتح قائمة الدخل. ملخص صافي الربح من القيود المرحلة:', 'Income statement opened. Net profit summary from posted entries:'),
          data: snapshot
        });
      } else {
        addAssistantMessage({
          text: t('تم فتح ميزان المراجعة.', 'Trial balance opened.')
        });
      }
      return;
    }

    if (intent.type === 'print-report') {
      const reportTab = intent.reportTab ||
        (activeTab === 'reports' ? activeReportTab : 'summary');
      const printTarget = REPORT_PRINT_TARGETS[reportTab] || REPORT_PRINT_TARGETS.summary;
      onNavigate('reports', reportTab);
      addAssistantMessage({
        text: t('تم فتح التقرير وبدء الطباعة.', 'The report is open and printing will start.')
      });
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => onPrintReport(printTarget));
      });
      return;
    }

    if (intent.type === 'greeting') {
      addAssistantMessage({
        text: t(
          'أهلاً بك! اكتب مباشرة ما تريد فعله، مثلاً: «ضيف خدمة» أو «حمام مغربي 150» أو «مصروف كهرباء 300» أو «كم الإيرادات؟».',
          'Welcome! Type what you want directly, e.g., “Add service”, “Massage 150”, “Electricity expense 300”, or “Show revenue”.'
        ),
        quickReplies: [t('ضيف خدمة', 'Add service'), t('سجل مصروف', 'Record expense'), t('ما إجمالي الإيرادات والمصروفات؟', 'Show revenue and expenses')]
      });
      return;
    }

    if (intent.type === 'clarify') {
      const prompts = {
        'item-price': t('ما سعر بيع الصنف؟ أرسل الاسم والسعر معاً، مثلاً: أضف خدمة مساج 150 ريال.', 'What is the sale price? Send the name and price, for example: Add massage service for 150 SAR.'),
        'item-name': t('ما اسم الصنف أو الخدمة؟ أرسل الاسم والسعر معاً.', 'What is the item or service name? Send the name and price together.'),
        'expense-amount': t('ما مبلغ المصروف؟ أرسل البيان والمبلغ، مثلاً: سجل مصروف كهرباء 500 ريال.', 'What is the expense amount? Send the description and amount, for example: Record electricity expense for 500 SAR.'),
        'expense-description': t('ما بيان المصروف؟ أرسل البيان والمبلغ معاً.', 'What is the expense description? Send the description and amount together.'),
        'branch-name': t('ما اسم الفرع المطلوب إنشاؤه؟', 'What is the name of the branch to create?'),
        'employee-name': t('ما اسم الموظف أو العامل؟', 'What is the employee or worker’s name?'),
        'account-name': t('ما اسم الحساب المطلوب؟', 'What is the account name?'),
        'account-type': t('حدد تصنيف الحساب: أصل، خصم، حقوق ملكية، إيراد، أو مصروف.', 'Choose an account type: asset, liability, equity, revenue, or expense.')
      };
      addAssistantMessage({ text: prompts[intent.prompt] });
      return;
    }

    if (intent.type === 'financial-query') {
      const snapshot = await loadFinancialSnapshot(org.id);
      addAssistantMessage({
        type: 'financial',
        text: t('ملخص مالي مباشر من القيود المرحلة للمنشأة:', 'Live financial summary from the organization’s posted entries:'),
        data: snapshot
      });
      return;
    }

    if (intent.type === 'guide') {
      const target = intent.target && GUIDE_TARGETS.includes(intent.target)
        ? intent.target
        : getGuideTarget(intent.query || originalMessage);
      const guide = getGuide(intent.query || originalMessage, t);
      addAssistantMessage({ ...guide, target });
      return;
    }

    addAssistantMessage({
      text: t(
        'يبدو أنك تستفسر عن موضوع لم أفهمه بعد. يمكنني شرح موضوع محاسبي، أو عرض التقارير، أو تسجيل مصروف، أو إضافة خدمة.',
        'It looks like you have a question I did not understand. I can explain an accounting topic, show reports, record an expense, or add a service.'
      ),
      quickReplies: helpReplies()
    });
  };

  const persistItem = async (itemAction) => {
    const salePrice = Number(itemAction.salePrice);
    const taxRate = Number(itemAction.taxRate);
    const itemName = itemAction.itemName.trim();
    if (!itemName || !Number.isFinite(salePrice) || salePrice <= 0 ||
        !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      throw new Error(t('تحقق من الاسم والسعر ونسبة الضريبة.', 'Check the item name, price, and tax rate.'));
    }

    const { error } = await supabase.from('items').insert([{
      org_id: org.id,
      name_ar: itemName,
      sale_price: salePrice,
      tax_rate: taxRate,
      item_type: itemAction.itemType,
      is_active: true
    }]);
    if (error) throw error;

    addAssistantMessage({
      text: t(`تمت إضافة «${itemName}» إلى قائمة المنشأة.`, `“${itemName}” was added to the organization catalog.`)
    });
  };

  const processMessage = async (message) => {
    const text = message.trim();
    if (!text || busy) return;

    setInput('');
    setBusy(true);
    setActionError('');
    setMessages((current) => [...current, {
      id: createMessageId(),
      role: 'user',
      text
    }]);

    try {
      const classifyMessage = async () => {
        const localIntent = parseLocalAssistantIntent(text);
        if ((isAssistantQuestion(text) && localIntent.type !== 'unknown-question') ||
            localIntent.type === 'add-item' || localIntent.type === 'free-item-candidate') return localIntent;
        let remoteIntent = null;
        if (isGeminiAssistantEnabled) {
          try {
            remoteIntent = await parseWithGemini(text);
          } catch (error) {
            console.warn('Assistant AI classification failed; using local classification.', error);
          }
        }
        return selectAssistantIntent(text, remoteIntent);
      };

      if (isAssistantQuestion(text)) {
        await handleIntent(await classifyMessage(), text);
        return;
      }

      if (pendingAction?.type === 'item' && !pendingAction.missingField && !pendingAction.salePrice) {
        if (/^(?:الغاء|الغى|cancel)$/i.test(normalizeArabic(text))) {
          setPendingAction(null);
          addAssistantMessage({ text: t('تم إلغاء إضافة الصنف.', 'Item creation was cancelled.') });
          return;
        }
        const salePrice = parseStandaloneAmount(text);
        if (salePrice === null || salePrice <= 0) {
          addAssistantMessage({
            text: t('أرسل سعر البيع كرقم فقط لإكمال إضافة الصنف.', 'Reply with the sale price as a number only to finish adding the item.')
          });
          return;
        }

        const pricedAction = { ...pendingAction, salePrice: String(salePrice) };
        setPendingAction(pricedAction);
        addAssistantMessage({
          text: t('اكتملت البيانات. راجع التفاصيل أدناه ثم أكد الحفظ.', 'The details are complete. Review them below and confirm to save.')
        });
        return;
      }

      if (pendingAction?.missingField) {
        if (/^(?:الغاء|الغى|cancel)$/i.test(normalizeArabic(text))) {
          setPendingAction(null);
          addAssistantMessage({ text: t('تم إلغاء الطلب.', 'The request was cancelled.') });
          return;
        }
        const action = { ...pendingAction };
        const field = action.missingField;
        if (field === 'amount' || field === 'salary') {
          const amount = parseStandaloneAmount(text);
          if (amount === null) {
            addAssistantMessage({
              text: t('أرسل المبلغ كرقم فقط لإكمال الطلب.', 'Reply with a number only to complete the request.')
            });
            return;
          }
          action[field] = amount;
        } else if (field === 'paymentMethod') {
          const paymentMethod = getPaymentMethodFromText(text);
          if (!paymentMethod) {
            addAssistantMessage({
              text: t('اختر الصندوق أو البنك/الشبكة أو التقسيط أو البيع الآجل للعميل.', 'Choose cash, bank/card, installments, or customer credit.')
            });
            return;
          }
          action.paymentMethod = paymentMethod;
        } else if (field === 'branchName') {
          const branchName = normalizeArabic(text).replace(/^(?:فرع|branch)\s*/i, '').trim();
          if (!branchName) {
            addAssistantMessage({ text: t('اكتب اسم الفرع.', 'Enter a branch name.') });
            return;
          }
          const { data: branches, error: branchesError } = await supabase
            .from('branches')
            .select('id, name')
            .eq('org_id', org.id);
          if (branchesError) throw branchesError;
          const matches = (branches || []).filter(
            (branch) => normalizeArabic(branch.name) === branchName
          );
          if (matches.length !== 1) {
            addAssistantMessage({
              text: matches.length
                ? t('يوجد أكثر من فرع بهذا الاسم؛ اكتب اسماً أوضح.', 'More than one branch matches. Enter a more specific name.')
                : t(`لم أجد فرعاً باسم «${branchName}». أرسل اسماً موجوداً في قائمة الفروع.`, `No branch named “${branchName}” was found. Use a name from the branch list.`)
            });
            return;
          }
          action.branchId = matches[0].id;
          action.branchName = matches[0].name;
        } else if (field === 'accountType') {
          action.accountType = getAccountTypeFromText(text);
          if (!action.accountType) {
            addAssistantMessage({
              text: t('اكتب تصنيفاً واضحاً: أصل أو خصم أو حقوق ملكية أو إيراد أو مصروف.', 'Enter a valid type: asset, liability, equity, revenue, or expense.')
            });
            return;
          }
        } else if (field === 'accountName') {
          action.accountName = text.trim();
        } else if (field === 'itemName') {
          const item = parseLocalAssistantIntent(text);
          action.itemName = item.type === 'free-item-candidate' ? item.itemName : text.trim();
          if (item.type === 'free-item-candidate' && item.salePrice != null) action.salePrice = String(item.salePrice);
        } else if (field === 'name') {
          const name = text.trim();
          if (!name) {
            addAssistantMessage({ text: t('اكتب الاسم لإكمال الإضافة.', 'Enter a name to continue.') });
            return;
          }
          action.name = name;
        }

        action.missingField = missingFieldForAction(action);
        setPendingAction(action);
        if (action.type === 'item' && !action.missingField && !action.salePrice) {
          addAssistantMessage({ text: t(`ما سعر بيع «${action.itemName}»؟ أرسل السعر رقماً فقط.`, `What is the sale price for “${action.itemName}”? Reply with the number only.`) });
          return;
        }
        if (action.missingField) {
          const prompt = action.missingField === 'amount'
            ? t('ما إجمالي مبلغ البيع شامل الضريبة؟ أرسل المبلغ رقماً فقط.', 'What is the sale total including VAT? Reply with the amount only.')
            : action.missingField === 'paymentMethod'
            ? t('حدد طريقة التحصيل: الصندوق، البنك/الشبكة، أو التقسيط.', 'Choose cash, bank/card, or installments.')
            : action.missingField === 'salary'
            ? t(`ما الراتب الأساسي للموظف «${action.employeeName}»؟ أرسل المبلغ رقماً فقط.`, `What is the base salary for “${action.employeeName}”? Reply with the amount only.`)
            : action.missingField === 'branchName'
            ? t('ما اسم الفرع المطلوب؟', 'What is the branch name?')
            : action.missingField === 'accountType'
            ? t('حدد تصنيف الحساب: أصل أو خصم أو حقوق ملكية أو إيراد أو مصروف.', 'Choose an account type: asset, liability, equity, revenue, or expense.')
            : action.missingField === 'name'
            ? (action.type === 'customer' ? t('ما اسم العميل؟', 'What is the customer name?') : t('ما اسم المورد؟', 'What is the supplier name?'))
            : t('ما اسم الحساب المطلوب؟', 'What is the account name?');
          addAssistantMessage({ text: prompt });
        } else {
          addAssistantMessage({
            text: t('اكتملت البيانات. راجع التفاصيل أدناه ثم أكد التنفيذ.', 'The details are complete. Review them below and confirm to proceed.')
          });
        }
        return;
      }

      setPendingAction(null);
      await handleIntent(await classifyMessage(), text);
    } catch (error) {
      addAssistantMessage({
        text: t(
          `تعذر إكمال الطلب: ${error.message || 'خطأ غير معروف'}`,
          `The request could not be completed: ${error.message || 'Unknown error'}`
        )
      });
    } finally {
      setBusy(false);
    }
  };

  const updatePendingAction = (field, value) => {
    setPendingAction((current) => current ? { ...current, [field]: value } : current);
    setActionError('');
  };

  const confirmPendingAction = async () => {
    if (!pendingAction || saving) return;
    setSaving(true);
    setActionError('');
    try {
      if (pendingAction.type === 'item') {
        await persistItem(pendingAction);
      } else if (pendingAction.type === 'customer' || pendingAction.type === 'supplier') {
        const partnerType = pendingAction.type;
        const name = String(pendingAction.name || '').trim();
        if (!name) {
          throw new Error(partnerType === 'customer'
            ? t('أدخل اسم العميل.', 'Enter a customer name.')
            : t('أدخل اسم المورد.', 'Enter a supplier name.'));
        }

        const { error } = await supabase.from('business_partners').insert([{
          org_id: org.id,
          name,
          partner_type: partnerType,
          phone: String(pendingAction.phone || '').trim() || null,
          tax_number: String(pendingAction.taxNumber || '').trim() || null
        }]);
        if (error) throw error;
        addAssistantMessage({
          text: partnerType === 'customer'
            ? t(`تمت إضافة العميل «${name}».`, `Customer “${name}” was added.`)
            : t(`تمت إضافة المورد «${name}».`, `Supplier “${name}” was added.`)
        });
        onNavigate(partnerType === 'customer' ? 'customers' : 'suppliers');
      } else if (pendingAction.type === 'expense') {
        const amount = Number(pendingAction.amount);
        if (!Number.isFinite(amount) || amount <= 0 || !pendingAction.description.trim()) {
          throw new Error(t('تحقق من مبلغ المصروف وبيانه.', 'Check the expense amount and description.'));
        }

        const result = await createExpenseVoucherAndEntry({
          orgId: org.id,
          branch: activeBranch,
          expenseAccountId: pendingAction.expenseAccountId,
          paymentAccountId: pendingAction.paymentAccountId,
          amount,
          hasVat: pendingAction.hasVat,
          taxRate: region.tax_rate,
          description: pendingAction.description.trim(),
          entryDate: new Date().toISOString().slice(0, 10)
        });
        addAssistantMessage({
          text: t(
            `تم تسجيل سند الصرف ${result.journalEntry.entry_number} وترحيل القيد.`,
            `Expense voucher ${result.journalEntry.entry_number} was recorded and its journal entry posted.`
          )
        });
      } else if (pendingAction.type === 'branch') {
        const usage = await fetchBranchUsage(org.id);
        if (usage.reached) throw new Error(branchLimitMessage(usage, t));
        const branchName = String(pendingAction.branchName || '').trim();
        const city = String(pendingAction.city || branchName).trim();
        if (!branchName || !city) throw new Error(t('أدخل اسم الفرع والمدينة.', 'Enter a branch name and city.'));
        const { data: branches, error: branchesError } = await supabase
            .from('branches')
            .select('name')
            .eq('org_id', org.id);
        if (branchesError) throw branchesError;
        if ((branches || []).some((branch) => normalizeArabic(branch.name) === normalizeArabic(branchName))) {
            throw new Error(t('يوجد فرع بهذا الاسم بالفعل.', 'A branch with this name already exists.'));
        }

        const cashCode = await nextAccountCode(org.id, '1101', 6);
        const { data: cashParent, error: cashParentError } = await supabase
          .from('accounts')
          .select('id, is_active, is_group')
          .eq('org_id', org.id)
          .eq('code', '1101')
          .maybeSingle();
        if (cashParentError) throw cashParentError;
        const { data: cashAccount, error: accountError } = await supabase
            .from('accounts')
            .insert([{
              org_id: org.id,
              code: cashCode,
              name_ar: `صندوق نقدية - ${branchName}`,
              account_type: 'asset',
              parent_id: cashParent?.is_active && cashParent?.is_group ? cashParent.id : null,
              normal_balance: 'debit',
              is_group: false,
              is_active: true,
              is_system: true
            }])
            .select('id')
            .single();
        if (accountError) throw accountError;

        const { error: branchError } = await supabase.from('branches').insert([{
            org_id: org.id,
            name: branchName,
            city,
            is_main: false,
            cash_account_id: cashAccount.id
        }]);
        if (branchError) {
            const message = isBranchLimitError(branchError) ? branchLimitMessage(usage, t) : branchError.message;
            const { error: cleanupError } = await supabase
              .from('accounts')
              .delete()
              .eq('org_id', org.id)
              .eq('id', cashAccount.id);
            if (cleanupError) {
              throw new Error(`${message} ${t('كما تعذر تنظيف حساب الصندوق الذي أُنشئ جزئياً:', 'Cash account cleanup also failed:')} ${cleanupError.message}`);
            }
            throw new Error(message);
        }
        setAccounts((current) => [...current, {
            id: cashAccount.id,
            code: cashCode,
            name_ar: `صندوق نقدية - ${branchName}`,
            account_type: 'asset',
            normal_balance: 'debit',
            is_group: false,
            is_active: true
        }]);
        await Promise.all([onAccountsUpdated?.(), onBranchesUpdated?.()]);
        addAssistantMessage({ text: t(`تم إنشاء الفرع «${branchName}» وربطه بحساب الصندوق ${cashCode}.`, `Branch “${branchName}” was created with cash account ${cashCode}.`) });
        onNavigate('branches');
      } else if (pendingAction.type === 'account') {
        const accountName = String(pendingAction.accountName || '').trim();
        const accountType = pendingAction.accountType;
        if (!accountName || !['asset', 'liability', 'equity', 'revenue', 'expense'].includes(accountType)) {
            throw new Error(t('تحقق من اسم الحساب وتصنيفه.', 'Check the account name and type.'));
        }
        const { data: existingAccounts, error: existingError } = await supabase
            .from('accounts')
            .select('id, name_ar, code, account_type, is_group, is_active')
            .eq('org_id', org.id);
        if (existingError) throw existingError;

        let branch = null;
        if (pendingAction.accountKind === 'cash' && pendingAction.branchName) {
          const { data: branches, error: branchesError } = await supabase
            .from('branches')
            .select('id, name, cash_account_id')
            .eq('org_id', org.id);
          if (branchesError) throw branchesError;
          branch = (branches || []).find(
            (item) => normalizeArabic(item.name) === normalizeArabic(pendingAction.branchName)
          );
        }
        if (pendingAction.accountKind === 'cash' && pendingAction.branchName && !branch) {
            throw new Error(t(`لم يتم العثور على الفرع «${pendingAction.branchName}».`, `Branch “${pendingAction.branchName}” was not found.`));
        }
        if (branch?.cash_account_id) {
            throw new Error(t('هذا الفرع مرتبط بحساب صندوق بالفعل.', 'This branch already has a linked cash account.'));
        }

        const finalName = pendingAction.accountKind === 'cash'
            ? branch
              ? `صندوق نقدية - ${branch.name}`
              : `صندوق نقدية - ${accountName}`
            : pendingAction.accountKind === 'bank'
            ? `بنك ${accountName}`
            : accountName;
        if ((existingAccounts || []).some((account) => normalizeArabic(account.name_ar) === normalizeArabic(finalName))) {
            throw new Error(t('يوجد حساب بهذا الاسم بالفعل.', 'An account with this name already exists.'));
        }

        const codePrefix = pendingAction.accountKind === 'cash'
            ? '1101'
            : pendingAction.accountKind === 'bank'
            ? '1102'
            : accountType === 'expense'
            ? '51'
            : accountType === 'revenue'
            ? '41'
            : accountType === 'liability'
            ? '21'
            : accountType === 'equity'
            ? '31'
            : '12';
        const code = await nextAccountCode(org.id, codePrefix, codePrefix.length === 4 ? 6 : 4);
        const parentAccount = (existingAccounts || [])
          .filter((account) =>
            account.is_active &&
            account.is_group &&
            account.account_type === accountType &&
            code.startsWith(String(account.code)) &&
            code !== account.code
          )
          .sort((left, right) => String(right.code).length - String(left.code).length)[0];
        const { data: createdAccount, error: createError } = await supabase
            .from('accounts')
            .insert([{
              org_id: org.id,
              code,
              name_ar: finalName,
              account_type: accountType,
              parent_id: parentAccount?.id || null,
              normal_balance: ['asset', 'expense'].includes(accountType) ? 'debit' : 'credit',
              is_group: false,
              is_active: true,
              is_system: false
            }])
            .select('id')
            .single();
        if (createError) throw createError;

        if (branch) {
            const { data: linkedBranch, error: linkError } = await supabase
              .from('branches')
              .update({ cash_account_id: createdAccount.id })
              .eq('org_id', org.id)
              .eq('id', branch.id)
              .is('cash_account_id', null)
              .select('id')
              .maybeSingle();
            if (linkError || !linkedBranch) {
              const { error: cleanupError } = await supabase
                .from('accounts')
                .delete()
                .eq('org_id', org.id)
                .eq('id', createdAccount.id);
              const linkFailure = linkError || new Error(t('تعذر ربط حساب الصندوق بالفرع المحدد.', 'Unable to link the cash account to the selected branch.'));
              if (cleanupError) {
                throw new Error(`${linkFailure.message} ${t('كما تعذر تنظيف الحساب الذي أُنشئ جزئياً:', 'Account cleanup also failed:')} ${cleanupError.message}`);
              }
              throw linkFailure;
            }
        }
        setAccounts((current) => [...current, {
            id: createdAccount.id,
            code,
            name_ar: finalName,
            account_type: accountType,
            parent_id: parentAccount?.id || null,
            normal_balance: ['asset', 'expense'].includes(accountType) ? 'debit' : 'credit',
            is_group: false,
            is_active: true
        }]);
        await Promise.all([onAccountsUpdated?.(), branch ? onBranchesUpdated?.() : null]);
        addAssistantMessage({ text: t(`تم إنشاء الحساب «${finalName}» بالرمز ${code}.`, `Account “${finalName}” was created with code ${code}.`) });
        onNavigate('accounts');
      } else if (pendingAction.type === 'employee') {
        const salary = Number(pendingAction.salary);
        if (!pendingAction.employeeName.trim() || !pendingAction.jobTitle.trim() ||
              !pendingAction.branchId || !Number.isFinite(salary) || salary < 0 ||
              Math.abs(salary * 100 - Math.round(salary * 100)) > 1e-7) {
            throw new Error(t('تحقق من اسم الموظف والفرع والراتب الأساسي.', 'Check the employee name, branch, and base salary.'));
        }
        const { data: branch, error: branchError } = await supabase
            .from('branches')
            .select('id')
            .eq('org_id', org.id)
            .eq('id', pendingAction.branchId)
            .maybeSingle();
        if (branchError) throw branchError;
        if (!branch) throw new Error(t('الفرع المحدد غير موجود في المنشأة.', 'The selected branch does not belong to this organization.'));

        const { error } = await supabase.from('employees').insert([{
            org_id: org.id,
            branch_id: pendingAction.branchId,
            full_name: pendingAction.employeeName.trim(),
            job_title: pendingAction.jobTitle.trim(),
            basic_salary: salary,
            status: 'active'
        }]);
        if (error) throw error;
        addAssistantMessage({ text: t(`تمت إضافة الموظف «${pendingAction.employeeName}» براتب أساسي ${formatCurrency(salary, language)}.`, `Employee “${pendingAction.employeeName}” was added with a base salary of ${formatCurrency(salary, language)}.`) });
        onNavigate('employees');
      } else if (pendingAction.type === 'sale') {
        const amount = Number(pendingAction.amount);
        if (!Number.isFinite(amount) || amount <= 0 || !pendingAction.description.trim()) {
            throw new Error(t('تحقق من مبلغ البيع والبيان.', 'Check the sale amount and description.'));
        }
        const { data: branch, error: branchError } = await supabase
            .from('branches')
            .select('id, name, cash_account_id')
            .eq('org_id', org.id)
            .eq('id', pendingAction.branchId)
            .maybeSingle();
        if (branchError) throw branchError;
        if (!branch) throw new Error(t('الفرع المحدد غير موجود في المنشأة.', 'The selected branch does not belong to this organization.'));

        let debitAccountId = null;
        if (pendingAction.paymentMethod === 'customer') {
            const availableAccounts = accounts.length ? accounts : await fetchAccounts();
            let receivableAccount = availableAccounts.find(
              (account) => account.account_type === 'asset' &&
                /(?:ذمم\s*العملاء|حسابات\s*العملاء|عملاء)/i.test(account.name_ar || '')
            );
            if (!receivableAccount) {
              const code = await nextAccountCode(org.id, '12', 4);
              const { data: assetParent, error: assetParentError } = await supabase
                .from('accounts')
                .select('id, is_active, is_group')
                .eq('org_id', org.id)
                .eq('code', '1')
                .maybeSingle();
              if (assetParentError) throw assetParentError;
              const { data: createdReceivable, error: receivableError } = await supabase
                .from('accounts')
                .insert([{
                  org_id: org.id,
                  code,
                  name_ar: 'ذمم العملاء',
                  account_type: 'asset',
                  parent_id: assetParent?.is_active && assetParent?.is_group ? assetParent.id : null,
                  normal_balance: 'debit',
                  is_group: false,
                  is_active: true,
                  is_system: false
                }])
                .select('id')
                .single();
              if (receivableError) throw receivableError;
              receivableAccount = createdReceivable;
              setAccounts((current) => [...current, {
                ...createdReceivable,
                code,
                name_ar: 'ذمم العملاء',
                account_type: 'asset',
                parent_id: assetParent?.is_active && assetParent?.is_group ? assetParent.id : null,
                normal_balance: 'debit',
                is_group: false,
                is_active: true
              }]);
              await onAccountsUpdated?.();
            }
            debitAccountId = receivableAccount.id;
        }

        const result = await createPosInvoiceAndEntry({
            orgId: org.id,
            org,
            branch,
            items: [{
              id: `assistant-${createMessageId()}`,
              name_ar: pendingAction.description.trim(),
              sale_price: amount,
              qty: 1,
              tax_rate: region.tax_rate
            }],
            paymentMethod: pendingAction.paymentMethod,
            debitAccountId
        });
        addAssistantMessage({
            text: t(
              `تم إصدار الفاتورة ${result.invoice.invoice_number} وترحيل القيد ${result.journalEntry.entry_number} إلى ${result.debitAccountName}.`,
              `Invoice ${result.invoice.invoice_number} was issued and journal entry ${result.journalEntry.entry_number} was posted to ${result.debitAccountName}.`
            )
        });
        onNavigate('invoices');
      } else if (pendingAction.type === 'payroll') {
        const { data, error } = await supabase.rpc('post_payroll_run', {
            p_org_id: org.id,
            p_branch_id: pendingAction.branchId,
            p_payroll_month: pendingAction.payrollMonth,
            p_payment_account_id: pendingAction.paymentAccountId
        });
        if (error) throw error;
        const run = Array.isArray(data) ? data[0] : data;
        if (!run?.payroll_run_id || !run?.entry_number) {
            throw new Error(t('لم تُرجع قاعدة البيانات نتيجة مسير صالحة.', 'The database did not return a valid payroll result.'));
        }
        addAssistantMessage({
            text: t(
              `تم ترحيل مسير ${pendingAction.payrollMonth.slice(0, 7)} لعدد ${run.employee_count} موظفاً بإجمالي ${formatCurrency(run.total_amount, language)}، رقم القيد ${run.entry_number}.`,
              `Payroll for ${pendingAction.payrollMonth.slice(0, 7)} was posted for ${run.employee_count} employees, totaling ${formatCurrency(run.total_amount, language)}. Entry ${run.entry_number}.`
            )
        });
        onNavigate('payroll');
      }
      setPendingAction(null);
    } catch (error) {
      setActionError(error.message || t('تعذر حفظ العملية.', 'Unable to save the operation.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    processMessage(input);
  };

  const renderMessage = (message) => {
    if (message.type === 'financial') {
      return (
        <>
          <p>{message.text}</p>
          <dl className="namat-ai-financial-grid">
            <div><dt>{t('الإيرادات', 'Revenue')}</dt><dd>{formatCurrency(message.data.revenue, language)}</dd></div>
            <div><dt>{t('المصروفات', 'Expenses')}</dt><dd>{formatCurrency(message.data.expenses, language)}</dd></div>
            <div><dt>{t('صافي الربح', 'Net profit')}</dt><dd>{formatCurrency(message.data.netProfit, language)}</dd></div>
          </dl>
          <strong className="namat-ai-cash-title">{t('أرصدة الصناديق والبنوك', 'Cash and bank balances')}</strong>
          {message.data.cashBalances.length ? (
            <ul className="namat-ai-cash-list">
              {message.data.cashBalances.map((account, index) => (
                <li key={`${account.accountName}-${index}`}>
                  <span>{account.accountName}</span>
                  <b>{formatCurrency(account.balance, language)}</b>
                </li>
              ))}
            </ul>
          ) : (
            <p className="namat-ai-muted">{t('لا توجد حسابات سيولة مسجلة.', 'No liquidity accounts were found.')}</p>
          )}
        </>
      );
    }

    if (message.type === 'guide') {
      return (
        <>
          <strong>{message.title}</strong>
          <ol className="namat-ai-guide-steps">
            {message.steps.map((step, index) => <li key={index}>{step}</li>)}
          </ol>
          <button type="button" className="namat-ai-navigation-button" onClick={() => onNavigate(message.target)}>
            <ArrowUpRight className="h-4 w-4" />
            {t('الانتقال إلى الشاشة', 'Go to screen')}
          </button>
        </>
      );
    }

    return (
      <>
        <p>{message.text}</p>
        {Array.isArray(message.quickReplies) && message.quickReplies.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
            {message.quickReplies.map((reply) => (
              <button
                key={reply}
                type="button"
                onClick={() => processMessage(reply)}
                disabled={busy || saving}
                style={{
                  padding: '4px 10px',
                  borderRadius: '999px',
                  border: '1px solid #16a34a',
                  background: '#f0fdf4',
                  color: '#15803d',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                {reply}
              </button>
            ))}
          </div>
        )}
      </>
    );
  };

  const expenseAccounts = accounts.filter(
    (account) => account.account_type === 'expense' && account.code.length >= 4
  );
  const liquidityAccounts = accounts.filter(
    (account) =>
      (account.code.startsWith('1101') && account.code.length >= 6) ||
      account.code === '1102'
  );

  return (
    <div className="namat-ai-assistant-root" dir={dir}>
      <button
        type="button"
        className="namat-ai-launcher"
        aria-expanded={isOpen}
        aria-controls="namat-ai-chat"
        onClick={() => setIsOpen((open) => !open)}
      >
        {isOpen ? <X className="h-5 w-5" /> : <Sparkles className="h-5 w-5" />}
        <span>{t('مساعد نمط الذكي', 'Namat AI Assistant')}</span>
      </button>

      {isOpen && (
        <section
          id="namat-ai-chat"
          className="namat-ai-chat"
          role="dialog"
          aria-modal="false"
          aria-label={t('مساعد نمط الذكي', 'Namat AI Assistant')}
        >
          <header className="namat-ai-header">
            <div className="namat-ai-avatar"><Bot className="h-5 w-5" /></div>
            <div className="namat-ai-header-copy">
              <strong>{t('مساعد نمط الذكي', 'Namat AI Assistant')}</strong>
              <span>{org.name}</span>
            </div>
            <button type="button" onClick={() => setIsOpen(false)} aria-label={t('إغلاق', 'Close')}>
              <X className="h-5 w-5" />
            </button>
          </header>

          <div className="namat-ai-messages" aria-live="polite">
            {!messages.length && (
              <div className="namat-ai-welcome">
                <Sparkles className="h-5 w-5" />
                <p>{t('مرحباً! أستطيع إدارة الأصناف والعملاء والموردين والمصروفات والفروع والحسابات والموظفين والمبيعات والرواتب، وفتح التقارير وطباعتها، بأي لهجة عربية تكتب بها.', 'Hello! I can help with items, customers, suppliers, expenses, branches, accounts, employees, sales, payroll, and opening or printing reports, in any Arabic dialect you use.')}</p>
                {isGeminiAssistantEnabled && (
                  <small>{t('يُرسل نص طلبك فقط إلى Gemini لفهمه وتنفيذه بدقة.', 'Only your request text is sent to Gemini to understand and execute it accurately.')}</small>
                )}
              </div>
            )}

            {messages.map((message) => (
              <div key={message.id} className={`namat-ai-message is-${message.role}`}>
                {renderMessage(message)}
              </div>
            ))}

            {pendingAction && !pendingAction.missingField ? (
              <div className="namat-ai-confirmation">
                <div className="namat-ai-confirmation-heading">
                  <Check className="h-4 w-4" />
                  <strong>{t('راجع التفاصيل قبل الحفظ', 'Review before saving')}</strong>
                </div>

                {pendingAction.type === 'item' ? (
                  <>
                    <label>
                      {t('اسم الصنف أو الخدمة', 'Item or service name')}
                      <input
                        value={pendingAction.itemName}
                        onChange={(event) => updatePendingAction('itemName', event.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <div className="namat-ai-form-row">
                      <label>
                        {t('سعر البيع', 'Sale price')} ({currency})
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={pendingAction.salePrice}
                          onChange={(event) => updatePendingAction('salePrice', event.target.value)}
                        />
                      </label>
                      <label>
                        {t('النوع', 'Type')}
                        <select
                          value={pendingAction.itemType}
                          onChange={(event) => updatePendingAction('itemType', event.target.value)}
                        >
                          <option value="service">{t('خدمة', 'Service')}</option>
                          <option value="product">{t('منتج', 'Product')}</option>
                        </select>
                      </label>
                    </div>
                    <label>
                      {t('نسبة الضريبة (%)', 'Tax rate (%)')}
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="0.01"
                        value={pendingAction.taxRate}
                        onChange={(event) => updatePendingAction('taxRate', event.target.value)}
                      />
                    </label>
                  </>
                ) : pendingAction.type === 'customer' || pendingAction.type === 'supplier' ? (
                  <>
                    <label>
                      {pendingAction.type === 'customer' ? t('اسم العميل', 'Customer name') : t('اسم المورد', 'Supplier name')}
                      <input
                        value={pendingAction.name}
                        onChange={(event) => updatePendingAction('name', event.target.value)}
                        maxLength={120}
                      />
                    </label>
                    <div className="namat-ai-form-row">
                      <label>
                        {t('رقم الجوال', 'Mobile number')}
                        <input
                          dir="ltr"
                          value={pendingAction.phone}
                          onChange={(event) => updatePendingAction('phone', event.target.value)}
                          maxLength={30}
                        />
                      </label>
                      <label>
                        {t('الرقم الضريبي', 'Tax number')}
                        <input
                          dir="ltr"
                          value={pendingAction.taxNumber}
                          onChange={(event) => updatePendingAction('taxNumber', event.target.value)}
                          maxLength={30}
                        />
                      </label>
                    </div>
                  </>
                ) : pendingAction.type === 'expense' ? (
                  <>
                    <label>
                      {t('بيان المصروف', 'Expense description')}
                      <input
                        value={pendingAction.description}
                        onChange={(event) => updatePendingAction('description', event.target.value)}
                        maxLength={180}
                      />
                    </label>
                    <div className="namat-ai-form-row">
                      <label>
                        {t('المبلغ', 'Amount')} ({currency})
                        <input
                          type="number"
                          min="0.01"
                          step="0.01"
                          value={pendingAction.amount}
                          onChange={(event) => updatePendingAction('amount', event.target.value)}
                        />
                      </label>
                      <label>
                        {t('بند المصروف', 'Expense account')}
                        <select
                          value={pendingAction.expenseAccountId}
                          onChange={(event) => updatePendingAction('expenseAccountId', event.target.value)}
                        >
                          {expenseAccounts.map((account) => (
                            <option key={account.id} value={account.id}>{account.code} - {account.name_ar}</option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <label>
                      {t('حساب الدفع', 'Payment account')}
                      <select
                        value={pendingAction.paymentAccountId}
                        onChange={(event) => updatePendingAction('paymentAccountId', event.target.value)}
                      >
                        {liquidityAccounts.map((account) => (
                          <option key={account.id} value={account.id}>{account.code} - {account.name_ar}</option>
                        ))}
                      </select>
                    </label>
                    <label className="namat-ai-checkbox">
                      <input
                        type="checkbox"
                        checked={pendingAction.hasVat}
                        onChange={(event) => updatePendingAction('hasVat', event.target.checked)}
                      />
                      {t('المبلغ شامل ضريبة القيمة المضافة', 'Amount includes VAT')} ({region.tax_rate}%)
                    </label>
                    <p className="namat-ai-muted">
                      {t(`الفرع النشط: ${activeBranch?.name || '—'}`, `Active branch: ${activeBranch?.name || '—'}`)}
                    </p>
                  </>
                ) : pendingAction.type === 'branch' ? (
                  <dl className="namat-ai-action-summary">
                    <div><dt>{t('اسم الفرع', 'Branch')}</dt><dd>{pendingAction.branchName}</dd></div>
                    <div><dt>{t('المدينة', 'City')}</dt><dd>{pendingAction.city}</dd></div>
                    <div className="namat-ai-muted">{t('سيُنشأ حساب صندوق مستقل ويرتبط بالفرع.', 'A separate cash account will be created and linked to this branch.')}</div>
                  </dl>
                ) : pendingAction.type === 'account' ? (
                  <dl className="namat-ai-action-summary">
                    <div><dt>{t('اسم الحساب', 'Account')}</dt><dd>{pendingAction.accountName}</dd></div>
                    <div><dt>{t('التصنيف', 'Type')}</dt><dd>{t(
                      { asset: 'أصل', liability: 'خصم', equity: 'حقوق ملكية', revenue: 'إيراد', expense: 'مصروف' }[pendingAction.accountType] || 'غير محدد',
                      { asset: 'Asset', liability: 'Liability', equity: 'Equity', revenue: 'Revenue', expense: 'Expense' }[pendingAction.accountType] || 'Unspecified'
                    )}</dd></div>
                    {pendingAction.branchName && <div><dt>{t('الفرع', 'Branch')}</dt><dd>{pendingAction.branchName}</dd></div>}
                    <div className="namat-ai-muted">{t('سيُولّد رمز الحساب التالي ضمن تصنيفه تلقائياً.', 'The next account code in this category will be generated automatically.')}</div>
                  </dl>
                ) : pendingAction.type === 'employee' ? (
                  <dl className="namat-ai-action-summary">
                    <div><dt>{t('الموظف', 'Employee')}</dt><dd>{pendingAction.employeeName}</dd></div>
                    <div><dt>{t('المسمى', 'Job title')}</dt><dd>{pendingAction.jobTitle}</dd></div>
                    <div><dt>{t('الفرع', 'Branch')}</dt><dd>{pendingAction.branchName}</dd></div>
                    <div><dt>{t('الراتب الأساسي', 'Base salary')}</dt><dd>{formatCurrency(pendingAction.salary, language)}</dd></div>
                  </dl>
                ) : pendingAction.type === 'sale' ? (
                  <dl className="namat-ai-action-summary">
                    <div><dt>{t('البيان', 'Description')}</dt><dd>{pendingAction.description}</dd></div>
                    <div><dt>{t('الإجمالي شامل الضريبة', 'Total including VAT')}</dt><dd>{formatCurrency(pendingAction.amount, language)}</dd></div>
                    <div><dt>{t('طريقة التحصيل', 'Payment method')}</dt><dd>{t(
                      { cash: 'الصندوق', card: 'البنك / الشبكة', bnpl: 'التقسيط', customer: 'آجل - ذمم العملاء' }[pendingAction.paymentMethod] || 'غير محددة',
                      { cash: 'Cash', card: 'Bank / card', bnpl: 'Installments', customer: 'Credit - customer receivable' }[pendingAction.paymentMethod] || 'Unspecified'
                    )}</dd></div>
                    <div><dt>{t('الفرع', 'Branch')}</dt><dd>{pendingAction.branchName}</dd></div>
                    <div className="namat-ai-muted">{t('سيتم إصدار فاتورة ضريبية وترحيل قيد المبيعات بعد التأكيد.', 'A tax invoice and posted sales entry will be created after confirmation.')}</div>
                  </dl>
                ) : pendingAction.type === 'payroll' ? (
                  <dl className="namat-ai-action-summary">
                    <div><dt>{t('الشهر', 'Month')}</dt><dd>{pendingAction.payrollMonth.slice(0, 7)}</dd></div>
                    <div><dt>{t('عدد الموظفين', 'Employees')}</dt><dd>{pendingAction.employeeCount}</dd></div>
                    <div><dt>{t('الإجمالي', 'Total')}</dt><dd>{formatCurrency(pendingAction.totalAmount, language)}</dd></div>
                    <div><dt>{t('الفرع', 'Branch')}</dt><dd>{pendingAction.branchName}</dd></div>
                    <div><dt>{t('حساب الدفع', 'Payment account')}</dt><dd>{pendingAction.paymentAccountName}</dd></div>
                    <div className="namat-ai-muted">{t('سيُرحّل قيد الرواتب مرة واحدة للشهر المحدد.', 'A payroll journal entry will be posted once for the selected month.')}</div>
                  </dl>
                ) : null}

                {actionError && <p className="namat-ai-error" role="alert">{actionError}</p>}
                <div className="namat-ai-confirmation-actions">
                  <button type="button" onClick={() => setPendingAction(null)} disabled={saving}>
                    {t('إلغاء', 'Cancel')}
                  </button>
                  <button type="button" onClick={confirmPendingAction} disabled={saving}>
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                    {saving ? t('جاري الحفظ...', 'Saving...') : t('تأكيد وحفظ', 'Confirm and save')}
                  </button>
                </div>
              </div>
            ) : null}

            {busy && (
              <div className="namat-ai-message is-assistant namat-ai-thinking">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('أراجع طلبك...', 'Working on your request...')}
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {!messages.length && (
            <div className="namat-ai-suggestions">
              {QUICK_PROMPTS.map((prompt) => {
                const SuggestionIcon = prompt.icon;
                return (
                  <button
                    key={prompt.en}
                    type="button"
                    onClick={() => processMessage(language === 'ar' ? prompt.ar : prompt.en)}
                    disabled={busy}
                  >
                    <SuggestionIcon className="h-4 w-4" />
                    {language === 'ar' ? prompt.ar : prompt.en}
                  </button>
                );
              })}
            </div>
          )}

          {accountsError && (
            <p className="namat-ai-inline-error" role="alert">{accountsError}</p>
          )}
          {accountsLoading && (
            <p className="namat-ai-account-loading">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {t('تحميل حسابات المنشأة...', 'Loading organization accounts...')}
            </p>
          )}

          <form className="namat-ai-input-form" onSubmit={handleSubmit}>
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t('اكتب طلبك هنا...', 'Type your request...')}
              aria-label={t('رسالة إلى المساعد', 'Message the assistant')}
              disabled={busy || saving}
            />
            <button type="submit" disabled={!input.trim() || busy || saving} aria-label={t('إرسال', 'Send')}>
              <Send className="h-4 w-4" />
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
