'use client';

import * as React from 'react';
import type {
  BankTransactionResponse,
  ReconciliationSortBy,
  TransactionStatus,
} from '@ohmypos/api-contracts';
import type { OnChangeFn, SortingState } from '@tanstack/react-table';
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from '@ohmypos/ui/components/alert';
import { Button } from '@ohmypos/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@ohmypos/ui/components/dialog';
import { Label } from '@ohmypos/ui/components/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@ohmypos/ui/components/select';
import { ApiError } from '@/lib/api';
import { TRANSACTION_STATUS_LABELS } from '@/lib/vocabulary';
import { useAccounts } from '@/hooks/useExpenses';
import {
  fetchReconciliationTransactionsPage,
  useReconciliationSummary,
  useReconciliationTransactions,
  type ReconciliationFilters,
} from '@/hooks/useReconciliation';
import { fetchAllPages } from '@/lib/fetchAllPages';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { BankStatementImportCard } from '@/components/reconciliation/BankStatementImportCard';
import { BankTransactionsTable } from '@/components/reconciliation/BankTransactionsTable';
import { MatchReviewQueue } from '@/components/reconciliation/MatchReviewQueue';
import { ReconciliationMatchPanel } from '@/components/reconciliation/ReconciliationMatchPanel';
import { ReconciliationSummaryCards } from '@/components/reconciliation/ReconciliationSummaryCards';
import { SplitAllocationDialog } from '@/components/reconciliation/SplitAllocationDialog';

const DEFAULT_PAGE_SIZE = 10;

/** Sentinel Select values for "all" — Radix Select rejects an empty string value. */
const ALL_ACCOUNTS_VALUE = '__all_accounts__';
const ALL_STATUS_VALUE = '__all_status__';

const STATUS_OPTIONS: TransactionStatus[] = [
  'UNRESOLVED',
  'PENDING_REVIEW',
  'PARTIALLY_ALLOCATED',
  'MATCHED',
];

/** Column ids that exist as backend sort keys (`ReconciliationSortBySchema`).
 * A sort header whose id is not here would silently fall back to txnDate. */
const SORTABLE_COLUMN_IDS: ReconciliationSortBy[] = [
  'txnDate',
  'amount',
  'description',
  'createdAt',
];

function toReconciliationSortBy(
  columnId: string | undefined,
): ReconciliationSortBy {
  return SORTABLE_COLUMN_IDS.includes(columnId as ReconciliationSortBy)
    ? (columnId as ReconciliationSortBy)
    : 'txnDate';
}

/** A 403 here means the role changed after render; report it, the API is the authority. */
function isForbidden(error: unknown): boolean {
  return error instanceof ApiError && error.status === 403;
}

