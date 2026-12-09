import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarPlus, CheckCircle2, Crown, Loader2, PauseCircle, RefreshCw, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useLanguage } from '../i18n/LanguageContext';
import { REGIONS } from '../config/regions';
import { formatDate, formatNumber } from '../utils/formatters';
import { getSubscriptionState } from '../utils/subscription';

const PROTECTED_ADMIN_EMAIL = 'yassein589@gmail.com';

const ACTIONS = [
  { id: 'monthly', ar: 'تجديد شهر (30 يوم)', en: 'Renew 1 month (30 days)', days: 30, icon: Crown },
  { id: 'annual', ar: 'تجديد سنة (365 يوم)', en: 'Renew 1 year (365 days)', days: 365, icon: Crown },
  { id: 'trial', ar: 'تمديد التجربة 15 يوم', en: 'Extend trial 15 days', days: 15, icon: CalendarPlus }
];

const STATUS_STYLES = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  unlimited: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  trial: 'bg-amber-50 text-amber-700 border-amber-200',
  expired: 'bg-rose-50 text-rose-700 border-rose-200'
};

export default function SuperAdminPanel({ onSubscriptionChanged }) {
  const { language, t } = useLanguage();
  const dir = language === 'ar' ? 'rtl' : 'ltr';
  const [organizations, setOrganizations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState('');
  const [query, setQuery] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [clock] = useState(() => Date.now());

  const fetchOrganizations = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_list_organizations');
    if (error) throw error;
    return data || [];
  }, []);

  useEffect(() => {
    let active = true;
    fetchOrganizations()
      .then((rows) => {
        if (active) setOrganizations(rows);
      })
      .catch((error) => {
        if (active) setErrorMsg(error.message || t('تعذر تحميل المنشآت.', 'Unable to load organizations.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchOrganizations, t]);

  const reload = async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      setOrganizations(await fetchOrganizations());
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحميل المنشآت.', 'Unable to load organizations.'));
    } finally {
      setLoading(false);
    }
  };

  const runAction = async (organization, action) => {
    const message = t(
      `تأكيد: ${action.ar} للمنشأة «${organization.org_name}»؟`,
      `Confirm: ${action.en} for “${organization.org_name}”?`
    );
    if (!window.confirm(message)) return;

    setBusyKey(`${organization.org_id}:${action.id}`);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.rpc('admin_extend_subscription', {
        p_org_id: organization.org_id,
        p_action: action.id
      });
      if (error) throw error;
      setSuccessMsg(t(
        `تم تحديث اشتراك «${organization.org_name}» وفُتحت المنشأة بجميع بياناتها.`,
        `“${organization.org_name}” was updated and is unlocked with all of its data.`
      ));
      setOrganizations(await fetchOrganizations());
      onSubscriptionChanged?.(organization.org_id);
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحديث الاشتراك.', 'Unable to update the subscription.'));
    } finally {
      setBusyKey('');
    }
  };

  const handleSuspend = async (organization) => {
    const message = t(
      `تأكيد: إيقاف المنشأة «${organization.org_name}» مؤقتاً؟`,
      `Confirm: suspend “${organization.org_name}” temporarily?`
    );
    if (!window.confirm(message)) return;

    setBusyKey(`${organization.org_id}:suspend`);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.rpc('admin_suspend_organization', {
        p_org_id: organization.org_id
      });
      if (error) throw error;
      setSuccessMsg(t(
        `تم إيقاف المنشأة «${organization.org_name}» مؤقتاً.`,
        `“${organization.org_name}” has been suspended.`
      ));
      setOrganizations(await fetchOrganizations());
      onSubscriptionChanged?.(organization.org_id);
    } catch (error) {
      setErrorMsg(error.message || t('تعذر إيقاف المنشأة.', 'Unable to suspend the organization.'));
    } finally {
      setBusyKey('');
    }
  };

  const handleDelete = async (organization) => {
    const confirmation = window.prompt(t(
      `تحذير: سيتم حذف المنشأة «${organization.org_name}» وجميع بياناتها نهائياً.\nاكتب «حذف» للتأكيد:`,
      `Warning: “${organization.org_name}” and all its data will be permanently deleted.\nType «حذف» to confirm:`
    ));
    if (confirmation === null) return;
    if (confirmation.trim() !== 'حذف') {
      setErrorMsg(t('لم يتم الحذف: يجب كتابة كلمة «حذف» للتأكيد.', 'Deletion cancelled: you must type «حذف» to confirm.'));
      return;
    }

    setBusyKey(`${organization.org_id}:delete`);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      const { error } = await supabase.rpc('admin_delete_organization', {
        p_org_id: organization.org_id
      });
      if (error) throw error;
      setSuccessMsg(t(
        `تم حذف المنشأة «${organization.org_name}» نهائياً.`,
        `“${organization.org_name}” has been permanently deleted.`
      ));
      setOrganizations(await fetchOrganizations());
      onSubscriptionChanged?.(organization.org_id);
    } catch (error) {
      setErrorMsg(error.message || t('تعذر حذف المنشأة.', 'Unable to delete the organization.'));
    } finally {
      setBusyKey('');
    }
  };

  const rows = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return organizations
      .map((organization) => ({ organization, state: getSubscriptionState(organization, clock) }))
      .filter(({ organization }) => !needle ||
        `${organization.org_name} ${organization.owner_email || ''}`.toLowerCase().includes(needle));
  }, [organizations, query, clock]);

  const statusLabel = (state) => {
    if (state.kind === 'unlimited') return t('غير محدود', 'Unlimited');
    if (state.kind === 'active') return t('مشترك', 'Active');
    if (state.kind === 'trial') return t('تجربة', 'Trial');
    return state.wasPaid ? t('اشتراك منتهٍ', 'Subscription expired') : t('تجربة منتهية', 'Trial expired');
  };

  return (
    <section className="space-y-5" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#0B2545] text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">{t('لوحة المدير العام — إدارة الاشتراكات', 'Super admin — subscription management')}</h2>
            <p className="mt-1 text-sm text-slate-500">
              {t('التجديد يفتح المنشأة فوراً بجميع بياناتها السابقة دون حذف أي سجل.', 'Renewing unlocks the organization immediately with all of its existing data.')}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" style={{ insetInlineStart: '0.75rem' }} />
            <span className="sr-only">{t('بحث', 'Search')}</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('بحث بالاسم أو البريد', 'Search by name or e-mail')}
              className="w-64 rounded-xl border border-slate-300 py-2.5 text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              style={{ paddingInlineStart: '2.25rem', paddingInlineEnd: '0.75rem' }}
            />
          </label>
          <button
            type="button"
            onClick={reload}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-100 px-4 py-2.5 text-xs font-bold text-slate-700 transition hover:bg-slate-200 disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4${loading ? ' animate-spin' : ''}`} />
            {t('تحديث', 'Refresh')}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{errorMsg}</div>
      )}
      {successMsg && (
        <div role="status" className="flex items-center gap-2 rounded-xl border border-green-200 bg-green-50 p-4 text-sm font-semibold text-green-800">
          <CheckCircle2 className="h-4 w-4" />
          {successMsg}
        </div>
      )}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full text-start text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3.5 text-start">{t('المنشأة', 'Organization')}</th>
              <th className="px-4 py-3.5 text-start">{t('البريد', 'E-mail')}</th>
              <th className="px-4 py-3.5 text-start">{t('الدولة', 'Country')}</th>
              <th className="px-4 py-3.5 text-start">{t('الحالة', 'Status')}</th>
              <th className="px-4 py-3.5 text-start">{t('تاريخ الانتهاء', 'Expiry date')}</th>
              <th className="px-4 py-3.5 text-start">{t('الفروع', 'Branches')}</th>
              <th className="px-4 py-3.5 text-start">{t('الإجراءات', 'Actions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && rows.length === 0 ? (
              <tr>
                <td colSpan="7" className="px-4 py-10 text-center text-slate-500">
                  <Loader2 className="mx-auto h-5 w-5 animate-spin text-indigo-600" />
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan="7" className="px-4 py-10 text-center text-slate-400">
                  {t('لا توجد منشآت مطابقة.', 'No matching organizations.')}
                </td>
              </tr>
            ) : rows.map(({ organization, state }) => {
              const country = REGIONS[organization.country_code];
              const canExtendTrial = state.kind === 'trial' || state.kind === 'expired';
              const isProtectedOrg = (organization.owner_email || '').trim().toLowerCase() === PROTECTED_ADMIN_EMAIL;
              const suspendKey = `${organization.org_id}:suspend`;
              const deleteKey = `${organization.org_id}:delete`;
              const suspendDisabled = Boolean(busyKey) || state.kind === 'expired' || isProtectedOrg;
              const deleteDisabled = Boolean(busyKey) || isProtectedOrg;
              return (
                <tr key={organization.org_id} className="align-top hover:bg-slate-50/70">
                  <td className="px-4 py-3.5 font-bold text-slate-900">{organization.org_name}</td>
                  <td className="px-4 py-3.5 text-slate-600" dir="ltr">{organization.owner_email || '—'}</td>
                  <td className="px-4 py-3.5 text-slate-600">
                    {country ? t(country.nameAr, country.nameEn) : organization.country_code || '—'}
                  </td>
                  <td className="px-4 py-3.5">
                    <span className={`inline-flex rounded-lg border px-2.5 py-1 text-xs font-bold ${STATUS_STYLES[state.kind]}`}>
                      {statusLabel(state)}
                    </span>
                    {state.daysRemaining !== null && (
                      <div className="mt-1 text-[11px] text-slate-500">
                        {t(
                          `متبقي ${formatNumber(state.daysRemaining, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} يوم`,
                          `${formatNumber(state.daysRemaining, { minimumFractionDigits: 0, maximumFractionDigits: 0 })} days left`
                        )}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-slate-700">
                    {state.endsAt ? formatDate(new Date(state.endsAt), language) : '—'}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-slate-700">
                    {formatNumber(organization.branch_count, { minimumFractionDigits: 0, maximumFractionDigits: 0 })}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="flex flex-wrap gap-2">
                      {ACTIONS.map((action) => {
                        const ActionIcon = action.icon;
                        const key = `${organization.org_id}:${action.id}`;
                        const disabled = Boolean(busyKey) || (action.id === 'trial' && !canExtendTrial);
                        return (
                          <button
                            key={action.id}
                            type="button"
                            onClick={() => runAction(organization, action)}
                            disabled={disabled}
                            title={action.id === 'trial' && !canExtendTrial
                              ? t('المنشأة لديها اشتراك فعّال', 'The organization has an active subscription')
                              : undefined}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#15803D]/30 px-3 py-2 text-xs font-bold text-[#15803D] transition hover:bg-green-50 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {busyKey === key
                              ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              : <ActionIcon className="h-3.5 w-3.5" />}
                            {t(action.ar, action.en)}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => handleSuspend(organization)}
                        disabled={suspendDisabled}
                        title={isProtectedOrg
                          ? t('لا يمكن إيقاف منشأة المدير العام', 'Cannot suspend the super admin organization')
                          : state.kind === 'expired'
                            ? t('المنشأة منتهية بالفعل', 'The organization is already expired')
                            : undefined}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 px-3 py-2 text-xs font-bold text-amber-700 transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {busyKey === suspendKey
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <PauseCircle className="h-3.5 w-3.5" />}
                        {t('إيقاف مؤقت', 'Suspend')}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(organization)}
                        disabled={deleteDisabled}
                        title={isProtectedOrg
                          ? t('لا يمكن حذف منشأة المدير العام', 'Cannot delete the super admin organization')
                          : undefined}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 px-3 py-2 text-xs font-bold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {busyKey === deleteKey
                          ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          : <Trash2 className="h-3.5 w-3.5" />}
                        {t('حذف نهائي', 'Delete')}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
