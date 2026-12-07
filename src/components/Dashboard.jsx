import React, { useEffect, useState, useCallback } from 'react';
import {
  BarChart3,
  BookOpen,
  Building,
  ChevronDown,
  GitBranch,
  Landmark,
  FileText,
  LayoutDashboard,
  Package,
  Plus,
  Receipt,
  Settings,
  ShoppingCart,
  FileSpreadsheet,
  LogOut,
  Loader2,
  Wallet,
  CalendarDays,
  Crown,
  MessageCircle,
  X
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import BranchesManager from './BranchesManager';
import PosTerminal from './PosTerminal';
import JournalEntries from './JournalEntries';
import FinancialReports from './FinancialReports';
import ExpensesAndTransfers from './ExpensesAndTransfers';
import AccountStatement from './AccountStatement';
import InvoiceHistory from './InvoiceHistory';
import ItemsManager from './ItemsManager';
import OrganizationSettings from './OrganizationSettings';
import { printReport } from './printReport';
import './Dashboard.css';

const ACCOUNT_TYPE_LABELS = {
  asset: { label: 'أصول', color: 'bg-blue-100 text-blue-700' },
  liability: { label: 'خصوم', color: 'bg-amber-100 text-amber-700' },
  equity: { label: 'حقوق ملكية', color: 'bg-purple-100 text-purple-700' },
  revenue: { label: 'إيرادات', color: 'bg-emerald-100 text-emerald-700' },
  expense: { label: 'مصروفات', color: 'bg-rose-100 text-rose-700' },
};

const NAV_GROUPS = [
  {
    id: 'dashboard',
    title: 'لوحة التحكم',
    icon: LayoutDashboard,
    items: [
      { id: 'reports', label: 'التقارير والأرصدة', tab: 'reports', icon: BarChart3 },
      {
        id: 'trialBalance',
        label: 'ميزان المراجعة',
        tab: 'reports',
        icon: FileSpreadsheet,
        target: 'trial-balance'
      }
    ]
  },
  {
    id: 'sales',
    title: 'المبيعات ونقاط البيع',
    icon: ShoppingCart,
    items: [
      { id: 'pos', label: 'نقاط البيع (POS)', tab: 'pos', icon: Receipt },
      { id: 'invoices', label: 'سجل الفواتير الصادرة', tab: 'invoices', icon: FileText },
      { id: 'items', label: 'المنتجات والخدمات', tab: 'items', icon: Package }
    ]
  },
  {
    id: 'finance',
    title: 'المالية والصناديق',
    icon: Wallet,
    items: [
      { id: 'expenses', label: 'المصروفات والتحويلات', tab: 'expenses', icon: Receipt },
      {
        id: 'cashBalances',
        label: 'أرصدة الصناديق والبنوك',
        tab: 'reports',
        icon: Landmark,
        target: 'cash-balances'
      }
    ]
  },
  {
    id: 'accounting',
    title: 'الحسابات العامة',
    icon: BookOpen,
    items: [
      { id: 'journal', label: 'القيود اليومية', tab: 'journal', icon: FileText },
      { id: 'statement', label: 'كشف حساب / الأستاذ العام', tab: 'statement', icon: FileSpreadsheet },
      { id: 'accounts', label: 'دليل الحسابات الشجري', tab: 'accounts', icon: BookOpen },
      { id: 'settings', label: 'إعدادات المنشأة والضريبة', tab: 'settings', icon: Settings }
    ]
  },
  {
    id: 'organization',
    title: 'الهيكل التنظيمي',
    icon: Building,
    items: [
      { id: 'branches', label: 'الفروع والصناديق المستقلة', tab: 'branches', icon: GitBranch }
    ]
  }
];

const SUBSCRIPTION_CONTACTS = [
  { label: 'واتساب السعودية', phone: '+966566796632' },
  { label: 'واتساب مصر', phone: '+201097725946' }
];

function SubscriptionPlans({ org, expired, onClose, onSignOut }) {
  const plans = [
    { id: 'monthly', name: 'الباقة الشهرية', duration: 'تجديد شهري' },
    { id: 'annual', name: 'الباقة السنوية', duration: 'تجديد سنوي' }
  ];

  return (
    <div className={`subscription-overlay${expired ? ' is-expired' : ''}`}>
      <section
        className="subscription-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subscription-title"
      >
        {!expired && (
          <button
            type="button"
            className="subscription-close"
            onClick={onClose}
            aria-label="إغلاق"
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="subscription-heading">
          <div className="subscription-icon">
            {expired ? <CalendarDays className="h-6 w-6" /> : <Crown className="h-6 w-6" />}
          </div>
          <h1 id="subscription-title">
            {expired ? 'انتهت فترتك التجريبية (15 يوماً)' : 'ترقية اشتراك المنشأة'}
          </h1>
          <p>
            {expired
              ? `انتهت الفترة التجريبية لمنشأة ${org.name}. اختر إحدى الباقات للتواصل مع فريق التفعيل.`
              : `اختر الباقة المناسبة لمنشأة ${org.name} وتواصل معنا لإتمام التفعيل.`}
          </p>
        </div>

        <div className="subscription-plan-grid">
          {plans.map((plan) => (
            <article className="subscription-plan-card" key={plan.id}>
              <span className="subscription-plan-duration">{plan.duration}</span>
              <h2>{plan.name}</h2>
              <div className="subscription-plan-price">تواصل معنا لمعرفة السعر</div>
              <p>يتم تأكيد تفاصيل الاشتراك والتفعيل مباشرة مع فريقنا.</p>
              <div className="subscription-contact-list">
                {SUBSCRIPTION_CONTACTS.map((contact) => {
                  const phone = contact.phone.replace(/\D/g, '');
                  const message = encodeURIComponent(
                    `السلام عليكم، أرغب بتفعيل ${plan.name} لمنشأة ${org.name}.`
                  );
                  return (
                    <a
                      key={contact.phone}
                      href={`https://wa.me/${phone}?text=${message}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="subscription-whatsapp-link"
                    >
                      <MessageCircle className="h-4 w-4" />
                      {contact.label}
                    </a>
                  );
                })}
              </div>
            </article>
          ))}
        </div>

        {expired && (
          <button type="button" className="subscription-signout" onClick={onSignOut}>
            <LogOut className="h-4 w-4" />
            تسجيل الخروج
          </button>
        )}
      </section>
    </div>
  );
}

export default function Dashboard({ workspace, onSignOut }) {
  const { orgUser } = workspace;
  const [org, setOrg] = useState(workspace.org);
  const [activeBranch, setActiveBranch] = useState(workspace.branch);
  const [branches, setBranches] = useState([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchesError, setBranchesError] = useState('');
  const [activeTab, setActiveTab] = useState('reports');
  const [activeNavItem, setActiveNavItem] = useState('reports');
  const [openSidebarGroup, setOpenSidebarGroup] = useState('dashboard');
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [showSubscriptionPlans, setShowSubscriptionPlans] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [accountsError, setAccountsError] = useState('');

  const loadAccounts = useCallback(async () => {
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .eq('org_id', org.id)
      .order('code', { ascending: true });

    if (error) throw error;
    return data || [];
  }, [org.id]);

  const loadBranches = useCallback(async () => {
    const { data, error } = await supabase
      .from('branches')
      .select('*')
      .eq('org_id', org.id)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return data || [];
  }, [org.id]);

  useEffect(() => {
    let active = true;
    loadAccounts()
      .then((data) => {
        if (active) setAccounts(data);
      })
      .catch((error) => {
        if (active) setAccountsError(error.message || 'تعذر تحميل دليل الحسابات.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadAccounts]);

  useEffect(() => {
    let active = true;
    loadBranches()
      .then((availableBranches) => {
        if (!active) return;
        setBranches(availableBranches);
        setBranchesError('');
        setActiveBranch((current) =>
          availableBranches.find((branch) => branch.id === current?.id) ||
          availableBranches.find((branch) => branch.id === workspace.branch.id) ||
          availableBranches[0] ||
          current
        );
      })
      .catch((error) => {
        if (active) setBranchesError(error.message || 'تعذر تحميل الفروع.');
      })
      .finally(() => {
        if (active) setBranchesLoading(false);
      });

    return () => {
      active = false;
    };
  }, [loadBranches, workspace.branch.id]);

  const refreshAccounts = async () => {
    setLoading(true);
    setAccountsError('');
    try {
      setAccounts(await loadAccounts());
    } catch (error) {
      setAccountsError(error.message || 'تعذر تحميل دليل الحسابات.');
    } finally {
      setLoading(false);
    }
  };

  const refreshBranches = async () => {
    setBranchesLoading(true);
    setBranchesError('');
    try {
      const availableBranches = await loadBranches();
      setBranches(availableBranches);
      setActiveBranch((current) =>
        availableBranches.find((branch) => branch.id === current?.id) ||
        availableBranches.find((branch) => branch.id === workspace.branch.id) ||
        availableBranches[0] ||
        current
      );
    } catch (error) {
      setBranchesError(error.message || 'تعذر تحميل الفروع.');
    } finally {
      setBranchesLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const navigate = (item) => {
    setActiveNavItem(item.id);
    setActiveTab(item.tab);
    setQuickMenuOpen(false);

    if (item.group) setOpenSidebarGroup(item.group);
    if (item.target) {
      window.setTimeout(() => {
        document.getElementById(item.target)?.scrollIntoView({
          behavior: 'smooth',
          block: 'start'
        });
      }, 0);
    }
  };

  const quickActions = [
    { label: 'فاتورة مبيعات (POS)', tab: 'pos', icon: ShoppingCart },
    { label: 'سند صرف / مصروف', tab: 'expenses', icon: Receipt },
    { label: 'قيد يومي', tab: 'journal', icon: FileText }
  ];
  const hasValidVat = /^\d{15}$/.test(String(org.vat_number || ''));
  const subscriptionExempt =
    org.is_unlimited === true ||
    org.subscription_plan === 'active' ||
    org.subscription_plan === 'enterprise';
  const trialEndsAt = Date.parse(org.trial_ends_at);
  const hasTrialEndDate = Number.isFinite(trialEndsAt);
  const trialExpired =
    !subscriptionExempt && hasTrialEndDate && trialEndsAt < clock.getTime();
  const trialDaysRemaining =
    !subscriptionExempt && hasTrialEndDate && !trialExpired
      ? Math.max(1, Math.ceil((trialEndsAt - clock.getTime()) / (24 * 60 * 60 * 1000)))
      : null;
  const formattedClock = new Intl.DateTimeFormat('ar-SA', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Riyadh'
  }).format(clock);

  if (trialExpired) {
    return (
      <div dir="rtl" className="subscription-gate font-sans">
        <SubscriptionPlans org={org} expired onSignOut={onSignOut} />
      </div>
    );
  }

  return (
    <div dir="rtl" className="dashboard-shell font-sans">
      <aside className="dashboard-sidebar">
        <div>
          <div className="dashboard-brand">
            <div className="dashboard-brand-logo">
              <img src="/logo.png" alt="شعار نظام نمط" />
            </div>
            <div>
              <div className="font-bold text-base">نظام نمط السحابي</div>
              <div className="text-xs text-slate-400">Namat ERP</div>
            </div>
          </div>

          <nav className="dashboard-nav" aria-label="القائمة الرئيسية">
            {NAV_GROUPS.map((group) => {
              const GroupIcon = group.icon;
              const isOpen = openSidebarGroup === group.id;
              return (
                <section key={group.id} className="dashboard-nav-group">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenSidebarGroup(isOpen ? '' : group.id)}
                    className="dashboard-nav-group-toggle"
                  >
                    <span className="flex items-center gap-3">
                      <GroupIcon className="h-4 w-4 text-[#C59B27]" />
                      <span>{group.title}</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="dashboard-nav-items">
                      {group.items.map((item) => {
                        const ItemIcon = item.icon;
                        const isActive = activeNavItem === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigate({ ...item, group: group.id })}
                            aria-current={isActive ? 'page' : undefined}
                            className={`dashboard-nav-item${isActive ? ' is-active' : ''}`}
                          >
                            <ItemIcon className="h-4 w-4 shrink-0" />
                            <span>{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </nav>
        </div>

        <button type="button" onClick={onSignOut} className="dashboard-signout">
          <LogOut className="h-4 w-4" />
          <span>تسجيل الخروج</span>
        </button>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="dashboard-topbar-org">
            <div className="text-xs text-white/65">المنشأة</div>
            <h1>{org.name}</h1>
            <div className="text-xs text-white/75">مرحباً، {orgUser.full_name}</div>
          </div>

          <div className="dashboard-topbar-controls">
            <label className="dashboard-branch-picker">
              <GitBranch className="h-4 w-4 text-[#C59B27]" />
              <span className="dashboard-branch-label">الفرع النشط</span>
              <span className="sr-only">اختيار الفرع النشط</span>
              <select
                value={activeBranch?.id || ''}
                disabled={branchesLoading || branches.length === 0}
                onChange={(event) => {
                  const selectedBranch = branches.find((branch) => branch.id === event.target.value);
                  if (selectedBranch) setActiveBranch(selectedBranch);
                }}
              >
                {branches.length === 0 && (
                  <option value="">{activeBranch?.name || 'لا توجد فروع'}</option>
                )}
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.city})
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-white/65" />
            </label>

            <div className="dashboard-clock" aria-label="التاريخ والوقت الحالي">
              <span>{formattedClock}</span>
            </div>

            <div className="dashboard-quick-actions">
              <button
                type="button"
                aria-expanded={quickMenuOpen}
                onClick={() => setQuickMenuOpen((open) => !open)}
                className="dashboard-quick-trigger"
              >
                <Plus className="h-5 w-5" />
                <span>إضافة سريعة</span>
              </button>
              {quickMenuOpen && (
                <div className="dashboard-quick-menu">
                  {quickActions.map((action) => {
                    const ActionIcon = action.icon;
                    return (
                      <button
                        key={action.tab}
                        type="button"
                        onClick={() => {
                          const item = { id: action.tab, tab: action.tab };
                          navigate(item);
                          const group = NAV_GROUPS.find((navGroup) =>
                            navGroup.items.some((navItem) => navItem.tab === action.tab)
                          );
                          if (group) setOpenSidebarGroup(group.id);
                        }}
                      >
                        <ActionIcon className="h-4 w-4 text-[#15803D]" />
                        {action.label}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          {branchesError && (
            <div role="alert" className="dashboard-header-error">{branchesError}</div>
          )}
        </header>

        <div className="dashboard-content">
          {trialDaysRemaining !== null && (
            <div className="trial-subscription-banner" role="status">
              <div className="trial-subscription-copy">
                <CalendarDays className="h-5 w-5 shrink-0" />
                <span>
                  أنت في الفترة التجريبية المجانية — متبقي {trialDaysRemaining} يوم
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowSubscriptionPlans(true)}
                className="trial-upgrade-button"
              >
                <Crown className="h-4 w-4" />
                ترقية الاشتراك
              </button>
            </div>
          )}

          {activeTab === 'reports' && !hasValidVat && (
            <div role="alert" className="dashboard-vat-alert">
              <div>
                <strong>الرقم الضريبي غير مكتمل</strong>
                <p>أضف الرقم الضريبي المكوّن من 15 رقماً لاكتمال بيانات الفواتير ورمز ZATCA.</p>
              </div>
              <button
                type="button"
                onClick={() => navigate({
                  id: 'settings',
                  tab: 'settings',
                  group: 'accounting'
                })}
              >
                إكمال بيانات الرقم الضريبي
              </button>
            </div>
          )}

        {/* تبويب التقارير والأرصدة */}
        {activeTab === 'reports' && (
          <FinancialReports org={org} onPrintReport={printReport} />
        )}

        {activeTab === 'invoices' && <InvoiceHistory org={org} />}
        {activeTab === 'items' && <ItemsManager orgId={org.id} />}

        {activeTab === 'settings' && (
          <OrganizationSettings org={org} onOrganizationUpdated={setOrg} />
        )}

        {/* تبويب كشف حساب (الأستاذ العام) */}
        {activeTab === 'statement' && (
          <AccountStatement org={org} onPrintReport={printReport} />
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
                      const depth = acc.code.length > 4 ? 2 : acc.code.length > 1 ? 1 : 0;
                      return (
                        <tr
                          key={acc.id}
                          className={isMainCategory ? 'bg-slate-50/70 font-bold' : 'hover:bg-slate-50/50'}
                        >
                            <td className="py-3 px-6 font-mono text-[#0B2545]">{acc.code}</td>
                            <td
                              className="py-3 px-6 text-slate-800"
                              style={{ paddingRight: `${1.5 + depth * 1.15}rem` }}
                            >
                              {acc.name_ar}
                            </td>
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
            onAccountCreated={async () => {
              await Promise.all([refreshAccounts(), refreshBranches()]);
            }}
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
          <JournalEntries org={org} onPrintReport={printReport} />
        )}
        {accountsError && activeTab === 'accounts' && (
          <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            {accountsError}
          </div>
        )}
        {loading && activeTab === 'accounts' && (
          <div className="mt-4 flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#15803D]" />
            جاري تحميل شجرة الحسابات...
          </div>
        )}
        </div>
      </main>
      {showSubscriptionPlans && (
        <SubscriptionPlans
          org={org}
          onClose={() => setShowSubscriptionPlans(false)}
        />
      )}
    </div>
  );
}