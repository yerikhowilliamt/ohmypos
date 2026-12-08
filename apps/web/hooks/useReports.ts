'use client';

import { useQueries, useQuery } from '@tanstack/react-query';
import type {
  CashBalanceResponse,
  CashFlowResponse,
  DailyIncomeResponse,
  IncomeByPaymentMethodResponse,
  ProductProfitResponse,
  ProductRankBy,
  ProfitLossResponse,
  TopProductsResponse,
} from '@ohmypos/api-contracts';
import { apiFetch } from '@/lib/api';
import { useBranches } from '@/hooks/useBranches';

export interface ReportFilters {
  startDate: string;
  endDate: string;
  branchId?: string;
}

/** Cash flow is tenant-wide (ADR-004): an account filter, never a branch one. */
export interface CashFlowFilters {
  startDate: string;
  endDate: string;
  accountId?: string;
}

export interface TopProductsFilters extends ReportFilters {
  rankBy?: ProductRankBy;
  limit?: number;
}

export const REPORTS_QUERY_KEYS = {
  profitLoss: (f: ReportFilters) => ['reports', 'profit-loss', f] as const,
  productProfit: (f: ReportFilters) =>
    ['reports', 'product-profit', f] as const,
  incomeByPaymentMethod: (f: ReportFilters) =>
    ['reports', 'income-by-payment-method', f] as const,
  topProducts: (f: TopProductsFilters) =>
    ['reports', 'top-products', f] as const,
  dailyIncome: (f: ReportFilters) => ['reports', 'daily-income', f] as const,
  cashFlow: (f: CashFlowFilters) => ['reports', 'cash-flow', f] as const,
  cashBalance: (asOfDate?: string) =>
    ['reports', 'cash-balance', asOfDate ?? 'today'] as const,
};

function buildQueryString(filters: ReportFilters): string {
  const params = new URLSearchParams({
    startDate: filters.startDate,
    endDate: filters.endDate,
  });
  if (filters.branchId) {
    params.set('branchId', filters.branchId);
  }
  return params.toString();
}

/** A range is only ready once both ends are set — enabled gates every hook below. */
function isRangeReady(filters: ReportFilters): boolean {
  return Boolean(filters.startDate && filters.endDate);
}

export function useProfitLoss(filters: ReportFilters, enabled = true) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.profitLoss(filters),
    queryFn: () =>
      apiFetch<ProfitLossResponse>(
        `/reports/profit-loss?${buildQueryString(filters)}`,
      ),
    enabled: enabled && isRangeReady(filters),
  });
}

/**
 * One P&L per branch for the Laba Rugi side panel (UI.6). System branches are
 * included: their costs are central and not allocated to any store (ADR-023).
 * Shares the cache with `useProfitLoss` for the same branch filter.
 */
export function useProfitLossByBranch(filters: ReportFilters, enabled = true) {
  const branchesQuery = useBranches();
  const branches = branchesQuery.data ?? [];
  const results = useQueries({
    queries: branches.map((branch) => {
      const branchFilters = { ...filters, branchId: branch.id };
      return {
        queryKey: REPORTS_QUERY_KEYS.profitLoss(branchFilters),
        queryFn: () =>
          apiFetch<ProfitLossResponse>(
            `/reports/profit-loss?${buildQueryString(branchFilters)}`,
          ),
        enabled: enabled && isRangeReady(branchFilters),
      };
    }),
  });
  return {
    branches,
    results,
    isLoading: branchesQuery.isLoading || results.some((r) => r.isLoading),
    isError: branchesQuery.isError || results.some((r) => r.isError),
  };
}

export function useProductProfit(filters: ReportFilters, enabled = true) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.productProfit(filters),
    queryFn: () =>
      apiFetch<ProductProfitResponse>(
        `/reports/product-profit?${buildQueryString(filters)}`,
      ),
    enabled: enabled && isRangeReady(filters),
  });
}

export function useIncomeByPaymentMethod(
  filters: ReportFilters,
  enabled = true,
) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.incomeByPaymentMethod(filters),
    queryFn: () =>
      apiFetch<IncomeByPaymentMethodResponse>(
        `/reports/income-by-payment-method?${buildQueryString(filters)}`,
      ),
    enabled: enabled && isRangeReady(filters),
  });
}

export function useTopProducts(filters: TopProductsFilters, enabled = true) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.topProducts(filters),
    queryFn: () => {
      const params = new URLSearchParams(buildQueryString(filters));
      if (filters.rankBy) params.set('rankBy', filters.rankBy);
      if (filters.limit) params.set('limit', String(filters.limit));
      return apiFetch<TopProductsResponse>(
        `/reports/top-products?${params.toString()}`,
      );
    },
    enabled: enabled && isRangeReady(filters),
  });
}

export function useDailyIncome(filters: ReportFilters, enabled = true) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.dailyIncome(filters),
    queryFn: () =>
      apiFetch<DailyIncomeResponse>(
        `/reports/daily-income?${buildQueryString(filters)}`,
      ),
    enabled: enabled && isRangeReady(filters),
  });
}

/** Running cash balance (§1, ADR-004/glossary Kas Awal). `asOfDate` omitted = today (WIB, server-resolved). */
export function useCashBalance(asOfDate?: string) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.cashBalance(asOfDate),
    queryFn: () =>
      apiFetch<CashBalanceResponse>(
        asOfDate
          ? `/reports/cash-balance?asOfDate=${encodeURIComponent(asOfDate)}`
          : '/reports/cash-balance',
      ),
  });
}

export function useCashFlow(filters: CashFlowFilters, enabled = true) {
  return useQuery({
    queryKey: REPORTS_QUERY_KEYS.cashFlow(filters),
    queryFn: () => {
      const params = new URLSearchParams({
        startDate: filters.startDate,
        endDate: filters.endDate,
      });
      if (filters.accountId) params.set('accountId', filters.accountId);
      return apiFetch<CashFlowResponse>(
        `/reports/cash-flow?${params.toString()}`,
      );
    },
    enabled: enabled && isRangeReady(filters),
  });
}
