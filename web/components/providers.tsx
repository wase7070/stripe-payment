'use client';
import { ThemeProvider } from 'next-themes';
import { Toaster } from 'sonner';
import { LanguageProvider, useI18n } from '@/lib/i18n';

function Toasts() {
  const { lang } = useI18n();
  return <Toaster position="top-center" richColors dir={lang === 'ar' ? 'rtl' : 'ltr'} />;
}

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="dark" enableSystem storageKey="kayal_theme">
      <LanguageProvider>
        {children}
        <Toasts />
      </LanguageProvider>
    </ThemeProvider>
  );
}
