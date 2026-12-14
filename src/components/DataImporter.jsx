import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileSpreadsheet, Loader2, Package, Upload, UsersRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { createManualJournalEntry } from '../services/journalService';
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_ROWS,
  downloadImportTemplate,
  parseImportWorkbook
} from '../services/dataImportService';
import { formatNumber } from '../utils/formatters';

const IMPORT_TABS = [
  { id: 'items', icon: Package, label: 'استيراد الأصناف والخدمات', labelEn: 'Import items & services' },
  { id: 'partners', icon: UsersRound, label: 'استيراد العملاء والموردين', labelEn: 'Import customers & suppliers' },
  { id: 'opening', icon: FileSpreadsheet, label: 'قيد الرصيد الافتتاحي', labelEn: 'Opening balance entry' }
];

function getLocalDate() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatAmount(value) {
  return formatNumber(Number(value || 0), { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default function DataImporter({ org, branches = [], activeBranch }) {
  const { language, t } = useLanguage();
  const [activeType, setActiveType] = useState('items');
  const [previewRows, setPreviewRows] = useState([]);
  const [fileName, setFileName] = useState('');
  const [cutoffDate, setCutoffDate] = useState(getLocalDate);
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [accountsLoaded, setAccountsLoaded] = useState(false);
  const [accountsLoading, setAccountsLoading] = useState(false);
  const [accountsError, setAccountsError] = useState('');
  const [fileError, setFileError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const accountLoadPromise = useRef(null);
  const branchId = selectedBranchId || activeBranch?.id || '';

  const loadAccounts = async () => {
    if (accountsLoaded) return accounts;
    if (accountLoadPromise.current) return accountLoadPromise.current;
    setAccountsLoading(true);
    setAccountsError('');
    const request = supabase
      .from('accounts')
      .select('id, code, name_ar')
      .eq('org_id', org.id)
      .eq('is_active', true)
      .eq('is_group', false)
      .order('code', { ascending: true });
    const promise = request
      .then(({ data, error }) => {
        if (error) throw error;
        const loadedAccounts = data || [];
        setAccounts(loadedAccounts);
        setAccountsLoaded(true);
        return loadedAccounts;
      })
      .catch((error) => {
        const message = error.message || t('تعذر تحميل دليل الحسابات.', 'Unable to load the chart of accounts.');
        setAccountsError(message);
        throw error;
      })
      .finally(() => {
        setAccountsLoading(false);
        accountLoadPromise.current = null;
      });
    accountLoadPromise.current = promise;
    return promise;
  };

  const validRows = useMemo(
    () => previewRows.filter((row) => row.errors.length === 0),
    [previewRows]
  );
  const invalidRowsCount = previewRows.length - validRows.length;
  const totalDebitCents = previewRows.reduce((total, row) => total + (row.debitCents || 0), 0);
  const totalCreditCents = previewRows.reduce((total, row) => total + (row.creditCents || 0), 0);
  const isOpeningBalanced =
    previewRows.length > 0 &&
    invalidRowsCount === 0 &&
    totalDebitCents > 0 &&
    totalDebitCents === totalCreditCents;
  const canImport = activeType === 'opening'
    ? isOpeningBalanced && Boolean(branchId) && Boolean(cutoffDate) && !accountsLoading && !accountsError
    : validRows.length > 0;

  const selectTab = (tabId) => {
    setActiveType(tabId);
    setPreviewRows([]);
    setFileName('');
    setFileError('');
    setSaveError('');
    setSuccessMessage('');
    if (tabId === 'opening' && !accountsLoaded) {
      loadAccounts().catch(() => {});
    }
  };

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setPreviewRows([]);
    setFileName('');
    setFileError('');
    setSaveError('');
    setSuccessMessage('');
    if (!file) return;

    if (!/\.(xlsx|csv)$/i.test(file.name)) {
      setFileError(t('اختر ملف Excel بامتداد .xlsx أو ملف CSV.', 'Choose an Excel .xlsx or CSV file.'));
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFileError(t('حجم الملف يتجاوز الحد المسموح (10 ميجابايت).', 'File exceeds the 10 MB limit.'));
      return;
    }
    try {
      const accountLookup = activeType === 'opening' ? await loadAccounts() : accounts;
      const rows = await parseImportWorkbook(await file.arrayBuffer(), activeType, accountLookup, language);
      setPreviewRows(rows);
      setFileName(file.name);
    } catch (error) {
      setFileError(error.message || t('تعذر قراءة الملف. تحقق من تنسيقه وعناوين أعمدته.', 'Unable to read the file. Check its format and column headers.'));
    }
  };

  const importRows = async () => {
    if (!canImport || saving) return;
    setSaving(true);
    setSaveError('');
    setSuccessMessage('');
    try {
      if (activeType === 'items') {
        const { error } = await supabase.from('items').insert(validRows.map((row) => ({
          org_id: org.id,
          name_ar: row.name,
          sale_price: row.salePrice,
          tax_rate: row.taxRate,
          item_type: row.itemType,
          is_active: true
        })));
        if (error) throw error;
      } else if (activeType === 'partners') {
        const { error } = await supabase.from('business_partners').insert(validRows.map((row) => ({
          org_id: org.id,
          name: row.name,
          partner_type: row.partnerType,
          phone: row.phone || null,
          tax_number: row.taxNumber || null
        })));
        if (error) throw error;
      } else {
        const dateSuffix = `${Date.now()}-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
        await createManualJournalEntry({
          orgId: org.id,
          branchId,
          entryDate: cutoffDate,
          description: t(
            `قيد الرصيد الافتتاحي بتاريخ ${cutoffDate}`,
            `Opening balance entry as of ${cutoffDate}`
          ),
          entryNumber: `OB-${dateSuffix}`,
          referenceType: 'opening_balance',
          lines: validRows.map((row) => ({
            accountId: row.account.id,
            debit: row.debit,
            credit: row.credit,
            memo: t(
              `رصيد افتتاحي - ${row.accountCode} ${row.accountName}`,
              `Opening balance - ${row.accountCode} ${row.accountName}`
            )
          }))
        });
      }

      const savedCount = validRows.length;
      setSuccessMessage(t(
        `تم استيراد ${savedCount} صف بنجاح${invalidRowsCount ? `، وتم تجاوز ${invalidRowsCount} صف غير صالح` : ''}.`,
        `Imported ${savedCount} rows successfully${invalidRowsCount ? `; skipped ${invalidRowsCount} invalid rows` : ''}.`
      ));
      setPreviewRows([]);
      setFileName('');
    } catch (error) {
      setSaveError(`${t('تعذر حفظ البيانات:', 'Unable to save data:')} ${error.message || t('خطأ غير معروف.', 'Unknown error.')}`);
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = async () => {
    try {
      await downloadImportTemplate(activeType, language);
    } catch (error) {
      setFileError(error.message || t('تعذر إنشاء قالب Excel.', 'Unable to create the Excel template.'));
    }
  };

  const renderRowStatus = (row) => (
    row.errors.length ? (
      <span className="inline-flex max-w-64 items-start gap-1.5 text-xs leading-5 text-rose-700">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
        {row.errors.join(' ')}
      </span>
    ) : (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
        <CheckCircle2 className="h-4 w-4" />
        {t('جاهز', 'Ready')}
      </span>
    )
  );

  const renderPreviewTable = () => {
    if (activeType === 'items') {
      return (
        <table className="min-w-full text-start text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{t('صف الملف', 'File row')}</th>
              <th className="px-4 py-3">{t('الصنف أو الخدمة', 'Item or service')}</th>
              <th className="px-4 py-3">{t('التصنيف', 'Category')}</th>
              <th className="px-4 py-3">{t('السعر', 'Price')}</th>
              <th className="px-4 py-3">{t('الضريبة', 'Tax')}</th>
              <th className="px-4 py-3">{t('التحقق', 'Validation')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {previewRows.map((row) => (
              <tr key={row.rowNumber}>
                <td className="px-4 py-3 font-mono">{row.rowNumber}</td>
                <td className="px-4 py-3 font-semibold">{row.name || '—'}</td>
                <td className="px-4 py-3">{row.itemType ? t(row.itemType === 'product' ? 'منتج' : 'خدمة', row.itemType) : '—'}</td>
                <td className="px-4 py-3 font-mono">{row.salePrice === null ? '—' : formatAmount(row.salePrice)}</td>
                <td className="px-4 py-3 font-mono">{row.taxRate === null ? '—' : `${formatNumber(row.taxRate)}%`}</td>
                <td className="px-4 py-3">{renderRowStatus(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    if (activeType === 'partners') {
      return (
        <table className="min-w-full text-start text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{t('صف الملف', 'File row')}</th>
              <th className="px-4 py-3">{t('الاسم', 'Name')}</th>
              <th className="px-4 py-3">{t('النوع', 'Type')}</th>
              <th className="px-4 py-3">{t('رقم الجوال', 'Mobile')}</th>
              <th className="px-4 py-3">{t('الرقم الضريبي', 'Tax number')}</th>
              <th className="px-4 py-3">{t('التحقق', 'Validation')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {previewRows.map((row) => (
              <tr key={row.rowNumber}>
                <td className="px-4 py-3 font-mono">{row.rowNumber}</td>
                <td className="px-4 py-3 font-semibold">{row.name || '—'}</td>
                <td className="px-4 py-3">
                  {row.partnerType
                    ? t(row.partnerType === 'customer' ? 'عميل' : 'مورد', row.partnerType)
                    : '—'}
                </td>
                <td className="px-4 py-3 font-mono" dir="ltr">{row.phone || '—'}</td>
                <td className="px-4 py-3 font-mono" dir="ltr">{row.taxNumber || '—'}</td>
                <td className="px-4 py-3">{renderRowStatus(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
    }

    return (
      <table className="min-w-full text-start text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
          <tr>
            <th className="px-4 py-3">{t('صف الملف', 'File row')}</th>
            <th className="px-4 py-3">{t('رمز الحساب', 'Account code')}</th>
            <th className="px-4 py-3">{t('اسم الحساب في الملف', 'Account name in file')}</th>
            <th className="px-4 py-3">{t('الحساب المطابق', 'Matched account')}</th>
            <th className="px-4 py-3">{t('مدين', 'Debit')}</th>
            <th className="px-4 py-3">{t('دائن', 'Credit')}</th>
            <th className="px-4 py-3">{t('التحقق', 'Validation')}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {previewRows.map((row) => (
            <tr key={row.rowNumber}>
              <td className="px-4 py-3 font-mono">{row.rowNumber}</td>
              <td className="px-4 py-3 font-mono">{row.accountCode || '—'}</td>
              <td className="px-4 py-3">{row.accountName || '—'}</td>
              <td className="px-4 py-3">{row.account ? `${row.account.code} - ${row.account.name_ar}` : '—'}</td>
              <td className="px-4 py-3 font-mono">{row.debit === null ? '—' : formatAmount(row.debit)}</td>
              <td className="px-4 py-3 font-mono">{row.credit === null ? '—' : formatAmount(row.credit)}</td>
              <td className="px-4 py-3">{renderRowStatus(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  };

  const activeTab = IMPORT_TABS.find((tab) => tab.id === activeType);

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5">
          <h2 className="text-xl font-extrabold text-slate-900">{t('مركز ترحيل البيانات', 'Data Migration Center')}</h2>
          <p className="mt-1 text-sm leading-6 text-slate-500">
            {t(
              'استورد بياناتك من Excel أو CSV، راجعها قبل الحفظ، أو حمّل قالباً جاهزاً لكل نوع.',
              'Import data from Excel or CSV, review it before saving, or download a ready-to-fill template.'
            )}
          </p>
        </div>

        <div role="tablist" aria-label={t('أنواع الاستيراد', 'Import types')} className="grid gap-2 sm:grid-cols-3">
          {IMPORT_TABS.map((tab) => {
            const TabIcon = tab.icon;
            const selected = activeType === tab.id;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={selected}
                key={tab.id}
                onClick={() => selectTab(tab.id)}
                className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border px-3 py-2.5 text-sm font-bold transition ${
                  selected
                    ? 'border-emerald-700 bg-emerald-700 text-white shadow-sm'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-emerald-300 hover:bg-emerald-50'
                }`}
              >
                <TabIcon className="h-4 w-4 shrink-0" />
                {t(tab.label, tab.labelEn)}
              </button>
            );
          })}
        </div>

        <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_auto] lg:items-end">
          <label className="block">
            <span className="mb-2 block text-sm font-bold text-slate-700">
              {t('اختر ملف Excel أو CSV', 'Choose an Excel or CSV file')}
            </span>
            <span className="flex min-h-12 items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2.5">
              <Upload className="h-5 w-5 shrink-0 text-emerald-700" />
              <input
                key={activeType}
                type="file"
                accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFile}
                className="block min-w-0 w-full cursor-pointer text-sm text-slate-600 file:me-3 file:rounded-lg file:border-0 file:bg-emerald-100 file:px-3 file:py-2 file:text-xs file:font-bold file:text-emerald-800"
              />
            </span>
            <span className="mt-1.5 block text-xs text-slate-500">
              {fileName || t(
                `حتى ${MAX_IMPORT_ROWS} صفاً و10 ميجابايت لكل ملف.`,
                `Up to ${MAX_IMPORT_ROWS} rows and 10 MB per file.`
              )}
            </span>
          </label>
          <button
            type="button"
            onClick={downloadTemplate}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-800 transition hover:bg-emerald-100"
          >
            <Download className="h-4 w-4" />
            {t('تحميل قالب Excel جاهز', 'Download Excel template')}
          </button>
        </div>

        {activeType === 'opening' && (
          <div className="mt-5 grid gap-4 rounded-xl border border-blue-100 bg-blue-50/60 p-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-bold text-slate-700">{t('تاريخ القطع', 'Cutoff date')}</span>
              <input
                type="date"
                value={cutoffDate}
                onChange={(event) => setCutoffDate(event.target.value)}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-bold text-slate-700">{t('الفرع', 'Branch')}</span>
              <select
                value={branchId}
                onChange={(event) => setSelectedBranchId(event.target.value)}
                disabled={!branches.length}
                className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
              >
                {branches.map((branch) => (
                  <option value={branch.id} key={branch.id}>{branch.name}</option>
                ))}
                {!branches.length && <option value="">{t('لا توجد فروع', 'No branches available')}</option>}
              </select>
            </label>
            {accountsLoading && (
              <div className="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t('جاري تحميل دليل الحسابات...', 'Loading chart of accounts...')}
              </div>
            )}
            {accountsError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{accountsError}</p>}
          </div>
        )}

        <div className="mt-4 flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs leading-5 text-slate-600">
          <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>
            {activeType === 'items'
              ? t('الأعمدة المطلوبة: الاسم، السعر، التصنيف (منتج/خدمة)، ونسبة الضريبة.', 'Required columns: name, price, category (product/service), and tax rate.')
              : activeType === 'partners'
                ? t('الأعمدة المطلوبة: الاسم، النوع (عميل/مورد)، رقم الجوال، والرقم الضريبي.', 'Required columns: name, type (customer/supplier), mobile number, and tax number.')
                : t('تتم مطابقة رمز الحساب بدليل المنشأة. لن يُرحّل القيد إلا إذا كانت جميع الحسابات موجودة وكان إجمالي المدين مساوياً للدائن.', 'Account codes are matched to this organization’s chart. The entry is posted only if every account exists and debit equals credit.')}
          </span>
        </div>
      </section>

      {(fileError || saveError || successMessage) && (
        <div
          role={successMessage ? 'status' : 'alert'}
          className={`rounded-xl border p-4 text-sm ${
            successMessage
              ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
              : 'border-rose-200 bg-rose-50 text-rose-700'
          }`}
        >
          {successMessage || fileError || saveError}
        </div>
      )}

      {previewRows.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:p-5">
            <div>
              <h3 className="font-bold text-slate-900">{t('معاينة البيانات قبل الحفظ', 'Review data before saving')}</h3>
              <p className="mt-1 text-xs text-slate-500">
                {fileName} · {t(`${previewRows.length} صف`, `${previewRows.length} rows`)} · {t(`${validRows.length} صالح`, `${validRows.length} valid`)}
              </p>
            </div>
            {activeType === 'opening' && (
              <div className={`rounded-xl px-3 py-2 text-xs font-bold ${
                isOpeningBalanced ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'
              }`}>
                {t('المدين', 'Debit')}: {formatAmount(totalDebitCents / 100)}
                <span className="mx-2">|</span>
                {t('الدائن', 'Credit')}: {formatAmount(totalCreditCents / 100)}
                <span className="mx-2">|</span>
                {isOpeningBalanced ? t('متوازن', 'Balanced') : t('غير متوازن', 'Out of balance')}
              </div>
            )}
          </div>

          <div className="max-h-[34rem] overflow-auto">
            {renderPreviewTable()}
          </div>

          {invalidRowsCount > 0 && activeType !== 'opening' && (
            <p className="border-t border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              {t(
                `سيتم استيراد الصفوف الصالحة فقط وتجاوز ${invalidRowsCount} صف غير صالح.`,
                `Only valid rows will be imported; ${invalidRowsCount} invalid rows will be skipped.`
              )}
            </p>
          )}
          {activeType === 'opening' && !isOpeningBalanced && (
            <p className="border-t border-amber-100 bg-amber-50 px-4 py-3 text-xs text-amber-800">
              {t(
                'صحح الصفوف غير الصالحة وتأكد من تساوي إجمالي المدين والدائن قبل ترحيل القيد.',
                'Fix invalid rows and make sure debit and credit totals match before posting the entry.'
              )}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4">
            <span className="text-xs text-slate-500">
              {t('نوع البيانات:', 'Import type:')} {t(activeTab.label, activeTab.labelEn)}
            </span>
            <button
              type="button"
              onClick={importRows}
              disabled={!canImport || saving}
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-5 py-2.5 text-sm font-bold text-white transition hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {saving
                ? t('جاري الحفظ...', 'Saving...')
                : activeType === 'opening'
                  ? t('إنشاء وترحيل القيد الافتتاحي', 'Create and post opening entry')
                  : t(`استيراد ${validRows.length} صف`, `Import ${validRows.length} rows`)}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
