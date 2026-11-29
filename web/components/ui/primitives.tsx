import { AlertCircle, CheckCircle2, Info } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Card = ({ className, ...props }: React.ComponentProps<'section'>) =>
  <section className={cn('rounded-3xl border bg-card p-5 shadow-[0_1px_2px_rgb(20_16_8/.06),0_14px_32px_-22px_rgb(20_16_8/.35)]', className)} {...props} />;

const control = 'h-12 w-full rounded-full border border-input bg-card px-4 text-base outline-none transition-shadow focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive md:text-sm';

export const Input = ({ className, ...props }: React.ComponentProps<'input'>) =>
  <input className={cn(control, className)} {...props} />;

// A native select: keyboard, screen readers and phone pickers work without extra code.
export const Select = ({ className, ...props }: React.ComponentProps<'select'>) =>
  <select className={cn(control, 'pe-9', className)} {...props} />;

export const Label = ({ className, ...props }: React.ComponentProps<'label'>) =>
  <label className={cn('mb-1.5 block text-sm font-bold', className)} {...props} />;

export const Skeleton = ({ className }: { className?: string }) =>
  <div aria-hidden="true" className={cn('animate-pulse rounded-lg bg-muted', className)} />;

const TONES = {
  error: ['bg-destructive-soft text-destructive', AlertCircle],
  success: ['bg-success-soft text-success', CheckCircle2],
  info: ['bg-accent text-accent-foreground', Info],
} as const;

export function Alert({ tone = 'info', children, className, id }: { tone?: keyof typeof TONES; children: React.ReactNode; className?: string; id?: string }) {
  const [style, Icon] = TONES[tone];
  return (
    <div id={id} role={tone === 'error' ? 'alert' : 'status'} className={cn('flex items-start gap-2.5 rounded-xl p-3 text-sm font-medium', style, className)}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
