'use client';

import * as React from 'react';
import { Download } from 'lucide-react';
import type { ProfitLossResponse } from '@ohmypos/api-contracts';
import { Button } from '@ohmypos/ui/components/button';
import { Card, CardContent } from '@ohmypos/ui/components/card';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { cn } from '@ohmypos/ui/lib/utils';
import { exportRowsToXlsx, rangeSuffix, type ExportColumn } from '@/lib/export';
import type { ReportFilters } from '@/hooks/useReports';
import { formatCurrency, formatPercent } from '@/lib/formatters';
import {
  buildStatementExportRows,
  buildStatementLines,
  type StatementExportRow,
  type StatementLine,
} from '@/lib/profit-loss-statement';
import { getFlowIndicatorClassesForAmount } from '@/lib/vocabulary';

const exportColumns: ExportColumn<StatementExportRow>[] = [
  { header: 'Pos', accessor: (row) => row.pos },
  { header: 'Jumlah (IDR)', accessor: (row) => row.amount },
  { header: '% Pendapatan', accessor: (row) => row.pctOfIncome },
];

interface ProfitLossViewProps {
  data: ProfitLossResponse | undefined;
  isLoading: boolean;
  /** The report's date range, for the export filename (DEBT-025). */
  filters: ReportFilters;
  /** Shown beside the statement on wide screens, e.g. the per-branch panel. */
  aside?: React.ReactNode;
}

function KpiCard({
  label,
  value,
  valueClassName,
  helper,
}: {
  label: string;
  value: string;
  valueClassName?: string;
  helper?: string;
}) {
  return (
    <Card className="p-4">
      <CardContent className="p-0">
        <p className="text-xs text-text-tertiary">{label}</p>
        <p
          className={`mt-1 text-xl font-bold font-mono ${valueClassName ?? 'text-text-primary'}`}
        >
          {value}
        </p>
        {helper && (
          <p className="mt-0.5 text-[11px] text-text-secondary">{helper}</p>
        )}
      </CardContent>
    </Card>
  );
}

function amountClass(line: StatementLine): string {
  if (line.isCost) return 'text-accent-outflow';
  if (line.kind === 'net')
    return getFlowIndicatorClassesForAmount(line.amount ?? '0');
  return 'text-text-primary';
}

function StatementRow({ line }: { line: StatementLine }) {
  if (line.kind === 'header') {
    return (
      <tr>
        <th
          scope="rowgroup"
          colSpan={3}
          className="pt-4 pb-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary"
        >
          {line.label}
        </th>
      </tr>
    );
  }
  const emphasis = line.kind !== 'line';
  return (
    <tr
      data-testid="statement-line"
      className={cn(
        emphasis && 'border-t border-border-default font-semibold',
        line.kind === 'net' && 'bg-surface-muted text-base',
      )}
    >
      <th
        scope="row"
        className={cn(
          'py-2 pr-3 text-left font-normal text-text-primary',
          emphasis && 'font-semibold',
          line.kind === 'net' && 'pl-2',
        )}
      >
        {line.label}
      </th>
      <td className={cn('py-2 pr-3 text-right font-mono', amountClass(line))}>
        {line.isCost ? '−' : ''}
        {formatCurrency(line.amount)}
      </td>
      <td className="w-24 py-2 pr-2 text-right font-mono text-xs text-text-secondary">
        {formatPercent(line.pctOfIncome)}
      </td>
    </tr>
  );
}

