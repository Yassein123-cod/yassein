import { REGIONS } from '../config/regions.js';

const MONTHLY_DATA = [
  { revenue: 81500, expenses: 35500 },
  { revenue: 89750, expenses: 37200 },
  { revenue: 94500, expenses: 38300 },
  { revenue: 101400, expenses: 39500 },
  { revenue: 109063, expenses: 40500 },
  { revenue: 129130, expenses: 42800 }
];

const INVOICE_DATA = [
  { number: 'INV-1006', branch: 'main', payment: 'cash', service: 'care', subtotal: 24500, items: [
    { name: ['باقة العناية المتكاملة', 'Complete care package'], quantity: 2, price: 10000 },
    { name: ['جلسة عناية إضافية', 'Additional care session'], quantity: 3, price: 1500 }
  ] },
  { number: 'INV-1005', branch: 'second', payment: 'cash', service: 'consultation', subtotal: 18500, items: [
    { name: ['استشارة متخصصة', 'Specialist consultation'], quantity: 5, price: 2500 },
    { name: ['تقرير استشاري', 'Consultation report'], quantity: 3, price: 2000 }
  ] },
  { number: 'INV-1004', branch: 'main', payment: 'card', service: 'care', subtotal: 22130, items: [
    { name: ['باقة العناية المتكاملة', 'Complete care package'], quantity: 2, price: 10000 },
    { name: ['مستلزمات العناية', 'Care supplies'], quantity: 1, price: 2130 }
  ] },
  { number: 'INV-1003', branch: 'main', payment: 'cash', service: 'followup', subtotal: 19000, items: [
    { name: ['باقة المتابعة', 'Follow-up package'], quantity: 2, price: 8000 },
    { name: ['جلسة متابعة', 'Follow-up session'], quantity: 3, price: 1000 }
  ] },
  { number: 'INV-1002', branch: 'second', payment: 'card', service: 'consultation', subtotal: 21000, items: [
    { name: ['استشارة متخصصة', 'Specialist consultation'], quantity: 6, price: 2500 },
    { name: ['تقرير استشاري', 'Consultation report'], quantity: 3, price: 2000 }
  ] },
  { number: 'INV-1001', branch: 'third', payment: 'transfer', service: 'followup', subtotal: 24000, items: [
    { name: ['باقة المتابعة', 'Follow-up package'], quantity: 2, price: 10000 },
    { name: ['جلسة متابعة', 'Follow-up session'], quantity: 4, price: 1000 }
  ] }
];

const SERVICE_NAMES = {
  care: ['خدمات العناية', 'Care services'],
  consultation: ['الجلسات الاستشارية', 'Consultations'],
  followup: ['باقات المتابعة', 'Follow-up packages']
};

const BRANCH_NAMES = {
  SA: { main: ['الفرع الرئيسي - الرياض', 'Main branch - Riyadh'], second: ['فرع الخبر', 'Al Khobar branch'], third: ['فرع جدة', 'Jeddah branch'] },
  EG: { main: ['الفرع الرئيسي - القاهرة', 'Main branch - Cairo'], second: ['فرع الإسكندرية', 'Alexandria branch'], third: ['فرع الجيزة', 'Giza branch'] }
};

const PAYMENT_NAMES = {
  SA: { cash: ['نقدي', 'Cash'], card: ['مدى / فيزا', 'Mada / Visa'], transfer: ['تحويل بنكي / تقسيط', 'Bank transfer / installments'] },
  EG: { cash: ['نقدي', 'Cash'], card: ['شبكة / فيزا', 'Card / Visa'], transfer: ['تحويل بنكي / تقسيط', 'Bank transfer / installments'] }
};

export const demoRound = (value) => Math.round((value + Number.EPSILON) * 100) / 100;

