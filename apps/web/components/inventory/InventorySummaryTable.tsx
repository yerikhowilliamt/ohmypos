'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ChevronRight } from 'lucide-react';
import { Badge } from '@ohmypos/ui/components/badge';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { cn } from '@ohmypos/ui/lib/utils';
import { DataTable, SortableHeader } from '@/components/ui/data-table';
import type { ExportColumn } from '@/lib/export';
import { formatQuantity } from '@/lib/formatters';
import {
  daysElapsed,
  forecastRow,
  LEVEL_SCALE,
  levelPercent,
} from '@/lib/inventory-forecast';
import { InventoryRowDetail } from './InventoryRowDetail';
import {
  formatStockStatus,
  getFlowIndicatorClasses,
  getStockStatusBadgeClasses,
} from '@/lib/vocabulary';
import type { InventorySummaryRow, StockStatus } from '@ohmypos/api-contracts';

interface InventorySummaryTableProps {
  rows: InventorySummaryRow[];
  isLoading?: boolean;
  /** `YYYY-MM` period the summary was fetched for — only used to name the export file. */
  period?: string;
  /** Injectable clock for the forecast; defaults to now. */
  now?: Date;
}

type StatusFilter = 'ALL' | StockStatus;

const STATUS_FILTERS: {
  value: StatusFilter;
  label: string;
  note: string;
  className: string;
}[] = [
  {
    value: 'ALL',
    label: 'Semua bahan',
    note: 'dipantau periode ini',
    className: 'text-text-primary',
  },
  {
    value: 'OK',
    label: 'Aman',
    note: 'di atas batas minimum',
    className: 'text-status-success',
  },
  {
    value: 'LOW',
    label: 'Menipis',
    note: 'di bawah batas minimum',
    className: 'text-status-warning',
  },
  {
    value: 'OUT',
    label: 'Habis',
    note: 'stok sudah habis',
    className: 'text-status-danger',
  },
];

const LEVEL_BAR_CLASSES: Record<StockStatus, string> = {
  OK: 'bg-status-success',
  LOW: 'bg-status-warning',
  OUT: 'bg-status-danger',
};

