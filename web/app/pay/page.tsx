'use client';
import { Elements } from '@stripe/react-stripe-js';
import { loadStripe } from '@stripe/stripe-js/pure';
import type { Stripe } from '@stripe/stripe-js';
import { Check, Instagram } from '@/components/pay/icons';
import { useEffect, useState } from 'react';
import { Checkout } from '@/components/pay/checkout';
import { Brand, Toolbar } from '@/components/toolbar';
import { Button } from '@/components/ui/button';
import { Alert, Card, Skeleton } from '@/components/ui/primitives';
import { useI18n } from '@/lib/i18n';
import { formatDate } from '@/lib/money';
import { fetchStatus, Invoice, publishableKey, readInvoice, recallPaid, Receipt, rememberPaid } from '@/lib/invoice';

type View = { name: 'loading' } | { name: 'invalid'; checkFailed?: boolean } | { name: 'pay' } | { name: 'paid'; receipt: Receipt };
const INSTAGRAM = 'https://www.instagram.com/kiaaal.qs/?hl=ar';

export default function PayPage() {
  const { t, lang } = useI18n();
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [view, setView] = useState<View>({ name: 'loading' });
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [stripeFailed, setStripeFailed] = useState(false);

  useEffect(() => { document.title = lang === 'ar' ? 'فاتورة من كيال' : 'Invoice from Kayal'; }, [lang]);

  useEffect(() => {
    const found = readInvoice(location.search);
    setInvoice(found);
    if (!found) { setView({ name: 'invalid' }); return; }
    (async () => {
      try {
        const status = await fetchStatus(found);
        if (status.error) {
          // Only "رابط غير صالح" means a bad link; otherwise the check itself failed.
          if (status.error !== 'رابط غير صالح') {
            const saved = recallPaid(found);
            setView(saved ? { name: 'paid', receipt: saved } : { name: 'invalid', checkFailed: true });
          } else setView({ name: 'invalid' });
          return;
        }
        if (status.paid) { rememberPaid(found, status); setView({ name: 'paid', receipt: status }); return; }
      } catch {
        // Server unreachable: fall back to what this device already knows.
      }
      const local = recallPaid(found);
      setView(local ? { name: 'paid', receipt: local } : { name: 'pay' });
    })();
  }, []);

  // Stripe.js is fetched only when there is something to pay.
  useEffect(() => {
    if (view.name !== 'pay' || stripe) return;
    loadStripe(publishableKey()).then((s) => (s ? setStripe(s) : setStripeFailed(true))).catch(() => setStripeFailed(true));
  }, [view.name, stripe]);

  const receipt = view.name === 'paid' ? view.receipt : null;
  const rows: [string, string][] = receipt && invoice ? [
    [t('paidAmount'), `${((receipt.amountFils || invoice.amountFils) / 1000).toFixed(3)} ${t('kwd')}`],
    [t('invoiceNumber'), invoice.number],
    [t('paymentId'), receipt.paymentId || '—'],
    ...(receipt.card?.last4 ? [[t('card'), `${(receipt.card.brand || '').toUpperCase()} •••• ${receipt.card.last4}`] as [string, string]] : []),
    [t('paidDate'), formatDate(receipt.paidAt || Date.now(), lang)],
  ] : [];

  return (
    <div className="min-h-dvh px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-10 [background:radial-gradient(60rem_16rem_at_50%_-2rem,rgb(212_175_55/.28),transparent_70%),linear-gradient(180deg,#0b0b0c_0,#0b0b0c_15rem,var(--background)_15rem)]">
      <header className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-3">
        <Brand onDark subtitle={t('eInvoice')} />
        <Toolbar onDark />
      </header>

      <main className="mx-auto mt-6 w-full max-w-md">
        <Card className="overflow-hidden border-gold/40 p-0">
          {invoice && view.name !== 'invalid' && (
            <div className="border-b border-dashed bg-accent/50 px-6 py-6 text-center">
              <div className="text-sm text-muted-foreground">{t('invoiceAmount')}</div>
              <h1 className="mt-1 text-5xl font-extrabold tabular-nums"><bdi dir="ltr">{invoice.amountKwd.toFixed(3)}</bdi> <span className="text-lg text-primary">{t('kwd')}</span></h1>
            </div>
          )}
          <div className="p-5 sm:p-6">
            {view.name === 'loading' && (
              <div role="status" className="space-y-3"><span className="sr-only">{t('loadingInvoice')}</span><Skeleton className="h-16" /><Skeleton className="h-14" /><Skeleton className="h-13" /></div>
            )}
            {view.name === 'invalid' && (
              <div className="space-y-4">
                <Alert tone="error">{t(view.checkFailed ? 'checkFailed' : 'invalidLink')}</Alert>
                {view.checkFailed && <Button variant="outline" className="w-full" onClick={() => location.reload()}>{t('retry')}</Button>}
              </div>
            )}
            {view.name === 'pay' && invoice && (
              <div className="animate-in fade-in duration-300">
                <dl className="mb-5 grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-muted p-3"><dt className="text-xs text-muted-foreground">{t('invoiceNumber')}</dt><dd className="mt-0.5 font-extrabold"><bdi dir="ltr">{invoice.number}</bdi></dd></div>
                  <div className="rounded-xl bg-muted p-3"><dt className="text-xs text-muted-foreground">{t('payee')}</dt><dd className="mt-0.5 font-extrabold">{t('brand')}</dd></div>
                </dl>
                {stripeFailed ? (
                  <div className="space-y-3"><Alert tone="error">{t('stripeFailed')}</Alert><Button variant="outline" className="w-full" onClick={() => location.reload()}>{t('retry')}</Button></div>
                ) : !stripe ? (
                  <div role="status" className="space-y-3"><span className="sr-only">{t('loading')}</span><Skeleton className="h-14" /><Skeleton className="h-13" /></div>
                ) : (
                  // Keyed by language: Stripe's fields take their language when they are created.
                  <Elements key={lang} stripe={stripe} options={{ locale: lang, fonts: [{ cssSrc: 'https://fonts.googleapis.com/css2?family=Tajawal:wght@500&display=swap' }] }}>
                    <Checkout invoice={invoice} onPaid={(r) => setView({ name: 'paid', receipt: r })} />
                  </Elements>
                )}
              </div>
            )}
            {receipt && (
              <div role="status" className="animate-in fade-in zoom-in-95 duration-300">
                <div className="text-center">
                  <div className="mx-auto grid size-18 place-items-center rounded-full bg-success-soft text-success"><Check /></div>
                  <h2 className="mt-3 text-2xl font-extrabold text-success">{t('paidTitle')}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t('paidThanks')}</p>
                </div>
                <dl className="mt-5 divide-y rounded-xl border">
                  {rows.map(([label, value]) => (
                    <div key={label} className="flex items-start justify-between gap-4 px-3.5 py-3 text-sm">
                      <dt className="shrink-0 text-muted-foreground">{label}</dt>
                      <dd className="min-w-0 text-end font-bold break-all"><bdi>{value}</bdi></dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-center text-xs text-muted-foreground">{t('keepReceipt')}</p>
              </div>
            )}
          </div>
        </Card>
        <p className="mt-5 text-center text-xs text-muted-foreground">
          {t('brand')} · <a href={INSTAGRAM} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center gap-1 font-bold text-foreground underline-offset-4 hover:underline"><Instagram />kiaaal.qs</a>
        </p>
      </main>
    </div>
  );
}
