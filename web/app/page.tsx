'use client';
import { useCallback, useEffect, useState } from 'react';
import { Dashboard } from '@/components/owner/dashboard';
import { Login } from '@/components/owner/login';
import { Skeleton } from '@/components/ui/primitives';
import { useI18n } from '@/lib/i18n';

export default function OwnerPage() {
  const { t } = useI18n();
  const [owner, setOwner] = useState<boolean | null>(null);
  useEffect(() => {
    document.title = `${t('merchantArea')} — ${t('brand')}`;
  }, [t]);
  useEffect(() => {
    fetch('/session', { cache: 'no-store' }).then((r) => r.json()).then((s) => setOwner(Boolean(s.owner))).catch(() => setOwner(false));
  }, []);
  const signedOut = useCallback(() => setOwner(false), []);

  if (owner === null) {
    return (
      <div role="status" className="mx-auto max-w-3xl space-y-4 p-6">
        <span className="sr-only">{t('loading')}</span>
        <Skeleton className="h-14" /><Skeleton className="h-36" /><Skeleton className="h-64" />
      </div>
    );
  }
  return owner ? <Dashboard onSignedOut={signedOut} /> : <Login onSignedIn={() => setOwner(true)} />;
}
