import React, { useCallback, useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';

export default function UserBranchSettings({ orgId, branches }) {
  const { t } = useLanguage();
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const loadMembers = useCallback(async () => {
    const { data, error: failure } = await supabase.rpc('list_user_branches', { p_org_id: orgId });
    if (failure) throw failure;
    if (!Array.isArray(data)) throw new Error('INVALID_MEMBERSHIP_RESPONSE');
    return data;
  }, [orgId]);

  useEffect(() => {
    let active = true;
    loadMembers()
      .then((data) => { if (active) setMembers(data); })
      .catch((failure) => {
        console.error('Unable to load branch assignments:', failure);
        if (active) setError(t('تعذر تحميل صلاحيات الفروع؛ تحقق من تطبيق ترحيل قاعدة البيانات.', 'Unable to load branch permissions; check that the database migration is applied.'));
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadMembers, t]);

  const updateBranch = async (member, branchId) => {
    setSavingId(member.id);
    setError('');
    setSuccess('');
    try {
      const { error: failure } = await supabase.rpc('set_user_branch', {
        p_org_id: orgId, p_membership_id: member.id, p_branch_id: branchId || null
      });
      if (failure) throw failure;
      setMembers((current) => current.map((item) =>
        item.id === member.id ? { ...item, branch_id: branchId || null } : item));
      setSuccess(t('تم حفظ الفرع. تسري الصلاحيات فوراً؛ حدّث صفحة المستخدم لتحديث قائمة الفروع.', 'The branch was saved. Permissions take effect immediately; refresh the user’s page to update the branch list.'));
    } catch (failure) {
      console.error('Unable to save branch assignment:', failure);
      setError(t('تعذر حفظ الفرع المخصّص؛ تحقق من الصلاحيات وحاول مجدداً.', 'Unable to save the assigned branch; check permissions and try again.'));
    } finally {
      setSavingId(null);
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
      <div>
        <h2 className="font-bold text-slate-900">{t('المستخدمون وصلاحيات الفروع', 'Users and branch permissions')}</h2>
        <p className="mt-1 text-sm text-slate-600">{t('المالك والمدير العام يستطيعان الوصول إلى جميع الفروع حتى عند تحديد فرع لهما.', 'Owners and admins can access every branch even when assigned a branch.')}</p>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {success && <p role="status" className="text-sm text-emerald-700">{success}</p>}
      {loading ? <p>{t('جارٍ تحميل المستخدمين...', 'Loading users...')}</p> : members.map((member) => (
        <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
          <div className="text-sm"><strong>{member.full_name || member.email || member.id}</strong><p className="text-slate-500">{member.role}</p></div>
          <label className="text-sm font-semibold text-slate-700">
            {t('الفرع المخصّص', 'Assigned branch')}
            <select className="mx-2 rounded-xl border border-slate-300 px-3 py-2" value={member.branch_id || ''}
              disabled={Boolean(savingId)} onChange={(event) => updateBranch(member, event.target.value)}>
              <option value="">{t('كل الفروع', 'All branches')}</option>
              {member.branch_id && !branches.some((branch) => branch.id === member.branch_id) &&
                <option value={member.branch_id}>{t('فرع غير متاح', 'Unavailable branch')}</option>}
              {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>
          </label>
        </div>
      ))}
    </section>
  );
}
