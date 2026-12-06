import React, { useEffect, useState, useCallback } from 'react';
import {
  BookOpen,
  GitBranch,
  ShoppingCart,
  FileText,
  BarChart3,
  Receipt,
  FileSpreadsheet,
  LogOut,
  Loader2
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import BranchesManager from './BranchesManager';
import PosTerminal from './PosTerminal';
import JournalEntries from './JournalEntries';
import FinancialReports from './FinancialReports';
import ExpensesAndTransfers from './ExpensesAndTransfers';
import AccountStatement from './AccountStatement';

const ACCOUNT_TYPE_LABELS = {
  asset: { label: 'أصول', color: 'bg-blue-100 text-blue-700' },
  liability: { label: 'خصوم', color: 'bg-amber-100 text-amber-700' },
  equity: { label: 'حقوق ملكية', color: 'bg-purple-100 text-purple-700' },
  revenue: { label: 'إيرادات', color: 'bg-emerald-100 text-emerald-700' },
  expense: { label: 'مصروفات', color: 'bg-rose-100 text-rose-700' },
};

export default function Dashboard({ workspace, onReset }) {
  const { org, orgUser } = workspace;
  const [activeBranch, setActiveBranch] = useState(workspace.branch);
  const [activeTab, setActiveTab] = useState('reports');
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);

  const fetchAccounts = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .eq('org_id', org.id)
      .order('code', { ascending: true });

    if (!error && data) {
      setAccounts(data);
    }
    setLoading(false);
  }, [org.id]);

  useEffect(() => {
    fetchAccounts();
  }, [fetchAccounts]);

  return (
    <div dir="rtl" className="min-h-screen bg-slate-50 flex font-sans">
      {/* القائمة الجانبية */}
      <aside className="w-64 bg-slate-900 text-white flex flex-col justify-between p-5 shrink-0">
        <div>
          <div className="flex items-center gap-2.5 pb-6 border-b border-slate-800">
            <div className="w-10 h-10 bg-white p-1.5 rounded-xl shadow-sm ring-1 ring-white/20 flex items-center justify-center shrink-0">
              <img src="/logo.png" alt="شعار نظام نمط" className="w-full h-full object-contain" />
            </div>
            <div>
              <div className="font-bold text-base">نظام نمط السحابي</div>
              <div className="text-xs text-slate-400">Namat ERP</div>
            </div>
          </div>

          <nav className="mt-6 space-y-1.5">
            <button
              onClick={() => setActiveTab('reports')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'reports'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <BarChart3 className="w-4 h-4" />
              <span>التقارير والأرصدة</span>
            </button>

            <button
              onClick={() => setActiveTab('pos')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'pos'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <ShoppingCart className="w-4 h-4" />
              <span>نقاط البيع (POS)</span>
            </button>

            <button
              onClick={() => setActiveTab('expenses')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'expenses'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Receipt className="w-4 h-4" />
              <span>المصروفات والتحويلات</span>
            </button>

            <button
              onClick={() => setActiveTab('statement')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'statement'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>كشف حساب (الأستاذ العام)</span>
            </button>

            <button
              onClick={() => setActiveTab('journal')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'journal'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>القيود اليومية</span>
            </button>

            <button
              onClick={() => setActiveTab('branches')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'branches'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <GitBranch className="w-4 h-4" />
              <span>الفروع والصناديق</span>
            </button>

            <button
              onClick={() => setActiveTab('accounts')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                activeTab === 'accounts'
                  ? 'bg-indigo-600 text-white'
                  : 'text-slate-300 hover:bg-slate-800'
              }`}
            >
              <BookOpen className="w-4 h-4" />
              <span>دليل الحسابات</span>
            </button>
          </nav>
        </div>

        <button
          onClick={onReset}
          className="flex items-center gap-2 text-xs text-slate-400 hover:text-white pt-4 border-t border-slate-800 transition cursor-pointer"
        >
          <LogOut className="w-4 h-4" />
          <span>تأسيس منشأة جديدة</span>
        </button>
      </aside>

      {/* المحتوى الرئيسي */}
      <main className="flex-1 p-8 overflow-y-auto">
        {/* الشريط العلوي */}
        <header className="bg-white rounded-2xl p-5 shadow-sm border border-slate-200/80 mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">{org.name}</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              مرحباً بك، <span className="font-semibold text-slate-700">{orgUser.full_name}</span> • الفرع النشط:{' '}
              <span className="text-indigo-600 font-semibold">
                {activeBranch.name} ({activeBranch.city})
              </span>
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="px-3 py-1.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-xl text-xs font-semibold">
              باقة تجريبية نشطة
            </span>
          </div>
        </header>

        {/* تبويب التقارير والأرصدة */}
        {activeTab === 'reports' && (
          <FinancialReports org={org} />
        )}

        {/* تبويب كشف حساب (الأستاذ العام) */}
        {activeTab === 'statement' && (
          <AccountStatement org={org} />
        )}

        {/* تبويب دليل الحسابات */}
        {activeTab === 'accounts' && (
          <div className="bg-white rounded-2xl shadow-sm border border-slate-200/80 overflow-hidden">
            <div className="p-6 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-slate-800">شجرة الحسابات المولّدة تلقائياً</h2>
                <p className="text-xs text-slate-500 mt-0.5">تم تجهيز هذا الدليل آلياً بناءً على طبيعة نشاط منشأتك</p>
              </div>
              <span className="text-xs font-bold bg-indigo-50 text-indigo-700 px-3 py-1.5 rounded-lg">
                إجمالي الحسابات: {accounts.length}
              </span>
            </div>

            {loading ? (
              <div className="p-12 flex items-center justify-center text-slate-500 gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                <span>جاري تحميل دليل الحسابات من السحابة...</span>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-right text-sm">
                  <thead className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200">
                    <tr>
                      <th className="py-3.5 px-6">رمز الحساب</th>
                      <th className="py-3.5 px-6">اسم الحساب</th>
                      <th className="py-3.5 px-6">التصنيف</th>
                      <th className="py-3.5 px-6">النوع</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {accounts.map((acc) => {
                      const typeInfo = ACCOUNT_TYPE_LABELS[acc.account_type] || {
                        label: acc.account_type,
                        color: 'bg-slate-100 text-slate-700'
                      };
                      const isMainCategory = acc.code.length === 1;
                      return (
                        <tr
                          key={acc.id}
                          className={isMainCategory ? 'bg-slate-50/70 font-bold' : 'hover:bg-slate-50/50'}
                        >
                          <td className="py-3 px-6 font-mono text-indigo-700">{acc.code}</td>
                          <td className="py-3 px-6 text-slate-800">{acc.name_ar}</td>
                          <td className="py-3 px-6">
                            <span className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${typeInfo.color}`}>
                              {typeInfo.label}
                            </span>
                          </td>
                          <td className="py-3 px-6 text-xs text-slate-500">
                            {isMainCategory ? 'حساب رئيسي' : 'حساب فرعي'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* تبويب الفروع والصناديق */}
        {activeTab === 'branches' && (
          <BranchesManager
            org={org}
            activeBranch={activeBranch}
            onSelectBranch={(br) => setActiveBranch(br)}
            onAccountCreated={fetchAccounts}
          />
        )}

        {/* تبويب نقاط البيع (POS) */}
        {activeTab === 'pos' && (
          <PosTerminal
            org={org}
            activeBranch={activeBranch}
          />
        )}

        {/* تبويب المصروفات والتحويلات */}
        {activeTab === 'expenses' && (
          <ExpensesAndTransfers
            org={org}
            activeBranch={activeBranch}
          />
        )}

        {/* تبويب القيود اليومية */}
        {activeTab === 'journal' && (
          <JournalEntries org={org} />
        )}
      </main>
    </div>
  );
}