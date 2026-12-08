import React, { useState, useEffect, useMemo } from 'react';
import { supabase } from '../lib/supabase';

export default function ExecutiveDashboard({ orgId, userRole, currency = 'SAR' }) {
  const [period, setPeriod] = useState('month'); // month | quarter | year
  const [branchesData, setBranchesData] = useState([]);
  const [alerts, setAlerts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [reviewingId, setReviewingId] = useState(null);
  const [reviewNote, setReviewNote] = useState('');

  const dateRange = useMemo(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const to = now.toISOString().slice(0, 10);
    let fromDate;

    if (period === 'month') {
      fromDate = new Date(y, m, 1);
    } else if (period === 'quarter') {
      const qStartMonth = Math.floor(m / 3) * 3;
      fromDate = new Date(y, qStartMonth, 1);
    } else {
      fromDate = new Date(y, 0, 1);
    }
    const from = new Date(fromDate.getTime() - fromDate.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 10);
    return { from, to };
  }, [period]);

  const fetchExecutiveData = async () => {
    if (!orgId) return;
    setLoading(true);
    setError('');
    try {
      const [summaryRes, alertsRes] = await Promise.all([
        supabase.rpc('get_executive_branch_summary', {
          p_org_id: orgId,
          p_from: dateRange.from,
          p_to: dateRange.to,
        }),
        supabase
          .from('anomaly_alerts')
          .select('id, branch_id, source_type, alert_type, severity, details, status, created_at')
          .eq('org_id', orgId)
          .eq('status', 'open')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (summaryRes.error) throw summaryRes.error;
      if (alertsRes.error) throw alertsRes.error;

      setBranchesData(summaryRes.data || []);
      setAlerts(alertsRes.data || []);
    } catch (err) {
      setError(err.message || 'حدث خطأ أثناء تحميل بيانات لوحة المالك');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExecutiveData();
  }, [orgId, dateRange.from, dateRange.to]);

  const totals = useMemo(() => {
    const revenue = branchesData.reduce((acc, b) => acc + Number(b.revenue || 0), 0);
    const expenses = branchesData.reduce((acc, b) => acc + Number(b.expenses || 0), 0);
    const netProfit = branchesData.reduce((acc, b) => acc + Number(b.net_profit || 0), 0);
    const cashBalance = branchesData.reduce((acc, b) => acc + Number(b.cash_balance || 0), 0);
    const margin = revenue > 0 ? ((netProfit / revenue) * 100).toFixed(1) : '0.0';
    return { revenue, expenses, netProfit, cashBalance, margin };
  }, [branchesData]);

  const topProfitBranch = useMemo(() => {
    if (!branchesData.length) return null;
    return [...branchesData].sort((a, b) => Number(b.net_profit) - Number(a.net_profit))[0];
  }, [branchesData]);

  const topExpenseBranch = useMemo(() => {
    if (!branchesData.length) return null;
    return [...branchesData].sort((a, b) => Number(b.expenses) - Number(a.expenses))[0];
  }, [branchesData]);

  const branchNameMap = useMemo(() => {
    const map = {};
    branchesData.forEach((b) => {
      map[b.branch_id] = b.branch_name;
    });
    return map;
  }, [branchesData]);

  const formatMoney = (val) =>
    `${Number(val || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;

  const handleReviewAlert = async (alertId, status) => {
    try {
      const { error: rpcErr } = await supabase.rpc('review_anomaly_alert', {
        p_alert_id: alertId,
        p_status: status,
        p_note: reviewNote || null,
      });
      if (rpcErr) throw rpcErr;
      setReviewingId(null);
      setReviewNote('');
      setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    } catch (err) {
      alert(err.message || 'تعذر تحديث حالة التنبيه');
    }
  };

  const alertTypeLabel = (type) => {
    const labels = {
      duplicate_invoice: 'فاتورة مورد مكررة',
      amount_spike: 'ارتفاع غير معتاد في المصروف (+25%)',
      total_mismatch: 'فرق حسابي في إجمالي الفاتورة',
      posted_total_mismatch: 'اختلاف مبلغ الترحيل عن الإيصال',
    };
    return labels[type] || type;
  };

  const maxChartVal = useMemo(() => {
    const vals = branchesData.flatMap((b) => [Number(b.revenue || 0), Number(b.expenses || 0)]);
    return Math.max(...vals, 1);
  }, [branchesData]);

  return (
    <div className="p-4 md:p-6 space-y-6" dir="rtl">
      {/* Header & Period Filter */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">لوحة تحكم المالك التنفيذية</h1>
          <p className="text-sm text-slate-500 mt-1">
            مقارنة شاملة لأداء الفروع والسيولة النقدية وتنبيهات الرقابة المالية ({dateRange.from} إلى {dateRange.to})
          </p>
        </div>

        <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-lg self-start">
          {[
            { id: 'month', label: 'الشهر الحالي' },
            { id: 'quarter', label: 'الربع الحالي' },
            { id: 'year', label: 'السنة الحالية' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setPeriod(tab.id)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium transition ${
                period === tab.id
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
          {error}
        </div>
      )}

      {/* Consolidated KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-medium text-slate-500">إجمالي إيرادات الفروع</span>
          <div className="text-xl font-bold text-emerald-700 mt-2">
            {loading ? '...' : formatMoney(totals.revenue)}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">{branchesData.length} فروع نشطة</span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-medium text-slate-500">إجمالي المصروفات التشغيلية</span>
          <div className="text-xl font-bold text-rose-600 mt-2">
            {loading ? '...' : formatMoney(totals.expenses)}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">للفترة المحددة</span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-medium text-slate-500">صافي الربح المجمع</span>
          <div
            className={`text-xl font-bold mt-2 ${
              totals.netProfit >= 0 ? 'text-slate-900' : 'text-rose-700'
            }`}
          >
            {loading ? '...' : formatMoney(totals.netProfit)}
          </div>
          <span className="text-xs font-medium text-emerald-600 mt-1 block">
            هامش الربح الصافي: {totals.margin}%
          </span>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <span className="text-xs font-medium text-slate-500">إجمالي السيولة النقدية والبنكية</span>
          <div className="text-xl font-bold text-blue-700 mt-2">
            {loading ? '...' : formatMoney(totals.cashBalance)}
          </div>
          <span className="text-xs text-slate-400 mt-1 block">رصيد الصناديق والبنوك التراكمي</span>
        </div>
      </div>

      {/* Pure SVG Branch Comparison Chart */}
      {!loading && branchesData.length > 0 && (
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-base font-bold text-slate-800">مقارنة الإيرادات والمصروفات حسب الفرع</h2>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" /> الإيرادات
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-rose-400 inline-block" /> المصروفات
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <svg
              viewBox={`0 0 ${Math.max(branchesData.length * 110, 400)} 220`}
              className="w-full h-56"
              role="img"
              aria-label="رسم بياني لمقارنة أداء الفروع"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((step, idx) => {
                const y = 180 - step * 150;
                return (
                  <line
                    key={idx}
                    x1="20"
                    y1={y}
                    x2={Math.max(branchesData.length * 110, 400) - 20}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="4 4"
                  />
                );
              })}
              {branchesData.map((b, i) => {
                const revH = (Number(b.revenue || 0) / maxChartVal) * 150;
                const expH = (Number(b.expenses || 0) / maxChartVal) * 150;
                const xBase = 40 + i * 105;
                return (
                  <g key={b.branch_id}>
                    <rect
                      x={xBase}
                      y={180 - revH}
                      width="26"
                      height={Math.max(revH, 2)}
                      rx="3"
                      fill="#10b981"
                    />
                    <rect
                      x={xBase + 30}
                      y={180 - expH}
                      width="26"
                      height={Math.max(expH, 2)}
                      rx="3"
                      fill="#fb7185"
                    />
                    <text
                      x={xBase + 28}
                      y="202"
                      textAnchor="middle"
                      fontSize="11"
                      fill="#334155"
                      fontWeight="600"
                    >
                      {b.branch_name.slice(0, 12)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Branches Ranking Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-800">ترتيب الفروع حسب الربحية والأداء</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-right">
            <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
              <tr>
                <th className="py-3 px-4">الفرع</th>
                <th className="py-3 px-4">الإيرادات</th>
                <th className="py-3 px-4">المصروفات</th>
                <th className="py-3 px-4">صافي الربح</th>
                <th className="py-3 px-4">مساهمة الربح</th>
                <th className="py-3 px-4">الرصيد النقدي</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan="6" className="py-8 text-center text-slate-400">
                    جاري تحميل بيانات الفروع...
                  </td>
                </tr>
              ) : branchesData.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-8 text-center text-slate-400">
                    لا توجد فروع مسجلة حالياً
                  </td>
                </tr>
              ) : (
                branchesData.map((b) => {
                  const profitShare =
                    totals.netProfit > 0
                      ? ((Number(b.net_profit || 0) / totals.netProfit) * 100).toFixed(1)
                      : '0.0';
                  const isTopProfit = topProfitBranch?.branch_id === b.branch_id && Number(b.net_profit) > 0;
                  const isTopExpense =
                    topExpenseBranch?.branch_id === b.branch_id &&
                    branchesData.length > 1 &&
                    Number(b.expenses) > 0;

                  return (
                    <tr key={b.branch_id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-semibold text-slate-900">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span>{b.branch_name}</span>
                          {isTopProfit && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-emerald-100 text-emerald-800">
                              الأعلى ربحية
                            </span>
                          )}
                          {isTopExpense && (
                            <span className="px-2 py-0.5 text-xs rounded-full bg-amber-100 text-amber-800">
                              الأعلى مصروفات
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-emerald-700 font-medium">
                        {formatMoney(b.revenue)}
                      </td>
                      <td className="py-3 px-4 text-rose-600">{formatMoney(b.expenses)}</td>
                      <td
                        className={`py-3 px-4 font-bold ${
                          Number(b.net_profit) >= 0 ? 'text-slate-900' : 'text-rose-700'
                        }`}
                      >
                        {formatMoney(b.net_profit)}
                      </td>
                      <td className="py-3 px-4 text-slate-600">{profitShare}%</td>
                      <td className="py-3 px-4 text-blue-700 font-medium">
                        {formatMoney(b.cash_balance)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Anomaly Alerts Center */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
        <div className="p-5 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-800">مركز الرقابة والتنبيهات المالية</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              الفواتير المكررة والانحرافات المالية المكتشفة تلقائياً والتي تتطلب مراجعة المالك
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
            {alerts.length} تنبيه مفتوح
          </span>
        </div>

        <div className="divide-y divide-slate-100">
          {alerts.length === 0 ? (
            <div className="p-6 text-center text-sm text-slate-500">
              لا توجد تنبيهات مالية مفتوحة حالياً — جميع القيود والفواتير سليمة.
            </div>
          ) : (
            alerts.map((al) => (
              <div
                key={al.id}
                className="p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4 hover:bg-slate-50"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-bold ${
                        al.severity === 'critical'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {al.severity === 'critical' ? 'حرج' : 'تحذير'}
                    </span>
                    <span className="font-bold text-slate-800">{alertTypeLabel(al.alert_type)}</span>
                    {al.branch_id && branchNameMap[al.branch_id] && (
                      <span className="text-xs text-slate-500">• {branchNameMap[al.branch_id]}</span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600">
                    {al.details?.message || JSON.stringify(al.details)}
                  </p>
                </div>

                {userRole === 'owner' && (
                  <div className="flex items-center gap-2">
                    {reviewingId === al.id ? (
                      <div className="flex items-center gap-2 flex-wrap">
                        <input
                          type="text"
                          value={reviewNote}
                          onChange={(e) => setReviewNote(e.target.value)}
                          placeholder="ملاحظة المراجعة (اختياري)"
                          className="border border-slate-300 rounded-lg px-2.5 py-1 text-xs"
                        />
                        <button
                          onClick={() => handleReviewAlert(al.id, 'reviewed')}
                          className="px-3 py-1 bg-emerald-600 text-white rounded-lg text-xs font-medium hover:bg-emerald-700"
                        >
                          اعتماد
                        </button>
                        <button
                          onClick={() => handleReviewAlert(al.id, 'dismissed')}
                          className="px-3 py-1 bg-slate-600 text-white rounded-lg text-xs font-medium hover:bg-slate-700"
                        >
                          تجاهل
                        </button>
                        <button
                          onClick={() => {
                            setReviewingId(null);
                            setReviewNote('');
                          }}
                          className="px-2 py-1 text-xs text-slate-500 hover:text-slate-800"
                        >
                          إلغاء
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setReviewingId(al.id)}
                        className="px-3 py-1.5 border border-slate-300 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100"
                      >
                        مراجعة وإغلاق
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}