import React from 'react';

export default function ReportPrintHeader({ org, title, period, branch, detail }) {
  return (
    <header className="report-print-header">
      <div className="report-print-brand">
        <img src={org.logo_url || '/logo.png'} alt="شعار المنشأة" />
        <div>
          <h1>{org.name || 'المنشأة'}</h1>
          <p>الرقم الضريبي: {org.vat_number || 'غير مسجل'}</p>
        </div>
      </div>
      <div className="report-print-meta">
        <h2>{title}</h2>
        <p>الفرع: {branch || 'جميع الفروع'}</p>
        <p>الفترة: {period}</p>
        {detail && <p>{detail}</p>}
      </div>
    </header>
  );
}
