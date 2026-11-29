'use client';
import { Copy, ExternalLink, Loader2, Mail, MessageCircle, MessageSquare, QrCode, Send } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Alert, Card, Input, Label } from '@/components/ui/primitives';
import { postJson } from '@/lib/api';
import { Key, serverMessage, useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

type Link = { url: string; invoice: string; amount: string };

// Each channel opens the phone's or computer's own app with the message filled in; the owner presses send.
const CHANNELS = [
  { id: 'sms', key: 'chSms', icon: MessageSquare, action: 'sendSms' },
  { id: 'whatsapp', key: 'chWhatsapp', icon: MessageCircle, action: 'whatsapp' },
  { id: 'email', key: 'chEmail', icon: Mail, action: 'sendEmail' },
] as const;
type Channel = (typeof CHANNELS)[number]['id'];

export function NewInvoice({ onSignedOut }: { onSignedOut: () => void }) {
  const { t } = useI18n();
  const [channel, setChannel] = useState<Channel>('whatsapp');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ key?: Key; server?: string } | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const message = link ? t('messageBody', { inv: link.invoice, amount: link.amount, url: link.url }) : '';
  const chosen = CHANNELS.find((c) => c.id === channel)!;
  const result = useRef<HTMLDivElement>(null);

  // On a phone the result appears below the screen: bring it into view, with its send button.
  useEffect(() => {
    if (!link) return;
    (document.activeElement as HTMLElement | null)?.blur(); // closes the phone keyboard
    result.current?.focus({ preventScroll: true });
    result.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [link]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setLink(null);
    setError(null);
    // Arabic keyboards type their own digits and decimal mark.
    const clean = amount.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)).replace(/[٫,]/g, '.');
    const value = Number(clean);
    if (!/^\d+(\.\d*)?$|^\.\d+$/.test(clean) || !(value > 0)) { setError({ key: 'errAmount' }); input.current?.focus(); return; }
    setBusy(true);
    try {
      const { status, data } = await postJson('/generate-link', { amount: value });
      if (status === 401) return onSignedOut();
      if (data.error) { setError({ server: data.error }); input.current?.focus(); return; }
      // The link carries the amount the server signed, not the text that was typed.
      const fixed = (data.amountFils / 1000).toFixed(3);
      const url = new URL('/pay.html', location.href);
      url.searchParams.set('amount', fixed);
      url.searchParams.set('inv', data.invoiceNumber);
      url.searchParams.set('sig', data.sig);
      setLink({ url: url.toString(), invoice: data.invoiceNumber, amount: fixed });
    } catch {
      setError({ key: 'errNetwork' });
    } finally {
      setBusy(false);
    }
  }

  async function copy() {
    try { await navigator.clipboard.writeText(message); toast.success(t('copied')); }
    catch { toast.error(t('copyFailed')); }
  }

  function send() {
    const text = encodeURIComponent(message);
    if (channel === 'whatsapp') window.open('https://wa.me/?text=' + text, '_blank', 'noopener');
    else location.href = channel === 'sms' ? `sms:?&body=${text}` : `mailto:?subject=${encodeURIComponent(t('brand'))}&body=${text}`;
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-2xl font-extrabold">{t('newInvoice')}</h1>

      <div role="group" aria-label={t('channel')} className="flex gap-1 rounded-full bg-muted p-1.5">
        {CHANNELS.map(({ id, key, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={channel === id} onClick={() => setChannel(id)}
            className={cn('flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-1 text-xs font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm',
              channel === id ? 'bg-card text-primary shadow-sm' : 'text-foreground')}>
            <Icon aria-hidden="true" className="size-4 shrink-0" />{t(key)}
          </button>
        ))}
        <button type="button" disabled title={t('qrSoon')} aria-label={`${t('chQr')} — ${t('qrSoon')}`}
          className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-full px-1 text-xs font-bold text-muted-foreground opacity-60 sm:text-sm">
          <QrCode aria-hidden="true" className="size-4 shrink-0" />{t('chQr')}
        </button>
      </div>

      <form onSubmit={submit} noValidate className="space-y-4">
        <Card className="p-6">
          <Label htmlFor="amount">{t('amountKwd')} <span aria-hidden="true" className="text-destructive">*</span></Label>
          <div className="flex gap-3" dir="rtl">
            <span aria-hidden="true" className="grid h-14 shrink-0 place-items-center rounded-full border border-input px-5 font-extrabold">{t('kwd')}</span>
            <Input ref={input} id="amount" required inputMode="decimal" autoComplete="off" placeholder="0.000" dir="ltr" value={amount}
              onChange={(e) => { setAmount(e.target.value); setError(null); setLink(null); }}
              className="h-14 px-5 text-2xl font-extrabold tabular-nums md:text-2xl"
              aria-invalid={Boolean(error)} aria-describedby={error ? 'amount-help amount-error' : 'amount-help'} />
          </div>
          <p id="amount-help" className="mt-2 text-xs text-muted-foreground">{t('amountHelp')}</p>
          {error && <Alert id="amount-error" tone="error" className="mt-3">{error.key ? t(error.key) : serverMessage(error.server, t)}</Alert>}
        </Card>
        <Button type="submit" size="lg" className="h-14 w-full" disabled={busy}>
          {busy && <Loader2 aria-hidden="true" className="animate-spin" />}{busy ? t('creating') : t('createLink')}
        </Button>
      </form>

      {link && (
        // Extra room below lets the page scroll the result right under the header.
        <div ref={result} tabIndex={-1} className="min-h-[70dvh] scroll-mt-28 outline-none">
          <Card className="animate-in fade-in slide-in-from-bottom-2 space-y-4 p-6 duration-300">
            <Alert tone="success">{t('linkReady')}</Alert>
            {/* The actions come first so they are visible without scrolling past the message. */}
            <Button size="lg" className="w-full" onClick={send}><Send aria-hidden="true" className="rtl:-scale-x-100" />{t(chosen.action)}</Button>
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="outline" onClick={copy}><Copy aria-hidden="true" />{t('copy')}</Button>
              <Button variant="outline" onClick={() => window.open(link.url, '_blank', 'noopener')}><ExternalLink aria-hidden="true" />{t('openInvoice')}</Button>
            </div>
            <div>
              <h2 className="mb-1.5 text-sm font-bold">{t('message')}</h2>
              <p dir="auto" className="rounded-2xl border bg-muted p-3.5 text-sm leading-7 break-words whitespace-pre-wrap">{message}</p>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
