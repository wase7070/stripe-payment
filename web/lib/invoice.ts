// The customer's payment rules, carried over from public/checkout.js and wallets.js.

// Publishable keys are public by design. Local testing uses test mode; the live site uses live mode.
export const publishableKey = () => (['localhost', '127.0.0.1'].includes(location.hostname)
  ? 'pk_test_51UKmaIGZEgfaDvy0k78xwZ7Cl5R3WL4i3mHrbymeZR8CQ7XuShNjfKp1oR7szCATlXBzLaeRdur6UDnX6Q9ue7RA003LMg7CEd'
  : 'pk_live_51UKmaIGZEgfaDvy0MpwEPf6crHSs9HlymVaK6xw7SgLbZ9EqbVggdDDbFCKbZlIJBDM8olwBWqNuNsL2bK2l3CJO00bckjySwd');

export const CURRENCY = 'kwd';
export const ACCOUNT_COUNTRY = 'AE'; // country of the Stripe account

export type Invoice = { amountStr: string; amountKwd: number; amountFils: number; number: string; sig: string; debug: boolean };

export function readInvoice(search: string): Invoice | null {
  const params = new URLSearchParams(search);
  const amountStr = params.get('amount') || '';
  const amountKwd = parseFloat(amountStr);
  const sig = params.get('sig');
  const number = params.get('inv');
  if (!(Number.isFinite(amountKwd) && amountKwd > 0) || !sig || !number) return null;
  return { amountStr, amountKwd, amountFils: Math.round(amountKwd * 1000), number, sig, debug: params.get('debug') === '1' };
}

export type Receipt = { paid: boolean; amountFils?: number; paymentId?: string; paidAt?: number; card?: { brand?: string; last4?: string } | null };

export async function fetchStatus(invoice: Invoice): Promise<Receipt & { error?: string }> {
  const query = new URLSearchParams({ amount: invoice.amountStr, inv: invoice.number, sig: invoice.sig });
  const res = await fetch('/invoice-status?' + query.toString());
  return res.json();
}

const localKey = (invoice: Invoice) => 'kayal_paid_' + invoice.number;
export function rememberPaid(invoice: Invoice, receipt: Receipt) {
  try { localStorage.setItem(localKey(invoice), JSON.stringify(receipt)); } catch {}
}
export function recallPaid(invoice: Invoice): Receipt | null {
  try { return JSON.parse(localStorage.getItem(localKey(invoice)) || 'null'); } catch { return null; }
}

export async function startPayment(invoice: Invoice) {
  const res = await fetch('/create-payment-intent', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount: invoice.amountFils, invoiceNumber: invoice.number, sig: invoice.sig, currency: CURRENCY }),
  });
  return res.json() as Promise<{ clientSecret?: string; error?: string; paid?: boolean }>;
}

// The receipt of a payment that just succeeded; the server's version is preferred.
export async function receiptAfterSuccess(invoice: Invoice, intent: { id: string; amount: number }): Promise<Receipt> {
  let receipt: Receipt = { paid: true, amountFils: intent.amount, paymentId: intent.id, paidAt: Date.now() };
  try { const s = await fetchStatus(invoice); if (s.paid) receipt = s; } catch {}
  return receipt;
}

export async function paidReceipt(invoice: Invoice): Promise<Receipt | null> {
  try { const s = await fetchStatus(invoice); return s.paid ? s : null; } catch { return null; }
}
