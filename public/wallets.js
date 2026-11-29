// Apple Pay + Google Pay + Card, laid out as a "Payment method" list.
// Loaded AFTER checkout.js and reuses its globals. The card form (including CVC) is not touched.
(function () {
  const ACCOUNT_COUNTRY = 'AE'; // country of the Stripe account
  const view = document.getElementById('pay-view');
  let started = false;

  // Add &debug=1 to an invoice link to show wallet diagnostics on the page.
  const DEBUG = new URLSearchParams(location.search).get('debug') === '1';
  function debugNote(text) {
    if (!DEBUG) return;
    const box = document.createElement('pre');
    box.style.cssText = 'direction:ltr;white-space:pre-wrap;font:12px monospace;background:#fff8e1;' +
      'border:1px solid #c9a14a;border-radius:10px;padding:10px;margin:0 0 14px';
    box.textContent = text.split(' | ').join('\n');
    view.insertBefore(box, view.firstChild);
  }

  const CSS = `
    #wl-express,#wl-selected{border-radius:14px;overflow:hidden;box-shadow:0 10px 24px rgba(11,31,58,.22)}
    .wl-or{display:flex;align-items:center;gap:14px;color:#a8873f;font-size:13px;font-weight:700;margin:22px 0}
    .wl-or:before,.wl-or:after{content:'';flex:1;height:1px;background:linear-gradient(90deg,transparent,#d9bd78,transparent)}
    .wl-title{font-weight:800;color:#0b1f3a;margin:0 0 12px}
    .wl-list{display:grid;gap:10px;margin-bottom:18px}
    .wl-row{display:flex;align-items:center;gap:12px;padding:16px;cursor:pointer;background:#fff;
      border:1.5px solid #e6e9f0;border-radius:16px;transition:border-color .2s,box-shadow .2s,background .2s}
    .wl-row.is-on{border-color:#c9a14a;background:linear-gradient(135deg,#fffdf7,#fbf4e2);box-shadow:0 8px 22px rgba(201,161,74,.22)}
    .wl-row input{appearance:none;-webkit-appearance:none;flex:none;width:22px;height:22px;margin:0;border-radius:50%;
      border:2px solid #c3c9d6;background:#fff;transition:border .15s}
    .wl-row input:checked{border:7px solid #0b1f3a;box-shadow:0 0 0 2px #d9bd78}
    .wl-row input:focus-visible{outline:2px solid #c9a14a;outline-offset:3px}
    .wl-name{font-weight:700;color:#0b1f3a}
    .wl-badges{margin-inline-start:auto;display:flex;gap:6px;direction:ltr}
    .wl-badge{min-width:44px;height:28px;padding:0 8px;display:flex;align-items:center;justify-content:center;gap:0;
      border:1px solid #e6e9f0;border-radius:7px;background:#fff;font:800 12px/1 Arial,sans-serif;color:#1c2433}
    .wl-badge.visa{color:#1a1f71;font-style:italic}
    .wl-badge.dark{background:#000;border-color:#000;color:#fff}
    .wl-badge.mc i{width:15px;height:15px;border-radius:50%;background:#eb001b}
    .wl-badge.mc i+i{margin-left:-6px;background:rgba(247,158,27,.92)}`;

  async function startWallets() {
    if (started || view.hidden || !stripe) return;
    started = true;

    const paymentRequest = stripe.paymentRequest({
      country: ACCOUNT_COUNTRY,
      currency: CURRENCY,
      total: { label: 'فاتورة ' + INVOICE_NUMBER + ' — كيال الكويت', amount: AMOUNT_FILS },
      disableWallets: ['link'],
    });

    // null = this device/browser has no wallet: the page stays as it is.
    let available = null;
    try {
      available = await paymentRequest.canMakePayment();
    } catch (err) {
      debugNote('canMakePayment error: ' + err.message);
      return;
    }
    debugNote('host=' + location.hostname + ' | ApplePaySession=' + !!window.ApplePaySession +
      ' | canMakePayments=' + (window.ApplePaySession ? ApplePaySession.canMakePayments() : '-') +
      ' | canMakePayment=' + JSON.stringify(available) + ' | key=' + PUBLISHABLE_KEY.slice(0, 8));
    if (!available || !(available.applePay || available.googlePay)) return;
    const walletId = available.applePay ? 'apple' : 'google';
    const walletName = available.applePay ? 'Apple Pay' : 'Google Pay (Google Wallet)';

    const form = document.getElementById('payment-form');
    const cardLabel = form.querySelector('.field-label');
    const cardBox = document.getElementById('card-element');
    const cardButton = document.getElementById('submit');

    const style = document.createElement('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    // Express button on top, then "or", then the payment method list.
    const top = document.createElement('div');
    top.innerHTML = '<div id="wl-express"></div><div class="wl-or">أو</div>';
    form.parentNode.insertBefore(top, form);

    const row = (value, name, badges) =>
      '<label class="wl-row"><input type="radio" name="wl-method" value="' + value + '">' +
      '<span class="wl-name">' + name + '</span><span class="wl-badges" aria-hidden="true">' + badges + '</span></label>';
    const cardBadges = '<span class="wl-badge visa">VISA</span><span class="wl-badge mc"><i></i><i></i></span>';
    const walletBadge = '<span class="wl-badge dark">' + (available.applePay ? 'Pay' : 'G Pay') + '</span>';
    const list = document.createElement('div');
    list.innerHTML =
      '<div class="wl-title">طريقة الدفع</div><div class="wl-list">' +
      row('card', 'بطاقة بنكية', cardBadges) +
      row(walletId, walletName, walletBadge) +
      '</div>';
    form.insertBefore(list, form.firstChild);

    const walletBox = document.createElement('div');
    walletBox.id = 'wl-selected';
    form.insertBefore(walletBox, cardButton);

    const mountButton = (selector) =>
      stripe.elements({ locale: 'ar' })
        .create('paymentRequestButton', {
          paymentRequest,
          style: { paymentRequestButton: { type: 'default', theme: 'dark', height: '52px' } },
        })
        .mount(selector);
    mountButton('#wl-express');
    mountButton('#wl-selected');

    function select(method) {
      const isCard = method === 'card';
      cardLabel.hidden = !isCard;
      cardBox.style.display = isCard ? '' : 'none';
      cardButton.style.display = isCard ? '' : 'none';
      walletBox.style.display = isCard ? 'none' : '';
      list.querySelector('input[value="' + method + '"]').checked = true;
      list.querySelectorAll('.wl-row').forEach((r) => r.classList.toggle('is-on', r.querySelector('input').checked));
      document.getElementById('message').textContent = '';
    }
    list.addEventListener('change', (e) => select(e.target.value));
    select(walletId);

    paymentRequest.on('paymentmethod', async (ev) => {
      const msg = document.getElementById('message');
      msg.textContent = '';
      let sheetClosed = false;
      const closeSheet = (result) => { sheetClosed = true; ev.complete(result); };

      try {
        const res = await fetch('/create-payment-intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: AMOUNT_FILS, invoiceNumber: INVOICE_NUMBER, sig: SIG, currency: CURRENCY }),
        });
        const data = await res.json();
        if (data.paid && (await showIfPaid())) { closeSheet('success'); return; }
        if (data.error) throw new Error(data.error);

        let { error, paymentIntent } = await stripe.confirmCardPayment(
          data.clientSecret,
          { payment_method: ev.paymentMethod.id },
          { handleActions: false }
        );
        if (error) throw new Error(error.message);
        closeSheet('success');

        if (paymentIntent.status === 'requires_action') {
          const next = await stripe.confirmCardPayment(data.clientSecret);
          if (next.error) throw new Error(next.error.message);
          paymentIntent = next.paymentIntent;
        }
        if (paymentIntent.status === 'processing') { showClosed({ processing: true }); return; }
        if (paymentIntent.status !== 'succeeded') throw new Error('لم تكتمل عملية الدفع، حاول مرة أخرى');

        let receipt = { paid: true, amountFils: paymentIntent.amount, paymentId: paymentIntent.id, paidAt: Date.now() };
        try { const s = await fetchStatus(); if (s.paid) receipt = s; } catch (_) {}
        rememberPaid(receipt);
        showPaid(receipt);
      } catch (err) {
        // The invoice may have been paid meanwhile (another tab or device).
        if (await showIfPaid()) { if (!sheetClosed) closeSheet('success'); return; }
        if (!sheetClosed) closeSheet('fail');
        msg.textContent = err.message;
      }
    });
  }

  // checkout.js shows #pay-view only after the invoice has been validated.
  new MutationObserver(startWallets).observe(view, { attributes: true, attributeFilter: ['hidden'] });
  startWallets();
})();
