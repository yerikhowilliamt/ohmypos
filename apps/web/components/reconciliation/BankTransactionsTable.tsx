'use client';

import * as React from 'react';
import type {
  ColumnDef,
  OnChangeFn,
  SortingState,
} from '@tanstack/react-table';
import type { BankTransactionResponse } from '@ohmypos/api-contracts';
import { Badge } from '@ohmypos/ui/components/badge';
import { cn } from '@ohmypos/ui/lib/utils';
import {
  DataTable,
  SortableHeader,
  type DataTablePagination,
} from '@/components/ui/data-table';
import type { ExportColumn } from '@/lib/export';
import { formatCurrency } from '@/lib/formatters';
import {
  formatTransactionStatus,
  formatTransactionType,
  getFlowIndicatorClasses,
  getTransactionStatusBadgeClasses,
} from '@/lib/vocabulary';

const exportColumns: ExportColumn<BankTransactionResponse>[] = [
  { header: 'Tanggal', accessor: (row) => new Date(row.txnDate) },
  { header: 'Keterangan', accessor: (row) => row.description },
  { header: 'Arah', accessor: (row) => formatTransactionType(row.type) },
  { header: 'Jumlah (IDR)', accessor: (row) => Number(row.amount) },
  { header: 'Status', accessor: (row) => formatTransactionStatus(row.status) },
];

interface BankTransactionsTableProps {
  transactions: BankTransactionResponse[];
  isLoading: boolean;
  /** The row shown in the match panel (UI.5). */
  selectedId: string | null;
  onSelect: (transaction: BankTransactionResponse) => void;
  sorting: SortingState;
  onSortingChange: OnChangeFn<SortingState>;
  pagination: DataTablePagination;
  /** Raw search text, owned by ReconciliationClient; never sent to the summary. */
  search: string;
  onSearchChange: (value: string) => void;
  /** Whole filtered set for Export — `transactions` is one page (DEBT-048). */
  exportAll: () => Promise<BankTransactionResponse[]>;
}

/** Selection lives in context so the column defs stay stable and the button keeps focus. */
const SelectedIdContext = React.createContext<string | null>(null);

function SelectButton({
  transaction,
  onSelect,
}: {
  transaction: BankTransactionResponse;
  onSelect: (transaction: BankTransactionResponse) => void;
}) {
  const isSelected = React.useContext(SelectedIdContext) === transaction.id;
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={() => onSelect(transaction)}
      className={cn(
        'text-left text-text-primary hover:underline',
        isSelected && 'font-semibold',
      )}
    >
      {transaction.description}
    </button>
  );
}

export function BankTransactionsTable({
  transactions,
  isLoading,
  selectedId,
  onSelect,
  sorting,
  onSortingChange,
  pagination,
  search,
  onSearchChange,
  exportAll,
}: BankTransactionsTableProps) {
  const columns = React.useMemo<ColumnDef<BankTransactionResponse>[]>(
    () => [
      {
        accessorFn: (row) => new Date(row.txnDate).getTime(),
        id: 'txnDate',
        header: ({ column }) => (
          <SortableHeader label="Tanggal" column={column} />
        ),
        cell: ({ row }) => (
          <span className="text-text-secondary">
            {new Date(row.original.txnDate).toLocaleDateString('id-ID')}
          </span>
        ),
      },
      {
        accessorKey: 'description',
        filterFn: 'includesString',
        header: ({ column }) => (
          <SortableHeader label="Keterangan" column={column} />
        ),
        // The description is the select control, as in the UI.5 preview.
        cell: ({ row }) => (
          <SelectButton transaction={row.original} onSelect={onSelect} />
        ),
      },
      {
        accessorFn: (row) => Number(row.amount),
        id: 'amount',
        header: ({ column }) => (
          <SortableHeader label="Jumlah" column={column} align="right" />
        ),
        cell: ({ row }) => (
          <span
            className={`numeric font-mono font-medium ${getFlowIndicatorClasses(row.original.type)}`}
          >
            {row.original.type === 'INFLOW' ? '+' : '−'}
            {formatCurrency(row.original.amount)}
          </span>
        ),
        meta: { align: 'right' },
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => (
          <Badge
            className={`text-[11px] ${getTransactionStatusBadgeClasses(row.original.status)}`}
          >
            {formatTransactionStatus(row.original.status)}
          </Badge>
        ),
      },
    ],
    [onSelect],
  );

  return (
    <SelectedIdContext.Provider value={selectedId}>
      <DataTable
        columns={columns}
        data={transactions}
        getRowId={(row) => row.id}
        selectedRowId={selectedId ?? undefined}
        isLoading={isLoading}
        sorting={sorting}
        onSortingChange={onSortingChange}
        pagination={pagination}
        serverSearch={{ value: search, onChange: onSearchChange }}
        searchPlaceholder="Cari keterangan transaksi…"
        searchLabel="Cari transaksi bank"
        emptyMessage="Belum ada mutasi bank. Impor rekening koran terlebih dahulu."
        emptyDescription="Impor rekening koran CSV untuk mulai merekonsiliasi."
        exportColumns={exportColumns}
        // No date-range filter on this screen, so the export-time date is the
        // right label here (DEBT-025 applies to the date-ranged views).
        exportFilename={`transaksi-bank_${new Date().toISOString().slice(0, 10)}.xlsx`}
        exportAll={exportAll}
        exportTotal={pagination.meta.total}
      />
    </SelectedIdContext.Provider>
  );
}