export function createDemoDashboard(market, now) {
  if (!BRANCH_NAMES[market]) throw new Error('Unsupported demo market');
  const taxRate = REGIONS[market].tax_rate / 100;
  const currency = REGIONS[market].currency_code;
  const currencySymbol = REGIONS[market].currency_symbol;
  const months = MONTHLY_DATA.map((data, index) => ({
    ...data,
    profit: data.revenue - data.expenses,
    date: new Date(now.getFullYear(), now.getMonth() - (MONTHLY_DATA.length - 1 - index), 1)
  }));
  const current = months[months.length - 1];
  const previous = months[months.length - 2];
  const invoices = INVOICE_DATA.map((invoice, index) => {
    const tax = demoRound(invoice.subtotal * taxRate);
    return {
      ...invoice,
      branchName: BRANCH_NAMES[market][invoice.branch],
      paymentName: PAYMENT_NAMES[market][invoice.payment],
      date: new Date(now.getFullYear(), now.getMonth(), Math.max(1, now.getDate() - index * 2), 12),
      tax,
      total: demoRound(invoice.subtotal + tax)
    };
  });
  const branches = Object.entries(BRANCH_NAMES[market]).map(([id, name]) => ({
    id, name, revenue: invoices.filter((invoice) => invoice.branch === id).reduce((sum, invoice) => sum + invoice.subtotal, 0)
  }));
  const payments = Object.entries(PAYMENT_NAMES[market]).map(([id, name]) => ({
    id, name, value: invoices.filter((invoice) => invoice.payment === id).reduce((sum, invoice) => sum + invoice.subtotal, 0)
  }));
  const services = Object.entries(SERVICE_NAMES).map(([id, name]) => ({
    id, name, revenue: invoices.filter((invoice) => invoice.service === id).reduce((sum, invoice) => sum + invoice.subtotal, 0)
  })).sort((a, b) => b.revenue - a.revenue);
  const outputTax = demoRound(current.revenue * taxRate);
  const inputTax = demoRound(current.expenses * taxRate);
  const growth = (value, oldValue) => ((value - oldValue) / oldValue) * 100;
  return {
    currency, currencySymbol, taxRate, invoices, months, branches, payments, services, current, previous,
    sales: demoRound(current.revenue + outputTax),
    outputTax, inputTax, taxDue: demoRound(outputTax - inputTax),
    growth: {
      sales: growth(current.revenue, previous.revenue),
      revenue: growth(current.revenue, previous.revenue),
      expenses: growth(current.expenses, previous.expenses),
      profit: growth(current.profit, previous.profit)
    }
  };
}

