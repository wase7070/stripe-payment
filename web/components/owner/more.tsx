'use client';
import { ArrowLeft, ArrowRight, CreditCard, Landmark, Link2, Package, RotateCw, ShoppingCart, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/primitives';
import { Key, useI18n } from '@/lib/i18n';
import { formatDate } from '@/lib/money';
import { cn } from '@/lib/utils';
import { Empty } from './empty';
import { Amount, ListSkeleton, LoadError, useOwnerData } from './shared';

type Tile = { key: Key; icon: typeof Users; open?: () => void };

export function More({ onDeposits, onLinks, onRefunds }: { onDeposits: () => void; onLinks: () => void; onRefunds: () => void }) {
  const { t } = useI18n();
  // Customers and products need stored records, which the site does not have yet.
  const tiles: Tile[] = [
    { key: 'mCustomers', icon: Users },
    { key: 'mProducts', icon: Package },
    { key: 'mDeposits', icon: CreditCard, open: onDeposits },
    { key: 'mLinks', icon: Link2, open: onLinks },
    { key: 'mRefunds', icon: RotateCw, open: onRefunds },
  ];
  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-extrabold">{t('navMore')}</h1>
      <ul className="grid grid-cols-3 gap-3 sm:gap-4 lg:grid-cols-5">
        {tiles.map(({ key, icon: Icon, open }) => (
          <li key={key}>
            <button type="button" disabled={!open} onClick={open}
              className="flex h-full min-h-36 w-full flex-col items-center justify-center gap-3 rounded-3xl border bg-card p-2 text-center outline-none transition-transform focus-visible:ring-2 focus-visible:ring-ring enabled:hover:-translate-y-0.5 enabled:active:scale-95">
              <span className={cn('hero grid size-16 place-items-center rounded-2xl text-[#e5c56d]', !open && 'opacity-45')}><Icon aria-hidden="true" className="size-8" strokeWidth={1.6} /></span>
              <span className="text-sm font-bold">{t(key)}</span>
              {!open && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">{t('soon')}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Orders() {
  const { t } = useI18n();
  return (
    <div>
      <h1 className="text-2xl font-extrabold">{t('navOrders')}</h1>
      <Empty icon={ShoppingCart} title={t('ordersOffTitle')} text={t('ordersOffText')} />
    </div>
  );
}

type Payout = { id: string; amount: number; currency: string; status: string; created: number; arrival: number };

export function Deposits({ onBack, onSignedOut }: { onBack: () => void; onSignedOut: () => void }) {
  const { t, lang } = useI18n();
  const deposits = useOwnerData<{ payouts: Payout[] }>('/api/payouts', onSignedOut);
  const Back = lang === 'ar' ? ArrowRight : ArrowLeft;
  const statusName = (s: string) => (['paid', 'pending', 'in_transit', 'canceled', 'failed'].includes(s) ? t(`po_${s}` as Key) : s);
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Button variant="outline" size="icon" onClick={onBack} aria-label={t('back')}><Back aria-hidden="true" /></Button>
        <h1 className="text-2xl font-extrabold">{t('mDeposits')}</h1>
      </div>
      <p className="text-sm text-muted-foreground">{t('depositsNote')}</p>
      {deposits.failed ? <LoadError message={t('depositsError')} onRetry={deposits.reload} />
        : !deposits.data ? <Card><ListSkeleton /></Card>
        : deposits.data.payouts.length === 0 ? <Empty icon={Landmark} title={t('depositsEmpty')} />
        : (
          <Card>
            <ul className="divide-y">
              {deposits.data.payouts.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 py-3.5">
                  <div>
                    <Amount minor={p.amount} currency={p.currency} className="font-extrabold" />
                    <div className="mt-1 text-xs text-muted-foreground">{t('arrival')}: {formatDate(p.arrival, lang, false)}</div>
                  </div>
                  <span className={cn('rounded-full px-2.5 py-1 text-xs font-bold', p.status === 'paid' ? 'bg-success-soft text-success' : p.status === 'failed' ? 'bg-destructive-soft text-destructive' : 'bg-muted text-muted-foreground')}>{statusName(p.status)}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}
    </div>
  );
}