/** Laba Rugi as a statement (UI.6) beside the cash view, kept apart per ADR-017. */
export function ProfitLossView({
  data,
  isLoading,
  filters,
  aside,
}: ProfitLossViewProps) {
  const [isExporting, setIsExporting] = React.useState(false);
  const lines = React.useMemo(
    () => (data ? buildStatementLines(data) : []),
    [data],
  );

  const handleExport = React.useCallback(async () => {
    if (!data) return;
    setIsExporting(true);
    try {
      await exportRowsToXlsx(
        `laba-rugi_${rangeSuffix(filters.startDate, filters.endDate)}.xlsx`,
        exportColumns,
        buildStatementExportRows(data),
      );
    } finally {
      setIsExporting(false);
    }
    // The range belongs in the deps: without it, changing the date range and
    // exporting writes the PREVIOUS range into the filename (DEBT-025).
  }, [data, filters.startDate, filters.endDate]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
        <Skeleton className="h-[280px] w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    );
  }

  const grossMargin = lines.find((l) => l.label === 'Laba kotor')?.pctOfIncome;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          size="default"
          onClick={handleExport}
          disabled={!data || isExporting}
        >
          <Download className="size-4" />
          Export
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard
          label="Pendapatan"
          value={formatCurrency(data?.totalIncome)}
          valueClassName="text-accent-inflow"
        />
        <KpiCard
          label="Laba kotor"
          value={formatCurrency(data?.grossProfit)}
          valueClassName={getFlowIndicatorClassesForAmount(
            data?.grossProfit ?? '0',
          )}
          helper={data ? `margin ${formatPercent(grossMargin)}` : undefined}
        />
        <KpiCard
          label="Laba bersih"
          value={formatCurrency(data?.netProfit)}
          valueClassName={getFlowIndicatorClassesForAmount(
            data?.netProfit ?? '0',
          )}
          helper={
            data ? `margin ${formatPercent(data.netMarginPct)}` : undefined
          }
        />
      </div>

      <div
        className={cn(
          'grid grid-cols-1 gap-4',
          aside && 'lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start',
        )}
      >
        <Card className="p-4">
          <CardContent className="p-0">
            {data ? (
              <table className="w-full text-sm">
                <caption className="sr-only">Laporan laba rugi</caption>
                <thead>
                  <tr className="text-xs text-text-tertiary">
                    <th scope="col" className="pb-2 text-left font-medium">
                      Pos
                    </th>
                    <th
                      scope="col"
                      className="pb-2 pr-3 text-right font-medium"
                    >
                      Jumlah
                    </th>
                    <th
                      scope="col"
                      className="pb-2 pr-2 text-right font-medium"
                    >
                      % pendapatan
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line, index) => (
                    <StatementRow key={`${index}:${line.label}`} line={line} />
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="py-6 text-center text-sm text-text-secondary">
                Belum ada data untuk periode ini.
              </p>
            )}
          </CardContent>
        </Card>
        {aside}
      </div>

      <Card className="p-4">
        <CardContent className="p-0 space-y-3">
          <p className="text-sm font-semibold text-text-primary">
            Arus Kas Periode Ini
          </p>
          <p className="text-xs text-text-secondary">
            Berbeda dari laba bersih di atas: laba bersih tidak menghitung
            pembelian bahan baku yang belum terjual, arus kas menghitungnya
            (ADR-017).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div>
              <p className="text-xs text-text-tertiary">Kas Masuk</p>
              <p className="mt-0.5 font-mono text-sm text-accent-inflow">
                {formatCurrency(data?.cash.totalInflow)}
              </p>
            </div>
            <div>
              <p className="text-xs text-text-tertiary">Kas Keluar</p>
              <p className="mt-0.5 font-mono text-sm text-accent-outflow">
                {formatCurrency(data?.cash.totalOutflow)}
              </p>
            </div>
            <div>
              <p className="text-xs text-text-tertiary">
                Kas Keluar untuk Bahan Baku
              </p>
              <p className="mt-0.5 font-mono text-sm text-accent-outflow">
                {formatCurrency(data?.cash.materialCashOutflow)}
              </p>
            </div>
            <div>
              <p className="text-xs text-text-tertiary">Arus Kas Bersih</p>
              <p
                className={`mt-0.5 font-mono text-sm ${getFlowIndicatorClassesForAmount(
                  data?.cash.netCashFlow ?? '0',
                )}`}
              >
                {formatCurrency(data?.cash.netCashFlow)}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
