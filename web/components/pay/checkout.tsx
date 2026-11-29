'use client';
import { CardElement, useElements, useStripe } from '@stripe/react-stripe-js';
import type { PaymentRequest, PaymentRequestPaymentMethodEvent, Stripe } from '@stripe/stripe-js';
import { CreditCard, Loader2, Lock, Smartphone } from 'lucide-react';
import { useTheme } from 'next-themes';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert } from '@/components/ui/primitives';
import { serverMessage, useI18n } from '@/lib/i18n';
import { ACCOUNT_COUNTRY, CURRENCY, Invoice, paidReceipt, publishableKey, Receipt, receiptAfterSuccess, rememberPaid, startPayment } from '@/lib/invoice';
import { cn } from '@/lib/utils';

type Wallet = 'apple' | 'google';
// text: our server's message (translated for display). Otherwise it is Stripe's own, already localised.
class ServerError extends Error {}

// Mounted directly (as the current page does): each button gets its own Stripe elements group.
function WalletButton({ stripe, request, dark }: { stripe: Stripe; request: PaymentRequest; dark: boolean }) {
  const { lang } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Newer type definitions no longer list this element; Stripe.js still provides it.
    type ButtonElements = { create(type: 'paymentRequestButton', options: object): { mount(el: HTMLElement): void; destroy(): void } };
    const button = (stripe.elements({ locale: lang }) as unknown as ButtonElements).create('paymentRequestButton', {
      paymentRequest: request,
      style: { paymentRequestButton: { type: 'default', theme: dark ? 'light' : 'dark', height: '52px' } },
    });
    button.mount(box.current!);
    return () => button.destroy();
  }, [stripe, request, dark, lang]);
  return <div ref={box} className="overflow-hidden rounded-xl" />;
}

