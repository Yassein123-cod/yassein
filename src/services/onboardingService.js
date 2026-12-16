import { supabase } from '../lib/supabase';

const DEFAULT_ACCOUNTS_TEMPLATE = [
  { code: '1', name_ar: 'الأصول', account_type: 'asset', is_group: true },
  { code: '1101', name_ar: 'النقدية بالصناديق', account_type: 'asset', parent_code: '1', is_group: true },
  { code: '110101', name_ar: 'صندوق نقدية - الفرع الرئيسي', account_type: 'asset', parent_code: '1101' },
  { code: '1102', name_ar: 'البنوك ونقاط البيع (مدى / فيزا)', account_type: 'asset', parent_code: '1' },
  { code: '1103', name_ar: 'ذمم شركات التقسيط (تابي / تمارا)', account_type: 'asset', parent_code: '1' },
  { code: '1104', name_ar: 'المخزون السلعي', account_type: 'asset', parent_code: '1' },
  { code: '1201', name_ar: 'ضريبة مدخلات القيمة المضافة القابلة للاسترداد', account_type: 'asset', parent_code: '1' },
  { code: '2', name_ar: 'الخصوم', account_type: 'liability', is_group: true },
  { code: '2101', name_ar: 'ضريبة القيمة المضافة المستحقة', account_type: 'liability', parent_code: '2' },
  { code: '2102', name_ar: 'الموردون', account_type: 'liability', parent_code: '2' },
  { code: '2103', name_ar: 'مستحقات عمولات الموظفين', account_type: 'liability', parent_code: '2' },
  { code: '3', name_ar: 'حقوق الملكية', account_type: 'equity', is_group: true },
  { code: '3101', name_ar: 'رأس المال', account_type: 'equity', parent_code: '3' },
  { code: '3102', name_ar: 'الأرباح المبقاة', account_type: 'equity', parent_code: '3' },
  { code: '4', name_ar: 'الإيرادات', account_type: 'revenue', is_group: true },
  { code: '4101', name_ar: 'إيرادات المبيعات والخدمات', account_type: 'revenue', parent_code: '4' },
  { code: '5', name_ar: 'المصروفات', account_type: 'expense', is_group: true },
  { code: '5101', name_ar: 'مصروفات الرواتب والأجور', account_type: 'expense', parent_code: '5' },
  { code: '5102', name_ar: 'مصروفات الإيجارات', account_type: 'expense', parent_code: '5' },
  { code: '5103', name_ar: 'عمولات بوابات الدفع والشبكة', account_type: 'expense', parent_code: '5' },
  { code: '5104', name_ar: 'تكلفة البضاعة المباعة', account_type: 'expense', parent_code: '5' }
];

export async function createWorkspaceTenant({
  orgName,
  businessType,
  ownerName,
  city,
  region,
  authUser
}) {
  const trialEndsAt = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();

  // 1. إنشاء المنشأة
  const { data: org, error: orgError } = await supabase
    .from('organizations')
    .insert([
      {
        name: orgName,
        business_type: businessType,
        currency: region.currency_code.trim(),
        country_code: region.country_code,
        currency_code: region.currency_code.trim(),
        currency_symbol: region.currency_symbol.trim(),
        tax_rate: Number(region.tax_rate),
        subscription_plan: 'trial',
        subscription_status: 'trial',
        trial_ends_at: trialEndsAt,
        is_unlimited: false
      }
    ])
    .select()
    .single();

  if (orgError) throw orgError;

  // 2. إنشاء شجرة الحسابات الافتراضية للمنشأة
  const accountIds = new Map(DEFAULT_ACCOUNTS_TEMPLATE.map((account) => [
    account.code,
    crypto.randomUUID()
  ]));
  const accountsToInsert = DEFAULT_ACCOUNTS_TEMPLATE.map((acc) => ({
    id: accountIds.get(acc.code),
    org_id: org.id,
    code: acc.code,
    name_ar: acc.name_ar,
    account_type: acc.account_type,
    parent_id: acc.parent_code ? accountIds.get(acc.parent_code) : null,
    normal_balance: ['asset', 'expense'].includes(acc.account_type) ? 'debit' : 'credit',
    is_group: Boolean(acc.is_group),
    is_active: true
  }));

  const { data: createdAccounts, error: accError } = await supabase
    .from('accounts')
    .insert(accountsToInsert)
    .select();

  if (accError) throw accError;

  const mainCashAccount = createdAccounts.find((a) => a.code === '110101');

  // 3. إنشاء الفرع الرئيسي وربطه بصندوقه المستقل
  const { data: branch, error: branchError } = await supabase
    .from('branches')
    .insert([
      {
        org_id: org.id,
        name: 'الفرع الرئيسي',
        city,
        cash_account_id: mainCashAccount?.id || null
      }
    ])
    .select()
    .single();

  if (branchError) throw branchError;

  // 4. ربط المستخدم المالك بالمنشأة وحساب المصادقة الحقيقي
  const { data: orgUser, error: userError } = await supabase
    .from('org_users')
    .insert([
      {
        org_id: org.id,
        auth_user_id: authUser?.id || null,
        full_name: ownerName,
        email: authUser?.email || null,
        role: 'owner'
      }
    ])
    .select()
    .single();

  if (userError) throw userError;

  try {
    localStorage.setItem(`namat-industry-welcome:${org.id}`, 'true');
  } catch (error) {
    console.warn('Unable to persist industry welcome state:', error);
  }
  return { org, branch, orgUser, newlyCreated: true };
}

/**
 * جلب مساحة عمل المستخدم تلقائياً عند تسجيل الدخول
 */
export async function loadUserWorkspace(authUser) {
  // البحث عن منشأة مرتبطة بحساب المستخدم الحالي
  const { data: existingLink } = await supabase
    .from('org_users')
    .select('*')
    .eq('auth_user_id', authUser.id)
    .limit(1)
    .maybeSingle();

  let orgUser = existingLink;

  // في حال كان المستخدم يمتلك منشأة من الجلسة التجريبية السابقة غير مربوطة بعد، نربطها بحسابه تلقائياً
  if (!orgUser) {
    const { data: unlinkedUser } = await supabase
      .from('org_users')
      .select('*')
      .is('auth_user_id', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (unlinkedUser) {
      const { data: updatedUser } = await supabase
        .from('org_users')
        .update({
          auth_user_id: authUser.id,
          email: authUser.email
        })
        .eq('id', unlinkedUser.id)
        .select()
        .single();

      orgUser = updatedUser || unlinkedUser;
    }
  }

  if (!orgUser) return null;

  const [orgRes, branchRes] = await Promise.all([
    supabase.from('organizations').select('*').eq('id', orgUser.org_id).single(),
    supabase
      .from('branches')
      .select('*')
      .eq('org_id', orgUser.org_id)
      .order('created_at', { ascending: true })
      .limit(1)
      .single()
  ]);

  if (!orgRes.data || !branchRes.data) return null;

  return {
    org: orgRes.data,
    branch: branchRes.data,
    orgUser
  };
}