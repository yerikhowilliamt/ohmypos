'use client';

import type { ReconciliationSummary } from '@ohmypos/api-contracts';
import { Card, CardContent } from '@ohmypos/ui/components/card';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { formatCurrency } from '@/lib/formatters';
import { getFlowIndicatorClassesForAmount } from '@/lib/vocabulary';

interface ReconciliationSummaryCardsProps {
  summary?: ReconciliationSummary;
  isLoading: boolean;
}

/** Status counts and variance, all server-computed. */
export function ReconciliationSummaryCards({
  summary,
  isLoading,
}: ReconciliationSummaryCardsProps) {
  if (isLoading || !summary) {
    return (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[0, 1, 2, 3].map((index) => (
          <Skeleton key={index} className="h-20 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            id: 'total',
            label: 'Mutasi diimpor',
            value:
              summary.counts.UNRESOLVED +
              summary.counts.PENDING_REVIEW +
              summary.counts.PARTIALLY_ALLOCATED +
              summary.counts.MATCHED,
            className: 'text-text-primary',
          },
          {
            id: 'matched',
            label: 'Cocok',
            value: summary.counts.MATCHED,
            className: 'text-accent-inflow',
          },
          {
            // A proposal waiting for review is not matched yet.
            id: 'unmatched',
            label: 'Belum dicocokkan',
            value: summary.counts.UNRESOLVED + summary.counts.PENDING_REVIEW,
            className: 'text-status-warning',
          },
          {
            id: 'partial',
            label: 'Sebagian',
            value: summary.counts.PARTIALLY_ALLOCATED,
            className: 'text-brand-primary-strong',
          },
        ].map((stat) => (
          <Card key={stat.id} className="gap-0 py-0">
            <CardContent className="p-4">
              <p className="text-xs text-text-tertiary">{stat.label}</p>
              <p
                data-testid={`summary-count-${stat.id}`}
                className={`numeric mt-1 font-mono text-xl font-semibold ${stat.className}`}
              >
                {stat.value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="gap-0 py-0">
          <CardContent className="p-4">
            <p className="text-xs text-text-tertiary">Saldo Bank (Aktual)</p>
            <p className="numeric mt-1 font-mono text-base font-semibold text-text-primary">
              {formatCurrency(summary.actualBankBalance)}
            </p>
          </CardContent>
        </Card>
        <Card className="gap-0 py-0">
          <CardContent className="p-4">
            <p className="text-xs text-text-tertiary">Saldo Pembukuan</p>
            <p className="numeric mt-1 font-mono text-base font-semibold text-text-primary">
              {formatCurrency(summary.recordedLedgerBalance)}
            </p>
          </CardContent>
        </Card>
        <Card className="gap-0 py-0">
          <CardContent className="p-4">
            <p className="text-xs text-text-tertiary">Selisih</p>
            <p
              data-testid="summary-variance"
              className={`numeric mt-1 font-mono text-base font-semibold ${getFlowIndicatorClassesForAmount(summary.variance)}`}
            >
              {formatCurrency(summary.variance)}
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
