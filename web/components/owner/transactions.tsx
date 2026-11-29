'use client';
import { ArrowDownUp, ChevronDown, ChevronLeft, ChevronRight, Plus, ReceiptText, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, Card, Input, Label, Select } from '@/components/ui/primitives';
import { Key, useI18n } from '@/lib/i18n';
import { toMajor } from '@/lib/money';
import { Payment, Payments, STATES, stateKey, stateOf } from '@/lib/payments';
import { cn } from '@/lib/utils';
import { Empty } from './empty';
import { ListSkeleton, LoadError, Loaded, PaymentList, PeriodSelect } from './shared';

const PAGE = 10;
const EMPTY = { query: '', status: 'all', currency: 'all', min: '', max: '' };
const SORTS: [string, Key][] = [['newest', 'sortNewest'], ['oldest', 'sortOldest'], ['high', 'sortHigh'], ['low', 'sortLow']];

// "refunds" covers full and partial refunds, for the Refunds tile.
const matchesStatus = (p: Payment, status: string) => status === 'all'
  || (status === 'refunds' ? p.refunded > 0 : stateOf(p) === status);

export function Transactions({ payments, days, onDays, onNewInvoice, initialStatus = 'all' }: {
  payments: Loaded<Payments>; days: number; onDays: (d: number) => void; onNewInvoice: () => void; initialStatus?: string;
}) {
  const { t, lang } = useI18n();
  const [filters, setFilters] = useState({ ...EMPTY, status: initialStatus });
  const [sort, setSort] = useState('newest');
  const [page, setPage] = useState(0);
  const rows = payments.data?.payments || [];
  const currencies = [...new Set(rows.map((p) => p.currency))].sort();
  const set = (name: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilters((f) => ({ ...f, [name]: e.target.value }));
  useEffect(() => setPage(0), [filters, sort, days]);

  // An amount range only makes sense within one currency.
  const rangeCurrency = filters.currency !== 'all' ? filters.currency : currencies.length === 1 ? currencies[0] : null;

  const found = useMemo(() => {
    const query = filters.query.trim().toLowerCase();
    const min = rangeCurrency && filters.min !== '' ? Number(filters.min) : null;
    const max = rangeCurrency && filters.max !== '' ? Number(filters.max) : null;
    const list = rows.filter((p) => {
      if (query && ![p.invoice, p.id, p.card?.last4].some((v) => v?.toLowerCase().includes(query))) return false;
      if (!matchesStatus(p, filters.status)) return false;
      if (filters.currency !== 'all' && p.currency !== filters.currency) return false;
      const value = toMajor(p.amount, p.currency);
      return (min === null || value >= min) && (max === null || value <= max);
    });
    return list.sort((a, b) => {
      if (sort === 'oldest') return a.created - b.created;
      if (sort === 'high' || sort === 'low') {
        const byAmount = a.currency.localeCompare(b.currency) || toMajor(a.amount, a.currency) - toMajor(b.amount, b.currency);
        return sort === 'high' ? -byAmount : byAmount;
      }
      return b.created - a.created;
    });
  }, [rows, filters, sort, rangeCurrency]);

  // The main states are always offered; the rarer ones appear when a payment has them.
  const chips: [string, string][] = [
    ['all', t('all')],
    ...(['succeeded', 'unfinished', 'refunds', 'canceled'] as const).map((s): [string, string] => [s, s === 'refunds' ? t('mRefunds') : t(stateKey(s))]),
    ...STATES.filter((s) => ['disputed', 'processing'].includes(s) && rows.some((p) => stateOf(p) === s)).map((s): [string, string] => [s, t(stateKey(s))]),
  ];

  const pages = Math.max(1, Math.ceil(found.length / PAGE));
  const current = Math.min(page, pages - 1);
  const dirty = JSON.stringify(filters) !== JSON.stringify(EMPTY);
  const Prev = lang === 'ar' ? ChevronRight : ChevronLeft;
  const Next = lang === 'ar' ? ChevronLeft : ChevronRight;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold">{t('navTransactions')}</h1>
        <div className="flex items-center gap-2">
          <PeriodSelect days={days} onChange={onDays} />
          <button type="button" onClick={onNewInvoice} aria-label={t('createInvoice')}
            className="grid size-12 shrink-0 place-items-center rounded-full bg-accent text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"><Plus aria-hidden="true" /></button>
        </div>
      </div>

      <div role="search" className="space-y-3">
        <div className="flex gap-3">
          <div className="relative min-w-0 flex-1">
            <Label htmlFor="q" className="sr-only">{t('search')}</Label>
            <Search aria-hidden="true" className="pointer-events-none absolute start-4 top-4 size-5 text-muted-foreground" />
            <Input id="q" type="search" className="h-13 rounded-2xl border-transparent bg-muted ps-12" placeholder={t('search')} value={filters.query} onChange={set('query')} />
          </div>
          {/* The sort button is a native list laid invisibly over its icon. */}
          <div className="relative grid size-13 shrink-0 place-items-center rounded-2xl bg-accent text-primary has-focus-visible:ring-2 has-focus-visible:ring-ring">
            <ArrowDownUp aria-hidden="true" className="size-5" />
            <select aria-label={t('sort')} value={sort} onChange={(e) => setSort(e.target.value)} className="absolute inset-0 size-full cursor-pointer text-foreground opacity-0">
              {SORTS.map(([value, key]) => <option key={value} value={value}>{t(key)}</option>)}
            </select>
          </div>
        </div>
        <div role="group" aria-label={t('status')} className="-mx-1 flex gap-2.5 overflow-x-auto px-1 py-1 [scrollbar-width:none]">
          {chips.map(([value, name]) => (
            <button key={value} type="button" aria-pressed={filters.status === value} onClick={() => setFilters((f) => ({ ...f, status: value }))}
              className={cn('h-11 shrink-0 rounded-xl border px-4 text-sm font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filters.status === value ? 'border-primary/30 bg-accent text-primary' : 'bg-card')}>{name}</button>
          ))}
        </div>
        <details className="group">
          <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-extrabold text-primary"><ChevronDown aria-hidden="true" className="size-5 transition-transform group-open:rotate-180" />{t('advanced')}</span>
            <span className="truncate text-xs text-muted-foreground">{t('advancedHint')}</span>
          </summary>
          <Card className="mt-2 grid grid-cols-2 gap-3 lg:grid-cols-3">
            <div className="col-span-2 lg:col-span-1"><Label htmlFor="f-currency">{t('currency')}</Label>
              <Select id="f-currency" value={filters.currency} onChange={set('currency')}>
                <option value="all">{t('all')}</option>
                {currencies.map((c) => <option key={c} value={c}>{c.toUpperCase()}</option>)}
              </Select></div>
            <div><Label htmlFor="f-min">{t('minAmount')}</Label>
              <Input id="f-min" type="number" inputMode="decimal" min="0" step="any" dir="ltr" disabled={!rangeCurrency} value={filters.min} onChange={set('min')} /></div>
            <div><Label htmlFor="f-max">{t('maxAmount')}</Label>
              <Input id="f-max" type="number" inputMode="decimal" min="0" step="any" dir="ltr" disabled={!rangeCurrency} value={filters.max} onChange={set('max')} /></div>
          </Card>
        </details>
        <div className="flex min-h-10 items-center justify-between gap-3">
          <p role="status" className="text-sm font-bold text-muted-foreground">{payments.data ? t('results', { n: found.length }) : t('loading')}</p>
          {dirty && <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY)}><X aria-hidden="true" />{t('clearFilters')}</Button>}
        </div>
      </div>

      {payments.data?.truncated && <Alert>{t('truncated', { n: rows.length })}</Alert>}

      {payments.failed ? <LoadError message={t('errGeneric')} onRetry={payments.reload} />
        : !payments.data ? <Card><ListSkeleton /></Card>
        : rows.length === 0 ? (
          <Empty icon={ReceiptText} title={t('emptyInvoicesTitle')} text={t('emptyInvoicesText')}>
            <Button onClick={onNewInvoice}><Plus aria-hidden="true" />{t('createInvoice')}</Button>
          </Empty>
        ) : found.length === 0 ? <Empty icon={ReceiptText} title={t('emptyFilter')} />
        : (
          <Card>
            <PaymentList payments={found.slice(current * PAGE, current * PAGE + PAGE)} />
            {pages > 1 && (
              <nav className="mt-4 flex items-center justify-between gap-2 border-t pt-4">
                <Button variant="outline" size="sm" disabled={current === 0} onClick={() => setPage(current - 1)}><Prev aria-hidden="true" />{t('previous')}</Button>
                <span className="text-sm text-muted-foreground">{t('pageOf', { a: current + 1, b: pages })}</span>
                <Button variant="outline" size="sm" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>{t('next')}<Next aria-hidden="true" /></Button>
              </nav>
            )}
          </Card>
        )}
      <Alert>{t('scopeNote')}</Alert>
    </div>
  );
}