export function createDemoReports(data, market) {
  const { revenue, expenses, profit } = data.current;
  const profitMargin = Math.floor(profit / revenue * 1000) / 10;
  const expenseRows = [
    { name: ['الرواتب', 'Salaries'], value: 22000 },
    { name: ['الإيجارات', 'Rent'], value: 9000 },
    { name: ['التسويق', 'Marketing'], value: 5000 },
    { name: ['التشغيل', 'Operations'], value: 6800 }
  ];
  const cash = 28000;
  const closingCash = demoRound(data.sales - expenses - data.inputTax);
  const bank = demoRound(closingCash - cash);
  const row = (name, value, base, group) => ({ name, value, base, group });
  const debit = ['مدين', 'Debit'];
  const credit = ['دائن', 'Credit'];
  const branch = ['الفروع', 'Branches'];
  const payment = ['طرق الدفع', 'Payment methods'];
  const sales = ['المبيعات', 'Sales'];
  const balances = ['الأرصدة', 'Balances'];
  return [
    {
      id: 'income', title: ['قائمة الدخل (الأرباح والخسائر)', 'Income statement (profit and loss)'],
      highlights: [
        { name: ['صافي الربح', 'Net profit'], value: profit },
        { name: ['هامش الربح (بالاقتطاع)', 'Profit margin (truncated)'], text: `${profitMargin.toFixed(1)}%` }
      ],
      note: ['هامش الربح مقتطع إلى منزلة عشرية واحدة.', 'Profit margin is truncated to one decimal place.'],
      basis: ['النسبة من الإيرادات قبل الضريبة', 'Percentage of revenue before VAT'],
      rows: [
        row(['الإيرادات قبل الضريبة', 'Revenue before VAT'], revenue, revenue),
        row(['المصروفات التشغيلية', 'Operating expenses'], expenses, revenue),
        { ...row(['صافي الربح', 'Net profit'], profit, revenue), percentage: profitMargin }
      ]
    },
    {
      id: 'vat', title: ['إقرار ضريبة القيمة المضافة', 'VAT return'],
      subtitle: market === 'SA' ? 'ZATCA' : 'ETA',
      highlights: [
        { name: ['ضريبة المخرجات', 'Output VAT'], value: data.outputTax },
        { name: ['ضريبة المدخلات', 'Input VAT'], value: data.inputTax },
        { name: ['صافي الضريبة المستحقة', 'Net VAT due'], value: data.taxDue }
      ],
      note: ['حساب توضيحي بافتراض خصم ضريبة المصروفات بالكامل، وليس إقراراً مقدماً للجهة الضريبية.', 'Illustrative calculation assuming all expense VAT is deductible; not a return filed with the tax authority.'],
      basis: ['النسبة من ضريبة المخرجات', 'Percentage of output VAT'],
      rows: [
        row(['ضريبة المخرجات', 'Output VAT'], data.outputTax, data.outputTax),
        row(['ضريبة المدخلات', 'Input VAT'], data.inputTax, data.outputTax),
        row(['صافي الضريبة المستحقة', 'Net VAT due'], data.taxDue, data.outputTax)
      ]
    },
    {
      id: 'trial', title: ['ميزان المراجعة وكشوف الحسابات', 'Trial balance and account statements'],
      highlights: [
        { name: ['إجمالي المدين', 'Total debits'], value: data.sales },
        { name: ['إجمالي الدائن', 'Total credits'], value: data.sales }
      ],
      note: ['أرصدة افتراضية للفترة بافتراض تحصيل المبيعات وسداد المصروفات وضريبتها.', 'Illustrative period balances assuming sales are collected and expenses and their VAT are paid.'],
      basis: ['النسبة من إجمالي كل جانب', 'Percentage of each side total'],
      rows: [
        row(['النقدية بالصناديق', 'Cash on hand'], cash, data.sales, debit),
        row(['البنوك', 'Bank'], bank, data.sales, debit),
        row(['المصروفات التشغيلية', 'Operating expenses'], expenses, data.sales, debit),
        row(['ضريبة المدخلات', 'Input VAT'], data.inputTax, data.sales, debit),
        row(['الإيرادات', 'Revenue'], revenue, data.sales, credit),
        row(['ضريبة المخرجات', 'Output VAT'], data.outputTax, data.sales, credit)
      ]
    },
    {
      id: 'branches', title: ['تقرير مبيعات الفروع ونقاط البيع', 'Branch and POS sales report'],
      highlights: data.branches.map(({ name, revenue: value }) => ({ name, value })),
      basis: ['النسبة من مبيعات كل مجموعة قبل الضريبة', 'Percentage of each group’s sales before VAT'],
      rows: [
        ...data.branches.map(({ name, revenue: value }) => row(name, value, revenue, branch)),
        ...data.payments.map(({ name, value }) => row(name, value, revenue, payment))
      ]
    },
    {
      id: 'expenses', title: ['تقرير المصروفات التشغيلية', 'Operating expenses report'],
      highlights: expenseRows,
      basis: ['النسبة من المصروفات التشغيلية', 'Percentage of operating expenses'],
      rows: expenseRows.map(({ name, value }) => row(name, value, expenses))
    },
    {
      id: 'cashflow', title: ['ملخص التدفقات النقدية', 'Cash flow summary'],
      highlights: [
        { name: ['النقدية', 'Cash'], value: cash },
        { name: ['البنوك', 'Bank'], value: bank },
        { name: ['الرصيد المتاح', 'Available balance'], value: closingCash }
      ],
      note: ['رصيد افتتاحي افتراضي صفر؛ المبيعات محصلة والمصروفات وضريبتها مسددة.', 'Illustrative zero opening balance; sales are collected and expenses and their VAT are paid.'],
      basis: ['النسبة من المبيعات المحصلة شامل الضريبة', 'Percentage of sales collected including VAT'],
      rows: [
        row(['المبيعات المحصلة', 'Sales collected'], data.sales, data.sales, sales),
        row(['المصروفات المسددة شامل الضريبة', 'Expenses paid including VAT'], demoRound(expenses + data.inputTax), data.sales, sales),
        row(['النقدية بالصناديق', 'Cash on hand'], cash, data.sales, balances),
        row(['البنوك', 'Bank'], bank, data.sales, balances),
        row(['الرصيد النقدي والبنكي المتاح', 'Available cash and bank balance'], closingCash, data.sales, balances)
      ]
    }
  ];
}