export function Checkout({ invoice, onPaid }: { invoice: Invoice; onPaid: (r: Receipt) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const { t, lang } = useI18n();
  const dark = useTheme().resolvedTheme === 'dark';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ server: boolean; message: string } | null>(null);
  const [focused, setFocused] = useState(false);
  const [wallet, setWallet] = useState<{ id: Wallet; request: PaymentRequest } | null>(null);
  const [method, setMethod] = useState<'card' | Wallet>('card');
  const [note, setNote] = useState('');
  const finish = useRef(onPaid);
  finish.current = onPaid;

  const done = (receipt: Receipt) => { rememberPaid(invoice, receipt); finish.current(receipt); };
  const show = (err: unknown) => setError({ server: err instanceof ServerError, message: (err as Error).message });

  async function payByCard(e: React.FormEvent) {
    e.preventDefault();
    const card = elements?.getElement(CardElement);
    if (!stripe || !card || busy) return;
    setBusy(true);
    setError(null);
    try {
      const data = await startPayment(invoice);
      if (data.paid) { const r = await paidReceipt(invoice); if (r) return done(r); }
      if (data.error) throw new ServerError(data.error);
      const result = await stripe.confirmCardPayment(data.clientSecret!, { payment_method: { card } });
      if (result.error) throw new Error(result.error.message);
      if (result.paymentIntent?.status === 'succeeded') return done(await receiptAfterSuccess(invoice, result.paymentIntent));
      throw new ServerError('لم تكتمل عملية الدفع، حاول مرة أخرى');
    } catch (err) {
      // The invoice may have been paid meanwhile (another tab or device).
      const r = await paidReceipt(invoice);
      if (r) return done(r);
      show(err);
      setBusy(false);
    }
  }

  // Apple Pay / Google Pay: offered only when this device and browser have a wallet.
  useEffect(() => {
    if (!stripe) return;
    let active = true;
    const request = stripe.paymentRequest({
      country: ACCOUNT_COUNTRY,
      currency: CURRENCY,
      total: { label: `فاتورة ${invoice.number} — كيال الكويت`, amount: invoice.amountFils },
      disableWallets: ['link'],
    });

    const onMethod = async (ev: PaymentRequestPaymentMethodEvent) => {
      setError(null);
      let sheetClosed = false;
      const closeSheet = (result: 'success' | 'fail') => { sheetClosed = true; ev.complete(result); };
      try {
        const data = await startPayment(invoice);
        if (data.paid) {
          const r = await paidReceipt(invoice);
          if (r) { closeSheet('success'); return done(r); }
        }
        if (data.error) throw new ServerError(data.error);
        const first = await stripe.confirmCardPayment(data.clientSecret!, { payment_method: ev.paymentMethod.id }, { handleActions: false });
        if (first.error) throw new Error(first.error.message);
        let intent = first.paymentIntent!;
        closeSheet('success');
        if (intent.status === 'requires_action') {
          const after = await stripe.confirmCardPayment(data.clientSecret!);
          if (after.error) throw new Error(after.error.message);
          intent = after.paymentIntent!;
        }
        if (intent.status !== 'succeeded') throw new ServerError('لم تكتمل عملية الدفع، حاول مرة أخرى');
        done(await receiptAfterSuccess(invoice, intent));
      } catch (err) {
        const r = await paidReceipt(invoice);
        if (r) { if (!sheetClosed) closeSheet('success'); return done(r); }
        if (!sheetClosed) closeSheet('fail');
        show(err);
      }
    };

    request.canMakePayment().then((available) => {
      if (!active) return;
      if (invoice.debug) {
        const apple = (window as unknown as { ApplePaySession?: { canMakePayments(): boolean } }).ApplePaySession;
        setNote(`host=${location.hostname}\nApplePaySession=${Boolean(apple)}\ncanMakePayments=${apple ? apple.canMakePayments() : '-'}\ncanMakePayment=${JSON.stringify(available)}\nkey=${publishableKey().slice(0, 8)}`);
      }
      if (!available || !(available.applePay || available.googlePay)) return;
      const id: Wallet = available.applePay ? 'apple' : 'google';
      request.on('paymentmethod', onMethod);
      setWallet({ id, request });
      setMethod(id);
    }).catch((err) => { if (active && invoice.debug) setNote('canMakePayment error: ' + err.message); });

    return () => { active = false; request.off('paymentmethod', onMethod); setWallet(null); setMethod('card'); };
    // done/show only use stable refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stripe, invoice]);

  const walletName = wallet?.id === 'apple' ? 'Apple Pay' : 'Google Pay (Google Wallet)';

  return (
    <div>
      {note && <pre dir="ltr" className="mb-4 rounded-xl border bg-accent p-3 text-xs whitespace-pre-wrap">{note}</pre>}
      {wallet && stripe && (
        <>
          <WalletButton stripe={stripe} request={wallet.request} dark={dark} />
          <div className="my-5 flex items-center gap-3 text-sm font-bold text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">{t('or')}</div>
        </>
      )}
      <form onSubmit={payByCard}>
        {wallet && (
          <fieldset className="mb-4 space-y-2">
            <legend className="mb-2 font-extrabold">{t('paymentMethod')}</legend>
            {([['card', t('bankCard'), CreditCard], [wallet.id, walletName, Smartphone]] as const).map(([value, name, Icon]) => (
              <label key={value} className={cn('flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 font-bold has-focus-visible:ring-2 has-focus-visible:ring-ring', method === value && 'border-gold bg-accent text-accent-foreground')}>
                <input type="radio" name="method" value={value} checked={method === value} onChange={() => { setMethod(value); setError(null); }} className="size-4 accent-[var(--ring)]" />
                <Icon aria-hidden="true" className="size-5" /><span>{name}</span>
              </label>
            ))}
          </fieldset>
        )}
        {/* The card field stays mounted while a wallet is selected, so typed details are not lost. */}
        <div hidden={method !== 'card'}>
          <div id="card-label" className="mb-1.5 text-sm font-bold">{t('cardDetails')}</div>
          <div role="group" aria-labelledby="card-label" dir="ltr" className={cn('rounded-xl border border-input bg-card px-3.5 py-4', focused && 'ring-2 ring-ring')}>
            <CardElement onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onChange={(e) => setError(e.error ? { server: false, message: e.error.message } : null)}
              options={{ hidePostalCode: true, style: {
                base: { fontFamily: 'Tajawal, sans-serif', fontSize: '16px', color: dark ? '#f5f1e6' : '#14120d', iconColor: dark ? '#e5c56d' : '#805f0c', '::placeholder': { color: dark ? '#948d7d' : '#6f6959' } },
                invalid: { color: dark ? '#ff9a8f' : '#ad2118' },
              } }} />
          </div>
          <Button type="submit" size="lg" className="mt-4 w-full" disabled={!stripe || busy}>
            {busy && <Loader2 aria-hidden="true" className="animate-spin" />}
            {busy ? t('paying') : t('payAmount', { amount: invoice.amountKwd.toFixed(3) })}
          </Button>
        </div>
        {wallet && stripe && method !== 'card' && <WalletButton stripe={stripe} request={wallet.request} dark={dark} />}
        {error && <Alert tone="error" className="mt-3">{error.server ? serverMessage(error.message, t) : <span lang={lang}>{error.message}</span>}</Alert>}
        <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground"><Lock aria-hidden="true" className="size-3.5 shrink-0" />{t('secure')}</p>
      </form>
    </div>
  );
}
