// Money helpers. Stripe amounts are integers in each currency's smallest unit.
const ZERO = new Set(['bif', 'clp', 'djf', 'gnf', 'jpy', 'kmf', 'krw', 'mga', 'pyg', 'rwf', 'ugx', 'vnd', 'vuv', 'xaf', 'xof', 'xpf']);
const THREE = new Set(['bhd', 'iqd', 'jod', 'kwd', 'lyd', 'omr', 'tnd']);

export const decimals = (currency: string) => (ZERO.has(currency) ? 0 : THREE.has(currency) ? 3 : 2);
export const toMajor = (minor: number, currency: string) => minor / 10 ** decimals(currency);

// Latin digits in both languages, so amounts and invoice numbers read the same everywhere.
export function formatNumber(minor: number, currency: string) {
  const d = decimals(currency);
  return new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).format(toMajor(minor, currency));
}

export function formatDate(ms: number, lang: 'ar' | 'en', withTime = true) {
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-KW-u-nu-latn' : 'en-GB', {
    year: 'numeric', month: 'short', day: 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(ms);
}
