import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Landmark,
  Link2,
  Loader2,
  PlayCircle,
  Unlink,
  Upload
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { organizationRegion } from '../config/regions';
import {
  formatCurrency as formatLocalizedCurrency,
  formatDate,
  formatNumber
} from '../utils/formatters';
import {
  DEFAULT_MAX_COMMISSION_PERCENT,
  DEFAULT_TOLERANCE_DAYS,
  MAX_STATEMENT_FILE_BYTES,
  assignRowKeys,
  buildManualMatch,
  columnLabel,
  commissionTotalCents,
  convertStatementRows,
  detectHeaderRow,
  detectMapping,
  isMappingComplete,
  matchTransactions,
  readStatementGrid,
  toReconciliationItems
} from '../services/bankReconciliationEngine';
import {
  loadReconciledBankKeys,
  loadReconciliationHistory,
  loadSystemLines,
  postBankReconciliation
} from '../services/bankReconciliationService';

const STATUS_STYLES = {
  matched: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  commission: 'bg-amber-50 text-amber-800 border-amber-200',
  unmatched: 'bg-rose-50 text-rose-800 border-rose-200'
};
const ROW_STYLES = {
  matched: 'bg-emerald-50/60',
  commission: 'bg-amber-50/70',
  unmatched: 'bg-rose-50/60'
};

function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const accountLabel = (account) => `${account.code} - ${account.name_ar}`;

const inputClass = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100';

