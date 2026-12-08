import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';
import { describeAlert } from '../services/anomalyDetection';
import { SEVERITY_STYLES } from './anomalyStyles';

export default function AnomalyWarnings({ alerts, unavailable = [], money, confirming = false }) {
  const { t } = useLanguage();
  if (!alerts.length && !unavailable.length) return null;

  return (
    <div className="space-y-2" role="alert" aria-live="polite">
      {alerts.map((alert, index) => {
        const style = SEVERITY_STYLES[alert.severity] || SEVERITY_STYLES.warning;
        const Icon = style.icon;
        const { title, body } = describeAlert(alert, t, money);
        return (
          <div key={`${alert.type}-${index}`} className={`flex items-start gap-3 rounded-xl border p-3.5 ${style.box}`}>
            <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${style.iconClass}`} />
            <div className="text-sm">
              <div className="font-bold">{title}</div>
              <div className="mt-0.5 text-xs leading-5">{body}</div>
            </div>
          </div>
        );
      })}
      {alerts.length > 0 && confirming && (
        <p className="text-xs font-bold text-slate-700">
          {t('راجع التحذيرات أعلاه. اضغط زر الحفظ مرة أخرى للمتابعة رغم التحذيرات، وسيُسجَّل التنبيه لمراجعة المالك.',
            'Review the warnings above. Press save again to continue despite them; the alert will be recorded for the owner to review.')}
        </p>
      )}
      {unavailable.length > 0 && (
        <p className="text-xs text-slate-500">
          {t('تعذّر إجراء بعض الفحوصات الذكية (تأكد من تشغيل آخر ترحيل لقاعدة البيانات).', 'Some smart checks could not run (make sure the latest database migration has been applied).')}
        </p>
      )}
    </div>
  );
}
