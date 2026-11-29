'use client';
import { ArrowDownToLine, CheckCheck, Clock3, FilePlus2, Hourglass, RefreshCw, Undo2, Wallet } from 'lucide-react';
import dynamic from 'next/dynamic';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, Card, Label, Select, Skeleton } from '@/components/ui/primitives';
import { useI18n } from '@/lib/i18n';
import { Balance, Money, Payments, summarise } from '@/lib/payments';
import { Amount, ListSkeleton, LoadError, Loaded, PaymentList, PeriodSelect } from './shared';

// The chart library loads only when the dashboard needs it, never on the customer's pay page.
const chartLoading = () => <Skeleton className="h-64" />;
const DailyChart = dynamic(() => import('./charts').then((m) => m.DailyChart), { ssr: false, loading: chartLoading });
const StatusChart = dynamic(() => import('./charts').then((m) => m.StatusChart), { ssr: false, loading: chartLoading });

function BalanceCard({ title, amounts, icon: Icon, featured, loading }: { title: string; amounts: Money[]; icon: typeof Wallet; featured?: boolean; loading: boolean }) {
  return (
    <section aria-label={title} className={featured ? 'hero rounded-3xl p-6 text-white' : 'rounded-3xl border bg-card p-6'}>
      <div className="flex items-center justify-between gap-3">
        <h2 className={featured ? 'text-sm font-bold text-[#cfc7b0]' : 'text-sm font-bold text-muted-foreground'}>{title}</h2>
        <Icon aria-hidden="true" className={featured ? 'size-6 text-[#e5c56d]' : 'size-6 text-primary'} />
      </div>
      {loading ? <Skeleton className={featured ? 'mt-3 h-10 w-48 bg-white/15' : 'mt-3 h-10 w-48'} /> : (
        <div className="mt-2 flex flex-col items-start gap-1">
          {amounts.length === 0 && <span className="text-3xl font-extrabold">—</span>}
          {amounts.map((m) => <Amount key={m.currency} minor={m.amount} currency={m.currency} className={featured ? 'gold-text text-4xl font-extrabold' : 'text-4xl font-extrabold'} />)}
        </div>
      )}
    </section>
  );
}

function Stat({ label, icon: Icon, hint, children }: { label: string; icon: typeof Wallet; hint?: string; children: React.ReactNode }) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-muted-foreground"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-primary"><Icon aria-hidden="true" className="size-4" /></span><span>{label}</span></div>
      <div className="mt-2 text-xl font-extrabold sm:text-2xl">{children}</div>
      {hint && <p className="mt-1 text-xs text-muted-foreground">{hint}</p>}
    </Card>
  );
}

export function Overview({ balance, payments, days, onDays, onNewInvoice, onViewAll }: {
  balance: Loaded<Balance>; payments: Loaded<Payments>; days: number; onDays: (d: number) => void; onNewInvoice: () => void; onViewAll: () => void;
}) {
  const { t } = useI18n();
  const rows = payments.data?.payments || [];
  const currencies = [...new Set(rows.map((p) => p.currency))].sort((a, b) => Number(b === 'kwd') - Number(a === 'kwd') || a.localeCompare(b));
  const [chosen, setChosen] = useState('kwd');
  const currency = currencies.includes(chosen) ? chosen : currencies[0] || 'kwd';
  const totals = summarise(rows, currency);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-2xl font-extrabold">{t('navOverview')}</h1>
          {balance.data && !balance.data.livemode && <span className="rounded-full bg-warning-soft px-3 py-1 text-xs font-bold text-warning">{t('testMode')}</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="icon" aria-label={t('refresh')} onClick={() => { balance.reload(); payments.reload(); }}>
            <RefreshCw aria-hidden="true" className={balance.loading || payments.loading ? 'animate-spin' : ''} />
          </Button>
          <Button onClick={onNewInvoice}><FilePlus2 aria-hidden="true" />{t('navInvoice')}</Button>
        </div>
      </div>

      {balance.failed ? <LoadError message={t('balanceError')} onRetry={balance.reload} /> : (
        <div>
          <div className="grid gap-3 sm:grid-cols-2">
            <BalanceCard featured title={t('available')} amounts={balance.data?.available || []} icon={Wallet} loading={!balance.data} />
            <BalanceCard title={t('pendingBalance')} amounts={balance.data?.pending || []} icon={Hourglass} loading={!balance.data} />
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">{t('balanceSource')}</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2">
        {currencies.length > 1 && (
          <div className="w-28">
            <Label htmlFor="currency" className="sr-only">{t('currency')}</Label>
            <Select id="currency" value={currency} onChange={(e) => setChosen(e.target.value)}>
              {currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
            </Select>
          </div>
        )}
        <PeriodSelect days={days} onChange={onDays} />
      </div>

      {payments.failed ? <LoadError message={t('errGeneric')} onRetry={payments.reload} /> : !payments.data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)}</div>
          <Card><ListSkeleton /></Card>
        </div>
      ) : (
        <div className="animate-in fade-in space-y-5 duration-300">
          {payments.data.truncated && <Alert>{t('truncated', { n: rows.length })}</Alert>}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label={t('collected')} icon={ArrowDownToLine} hint={t('collectedHint')}><Amount minor={totals.collected} currency={currency} /></Stat>
            <Stat label={t('paidCount')} icon={CheckCheck}>{totals.paidCount}</Stat>
            <Stat label={t('unfinishedCount')} icon={Clock3}>{totals.unfinished}</Stat>
            <Stat label={t('refundedTotal')} icon={Undo2}><Amount minor={totals.refunded} currency={currency} /></Stat>
          </div>
          {rows.length === 0 ? <Card className="py-12 text-center text-muted-foreground">{t('emptyPeriod')}</Card> : (
            <>
              <div className="grid gap-5 lg:grid-cols-3">
                <Card className="min-w-0 lg:col-span-2"><h2 className="mb-3 font-extrabold">{t('chartDaily')}</h2><DailyChart payments={rows} currency={currency} days={days} /></Card>
                <Card className="min-w-0"><h2 className="mb-3 font-extrabold">{t('chartStatus')}</h2><StatusChart payments={rows} /></Card>
              </div>
              <p className="text-xs text-muted-foreground">{t('chartNote')}</p>
              <Card>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 className="font-extrabold">{t('recent')}</h2>
                  <Button variant="ghost" size="sm" onClick={onViewAll}>{t('viewAll')}</Button>
                </div>
                <PaymentList payments={rows.slice(0, 5)} />
              </Card>
            </>
          )}
        </div>
      )}
      <Alert>{t('scopeNote')}</Alert>
    </div>
  );
}
