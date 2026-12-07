'use client';

import * as React from 'react';
import { Card, CardContent } from '@ohmypos/ui/components/card';
import { Tabs, TabsList, TabsTrigger } from '@ohmypos/ui/components/tabs';
import { cn } from '@ohmypos/ui/lib/utils';
import { useProfitLoss, type ReportFilters } from '@/hooks/useReports';
import { formatCurrency, formatPercent } from '@/lib/formatters';

export const DASHBOARD_PERIODS = [
  { value: 'today', label: 'Hari ini', days: 1, previousLabel: 'kemarin' },
  {
    value: '7d',
    label: '7 hari',
    days: 7,
    previousLabel: '7 hari sebelumnya',
  },
  {
    value: '30d',
    label: '30 hari',
    days: 30,
    previousLabel: '30 hari sebelumnya',
  },
] as const;

export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number]['value'];

function periodMeta(period: DashboardPeriod) {
  return DASHBOARD_PERIODS.find((p) => p.value === period)!;
}

function toDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function shiftDays(d: Date, days: number): Date {
  const shifted = new Date(d);
  shifted.setDate(shifted.getDate() + days);
  return shifted;
}

/** The period's days ending today, and the same number of days right before them. */
export function periodRanges(
  period: DashboardPeriod,
  now: Date,
): { current: ReportFilters; previous: ReportFilters } {
  const { days } = periodMeta(period);
  const start = shiftDays(now, -(days - 1));
  return {
    current: { startDate: toDateString(start), endDate: toDateString(now) },
    previous: {
      startDate: toDateString(shiftDays(start, -days)),
      endDate: toDateString(shiftDays(start, -1)),
    },
  };
}

/** Percent change, one decimal; null when there is nothing to compare with (never Infinity or NaN). */
export function deltaPct(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return null;
  return Math.round(((current - previous) / Math.abs(previous)) * 1000) / 10;
}

const SHORT_DATE = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

function formatRange({ startDate, endDate }: ReportFilters): string {
  const parse = (s: string) => {
    const [y, m, d] = s.split('-').map(Number);
    return new Date(y, m - 1, d);
  };
  return startDate === endDate
    ? SHORT_DATE.format(parse(endDate))
    : `${SHORT_DATE.format(parse(startDate))} – ${SHORT_DATE.format(parse(endDate))}`;
}

function PeriodCard({
  label,
  value,
  valueClassName,
  children,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  children: React.ReactNode;
}) {
  return (
    <Card className="p-3 shadow-1 bg-surface-raised border-border-default">
      <CardContent className="p-0">
        <p className="text-xs text-text-tertiary">{label}</p>
        <p
          className={cn(
            'mt-1 text-xl font-bold font-mono text-text-primary',
            valueClassName,
          )}
        >
          {value}
        </p>
        <div className="mt-0.5 text-[11px] text-text-secondary">{children}</div>
      </CardContent>
    </Card>
  );
}

/** Dashboard period cards (UI.3): sales, transactions, gross profit and net cash flow for one period. */
export function DashboardPeriodCards({ now }: { now?: Date }) {
  const [period, setPeriod] = React.useState<DashboardPeriod>('today');
  const today = React.useMemo(() => now ?? new Date(), [now]);
  const ranges = React.useMemo(
    () => periodRanges(period, today),
    [period, today],
  );
  const current = useProfitLoss(ranges.current);
  const previous = useProfitLoss(ranges.previous);
  const meta = periodMeta(period);

  const pl = current.data;
  const placeholder = current.isLoading ? '—' : current.isError ? '—' : null;
  const subFallback = current.isLoading
    ? '…'
    : current.isError
      ? 'Gagal memuat'
      : null;

  const sales = Number(pl?.salesRevenue ?? 0);
  const saleCount = pl?.saleCount ?? 0;
  const gross = Number(pl?.grossProfit ?? 0);
  const totalIncome = Number(pl?.totalIncome ?? 0);
  const netCash = Number(pl?.cash.netCashFlow ?? 0);

  const salesDelta = previous.data
    ? deltaPct(sales, Number(previous.data.salesRevenue))
    : null;

  return (
    <section aria-label="Ringkasan periode" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Tabs
          value={period}
          onValueChange={(value) => setPeriod(value as DashboardPeriod)}
        >
          <TabsList>
            {DASHBOARD_PERIODS.map((p) => (
              <TabsTrigger key={p.value} value={p.value}>
                {p.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <p className="text-xs text-text-secondary" data-testid="period-range">
          {formatRange(ranges.current)}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <PeriodCard
          label="Penjualan"
          value={placeholder ?? formatCurrency(pl?.salesRevenue)}
        >
          {subFallback ??
            (previous.isLoading ? (
              '…'
            ) : salesDelta === null ? (
              'Belum ada pembanding'
            ) : (
              <span>
                <span
                  className={
                    salesDelta >= 0
                      ? 'text-accent-inflow'
                      : 'text-accent-outflow'
                  }
                >
                  {salesDelta >= 0 ? '↑' : '↓'}{' '}
                  {formatPercent(Math.abs(salesDelta))}
                </span>{' '}
                dibanding {meta.previousLabel}
              </span>
            ))}
        </PeriodCard>

        <PeriodCard
          label="Transaksi"
          value={placeholder ?? saleCount.toLocaleString('id-ID')}
        >
          {subFallback ??
            (saleCount > 0
              ? `Rata-rata ${formatCurrency(Math.round(sales / saleCount))} per transaksi`
              : 'Belum ada transaksi')}
        </PeriodCard>

        <PeriodCard
          label="Laba kotor"
          value={placeholder ?? formatCurrency(pl?.grossProfit)}
          valueClassName={gross < 0 ? 'text-status-danger' : undefined}
        >
          {subFallback ??
            `Margin ${
              totalIncome > 0
                ? formatPercent(Math.round((gross / totalIncome) * 1000) / 10)
                : '—'
            } · HPP ${formatCurrency(pl?.cogs)}`}
        </PeriodCard>

        <PeriodCard
          label="Arus kas bersih"
          value={
            placeholder ??
            `${netCash > 0 ? '+' : ''}${formatCurrency(pl?.cash.netCashFlow)}`
          }
          valueClassName={
            netCash > 0
              ? 'text-accent-inflow'
              : netCash < 0
                ? 'text-accent-outflow'
                : undefined
          }
        >
          {subFallback ?? (
            <span>
              <span className="text-accent-inflow">↓</span> Masuk{' '}
              {formatCurrency(pl?.cash.totalInflow)} ·{' '}
              <span className="text-accent-outflow">↑</span> Keluar{' '}
              {formatCurrency(pl?.cash.totalOutflow)}
            </span>
          )}
        </PeriodCard>
      </div>
    </section>
  );
}
