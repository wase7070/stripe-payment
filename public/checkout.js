// Publishable keys are public by design. Local testing uses test mode; the live site uses live mode.
const IS_LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const PUBLISHABLE_KEY = IS_LOCAL
  ? 'pk_test_51UKmaIGZEgfaDvy0k78xwZ7Cl5R3WL4i3mHrbymeZR8CQ7XuShNjfKp1oR7szCATlXBzLaeRdur6UDnX6Q9ue7RA003LMg7CEd'
  : 'pk_live_51UKmaIGZEgfaDvy0MpwEPf6crHSs9HlymVaK6xw7SgLbZ9EqbVggdDDbFCKbZlIJBDM8olwBWqNuNsL2bK2l3CJO00bckjySwd';

const CURRENCY = 'kwd';
const $ = (id) => document.getElementById(id);

const params = new URLSearchParams(location.search);
const AMOUNT_STR = params.get('amount');
const amountKwd = parseFloat(AMOUNT_STR);
const SIG = params.get('sig');
const INVOICE_NUMBER = params.get('inv');
const AMOUNT_FILS = Number.isFinite(amountKwd) && amountKwd > 0 ? Math.round(amountKwd * 1000) : null;
const LOCAL_KEY = 'kayal_paid_' + INVOICE_NUMBER;

function show(view) {
  ['loading', 'invalid-view', 'pay-view', 'paid-view'].forEach((id) => { $(id).hidden = id !== view; });
}

function fmtKwd(fils) { return (fils / 1000).toFixed(3) + ' د.ك'; }

function fmtDate(ms) {
  try {
    return new Date(ms).toLocaleString('ar-KW', {
      year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch (e) { return new Date(ms).toLocaleString(); }
}

function showPaid(r) {
  $('r-amount').textContent = fmtKwd(r.amountFils || AMOUNT_FILS);
  $('r-invoice').textContent = INVOICE_NUMBER;
  $('r-payment').textContent = r.paymentId || '—';
  if (r.card && r.card.last4) {
    $('r-card').textContent = (r.card.brand || '').toUpperCase() + ' •••• ' + r.card.last4;
  } else {
    $('r-card-row').hidden = true;
  }
  $('r-date').textContent = fmtDate(r.paidAt || Date.now());
  show('paid-view');
}

function rememberPaid(r) {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(r)); } catch (e) {}
}
function recallPaid() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch (e) { return null; }
}

async function fetchStatus() {
  const q = new URLSearchParams({ amount: AMOUNT_STR, inv: INVOICE_NUMBER, sig: SIG });
  const res = await fetch('/invoice-status?' + q.toString());
  return res.json();
}

const CLOSED_TEXT = {
  refunded: 'استُرد مبلغ هذه الفاتورة. للاستفسار تواصل مع كيال الكويت',
  partially_refunded: 'استُرد جزء من مبلغ هذه الفاتورة. للاستفسار تواصل مع كيال الكويت',
  disputed: 'يوجد اعتراض على دفعة هذه الفاتورة. للاستفسار تواصل مع كيال الكويت',
};
const PROCESSING_TEXT = 'الدفع قيد المعالجة. لا تُعد المحاولة، وحدّث الصفحة بعد قليل';

// A refunded, disputed or still-processing invoice: no card form and no "paid" receipt.
function showClosed(status) {
  if (!status.closed && !status.processing) return false;
  try { localStorage.removeItem(LOCAL_KEY); } catch (e) {}
  $('invalid-view').querySelector('p').textContent = status.processing ? PROCESSING_TEXT : (CLOSED_TEXT[status.state] || 'هذه الفاتورة مغلقة');
  show('invalid-view');
  return true;
}

async function showIfPaid() {
  try {
    const s = await fetchStatus();
    if (showClosed(s)) return true;
    if (!s.paid) return false;
    rememberPaid(s);
    showPaid(s);
    return true;
  } catch (_) { return false; }
}

let stripe, card;
function mountCard() {
  stripe = Stripe(PUBLISHABLE_KEY, { locale: 'ar' });
  const elements = stripe.elements({
    fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Tajawal:wght@500&display=swap' }],
  });
  card = elements.create('card', {
    hidePostalCode: true,
    style: {
      base: {
        fontFamily: 'Tajawal, sans-serif', fontSize: '17px', color: '#1c2433',
        '::placeholder': { color: '#9aa3b5' },
      },
      invalid: { color: '#c62828' },
    },
  });
  card.mount('#card-element');
}

async function init() {
  if (!AMOUNT_FILS || !SIG || !INVOICE_NUMBER) { show('invalid-view'); return; }
  $('amount-display').textContent = amountKwd.toFixed(3);
  $('invoice-display').textContent = INVOICE_NUMBER;
  $('submit').textContent = 'ادفع ' + amountKwd.toFixed(3) + ' د.ك';

  try {
    const status = await fetchStatus();
    if (status.error) {
      // Only "رابط غير صالح" means a bad link; otherwise the check itself failed.
      if (status.error !== 'رابط غير صالح') {
        const saved = recallPaid();
        if (saved) { showPaid(saved); return; }
        $('invalid-view').querySelector('p').textContent = 'تعذر التحقق من الفاتورة، حدّث الصفحة بعد قليل';
      }
      show('invalid-view');
      return;
    }
    if (showClosed(status)) return;
    if (status.paid) { rememberPaid(status); showPaid(status); return; }
  } catch (e) {
    // Server unreachable: fall back to what this device already knows.
  }
  const local = recallPaid();
  if (local) { showPaid(local); return; }

  mountCard();
  show('pay-view');
}

$('payment-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = $('submit');
  const msg = $('message');
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'جاري الدفع…';
  msg.textContent = '';

  try {
    const res = await fetch('/create-payment-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: AMOUNT_FILS, invoiceNumber: INVOICE_NUMBER, sig: SIG, currency: CURRENCY }),
    });
    const data = await res.json();
    if (data.paid && (await showIfPaid())) return;
    if (data.error) throw new Error(data.error);

    const { error, paymentIntent } = await stripe.confirmCardPayment(data.clientSecret, {
      payment_method: { card },
    });
    if (error) throw new Error(error.message);

    if (paymentIntent && paymentIntent.status === 'succeeded') {
      let receipt = {
        paid: true,
        amountFils: paymentIntent.amount,
        paymentId: paymentIntent.id,
        paidAt: Date.now(),
      };
      try { const s = await fetchStatus(); if (s.paid) receipt = s; } catch (_) {}
      rememberPaid(receipt);
      showPaid(receipt);
      return;
    }
    // Still processing is not a failure, and paying again must not be offered.
    if (paymentIntent && paymentIntent.status === 'processing') { showClosed({ processing: true }); return; }
    throw new Error('لم تكتمل عملية الدفع، حاول مرة أخرى');
  } catch (err) {
    // The invoice may have been paid meanwhile (another tab or device).
    if (await showIfPaid()) return;
    msg.textContent = err.message;
    btn.disabled = false;
    btn.textContent = label;
  }
});

init();
