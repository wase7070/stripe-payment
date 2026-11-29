'use client';
import { FileText, LayoutGrid, LogOut, Menu, Plus, ShoppingCart } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Brand, Toolbar } from '@/components/toolbar';
import { Button } from '@/components/ui/button';
import { postJson } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Balance, Payments } from '@/lib/payments';
import { cn } from '@/lib/utils';
import { Deposits, More, Orders } from './more';
import { NewInvoice } from './new-invoice';
import { Overview } from './overview';
import { useOwnerData } from './shared';
import { Transactions } from './transactions';

// Bar order as in the owner's reference: two items, the + button, two items.
const VIEWS = [
  { id: 'overview', key: 'navOverview', icon: LayoutGrid },
  { id: 'transactions', key: 'navTransactions', icon: FileText },
  { id: 'invoice', key: 'createInvoice', icon: Plus },
  { id: 'orders', key: 'navOrders', icon: ShoppingCart },
  { id: 'more', key: 'navMore', icon: Menu },
] as const;
const ALL = [...VIEWS.map((v) => v.id), 'deposits'] as const;
type View = (typeof ALL)[number];
const viewFromHash = (): View => ALL.find((v) => `#${v}` === location.hash) || 'overview';

export function Dashboard({ permissions, onSignedOut }: { permissions: string[]; onSignedOut: () => void }) {
  const reads = permissions.includes('payments:read');
  const { t } = useI18n();
  const [view, setView] = useState<View>('overview');
  const [days, setDays] = useState(30);
  const [preset, setPreset] = useState('all'); // status the invoices screen opens with
  const balance = useOwnerData<Balance>(permissions.includes('balance:read') ? '/api/balance' : null, onSignedOut);
  const payments = useOwnerData<Payments>(reads ? `/api/payments?days=${days}` : null, onSignedOut);

  // The address keeps the current screen, so Back and reload behave as expected.
  useEffect(() => {
    const follow = () => setView(viewFromHash());
    follow();
    addEventListener('hashchange', follow);
    return () => removeEventListener('hashchange', follow);
  }, []);
  const go = (id: View) => { location.hash = id; setView(id); scrollTo(0, 0); };
  const openInvoices = (status: string) => { setPreset(status); go('transactions'); };

  async function logout() {
    try {
      const { ok } = await postJson('/logout');
      if (!ok) throw new Error();
      history.replaceState(null, '', location.pathname);
      onSignedOut();
    } catch { toast.error(t('logoutFailed')); }
  }

  // Staff who may only create invoices see only that screen.
  const shown: View = reads ? view : 'invoice';
  const active: View = shown === 'deposits' ? 'more' : shown;
  const nav = (mobile: boolean) => VIEWS.filter((v) => reads || v.id === 'invoice').map(({ id, key, icon: Icon }) => {
    const add = mobile && id === 'invoice';
    return (
      <li key={id} className={mobile ? 'flex-1' : ''}>
        <a href={`#${id}`} onClick={(e) => { e.preventDefault(); if (id === 'transactions') setPreset('all'); go(id); }}
          aria-current={active === id ? 'page' : undefined} aria-label={add ? t(key) : undefined}
          className={cn('flex items-center rounded-2xl font-bold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
            mobile ? 'min-h-14 flex-col justify-center gap-1 text-[11px]' : 'h-11 gap-3 px-3 text-sm',
            active === id ? cn('text-primary', !mobile && 'bg-accent') : cn('text-muted-foreground', !mobile && 'hover:bg-muted'))}>
          {add
            ? <span className="btn-gold -mt-5 grid size-16 place-items-center rounded-full ring-4 ring-card"><Plus aria-hidden="true" className="size-8" /></span>
            : <><Icon aria-hidden="true" className={mobile ? 'size-6' : 'size-5'} />{t(key)}</>}
        </a>
      </li>
    );
  });

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_minmax(0,1fr)]">
      <a href="#content" onClick={(e) => { e.preventDefault(); document.getElementById('content')?.focus(); }}
        className="sr-only z-50 rounded-lg bg-card p-3 font-bold focus:not-sr-only focus:fixed focus:top-2 focus:start-2">{t('skip')}</a>
      <aside className="dark sticky top-0 hidden h-dvh flex-col border-e bg-[#0b0b0c] p-4 text-foreground md:flex">
        <Brand onDark subtitle={t('merchantArea')} />
        <div aria-hidden="true" className="gold-rule mt-5" />
        <nav aria-label={t('merchantArea')} className="mt-5"><ul className="space-y-1">{nav(false)}</ul></nav>
        <Button variant="ghost" className="mt-auto justify-start" onClick={logout}><LogOut aria-hidden="true" className="rtl:rotate-180" />{t('logout')}</Button>
      </aside>
      <div className="min-w-0">
        <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2 border-b bg-background/90 px-4 pt-[calc(.75rem+env(safe-area-inset-top))] pb-3 backdrop-blur md:justify-end md:px-8">
          <div className="md:hidden"><Brand subtitle={t('merchantArea')} /></div>
          <div className="ms-auto flex items-center gap-2">
            <Toolbar />
            <Button variant="outline" size="icon" className="md:hidden" onClick={logout} aria-label={t('logout')}><LogOut aria-hidden="true" className="rtl:rotate-180" /></Button>
          </div>
        </header>
        <main id="content" tabIndex={-1} className="mx-auto w-full max-w-6xl px-4 pt-5 pb-28 outline-none md:px-8 md:pb-10">
          {shown === 'overview' && <Overview balance={balance} payments={payments} days={days} onDays={setDays} onNewInvoice={() => go('invoice')} onViewAll={() => openInvoices('all')} />}
          {shown === 'invoice' && <NewInvoice onSignedOut={onSignedOut} />}
          {shown === 'transactions' && <Transactions key={preset} initialStatus={preset} payments={payments} days={days} onDays={setDays} onNewInvoice={() => go('invoice')} />}
          {shown === 'orders' && <Orders />}
          {shown === 'more' && <More onDeposits={() => go('deposits')} onLinks={() => go('invoice')} onRefunds={() => openInvoices('refunds')} />}
          {shown === 'deposits' && <Deposits onBack={() => go('more')} onSignedOut={onSignedOut} />}
        </main>
      </div>
      <nav aria-label={t('merchantArea')} className="fixed inset-x-0 bottom-0 z-30 border-t bg-card px-2 pt-1.5 pb-[calc(.375rem+env(safe-area-inset-bottom))] md:hidden">
        <ul className="flex items-end gap-1">{nav(true)}</ul>
      </nav>
    </div>
  );
}
