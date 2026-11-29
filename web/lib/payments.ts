import type { Key } from './i18n';

export type Payment = {
  id: string;
  invoice: string | null;
  status: string;
  currency: string;
  amount: number;
  received: number;
  refunded: number;
  disputed: boolean;
  card: { brand: string; last4: string } | null;
  created: number;
};

export type Money = { amount: number; currency: string };
export type Balance = { livemode: boolean; available: Money[]; pending: Money[] };
export type Payments = { days: number; truncated: boolean; payments: Payment[] };

export const STATES = ['succeeded', 'partial', 'refunded', 'disputed', 'processing', 'unfinished', 'canceled'] as const;
export type State = (typeof STATES)[number];

export function stateOf(p: Payment): State {
  if (p.disputed) return 'disputed';
  if (p.status === 'succeeded') {
    if (p.refunded <= 0) return 'succeeded';
    return p.refunded >= p.received ? 'refunded' : 'partial';
  }
  if (p.status === 'canceled') return 'canceled';
  if (p.status === 'processing' || p.status === 'requires_capture') return 'processing';
  return 'unfinished';
}

export const stateKey = (s: State) => `st_${s}` as Key;

// Totals are always for one currency: amounts in different currencies are never added together.
export function summarise(payments: Payment[], currency: string) {
  const rows = payments.filter((p) => p.currency === currency);
  // Money under dispute is not counted as collected.
  const paid = rows.filter((p) => p.status === 'succeeded' && !p.disputed);
  return {
    collected: paid.reduce((sum, p) => sum + p.received - p.refunded, 0),
    refunded: paid.reduce((sum, p) => sum + p.refunded, 0),
    paidCount: paid.length,
    unfinished: rows.filter((p) => stateOf(p) === 'unfinished').length,
  };
}

const dayKey = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
};

// One point per calendar day, including days with nothing collected.
export function daily(payments: Payment[], currency: string, days: number, now = Date.now()) {
  const totals = new Map<string, number>();
  for (const p of payments) {
    if (p.currency !== currency || p.status !== 'succeeded' || p.disputed) continue;
    totals.set(dayKey(p.created), (totals.get(dayKey(p.created)) || 0) + p.received - p.refunded);
  }
  const today = new Date(now);
  return Array.from({ length: days + 1 }, (_, i) => {
    const ms = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - i)).getTime();
    return { ms, total: totals.get(dayKey(ms)) || 0 };
  });
}
