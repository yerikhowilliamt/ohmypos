'use client';

import * as React from 'react';
import Link from 'next/link';
import type { InventorySummaryRow } from '@ohmypos/api-contracts';
import { Button } from '@ohmypos/ui/components/button';
import { Skeleton } from '@ohmypos/ui/components/skeleton';
import { cn } from '@ohmypos/ui/lib/utils';
import { useStockMovements } from '@/hooks/useInventory';
import { useProducts } from '@/hooks/useMasterData';
import { formatQuantity } from '@/lib/formatters';
import {
  formatDaysOfCover,
  PURCHASE_HORIZON_DAYS,
  type StockForecast,
} from '@/lib/inventory-forecast';
import {
  formatStockReferenceType,
  getFlowIndicatorClasses,
} from '@/lib/vocabulary';

export const RECENT_MOVEMENTS_LIMIT = 5;

const MOVEMENT_DATE = new Intl.DateTimeFormat('id-ID', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-xs font-semibold uppercase tracking-wider text-text-secondary">
      {children}
    </h3>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-border-default bg-surface-raised px-3 py-2.5">
      <span className="text-xs text-text-tertiary">{label}</span>
      <span className="font-heading text-base font-semibold text-text-primary">
        {value}
      </span>
    </div>
  );
}

function RecentMovements({ rawMaterialId }: { rawMaterialId: string }) {
  const { data, isLoading, isError } = useStockMovements({
    rawMaterialId,
    sortBy: 'movementDate',
    sortOrder: 'desc',
    limit: RECENT_MOVEMENTS_LIMIT,
  });

  if (isLoading) {
    return (
      <div className="space-y-2 p-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }
  if (isError) {
    return (
      <p className="p-3 text-sm text-status-danger">
        Gagal memuat pergerakan stok.
      </p>
    );
  }
  if (!data?.data.length) {
    return (
      <p className="p-3 text-sm text-text-secondary">Belum ada pergerakan.</p>
    );
  }
  return (
    <ul className="divide-y divide-border-default px-3">
      {data.data.map((m) => (
        <li key={m.id} className="flex justify-between gap-3 py-2 text-sm">
          <span className="flex flex-col">
            <span className="font-medium text-text-primary">
              {formatStockReferenceType(m.referenceType)} ·{' '}
              {m.branchName ?? 'Pusat'}
            </span>
            <span className="text-xs text-text-tertiary">
              {MOVEMENT_DATE.format(new Date(m.movementDate))}
            </span>
          </span>
          <span
            className={cn(
              'font-mono font-semibold',
              getFlowIndicatorClasses(m.direction),
            )}
          >
            {m.direction === 'IN' ? '+' : '−'}
            {formatQuantity(m.quantity, m.rawMaterialUnit)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Expanded summary row (UI.4): stock flow, recent movements, recipe use and forecast for one material. */
export function InventoryRowDetail({
  row,
  forecast,
}: {
  row: InventorySummaryRow;
  forecast: StockForecast;
}) {
  const { data: products, isLoading: productsLoading } = useProducts();
  const usedIn = products?.filter((p) =>
    p.recipeItems.some((item) => item.rawMaterialId === row.rawMaterialId),
  ).length;

  const flow = [
    {
      label: 'Stok awal',
      value: formatQuantity(row.openingQuantity, row.unit),
      className: 'text-text-primary',
    },
    {
      label: 'Masuk',
      value: `${Number(row.inQuantity) > 0 ? '+' : ''}${formatQuantity(row.inQuantity, row.unit)}`,
      className: getFlowIndicatorClasses('IN'),
    },
    {
      label: 'Keluar',
      value: `${Number(row.outQuantity) > 0 ? '−' : ''}${formatQuantity(row.outQuantity, row.unit)}`,
      className: getFlowIndicatorClasses('OUT'),
    },
    {
      label: 'Stok akhir',
      value: formatQuantity(row.closingQuantity, row.unit),
      className: 'font-bold text-text-primary',
    },
  ];

  return (
    <div className="flex flex-wrap gap-4">
      <section className="flex min-w-[240px] flex-1 flex-col gap-2">
        <SectionTitle>Alur stok</SectionTitle>
        <dl className="flex flex-col gap-1.5">
          {flow.map((f) => (
            <div
              key={f.label}
              className="flex justify-between gap-3 rounded-md border border-border-default bg-surface-raised px-3 py-2 text-sm"
            >
              <dt className="font-medium text-text-primary">{f.label}</dt>
              <dd className={cn('font-mono font-semibold', f.className)}>
                {f.value}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="flex min-w-[240px] flex-1 flex-col gap-2">
        <SectionTitle>Pergerakan terakhir</SectionTitle>
        <div className="rounded-md border border-border-default bg-surface-raised">
          <RecentMovements rawMaterialId={row.rawMaterialId} />
        </div>
      </section>

      <section className="flex min-w-[240px] flex-1 flex-col gap-2">
        <SectionTitle>Perkiraan</SectionTitle>
        <div className="grid grid-cols-2 gap-2">
          <Tile
            label="Rata-rata keluar"
            value={
              forecast.avgOutPerDay === null
                ? '—'
                : `${formatQuantity(forecast.avgOutPerDay.toFixed(2), row.unit)}/hari`
            }
          />
          <Tile
            label="Cukup untuk"
            value={formatDaysOfCover(forecast.daysOfCover)}
          />
          <Tile
            label="Dipakai di"
            value={productsLoading ? '…' : `${usedIn ?? 0} produk`}
          />
          <Tile
            label={`Saran beli (${PURCHASE_HORIZON_DAYS} hari)`}
            value={
              forecast.suggestedBuy === null
                ? 'Belum perlu'
                : formatQuantity(forecast.suggestedBuy, row.unit)
            }
          />
        </div>
        <div className="flex gap-2">
          <Button asChild size="sm" className="flex-1">
            <Link href="/expenses/purchases">Catat pembelian</Link>
          </Button>
          <Button asChild size="sm" variant="outline" className="flex-1">
            <Link
              href={`/inventory/movements?rawMaterialId=${row.rawMaterialId}`}
            >
              Riwayat lengkap
            </Link>
          </Button>
        </div>
      </section>
    </div>
  );
}
