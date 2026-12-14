import React, { useEffect, useMemo, useState } from 'react';
import { Banknote, BriefcaseBusiness, CheckCircle2, Loader2, ReceiptText } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';

function currentMonth() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export default function PayrollManager({ org, branches = [], activeBranch, onAddEmployee }) {
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const [month, setMonth] = useState(currentMonth);
  const [branchId, setBranchId] = useState(activeBranch?.id || '');
  const [paymentAccountId, setPaymentAccountId] = useState('');
  const [accounts, setAccounts] = useState([]);
  const [employeeCount, setEmployeeCount] = useState(0);
  const [employeesLoaded, setEmployeesLoaded] = useState(false);
  const [totalSalary, setTotalSalary] = useState(0);
  const [payrollRun, setPayrollRun] = useState(null);
  const [loading, setLoading] = useState(true);
  const [posting, setPosting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const availableBranches = (branches || []).filter(Boolean);

  const paymentAccounts = useMemo(
    () => (accounts || []).filter((account) =>
      account?.account_type === 'asset' &&
      ((typeof account?.code === 'string' && account.code.startsWith('1101') && account.code.length >= 6) || account?.code === '1102')
    ),
    [accounts]
  );

  useEffect(() => {
    let active = true;
    const payrollMonth = `${month}-01`;
    Promise.all([
      supabase.from('accounts')
        .select('id, code, name_ar, account_type')
        .eq('org_id', org.id)
        .eq('is_active', true)
        .eq('is_group', false)
        .order('code'),
      supabase.from('employees').select('id, basic_salary, status').eq('org_id', org.id).eq('status', 'active'),
      supabase
        .from('payroll_runs')
        .select('id, payroll_month, employee_count, total_amount, payment_account_id, journal_entry_id, status')
        .eq('org_id', org.id)
        .eq('payroll_month', payrollMonth)
        .maybeSingle()
    ]).then(([accountsResult, employeesResult, runResult]) => {
      if (!active) return;
      if (accountsResult.error) throw accountsResult.error;
      if (employeesResult.error) throw employeesResult.error;
      if (runResult.error) throw runResult.error;
      const loadedAccounts = (accountsResult.data || []).filter(Boolean);
      const loadedEmployees = (employeesResult.data || []).filter(Boolean);
      const loadedSalaryTotal = loadedEmployees?.reduce((sum, employee) => {
        const salary = Number(employee?.basic_salary || 0);
        return sum + (Number.isFinite(salary) ? salary : 0);
      }, 0) || 0;
      setAccounts(loadedAccounts);
      setEmployeesLoaded(true);
      setEmployeeCount(loadedEmployees?.length || 0);
      setTotalSalary(loadedSalaryTotal);
      setPayrollRun(runResult.data || null);
      setPaymentAccountId((current) =>
        runResult.data?.payment_account_id ||
        current ||
        loadedAccounts.find((account) => account.id === activeBranch?.cash_account_id)?.id ||
        loadedAccounts.find((account) => account.code === '1102')?.id ||
        ''
      );
      setError('');
    }).catch((loadError) => {
      if (active) setError(loadError.message || t('تعذر تحميل بيانات مسير الرواتب.', 'Unable to load payroll data.'));
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, [activeBranch?.cash_account_id, month, org.id, t]);

  const handlePostPayroll = async () => {
    if (!branchId || !paymentAccountId || !employeeCount || totalSalary <= 0 || payrollRun || posting) return;
    const confirmation = window.confirm(t(
      `سيتم ترحيل مسير ${month} لـ ${employeeCount} موظفاً بإجمالي ${formatNumber(totalSalary)} ${currency}. هل تريد المتابعة؟`,
      `Post the ${month} payroll for ${employeeCount} employees totaling ${formatNumber(totalSalary)} ${currency}?`
    ));
    if (!confirmation) return;

    setPosting(true);
    setError('');
    setSuccess('');
    try {
      const { data, error: rpcError } = await supabase.rpc('post_payroll_run', {
        p_org_id: org.id,
        p_branch_id: branchId,
        p_payroll_month: `${month}-01`,
        p_payment_account_id: paymentAccountId
      });
      if (rpcError) throw rpcError;
      const run = Array.isArray(data) ? data[0] : data;
      if (!run?.payroll_run_id || !run?.entry_number) {
        throw new Error(t('لم تُرجع قاعدة البيانات نتيجة مسير صالحة.', 'The database did not return a valid payroll result.'));
      }
      setPayrollRun({
        id: run.payroll_run_id,
        payroll_month: run.payroll_month,
        employee_count: run.employee_count,
        total_amount: run.total_amount,
        payment_account_id: paymentAccountId,
        status: 'posted'
      });
      setSuccess(t(
        `تم اعتماد وترحيل المسير ${run.entry_number} بإجمالي ${formatNumber(run.total_amount)} ${currency}.`,
        `Payroll entry ${run.entry_number} was approved and posted for ${formatNumber(run.total_amount)} ${currency}.`
      ));
    } catch (postError) {
      setError(postError.message || t('تعذر ترحيل مسير الرواتب.', 'Unable to post payroll.'));
    } finally {
      setPosting(false);
    }
  };

  const salaryAccountExists = (accounts || []).some((account) => account?.code === '5101' && account?.account_type === 'expense');

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700"><Banknote className="h-5 w-5" /></span>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{t('مسير الرواتب الشهري', 'Monthly payroll')}</h2>
            <p className="mt-1 text-xs leading-5 text-slate-500">{t('يُحسب الإجمالي من رواتب الموظفين النشطين ويُرحّل قيد مزدوج مرة واحدة لكل شهر.', 'Totals are calculated from active employees and posted as a balanced journal entry once per month.')}</p>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center gap-2 p-6 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-emerald-700" />{t('جاري حساب المسير...', 'Calculating payroll...')}</div>
        ) : !employeesLoaded ? (
          <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {error || t('تعذر تحميل بيانات الموظفين والرواتب.', 'Unable to load employee and payroll data.')}
          </div>
        ) : employeeCount === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center">
            <p className="font-semibold text-slate-700">{t('لا يوجد موظفون نشطون حالياً', 'There are no active employees right now')}</p>
            <p className="mt-2 text-sm text-slate-500">{t('أضف موظفاً براتب أساسي قبل إعداد مسير الرواتب.', 'Add an employee with a base salary before preparing payroll.')}</p>
            <button
              type="button"
              onClick={() => onAddEmployee?.()}
              disabled={!onAddEmployee}
              className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg bg-emerald-700 px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <BriefcaseBusiness className="h-4 w-4" />
              {t('إضافة موظف', 'Add employee')}
            </button>
          </div>
        ) : (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <label className="text-xs font-bold text-slate-700">
                {t('شهر المسير', 'Payroll month')}
                <input type="month" value={month} onChange={(event) => {
                  setLoading(true);
                  setEmployeesLoaded(false);
                  setMonth(event.target.value);
                  setError('');
                  setSuccess('');
                }} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                {t('فرع القيد', 'Entry branch')}
                <select value={branchId} onChange={(event) => setBranchId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                  {availableBranches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700">
                {t('حساب الدفع', 'Payment account')}
                <select value={paymentAccountId} onChange={(event) => setPaymentAccountId(event.target.value)} className="mt-1.5 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                  <option value="">{t('اختر الصندوق أو البنك', 'Select cash or bank')}</option>
                  {paymentAccounts.map((account) => <option value={account.id} key={account.id}>{account.code} - {account.name_ar}</option>)}
                </select>
              </label>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <span className="text-xs text-slate-500">{t('الموظفون النشطون', 'Active employees')}</span>
                <strong className="mt-2 block text-2xl font-extrabold text-slate-900">{formatNumber(employeeCount, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</strong>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-4">
                <span className="text-xs text-slate-500">{t('إجمالي الرواتب الأساسية', 'Total base salaries')}</span>
                <strong className="mt-2 block font-mono text-2xl font-extrabold text-slate-900">{formatNumber(totalSalary)} <small className="text-sm">{currency}</small></strong>
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50 p-4">
                <span className="text-xs text-emerald-800">{t('قيد الرواتب', 'Payroll posting')}</span>
                <strong className="mt-2 block text-sm font-extrabold text-emerald-900">
                  {t('مدين 5101 / دائن الصندوق أو البنك', 'Debit 5101 / credit cash or bank')}
                </strong>
              </div>
            </div>

            {payrollRun && (
              <div role="status" className="mt-5 flex flex-wrap items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <CheckCircle2 className="h-5 w-5 shrink-0" />
                <span>{t(`تم ترحيل المسير لهذا الشهر مسبقاً بإجمالي ${formatNumber(payrollRun.total_amount)} ${currency}.`, `Payroll for this month has already been posted for ${formatNumber(payrollRun.total_amount)} ${currency}.`)}</span>
              </div>
            )}

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <p className="max-w-2xl text-xs leading-5 text-slate-500">
                {t('يراجع النظام رواتب الموظفين النشطين وقت الترحيل. يُسجل القيد بتاريخ آخر يوم في الشهر، ويمنع تكرار مسير الشهر نفسه.', 'Active employee salaries are read at posting time. The entry is dated on the month’s last day, and duplicate monthly runs are blocked.')}
              </p>
              <button
                type="button"
                onClick={handlePostPayroll}
                disabled={posting || payrollRun || !employeeCount || totalSalary <= 0 || !branchId || !paymentAccountId || !salaryAccountExists}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-emerald-700 px-5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
              >
                {posting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ReceiptText className="h-4 w-4" />}
                {posting ? t('جاري الترحيل...', 'Posting...') : payrollRun ? t('المسير مرحّل', 'Payroll posted') : t('اعتماد وترحيل مسير الرواتب', 'Approve and post payroll')}
              </button>
            </div>
            {!salaryAccountExists && (
              <p className="mt-3 text-sm text-rose-700">{t('حساب مصروف الرواتب 5101 غير موجود في دليل الحسابات.', 'Salary expense account 5101 is missing from the chart of accounts.')}</p>
            )}
          </>
        )}

        {error && employeesLoaded && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
      </section>
    </div>
  );
}
