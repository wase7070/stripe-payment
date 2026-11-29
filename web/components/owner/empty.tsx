import type { LucideIcon } from 'lucide-react';

// The large, quiet illustration used by every empty screen.
export function Empty({ icon: Icon, title, text, children }: { icon: LucideIcon; title: string; text?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center px-4 py-14 text-center">
      <Icon aria-hidden="true" className="size-28 text-muted-foreground/25" strokeWidth={1.25} />
      <h2 className="mt-6 text-xl font-extrabold">{title}</h2>
      {text && <p className="mt-2 max-w-sm text-sm leading-7 text-muted-foreground">{text}</p>}
      {children && <div className="mt-5">{children}</div>}
    </div>
  );
}
