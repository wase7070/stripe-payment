'use client';
import { Languages, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

export function Brand({ subtitle, onDark }: { subtitle: string; onDark?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="flex min-w-0 items-center gap-3">
      <div aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-2xl btn-gold text-2xl font-extrabold">ك</div>
      <div className="min-w-0">
        <div className={cn('truncate text-lg leading-tight font-extrabold', onDark && 'gold-text')}>{t('brand')}</div>
        <div className={cn('truncate text-xs', onDark ? 'text-[#c9c2ad]' : 'text-muted-foreground')}>{subtitle}</div>
      </div>
    </div>
  );
}

export function Toolbar({ onDark }: { onDark?: boolean }) {
  const { t, toggle, lang } = useI18n();
  const { resolvedTheme, setTheme } = useTheme();
  const variant = onDark ? 'onDark' : 'outline';
  return (
    <div className="flex shrink-0 items-center gap-2">
      <Button variant={variant} size="sm" onClick={toggle} lang={lang === 'ar' ? 'en' : 'ar'}>
        <Languages aria-hidden="true" />{t('language')}
      </Button>
      {/* Both icons render and CSS picks one, so server and browser markup match. */}
      <Button variant={variant} size="icon" onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
        aria-label={`${t('themeDark')} / ${t('themeLight')}`}>
        <Moon aria-hidden="true" className="dark:hidden" /><Sun aria-hidden="true" className="hidden dark:block" />
      </Button>
    </div>
  );
}
