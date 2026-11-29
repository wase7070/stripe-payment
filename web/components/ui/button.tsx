import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import { cn } from '@/lib/utils';

const button = cva(
  'inline-flex items-center justify-center gap-2 rounded-2xl text-sm font-bold whitespace-nowrap transition-[background-color,transform,opacity] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[.98] disabled:pointer-events-none disabled:opacity-55 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'btn-gold',
        outline: 'border bg-card hover:bg-muted',
        ghost: 'hover:bg-muted',
        onDark: 'bg-white/10 text-white border border-white/20 hover:bg-white/20',
      },
      size: { default: 'h-11 px-4', sm: 'h-10 px-3', lg: 'h-13 px-6 text-base', icon: 'size-11' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export function Button({ className, variant, size, asChild, ...props }:
  React.ComponentProps<'button'> & VariantProps<typeof button> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : 'button';
  return <Comp className={cn(button({ variant, size }), className)} {...props} />;
}
