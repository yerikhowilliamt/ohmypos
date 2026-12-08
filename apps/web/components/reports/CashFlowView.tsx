'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download } from 'lucide-react';
import type { CashFlowDayRow, CashFlowResponse } from '@ohmypos/api-contracts';
import { Button } from '@ohmypos/ui/components/button';
import { Card, CardContent } from '@ohmypos/ui/components/card';
import { Label } from '@ohmypos/ui/components/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ohmypos/ui/components/select';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { cn } from '@ohmypos/ui/lib/utils';
import { DataTable, SortableHeader } from '@/components/ui/data-table';
import { useAccounts } from '@/hooks/useAccounts';
import type { CashFlowFilters } from '@/hooks/useReports';
import { exportRowsToXlsx, rangeSuffix, type ExportColumn } from '@/lib/export';
import { formatCurrency } from '@/lib/formatters';
import {
  getFlowIndicatorClasses,
  getFlowIndicatorClassesForAmount,
} from '@/lib/vocabulary';

/** Sentinel Select value for "all accounts": Radix Select rejects an empty string. */
export const ALL_ACCOUNTS_VALUE = 'ALL';

export interface CashFlowLine {
  kind: 'header' | 'line' | 'total' | 'balance';
  label: string;
  amount: string | null;
  /** `out` lines print with a minus and export as negative numbers. */
  tone: 'in' | 'out' | 'net' | 'plain';
}

/** One list for both the screen and the export, so the two cannot drift. */
export function buildCashFlowLines(data: CashFlowResponse): CashFlowLine[] {
  const line = (
    kind: CashFlowLine['kind'],
    label: string,
    amount: string | null,
    tone: CashFlowLine['tone'] = 'plain',
  ): CashFlowLine => ({ kind, label, amount, tone });
  return [
    line('balance', 'Saldo awal', data.openingBalance),
    line('header', 'Kas masuk', null),
    ...data.inflowByCategory.map((c) =>
      line('line', c.categoryName, c.amount, 'in'),
    ),
    line('total', 'Total kas masuk', data.totalInflow, 'in'),
    line('header', 'Kas keluar', null),
    ...data.outflowByCategory.map((c) =>
      line('line', c.categoryName, c.amount, 'out'),
    ),
    line('total', 'Total kas keluar', data.totalOutflow, 'out'),
    line('total', 'Arus kas bersih', data.netCashFlow, 'net'),
    line('balance', 'Saldo akhir', data.closingBalance),
  ];
}

export interface CashFlowExportRow {
  pos: string;
  amount: number | null;
}

/** Outflows are negative in the sheet, like the Laba Rugi export. */
export function buildCashFlowExportRows(
  data: CashFlowResponse,
): CashFlowExportRow[] {
  return buildCashFlowLines(data).map((l) => ({
    pos: l.label,
    amount:
      l.amount === null ? null : Number(l.amount) * (l.tone === 'out' ? -1 : 1),
  }));
}

const statementExportColumns: ExportColumn<CashFlowExportRow>[] = [
  { header: 'Pos', accessor: (row) => row.pos },
  { header: 'Jumlah (IDR)', accessor: (row) => row.amount },
];