export function ReconciliationClient() {
  const [searchInput, setSearchInput] = React.useState('');
  const search = useDebouncedValue(searchInput, 300);
  const [accountId, setAccountId] = React.useState('');
  const [status, setStatus] = React.useState<TransactionStatus | ''>('');
  const [page, setPage] = React.useState(1);
  const [limit, setLimit] = React.useState(DEFAULT_PAGE_SIZE);
  const [sorting, setSorting] = React.useState<SortingState>([
    { id: 'txnDate', desc: true },
  ]);
  const [selected, setSelected] =
    React.useState<BankTransactionResponse | null>(null);
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [importOpen, setImportOpen] = React.useState(false);
  const panelRef = React.useRef<HTMLDivElement>(null);

  // Reset to page 1 on keystroke, before the debounce, so a stale page is never requested.
  const handleSearchChange = React.useCallback((value: string) => {
    setSearchInput(value);
    setPage(1);
  }, []);

  // A sort change invalidates the page number — page 3 of the old ordering is
  // not page 3 of the new one.
  const handleSortingChange: OnChangeFn<SortingState> = (updater) => {
    setSorting((current) =>
      typeof updater === 'function' ? updater(current) : updater,
    );
    setPage(1);
  };

  const filters: ReconciliationFilters = React.useMemo(() => {
    const activeSort = sorting[0];
    return {
      // `useReconciliationSummary` strips this back out — see `summaryFilters`.
      search: search || undefined,
      accountId: accountId || undefined,
      status: status || undefined,
      page,
      limit,
      sortBy: toReconciliationSortBy(activeSort?.id),
      sortOrder:
        activeSort?.desc === false ? ('asc' as const) : ('desc' as const),
    };
  }, [search, accountId, status, page, limit, sorting]);

  // Stable, so the table's column defs (and the focused button) survive re-renders.
  const handleSelect = React.useCallback(
    (transaction: BankTransactionResponse) => {
      setSelected(transaction);
      // shortcut: back-office pages scroll the window, so lg:sticky cannot
      // hold the panel; scroll it into view instead until the shell lets <main> scroll.
      const rect = panelRef.current?.getBoundingClientRect();
      if (rect && (rect.top < 0 || rect.top > window.innerHeight - 120)) {
        panelRef.current?.scrollIntoView({
          behavior: 'smooth',
          block: 'start',
        });
      }
    },
    [],
  );

  const accountsQuery = useAccounts();
  const summaryQuery = useReconciliationSummary(filters);
  const transactionsQuery = useReconciliationTransactions(filters);

  // Closes over the SAME `filters` the table is showing — only page/limit are
  // overridden. `search` stays in, because unlike the summary query the export
  // must reflect exactly what is on screen (DEBT-048).
  const exportAll = React.useCallback(
    () =>
      fetchAllPages((page, limit) =>
        fetchReconciliationTransactionsPage({ ...filters, page, limit }),
      ),
    [filters],
  );

  const forbidden = [
    accountsQuery.error,
    summaryQuery.error,
    transactionsQuery.error,
  ].some(isForbidden);

  if (forbidden) {
    return (
      <Alert variant="destructive" data-testid="reconciliation-forbidden">
        <AlertTitle>Akses ditolak</AlertTitle>
        <AlertDescription>
          Halaman ini khusus untuk Owner dan Admin untuk mencocokkan mutasi
          bank.
        </AlertDescription>
      </Alert>
    );
  }

  const meta = transactionsQuery.data?.meta;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary">
            Rekonsiliasi Bank
          </h1>
          <p className="mt-1 text-sm text-text-secondary">
            Cocokkan mutasi rekening bank dengan pencatatan
            kas/penjualan/pengeluaran toko agar pembukuan akurat.
          </p>
        </div>
        <Button
          type="button"
          className="shrink-0"
          onClick={() => setImportOpen(true)}
        >
          Impor mutasi (CSV/PDF)
        </Button>
      </div>

      <ReconciliationSummaryCards
        summary={summaryQuery.data}
        isLoading={summaryQuery.isLoading}
      />

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="sm:max-w-[640px]">
          {/* The card below carries the visible title. */}
          <DialogHeader className="sr-only">
            <DialogTitle>Impor mutasi bank</DialogTitle>
            <DialogDescription>
              Unggah rekening koran CSV, atau PDF Mandiri/BCA.
            </DialogDescription>
          </DialogHeader>
          <BankStatementImportCard accounts={accountsQuery.data ?? []} />
        </DialogContent>
      </Dialog>

      <MatchReviewQueue accountId={accountId || undefined} />

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-xl">
            <div className="space-y-1.5">
              <Label htmlFor="filter-account">Akun</Label>
              <Select
                value={accountId || undefined}
                onValueChange={(value) => {
                  setAccountId(value === ALL_ACCOUNTS_VALUE ? '' : value);
                  setPage(1);
                }}
              >
                <SelectTrigger id="filter-account">
                  <SelectValue placeholder="Semua Akun" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_ACCOUNTS_VALUE}>Semua Akun</SelectItem>
                  {(accountsQuery.data ?? []).map((account) => (
                    <SelectItem key={account.id} value={account.id}>
                      {account.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-status">Status</Label>
              <Select
                value={status || undefined}
                onValueChange={(value) => {
                  setStatus(
                    value === ALL_STATUS_VALUE
                      ? ''
                      : (value as TransactionStatus),
                  );
                  setPage(1);
                }}
              >
                <SelectTrigger id="filter-status">
                  <SelectValue placeholder="Semua Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_STATUS_VALUE}>Semua Status</SelectItem>
                  {STATUS_OPTIONS.map((value) => (
                    <SelectItem key={value} value={value}>
                      {TRANSACTION_STATUS_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <BankTransactionsTable
            transactions={transactionsQuery.data?.data ?? []}
            isLoading={transactionsQuery.isLoading}
            selectedId={selected?.id ?? null}
            onSelect={handleSelect}
            sorting={sorting}
            onSortingChange={handleSortingChange}
            search={searchInput}
            onSearchChange={handleSearchChange}
            pagination={{
              meta: meta ?? {
                total: 0,
                page,
                limit,
                totalPages: 1,
              },
              onPageChange: setPage,
              onLimitChange: (next) => {
                setLimit(next);
                setPage(1);
              },
              itemNoun: 'transaksi',
            }}
            exportAll={exportAll}
          />
        </div>

        <div ref={panelRef} className="scroll-mt-4 lg:sticky lg:top-4">
          <ReconciliationMatchPanel
            transaction={selected}
            onSplit={() => setDialogOpen(true)}
          />
        </div>
      </div>

      <SplitAllocationDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        transaction={selected}
      />
    </div>
  );
}
