'use client';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useI18n } from '@/lib/i18n';
import { decimals, formatDate, formatNumber, toMajor } from '@/lib/money';
import { daily, Payment, STATES, stateKey, stateOf } from '@/lib/payments';

const tooltipStyle = { background: 'var(--popover)', border: '1px solid var(--border)', borderRadius: 12, color: 'var(--foreground)', fontSize: 13 };
const tick = { fill: 'var(--muted-foreground)', fontSize: 12 };

export function DailyChart({ payments, currency, days }: { payments: Payment[]; currency: string; days: number }) {
  const { t, lang } = useI18n();
  const rtl = lang === 'ar';
  const points = daily(payments, currency, days);
  const data = points.map((p) => ({ ...p, value: toMajor(p.total, currency) }));
  // The mark keeps Arabic labels in reading order inside the left-to-right chart.
  const day = (ms: number) => (rtl ? '‏' : '') + new Intl.DateTimeFormat(rtl ? 'ar-KW-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short' }).format(ms);
  const money = (value: number) => `${value.toFixed(decimals(currency))} ${currency.toUpperCase()}`;
  return (
    <>
      <div dir="ltr" className="h-64" role="img" aria-label={t('chartDaily')}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
            <defs>
              <linearGradient id="collected" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--chart)" stopOpacity={0.35} /><stop offset="100%" stopColor="var(--chart)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="ms" tickFormatter={day} tick={tick} tickLine={false} axisLine={false} minTickGap={28} reversed={rtl} />
            <YAxis width={52} tick={tick} tickLine={false} axisLine={false} orientation={rtl ? 'right' : 'left'} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(ms) => day(Number(ms))} formatter={(v) => [money(Number(v)), t('collected')]} />
            <Area type="monotone" dataKey="value" stroke="var(--chart)" strokeWidth={2.5} fill="url(#collected)" isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
      {/* The same numbers as text, for screen readers and anyone who prefers a table. */}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer py-2 font-bold text-muted-foreground">{t('chartTable')}</summary>
        <div className="max-h-52 overflow-auto">
          <table className="w-full">
            <thead><tr><th scope="col" className="py-1 text-start">{t('date')}</th><th scope="col" className="py-1 text-end">{t('collected')}</th></tr></thead>
            <tbody>
              {points.filter((p) => p.total !== 0).map((p) =>
                <tr key={p.ms} className="border-t"><td className="py-1">{formatDate(p.ms, lang, false)}</td><td className="py-1 text-end tabular-nums" dir="ltr">{formatNumber(p.total, currency)}</td></tr>)}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}

export function StatusChart({ payments }: { payments: Payment[] }) {
  const { t, lang } = useI18n();
  const rtl = lang === 'ar';
  const data = STATES.map((s) => ({ name: t(stateKey(s)), count: payments.filter((p) => stateOf(p) === s).length })).filter((d) => d.count);
  return (
    <>
      <div dir="ltr" aria-hidden="true" style={{ height: Math.max(120, data.length * 46) }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 4, left: 4, bottom: 0 }}>
            <XAxis type="number" hide reversed={rtl} allowDecimals={false} />
            <YAxis type="category" dataKey="name" width={104} tick={tick} tickLine={false} axisLine={false} orientation={rtl ? 'right' : 'left'} />
            <Tooltip cursor={{ fill: 'var(--muted)' }} contentStyle={tooltipStyle} formatter={(v) => [Number(v), t('count')]} />
            <Bar dataKey="count" fill="var(--chart)" radius={6} barSize={18} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        {data.map((d) => <li key={d.name}>{d.name}: <b className="text-foreground tabular-nums">{d.count}</b></li>)}
      </ul>
    </>
  );
}
