import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type { ProfitLossResponse } from '@ohmypos/api-contracts';
import { apiFetch } from '@/lib/api';
import { renderWithClient } from '@/test/test-utils';
import {
  DashboardPeriodCards,
  deltaPct,
  periodRanges,
} from './DashboardPeriodCards';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, apiFetch: vi.fn() };
});

const NOW = new Date(2026, 11, 7); // Monday 7 December 2026

function pl(overrides: Partial<ProfitLossResponse> = {}): ProfitLossResponse {
  return {
    period: {
      startDate: '2026-12-07',
      endDate: '2026-12-07',
      timezone: 'Asia/Jakarta',
      dayCount: 1,
      branchId: null,
      branchName: null,
    },
    salesRevenue: '1100000.00',
    otherIncome: '0.00',
    totalIncome: '1100000.00',
    cogs: '400000.00',
    grossProfit: '700000.00',
    operatingExpenses: '0.00',
    netProfit: '700000.00',
    netMarginPct: 63.64,
    cash: {
      totalInflow: '1200000.00',
      totalOutflow: '300000.00',
      materialCashOutflow: '0.00',
      netCashFlow: '900000.00',
    },
    saleCount: 44,
    ...overrides,
  } as ProfitLossResponse;
}

/** Answers each profit-loss request by its startDate, so current and previous can differ. */
function mockByStartDate(byStart: Record<string, ProfitLossResponse>) {
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    const start = new URL(path, 'http://x').searchParams.get('startDate')!;
    return byStart[start] ?? pl({ salesRevenue: '0.00', saleCount: 0 });
  });
}

const requestedRanges = () =>
  vi.mocked(apiFetch).mock.calls.map(([path]) => {
    const q = new URL(String(path), 'http://x').searchParams;
    return `${q.get('startDate')}..${q.get('endDate')}`;
  });

afterEach(() => {
  vi.clearAllMocks();
});

describe('periodRanges', () => {
  it('builds each period and the same-length period right before it', () => {
    expect(periodRanges('today', NOW)).toEqual({
      current: { startDate: '2026-12-07', endDate: '2026-12-07' },
      previous: { startDate: '2026-12-06', endDate: '2026-12-06' },
    });
    expect(periodRanges('7d', NOW)).toEqual({
      current: { startDate: '2026-12-01', endDate: '2026-12-07' },
      previous: { startDate: '2026-11-24', endDate: '2026-11-30' },
    });
    expect(periodRanges('30d', NOW)).toEqual({
      current: { startDate: '2026-11-08', endDate: '2026-12-07' },
      previous: { startDate: '2026-10-09', endDate: '2026-11-07' },
    });
  });

  it('crosses a year boundary without losing a day', () => {
    expect(periodRanges('30d', new Date(2027, 0, 5))).toEqual({
      current: { startDate: '2026-12-07', endDate: '2027-01-05' },
      previous: { startDate: '2026-11-07', endDate: '2026-12-06' },
    });
  });
});

describe('deltaPct', () => {
  it('returns the change in percent, one decimal', () => {
    expect(deltaPct(110, 100)).toBe(10);
    expect(deltaPct(90, 100)).toBe(-10);
    expect(deltaPct(1, 3)).toBe(-66.7);
  });

  it('returns null when there is nothing to compare with', () => {
    expect(deltaPct(100, 0)).toBeNull();
    expect(deltaPct(0, 0)).toBeNull();
    expect(deltaPct(Number.NaN, 100)).toBeNull();
  });
});

describe('DashboardPeriodCards', () => {
  it('shows today against yesterday by default', async () => {
    mockByStartDate({
      '2026-12-07': pl(),
      '2026-12-06': pl({ salesRevenue: '1000000.00' }),
    });
    renderWithClient(<DashboardPeriodCards now={NOW} />);

    expect(await screen.findByText(/dibanding kemarin/)).toBeInTheDocument();
    expect(screen.getByText('↑ 10%')).toBeInTheDocument();
    expect(screen.getByText('44')).toBeInTheDocument();
    expect(
      screen.getByText(/Rata-rata Rp\s25\.000 per transaksi/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Margin 63,6% · HPP Rp\s400\.000/),
    ).toBeInTheDocument();
    expect(screen.getByText(/\+Rp\s900\.000/)).toBeInTheDocument();
    expect(requestedRanges()).toEqual(
      expect.arrayContaining([
        '2026-12-07..2026-12-07',
        '2026-12-06..2026-12-06',
      ]),
    );
  });

  it('never shows NaN or Infinity without sales or a comparison', async () => {
    mockByStartDate({
      '2026-12-07': pl({
        salesRevenue: '0.00',
        totalIncome: '0.00',
        grossProfit: '0.00',
        cogs: '0.00',
        saleCount: 0,
      }),
      '2026-12-06': pl({ salesRevenue: '0.00' }),
    });
    renderWithClient(<DashboardPeriodCards now={NOW} />);

    expect(await screen.findByText('Belum ada transaksi')).toBeInTheDocument();
    expect(await screen.findByText('Belum ada pembanding')).toBeInTheDocument();
    expect(screen.getByText(/Margin —/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('requests the new range when another tab is chosen', async () => {
    mockByStartDate({});
    renderWithClient(<DashboardPeriodCards now={NOW} />);
    await waitFor(() => expect(apiFetch).toHaveBeenCalled());

    fireEvent.mouseDown(screen.getByRole('tab', { name: '7 hari' }));

    await waitFor(() =>
      expect(requestedRanges()).toEqual(
        expect.arrayContaining([
          '2026-12-01..2026-12-07',
          '2026-11-24..2026-11-30',
        ]),
      ),
    );
    expect(screen.getByTestId('period-range')).toHaveTextContent(
      '1 Des 2026 – 7 Des 2026',
    );
  });
});
