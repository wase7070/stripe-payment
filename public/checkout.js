// Live publishable key — safe to be public (matches the live secret key on the server).
const stripe = Stripe('pk_live_51UKmaIGZEgfaDvy0MpwEPf6crHSs9HlymVaK6xw7SgLbZ9EqbVggdDDbFCKbZlIJBDM8olwBWqNuNsL2bK2l3CJO00bckjySwd');

const elements = stripe.elements();

// Single combined card field: number + expiry + CVC only.
// hidePostalCode removes the ZIP/postal field that Stripe shows by default.
const card = elements.create('card', {
  hidePostalCode: true,
  style: {
    base: { fontSize: '16px', color: '#32325d' },
  },
});
card.mount('#card-element');

const form = document.getElementById('payment-form');
const submitBtn = document.getElementById('submit');
const messageEl = document.getElementById('message');
const amountDisplay = document.getElementById('amount-display');
const invoiceDisplay = document.getElementById('invoice-display');
const statusBadge = document.getElementById('status-badge');

// Amount + invoice number are set by the merchant via the link's query params
// (?amount=15.750&inv=...&sig=...), never typed by the customer.
const CURRENCY = 'kwd';
const params = new URLSearchParams(window.location.search);
const amountKwdStr = params.get('amount');
const amountKwd = parseFloat(amountKwdStr);
const SIG = params.get('sig');
const INVOICE_NUMBER = params.get('inv');
const AMOUNT_FILS = Number.isFinite(amountKwd) && amountKwd > 0
  ? Math.round(amountKwd * 1000)
  : null;

if (AMOUNT_FILS && SIG && INVOICE_NUMBER) {
  amountDisplay.textContent = amountKwd.toFixed(3) + ' د.ك';
  invoiceDisplay.textContent = INVOICE_NUMBER;
} else {
  amountDisplay.textContent = 'رابط غير صالح';
  invoiceDisplay.textContent = '-';
  submitBtn.disabled = true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!AMOUNT_FILS || !SIG || !INVOICE_NUMBER) return;
  submitBtn.disabled = true;
  messageEl.textContent = '';
  messageEl.className = '';

  try {
    const res = await fetch('/create-payment-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: AMOUNT_FILS,
        invoiceNumber: INVOICE_NUMBER,
        sig: SIG,
        currency: CURRENCY,
      }),
    });
    const { clientSecret, error: serverError } = await res.json();
    if (serverError) throw new Error(serverError);

    const { error, paymentIntent } = await stripe.confirmCardPayment(clientSecret, {
      payment_method: { card },
    });

    if (error) {
      messageEl.textContent = error.message;
      messageEl.className = 'error';
    } else if (paymentIntent && paymentIntent.status === 'succeeded') {
      messageEl.textContent = 'تم الدفع بنجاح';
      messageEl.className = 'success';
      statusBadge.textContent = 'مدفوع';
      statusBadge.classList.add('paid');
      document.getElementById('card-element').style.display = 'none';
      submitBtn.style.display = 'none';
      form.reset();
      card.clear();
    }
  } catch (err) {
    messageEl.textContent = err.message;
    messageEl.className = 'error';
  } finally {
    submitBtn.disabled = false;
  }
});
