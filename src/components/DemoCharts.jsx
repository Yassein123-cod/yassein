import React, { useState } from 'react';
import { useLanguage } from '../i18n/LanguageContext';

const SERIES = [
  { key: 'revenue', color: '#16a36a', label: ['الإيرادات', 'Revenue'] },
  { key: 'expenses', color: '#f59e5b', label: ['المصروفات', 'Expenses'] },
  { key: 'profit', color: '#526fd3', label: ['صافي الربح', 'Net profit'] }
];
const PAYMENT_COLORS = ['#16a36a', '#526fd3', '#e7aa3c'];

export function DemoTrendChart({ months, money }) {
  const { language, t } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(null);
  const maximum = Math.max(...months.map((month) => month.revenue)) * 1.15;
  const x = (index) => 38 + index * 100;
  const y = (value) => 170 - (value / maximum) * 145;
  const monthLabel = (date) => new Intl.DateTimeFormat(language === 'ar' ? 'ar-SA' : 'en-US', {
    month: 'short', year: '2-digit', calendar: 'gregory', numberingSystem: 'latn'
  }).format(date);
  const points = (key) => months.map((month, index) => `${x(index)},${y(month[key])}`).join(' ');
  const active = activeIndex === null ? null : months[activeIndex];

  return (
    <section className="demo-card demo-chart-card" aria-labelledby="demo-trend-title">
      <div className="demo-chart-heading">
        <div><h2 id="demo-trend-title">{t('تطور الإيرادات والمصروفات وصافي الربح', 'Revenue, expenses and net profit trend')}</h2><p>{t('آخر 6 أشهر • بيانات افتراضية', 'Last 6 months • sample data')}</p></div>
      </div>
      <div className="demo-chart-legend">
        {SERIES.map((series) => <span key={series.key}><i style={{ backgroundColor: series.color }} />{t(...series.label)}</span>)}
      </div>
      <div className="demo-trend-wrap">
        <svg className="demo-trend-svg" viewBox="0 0 576 205" role="group" aria-label={t('اتجاه الأداء المالي خلال ستة أشهر', 'Six-month financial performance trend')} dir="ltr">
          {[0, 0.25, 0.5, 0.75, 1].map((step) => <line key={step} x1="25" x2="550" y1={170 - step * 145} y2={170 - step * 145} stroke="#e8eef4" strokeDasharray="4 5" />)}
          <polygon points={`38,170 ${points('revenue')} 538,170`} fill="#16a36a" opacity="0.09" />
          {SERIES.map((series) => <polyline key={series.key} points={points(series.key)} fill="none" stroke={series.color} strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />)}
          {months.map((month, index) => (
            <g key={month.date.toISOString()} role="button" tabIndex="0"
              aria-label={`${monthLabel(month.date)}: ${SERIES.map((series) => `${t(...series.label)} ${money(month[series.key])}`).join(', ')}`}
              onMouseEnter={() => setActiveIndex(index)} onMouseLeave={() => setActiveIndex(null)}
              onFocus={() => setActiveIndex(index)} onBlur={() => setActiveIndex(null)}
              onClick={() => setActiveIndex(index)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setActiveIndex(index); } }}>
              <rect x={x(index) - 30} y="14" width="60" height="160" fill="transparent" />
              {SERIES.map((series) => <circle key={series.key} cx={x(index)} cy={y(month[series.key])} r={activeIndex === index ? 5 : 3.5} fill={series.color} stroke="#fff" strokeWidth="2" />)}
              <text x={x(index)} y="196" textAnchor="middle" fill="#64748b" fontSize="11">{monthLabel(month.date)}</text>
            </g>
          ))}
        </svg>
        {active && <div className="demo-chart-tooltip" role="status">
          <strong>{monthLabel(active.date)}</strong>
          {SERIES.map((series) => <span key={series.key}><i style={{ backgroundColor: series.color }} />{t(...series.label)}: {money(active[series.key])}</span>)}
        </div>}
      </div>
      <p className="demo-chart-hint">{t('مرّر المؤشر أو استخدم لوحة المفاتيح لاستعراض كل شهر.', 'Hover or use the keyboard to explore each month.')}</p>
    </section>
  );
}

export function DemoPaymentChart({ payments, taxRate, money }) {
  const { t } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(null);
  const total = payments.reduce((sum, payment) => sum + payment.value, 0);
  const circumference = 2 * Math.PI * 45;
  const arcs = payments.map((payment, index) => {
    const fraction = payment.value / total;
    const previousValue = payments.slice(0, index).reduce((sum, item) => sum + item.value, 0);
    return { ...payment, color: PAYMENT_COLORS[index], fraction, offset: previousValue / total * circumference };
  });
  const active = activeIndex === null ? null : arcs[activeIndex];
  return (
    <section className="demo-card demo-chart-card" aria-labelledby="demo-payments-title">
      <div className="demo-chart-heading"><div><h2 id="demo-payments-title">{t('توزيع المبيعات حسب طرق الدفع', 'Sales by payment method')}</h2><p>{t('المبيعات شاملة الضريبة', 'Sales including VAT')}</p></div></div>
      <div className="demo-donut-layout">
        <div className="demo-donut-visual">
          <svg viewBox="0 0 120 120" role="img" aria-label={t('توزيع طرق الدفع', 'Payment method distribution')}>
            <circle cx="60" cy="60" r="45" fill="none" stroke="#edf2f7" strokeWidth="13" />
            {arcs.map((arc, index) => <circle key={arc.id} cx="60" cy="60" r="45" fill="none" stroke={arc.color} strokeWidth={activeIndex === index ? 16 : 13}
              strokeDasharray={`${circumference * arc.fraction} ${circumference}`} strokeDashoffset={-arc.offset} transform="rotate(-90 60 60)"
              onMouseEnter={() => setActiveIndex(index)} onMouseLeave={() => setActiveIndex(null)} onClick={() => setActiveIndex(index)} />)}
            <text x="60" y="58" textAnchor="middle" className="demo-donut-number">{active ? `${(active.fraction * 100).toFixed(1)}%` : '100%'}</text>
            <text x="60" y="73" textAnchor="middle" className="demo-donut-caption">{active ? t('من المبيعات', 'of sales') : t('الإجمالي', 'Total')}</text>
          </svg>
        </div>
        <div className="demo-payment-list">
          {arcs.map((arc, index) => <button key={arc.id} type="button" className={activeIndex === index ? 'is-active' : ''}
            onMouseEnter={() => setActiveIndex(index)} onMouseLeave={() => setActiveIndex(null)}
            onFocus={() => setActiveIndex(index)} onBlur={() => setActiveIndex(null)}
            onClick={() => setActiveIndex(index)}>
            <span><i style={{ backgroundColor: arc.color }} />{t(...arc.name)}</span><strong>{(arc.fraction * 100).toFixed(1)}%</strong>
          </button>)}
          <div className="demo-payment-detail" aria-live="polite">{active ? `${t(...active.name)}: ${money(active.value * (1 + taxRate))}` : t('اختر طريقة دفع لعرض قيمتها.', 'Select a payment method to see its value.')}</div>
        </div>
      </div>
    </section>
  );
}
