import { Check as CheckIcon } from 'lucide-react';

export const Check = () => <CheckIcon aria-hidden="true" className="size-9" strokeWidth={3} />;

// Lucide has no brand logos, so this one is drawn here.
export const Instagram = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="size-4">
    <rect x="3" y="3" width="18" height="18" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.5" cy="6.5" r="1" fill="currentColor" />
  </svg>
);
