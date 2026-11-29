'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';

export type Lang = 'ar' | 'en';

// [Arabic, English]
const TEXT = {
  brand: ['كيال الكويت', 'Kayal Kuwait'],
  merchantArea: ['لوحة صاحب العمل', 'Owner dashboard'],
  language: ['English', 'العربية'],
  themeLight: ['الوضع الفاتح', 'Light theme'],
  themeDark: ['الوضع الداكن', 'Dark theme'],
  skip: ['انتقل إلى المحتوى', 'Skip to content'],
  navOverview: ['لوحة التحكم', 'Dashboard'],
  navInvoice: ['فاتورة جديدة', 'New invoice'],
  navTransactions: ['الفواتير', 'Invoices'],
  navOrders: ['الطلبات', 'Orders'],
  navMore: ['المزيد', 'More'],
  createInvoice: ['إنشاء فاتورة', 'Create invoice'],
  chSms: ['رسالة قصيرة', 'SMS'],
  chWhatsapp: ['واتساب', 'WhatsApp'],
  chEmail: ['بريد', 'Email'],
  chQr: ['رمز QR', 'QR code'],
  qrSoon: ['رمز QR غير مفعل بعد', 'QR code is not available yet'],
  channel: ['طريقة الإرسال', 'Send by'],
  sendSms: ['إرسال رسالة قصيرة', 'Send as SMS'],
  sendEmail: ['إرسال بالبريد', 'Send by email'],
  advanced: ['خيارات متقدمة', 'Advanced options'],
  advancedHint: ['العملة، المبلغ، الترتيب', 'Currency, amount, order'],
  emptyInvoicesTitle: ['لا توجد فواتير في هذه الفترة', 'No invoices in this period'],
  emptyInvoicesText: ['أنشئ فاتورة وشاركها مع عميلك عبر الرسائل القصيرة أو البريد الإلكتروني أو واتساب. تظهر هنا بعد أن يبدأ العميل دفعها.', 'Create an invoice and share it by SMS, email or WhatsApp. It appears here once the customer starts paying.'],
  mCustomers: ['العملاء', 'Customers'],
  mProducts: ['المنتجات', 'Products'],
  mDeposits: ['الإيداعات', 'Deposits'],
  mLinks: ['روابط الدفع', 'Payment links'],
  mRefunds: ['المبالغ المعادة', 'Refunds'],
  soon: ['غير مفعل بعد', 'Not available yet'],
  ordersOffTitle: ['الطلبات غير مفعلة بعد', 'Orders are not available yet'],
  ordersOffText: ['الموقع لا يسجل طلبات. تحتاج هذه الشاشة إلى ربط قاعدة البيانات.', 'This site does not record orders. This screen needs the database to be connected.'],
  depositsEmpty: ['لا توجد إيداعات في حساب Stripe', 'There are no deposits on the Stripe account'],
  depositsError: ['تعذر جلب الإيداعات من Stripe', 'Could not get deposits from Stripe'],
  depositsNote: ['تحويلات Stripe إلى حسابك البنكي، أحدث 50', 'Stripe transfers to your bank account, latest 50'],
  arrival: ['تاريخ الوصول', 'Arrival date'],
  po_paid: ['مودعة', 'Deposited'],
  po_pending: ['قيد الانتظار', 'Pending'],
  po_in_transit: ['في الطريق', 'On the way'],
  po_canceled: ['ملغاة', 'Canceled'],
  po_failed: ['فشلت', 'Failed'],
  back: ['رجوع', 'Back'],
  logout: ['تسجيل الخروج', 'Sign out'],
  logoutFailed: ['تعذر تسجيل الخروج، حاول مرة أخرى', 'Sign-out failed, try again'],
  loginTitle: ['دخول صاحب العمل', 'Owner sign-in'],
  loginHint: ['أدخل كلمة المرور لعرض الرصيد وإنشاء الفواتير', 'Enter your password to see balances and create invoices'],
  password: ['كلمة المرور', 'Password'],
  username: ['اسم المستخدم', 'User name'],
  otpCode: ['رمز تطبيق المصادقة (6 أرقام)', 'Authenticator code (6 digits)'],
  errCredentials: ['بيانات الدخول غير صحيحة', 'The sign-in details are not correct'],
  errTooMany: ['طلبات كثيرة، حاول بعد قليل', 'Too many requests, try again shortly'],
  errForbidden: ['ليس لديك صلاحية لهذا الإجراء', 'You do not have permission for this'],
  showPassword: ['إظهار كلمة المرور', 'Show password'],
  hidePassword: ['إخفاء كلمة المرور', 'Hide password'],
  signIn: ['دخول', 'Sign in'],
  signingIn: ['جاري الدخول…', 'Signing in…'],
  loading: ['جاري التحميل…', 'Loading…'],
  retry: ['إعادة المحاولة', 'Try again'],
  refresh: ['تحديث', 'Refresh'],
  errNetwork: ['تعذر الاتصال بالخادم', 'Could not reach the server'],
  errGeneric: ['حدث خطأ، حاول مرة أخرى', 'Something went wrong, try again'],
  errPassword: ['كلمة المرور غير صحيحة', 'Wrong password'],
  errLocked: ['محاولات كثيرة، حاول بعد ربع ساعة', 'Too many attempts, try again in 15 minutes'],
  errNoPassword: ['لم يتم ضبط كلمة مرور المالك على الخادم', 'The owner password is not set on the server'],
  errAmount: ['اكتب مبلغاً صحيحاً', 'Enter a valid amount'],
  errAmountStep: ['المبلغ غير مقبول للدفع: الخانة الثالثة بعد الفاصلة يجب أن تكون صفراً (مثل 1.230)', 'This amount cannot be charged: the third decimal must be zero (e.g. 1.230)'],
  errBadLink: ['رابط غير صالح أو تم التلاعب به', 'This link is invalid or was altered'],
  errAlreadyPaid: ['هذه الفاتورة مدفوعة بالفعل', 'This invoice is already paid'],
  errBusy: ['توجد عملية دفع جارية لهذه الفاتورة. انتظر قليلاً ثم حدّث الصفحة', 'A payment for this invoice is in progress. Wait a moment, then reload'],
  errStart: ['تعذر بدء الدفع، حاول بعد قليل', 'The payment could not start, try again shortly'],
  errIncomplete: ['لم تكتمل عملية الدفع، حاول مرة أخرى', 'The payment was not completed, try again'],
  available: ['الرصيد المتاح', 'Available balance'],
  pendingBalance: ['الرصيد المعلق', 'Pending balance'],
  balanceSource: ['من حساب Stripe، بعملة الرصيد كما هي', 'From your Stripe account, in the balance currency'],
  balanceError: ['تعذر جلب الرصيد من Stripe', 'Could not get the balance from Stripe'],
  testMode: ['وضع تجريبي', 'Test mode'],
  period: ['الفترة', 'Period'],
  days: ['{n} يوم', '{n} days'],
  collected: ['المحصّل', 'Collected'],
  collectedHint: ['المستلم بعد خصم المسترد، دون المعترض عليه', 'Received minus refunds, excluding disputed'],
  errAmountMin: ['المبلغ أقل من الحد الأدنى ({n} د.ك)', 'The amount is below the minimum ({n} KWD)'],
  errAmountMax: ['المبلغ أكبر من الحد الأعلى ({n} د.ك)', 'The amount is above the maximum ({n} KWD)'],
  paidCount: ['عمليات ناجحة', 'Successful payments'],
  unfinishedCount: ['غير مدفوعة', 'Unpaid'],
  refundedTotal: ['المسترد', 'Refunded'],
  currency: ['العملة', 'Currency'],
  chartDaily: ['التحصيل اليومي', 'Daily collections'],
  chartStatus: ['العمليات حسب الحالة', 'Payments by status'],
  chartNote: ['حسب تاريخ بدء العملية، بالتوقيت المحلي', 'By the date each payment started, local time'],
  chartTable: ['عرض أرقام الرسم', 'Show chart numbers'],
  date: ['التاريخ', 'Date'],
  count: ['العدد', 'Count'],
  recent: ['أحدث العمليات', 'Latest payments'],
  viewAll: ['عرض الكل', 'View all'],
  scopeNote: ['تظهر هنا الفواتير التي بدأ العميل دفعها فقط. الروابط التي لم يبدأ دفعها لا تُحفظ.', 'Only invoices a customer started paying appear here. Links never used for payment are not stored.'],
  truncated: ['تعرض الأرقام أحدث {n} عملية فقط في هذه الفترة.', 'Figures cover only the latest {n} payments in this period.'],
  search: ['البحث في الفواتير', 'Search invoices'],
  status: ['الحالة', 'Status'],
  all: ['الكل', 'All'],
  minAmount: ['أقل مبلغ', 'Min amount'],
  maxAmount: ['أعلى مبلغ', 'Max amount'],
  clearFilters: ['مسح الفلاتر', 'Clear filters'],
  results: ['{n} نتيجة', '{n} results'],
  invoice: ['الفاتورة', 'Invoice'],
  amount: ['المبلغ', 'Amount'],
  card: ['البطاقة', 'Card'],
  paymentId: ['رقم العملية', 'Payment ID'],
  sortNewest: ['الأحدث أولاً', 'Newest first'],
  sortOldest: ['الأقدم أولاً', 'Oldest first'],
  sortHigh: ['الأعلى مبلغاً', 'Highest amount'],
  sortLow: ['الأقل مبلغاً', 'Lowest amount'],
  sort: ['الترتيب', 'Sort'],
  previous: ['السابق', 'Previous'],
  next: ['التالي', 'Next'],
  pageOf: ['صفحة {a} من {b}', 'Page {a} of {b}'],
  exportEmptyTitle: ['لا توجد عمليات', 'No payments'],
  emptyPeriod: ['لا توجد عمليات في هذه الفترة', 'No payments in this period'],
  emptyFilter: ['لا توجد نتائج تطابق البحث', 'Nothing matches your search'],
  st_succeeded: ['مدفوعة', 'Paid'],
  st_refunded: ['مستردة', 'Refunded'],
  st_partial: ['مستردة جزئياً', 'Partly refunded'],
  st_disputed: ['معترض عليها', 'Disputed'],
  st_processing: ['قيد المعالجة', 'Processing'],
  st_unfinished: ['غير مدفوعة', 'Unpaid'],
  st_canceled: ['ملغاة', 'Canceled'],
  newInvoice: ['إنشاء فاتورة', 'Create invoice'],
  newInvoiceHint: ['حدد المبلغ بالدينار الكويتي، ثم أرسل الرابط للعميل', 'Set the amount in Kuwaiti dinars, then send the link to the customer'],
  amountKwd: ['المبلغ', 'Amount'],
  amountHelp: ['حتى ثلاث خانات، والثالثة صفر. مثال: 12.500', 'Up to three decimals, the third being zero. Example: 12.500'],
  kwd: ['د.ك', 'KWD'],
  createLink: ['إنشاء رابط الدفع', 'Create payment link'],
  creating: ['جاري الإنشاء…', 'Creating…'],
  linkReady: ['الرابط جاهز', 'Your link is ready'],
  message: ['رسالة العميل', 'Customer message'],
  messageBody: ['فاتورة من كيال الكويت، رقم {inv}، بمبلغ {amount} د.ك،\nاضغط للدفع:\n{url}', 'Invoice from Kayal Kuwait, no. {inv}, amount {amount} KWD.\nPay here:\n{url}'],
  copy: ['نسخ الرسالة', 'Copy message'],
  copied: ['تم النسخ', 'Copied'],
  copyFailed: ['انسخ الرسالة يدوياً من المربع', 'Copy the message from the box manually'],
  whatsapp: ['إرسال واتساب', 'Send on WhatsApp'],
  openInvoice: ['فتح صفحة الفاتورة', 'Open invoice page'],
  eInvoice: ['فاتورة إلكترونية', 'Electronic invoice'],
  invoiceAmount: ['مبلغ الفاتورة', 'Invoice amount'],
  loadingInvoice: ['جاري تحميل الفاتورة…', 'Loading your invoice…'],
  invalidLink: ['هذا الرابط غير صالح', 'This link is not valid'],
  checkFailed: ['تعذر التحقق من الفاتورة، حدّث الصفحة بعد قليل', 'The invoice could not be checked, reload shortly'],
  invoiceNumber: ['رقم الفاتورة', 'Invoice number'],
  payee: ['الجهة', 'Payee'],
  cardDetails: ['بيانات البطاقة', 'Card details'],
  payAmount: ['ادفع {amount} د.ك', 'Pay {amount} KWD'],
  paying: ['جاري الدفع…', 'Paying…'],
  secure: ['دفع آمن ومشفّر — لا نحتفظ ببيانات بطاقتك', 'Secure, encrypted payment — we never keep your card details'],
  paymentMethod: ['طريقة الدفع', 'Payment method'],
  bankCard: ['بطاقة بنكية', 'Bank card'],
  or: ['أو', 'or'],
  paidTitle: ['تم الدفع بنجاح', 'Payment successful'],
  paidThanks: ['شكراً لك، تم استلام المبلغ', 'Thank you, your payment was received'],
  paidAmount: ['المبلغ المدفوع', 'Amount paid'],
  paidDate: ['تاريخ الدفع', 'Payment date'],
  keepReceipt: ['يمكنك الاحتفاظ بهذه الصفحة كإيصال للدفع', 'You can keep this page as your receipt'],
  stripeFailed: ['تعذر تحميل نموذج الدفع، حدّث الصفحة', 'The payment form did not load, reload the page'],
} satisfies Record<string, [string, string]>;

