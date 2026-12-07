import type { ProfitLossResponse } from '@ohmypos/api-contracts';

export type StatementLineKind = 'line' | 'total' | 'header' | 'net';

export interface StatementLine {
  label: string;
  kind: StatementLineKind;
  /** Server money string, unsigned for cost lines; null on a header. */
  amount: string | null;
  /** Cost lines are shown with a minus; totals carry their own sign. */
  isCost: boolean;
  /** Signed share of total income, two decimals like the server's margin; null when income is zero or on a header. */
  pctOfIncome: number | null;
}

function pct(amount: string, totalIncome: number): number | null {
  if (totalIncome === 0) return null;
  const value = (Number(amount) / totalIncome) * 100;
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
}

/**
 * The Laba Rugi statement (UI.6), top to bottom. Every figure is the server's
 * own (ADR-017); this only orders them and adds the share of total income.
 */
export function buildStatementLines(pl: ProfitLossResponse): StatementLine[] {
  const income = Number(pl.totalIncome);
  const line = (
    label: string,
    amount: string,
    kind: StatementLineKind,
    isCost = false,
  ): StatementLine => ({
    label,
    kind,
    amount,
    isCost,
    pctOfIncome: pct(amount, income),
  });
  const hasOtherIncome = Number(pl.otherIncome) !== 0;

  return [
    ...(hasOtherIncome
      ? [
          line('Pendapatan penjualan', pl.salesRevenue, 'line'),
          line('Pendapatan lain', pl.otherIncome, 'line'),
          line('Total pendapatan', pl.totalIncome, 'total'),
        ]
      : [line('Pendapatan penjualan', pl.salesRevenue, 'total')]),
    line('Harga pokok penjualan (HPP)', pl.cogs, 'line', true),
    line('Laba kotor', pl.grossProfit, 'total'),
    {
      label: 'Beban operasional',
      kind: 'header',
      amount: null,
      isCost: false,
      pctOfIncome: null,
    },
    ...pl.operatingExpensesByCategory.map((c) =>
      line(c.categoryName, c.amount, 'line', true),
    ),
    line('Total beban operasional', pl.operatingExpenses, 'total', true),
    // The server's own margin, so the statement and the KPI never disagree.
    {
      ...line('Laba bersih', pl.netProfit, 'net'),
      pctOfIncome: pl.netMarginPct,
    },
  ];
}

export interface StatementExportRow {
  pos: string;
  /** Signed: costs and cash out are negative. Null on a section header. */
  amount: number | null;
  pctOfIncome: number | null;
}

/** The statement plus the cash view (ADR-017) as spreadsheet rows. */
export function buildStatementExportRows(
  pl: ProfitLossResponse,
): StatementExportRow[] {
  const statement = buildStatementLines(pl).map((l) => ({
    pos: l.label,
    amount: l.amount === null ? null : Number(l.amount) * (l.isCost ? -1 : 1),
    pctOfIncome: l.pctOfIncome,
  }));
  const cash = (pos: string, amount: string, sign: 1 | -1 = 1) => ({
    pos,
    amount: Number(amount) * sign,
    pctOfIncome: null,
  });
  return [
    ...statement,
    { pos: 'Arus kas', amount: null, pctOfIncome: null },
    cash('Kas masuk', pl.cash.totalInflow),
    cash('Kas keluar', pl.cash.totalOutflow, -1),
    cash('Kas keluar untuk bahan baku', pl.cash.materialCashOutflow, -1),
    cash('Arus kas bersih', pl.cash.netCashFlow),
  ];
}
