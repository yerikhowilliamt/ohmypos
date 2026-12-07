import { describe, expect, it } from 'vitest';
import type { ProfitLossResponse } from '@ohmypos/api-contracts';
import {
  buildStatementExportRows,
  buildStatementLines,
} from './profit-loss-statement';

function pl(overrides: Partial<ProfitLossResponse> = {}): ProfitLossResponse {
  return {
    period: {
      startDate: '2026-11-01',
      endDate: '2026-11-30',
      timezone: 'Asia/Jakarta',
      dayCount: 30,
      branchId: null,
      branchName: null,
    },
    salesRevenue: '1000000.00',
    otherIncome: '0.00',
    totalIncome: '1000000.00',
    cogs: '350000.00',
    grossProfit: '650000.00',
    operatingExpenses: '400000.00',
    operatingExpensesByCategory: [
      { categoryId: 'c1', categoryName: 'Gaji', amount: '300000.00' },
      { categoryId: 'c2', categoryName: 'Sewa', amount: '100000.00' },
    ],
    netProfit: '250000.00',
    netMarginPct: 25,
    cash: {
      totalInflow: '0.00',
      totalOutflow: '0.00',
      materialCashOutflow: '0.00',
      netCashFlow: '0.00',
    },
    saleCount: 10,
    ...overrides,
  };
}

describe('buildStatementLines', () => {
  it('lays out revenue, COGS, gross profit, opex by category and net profit', () => {
    const lines = buildStatementLines(pl());
    expect(
      lines.map((l) => [l.label, l.kind, l.amount, l.pctOfIncome]),
    ).toEqual([
      ['Pendapatan penjualan', 'total', '1000000.00', 100],
      ['Harga pokok penjualan (HPP)', 'line', '350000.00', 35],
      ['Laba kotor', 'total', '650000.00', 65],
      ['Beban operasional', 'header', null, null],
      ['Gaji', 'line', '300000.00', 30],
      ['Sewa', 'line', '100000.00', 10],
      ['Total beban operasional', 'total', '400000.00', 40],
      ['Laba bersih', 'net', '250000.00', 25],
    ]);
    expect(lines.filter((l) => l.isCost).map((l) => l.label)).toEqual([
      'Harga pokok penjualan (HPP)',
      'Gaji',
      'Sewa',
      'Total beban operasional',
    ]);
  });

  it('statement percentages use total income and never show NaN', () => {
    // Other income makes total income differ from sales revenue.
    const withOther = buildStatementLines(
      pl({ otherIncome: '250000.00', totalIncome: '1250000.00' }),
    );
    expect(withOther.slice(0, 3).map((l) => l.label)).toEqual([
      'Pendapatan penjualan',
      'Pendapatan lain',
      'Total pendapatan',
    ]);
    expect(withOther.find((l) => l.label === 'Gaji')?.pctOfIncome).toBe(24);

    // A loss keeps its sign in the share.
    const loss = buildStatementLines(
      pl({ netProfit: '-100000.00', netMarginPct: -10 }),
    );
    expect(loss.find((l) => l.kind === 'net')?.pctOfIncome).toBe(-10);

    const empty = buildStatementLines(
      pl({
        salesRevenue: '0.00',
        totalIncome: '0.00',
        grossProfit: '-350000.00',
        netProfit: '-750000.00',
        netMarginPct: null,
      }),
    );
    for (const line of empty) {
      expect(line.pctOfIncome).toBeNull();
    }
  });

  it('shows the server figures as they are, never recomputed', () => {
    // A deliberately inconsistent payload: recomputing would give 650000.
    const lines = buildStatementLines(
      pl({ grossProfit: '649999.99', netMarginPct: 24.99 }),
    );
    expect(lines.find((l) => l.label === 'Laba kotor')?.amount).toBe(
      '649999.99',
    );
    // The net share is the server's margin, so it matches the KPI card.
    expect(lines.find((l) => l.kind === 'net')?.pctOfIncome).toBe(24.99);
  });

  it('keeps the opex header and total when there are no expenses', () => {
    const lines = buildStatementLines(
      pl({ operatingExpenses: '0.00', operatingExpensesByCategory: [] }),
    );
    const header = lines.findIndex((l) => l.kind === 'header');
    expect(lines[header + 1]?.label).toBe('Total beban operasional');
  });

  it('exports signed statement rows followed by the cash rows', () => {
    const rows = buildStatementExportRows(
      pl({
        cash: {
          totalInflow: '900000.00',
          totalOutflow: '600000.00',
          materialCashOutflow: '200000.00',
          netCashFlow: '300000.00',
        },
      }),
    );
    expect(rows.map((r) => [r.pos, r.amount, r.pctOfIncome])).toEqual([
      ['Pendapatan penjualan', 1000000, 100],
      ['Harga pokok penjualan (HPP)', -350000, 35],
      ['Laba kotor', 650000, 65],
      ['Beban operasional', null, null],
      ['Gaji', -300000, 30],
      ['Sewa', -100000, 10],
      ['Total beban operasional', -400000, 40],
      ['Laba bersih', 250000, 25],
      ['Arus kas', null, null],
      ['Kas masuk', 900000, null],
      ['Kas keluar', -600000, null],
      ['Kas keluar untuk bahan baku', -200000, null],
      ['Arus kas bersih', 300000, null],
    ]);
  });
});