const columns: ColumnDef<InventorySummaryRow>[] = [
  {
    accessorKey: 'name',
    header: ({ column }) => (
      <SortableHeader label="Bahan Baku" column={column} />
    ),
    cell: ({ row, table }) => {
      const isOpen = row.getIsExpanded();
      return (
        <div>
          <button
            type="button"
            aria-expanded={isOpen}
            // One row open at a time (UI.4 decision).
            onClick={() => table.setExpanded(isOpen ? {} : { [row.id]: true })}
            className="flex items-center gap-1 text-left font-medium text-text-primary hover:underline"
          >
            <ChevronRight
              aria-hidden
              className={cn(
                'size-4 shrink-0 text-text-tertiary transition-transform',
                isOpen && 'rotate-90',
              )}
            />
            {row.original.name}
          </button>
          <div className="pl-5 text-xs text-text-tertiary">
            {row.original.unit}
          </div>
        </div>
      );
    },
    filterFn: 'includesString',
  },
  {
    accessorFn: (row) => Number(row.openingQuantity),
    id: 'openingQuantity',
    header: ({ column }) => (
      <SortableHeader label="Stok Awal" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span className="font-mono tabular-nums text-text-primary">
        {formatQuantity(row.original.openingQuantity)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.inQuantity),
    id: 'inQuantity',
    header: ({ column }) => (
      <SortableHeader label="Masuk" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span
        className={`font-mono tabular-nums ${getFlowIndicatorClasses('IN')}`}
      >
        {formatQuantity(row.original.inQuantity)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.outQuantity),
    id: 'outQuantity',
    header: ({ column }) => (
      <SortableHeader label="Keluar" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span
        className={`font-mono tabular-nums ${getFlowIndicatorClasses('OUT')}`}
      >
        {formatQuantity(row.original.outQuantity)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.closingQuantity),
    id: 'closingQuantity',
    header: ({ column }) => (
      <SortableHeader label="Stok Akhir" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span className="font-mono tabular-nums font-semibold text-text-primary">
        {formatQuantity(row.original.closingQuantity)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    accessorFn: (row) => Number(row.lowStockThreshold),
    id: 'lowStockThreshold',
    header: ({ column }) => (
      <SortableHeader label="Batas Minimum" column={column} align="right" />
    ),
    cell: ({ row }) => (
      <span className="font-mono tabular-nums text-text-tertiary">
        {formatQuantity(row.original.lowStockThreshold)}
      </span>
    ),
    meta: { align: 'right' },
  },
  {
    id: 'level',
    header: 'Level',
    enableSorting: false,
    cell: ({ row }) => {
      const closing = Number(row.original.closingQuantity);
      const minimum = Number(row.original.lowStockThreshold);
      return (
        <div
          role="img"
          aria-label={`Stok ${formatQuantity(closing, row.original.unit)} dari batas minimum ${formatQuantity(minimum, row.original.unit)}`}
          className="relative h-2 w-24 rounded-full bg-surface-muted"
        >
          <div
            className={cn(
              'h-full rounded-full',
              LEVEL_BAR_CLASSES[row.original.status],
            )}
            style={{ width: `${levelPercent(closing, minimum)}%` }}
          />
          {minimum > 0 && (
            <div
              aria-hidden
              data-testid="level-minimum"
              className="absolute -top-1 h-4 w-0.5 bg-text-primary"
              style={{ left: `${100 / LEVEL_SCALE}%` }}
            />
          )}
        </div>
      );
    },
  },
  {
    accessorKey: 'status',
    header: ({ column }) => <SortableHeader label="Status" column={column} />,
    cell: ({ row }) => (
      <Badge
        className={getStockStatusBadgeClasses(row.original.status)}
        aria-label={`Status stok: ${formatStockStatus(row.original.status)}`}
      >
        {formatStockStatus(row.original.status)}
      </Badge>
    ),
    filterFn: 'equalsString',
  },
];

const exportColumns: ExportColumn<InventorySummaryRow>[] = [
  { header: 'Bahan Baku', accessor: (row) => row.name },
  { header: 'Satuan', accessor: (row) => row.unit },
  { header: 'Stok Awal', accessor: (row) => Number(row.openingQuantity) },
  { header: 'Masuk', accessor: (row) => Number(row.inQuantity) },
  { header: 'Keluar', accessor: (row) => Number(row.outQuantity) },
  { header: 'Stok Akhir', accessor: (row) => Number(row.closingQuantity) },
  {
    header: 'Batas Minimum',
    accessor: (row) => Number(row.lowStockThreshold),
  },
  { header: 'Status', accessor: (row) => formatStockStatus(row.status) },
];

/** Dashboard 5 summary table; figures come from the server, the forecast is derived (UI.4). */
export function InventorySummaryTable({
  rows,
  isLoading = false,
  period,
  now,
}: InventorySummaryTableProps) {
  const [filter, setFilter] = React.useState<StatusFilter>('ALL');
  const today = React.useMemo(() => now ?? new Date(), [now]);
  const days = daysElapsed(
    period ??
      `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`,
    today,
  );
  const visibleRows = React.useMemo(
    () =>
      filter === 'ALL' ? rows : rows.filter((row) => row.status === filter),
    [rows, filter],
  );

  if (isLoading) {
    return (
      <div className="rounded-md border border-border-default bg-surface-raised overflow-hidden">
        <div className="p-4 space-y-3">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-9 w-full" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div
        role="group"
        aria-label="Saring status stok"
        className="grid grid-cols-2 gap-3 lg:grid-cols-4"
      >
        {STATUS_FILTERS.map((f) => {
          const count =
            f.value === 'ALL'
              ? rows.length
              : rows.filter((row) => row.status === f.value).length;
          const active = filter === f.value;
          return (
            <button
              key={f.value}
              type="button"
              aria-pressed={active}
              onClick={() => setFilter(f.value)}
              className={cn(
                'flex flex-col items-start gap-0.5 rounded-md border bg-surface-raised p-3 text-left shadow-1 transition-colors',
                active
                  ? 'border-brand-primary ring-1 ring-brand-primary'
                  : 'border-border-default hover:border-border-strong',
              )}
            >
              <span className="text-xs text-text-tertiary">{f.label}</span>
              <span
                className={cn(
                  'font-heading text-xl font-bold tabular-nums',
                  f.className,
                )}
              >
                {count}
              </span>
              <span className="text-[11px] text-text-secondary">{f.note}</span>
            </button>
          );
        })}
      </div>

      <DataTable
        columns={columns}
        data={visibleRows}
        getRowId={(row) => row.rawMaterialId}
        renderExpandedRow={(row) => (
          <InventoryRowDetail
            row={row.original}
            forecast={forecastRow(row.original, days)}
          />
        )}
        searchColumns={['name']}
        searchPlaceholder="Cari bahan baku..."
        searchLabel="Cari bahan baku"
        emptyMessage="Belum ada data stok pada periode ini. Coba ubah rentang tanggalnya."
        emptyDescription="Belum ada bahan baku atau pergerakan stok pada periode ini."
        exportColumns={exportColumns}
        exportFilename={`ringkasan-stok_${period ?? new Date().toISOString().slice(0, 7)}.xlsx`}
      />
      <p className="text-xs text-text-secondary">
        Garis tegak pada Level = batas minimum. Stok terpusat untuk semua
        cabang.
      </p>
    </div>
  );
}
