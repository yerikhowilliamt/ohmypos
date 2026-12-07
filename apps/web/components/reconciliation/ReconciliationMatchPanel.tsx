'use client';

import * as React from 'react';
import type { BankTransactionResponse } from '@ohmypos/api-contracts';
import { Alert, AlertDescription } from '@ohmypos/ui/components/alert';
import { Button } from '@ohmypos/ui/components/button';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { cn } from '@ohmypos/ui/lib/utils';
import {
  useCreateAllocations,
  useLedgerEntryCandidates,
  useTransactionAllocations,
} from '@/hooks/useReconciliation';
import { formatCurrency } from '@/lib/formatters';
import {
  summariseDraft,
  toMoneyString,
} from '@/lib/reconciliation/allocation-draft';
import { rankLedgerCandidates } from '@/lib/reconciliation/candidate-rank';
import {
  formatLedgerSourceType,
  getFlowIndicatorClasses,
} from '@/lib/vocabulary';

const NO_ALLOCATIONS: never[] = [];

function gapLabel(amountGap: string, dayGap: number): string {
  const amount =
    Number(amountGap) === 0
      ? 'Jumlah sama'
      : `Selisih ${formatCurrency(amountGap)}`;
  return `${amount} · ${dayGap === 0 ? 'hari yang sama' : `±${dayGap} hari`}`;
}

/** Right pane of the reconciliation page (UI.5): ledger candidates for one selected bank transaction. */
export function ReconciliationMatchPanel({
  transaction,
  onSplit,
}: {
  transaction: BankTransactionResponse | null;
  onSplit: () => void;
}) {
  const allocationsQuery = useTransactionAllocations(transaction?.id ?? null);
  const candidatesQuery = useLedgerEntryCandidates(
    transaction?.type ?? null,
    transaction?.accountId ?? null,
    transaction?.txnDate ?? null,
  );
  const createAllocations = useCreateAllocations();
  const [error, setError] = React.useState<string | null>(null);
  // One key per intent (transaction, entry, amount): a retry after a failure
  // reuses it, so the server cannot record the same allocation twice.
  const intentKey = React.useRef<{ intent: string; key: string } | null>(null);

  React.useEffect(() => {
    // A new selection drops the previous one's error.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setError(null);
  }, [transaction?.id]);

  if (!transaction) {
    return (
      <div className="rounded-md border border-dashed border-border-default bg-surface-raised p-6 text-center text-sm text-text-secondary">
        Pilih mutasi di kiri untuk dicocokkan.
      </div>
    );
  }

  const allocations = allocationsQuery.data ?? NO_ALLOCATIONS;
  const remaining = summariseDraft({
    transactionAmount: transaction.amount,
    allocations,
    lines: [],
  }).remaining;
  const remainingString = toMoneyString(remaining);
  const nothingLeft = Number(remainingString) <= 0;
  const ranked = rankLedgerCandidates({
    txnDate: transaction.txnDate,
    remaining: nothingLeft ? '0.00' : remainingString,
    entries: candidatesQuery.data ?? [],
    excludeEntryIds: new Set(
      allocations
        .filter((allocation) => allocation.status === 'ACTIVE')
        .map((allocation) => allocation.ledgerEntryId),
    ),
  });
  const top = ranked[0];
  const isLoading = allocationsQuery.isLoading || candidatesQuery.isLoading;

  const handleAllocateTop = async () => {
    if (!top) return;
    const intent = `${transaction.id}:${top.entry.id}:${top.allocatable}`;
    if (intentKey.current?.intent !== intent) {
      intentKey.current = { intent, key: crypto.randomUUID() };
    }
    setError(null);
    try {
      await createAllocations.mutateAsync({
        allocations: [
          {
            bankTransactionId: transaction.id,
            ledgerEntryId: top.entry.id,
            amountPortion: top.allocatable,
            idempotencyKey: intentKey.current.key,
          },
        ],
      });
      intentKey.current = null;
    } catch (caught) {
      // The server is the authority on caps; show its message as is.
      setError(
        caught instanceof Error
          ? caught.message
          : 'Pencocokan belum tersimpan. Periksa koneksi lalu coba lagi.',
      );
    }
  };

  return (
    <section
      aria-label="Cocokkan mutasi terpilih"
      className="flex flex-col gap-4 rounded-md border border-border-default bg-surface-raised p-4 shadow-1"
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-xs text-text-tertiary">
          Dipilih · {new Date(transaction.txnDate).toLocaleDateString('id-ID')}
        </span>
        <h2 className="text-base font-semibold text-text-primary">
          {transaction.description}
        </h2>
        <span
          className={cn(
            'font-mono text-lg font-bold',
            getFlowIndicatorClasses(transaction.type),
          )}
        >
          {transaction.type === 'INFLOW' ? '+' : '−'}
          {formatCurrency(transaction.amount)}
        </span>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
          Kandidat dari buku besar
        </h3>
        {isLoading ? (
          <>
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </>
        ) : candidatesQuery.isError || allocationsQuery.isError ? (
          <p className="text-sm text-status-danger">
            Gagal memuat kandidat. Muat ulang halaman lalu coba lagi.
          </p>
        ) : ranked.length === 0 ? (
          <p className="rounded-md bg-surface-muted p-3 text-sm text-text-secondary">
            Tidak ada catatan yang cocok dalam ±30 hari. Catat pengeluaran atau
            pemasukan baru dulu, lalu cocokkan.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {ranked.map((candidate, index) => (
              <li
                key={candidate.entry.id}
                data-testid="match-candidate"
                className={cn(
                  'flex justify-between gap-3 rounded-md border p-3 text-sm',
                  index === 0
                    ? 'border-brand-primary bg-brand-primary-soft'
                    : 'border-border-default',
                )}
              >
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate font-medium text-text-primary">
                    {candidate.entry.note ??
                      formatLedgerSourceType(candidate.entry.sourceType)}
                  </span>
                  <span className="text-xs text-text-tertiary">
                    {new Date(candidate.entry.entryDate).toLocaleDateString(
                      'id-ID',
                    )}{' '}
                    · {formatLedgerSourceType(candidate.entry.sourceType)}
                  </span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className="font-mono font-semibold text-text-primary">
                    {formatCurrency(candidate.entry.amount)}
                  </span>
                  <span className="text-xs text-text-secondary">
                    {gapLabel(candidate.amountGap, candidate.dayGap)}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex justify-between gap-3 rounded-md bg-surface-muted px-3 py-2 text-sm">
        <span className="text-text-secondary">Sisa belum dialokasikan</span>
        <span
          data-testid="match-remaining"
          className="font-mono font-semibold text-text-primary"
        >
          {formatCurrency(nothingLeft ? '0.00' : remainingString)}
        </span>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="flex gap-2">
        <Button
          type="button"
          className="flex-1"
          disabled={!top || nothingLeft || createAllocations.isPending}
          onClick={handleAllocateTop}
        >
          {createAllocations.isPending
            ? 'Menyimpan…'
            : 'Alokasikan ke kandidat teratas'}
        </Button>
        <Button type="button" variant="outline" onClick={onSplit}>
          Pisah
        </Button>
      </div>
    </section>
  );
}
