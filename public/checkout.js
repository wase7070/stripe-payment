// Replace with your own pk_test_/pk_live_ key.
const stripe = Stripe('pk_test_51UKmaIGZEgfaDvy0k78xwZ7Cl5R3WL4i3mHrbymeZR8CQ7XuShNjfKp1oR7szCATlXBzLaeRdur6UDnX6Q9ue7RA003LMg7CEd');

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

// Amount is set by the merchant via the link's ?amount= query param
// (in KWD, e.g. ?amount=15.750), never typed by the customer.
const CURRENCY = 'kwd';
const params = new URLSearchParams(window.location.search);
const amountKwdStr = params.get('amount');
const amountKwd = parseFloat(amountKwdStr);
const SIG = params.get('sig');
const AMOUNT_FILS = Number.isFinite(amountKwd) && amountKwd > 0
  ? Math.round(amountKwd * 1000)
  : null;

if (AMOUNT_FILS && SIG) {
  amountDisplay.textContent = amountKwd.toFixed(3) + ' د.ك';
} else {
  amountDisplay.textContent = 'رابط غير صالح';
  submitBtn.disabled = true;
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!AMOUNT_FILS || !SIG) return;
  submitBtn.disabled = true;
  messageEl.textContent = '';
  messageEl.className = '';

  try {
    const res = await fetch('/create-payment-intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amount: AMOUNT_FILS, sig: SIG, currency: CURRENCY }),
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
