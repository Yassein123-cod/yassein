import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BriefcaseBusiness, Loader2, Pencil, Plus, Printer, UserRound } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { formatNumber } from '../utils/formatters';
import { currencyLabel } from '../config/regions';
import RecordDetailsModal from './RecordDetailsModal';
import './EmployeesManager.css';

const EMPTY_EMPLOYEE = { fullName: '', jobTitle: '', branchId: '', phone: '', baseSalary: '' };

export default function EmployeesManager({ org, branches = [], activeBranch, mode = 'list', onOpenCreate, onBackToList }) {
  const { language, t } = useLanguage();
  const currency = currencyLabel(org, language);
  const isCreateMode = mode === 'create';
  const [employees, setEmployees] = useState([]);
  const [loading, setLoading] = useState(!isCreateMode);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(() => ({ ...EMPTY_EMPLOYEE, branchId: activeBranch?.id || branches[0]?.id || '' }));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [searchText, setSearchText] = useState('');
  const [branchFilter, setBranchFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortOrder, setSortOrder] = useState('newest');
  const [selectedEmployee, setSelectedEmployee] = useState(null);
  const employeeFields = [
    { key: 'full_name', label: t('اسم الموظف', 'Employee name'), required: true },
    { key: 'job_title', label: t('المسمى الوظيفي', 'Job title'), required: true },
    { key: 'branch_id', label: t('الفرع', 'Branch'), required: true, options: branches.map((branch) => ({ value: branch.id, label: branch.name })) },
    { key: 'basic_salary', label: `${t('الراتب الأساسي', 'Base salary')} (${currency})`, type: 'number', min: '0', step: '0.01', required: true },
    { key: 'phone', label: t('رقم الجوال', 'Mobile number'), type: 'tel' }
  ];
  const saveEmployee = async (values) => {
    const salary = Number(values.basic_salary);
    if (!values.full_name.trim() || !values.job_title.trim() || !branches.some((branch) => branch.id === values.branch_id) ||
      values.basic_salary === '' || !Number.isFinite(salary) || salary < 0 ||
      Math.abs(salary * 100 - Math.round(salary * 100)) > 1e-7) {
      throw new Error(t('أكمل الاسم والمسمى والفرع وأدخل راتباً صحيحاً.', 'Enter a name, job title, branch, and valid salary.'));
    }
    const original = selectedEmployee.record;
    let query = supabase.from('employees').update({
      full_name: values.full_name.trim(), job_title: values.job_title.trim(), branch_id: values.branch_id,
      basic_salary: salary, phone: values.phone.trim() || null
    }).eq('id', original.id).eq('org_id', org.id).eq('full_name', original.full_name)
      .eq('job_title', original.job_title).eq('branch_id', original.branch_id).eq('basic_salary', original.basic_salary);
    query = original.phone == null ? query.is('phone', null) : query.eq('phone', original.phone);
    const { data, error: updateError } = await query.select('id, full_name, job_title, branch_id, phone, basic_salary, status, created_at').maybeSingle();
    if (updateError) throw updateError;
    if (!data) throw new Error(t('تغيرت بيانات الموظف؛ أعد تحميل القائمة.', 'Employee details changed; reload the list.'));
    setEmployees((current) => current.map((employee) => employee.id === data.id ? data : employee));
  };
  const printDate = new Date().toLocaleDateString(language === 'ar' ? 'ar' : 'en', {
    year: 'numeric',
    month: 'long',
    day: 'numeric'
  });
  const filteredEmployees = useMemo(() => {
    const search = searchText.trim().toLocaleLowerCase(language === 'ar' ? 'ar' : 'en');
    const matches = employees.filter((employee) => {
      const employeeSearch = `${employee.full_name || ''} ${employee.job_title || ''}`
        .toLocaleLowerCase(language === 'ar' ? 'ar' : 'en');
      return (!search || employeeSearch.includes(search)) &&
        (!branchFilter || employee.branch_id === branchFilter) &&
        (statusFilter === 'all' || employee.status === statusFilter);
    });

    return matches.sort((first, second) => {
      if (sortOrder === 'oldest' || sortOrder === 'newest') {
        const difference = Date.parse(first.created_at || '') - Date.parse(second.created_at || '');
        return (sortOrder === 'newest' ? -difference : difference) ||
          String(first.full_name || '').localeCompare(String(second.full_name || ''));
      }
      if (sortOrder === 'salary-high' || sortOrder === 'salary-low') {
        const difference = Number(first.basic_salary || 0) - Number(second.basic_salary || 0);
        return (sortOrder === 'salary-high' ? -difference : difference) ||
          String(first.full_name || '').localeCompare(String(second.full_name || ''));
      }
      return String(first.full_name || '').localeCompare(String(second.full_name || ''), language === 'ar' ? 'ar' : 'en');
    });
  }, [employees, searchText, branchFilter, statusFilter, sortOrder, language]);
  const filteredBaseSalary = filteredEmployees.reduce(
    (total, employee) => total + Number(employee.basic_salary || 0),
    0
  );

  const loadEmployees = useCallback(async () => {
    const { data, error: loadError } = await supabase
      .from('employees')
      .select('id, full_name, job_title, branch_id, phone, basic_salary, status, created_at')
      .eq('org_id', org.id)
      .order('full_name', { ascending: true })
      .limit(500);
    if (loadError) throw loadError;
    return data || [];
  }, [org.id]);

  useEffect(() => {
    if (isCreateMode) {
      setForm((current) => ({ ...current, branchId: current.branchId || activeBranch?.id || branches[0]?.id || '' }));
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    loadEmployees()
      .then((rows) => {
        if (active) setEmployees(rows);
      })
      .catch((loadError) => {
        if (active) setError(loadError.message || t('تعذر تحميل دليل الموظفين.', 'Unable to load employees.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isCreateMode, activeBranch?.id, branches, loadEmployees, t]);

  const handleCreate = async (event) => {
    event.preventDefault();
    const salary = Number(form.baseSalary);
    if (
      !form.fullName.trim() ||
      !form.jobTitle.trim() ||
      !form.branchId ||
      !Number.isFinite(salary) ||
      salary < 0 ||
      Math.abs(salary * 100 - Math.round(salary * 100)) > 1e-7
    ) {
      setError(t('أكمل الاسم والمسمى والفرع وأدخل راتباً صحيحاً.', 'Enter a name, job title, branch, and valid salary.'));
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const { error: insertError } = await supabase.from('employees').insert([{
        org_id: org.id,
        branch_id: form.branchId,
        full_name: form.fullName.trim(),
        job_title: form.jobTitle.trim(),
        phone: form.phone.trim() || null,
        basic_salary: salary,
        status: 'active'
      }]);
      if (insertError) throw insertError;
      setForm({ ...EMPTY_EMPLOYEE, branchId: activeBranch?.id || branches[0]?.id || '' });
      setSuccess(t('تمت إضافة الموظف إلى الدليل.', 'Employee added to the directory.'));
      if (onBackToList) {
        onBackToList();
      } else {
        setEmployees(await loadEmployees());
      }
    } catch (insertError) {
      setError(insertError.message || t('تعذر إضافة الموظف.', 'Unable to add employee.'));
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (employee) => {
    setError("");
    setSuccess("");
    const { error: updateError } = await supabase
      .from('employees')
      .update({ status: employee.status === 'active' ? 'inactive' : 'active' })
      .eq('id', employee.id)
      .eq('org_id', org.id);
    if (updateError) {
      setError(updateError.message || t('تعذر تحديث حالة الموظف.', 'Unable to update employee status.'));
      return;
    }
    setEmployees(await loadEmployees());
    setSuccess(employee.status === 'active'
      ? t('تم إيقاف الموظف عن المسيرات الجديدة مع حفظ سجلاته.', 'Employee excluded from future payrolls; history is retained.')
      : t('تم تفعيل الموظف.', 'Employee activated.'));
  };

  if (isCreateMode) {
    return (
      <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                <BriefcaseBusiness className="h-5 w-5" />
              </span>
              <div>
                <h2 className="text-lg font-extrabold text-slate-900">{t('إضافة موظف جديد', 'Add new employee')}</h2>
                <p className="mt-1 text-xs text-slate-500">{t('أدخل بيانات الموظف والفرع والمسمى الوظيفي والراتب الأساسي.', 'Enter employee details, branch, job title, and base salary.')}</p>
              </div>
            </div>
            {onBackToList && (
              <button
                type="button"
                onClick={onBackToList}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                <ArrowRight className="h-4 w-4" />
                {t('العودة إلى دليل الموظفين', 'Back to employee directory')}
              </button>
            )}
          </div>

          <form onSubmit={handleCreate} className="grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-bold text-slate-700">
              {t('اسم الموظف *', 'Employee name *')}
              <input required value={form.fullName} onChange={(event) => setForm((current) => ({ ...current, fullName: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('المسمى الوظيفي *', 'Job title *')}
              <input required value={form.jobTitle} onChange={(event) => setForm((current) => ({ ...current, jobTitle: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الفرع *', 'Branch *')}
              <select required value={form.branchId} onChange={(event) => setForm((current) => ({ ...current, branchId: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal">
                <option value="">{t('اختر الفرع', 'Select a branch')}</option>
                {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('الراتب الأساسي', 'Base salary')} ({currency}) *
              <input required type="number" min="0" step="0.01" value={form.baseSalary} onChange={(event) => setForm((current) => ({ ...current, baseSalary: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <label className="text-xs font-bold text-slate-700">
              {t('رقم الجوال', 'Mobile number')}
              <input type="tel" dir="ltr" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal" />
            </label>
            <div className="flex items-end">
              <button disabled={saving || !branches.length} className="min-h-10 w-full rounded-lg bg-slate-900 px-4 text-sm font-bold text-white disabled:opacity-50">
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ الموظف', 'Save employee')}
              </button>
            </div>
          </form>
          {error && <div role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
          {success && <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="employee-directory-screen overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-5">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
              <BriefcaseBusiness className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{t('دليل الموظفين', 'Employee directory')}</h2>
              <p className="mt-0.5 text-xs text-slate-500">{t('قائمة الموظفين المسجلين ورواتبهم وحالتهم.', 'Registered employees, salaries, and status.')}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={loading}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <Printer className="h-4 w-4" />
              {t('طباعة القائمة', 'Print List')}
            </button>
            {onOpenCreate && (
              <button
                type="button"
                onClick={onOpenCreate}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-800"
              >
                <Plus className="h-4 w-4" />
                {t('إضافة موظف', 'Add employee')}
              </button>
            )}
          </div>
        </div>

        {error && <div role="alert" className="m-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {success && <div role="status" className="m-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{success}</div>}

        <div className="grid gap-3 border-b border-slate-100 p-4 sm:grid-cols-2 xl:grid-cols-4">
          <label className="text-xs font-bold text-slate-700">
            {t('بحث', 'Search')}
            <input
              type="search"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder={t('الاسم أو المسمى الوظيفي', 'Name or job title')}
              className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            {t('الفرع', 'Branch')}
            <select
              value={branchFilter}
              onChange={(event) => setBranchFilter(event.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
            >
              <option value="">{t('كل الفروع', 'All branches')}</option>
              {branches.map((branch) => <option value={branch.id} key={branch.id}>{branch.name}</option>)}
            </select>
          </label>
          <label className="text-xs font-bold text-slate-700">
            {t('الحالة', 'Status')}
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
            >
              <option value="all">{t('الكل', 'All')}</option>
              <option value="active">{t('نشط', 'Active')}</option>
              <option value="inactive">{t('موقوف', 'Inactive')}</option>
            </select>
          </label>
          <label className="text-xs font-bold text-slate-700">
            {t('ترتيب حسب', 'Sort by')}
            <select
              value={sortOrder}
              onChange={(event) => setSortOrder(event.target.value)}
              className="mt-1.5 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm font-normal"
            >
              <option value="newest">{t('الأحدث', 'Newest')}</option>
              <option value="oldest">{t('الأقدم', 'Oldest')}</option>
              <option value="salary-high">{t('الأعلى راتباً', 'Highest salary')}</option>
              <option value="salary-low">{t('الأقل راتباً', 'Lowest salary')}</option>
              <option value="name">{t('أبجدياً أ-ي', 'Alphabetical A-Z')}</option>
            </select>
          </label>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
            <Loader2 className="h-5 w-5 animate-spin text-emerald-700" />
            {t('جاري تحميل الموظفين...', 'Loading employees...')}
          </div>
        ) : (employees?.length || 0) === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">{t('لا يوجد موظفون مسجلون بعد.', 'No employees have been added yet.')}</p>
        ) : filteredEmployees.length === 0 ? (
          <p className="p-10 text-center text-sm text-slate-500">{t('لا توجد نتائج مطابقة للفلاتر المحددة.', 'No employees match the selected filters.')}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-start text-sm">
              <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                <tr>
                  <th className="px-5 py-3">{t('الموظف', 'Employee')}</th>
                  <th className="px-5 py-3">{t('المسمى الوظيفي', 'Job title')}</th>
                  <th className="px-5 py-3">{t('الفرع', 'Branch')}</th>
                  <th className="px-5 py-3">{t('الراتب الأساسي', 'Base salary')}</th>
                  <th className="px-5 py-3">{t('الحالة', 'Status')}</th>
                  <th className="px-5 py-3">{t('إجراء', 'Action')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEmployees.map((employee) => (
                  <tr key={employee.id} className={employee.status !== 'active' ? 'bg-slate-50/70' : ''}>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex items-center gap-2 font-semibold text-slate-800">
                        <UserRound className="h-4 w-4 text-slate-400" />
                        {employee.full_name}
                      </span>
                    </td>
                    <td className="px-5 py-3.5 text-slate-600">{employee.job_title}</td>
                    <td className="px-5 py-3.5 text-slate-600">{branches.find((branch) => branch.id === employee.branch_id)?.name || '—'}</td>
                    <td className="px-5 py-3.5 font-mono">{formatNumber(employee.basic_salary)} {currency}</td>
                    <td className="px-5 py-3.5">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${employee.status === 'active' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-500'}`}>
                        {employee.status === 'active' ? t('نشط', 'Active') : t('متوقف', 'Inactive')}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <button type="button" title={t('تعديل', 'Edit')} aria-label={t(`تعديل ${employee.full_name}`, `Edit ${employee.full_name}`)} onClick={() => setSelectedEmployee({ record: employee, editable: true })} className="me-2 rounded-lg border border-slate-200 p-2 text-blue-700"><Pencil className="h-4 w-4" /></button>
                      <button type="button" title={t('عرض وطباعة', 'View & print')} aria-label={t(`طباعة ${employee.full_name}`, `Print ${employee.full_name}`)} onClick={() => setSelectedEmployee({ record: employee, editable: false })} className="me-2 rounded-lg border border-slate-200 p-2 text-emerald-700"><Printer className="h-4 w-4" /></button>
                      <button type="button" onClick={() => toggleStatus(employee)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50">
                        {employee.status === 'active' ? t('إيقاف', 'Deactivate') : t('تفعيل', 'Activate')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      {selectedEmployee && <RecordDetailsModal title={t('بيانات الموظف', 'Employee details')} orgName={org.name} fields={employeeFields} values={{ full_name: selectedEmployee.record.full_name || '', job_title: selectedEmployee.record.job_title || '', branch_id: selectedEmployee.record.branch_id || '', basic_salary: String(selectedEmployee.record.basic_salary ?? ''), phone: selectedEmployee.record.phone || '' }} editable={selectedEmployee.editable} onSave={saveEmployee} onClose={() => setSelectedEmployee(null)} />}
      <section className="employee-print-report" dir={language === 'ar' ? 'rtl' : 'ltr'}>
        <header className="employee-print-header">
          <div>
            <h1>{org.name || t('المنشأة', 'Organization')}</h1>
            <p>{t('الفرع:', 'Branch:')} {activeBranch?.name || t('جميع الفروع', 'All branches')}</p>
            <p>{t('تاريخ الطباعة:', 'Print date:')} {printDate}</p>
          </div>
          <h2>{t('كشف بيانات ورواتب الموظفين', 'Employee Details and Salaries')}</h2>
        </header>
        <table className="employee-print-table">
          <thead>
            <tr>
              <th>{t('م', 'No.')}</th>
              <th>{t('اسم الموظف', 'Employee name')}</th>
              <th>{t('المسمى الوظيفي', 'Job title')}</th>
              <th>{t('الفرع', 'Branch')}</th>
              <th>{t('الراتب الأساسي', 'Base salary')}</th>
              <th>{t('الحالة', 'Status')}</th>
            </tr>
          </thead>
          <tbody>
            {filteredEmployees.map((employee, index) => (
              <tr key={employee.id}>
                <td>{formatNumber(index + 1, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}</td>
                <td>{employee.full_name}</td>
                <td>{employee.job_title}</td>
                <td>{branches.find((branch) => branch.id === employee.branch_id)?.name || '—'}</td>
                <td>{formatNumber(employee.basic_salary)} {currency}</td>
                <td>{employee.status === 'active' ? t('نشط', 'Active') : t('متوقف', 'Inactive')}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th colSpan="3">{t('الإجمالي', 'Total')} ({formatNumber(filteredEmployees.length, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} {t('موظف', 'employees')})</th>
              <th>{t('إجمالي الرواتب', 'Total salaries')}</th>
              <th>{formatNumber(filteredBaseSalary)} {currency}</th>
              <th />
            </tr>
          </tfoot>
        </table>
      </section>
    </div>
  );
}
