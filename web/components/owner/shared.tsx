'use client';
import { useCallback, useEffect, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Alert, Label, Select, Skeleton } from '@/components/ui/primitives';
import { ownerGet, SignedOut } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { formatDate, formatNumber } from '@/lib/money';
import { Payment, State, stateKey, stateOf } from '@/lib/payments';
import { cn } from '@/lib/utils';

export type Loaded<T> = { data: T | null; loading: boolean; failed: boolean; reload: () => void };

// A null address means this user may not read that data, so nothing is requested.
export function useOwnerData<T>(url: string | null, onSignedOut: () => void): Loaded<T> {
  const [state, setState] = useState<{ url: string | null; data: T | null; loading: boolean; failed: boolean }>({ url, data: null, loading: true, failed: false });
  const [round, setRound] = useState(0);
  useEffect(() => {
    if (url === null) return;
    const abort = new AbortController();
    // Figures from another period are dropped at once, so they are never shown under the wrong label.
    setState((s) => ({ url, data: s.url === url ? s.data : null, loading: true, failed: false }));
    ownerGet<T>(url, abort.signal)
      .then((data) => setState({ url, data, loading: false, failed: false }))
      .catch((err) => {
        if (abort.signal.aborted) return;
        if (err instanceof SignedOut) onSignedOut();
        else setState({ url, data: null, loading: false, failed: true });
      });
    return () => abort.abort();
  }, [url, round, onSignedOut]);
  const reload = useCallback(() => setRound((r) => r + 1), []);
  const current = state.url === url;
  return { data: current ? state.data : null, loading: !current || state.loading, failed: current && state.failed, reload };
}

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <Alert tone="error">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>{message}</span>
        <Button variant="outline" size="sm" onClick={onRetry}><RotateCcw aria-hidden="true" />{t('retry')}</Button>
      </div>
    </Alert>
  );
}

export function PeriodSelect({ days, onChange }: { days: number; onChange: (days: number) => void }) {
  const { t } = useI18n();
  return (
    <div className="w-32">
      <Label htmlFor="period" className="sr-only">{t('period')}</Label>
      <Select id="period" value={days} onChange={(e) => onChange(Number(e.target.value))}>
        {[7, 30, 90, 365].map((n) => <option key={n} value={n}>{t('days', { n })}</option>)}
      </Select>
    </div>
  );
}

const BADGE: Record<State, string> = {
  succeeded: 'bg-success-soft text-success',
  partial: 'bg-warning-soft text-warning',
  refunded: 'bg-warning-soft text-warning',
  disputed: 'bg-destructive-soft text-destructive',
  processing: 'bg-accent text-accent-foreground',
  unfinished: 'bg-muted text-muted-foreground',
  canceled: 'bg-muted text-muted-foreground',
};

export function StatusBadge({ state }: { state: State }) {
  const { t } = useI18n();
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold whitespace-nowrap', BADGE[state])}>{t(stateKey(state))}</span>;
}

export function Amount({ minor, currency, className }: { minor: number; currency: string; className?: string }) {
  return <span dir="ltr" className={cn('inline-block tabular-nums', className)}>{formatNumber(minor, currency)} <span className="text-[.7em] font-bold uppercase opacity-70">{currency}</span></span>;
}

// A table on wide screens, a card list on phones.
export function PaymentList({ payments }: { payments: Payment[] }) {
  const { t, lang } = useI18n();
  const cardText = (p: Payment) => (p.card ? `${p.card.brand.toUpperCase()} •••• ${p.card.last4}` : '—');
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="border-b text-muted-foreground">
            <tr>{(['invoice', 'date', 'status', 'card', 'paymentId', 'amount'] as const).map((k) =>
              <th key={k} scope="col" className={cn('px-3 py-2.5 text-start font-bold', k === 'amount' && 'text-end', k === 'paymentId' && 'hidden xl:table-cell', k === 'card' && 'hidden lg:table-cell')}>{t(k)}</th>)}</tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id} className="border-b last:border-0 hover:bg-muted/60">
                <th scope="row" className="px-3 py-3 text-start font-bold tabular-nums"><bdi dir="ltr">{p.invoice || '—'}</bdi></th>
                <td className="px-3 py-3 text-muted-foreground">{formatDate(p.created, lang)}</td>
                <td className="px-3 py-3"><StatusBadge state={stateOf(p)} /></td>
                <td className="hidden px-3 py-3 lg:table-cell"><bdi dir="ltr">{cardText(p)}</bdi></td>
                <td className="hidden max-w-48 truncate px-3 py-3 font-mono text-xs text-muted-foreground xl:table-cell" title={p.id}><bdi dir="ltr">{p.id}</bdi></td>
                <td className="px-3 py-3 text-end font-extrabold"><Amount minor={p.amount} currency={p.currency} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y md:hidden">
        {payments.map((p) => (
          <li key={p.id} className="py-3.5">
            <div className="flex items-center justify-between gap-3">
              <span className="font-bold">{t('invoice')} <bdi dir="ltr" className="tabular-nums">{p.invoice || '—'}</bdi></span>
              <Amount minor={p.amount} currency={p.currency} className="font-extrabold" />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-3 text-xs text-muted-foreground">
              <span>{formatDate(p.created, lang)}{p.card && <> · <bdi dir="ltr">•••• {p.card.last4}</bdi></>}</span>
              <StatusBadge state={stateOf(p)} />
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

export function ListSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">{t('loading')}</span>
      {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-12" />)}
    </div>
  );
}
