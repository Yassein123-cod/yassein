import React from 'react';
import { useLanguage } from '../i18n/LanguageContext';

export default function ReportPrintHeader({ org, title, period, branch, detail, brandDetail }) {
  const { language, t } = useLanguage();
  return (
    <header className="report-print-header" dir={language === 'ar' ? 'rtl' : 'ltr'}>
      <div className="report-print-brand">
        <img src={org.logo_url || '/logo.png'} alt={t('شعار المنشأة', 'Organization logo')} />
        <div>
          <h1>{org.name || t('المنشأة', 'Organization')}</h1>
          <p>{t('الرقم الضريبي:', 'VAT number:')} {org.vat_number || t('غير مسجل', 'Not registered')}</p>
          {brandDetail && <p>{brandDetail}</p>}
        </div>
      </div>
      <div className="report-print-meta">
        <h2>{title}</h2>
        <p>{t('الفرع:', 'Branch:')} {branch || t('جميع الفروع', 'All branches')}</p>
        <p>{t('الفترة:', 'Period:')} {period}</p>
        {detail && <p>{detail}</p>}
      </div>
    </header>
  );
}