export default function BankReconciliation({ org, activeBranch }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const region = organizationRegion(org);
  const money = useCallback((cents) => formatLocalizedCurrency(cents / 100, language, {
    currency: region.currency_code,
    currencySymbol: region.currency_symbol
  }), [language, region.currency_code, region.currency_symbol]);

  const [accounts, setAccounts] = useState([]);
  const [loadingAccounts, setLoadingAccounts] = useState(true);
  const [bankAccountId, setBankAccountId] = useState('');
  const [expenseAccountId, setExpenseAccountId] = useState('');
  const [dateFrom, setDateFrom] = useState(() => `${localDate().slice(0, 8)}01`);
  const [dateTo, setDateTo] = useState(() => localDate());
  const [toleranceDays, setToleranceDays] = useState(DEFAULT_TOLERANCE_DAYS);
  const [maxCommissionPercent, setMaxCommissionPercent] = useState(DEFAULT_MAX_COMMISSION_PERCENT);

  const [file, setFile] = useState(null);
  const [headerRow, setHeaderRow] = useState(0);
  const [mapping, setMapping] = useState(null);
  const [reverse, setReverse] = useState(false);

  const [result, setResult] = useState(null);
  const [unchecked, setUnchecked] = useState(() => new Set());
  const [selectedBank, setSelectedBank] = useState('');
  const [selectedSystem, setSelectedSystem] = useState('');
  const [filter, setFilter] = useState('all');
  const [running, setRunning] = useState(false);
  const [posting, setPosting] = useState(false);
  const [history, setHistory] = useState([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const explainError = useCallback((error) => {
    const message = String(error?.message || error || '');
    if (error?.code === 'PGRST202' || /could not find the function|schema cache|does not exist/i.test(message)) {
      return t('جداول أو دوال التسوية البنكية غير موجودة. نفّذ ملف الترحيل 20261208000006_bank_reconciliation.sql في Supabase أولاً.',
        'The reconciliation tables or functions are missing. Run migration 20261208000006_bank_reconciliation.sql in Supabase first.');
    }
    if (/duplicate key|already reconciled/i.test(message)) {
      return t('إحدى الحركات سُوّيت مسبقاً. أعد تشغيل المطابقة لاستبعاد الحركات المسوّاة.',
        'One of the movements was already reconciled. Run the matching again to exclude reconciled movements.');
    }
    if (/subscription expired/i.test(message)) {
      return t('انتهى الاشتراك؛ تجديده مطلوب قبل ترحيل القيود.', 'The subscription has expired; renew it before posting entries.');
    }
    if (message === 'ROW_LIMIT') return t('الكشف يتجاوز 5000 حركة. قسّمه إلى فترات أصغر.', 'The statement exceeds 5,000 rows. Split it into shorter periods.');
    if (message === 'EMPTY_FILE') return t('الملف لا يحتوي على بيانات.', 'The file contains no data.');
    if (message === 'TOO_MANY_ROWS') return t('عدد الحركات كبير جداً؛ قلّص الفترة.', 'Too many movements; shorten the period.');
    return message || t('حدث خطأ غير متوقع.', 'An unexpected error occurred.');
  }, [t]);

  useEffect(() => {
    let active = true;
    supabase
      .from('accounts')
      .select('id, code, name_ar, account_type')
      .eq('org_id', org.id)
      .eq('is_active', true)
      .eq('is_group', false)
      .order('code', { ascending: true })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setErrorMsg(explainError(error));
        else setAccounts(data || []);
        setLoadingAccounts(false);
      });
    return () => {
      active = false;
    };
  }, [org.id, explainError]);

  const refreshHistory = useCallback(() => {
    loadReconciliationHistory(org.id).then(setHistory).catch(() => setHistory([]));
  }, [org.id]);

  useEffect(() => {
    let active = true;
    loadReconciliationHistory(org.id).then((rows) => {
      if (active) setHistory(rows);
    }).catch(() => {});
    return () => {
      active = false;
    };
  }, [org.id]);

  const assetAccounts = useMemo(() => accounts.filter((account) => account.account_type === 'asset'), [accounts]);
  const bankAccounts = useMemo(() => {
    const banking = assetAccounts.filter((account) => /^(1102|1103)/.test(account.code));
    return banking.length ? banking : assetAccounts;
  }, [assetAccounts]);
  const expenseAccounts = useMemo(() => accounts.filter((account) => account.account_type === 'expense'), [accounts]);
  const accountNames = useMemo(
    () => Object.fromEntries(accounts.map((account) => [account.id, accountLabel(account)])),
    [accounts]
  );

  const effectiveBankAccountId = bankAccountId || bankAccounts[0]?.id || '';
  const effectiveExpenseAccountId = expenseAccountId ||
    expenseAccounts.find((account) => account.code === '5103')?.id ||
    expenseAccounts[0]?.id || '';

  const parsed = useMemo(() => {
    if (!file || !mapping || !isMappingComplete(mapping)) return null;
    try {
      return convertStatementRows(file.grid, { headerRowIndex: headerRow, mapping, reverse });
    } catch (error) {
      return { rows: [], errors: [], ignored: 0, fatal: error.message };
    }
  }, [file, mapping, headerRow, reverse]);

  const columnOptions = useMemo(() => {
    if (!file) return [];
    const width = Math.max(
      file.grid[headerRow]?.length || 0,
      ...file.grid.slice(headerRow, headerRow + 60).map((row) => row.length)
    );
    return Array.from({ length: width }, (_, index) => {
      const header = String(file.grid[headerRow]?.[index] ?? '').trim();
      return { value: index, label: `${columnLabel(index)} — ${header || t('(بدون عنوان)', '(no header)')}` };
    });
  }, [file, headerRow, t]);

  const resetResults = () => {
    setResult(null);
    setUnchecked(new Set());
    setSelectedBank('');
    setSelectedSystem('');
    setSuccessMsg('');
  };

  const handleFile = async (event) => {
    const selected = event.target.files?.[0];
    event.target.value = '';
    setErrorMsg('');
    resetResults();
    if (!selected) return;

    if (!/\.(xlsx|xls|csv)$/i.test(selected.name)) {
      setErrorMsg(t('اختر ملف Excel (.xlsx أو .xls) أو CSV.', 'Choose an Excel (.xlsx, .xls) or CSV file.'));
      return;
    }
    if (selected.size > MAX_STATEMENT_FILE_BYTES) {
      setErrorMsg(t('حجم الملف يتجاوز 10 ميجابايت.', 'The file exceeds 10 MB.'));
      return;
    }
    try {
      const { grid, sheetName } = await readStatementGrid(await selected.arrayBuffer(), selected.name);
      const detectedRow = detectHeaderRow(grid);
      setFile({ name: selected.name, grid, sheetName });
      setHeaderRow(detectedRow);
      setMapping(detectMapping(grid[detectedRow]));
      setReverse(false);
    } catch (error) {
      setFile(null);
      setMapping(null);
      setErrorMsg(explainError(error) === String(error?.message)
        ? t('تعذر قراءة الملف. تحقق من صيغته.', 'Unable to read the file. Check its format.')
        : explainError(error));
    }
  };

  const changeHeaderRow = (rowNumber) => {
    if (!file) return;
    const index = Math.min(Math.max(rowNumber - 1, 0), file.grid.length - 1);
    setHeaderRow(index);
    setMapping(detectMapping(file.grid[index]));
    resetResults();
  };

  const updateMapping = (changes) => {
    setMapping((current) => ({ ...current, ...changes }));
    resetResults();
  };

  const canRun = Boolean(
    effectiveBankAccountId && dateFrom && dateTo && dateFrom <= dateTo &&
    parsed && !parsed.fatal && parsed.rows.length > 0
  );

  const runMatching = async () => {
    if (!canRun || running) return;
    setRunning(true);
    setErrorMsg('');
    resetResults();
    try {
      const keyedRows = assignRowKeys(parsed.rows);
      const rowsInPeriod = keyedRows.filter((row) => row.date >= dateFrom && row.date <= dateTo);
      const [lines, reconciledKeys] = await Promise.all([
        loadSystemLines({ orgId: org.id, accountId: effectiveBankAccountId, from: dateFrom, to: dateTo, toleranceDays }),
        loadReconciledBankKeys({ orgId: org.id, accountId: effectiveBankAccountId, from: dateFrom, to: dateTo })
      ]);
      const freshRows = rowsInPeriod.filter((row) => !reconciledKeys.has(row.key));
      const openLines = lines.filter((line) => !line.reconciled);
      const outcome = matchTransactions(freshRows, openLines, {
        toleranceDays,
        maxCommissionPercent,
        periodFrom: dateFrom,
        periodTo: dateTo
      });
      setResult({
        ...outcome,
        stats: {
          outsidePeriod: keyedRows.length - rowsInPeriod.length,
          reconciledBank: rowsInPeriod.length - freshRows.length,
          reconciledSystem: lines.length - openLines.length,
          invalidRows: parsed.errors.length
        }
      });
    } catch (error) {
      setErrorMsg(explainError(error));
    } finally {
      setRunning(false);
    }
  };

  const byDate = (a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id));

  const handleManualMatch = () => {
    const bank = result?.bankOnly.find((row) => row.id === selectedBank);
    const system = result?.systemOnly.find((line) => line.id === selectedSystem);
    if (!bank || !system) return;
    const outcome = buildManualMatch(bank, system, { maxCommissionPercent });
    if (!outcome.ok) {
      const reasons = {
        direction: t('اتجاه الحركتين مختلف (إيداع مقابل سحب).', 'The two movements have different directions (deposit vs withdrawal).'),
        exceeds: t('مبلغ الكشف أكبر من مبلغ النظام؛ لا يمكن ترحيله كعمولة.', 'The statement amount exceeds the system amount; it cannot be posted as a commission.'),
        withdrawal: t('السحوبات يجب أن تتطابق تماماً.', 'Withdrawals must match exactly.'),
        cap: t('الفرق يتجاوز الحد الأقصى لنسبة العمولة. ارفع الحد من الإعدادات إن كان مقصوداً.', 'The difference exceeds the maximum commission percentage. Raise the limit in the settings if intended.')
      };
      setErrorMsg(reasons[outcome.reason]);
      return;
    }
    setErrorMsg('');
    setResult((current) => ({
      ...current,
      matches: [...current.matches, outcome.match],
      bankOnly: current.bankOnly.filter((row) => row.id !== bank.id),
      systemOnly: current.systemOnly.filter((line) => line.id !== system.id)
    }));
    setSelectedBank('');
    setSelectedSystem('');
  };

  const handleUnmatch = (match) => {
    setResult((current) => ({
      ...current,
      matches: current.matches.filter((item) => item.id !== match.id),
      bankOnly: [...current.bankOnly, match.bank].sort(byDate),
      systemOnly: [...current.systemOnly, match.system].sort(byDate)
    }));
    setUnchecked((current) => {
      const next = new Set(current);
      next.delete(match.id);
      return next;
    });
  };

  const toggleChecked = (matchId) => {
    setUnchecked((current) => {
      const next = new Set(current);
      if (next.has(matchId)) next.delete(matchId);
      else next.add(matchId);
      return next;
    });
  };

  const chosenMatches = result ? result.matches.filter((match) => !unchecked.has(match.id)) : [];
  const chosenCommission = commissionTotalCents(chosenMatches);
  const needsExpenseAccount = chosenCommission > 0;
  const canSettle = chosenMatches.length > 0 && Boolean(activeBranch?.id) &&
    (!needsExpenseAccount || Boolean(effectiveExpenseAccountId));

  const settle = async () => {
    if (!canSettle || posting) return;
    const confirmation = window.confirm(t(
      `سيتم تسجيل ${chosenMatches.length} حركة كمسوّاة${needsExpenseAccount ? ` وترحيل قيد عمولات بقيمة ${money(chosenCommission)}` : ''}. لا يمكن التراجع عن هذه التسوية. متابعة؟`,
      `${chosenMatches.length} movements will be recorded as reconciled${needsExpenseAccount ? ` and a commission entry of ${money(chosenCommission)} will be posted` : ''}. This cannot be undone. Continue?`
    ));
    if (!confirmation) return;

    setPosting(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const posted = await postBankReconciliation({
        orgId: org.id,
        branchId: activeBranch.id,
        bankAccountId: effectiveBankAccountId,
        expenseAccountId: needsExpenseAccount ? effectiveExpenseAccountId : null,
        periodFrom: dateFrom,
        periodTo: dateTo,
        statementName: file?.name,
        items: toReconciliationItems(chosenMatches)
      });
      const postedIds = new Set(chosenMatches.map((match) => match.id));
      setResult((current) => ({
        ...current,
        matches: current.matches.filter((match) => !postedIds.has(match.id))
      }));
      setSuccessMsg(posted.entry_number
        ? t(`تمت تسوية ${posted.matched_count} حركة وترحيل قيد العمولات ${posted.entry_number} بقيمة ${money(Math.round(posted.commission_total * 100))}.`,
          `${posted.matched_count} movements reconciled and commission entry ${posted.entry_number} posted for ${money(Math.round(posted.commission_total * 100))}.`)
        : t(`تمت تسوية ${posted.matched_count} حركة.`, `${posted.matched_count} movements reconciled.`));
      refreshHistory();
    } catch (error) {
      setErrorMsg(explainError(error));
    } finally {
      setPosting(false);
    }
  };

  const tableRows = useMemo(() => {
    if (!result) return [];
    const rows = [
      ...result.matches.map((match) => ({ key: match.id, status: match.kind, bank: match.bank, system: match.system, match })),
      ...result.bankOnly.map((bank) => ({ key: `b-${bank.id}`, status: 'unmatched', bank, system: null })),
      ...result.systemOnly.map((system) => ({ key: `s-${system.id}`, status: 'unmatched', bank: null, system }))
    ];
    rows.sort((a, b) => (a.bank || a.system).date.localeCompare((b.bank || b.system).date));
    return filter === 'all' ? rows : rows.filter((row) => row.status === filter);
  }, [result, filter]);

  const counts = result ? {
    matched: result.matches.filter((match) => match.kind === 'matched').length,
    commission: result.matches.filter((match) => match.kind === 'commission').length,
    commissionCents: commissionTotalCents(result.matches),
    bankOnly: result.bankOnly.length,
    systemOnly: result.systemOnly.length
  } : null;

  const amountClass = (cents) => (cents < 0 ? 'text-rose-700' : 'text-emerald-700');
  const statusLabel = (status) => ({
    matched: t('متطابقة', 'Matched'),
    commission: t('فرق عمولة', 'Commission'),
    unmatched: t('غير مطابقة', 'Unmatched')
  }[status]);
  const numberFormat = { minimumFractionDigits: 0, maximumFractionDigits: 0 };

  return (
    <section className="space-y-5" dir={dir}>
      <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-5 flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-white">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('التسوية البنكية وكشوف نقاط البيع', 'Bank & POS reconciliation')}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t('ارفع كشف الحساب لمطابقته تلقائياً مع قيود اليومية، ثم سوِّ فروقات العمولات بقيد واحد.',
                'Upload the statement to match it with journal entries automatically, then settle commission differences with one entry.')}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-700">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}
        {successMsg && (
          <div role="status" className="mb-4 flex items-start gap-2 rounded-xl border border-green-200 bg-green-50 p-3.5 text-sm font-semibold text-green-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          <label className="block text-xs font-bold text-slate-700">
            {t('حساب البنك / الشبكة', 'Bank / POS account')}
            <select
              className={`${inputClass} mt-1.5 font-normal`}
              value={effectiveBankAccountId}
              disabled={loadingAccounts}
              onChange={(event) => { setBankAccountId(event.target.value); resetResults(); }}
            >
              {bankAccounts.length === 0 && <option value="">{t('لا توجد حسابات أصول', 'No asset accounts')}</option>}
              {bankAccounts.map((account) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
            </select>
          </label>
          <label className="block text-xs font-bold text-slate-700">
            {t('من تاريخ', 'From date')}
            <input type="date" className={`${inputClass} mt-1.5 font-normal`} value={dateFrom}
              onChange={(event) => { setDateFrom(event.target.value); resetResults(); }} />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            {t('إلى تاريخ', 'To date')}
            <input type="date" className={`${inputClass} mt-1.5 font-normal`} value={dateTo}
              onChange={(event) => { setDateTo(event.target.value); resetResults(); }} />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            {t('كشف الحساب (Excel / CSV)', 'Statement (Excel / CSV)')}
            <span className="mt-1.5 flex cursor-pointer items-center gap-2 rounded-xl border border-dashed border-indigo-300 bg-indigo-50/50 px-3 py-2.5 text-sm font-semibold text-indigo-700 hover:bg-indigo-50">
              <Upload className="h-4 w-4 shrink-0" />
              <span className="truncate">{file ? file.name : t('اختر ملفاً', 'Choose a file')}</span>
              <input type="file" accept=".xlsx,.xls,.csv" className="sr-only" onChange={handleFile} />
            </span>
          </label>
        </div>

        {dateFrom > dateTo && (
          <p className="mt-2 text-xs font-semibold text-rose-600">{t('تاريخ البداية بعد تاريخ النهاية.', 'The start date is after the end date.')}</p>
        )}

        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <label className="block text-xs font-bold text-slate-700">
            {t('هامش التاريخ (± أيام)', 'Date tolerance (± days)')}
            <input type="number" min="0" max="10" className={`${inputClass} mt-1.5 font-normal`} value={toleranceDays}
              onChange={(event) => { setToleranceDays(Math.min(10, Math.max(0, Math.trunc(Number(event.target.value) || 0)))); resetResults(); }} />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            {t('أقصى نسبة عمولة %', 'Max commission %')}
            <input type="number" min="0" max="20" step="0.1" className={`${inputClass} mt-1.5 font-normal`} value={maxCommissionPercent}
              onChange={(event) => { setMaxCommissionPercent(Math.min(20, Math.max(0, Number(event.target.value) || 0))); resetResults(); }} />
          </label>
          <label className="block text-xs font-bold text-slate-700">
            {t('حساب مصروف العمولات', 'Commission expense account')}
            <select className={`${inputClass} mt-1.5 font-normal`} value={effectiveExpenseAccountId}
              onChange={(event) => setExpenseAccountId(event.target.value)}>
              {expenseAccounts.length === 0 && <option value="">{t('لا توجد حسابات مصروفات', 'No expense accounts')}</option>}
              {expenseAccounts.map((account) => <option key={account.id} value={account.id}>{accountLabel(account)}</option>)}
            </select>
          </label>
        </div>
      </div>

      {file && mapping && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-indigo-600" />
            <h3 className="font-bold text-slate-800">{t('ربط أعمدة الكشف', 'Map statement columns')}</h3>
            <span className="text-xs text-slate-500">{file.name} • {file.sheetName}</span>
          </div>

          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="block text-xs font-bold text-slate-700">
              {t('رقم صف العناوين', 'Header row number')}
              <input type="number" min="1" max={file.grid.length} className={`${inputClass} mt-1.5 font-normal`}
                value={headerRow + 1} onChange={(event) => changeHeaderRow(Number(event.target.value) || 1)} />
            </label>
            <label className="block text-xs font-bold text-slate-700">
              {t('عمود التاريخ *', 'Date column *')}
              <select className={`${inputClass} mt-1.5 font-normal`} value={mapping.date}
                onChange={(event) => updateMapping({ date: Number(event.target.value) })}>
                <option value={-1}>{t('— اختر —', '— Select —')}</option>
                {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <label className="block text-xs font-bold text-slate-700">
              {t('عمود البيان', 'Description column')}
              <select className={`${inputClass} mt-1.5 font-normal`} value={mapping.description}
                onChange={(event) => updateMapping({ description: Number(event.target.value) })}>
                <option value={-1}>{t('— بدون —', '— None —')}</option>
                {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </label>
            <fieldset className="text-xs font-bold text-slate-700">
              <legend className="mb-1.5">{t('نمط المبلغ', 'Amount layout')}</legend>
              <label className="mb-1 flex items-center gap-2 font-normal">
                <input type="radio" name="amount-mode" checked={mapping.mode === 'split'} onChange={() => updateMapping({ mode: 'split' })} />
                {t('عمودان: دائن (إيداع) ومدين (سحب)', 'Two columns: credit (deposit) and debit (withdrawal)')}
              </label>
              <label className="flex items-center gap-2 font-normal">
                <input type="radio" name="amount-mode" checked={mapping.mode === 'net'} onChange={() => updateMapping({ mode: 'net' })} />
                {t('عمود واحد (الصافي بإشارة)', 'Single signed net amount column')}
              </label>
            </fieldset>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {mapping.mode === 'split' ? (
              <>
                <label className="block text-xs font-bold text-slate-700">
                  {t('عمود الدائن (إيداعات)', 'Credit column (deposits)')}
                  <select className={`${inputClass} mt-1.5 font-normal`} value={mapping.credit}
                    onChange={(event) => updateMapping({ credit: Number(event.target.value) })}>
                    <option value={-1}>{t('— بدون —', '— None —')}</option>
                    {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold text-slate-700">
                  {t('عمود المدين (سحوبات)', 'Debit column (withdrawals)')}
                  <select className={`${inputClass} mt-1.5 font-normal`} value={mapping.debit}
                    onChange={(event) => updateMapping({ debit: Number(event.target.value) })}>
                    <option value={-1}>{t('— بدون —', '— None —')}</option>
                    {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                  </select>
                </label>
              </>
            ) : (
              <label className="block text-xs font-bold text-slate-700">
                {t('عمود المبلغ الصافي', 'Net amount column')}
                <select className={`${inputClass} mt-1.5 font-normal`} value={mapping.amount}
                  onChange={(event) => updateMapping({ amount: Number(event.target.value) })}>
                  <option value={-1}>{t('— اختر —', '— Select —')}</option>
                  {columnOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 self-end text-xs font-semibold text-slate-700">
              <input type="checkbox" checked={reverse} onChange={(event) => { setReverse(event.target.checked); resetResults(); }} />
              {t('عكس الاتجاه (عندما يكون المدين إيداعاً)', 'Reverse direction (when debit means deposit)')}
            </label>
          </div>

          {!isMappingComplete(mapping) && (
            <p className="mt-3 text-xs font-semibold text-amber-700">{t('اختر عمود التاريخ وعمود المبلغ لمتابعة المعاينة.', 'Choose the date and amount columns to preview the rows.')}</p>
          )}
          {parsed?.fatal && <p className="mt-3 text-xs font-semibold text-rose-700">{explainError(new Error(parsed.fatal))}</p>}

          {parsed && !parsed.fatal && (
            <div className="mt-4">
              <p className="mb-2 text-xs text-slate-600">
                {t(`${formatNumber(parsed.rows.length, numberFormat)} حركة صالحة • ${formatNumber(parsed.errors.length, numberFormat)} صف مرفوض • ${formatNumber(parsed.ignored, numberFormat)} صف متجاهل`,
                  `${formatNumber(parsed.rows.length, numberFormat)} valid rows • ${formatNumber(parsed.errors.length, numberFormat)} rejected • ${formatNumber(parsed.ignored, numberFormat)} ignored`)}
              </p>
              {parsed.errors.length > 0 && (
                <p className="mb-2 text-xs text-rose-600">
                  {parsed.errors.slice(0, 5).map((error) => t(
                    `الصف ${error.rowNumber}: ${error.reason === 'date' ? 'تاريخ غير مقروء' : 'مبلغ غير مقروء'}`,
                    `Row ${error.rowNumber}: unreadable ${error.reason}`
                  )).join(' • ')}
                </p>
              )}
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full text-start text-xs">
                  <thead className="bg-slate-50 font-semibold text-slate-600">
                    <tr>
                      <th className="px-3 py-2 text-start">{t('التاريخ', 'Date')}</th>
                      <th className="px-3 py-2 text-start">{t('البيان', 'Description')}</th>
                      <th className="px-3 py-2 text-start">{t('المبلغ', 'Amount')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {parsed.rows.slice(0, 5).map((row) => (
                      <tr key={row.id}>
                        <td className="px-3 py-2 font-mono">{formatDate(row.date, language)}</td>
                        <td className="px-3 py-2">{row.description || '—'}</td>
                        <td className={`px-3 py-2 font-mono font-bold ${amountClass(row.cents)}`} dir="ltr">{money(row.cents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={runMatching}
              disabled={!canRun || running}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-3 text-sm font-bold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
              {running ? t('جاري المطابقة...', 'Matching...') : t('تشغيل المطابقة التلقائية', 'Run auto-matching')}
            </button>
          </div>
        </div>
      )}

      {result && counts && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="grid gap-3 md:grid-cols-4">
            {[
              { id: 'matched', label: t('متطابقة تلقائياً', 'Auto-matched'), value: formatNumber(counts.matched, numberFormat), tone: 'matched' },
              { id: 'commission', label: t('فروقات عمولات', 'Commission differences'), value: `${formatNumber(counts.commission, numberFormat)} • ${money(counts.commissionCents)}`, tone: 'commission' },
              { id: 'unmatched', label: t('معلقة في الكشف', 'Pending in statement'), value: formatNumber(counts.bankOnly, numberFormat), tone: 'unmatched' },
              { id: 'unmatched', label: t('معلقة في النظام', 'Pending in system'), value: formatNumber(counts.systemOnly, numberFormat), tone: 'unmatched' }
            ].map((card, index) => (
              <button
                key={`${card.id}-${index}`}
                type="button"
                onClick={() => setFilter(filter === card.id ? 'all' : card.id)}
                className={`rounded-xl border p-3.5 text-start transition ${STATUS_STYLES[card.tone]} ${filter === card.id ? 'ring-2 ring-slate-400' : ''}`}
              >
                <div className="text-xs font-semibold">{card.label}</div>
                <div className="mt-1 text-lg font-extrabold">{card.value}</div>
              </button>
            ))}
          </div>

          {(result.stats.reconciledBank > 0 || result.stats.reconciledSystem > 0 || result.stats.outsidePeriod > 0 || result.stats.invalidRows > 0) && (
            <p className="mt-3 text-xs text-slate-500">
              {t(
                `استُبعد: ${formatNumber(result.stats.reconciledBank, numberFormat)} حركة كشف و${formatNumber(result.stats.reconciledSystem, numberFormat)} حركة نظام مسوّاة سابقاً، ${formatNumber(result.stats.outsidePeriod, numberFormat)} حركة كشف خارج الفترة، ${formatNumber(result.stats.invalidRows, numberFormat)} صف غير صالح.`,
                `Excluded: ${formatNumber(result.stats.reconciledBank, numberFormat)} statement and ${formatNumber(result.stats.reconciledSystem, numberFormat)} system movements already reconciled, ${formatNumber(result.stats.outsidePeriod, numberFormat)} statement rows outside the period, ${formatNumber(result.stats.invalidRows, numberFormat)} invalid rows.`
              )}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
            <div className="text-xs text-slate-600">
              {selectedBank || selectedSystem
                ? t('حدّد حركة من الكشف وحركة من النظام (غير مطابقتين) ثم اضغط مطابقة يدوية.',
                  'Select one unmatched statement row and one unmatched system row, then match them manually.')
                : t('للمطابقة اليدوية: اضغط «تحديد» على حركة غير مطابقة من الكشف وأخرى من النظام.',
                  'For manual matching, press “Select” on one unmatched statement row and one unmatched system row.')}
            </div>
            <button
              type="button"
              onClick={handleManualMatch}
              disabled={!selectedBank || !selectedSystem}
              className="inline-flex items-center gap-2 rounded-lg border border-indigo-300 px-3.5 py-2 text-xs font-bold text-indigo-700 transition hover:bg-indigo-50 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Link2 className="h-4 w-4" />
              {t('مطابقة يدوية للمحدد', 'Match selected manually')}
            </button>
          </div>

          <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-[920px] text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-3 text-start" />
                  <th className="px-3 py-3 text-start">{t('الحالة', 'Status')}</th>
                  <th className="px-3 py-3 text-start">{t('تاريخ الكشف', 'Statement date')}</th>
                  <th className="px-3 py-3 text-start">{t('بيان الكشف', 'Statement description')}</th>
                  <th className="px-3 py-3 text-start">{t('مبلغ الكشف', 'Statement amount')}</th>
                  <th className="px-3 py-3 text-start">{t('تاريخ القيد', 'Entry date')}</th>
                  <th className="px-3 py-3 text-start">{t('القيد / البيان', 'Entry / description')}</th>
                  <th className="px-3 py-3 text-start">{t('مبلغ النظام', 'System amount')}</th>
                  <th className="px-3 py-3 text-start">{t('الفرق', 'Difference')}</th>
                  <th className="px-3 py-3 text-start">{t('إجراء', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tableRows.length === 0 ? (
                  <tr>
                    <td colSpan="10" className="px-3 py-10 text-center text-slate-400">{t('لا توجد حركات في هذا التصنيف.', 'No movements in this category.')}</td>
                  </tr>
                ) : tableRows.map((row) => {
                  const isBankSelected = row.bank && !row.match && selectedBank === row.bank.id;
                  const isSystemSelected = row.system && !row.match && selectedSystem === row.system.id;
                  return (
                    <tr key={row.key} className={`${ROW_STYLES[row.status]} ${isBankSelected || isSystemSelected ? 'outline outline-2 -outline-offset-2 outline-indigo-500' : ''}`}>
                      <td className="px-3 py-2.5">
                        {row.match && (
                          <input
                            type="checkbox"
                            aria-label={t('تضمين في التسوية', 'Include in settlement')}
                            checked={!unchecked.has(row.match.id)}
                            onChange={() => toggleChecked(row.match.id)}
                          />
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex rounded-md border px-2 py-0.5 font-bold ${STATUS_STYLES[row.status]}`}>{statusLabel(row.status)}</span>
                        {row.match?.method === 'manual' && <span className="ms-1 text-[10px] text-slate-500">{t('يدوي', 'manual')}</span>}
                      </td>
                      <td className="px-3 py-2.5 font-mono">{row.bank ? formatDate(row.bank.date, language) : '—'}</td>
                      <td className="max-w-[200px] truncate px-3 py-2.5" title={row.bank?.description}>{row.bank?.description || (row.bank ? '—' : '')}</td>
                      <td className={`px-3 py-2.5 font-mono font-bold ${row.bank ? amountClass(row.bank.cents) : ''}`} dir="ltr">{row.bank ? money(row.bank.cents) : '—'}</td>
                      <td className="px-3 py-2.5 font-mono">{row.system ? formatDate(row.system.date, language) : '—'}</td>
                      <td className="max-w-[220px] truncate px-3 py-2.5" title={row.system ? `${row.system.entryNumber} ${row.system.description}` : undefined}>
                        {row.system ? <><span className="font-mono font-bold">{row.system.entryNumber}</span> {row.system.memo || row.system.description}</> : ''}
                      </td>
                      <td className={`px-3 py-2.5 font-mono font-bold ${row.system ? amountClass(row.system.cents) : ''}`} dir="ltr">{row.system ? money(row.system.cents) : '—'}</td>
                      <td className="px-3 py-2.5 font-mono font-bold" dir="ltr">
                        {row.match && row.match.differenceCents !== 0 ? money(row.match.differenceCents) : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        {row.match ? (
                          <button type="button" onClick={() => handleUnmatch(row.match)}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-600 hover:bg-slate-50">
                            <Unlink className="h-3.5 w-3.5" />
                            {t('فك المطابقة', 'Unmatch')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => (row.bank
                              ? setSelectedBank(isBankSelected ? '' : row.bank.id)
                              : setSelectedSystem(isSystemSelected ? '' : row.system.id))}
                            className="rounded-md border border-slate-300 bg-white px-2 py-1 font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            {isBankSelected || isSystemSelected ? t('إلغاء التحديد', 'Deselect') : t('تحديد', 'Select')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
            <div className="text-sm text-slate-700">
              <div className="font-bold">
                {t(`المحدد للتسوية: ${formatNumber(chosenMatches.length, numberFormat)} حركة`, `Selected for settlement: ${formatNumber(chosenMatches.length, numberFormat)} movements`)}
              </div>
              <div className="text-xs text-slate-500">
                {t('عمولات بنكية ومدى للترحيل:', 'Bank / mada commissions to post:')} <strong className="font-mono">{money(chosenCommission)}</strong>
                {needsExpenseAccount && effectiveExpenseAccountId && (
                  <span> — {t('من حـ/', 'Dr')} {accountNames[effectiveExpenseAccountId]} {t('إلى حـ/', 'Cr')} {accountNames[effectiveBankAccountId]}</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={settle}
              disabled={!canSettle || posting}
              className="inline-flex items-center gap-2 rounded-xl bg-[#15803D] px-5 py-3 text-sm font-bold text-white transition hover:bg-green-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {t('تسوية الفروقات وترحيل العمولات', 'Settle differences & post commissions')}
            </button>
          </div>
          {needsExpenseAccount && !effectiveExpenseAccountId && (
            <p className="mt-2 text-xs font-semibold text-rose-600">{t('اختر حساب مصروف العمولات قبل الترحيل.', 'Choose the commission expense account before posting.')}</p>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h3 className="mb-3 font-bold text-slate-800">{t('آخر التسويات المحفوظة', 'Recent reconciliations')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead className="bg-slate-50 font-semibold text-slate-600">
                <tr>
                  <th className="px-3 py-2 text-start">{t('التاريخ', 'Date')}</th>
                  <th className="px-3 py-2 text-start">{t('الحساب', 'Account')}</th>
                  <th className="px-3 py-2 text-start">{t('الفترة', 'Period')}</th>
                  <th className="px-3 py-2 text-start">{t('الحركات', 'Movements')}</th>
                  <th className="px-3 py-2 text-start">{t('العمولات', 'Commissions')}</th>
                  <th className="px-3 py-2 text-start">{t('قيد العمولات', 'Commission entry')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {history.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-3 py-2 font-mono">{formatDate(entry.created_at, language)}</td>
                    <td className="px-3 py-2">{accountNames[entry.bank_account_id] || '—'}</td>
                    <td className="px-3 py-2 font-mono">{formatDate(entry.period_from, language)} → {formatDate(entry.period_to, language)}</td>
                    <td className="px-3 py-2 font-mono">{formatNumber(entry.matched_count, numberFormat)}</td>
                    <td className="px-3 py-2 font-mono">{money(Math.round(Number(entry.commission_total) * 100))}</td>
                    <td className="px-3 py-2 font-mono">{entry.journal_entry_number || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
