'use client';
import { useCallback, useEffect, useState } from 'react';
import { Dashboard } from '@/components/owner/dashboard';
import type { Session } from '@/lib/api';
import { Login } from '@/components/owner/login';
import { Skeleton } from '@/components/ui/primitives';
import { useI18n } from '@/lib/i18n';

export default function OwnerPage() {
  const { t } = useI18n();
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    document.title = `${t('merchantArea')} — ${t('brand')}`;
  }, [t]);
  const load = useCallback(() => {
    fetch('/session', { cache: 'no-store' }).then((r) => r.json()).then(setSession).catch(() => setSession({ owner: false }));
  }, []);
  useEffect(load, [load]);
  const signedOut = useCallback(() => setSession((s) => ({ owner: false, accounts: s?.accounts })), []);

  if (session === null) {
    return (
      <div role="status" className="mx-auto max-w-3xl space-y-4 p-6">
        <span className="sr-only">{t('loading')}</span>
        <Skeleton className="h-14" /><Skeleton className="h-36" /><Skeleton className="h-64" />
      </div>
    );
  }
  return session.owner
    ? <Dashboard permissions={session.permissions || []} onSignedOut={signedOut} />
    : <Login accounts={Boolean(session.accounts)} onSignedIn={load} />;
}