export type Key = keyof typeof TEXT;
type T = (key: Key, values?: Record<string, string | number>) => string;

// The server answers in Arabic; these map its known messages so English stays English.
const SERVER_KEYS: Key[] = ['errCredentials', 'errTooMany', 'errForbidden', 'errPassword', 'errLocked', 'errNoPassword', 'errAmountStep', 'errBadLink', 'errAlreadyPaid', 'errBusy', 'errStart', 'errIncomplete'];
export function serverMessage(message: string | undefined, t: T): string {
  if (!message) return t('errGeneric');
  const key = SERVER_KEYS.find((k) => TEXT[k][0] === message);
  if (key) return t(key);
  const limit = /^المبلغ (أقل من الحد الأدنى|أكبر من الحد الأعلى) \(([\d.]+) د\.ك\)$/.exec(message);
  if (limit) return t(limit[1].startsWith('أقل') ? 'errAmountMin' : 'errAmountMax', { n: limit[2] });
  return message === 'مبلغ غير صالح' ? t('errAmount') : t('errGeneric');
}

const Context = createContext<{ lang: Lang; t: T; toggle: () => void }>(null!);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLang] = useState<Lang>('ar');
  useEffect(() => {
    try { if (localStorage.getItem('kayal_lang') === 'en') setLang('en'); } catch {}
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  }, [lang]);
  const toggle = useCallback(() => {
    setLang((current) => {
      const next = current === 'ar' ? 'en' : 'ar';
      try { localStorage.setItem('kayal_lang', next); } catch {}
      return next;
    });
  }, []);
  const t = useCallback<T>((key, values) => {
    let text: string = TEXT[key][lang === 'ar' ? 0 : 1];
    for (const [name, value] of Object.entries(values || {})) text = text.split(`{${name}}`).join(String(value));
    return text;
  }, [lang]);
  return <Context.Provider value={{ lang, t, toggle }}>{children}</Context.Provider>;
}

export const useI18n = () => useContext(Context);