const dayColumns: ColumnDef<CashFlowDayRow>[] = [
  {
    accessorKey: 'date',
    header: ({ column }) => <SortableHeader label="Tanggal" column={column} />,
    cell: ({ row }) => (
      <span className="font-mono text-text-primary">{row.original.date}</span>
    ),
  },
  {
    accessorFn: (row) => Number(row.inflow),
    id: 'inflow',
    header: ({ column }) => (
      <SortableHeader label="Kas Masuk" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span
        className={`font-mono tabular-nums ${getFlowIndicatorClasses('INFLOW')}`}
      >
        {formatCurrency(row.original.inflow)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.outflow),
    id: 'outflow',
    header: ({ column }) => (
      <SortableHeader label="Kas Keluar" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span
        className={`font-mono tabular-nums ${getFlowIndicatorClasses('OUTFLOW')}`}
      >
        {formatCurrency(row.original.outflow)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.closingBalance),
    id: 'closingBalance',
    header: ({ column }) => (
      <SortableHeader label="Saldo Akhir Hari" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span className="font-mono tabular-nums text-text-primary">
        {formatCurrency(row.original.closingBalance)}
      </span>
    ),
    meta: { align: 'right' },
  },
];

const dayExportColumns: ExportColumn<CashFlowDayRow>[] = [
  { header: 'Tanggal', accessor: (row) => new Date(row.date) },
  { header: 'Kas Masuk (IDR)', accessor: (row) => Number(row.inflow) },
  { header: 'Kas Keluar (IDR)', accessor: (row) => Number(row.outflow) },
  {
    header: 'Saldo Akhir Hari (IDR)',
    accessor: (row) => Number(row.closingBalance),
  },
];

/** The account filter, shown inside the report filter bar. */
export function CashFlowAccountFilter({
  accountId,
  onChange,
}: {
  accountId?: string;
  onChange: (accountId: string | undefined) => void;
}) {
  const { data: accounts = [] } = useAccounts();
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor="report-account">Akun</Label>
      <Select
        value={accountId ?? ALL_ACCOUNTS_VALUE}
        onValueChange={(value) =>
          onChange(value === ALL_ACCOUNTS_VALUE ? undefined : value)
        }
      >
        <SelectTrigger id="report-account" className="sm:w-[200px]">
          <SelectValue placeholder="Semua Akun" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL_ACCOUNTS_VALUE}>Semua Akun</SelectItem>
          {accounts.map((a) => (
            <SelectItem key={a.id} value={a.id}>
              {a.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function KpiCard({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName: string;
}) {
  return (
    <Card className="p-4">
      <CardContent className="p-0">
        <p className="text-xs text-text-tertiary">{label}</p>
        <p className={cn('mt-1 text-xl font-bold font-mono', valueClassName)}>
          {value}
        </p>
      </CardContent>
    </Card>
  );
}

function StatementRow({ line }: { line: CashFlowLine }) {
  if (line.kind === 'header') {
    return (
      <tr>
        <th
          scope="rowgroup"
          colSpan={2}
          className="pt-4 pb-1 text-left text-xs font-semibold uppercase tracking-wider text-text-secondary"
        >
          {line.label}
        </th>
      </tr>
    );
  }
  const emphasis = line.kind !== 'line';
  const amountClass = {
    in: 'text-accent-inflow',
    out: 'text-accent-outflow',
    net: getFlowIndicatorClassesForAmount(line.amount ?? '0'),
    plain: 'text-text-primary',
  }[line.tone];
  return (
    <tr
      data-testid="cash-flow-line"
      className={cn(
        emphasis && 'border-t border-border-default font-semibold',
        line.kind === 'balance' && 'bg-surface-muted text-base',
      )}
    >
      <th
        scope="row"
        className={cn(
          'py-2 pr-3 text-left font-normal text-text-primary',
          emphasis && 'font-semibold',
          line.kind === 'balance' && 'pl-2',
        )}
      >
        {line.label}
      </th>
      <td className={cn('py-2 pr-2 text-right font-mono', amountClass)}>
        {line.tone === 'out' && Number(line.amount) !== 0 ? '−' : ''}
        {formatCurrency(line.amount)}
      </td>
    </tr>
  );
}

interface CashFlowViewProps {
  data: CashFlowResponse | undefined;
  isLoading: boolean;
  /** The report's date range, for the export filenames (DEBT-025). */
  filters: CashFlowFilters;
}

/** Arus Kas: saldo awal → masuk/keluar per kategori → saldo akhir, plus a daily table. */
export function CashFlowView({ data, isLoading, filters }: CashFlowViewProps) {
  const [isExporting, setIsExporting] = React.useState(false);
  const lines = React.useMemo(
    () => (data ? buildCashFlowLines(data) : []),
    [data],
  );
  const suffix = rangeSuffix(filters.startDate, filters.endDate);

  const handleExport = React.useCallback(async () => {
    if (!data) return;
    setIsExporting(true);
    try {
      await exportRowsToXlsx(
        `arus-kas_${suffix}.xlsx`,
        statementExportColumns,
        buildCashFlowExportRows(data),
      );
    } finally {
      setIsExporting(false);
    }
  }, [data, suffix]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-[280px] w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={handleExport}
          disabled={!data || isExporting}
        >
          <Download className="size-4" />
          Export Laporan
        </Button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Saldo Awal"
          value={formatCurrency(data?.openingBalance)}
          valueClassName="text-text-primary"
        />
        <KpiCard
          label="Kas Masuk"
          value={formatCurrency(data?.totalInflow)}
          valueClassName="text-accent-inflow"
        />
        <KpiCard
          label="Kas Keluar"
          value={formatCurrency(data?.totalOutflow)}
          valueClassName="text-accent-outflow"
        />
        <KpiCard
          label="Saldo Akhir"
          value={formatCurrency(data?.closingBalance)}
          valueClassName="text-text-primary"
        />
      </div>

      <Card className="p-4">
        <CardContent className="p-0">
          {data ? (
            <table className="w-full text-sm">
              <caption className="sr-only">Laporan arus kas</caption>
              <thead>
                <tr className="text-xs text-text-tertiary">
                  <th scope="col" className="pb-2 text-left font-medium">
                    Pos
                  </th>
                  <th scope="col" className="pb-2 pr-2 text-right font-medium">
                    Jumlah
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

      <DataTable
        columns={dayColumns}
        data={data?.days ?? []}
        emptyMessage="Belum ada data arus kas pada rentang ini."
        emptyDescription="Coba ubah tanggal atau akunnya."
        exportColumns={dayExportColumns}
        exportFilename={`arus-kas-harian_${suffix}.xlsx`}
      />
    </div>
  );
}
