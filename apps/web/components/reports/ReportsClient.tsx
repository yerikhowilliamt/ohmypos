'use client';

import * as React from 'react';
import { useSearchParams, useRouter, usePathname } from 'next/navigation';
import { BarChart3 } from 'lucide-react';
import { useBranches } from '@/hooks/useBranches';
import {
  useCashFlow,
  useDailyIncome,
  useIncomeByPaymentMethod,
  useProductProfit,
  useProfitLoss,
  type CashFlowFilters,
  type ReportFilters,
} from '@/hooks/useReports';
import { ReportFilterBar } from './ReportFilterBar';
import { ProfitLossBranchPanel } from './ProfitLossBranchPanel';
import { ProfitLossView } from './ProfitLossView';
import { ProductProfitView } from './ProductProfitView';
import { IncomeByPaymentMethodView } from './IncomeByPaymentMethodView';
import { TopProductsView } from './TopProductsView';
import { DailyIncomeView } from './DailyIncomeView';
import { CashFlowAccountFilter, CashFlowView } from './CashFlowView';

type TabId =
  | 'profit-loss'
  | 'product-profit'
  | 'income-by-payment-method'
  | 'top-products'
  | 'daily-income'
  | 'cash-flow';

interface ReportsClientProps {
  forcedTab?: TabId;
}

/** Local `YYYY-MM-DD`; `toISOString()` would shift a day in WIB. */
function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Default range: the 1st of the current month through today. */
function getDefaultRange(): { startDate: string; endDate: string } {
  const now = new Date();
  const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  return { startDate: toIsoDate(firstOfMonth), endDate: toIsoDate(now) };
}

const REPORT_TITLES: Record<TabId, { title: string; desc: string }> = {
  'profit-loss': {
    title: 'Laba Rugi',
    desc: 'Pantau laporan laba rugi, pendapatan harian, dan analisis produk terlaris.',
  },
  'product-profit': {
    title: 'Laba per Produk',
    desc: 'Laporan keuntungan dan margin laba per menu produk',
  },
  'income-by-payment-method': {
    title: 'Pendapatan per Metode Bayar',
    desc: 'Laporan pendapatan berdasarkan metode pembayaran yang digunakan',
  },
  'top-products': {
    title: '10 Produk Terlaris',
    desc: 'Daftar menu produk paling laris dan kontribusi keuntungannya',
  },
  'daily-income': {
    title: 'Pendapatan Harian',
    desc: 'Laporan rincian pendapatan harian per metode pembayaran',
  },
  'cash-flow': {
    title: 'Arus Kas',
    desc: 'Saldo awal, kas masuk dan keluar per kategori, dan saldo akhir periode',
  },
};

/** Dashboard 3: one filter bar, and only the active tab's query is enabled. */
export function ReportsClient({ forcedTab }: ReportsClientProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const defaultRange = React.useMemo(() => getDefaultRange(), []);

  const startDate = searchParams.get('startDate') || defaultRange.startDate;
  const endDate = searchParams.get('endDate') || defaultRange.endDate;
  const branchId = searchParams.get('branchId') || undefined;
  const accountId = searchParams.get('accountId') || undefined;

  const activeTab: TabId = React.useMemo(() => {
    if (forcedTab) return forcedTab;
    if (pathname.includes('/product-profit')) return 'product-profit';
    if (pathname.includes('/payment-methods'))
      return 'income-by-payment-method';
    if (pathname.includes('/top-products')) return 'top-products';
    if (pathname.includes('/daily')) return 'daily-income';
    if (pathname.includes('/cash-flow')) return 'cash-flow';
    return 'profit-loss';
  }, [forcedTab, pathname]);

  const updateParams = React.useCallback(
    (updates: Record<string, string | undefined>) => {
      const params = new URLSearchParams(searchParams.toString());
      for (const [key, value] of Object.entries(updates)) {
        if (value) {
          params.set(key, value);
        } else {
          params.delete(key);
        }
      }
      router.push(`${pathname}?${params.toString()}`);
    },
    [pathname, router, searchParams],
  );

  const { data: branches = [] } = useBranches();

  const filters: ReportFilters = React.useMemo(
    () => ({ startDate, endDate, branchId }),
    [startDate, endDate, branchId],
  );
  // Cash is one pool (ADR-004): Arus Kas filters by account, never by branch.
  const cashFlowFilters: CashFlowFilters = React.useMemo(
    () => ({ startDate, endDate, accountId }),
    [startDate, endDate, accountId],
  );
  const isRangeValid = Boolean(startDate && endDate && startDate <= endDate);

  const profitLoss = useProfitLoss(
    filters,
    isRangeValid && activeTab === 'profit-loss',
  );
  const productProfit = useProductProfit(
    filters,
    isRangeValid && activeTab === 'product-profit',
  );
  const incomeByPaymentMethod = useIncomeByPaymentMethod(
    filters,
    isRangeValid && activeTab === 'income-by-payment-method',
  );
  const dailyIncome = useDailyIncome(
    filters,
    isRangeValid && activeTab === 'daily-income',
  );
  const cashFlow = useCashFlow(
    cashFlowFilters,
    isRangeValid && activeTab === 'cash-flow',
  );
  const isCashFlow = activeTab === 'cash-flow';

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2">
        <BarChart3 className="size-6 text-brand-primary" />
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-text-primary">
            {REPORT_TITLES[activeTab].title}
          </h1>
          <p className="text-sm text-text-secondary">
            {REPORT_TITLES[activeTab].desc}
          </p>
        </div>
      </div>

      <ReportFilterBar
        startDate={startDate}
        endDate={endDate}
        branchId={branchId}
        branches={branches}
        onStartDateChange={(value) => updateParams({ startDate: value })}
        onEndDateChange={(value) => updateParams({ endDate: value })}
        onBranchChange={(value) => updateParams({ branchId: value })}
        hideBranch={isCashFlow}
      >
        {isCashFlow && (
          <CashFlowAccountFilter
            accountId={accountId}
            onChange={(value) => updateParams({ accountId: value })}
          />
        )}
      </ReportFilterBar>

      {activeTab === 'profit-loss' && (
        <ProfitLossView
          data={profitLoss.data}
          isLoading={profitLoss.isLoading}
          filters={filters}
          aside={
            branchId ? undefined : <ProfitLossBranchPanel filters={filters} />
          }
        />
      )}

      {activeTab === 'product-profit' && (
        <ProductProfitView
          data={productProfit.data}
          isLoading={productProfit.isLoading}
          filters={filters}
        />
      )}

      {activeTab === 'income-by-payment-method' && (
        <IncomeByPaymentMethodView
          data={incomeByPaymentMethod.data}
          isLoading={incomeByPaymentMethod.isLoading}
          filters={filters}
        />
      )}

      {activeTab === 'top-products' && (
        <TopProductsView
          filters={filters}
          enabled={isRangeValid && activeTab === 'top-products'}
        />
      )}

      {activeTab === 'daily-income' && (
        <DailyIncomeView
          data={dailyIncome.data}
          isLoading={dailyIncome.isLoading}
          filters={filters}
        />
      )}

      {isCashFlow && (
        <CashFlowView
          data={cashFlow.data}
          isLoading={cashFlow.isLoading}
          filters={cashFlowFilters}
        />
      )}
    </div>
  );
}
