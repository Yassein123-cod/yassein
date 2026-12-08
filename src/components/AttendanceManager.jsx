import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck2, CheckCircle2, Loader2, Save } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';

function localDateString() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function AttendanceManager({ org }) {
  const { language, t } = useLanguage();
  const [date, setDate] = useState(localDateString);
  const [employees, setEmployees] = useState([]);
  const [marks, setMarks] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([
      supabase
        .from('employees')
        .select('id, full_name, job_title, branch_id')
        .eq('org_id', org.id)
        .eq('is_active', true)
        .order('full_name', { ascending: true }),
      supabase
        .from('attendance_records')
        .select('employee_id, status, check_in_time, notes')
        .eq('org_id', org.id)
        .eq('attendance_date', date)
    ]).then(([employeesResult, recordsResult]) => {
      if (!active) return;
      if (employeesResult.error) throw employeesResult.error;
      if (recordsResult.error) throw recordsResult.error;
      const attendance = {};
      (recordsResult.data || []).forEach((record) => {
        attendance[record.employee_id] = {
          status: record.status,
          checkInTime: record.check_in_time?.slice(0, 5) || '',
          notes: record.notes || ''
        };
      });
      setEmployees(employeesResult.data || []);
      setMarks(attendance);
      setError('');
    }).catch((loadError) => {
      if (active) setError(loadError.message || t('تعذر تحميل سجل الحضور.', 'Unable to load attendance records.'));
    }).finally(() => {
      if (active) setLoading(false);
    });

    return () => {
      active = false;
    };
  }, [date, org.id, t]);

  const markedCount = useMemo(
    () => employees.filter((employee) => Boolean(marks[employee.id]?.status)).length,
    [employees, marks]
  );
  const updateMark = (employeeId, patch) => {
    setMarks((current) => ({
      ...current,
      [employeeId]: { ...current[employeeId], ...patch }
    }));
    setSuccess('');
    setError('');
  };

  const handleSave = async () => {
    if (!employees.length) return;
    const incomplete = employees.find((employee) => {
      const mark = marks[employee.id];
      return !mark?.status || (mark.status === 'late' && !mark.checkInTime);
    });
    if (incomplete) {
      setError(t(
        `سجل حالة جميع الموظفين، وحدد وقت الحضور للموظف المتأخر: ${incomplete.full_name}.`,
        `Record every employee's status and provide a check-in time for late employee ${incomplete.full_name}.`
      ));
      return;
    }

    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const payload = employees.map((employee) => {
        const mark = marks[employee.id];
        return {
          org_id: org.id,
          employee_id: employee.id,
          attendance_date: date,
          status: mark.status,
          check_in_time: mark.status === 'absent' ? null : mark.checkInTime || null,
          notes: mark.notes?.trim() || null
        };
      });
      const { error: saveError } = await supabase
        .from('attendance_records')
        .upsert(payload, { onConflict: 'org_id,employee_id,attendance_date' });
      if (saveError) throw saveError;
      setSuccess(t(`تم حفظ سجل الحضور لـ ${payload.length} موظفاً.`, `Attendance saved for ${payload.length} employees.`));
    } catch (saveError) {
      setError(saveError.message || t('تعذر حفظ سجل الحضور.', 'Unable to save attendance records.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-700"><CalendarCheck2 className="h-5 w-5" /></span>
            <div>
              <h2 className="text-lg font-extrabold text-slate-900">{t('سجل الحضور والانصراف', 'Daily attendance')}</h2>
              <p className="mt-1 text-xs text-slate-500">{t('سجل حضور الموظفين أو غيابهم أو تأخرهم لكل يوم.', 'Record present, absent, or late status for each employee by day.')}</p>
            </div>
          </div>
          <label className="text-xs font-bold text-slate-700">
            {t('التاريخ', 'Date')}
            <input
              type="date"
              value={date}
              onChange={(event) => {
                setLoading(true);
                setDate(event.target.value);
                setSuccess('');
                setError('');
              }}
              className="mt-1.5 block min-h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm"
            />
          </label>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>}
      {success && <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{success}</div>}

      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm text-slate-500"><Loader2 className="h-5 w-5 animate-spin text-emerald-700" />{t('جاري تحميل سجل اليوم...', 'Loading today’s attendance...')}</div>
        ) : employees.length === 0 ? (
          <p className="p-12 text-center text-sm text-slate-500">{t('أضف موظفين نشطين أولاً لبدء تسجيل الحضور.', 'Add active employees before recording attendance.')}</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 p-4 sm:px-5">
              <span className="text-sm font-bold text-slate-800">{t(`${markedCount} من ${employees.length} موظف`, `${markedCount} of ${employees.length} employees recorded`)}</span>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-bold text-white disabled:opacity-50"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                {saving ? t('جاري الحفظ...', 'Saving...') : t('حفظ سجل اليوم', 'Save attendance')}
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-start text-sm">
                <thead className="bg-slate-50 text-xs font-bold text-slate-600">
                  <tr>
                    <th className="px-5 py-3">{t('الموظف', 'Employee')}</th>
                    <th className="px-5 py-3">{t('المسمى الوظيفي', 'Job title')}</th>
                    <th className="px-5 py-3">{t('الحالة', 'Status')}</th>
                    <th className="px-5 py-3">{t('وقت الحضور', 'Check-in time')}</th>
                    <th className="px-5 py-3">{t('ملاحظات', 'Notes')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {employees.map((employee) => {
                    const mark = marks[employee.id] || { status: '', checkInTime: '', notes: '' };
                    return (
                      <tr key={employee.id}>
                        <td className="px-5 py-3.5 font-semibold text-slate-800">{employee.full_name}</td>
                        <td className="px-5 py-3.5 text-slate-500">{employee.job_title}</td>
                        <td className="px-5 py-3.5">
                          <select
                            value={mark.status}
                            onChange={(event) => updateMark(employee.id, { status: event.target.value })}
                            className="min-h-9 min-w-32 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                          >
                            <option value="">{t('اختر الحالة', 'Select status')}</option>
                            <option value="present">{t('حاضر', 'Present')}</option>
                            <option value="absent">{t('غائب', 'Absent')}</option>
                            <option value="late">{t('متأخر', 'Late')}</option>
                          </select>
                        </td>
                        <td className="px-5 py-3.5">
                          <input
                            type="time"
                            value={mark.checkInTime}
                            disabled={mark.status === 'absent'}
                            onChange={(event) => updateMark(employee.id, { checkInTime: event.target.value })}
                            className="min-h-9 rounded-lg border border-slate-300 bg-white px-2 text-xs disabled:bg-slate-100"
                          />
                        </td>
                        <td className="px-5 py-3.5">
                          <input
                            value={mark.notes}
                            onChange={(event) => updateMark(employee.id, { notes: event.target.value })}
                            placeholder={t('اختياري', 'Optional')}
                            className="min-h-9 min-w-36 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
