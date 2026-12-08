import '@testing-library/jest-dom/vitest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import React from 'react';
import type { CashFlowResponse } from '@ohmypos/api-contracts';

const exportRowsToXlsx = vi.hoisted(() =>
  vi.fn<(filename: string, columns: unknown, rows: unknown[]) => Promise<void>>(
    async () => undefined,
  ),
);
vi.mock('@/lib/export', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/export')>()),
  exportRowsToXlsx,
}));
const useAccounts = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAccounts', () => ({ useAccounts }));

import { CashFlowAccountFilter, CashFlowView } from './CashFlowView';

const PENJUALAN = '11111111-1111-4111-8111-111111111111';
const OPERASIONAL = '22222222-2222-4222-8222-222222222222';
const BANK = '33333333-3333-4333-8333-333333333333';

/** The e2e fixture's March figures: a voided sale shows as both in and out. */
const report: CashFlowResponse = {
  period: {
    startDate: '2026-03-01',
    endDate: '2026-03-03',
    timezone: 'Asia/Jakarta',
    dayCount: 3,
    branchId: null,
    branchName: null,
  },
  accountId: null,
  accountName: null,
  openingBalance: '1600000.00',
  totalInflow: '700000.00',
  totalOutflow: '350000.00',
  netCashFlow: '350000.00',
  closingBalance: '1950000.00',
  inflowByCategory: [
    { categoryId: PENJUALAN, categoryName: 'Penjualan', amount: '700000.00' },
  ],
  outflowByCategory: [
    { categoryId: PENJUALAN, categoryName: 'Penjualan', amount: '300000.00' },
    {
      categoryId: OPERASIONAL,
      categoryName: 'Operasional',
      amount: '50000.00',
    },
  ],
  days: [
    {
      date: '2026-03-01',
      inflow: '300000.00',
      outflow: '300000.00',
      closingBalance: '1600000.00',
    },
    {
      date: '2026-03-02',
      inflow: '0.00',
      outflow: '0.00',
      closingBalance: '1600000.00',
    },
    {
      date: '2026-03-03',
      inflow: '400000.00',
      outflow: '50000.00',
      closingBalance: '1950000.00',
    },
  ],
};

const filters = { startDate: '2026-03-01', endDate: '2026-03-03' };

function renderView(data: CashFlowResponse | undefined = report) {
  return render(
    <CashFlowView data={data} isLoading={false} filters={filters} />,
  );
}

describe('CashFlowView', () => {
  beforeEach(() => {
    exportRowsToXlsx.mockClear();
  });

  it('reads as saldo awal → masuk → keluar → saldo akhir, with outflows signed', () => {
    renderView();
    const lines = screen
      .getAllByTestId('cash-flow-line')
      .map((row) => [
        within(row).getByRole('rowheader').textContent,
        within(row).getByRole('cell').textContent?.replace(/\s/g, ' '),
      ]);
    expect(lines).toEqual([
      ['Saldo awal', 'Rp 1.600.000'],
      ['Penjualan', 'Rp 700.000'],
      ['Total kas masuk', 'Rp 700.000'],
      ['Penjualan', '−Rp 300.000'],
      ['Operasional', '−Rp 50.000'],
      ['Total kas keluar', '−Rp 350.000'],
      ['Arus kas bersih', 'Rp 350.000'],
      ['Saldo akhir', 'Rp 1.950.000'],
    ]);
  });

  it('exports the statement under the range, with outflows negative', async () => {
    renderView();
    fireEvent.click(screen.getByRole('button', { name: 'Export Laporan' }));
    await waitFor(() => expect(exportRowsToXlsx).toHaveBeenCalledTimes(1));
    const [filename, , rows] = exportRowsToXlsx.mock.calls[0]!;
    expect(filename).toBe('arus-kas_2026-03-01_sd_2026-03-03.xlsx');
    expect(rows).toEqual([
      { pos: 'Saldo awal', amount: 1600000 },
      { pos: 'Kas masuk', amount: null },
      { pos: 'Penjualan', amount: 700000 },
      { pos: 'Total kas masuk', amount: 700000 },
      { pos: 'Kas keluar', amount: null },
      { pos: 'Penjualan', amount: -300000 },
      { pos: 'Operasional', amount: -50000 },
      { pos: 'Total kas keluar', amount: -350000 },
      { pos: 'Arus kas bersih', amount: 350000 },
      { pos: 'Saldo akhir', amount: 1950000 },
    ]);
  });

  it('shows every day, including a quiet one, with its own export button', async () => {
    renderView();
    expect(screen.getByText('2026-03-02')).toBeInTheDocument();
    const dayExport = screen.getByRole('button', { name: /^Export \(3\)/ });
    fireEvent.click(dayExport);
    await waitFor(() => expect(exportRowsToXlsx).toHaveBeenCalledTimes(1));
    expect(exportRowsToXlsx.mock.calls[0]![0]).toBe(
      'arus-kas-harian_2026-03-01_sd_2026-03-03.xlsx',
    );
  });

  it('disables the statement export until data arrives', () => {
    render(
      <CashFlowView data={undefined} isLoading={false} filters={filters} />,
    );
    expect(
      screen.getByRole('button', { name: 'Export Laporan' }),
    ).toBeDisabled();
  });
});

describe('CashFlowAccountFilter', () => {
  beforeEach(() => {
    useAccounts.mockReturnValue({
      data: [{ id: BANK, name: 'BCA', type: 'BANK', openingBalance: '0.00' }],
    });
  });

  it('defaults to all accounts', () => {
    render(<CashFlowAccountFilter onChange={vi.fn()} />);
    expect(
      within(screen.getByRole('combobox')).getByText('Semua Akun'),
    ).toBeInTheDocument();
  });

  it('shows the chosen account', () => {
    render(<CashFlowAccountFilter accountId={BANK} onChange={vi.fn()} />);
    expect(
      within(screen.getByRole('combobox')).getByText('BCA'),
    ).toBeInTheDocument();
  });
});
