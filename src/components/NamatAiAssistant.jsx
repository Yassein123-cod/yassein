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
import { formatCurrency } from '../utils/formatters';
import { createExpenseVoucherAndEntry } from '../services/voucherService';
import {
  isGeminiAssistantEnabled,
  normalizeArabic,
  parseStandaloneAmount,
  parseLocalAssistantIntent,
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

const GUIDE_TARGETS = ['pos', 'items', 'expenses', 'journal', 'branches', 'settings', 'reports'];
const REPORT_PRINT_TARGETS = {
  summary: 'financial-summary',
  'income-statement': 'income-statement',
  'trial-balance': 'trial-balance'
};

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

  if (/(?:نقاط\s*البيع|فاتوره|pos|point\s+of\s+sale|invoice)/i.test(text)) {
    target = 'pos';
    title = t('استخدام نقطة البيع', 'Using point of sale');
    steps = [
      t('افتح «نقاط البيع» من القائمة الجانبية.', 'Open “Point of sale” from the sidebar.'),
      t('اختر الأصناف لتضاف إلى الفاتورة، ثم راجع الكمية والإجمالي.', 'Select items to add them to the invoice, then review quantities and totals.'),
      t('حدد طريقة الدفع واضغط «إصدار الفاتورة وترحيل القيد».', 'Choose a payment method and select “Issue invoice and post entry”.')
    ];
  } else if (/(?:قيد|قيود|journal|entry)/i.test(text)) {
    target = 'journal';
    title = t('إدارة القيود اليومية', 'Managing journal entries');
    steps = [
      t('افتح «القيود اليومية» من القائمة الجانبية.', 'Open “Journal entries” from the sidebar.'),
      t('اختر إضافة قيد، ثم أدخل التاريخ والفرع والبيان وأسطر الحسابات.', 'Select Add entry, then enter the date, branch, description, and account lines.'),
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
  } else if (/(?:ضريب|zatca|vat|tax)/i.test(text)) {
    target = 'settings';
    title = t('إعداد بيانات الضريبة', 'Setting up tax details');
    steps = [
      t('افتح «إعدادات المنشأة والضريبة» من القائمة الجانبية.', 'Open “Organization & tax settings” from the sidebar.'),
      t('أدخل الرقم الضريبي والعنوان وبيانات المنشأة.', 'Enter the VAT number, address, and organization details.'),
      t('احفظ التغييرات لتظهر في الفواتير والتقارير.', 'Save changes to use them on invoices and reports.')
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
    target = 'expenses';
    title = t('تسجيل مصروف أو تحويل', 'Recording an expense or transfer');
    steps = [
      t('افتح «المصروفات والتحويلات» من القائمة الجانبية.', 'Open “Expenses & transfers” from the sidebar.'),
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
  onPrintReport
}) {
  const { language, t } = useLanguage();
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

  const getGuideTarget = (query) => {
    const text = normalizeArabic(query);
    if (/(?:نقاط\s*البيع|فاتوره|pos|point\s+of\s+sale|invoice)/i.test(text)) return 'pos';
    if (/(?:قيد|قيود|journal|entry)/i.test(text)) return 'journal';
    if (/(?:فرع|فروع|branch)/i.test(text)) return 'branches';
    if (/(?:ضريب|zatca|vat|tax)/i.test(text)) return 'settings';
    if (/(?:صنف|منتج|خدمه|مخزون|item|product|service|inventory)/i.test(text)) return 'items';
    if (/(?:مصروف|سند|تحويل|expense|voucher|transfer)/i.test(text)) return 'expenses';
    return 'reports';
  };

  const prepareAction = async (intent) => {
    setActionError('');
    if (intent.type === 'add-item') {
      const salePrice = Number(intent.salePrice);
      const hasSalePrice = Number.isFinite(salePrice) && salePrice > 0;
      setPendingAction({
        type: 'item',
        itemName: intent.itemName,
        salePrice: hasSalePrice ? String(salePrice) : '',
        itemType: intent.itemType || 'service',
        taxRate: '15'
      });
      if (!hasSalePrice) {
        addAssistantMessage({
          text: t(
            `ما سعر بيع «${intent.itemName}»؟ أرسل السعر رقماً فقط.`,
            `What is the sale price for “${intent.itemName}”? Reply with the number only.`
          )
        });
      }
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
      expenseAccountId: expenseAccounts[0].id,
      paymentAccountId: paymentAccount.id,
      hasVat: false
    });
  };

  const handleIntent = async (intent, originalMessage) => {
    if (intent.type === 'add-item' || intent.type === 'add-expense') {
      await prepareAction(intent);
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

    if (intent.type === 'clarify') {
      const prompts = {
        'item-price': t('ما سعر بيع الصنف؟ أرسل الاسم والسعر معاً، مثلاً: أضف خدمة مساج 150 ريال.', 'What is the sale price? Send the name and price, for example: Add massage service for 150 SAR.'),
        'item-name': t('ما اسم الصنف أو الخدمة؟ أرسل الاسم والسعر معاً.', 'What is the item or service name? Send the name and price together.'),
        'expense-amount': t('ما مبلغ المصروف؟ أرسل البيان والمبلغ، مثلاً: سجل مصروف كهرباء 500 ريال.', 'What is the expense amount? Send the description and amount, for example: Record electricity expense for 500 SAR.'),
        'expense-description': t('ما بيان المصروف؟ أرسل البيان والمبلغ معاً.', 'What is the expense description? Send the description and amount together.')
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
        'لم أتمكن من فهم الطلب. جرّب طلباً مثل «أضف خدمة مساج 150 ريال» أو اختر أحد الاقتراحات.',
        'I could not understand that request. Try “Add massage service for 150 SAR” or choose a suggestion.'
      )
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
      if (pendingAction?.type === 'item' && !pendingAction.salePrice) {
        const salePrice = parseStandaloneAmount(text);
        if (salePrice === null || salePrice <= 0) {
          addAssistantMessage({
            text: t('أرسل سعر البيع كرقم فقط لإكمال إضافة الصنف.', 'Reply with the sale price as a number only to finish adding the item.')
          });
          return;
        }

        const pricedAction = { ...pendingAction, salePrice: String(salePrice) };
        setPendingAction(pricedAction);
        setSaving(true);
        try {
          await persistItem(pricedAction);
          setPendingAction(null);
        } finally {
          setSaving(false);
        }
        return;
      }

      setPendingAction(null);
      let intent = parseLocalAssistantIntent(text);
      if (intent.type === 'unknown' && isGeminiAssistantEnabled) {
        intent = await parseWithGemini(text);
      }
      await handleIntent(intent || { type: 'unknown' }, text);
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
      } else {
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
          description: pendingAction.description.trim(),
          entryDate: new Date().toISOString().slice(0, 10)
        });
        addAssistantMessage({
          text: t(
            `تم تسجيل سند الصرف ${result.journalEntry.entry_number} وترحيل القيد.`,
            `Expense voucher ${result.journalEntry.entry_number} was recorded and its journal entry posted.`
          )
        });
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

    return <p>{message.text}</p>;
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
                <p>{t('مرحباً! أستطيع مساعدتك في الأصناف والمصروفات والاستفسارات المالية واستخدام النظام.', 'Hello! I can help with items, expenses, financial questions, and using the system.')}</p>
                {isGeminiAssistantEnabled && (
                  <small>{t('عند الحاجة للتحليل، يُرسل نص طلبك فقط إلى Gemini.', 'For complex parsing, only your request text is sent to Gemini.')}</small>
                )}
              </div>
            )}

            {messages.map((message) => (
              <div key={message.id} className={`namat-ai-message is-${message.role}`}>
                {renderMessage(message)}
              </div>
            ))}

            {pendingAction && (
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
                        {t('سعر البيع (ر.س)', 'Sale price (SAR)')}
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
                ) : (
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
                        {t('المبلغ (ر.س)', 'Amount (SAR)')}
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
                      {t('المبلغ شامل ضريبة القيمة المضافة 15%', 'Amount includes 15% VAT')}
                    </label>
                    <p className="namat-ai-muted">
                      {t(`الفرع النشط: ${activeBranch?.name || '—'}`, `Active branch: ${activeBranch?.name || '—'}`)}
                    </p>
                  </>
                )}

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
            )}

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
