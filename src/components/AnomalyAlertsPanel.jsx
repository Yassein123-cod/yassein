import React, { useCallback, useEffect, useState } from 'react';
import { CheckCheck, Loader2, ShieldAlert, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { organizationRegion } from '../config/regions';
import { describeAlert } from '../services/anomalyDetection';
import { listOpenAlerts, reviewAlert } from '../services/invoiceReviewService';
import { formatCurrency as formatLocalizedCurrency, formatDate } from '../utils/formatters';
import { SEVERITY_STYLES } from './anomalyStyles';

// Open financial review alerts for the organization. Everyone sees them; only the owner can close them.
export default function AnomalyAlertsPanel({ org, isOwner = false, refreshKey = 0 }) {
  const { language, t } = useLanguage();
  const region = organizationRegion(org);
  const money = (value) => formatLocalizedCurrency(Number(value), language, {
    currency: region.currency_code,
    currencySymbol: region.currency_symbol
  });
  const [alerts, setAlerts] = useState([]);
  const [busyId, setBusyId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const load = useCallback(() => listOpenAlerts(org.id), [org.id]);

  useEffect(() => {
    let active = true;
    load()
      .then((rows) => {
        if (active) setAlerts(rows);
      })
      .catch(() => {
        if (active) setAlerts([]);
      });
    return () => {
      active = false;
    };
  }, [load, refreshKey]);

  const close = async (alert, status) => {
    setBusyId(alert.id);
    setErrorMsg('');
    try {
      await reviewAlert(alert.id, status);
      setAlerts(await load());
    } catch (error) {
      setErrorMsg(error.message || t('تعذر تحديث التنبيه.', 'Unable to update the alert.'));
    } finally {
      setBusyId('');
    }
  };

  if (!alerts.length) return null;

  return (
    <section className="rounded-2xl border border-amber-200 bg-white p-5 shadow-sm" aria-label={t('تنبيهات المراجعة المالية', 'Financial review alerts')}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <ShieldAlert className="h-5 w-5 text-amber-600" />
        <h3 className="font-bold text-slate-900">{t('تنبيهات المراجعة المالية', 'Financial review alerts')}</h3>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-bold text-amber-800">{alerts.length}</span>
        {!isOwner && <span className="text-xs text-slate-500">{t('المراجعة وإغلاق التنبيهات للمالك فقط.', 'Only the owner can review and close alerts.')}</span>}
      </div>
      {errorMsg && <p role="alert" className="mb-2 text-xs text-rose-700">{errorMsg}</p>}
      <ul className="space-y-2">
        {alerts.map((alert) => {
          const style = SEVERITY_STYLES[alert.severity] || SEVERITY_STYLES.warning;
          const Icon = style.icon;
          const { title, body } = describeAlert(alert, t, money);
          return (
            <li key={alert.id} className={`flex flex-wrap items-start gap-3 rounded-xl border p-3 ${style.box}`}>
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`} />
              <div className="min-w-[200px] flex-1 text-sm">
                <div className="font-bold">{title}</div>
                <div className="mt-0.5 text-xs leading-5">{body}</div>
                <div className="mt-1 text-[11px] opacity-70">
                  {alert.source_type === 'purchase_invoice' ? t('فاتورة مشتريات', 'Purchase invoice') : t('سند صرف', 'Expense voucher')} • {formatDate(alert.created_at, language)}
                </div>
              </div>
              {isOwner && (
                <div className="flex gap-2">
                  <button type="button" disabled={busyId === alert.id} onClick={() => close(alert, 'reviewed')}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-emerald-700 shadow-sm hover:bg-emerald-50 disabled:opacity-50">
                    {busyId === alert.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCheck className="h-3.5 w-3.5" />}
                    {t('تمت المراجعة', 'Reviewed')}
                  </button>
                  <button type="button" disabled={busyId === alert.id} onClick={() => close(alert, 'dismissed')}
                    className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-slate-600 shadow-sm hover:bg-slate-50 disabled:opacity-50">
                    <X className="h-3.5 w-3.5" />
                    {t('تجاهل', 'Dismiss')}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
