'use client';
import { Eye, EyeOff, Loader2, LockKeyhole } from 'lucide-react';
import { useState } from 'react';
import { Brand, Toolbar } from '@/components/toolbar';
import { Button } from '@/components/ui/button';
import { Alert, Card, Input, Label } from '@/components/ui/primitives';
import { postJson } from '@/lib/api';
import { serverMessage, useI18n } from '@/lib/i18n';

export function Login({ accounts, onSignedIn }: { accounts: boolean; onSignedIn: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [code, setCode] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ server?: string; network?: boolean } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { data } = await postJson('/login', accounts ? { username: username.trim(), password, code: code.trim() } : { password });
      if (data.error) setError({ server: data.error });
      else { setPassword(''); setCode(''); onSignedIn(); }
    } catch {
      setError({ network: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hero flex min-h-dvh flex-col px-4 pt-[calc(1rem+env(safe-area-inset-top))] pb-8">
      <header className="mx-auto flex w-full max-w-md flex-wrap items-center justify-between gap-3">
        <Brand onDark subtitle={t('merchantArea')} />
        <Toolbar onDark />
      </header>
      <main className="mx-auto my-auto w-full max-w-md py-8">
        <Card className="animate-in fade-in slide-in-from-bottom-3 p-6 duration-300">
          <div className="mb-4 grid size-12 place-items-center rounded-2xl bg-accent text-accent-foreground"><LockKeyhole aria-hidden="true" /></div>
          <h1 className="text-xl font-extrabold">{t('loginTitle')}</h1>
          <p className="mt-1 mb-5 text-sm text-muted-foreground">{t('loginHint')}</p>
          <form onSubmit={submit} noValidate={false}>
            {accounts && (
              <div className="mb-3">
                <Label htmlFor="username">{t('username')}</Label>
                <Input id="username" required dir="ltr" autoComplete="username" autoCapitalize="none" spellCheck={false}
                  value={username} onChange={(e) => setUsername(e.target.value)} />
              </div>
            )}
            <Label htmlFor="password">{t('password')}</Label>
            <div className="flex gap-2">
              <Input id="password" type={shown ? 'text' : 'password'} autoComplete="current-password" required dir="ltr"
                value={password} onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(error)} aria-describedby={error ? 'login-error' : undefined} />
              <Button type="button" variant="outline" size="icon" onClick={() => setShown(!shown)}
                aria-label={shown ? t('hidePassword') : t('showPassword')} aria-pressed={shown}>
                {shown ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
              </Button>
            </div>
            {accounts && (
              <div className="mt-3">
                <Label htmlFor="code">{t('otpCode')}</Label>
                <Input id="code" required dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6}
                  value={code} onChange={(e) => setCode(e.target.value)} />
              </div>
            )}
            {error && <Alert id="login-error" tone="error" className="mt-3">{error.network ? t('errNetwork') : serverMessage(error.server, t)}</Alert>}
            <Button type="submit" size="lg" className="mt-5 w-full" disabled={busy}>
              {busy && <Loader2 aria-hidden="true" className="animate-spin" />}{busy ? t('signingIn') : t('signIn')}
            </Button>
          </form>
        </Card>
      </main>
    </div>
  );
}
