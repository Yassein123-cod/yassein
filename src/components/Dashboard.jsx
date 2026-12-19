import React, { useEffect, useState, useCallback, useRef } from 'react';
import {
  BarChart3,
  BookOpen,
  Building,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  X,
  Users,
  Boxes,
  Truck,
  BriefcaseBusiness,
  CalendarCheck2,
  Banknote,
  ShieldCheck
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import BranchesManager from './BranchesManager';
import PosTerminal from './PosTerminal';
import JournalEntries from './JournalEntries';
import FinancialReports from './FinancialReports';
import BranchProfitLoss from './BranchProfitLoss';
import ExpensesAndTransfers from './ExpensesAndTransfers';
import AccountStatement from './AccountStatement';
import InvoiceHistory from './InvoiceHistory';
import ItemsManager from './ItemsManager';
import OrganizationSettings from './OrganizationSettings';
import IndustryPresetWizard from './IndustryPresetWizard';
import NamatAiAssistant from './NamatAiAssistant';
import DataImporter from './DataImporter';
import BusinessPartnersManager from './BusinessPartnersManager';
import PurchasesManager from './PurchasesManager';
import ChartOfAccounts from './ChartOfAccounts';
import EmployeesManager from './EmployeesManager';
import AttendanceManager from './AttendanceManager';
import PayrollManager from './PayrollManager';
import WarehousesManager from './WarehousesManager';
import SuperAdminPanel from './SuperAdminPanel';
import BankReconciliation from './BankReconciliation';
import ExecutiveDashboard from './ExecutiveDashboard';
import { printReport } from './printReport';
import LanguageToggle from './LanguageToggle';
import { useLanguage } from '../i18n/LanguageContext';
import { formatDate, formatDateTime, formatNumber } from '../utils/formatters';
import { getSubscriptionState } from '../utils/subscription';
import './Dashboard.css';

function readStorageFlag(storageName, key) {
  try {
    return window[storageName].getItem(key) === 'true';
  } catch {
    return false;
  }
}

const NAV_GROUPS = [
  {
    id: 'dashboard',
    title: 'لوحة التحكم',
    titleEn: 'Dashboard',
    icon: LayoutDashboard,
    items: [
      {
        id: 'executive',
        label: 'لوحة تحكم المالك',
        labelEn: 'Executive dashboard',
        tab: 'executive',
        route: 'executive',
        icon: Crown,
        ownerAdminOnly: true
      },
      {
        id: 'reports',
        label: 'ملخص المؤشرات والسيولة',
        labelEn: 'KPI & liquidity summary',
        tab: 'reports',
        reportTab: 'summary',
        icon: BarChart3
      },
      {
        id: 'incomeStatement',
        label: 'قائمة الدخل',
        labelEn: 'Income statement',
        tab: 'reports',
        reportTab: 'income-statement',
        icon: BarChart3
      },
      {
        id: 'trialBalance',
        label: 'ميزان المراجعة',
        labelEn: 'Trial balance',
        tab: 'reports',
        reportTab: 'trial-balance',
        icon: FileSpreadsheet
      },
      {
        id: 'branchProfitLoss',
        label: 'تقرير الفروع الموحد',
        labelEn: 'Consolidated branch P&L',
        tab: 'branchProfitLoss',
        route: 'branch-profit-loss',
        icon: GitBranch
      }
    ]
  },
  {
    id: 'sales',
    title: 'المبيعات',
    titleEn: 'Sales',
    icon: ShoppingCart,
    items: [
      { id: 'pos', label: 'نقطة البيع السريعة (POS)', labelEn: 'Quick point of sale (POS)', tab: 'pos', icon: Receipt },
      { id: 'invoices', label: 'سجل الفواتير الضريبية', labelEn: 'Tax invoice register', tab: 'invoices', icon: FileText }
    ]
  },
  {
    id: 'customers',
    title: 'العملاء',
    titleEn: 'Customers',
    icon: Users,
    items: [
      { id: 'customerDirectory', label: 'إدارة العملاء وسجلهم', labelEn: 'Customer directory', tab: 'customers', route: 'customers', icon: Users },
      { id: 'newCustomer', label: 'إضافة عميل جديد', labelEn: 'Add customer', tab: 'newCustomer', route: 'new-customer', icon: Plus }
    ]
  },
  {
    id: 'inventory',
    title: 'المخزون',
    titleEn: 'Inventory',
    icon: Package,
    items: [
      { id: 'items', label: 'الأصناف والخدمات', labelEn: 'Items & services', tab: 'items', icon: Package },
      { id: 'newItem', label: 'إضافة صنف أو خدمة', labelEn: 'Add item or service', tab: 'newItem', route: 'new-item', icon: Plus }
    ]
  },
  {
    id: 'purchases',
    title: 'المشتريات',
    titleEn: 'Purchases',
    icon: Truck,
    items: [
      { id: 'supplierDirectory', label: 'الموردون', labelEn: 'Suppliers', tab: 'suppliers', route: 'suppliers', icon: Users },
      { id: 'newSupplier', label: 'إضافة مورد جديد', labelEn: 'Add supplier', tab: 'newSupplier', route: 'new-supplier', icon: Plus },
      { id: 'purchaseInvoices', label: 'فواتير المشتريات والمصروفات المباشرة', labelEn: 'Purchase invoices & direct expenses', tab: 'purchases', icon: Receipt },
      { id: 'newPurchase', label: 'فاتورة مشتريات جديدة', labelEn: 'New purchase invoice', tab: 'newPurchase', route: 'new-purchase', icon: Plus }
    ]
  },
  {
    id: 'finance',
    title: 'المالية',
    titleEn: 'Finance',
    icon: Wallet,
    items: [
      { id: 'expenses', label: 'سندات الصرف والقبض والتحويلات', labelEn: 'Payment/receipt vouchers & transfers', tab: 'expenses', icon: Receipt },
      { id: 'newExpense', label: 'سند صرف أو تحويل جديد', labelEn: 'New voucher / transfer', tab: 'newExpense', route: 'new-expense', icon: Plus },
      { id: 'bankReconciliation', label: 'التسوية البنكية وكشوف الشبكة', labelEn: 'Bank & POS reconciliation', tab: 'bankReconciliation', route: 'bank-reconciliation', icon: Landmark },
      {
        id: 'cashBalances',
        label: 'أرصدة الصناديق والبنوك',
        labelEn: 'Cash & bank balances',
        tab: 'reports',
        reportTab: 'summary',
        icon: Landmark,
        route: 'cash-balances',
        target: 'cash-balances'
      },
      {
        id: 'vatReturn',
        label: 'إقرار ضريبة القيمة المضافة',
        labelEn: 'VAT return',
        tab: 'reports',
        reportTab: 'vat-return',
        icon: Receipt
      }
    ]
  },
  {
    id: 'accounting',
    title: 'الحسابات العامة',
    titleEn: 'General accounting',
    icon: BookOpen,
    items: [
      { id: 'journal', label: 'القيود اليومية', labelEn: 'Journal entries', tab: 'journal', icon: FileText },
      { id: 'newJournal', label: 'إضافة قيد يومي جديد', labelEn: 'Add journal entry', tab: 'newJournal', route: 'new-journal', icon: Plus },
      { id: 'statement', label: 'كشف الحساب', labelEn: 'Account statement', tab: 'statement', icon: FileSpreadsheet },
      { id: 'generalLedger', label: 'دفتر الأستاذ العام', labelEn: 'General ledger', tab: 'generalLedger', route: 'general-ledger', icon: BookOpen },
      { id: 'accounts', label: 'دليل الحسابات الشجري', labelEn: 'Chart of accounts', tab: 'accounts', icon: BookOpen },
      { id: 'dataImporter', label: 'مركز استيراد البيانات', labelEn: 'Data migration center', tab: 'dataImporter', icon: FileSpreadsheet }
    ]
  },
  {
    id: 'employees',
    title: 'الموظفون',
    titleEn: 'Employees',
    icon: BriefcaseBusiness,
    items: [
      { id: 'employeeDirectory', label: 'دليل الموظفين', labelEn: 'Employee directory', tab: 'employees', icon: Users },
      { id: 'newEmployee', label: 'إضافة موظف جديد', labelEn: 'Add employee', tab: 'newEmployee', route: 'new-employee', icon: Plus }
    ]
  },
  {
    id: 'organization',
    title: 'الهيكل التنظيمي',
    titleEn: 'Organization structure',
    icon: Building,
    items: [
      { id: 'branches', label: 'إدارة الفروع والصناديق', labelEn: 'Branches & cash accounts', tab: 'branches', icon: GitBranch },
      { id: 'warehouses', label: 'إدارة المستودعات', labelEn: 'Warehouse management', tab: 'warehouses', route: 'warehouses', icon: Boxes }
    ]
  },
  {
    id: 'attendance',
    title: 'الحضور',
    titleEn: 'Attendance',
    icon: CalendarCheck2,
    items: [
      { id: 'attendanceRegister', label: 'الحضور والانصراف اليومي', labelEn: 'Daily attendance register', tab: 'attendance', icon: CalendarDays }
    ]
  },
  {
    id: 'payroll',
    title: 'المرتبات',
    titleEn: 'Payroll',
    icon: Banknote,
    items: [
      { id: 'monthlyPayroll', label: 'مسير الرواتب الشهري', labelEn: 'Monthly payroll run', tab: 'payroll', icon: Receipt }
    ]
  },
  {
    id: 'reportsSettings',
    title: 'التقارير والإعدادات',
    titleEn: 'Reports & settings',
    icon: Settings,
    items: [
      { id: 'taxReports', label: 'تقارير الأداء والضريبة', labelEn: 'Performance & tax reports', tab: 'reports', reportTab: 'summary', route: 'tax-reports', icon: BarChart3 },
      { id: 'invoicePrint', label: 'طباعة الفواتير', labelEn: 'Print invoices', tab: 'invoices', route: 'invoice-print', icon: FileText },
      { id: 'voucherPrint', label: 'طباعة السندات', labelEn: 'Print vouchers', tab: 'expenses', route: 'voucher-print', icon: Receipt },
      { id: 'journalPrint', label: 'طباعة القيود', labelEn: 'Print journal entries', tab: 'journal', route: 'journal-print', icon: FileSpreadsheet },
      { id: 'settings', label: 'بيانات المنشأة والضريبة', labelEn: 'Organization & tax settings', tab: 'settings', icon: Settings },
      { id: 'subscription', label: 'الاشتراك والباقات', labelEn: 'Subscription & plans', action: 'subscription', icon: Crown }
    ]
  },
  {
    id: 'platformAdmin',
    title: 'إدارة المنصة',
    titleEn: 'Platform admin',
    icon: ShieldCheck,
    superAdminOnly: true,
    items: [
      { id: 'superAdmin', label: 'لوحة المدير العام', labelEn: 'Super admin panel', tab: 'superAdmin', route: 'super-admin', icon: ShieldCheck }
    ]
  }
];

const DASHBOARD_ROUTE_STORAGE_KEY = 'namat.dashboard.activeRoute';

function routeForItem(item) {
  if (!item || item.action) return null;
  if (item.reportTab && item.reportTab !== 'summary') return item.reportTab;
  return item.route || item.tab;
}

function routeSlug(route) {
  return String(route || '').replace(/^#\/?/, '').split('?')[0].toLowerCase();
}

function findNavigationByRoute(route) {
  const slug = routeSlug(route);
  if (!slug) return null;
  for (const group of NAV_GROUPS) {
    const item = group.items.find((candidate) => routeSlug(routeForItem(candidate)) === slug);
    if (item) return { group, item };
  }
  return null;
}

function getInitialNavigation() {
  if (typeof window === 'undefined') {
    return {
      activeTab: 'reports',
      activeReportTab: 'summary',
      activeNavItem: 'reports',
      openSidebarGroup: 'dashboard'
    };
  }

  let storedRoute = '';
  try {
    storedRoute = window.sessionStorage.getItem(DASHBOARD_ROUTE_STORAGE_KEY) || '';
  } catch {
    storedRoute = '';
  }

  const currentRoute = routeSlug(window.location.hash);
  const navigation = findNavigationByRoute(currentRoute) || findNavigationByRoute(storedRoute);
  if (!navigation) {
    return {
      activeTab: 'reports',
      activeReportTab: 'summary',
      activeNavItem: 'reports',
      openSidebarGroup: 'dashboard'
    };
  }

  return {
    activeTab: navigation.item.tab,
    activeReportTab: navigation.item.reportTab || 'summary',
    activeNavItem: navigation.item.id,
    openSidebarGroup: navigation.group.id
  };
}

const SUBSCRIPTION_CONTACTS = [
  { label: 'واتساب السعودية', labelEn: 'WhatsApp Saudi Arabia', phone: '+966566796632' },
  { label: 'واتساب مصر', labelEn: 'WhatsApp Egypt', phone: '+201097725946' }
];

function SubscriptionPlans({ org, expired, wasPaid = false, onClose, onSignOut, onRefresh }) {
  const { t } = useLanguage();
  const [refreshing, setRefreshing] = useState(false);
  const [refreshNote, setRefreshNote] = useState('');
  const plans = [
    { id: 'monthly', name: t('الباقة الشهرية', 'Monthly plan'), duration: t('تجديد شهري', 'Monthly renewal') },
    { id: 'annual', name: t('الباقة السنوية', 'Annual plan'), duration: t('تجديد سنوي', 'Annual renewal') }
  ];

  const handleRefresh = async () => {
    setRefreshing(true);
    setRefreshNote('');
    try {
      const latest = await onRefresh();
      if (!getSubscriptionState(latest).hasAccess) {
        setRefreshNote(t('الاشتراك ما زال منتهياً. تواصل معنا لإتمام التجديد.', 'The subscription is still expired. Contact us to complete the renewal.'));
      }
    } catch (error) {
      setRefreshNote(error.message || t('تعذر تحديث حالة الاشتراك.', 'Unable to refresh the subscription status.'));
    } finally {
      setRefreshing(false);
    }
  };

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
            aria-label={t('إغلاق', 'Close')}
          >
            <X className="h-5 w-5" />
          </button>
        )}

        <div className="subscription-heading">
          <div className="subscription-icon">
            {expired ? <CalendarDays className="h-6 w-6" /> : <Crown className="h-6 w-6" />}
          </div>
          <h1 id="subscription-title">
            {expired
              ? wasPaid
                ? t('انتهى اشتراك منشأتك', 'Your subscription has ended')
                : t('انتهت فترتك التجريبية (15 يوماً)', 'Your 15-day trial has ended')
              : t('ترقية اشتراك المنشأة', 'Upgrade your subscription')}
          </h1>
          <p>
            {expired
              ? t(
                `انتهى اشتراك منشأة ${org.name}. جميع بياناتك وفروعك وقيودك محفوظة بالكامل، وإضافة عمليات جديدة متوقفة حتى التجديد. تواصل مع فريق التفعيل.`,
                `The subscription for ${org.name} has ended. All of your data, branches and entries are safely kept; new operations are paused until renewal. Contact our activation team.`
              )
              : t(
                `اختر الباقة المناسبة لمنشأة ${org.name} وتواصل معنا لإتمام التفعيل.`,
                `Choose a plan for ${org.name} and contact us to activate it.`
              )}
          </p>
        </div>

        <div className="subscription-plan-grid">
          {plans.map((plan) => (
            <article className="subscription-plan-card" key={plan.id}>
              <span className="subscription-plan-duration">{plan.duration}</span>
              <h2>{plan.name}</h2>
              <div className="subscription-plan-price">{plan.id === 'monthly' ? `${import.meta.env.VITE_PLAN_MONTHLY_SAR || 149} ${t('ر.س / شهرياً', 'SAR / mo')}` : `${import.meta.env.VITE_PLAN_ANNUAL_SAR || 1490} ${t('ر.س / سنوياً (شهرين مجاناً)', 'SAR / yr (2 months free)')}`}{t('تواصل معنا لمعرفة السعر', 'Contact us for pricing')}
              </div>
              <p>{t('يتم تأكيد تفاصيل الاشتراك والتفعيل مباشرة مع فريقنا.', 'Our team will confirm your subscription and activation details.')}</p>
              <div className="subscription-contact-list">
                {SUBSCRIPTION_CONTACTS.map((contact) => {
                  const phone = contact.phone.replace(/\D/g, '');
                  const message = encodeURIComponent(
                    t(
                      `السلام عليكم، أرغب بتفعيل ${plan.name} لمنشأة ${org.name}.`,
                      `Hello, I would like to activate the ${plan.name} for ${org.name}.`
                    )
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
                      {t(contact.label, contact.labelEn)}
                    </a>
                  );
                })}
              </div>
            </article>
          ))}
        </div>

        {expired && (
          <div className="subscription-expired-actions">
            <button type="button" className="subscription-refresh" onClick={handleRefresh} disabled={refreshing}>
              {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
              {t('تم التجديد؟ تحديث حالة الاشتراك', 'Already renewed? Refresh status')}
            </button>
            {refreshNote && <p role="status">{refreshNote}</p>}
            <button type="button" className="subscription-signout" onClick={onSignOut}>
              <LogOut className="h-4 w-4" />
              {t('تسجيل الخروج', 'Sign out')}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

export default function Dashboard({ workspace, onSignOut }) {
  const { language, t } = useLanguage();
  const { orgUser } = workspace;
  const restrictedBranchId = !['owner', 'admin'].includes(orgUser.role) ? orgUser.branch_id : null;
  const [initialNavigation] = useState(getInitialNavigation);
  const [org, setOrg] = useState(workspace.org);
  const [activeBranch, setActiveBranch] = useState(workspace.branch);
  const [branchDetailsId, setBranchDetailsId] = useState(null);
  const [branches, setBranches] = useState([]);
  const [branchesLoading, setBranchesLoading] = useState(true);
  const [branchesError, setBranchesError] = useState('');
  const [activeTab, setActiveTab] = useState(initialNavigation.activeTab);
  const [activeReportTab, setActiveReportTab] = useState(initialNavigation.activeReportTab);
  const [activeNavItem, setActiveNavItem] = useState(initialNavigation.activeNavItem);
  const [openSidebarGroup, setOpenSidebarGroup] = useState(initialNavigation.openSidebarGroup);
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [showSubscriptionPlans, setShowSubscriptionPlans] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [accountsError, setAccountsError] = useState('');
  const [industryWizard, setIndustryWizard] = useState(null);
  const [industryWelcomeError, setIndustryWelcomeError] = useState('');
  const industryWelcomeHandled = useRef(false);
  const [purchaseSuccess, setPurchaseSuccess] = useState('');
  const [purchaseDuplicate, setPurchaseDuplicate] = useState(null);
  const [purchaseEdit, setPurchaseEdit] = useState(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() =>
    readStorageFlag('localStorage', 'namat-dashboard-sidebar-collapsed')
  );
  const [taxBannerDismissed, setTaxBannerDismissed] = useState(() =>
    readStorageFlag('sessionStorage', `namat-tax-banner-dismissed:${workspace.org.id}`)
  );
  const [trialBannerDismissed, setTrialBannerDismissed] = useState(() =>
    readStorageFlag('sessionStorage', `namat-trial-banner-dismissed:${workspace.org.id}`)
  );

  const loadAccounts = useCallback(async () => {
    const { data, error } = await supabase
      .from('accounts')
      .select('*')
      .eq('org_id', org.id)
      .order('code', { ascending: true });

    if (error) throw error;
    return data || [];
  }, [org.id]);

  useEffect(() => {
    if (industryWelcomeHandled.current || !['owner', 'admin'].includes(orgUser.role) ||
      (!workspace.newlyCreated && !readStorageFlag('localStorage', `namat-industry-welcome:${org.id}`))) return undefined;
    let active = true;
    const reportError = (error) => {
      console.error('Unable to check items for industry onboarding:', error);
      if (active) setIndustryWelcomeError(t('تعذر التحقق من الأصناف. يمكنك فتح قوالب الأنشطة من الإعدادات.', 'Unable to check items. You can open industry presets from settings.'));
    };
    supabase.from('items').select('id').eq('org_id', org.id).limit(1).then(({ data, error }) => {
      if (!active) return;
      if (error || !Array.isArray(data)) {
        reportError(error || new Error('Invalid item query result'));
      } else if (data.length === 0) {
        setIndustryWizard('welcome');
      } else {
        industryWelcomeHandled.current = true;
        try { localStorage.removeItem(`namat-industry-welcome:${org.id}`); }
        catch (storageError) { console.warn('Unable to clear industry welcome state:', storageError); }
      }
    }).catch(reportError);
    return () => { active = false; };
  }, [org.id, orgUser.role, workspace.newlyCreated, t]);

  const loadBranches = useCallback(async () => {
    let query = supabase
      .from('branches')
      .select('*')
      .eq('org_id', org.id);
    if (restrictedBranchId) query = query.eq('id', restrictedBranchId);
    const { data, error } = await query.order('created_at', { ascending: true });

    if (error) throw error;
    return data || [];
  }, [org.id, restrictedBranchId]);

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
      setAccountsError(error.message || t('تعذر تحميل دليل الحسابات.', 'Unable to load the chart of accounts.'));
    } finally {
      setLoading(false);
    }
  };

  const finishIndustryWelcome = () => {
    industryWelcomeHandled.current = true;
    try { localStorage.removeItem(`namat-industry-welcome:${org.id}`); }
    catch (error) { console.warn('Unable to clear industry welcome state:', error); }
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
      setBranchesError(error.message || t('تعذر تحميل الفروع.', 'Unable to load branches.'));
    } finally {
      setBranchesLoading(false);
    }
  };

  useEffect(() => {
    const timer = window.setInterval(() => setClock(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const refreshOrganization = useCallback(async () => {
    const { data, error } = await supabase
      .from('organizations')
      .select('*')
      .eq('id', workspace.org.id)
      .single();
    if (error) throw error;
    setOrg(data);
    return data;
  }, [workspace.org.id]);

  useEffect(() => {
    let active = true;
    supabase.rpc('is_super_admin').then(({ data, error }) => {
      if (active) setIsSuperAdmin(!error && data === true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const refreshQuietly = () => {
      if (document.visibilityState === 'visible') refreshOrganization().catch(() => {});
    };
    const timer = window.setInterval(refreshQuietly, 5 * 60 * 1000);
    document.addEventListener('visibilitychange', refreshQuietly);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshQuietly);
    };
  }, [refreshOrganization]);

  useEffect(() => {
    if (isSuperAdmin === false && activeTab === 'superAdmin') {
      setActiveTab('reports');
      setActiveReportTab('summary');
      setActiveNavItem('reports');
      setOpenSidebarGroup('dashboard');
    }
  }, [isSuperAdmin, activeTab]);

  const navigate = (item) => {
    if (item.action === 'subscription') {
      setActiveNavItem(item.id);
      setOpenSidebarGroup(item.group || 'reportsSettings');
      setShowSubscriptionPlans(true);
      setQuickMenuOpen(false);
      return;
    }
    if (item.tab !== 'branches') setBranchDetailsId(null);
    if (!item.preservePurchaseDuplicate) {
      setPurchaseDuplicate(null);
      setPurchaseEdit(null);
    }
    setActiveNavItem(item.id);
    setActiveTab(item.tab);
    if (item.reportTab) setActiveReportTab(item.reportTab);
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

  const openSettings = () => navigate({ id: 'settings', tab: 'settings', group: 'reportsSettings' });

  const selectReportTab = (reportId) => {
    setActiveReportTab(reportId);
    const reportItem = NAV_GROUPS.flatMap((group) =>
      group.items.map((item) => ({ ...item, group: group.id }))
    ).find((item) => item.reportTab === reportId);
    setActiveNavItem(reportItem?.id || 'reports');
    if (reportItem) setOpenSidebarGroup(reportItem.group);
  };

  const activeNavigationItem = NAV_GROUPS
    .flatMap((group) => group.items)
    .find((item) => item.id === activeNavItem);
  const activeRoute = routeSlug(
    routeForItem(activeNavigationItem) ||
    (activeTab === 'reports'
      ? (activeReportTab === 'summary' ? 'reports' : activeReportTab)
      : activeTab)
  );

  useEffect(() => {
    if (!activeRoute) return;
    try {
      window.sessionStorage.setItem(DASHBOARD_ROUTE_STORAGE_KEY, activeRoute);
    } catch {
      // Ignore storage failure
    }

    const expectedHash = `#/${activeRoute}`;
    if (window.location.hash !== expectedHash) {
      window.location.hash = `/${activeRoute}`;
    }
  }, [activeRoute]);

  useEffect(() => {
    try {
      window.localStorage.setItem('namat-dashboard-sidebar-collapsed', String(sidebarCollapsed));
    } catch {
      // Ignore storage failure
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (activeTab === 'reports') return undefined;

    let setPrintTarget = false;
    let fallbackTarget = '';
    const handleBeforePrint = () => {
      if (!document.body.dataset.printTarget) {
        fallbackTarget = activeTab === 'statement' ? 'account-statement' : activeTab === 'generalLedger' ? 'general-ledger' :
          activeTab === 'invoices' ? 'invoice-history' : activeTab === 'journal' ? 'journal-entries' :
          activeTab === 'expenses' ? 'voucher-register' : 'active-screen';
        document.body.dataset.printTarget = fallbackTarget;
        setPrintTarget = true;
      }
    };
    const handleAfterPrint = () => {
      if (setPrintTarget) {
        if (document.body.dataset.printTarget === fallbackTarget) delete document.body.dataset.printTarget;
        setPrintTarget = false;
      }
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      handleAfterPrint();
    };
  }, [activeTab]);

  const dismissTaxBanner = () => {
    setTaxBannerDismissed(true);
    try {
      window.sessionStorage.setItem(`namat-tax-banner-dismissed:${org.id}`, 'true');
    } catch {
      // Ignore storage failure
    }
  };

  const dismissTrialBanner = () => {
    setTrialBannerDismissed(true);
    try {
      window.sessionStorage.setItem(`namat-trial-banner-dismissed:${org.id}`, 'true');
    } catch {
      // Ignore storage failure
    }
  };

  useEffect(() => {
    const syncNavigationFromHash = () => {
      const navigation = findNavigationByRoute(window.location.hash);
      if (!navigation) return;

      if (navigation.item.tab !== 'newPurchase') {
        setPurchaseDuplicate(null);
        setPurchaseEdit(null);
      }
      setActiveTab(navigation.item.tab);
      setActiveReportTab(navigation.item.reportTab || 'summary');
      setActiveNavItem(navigation.item.id);
      setOpenSidebarGroup(navigation.group.id);
      if (navigation.item.target) {
        window.setTimeout(() => {
          document.getElementById(navigation.item.target)?.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
          });
        }, 0);
      }
    };

    window.addEventListener('hashchange', syncNavigationFromHash);
    window.addEventListener('popstate', syncNavigationFromHash);
    return () => {
      window.removeEventListener('hashchange', syncNavigationFromHash);
      window.removeEventListener('popstate', syncNavigationFromHash);
    };
  }, []);

  const navigateFromAssistant = (targetTab, reportTab) => {
    const targetReportTab = targetTab === 'reports' ? (reportTab || 'summary') : null;
    const targetGroup = NAV_GROUPS.find((group) =>
      group.items.some((item) =>
        item.tab === targetTab &&
        (targetTab !== 'reports' || item.reportTab === targetReportTab)
      )
    );
    const targetItem = targetGroup?.items.find((item) =>
      item.tab === targetTab &&
      (targetTab !== 'reports' || item.reportTab === targetReportTab)
    );
    if (targetGroup && targetItem) navigate({ ...targetItem, group: targetGroup.id });
  };

  const quickActions = [
    { label: 'فاتورة مبيعات (POS)', labelEn: 'Sales invoice (POS)', tab: 'pos', icon: ShoppingCart },
    { label: 'سند صرف / مصروف', labelEn: 'Payment voucher / expense', tab: 'newExpense', icon: Receipt },
    { label: 'قيد يومي', labelEn: 'Journal entry', tab: 'newJournal', icon: FileText }
  ];
  const hasValidVat = /^\d{15}$/.test(String(org.vat_number || ''));
  const subscription = getSubscriptionState(org, clock.getTime());
  const trialDaysRemaining = subscription.kind === 'trial' ? subscription.daysRemaining : null;
  const subscriptionLocked = !subscription.hasAccess && isSuperAdmin !== true;
  const formattedClock = formatDateTime(clock, language);
  const formattedTrialDays = formatNumber(trialDaysRemaining, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
  const subscriptionEndDate = subscription.endsAt ? formatDate(new Date(subscription.endsAt), language) : '';
  const subscriptionPackage = subscription.period === 'annual'
    ? t('الباقة السنوية', 'Annual plan')
    : subscription.period === 'monthly'
      ? t('الباقة الشهرية', 'Monthly plan')
      : t('اشتراك فعّال', 'Active subscription');
  const dashboardPrintTitle = activeTab === 'reports'
    ? activeReportTab === 'income-statement'
      ? t('قائمة الدخل', 'Income statement')
      : activeReportTab === 'trial-balance'
        ? t('ميزان المراجعة', 'Trial balance')
        : t('ملخص المؤشرات والسيولة', 'KPI and liquidity summary')
    : activeNavigationItem
      ? t(activeNavigationItem.label, activeNavigationItem.labelEn)
      : t('تقرير لوحة التحكم', 'Dashboard report');

  if (!subscription.hasAccess && isSuperAdmin === null) {
    return (
      <div className="subscription-gate flex min-h-screen items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
      </div>
    );
  }

  if (subscriptionLocked) {
    return (
      <div dir={language === 'ar' ? 'rtl' : 'ltr'} className="subscription-gate font-sans">
        <SubscriptionPlans
          org={org}
          expired
          wasPaid={subscription.wasPaid}
          onSignOut={onSignOut}
          onRefresh={refreshOrganization}
        />
      </div>
    );
  }

  return (
    <div
      dir={language === 'ar' ? 'rtl' : 'ltr'}
      className={`dashboard-shell font-sans${sidebarCollapsed ? ' is-sidebar-collapsed' : ''}`}
    >
      {industryWelcomeError && <div role="alert" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-xl bg-rose-50 p-4 text-sm text-rose-700 shadow-lg">{industryWelcomeError}</div>}
      {industryWizard && (
        <IndustryPresetWizard org={org} welcome={industryWizard === 'welcome'}
          onClose={() => { if (industryWizard === 'welcome') finishIndustryWelcome(); setIndustryWizard(null); }}
          onApplied={(presetId) => { finishIndustryWelcome(); setOrg((current) => ({ ...current, business_type: presetId })); refreshAccounts(); }} />
      )}
      <aside className="dashboard-sidebar">
        <div>
          <div className="dashboard-brand">
            <div className="dashboard-brand-logo">
              <img src="/logo.png" alt={t('شعار نظام نمط', 'Namat logo')} />
            </div>
            <div className="dashboard-brand-copy">
              <div className="font-bold text-base">{t('نظام نمط السحابي', 'Namat Cloud ERP')}</div>
              <div className="text-xs text-slate-400">Namat ERP</div>
            </div>
            <button
              type="button"
              className="dashboard-sidebar-toggle"
              aria-label={t('طي القائمة الجانبية', 'Collapse sidebar')}
              title={t('طي القائمة الجانبية', 'Collapse sidebar')}
              onClick={() => setSidebarCollapsed(true)}
            >
              {language === 'ar'
                ? <ChevronRight className="h-4 w-4" />
                : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          <nav className="dashboard-nav" aria-label={t('القائمة الرئيسية', 'Main navigation')}>
            {NAV_GROUPS.filter((group) => !group.superAdminOnly || isSuperAdmin === true).map((group) => {
              const GroupIcon = group.icon;
              const isOpen = openSidebarGroup === group.id;
              return (
                <section key={group.id} className={`dashboard-nav-group${isOpen ? ' is-open' : ''}`}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => {
                      if (isOpen) {
                        setOpenSidebarGroup('');
                        return;
                      }
                      const firstItem = group.items.find((item) => item.tab && !item.action);
                      if (firstItem) {
                        navigate({ ...firstItem, group: group.id });
                      } else {
                        setOpenSidebarGroup(group.id);
                      }
                    }}
                    className="dashboard-nav-group-toggle"
                  >
                    <span className="flex items-center gap-3">
                      <GroupIcon className="h-4 w-4 text-[#C59B27]" />
                      <span>{t(group.title, group.titleEn)}</span>
                    </span>
                    <ChevronDown className={`h-4 w-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                  {isOpen && (
                    <div className="dashboard-nav-items">
                      {group.items
                        .filter((item) => !item.ownerAdminOnly || ['owner', 'admin'].includes(orgUser.role))
                        .map((item) => {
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
                              <span>{t(item.label, item.labelEn)}</span>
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
          <span>{t('تسجيل الخروج', 'Sign out')}</span>
        </button>
      </aside>

      <main className="dashboard-main">
        <header className="dashboard-topbar">
          {sidebarCollapsed && (
            <button
              type="button"
              className="dashboard-sidebar-reopen"
              aria-label={t('إظهار القائمة الجانبية', 'Show sidebar')}
              title={t('إظهار القائمة الجانبية', 'Show sidebar')}
              onClick={() => setSidebarCollapsed(false)}
            >
              {language === 'ar'
                ? <ChevronLeft className="h-4 w-4" />
                : <ChevronRight className="h-4 w-4" />}
              <span>{t('القائمة', 'Menu')}</span>
            </button>
          )}
          <div className="dashboard-topbar-org">
            <div className="text-xs text-white/65">{t('المنشأة', 'Organization')}</div>
            <h1>{org.name}</h1>
            <div className="text-xs text-white/75">
              {t(`مرحباً، ${orgUser.full_name}`, `Welcome, ${orgUser.full_name}`)}
            </div>
          </div>

          <div className="dashboard-topbar-controls">
            <label className="dashboard-branch-picker">
              <GitBranch className="h-4 w-4 text-[#C59B27]" />
              <span className="dashboard-branch-label">{t('الفرع النشط', 'Active branch')}</span>
              <span className="sr-only">{t('اختيار الفرع النشط', 'Select active branch')}</span>
              <select
                value={activeBranch?.id || ''}
                disabled={branchesLoading || branches.length === 0}
                onChange={(event) => {
                  const selectedBranch = branches.find((branch) => branch.id === event.target.value);
                  if (selectedBranch) setActiveBranch(selectedBranch);
                }}
              >
                {branches.length === 0 && (
                  <option value="">{activeBranch?.name || t('لا توجد فروع', 'No branches available')}</option>
                )}
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name} ({branch.city})
                  </option>
                ))}
              </select>
              <ChevronDown className="h-4 w-4 text-white/65" />
            </label>

            <div className="dashboard-clock" aria-label={t('التاريخ والوقت الحالي', 'Current date and time')}>
              <span>{formattedClock}</span>
            </div>

            {subscription.kind === 'active' && (
              <div className="dashboard-subscription-badge is-active" role="status">
                <Crown className="h-4 w-4" />
                <span>
                  {subscriptionPackage}
                  {subscriptionEndDate && ` • ${t('ينتهي', 'Ends')} ${subscriptionEndDate}`}
                </span>
              </div>
            )}
            {subscription.kind === 'unlimited' && (
              <div className="dashboard-subscription-badge is-active" role="status">
                <Crown className="h-4 w-4" />
                <span>{t('اشتراك غير محدود', 'Unlimited subscription')}</span>
              </div>
            )}
            {subscription.kind === 'trial' && trialDaysRemaining !== null && (
              <div
                className={`dashboard-subscription-badge ${trialDaysRemaining <= 3 ? 'is-warning' : 'is-trial'}`}
                role="status"
              >
                <CalendarDays className="h-4 w-4" />
                <span>{t(`تجربة • متبقي ${formattedTrialDays} يوم`, `Trial • ${formattedTrialDays} days left`)}</span>
              </div>
            )}

            <LanguageToggle />

            <div className="dashboard-quick-actions">
              <button
                type="button"
                aria-expanded={quickMenuOpen}
                onClick={() => setQuickMenuOpen((open) => !open)}
                className="dashboard-quick-trigger"
              >
                <Plus className="h-5 w-5" />
                <span>{t('إضافة سريعة', 'Quick add')}</span>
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
                        {t(action.label, action.labelEn)}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          {branchesError && (
            <div role="alert" className="dashboard-header-error">
              {branchesError || t('تعذر تحميل الفروع.', 'Unable to load branches.')}
            </div>
          )}
        </header>
        <div className="dashboard-print-header" dir={language === 'ar' ? 'rtl' : 'ltr'}>
          <div className="dashboard-print-brand">
            <img src={org.logo_url || '/logo.png'} alt="" />
            <div>
              <h1>Namat ERP</h1>
              <p>{org.name || t('المنشأة', 'Organization')}</p>
            </div>
          </div>
          <div className="dashboard-print-meta">
            <h2>{dashboardPrintTitle}</h2>
            <p>{t('الفرع النشط:', 'Active branch:')} {activeBranch?.name || t('غير محدد', 'Not selected')}</p>
            <p>{t('تاريخ الطباعة:', 'Print date:')} {formattedClock}</p>
          </div>
        </div>
        <div className="dashboard-content">
          {trialDaysRemaining !== null && !trialBannerDismissed && (
            <div className="trial-subscription-banner" role="status">
              <div className="trial-subscription-copy">
                <CalendarDays className="h-5 w-5 shrink-0" />
                <span>
                  {t(
                    `أنت في الفترة التجريبية المجانية — متبقي ${formattedTrialDays} يوم`,
                    `You are on the free trial — ${formattedTrialDays} days remaining`
                  )}
                </span>
              </div>
              <div className="trial-subscription-actions">
                <button
                  type="button"
                  onClick={() => setShowSubscriptionPlans(true)}
                  className="trial-upgrade-button"
                >
                  <Crown className="h-4 w-4" />
                  {t('ترقية الاشتراك', 'Upgrade subscription')}
                </button>
                <button
                  type="button"
                  onClick={dismissTrialBanner}
                  className="trial-subscription-later"
                >
                  {t('الاشتراك لاحقاً', 'Subscribe Later')}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'reports' && (org.country_code ?? 'SA') === 'SA' && !hasValidVat && !taxBannerDismissed && (
            <div role="alert" className="dashboard-vat-alert">
              <div>
                <strong>{t('الرقم الضريبي غير مكتمل', 'Tax number is incomplete')}</strong>
                <p>
                  {t(
                    'أضف الرقم الضريبي المكوّن من 15 رقماً لاكتمال بيانات الفواتير ورمز ZATCA.',
                    'Add the 15-digit tax number to complete invoice and ZATCA QR details.'
                  )}
                </p>
              </div>
              <div className="dashboard-banner-actions">
                <button
                  type="button"
                  className="dashboard-banner-primary-button"
                  onClick={() => navigate({
                    id: 'settings',
                    tab: 'settings',
                    group: 'reportsSettings'
                  })}
                >
                  {t('إكمال بيانات الرقم الضريبي', 'Complete tax details')}
                </button>
                <button
                  type="button"
                  className="dashboard-banner-secondary-button"
                  onClick={dismissTaxBanner}
                >
                  {t('استكمال لاحقاً', 'Complete Later')}
                </button>
              </div>
            </div>
          )}

        {activeTab === 'executive' && (
          <ExecutiveDashboard
            orgId={org.id}
            userRole={orgUser.role}
            currency={org.currency || 'SAR'}
          />
        )}

        {/* تبويب التقارير والأرصدة */}
        {activeTab === 'reports' && (
          <FinancialReports
            key={`${org.id}:${restrictedBranchId || 'all'}`}
            org={org}
            branches={branches}
            restrictedBranchId={restrictedBranchId}
            onPrintReport={printReport}
            activeReport={activeReportTab}
            onReportChange={selectReportTab}
          />
        )}
        {activeTab === 'branchProfitLoss' && (
          <BranchProfitLoss org={org} restrictedBranchId={restrictedBranchId} onPrintReport={printReport} onOpenBranch={(branchId) => {
            setBranchDetailsId(branchId);
            navigate({ id: 'branches', tab: 'branches', group: 'organization' });
          }} />
        )}

        {activeTab === 'invoices' && <InvoiceHistory org={org} onPrintReport={printReport} branches={branches} restrictedBranchId={restrictedBranchId} canDeleteInvoice={['owner', 'admin'].includes(orgUser.role)} onOpenCreate={() => navigate({ id: 'pos', tab: 'pos', group: 'sales' })} />}
        {(activeTab === 'items' || activeTab === 'newItem') && (
          <ItemsManager
            key={activeTab}
            org={org}
            activeBranch={activeBranch}
            mode={activeTab === 'newItem' ? 'create' : 'list'}
            onOpenCreate={() => navigate({ id: 'newItem', tab: 'newItem', route: 'new-item', group: 'inventory' })}
            onBackToList={() => navigate({ id: 'items', tab: 'items', group: 'inventory' })}
          />
        )}
        {(['customers', 'newCustomer', 'suppliers', 'newSupplier'].includes(activeTab)) && (
          <BusinessPartnersManager
            key={activeTab}
            orgId={org.id}
            orgName={org.name}
            partnerType={['customers', 'newCustomer'].includes(activeTab) ? 'customer' : 'supplier'}
            mode={['newCustomer', 'newSupplier'].includes(activeTab) ? 'create' : 'list'}
            onOpenCreate={() => navigate(activeTab === 'customers'
              ? { id: 'newCustomer', tab: 'newCustomer', group: 'customers' }
              : { id: 'newSupplier', tab: 'newSupplier', group: 'purchases' })}
            onBackToList={() => navigate(activeTab === 'newCustomer'
              ? { id: 'customerDirectory', tab: 'customers', group: 'customers' }
              : { id: 'supplierDirectory', tab: 'suppliers', group: 'purchases' })}
          />
        )}
        {(activeTab === 'purchases' || activeTab === 'newPurchase') && (
          <PurchasesManager
            key={`${activeTab}:${org.id}:${activeBranch?.id || 'no-active-branch'}`}
            org={org}
            branches={branches}
            restrictedBranchId={restrictedBranchId}
            activeBranch={activeBranch}
            isOwner={orgUser.role === 'owner'}
            canManagePurchase={['owner', 'admin'].includes(orgUser.role)}
            onOpenSettings={openSettings}
            mode={activeTab === 'newPurchase' ? 'create' : 'list'}
            successMessage={purchaseSuccess}
            duplicateInvoice={purchaseDuplicate}
            editInvoice={purchaseEdit}
            onOpenCreate={(invoice = null) => {
              setPurchaseSuccess('');
              setPurchaseDuplicate(invoice);
              setPurchaseEdit(null);
              navigate({ id: 'newPurchase', tab: 'newPurchase', group: 'purchases', preservePurchaseDuplicate: true });
            }}
            onOpenEdit={(invoice) => {
              setPurchaseSuccess('');
              setPurchaseDuplicate(null);
              setPurchaseEdit(invoice);
              navigate({ id: 'newPurchase', tab: 'newPurchase', group: 'purchases', preservePurchaseDuplicate: true });
            }}
            onBackToList={(message = '') => {
              setPurchaseSuccess(message);
              setPurchaseDuplicate(null);
              setPurchaseEdit(null);
              navigate({ id: 'purchaseInvoices', tab: 'purchases', group: 'purchases' });
            }}
          />
        )}
        {activeTab === 'dataImporter' && (
          <DataImporter org={org} branches={branches} activeBranch={activeBranch} />
        )}

        {activeTab === 'settings' && (
          <OrganizationSettings org={org} userRole={orgUser.role} membershipId={orgUser.id} branches={branches} branchesLoading={branchesLoading} branchesError={branchesError} onOrganizationUpdated={setOrg} onOpenIndustryPresets={() => setIndustryWizard('settings')} />
        )}
        {activeTab === 'bankReconciliation' && (
          <BankReconciliation
            key={`${org.id}:${activeBranch?.id || 'no-active-branch'}`}
            org={org}
            activeBranch={activeBranch}
          />
        )}
        {activeTab === 'superAdmin' && isSuperAdmin === true && (
          <SuperAdminPanel
            onSubscriptionChanged={(changedOrgId) => {
              if (changedOrgId === org.id) refreshOrganization().catch(() => {});
            }}
          />
        )}
        {(activeTab === 'employees' || activeTab === 'newEmployee') && (
          <EmployeesManager
            key={activeTab}
            org={org}
            branches={branches}
            activeBranch={activeBranch}
            mode={activeTab === 'newEmployee' ? 'create' : 'list'}
            onOpenCreate={() => navigate({ id: 'newEmployee', tab: 'newEmployee', group: 'employees' })}
            onBackToList={() => navigate({ id: 'employeeDirectory', tab: 'employees', group: 'employees' })}
          />
        )}
        {activeTab === 'attendance' && (
          <AttendanceManager org={org} />
        )}
        {activeTab === 'payroll' && (
          <PayrollManager
            key={`${org.id}:${activeBranch?.id || 'no-active-branch'}`}
            org={org}
            branches={branches}
            activeBranch={activeBranch}
            onAddEmployee={() => navigate({
              id: 'newEmployee',
              tab: 'newEmployee',
              group: 'employees'
            })}
          />
        )}

        {(activeTab === 'statement' || activeTab === 'generalLedger') && (
          <AccountStatement key={`${activeTab}:${org.id}:${restrictedBranchId || 'all'}`} org={org} branches={branches}
            restrictedBranchId={restrictedBranchId} mode={activeTab === 'generalLedger' ? 'ledger' : 'statement'} onPrintReport={printReport} />
        )}

        {/* تبويب دليل الحسابات */}
        {activeTab === 'accounts' && (
          <ChartOfAccounts
            org={org}
            accounts={accounts}
            loading={loading}
            error={accountsError}
            onAccountsUpdated={refreshAccounts}
          />
        )}

        {/* تبويب الفروع والصناديق */}
        {activeTab === 'branches' && (
            <BranchesManager
              org={org}
              activeBranch={activeBranch}
              restrictedBranchId={restrictedBranchId}
              focusBranchId={branchDetailsId}
              onSelectBranch={(br) => setActiveBranch(br)}
              onAccountCreated={async () => {
                await Promise.all([refreshAccounts(), refreshBranches()]);
              }}
            />
        )}
        {activeTab === 'warehouses' && (
          <WarehousesManager org={org} branches={branches} />
        )}

        {/* تبويب نقاط البيع (POS) */}
        {activeTab === 'pos' && (
          <PosTerminal
            org={org}
            activeBranch={activeBranch}
          />
        )}

        {/* تبويب المصروفات والتحويلات */}
        {(activeTab === 'expenses' || activeTab === 'newExpense') && (
          <ExpensesAndTransfers
            key={activeTab}
            org={org}
            onPrintReport={printReport}
            branches={branches}
            restrictedBranchId={restrictedBranchId}
            activeBranch={activeBranch}
            isOwner={orgUser.role === 'owner'}
            onOpenSettings={openSettings}
            pageMode={activeTab === 'newExpense' ? 'create' : 'list'}
            onOpenCreate={() => navigate({ id: 'newExpense', tab: 'newExpense', route: 'new-expense', group: 'finance' })}
            onBackToList={() => navigate({ id: 'expenses', tab: 'expenses', group: 'finance' })}
          />
        )}

        {/* تبويب القيود اليومية */}
        {(activeTab === 'journal' || activeTab === 'newJournal') && (
          <JournalEntries
            key={activeTab}
            org={org}
            onPrintReport={printReport}
            canDeleteEntry={['owner', 'admin'].includes(orgUser.role)}
            mode={activeTab === 'newJournal' ? 'create' : 'list'}
            onOpenCreate={() => navigate({ id: 'newJournal', tab: 'newJournal', route: 'new-journal', group: 'accounting' })}
            onBackToList={() => navigate({ id: 'journal', tab: 'journal', group: 'accounting' })}
          />
        )}
        </div>
      </main>
      {showSubscriptionPlans && (
        <SubscriptionPlans
          org={org}
          onClose={() => setShowSubscriptionPlans(false)}
        />
      )}
      <NamatAiAssistant
        org={org}
        activeBranch={activeBranch}
        activeTab={activeTab}
        activeReportTab={activeReportTab}
        onNavigate={navigateFromAssistant}
        onPrintReport={printReport}
        onAccountsUpdated={refreshAccounts}
        onBranchesUpdated={refreshBranches}
      />
    </div>
  );
}