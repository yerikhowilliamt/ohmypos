'use client';

import * as React from 'react';
import { Card, CardContent } from '@ohmypos/ui/components/card';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { useProfitLossByBranch, type ReportFilters } from '@/hooks/useReports';
import { formatCurrency } from '@/lib/formatters';
import { getFlowIndicatorClassesForAmount } from '@/lib/vocabulary';

/**
 * Laba Rugi per branch (UI.6), beside the statement when no branch filter is
 * set. A system branch keeps its name and is listed last: its costs are
 * central and are not split across the stores.
 */
export function ProfitLossBranchPanel({ filters }: { filters: ReportFilters }) {
  const { branches, results, isLoading, isError } =
    useProfitLossByBranch(filters);

  const rows = React.useMemo(() => {
    const list = branches.map((branch, index) => {
      const pl = results[index]?.data;
      return {
        branch,
        income: pl?.totalIncome ?? '0.00',
        netProfit: pl?.netProfit ?? '0.00',
      };
    });
    return list.sort(
      (a, b) =>
        Number(a.branch.isSystem) - Number(b.branch.isSystem) ||
        Number(b.income) - Number(a.income),
    );
  }, [branches, results]);

  const totalIncome = rows.reduce((sum, row) => sum + Number(row.income), 0);

  return (
    <Card className="p-4">
      <CardContent className="flex flex-col gap-3 p-0">
        <h2 className="text-sm font-semibold text-text-primary">Per cabang</h2>
        {isLoading ? (
          <>
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </>
        ) : isError ? (
          <p className="text-sm text-status-danger">
            Gagal memuat laba rugi per cabang. Muat ulang halaman.
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {rows.map(({ branch, income, netProfit }) => {
              const share =
                totalIncome > 0 ? (Number(income) / totalIncome) * 100 : 0;
              return (
                <li
                  key={branch.id}
                  data-testid="branch-pl"
                  className="flex flex-col gap-1.5 rounded-md border border-border-default p-3"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-medium text-text-primary">
                      {branch.name}
                    </span>
                    <span className="text-xs text-text-tertiary">
                      {Math.round(share)}% pendapatan
                    </span>
                  </div>
                  {branch.isSystem && (
                    <p className="text-xs text-text-secondary">
                      Beban pusat, tidak dibagi ke cabang
                    </p>
                  )}
                  <div
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-muted"
                    aria-hidden
                  >
                    <div
                      className="h-full rounded-full bg-accent-inflow"
                      style={{ width: `${share}%` }}
                    />
                  </div>
                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-text-tertiary">Pendapatan</dt>
                      <dd className="font-mono text-text-primary">
                        {formatCurrency(income)}
                      </dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-text-tertiary">Laba bersih</dt>
                      <dd
                        className={`font-mono font-semibold ${getFlowIndicatorClassesForAmount(netProfit)}`}
                      >
                        {formatCurrency(netProfit)}
                      </dd>
                    </div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
