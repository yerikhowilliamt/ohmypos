import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { BranchResponse } from '@ohmypos/api-contracts';
import { apiFetch } from '@/lib/api';
import { renderWithClient } from '@/test/test-utils';
import { ProfitLossBranchPanel } from './ProfitLossBranchPanel';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, apiFetch: vi.fn() };
});

function branch(id: string, name: string, isSystem = false): BranchResponse {
  return {
    id,
    name,
    address: null,
    isSystem,
    isMainStore: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

const BRANCHES = [
  branch('11111111-1111-4111-8111-111111111111', 'Umum', true),
  branch('22222222-2222-4222-8222-222222222222', 'Kemang'),
  branch('33333333-3333-4333-8333-333333333333', 'Depok'),
];

/** totalIncome / netProfit per branch id. */
const PL: Record<string, [string, string]> = {
  // Out-earns Kemang, yet must still be listed last.
  [BRANCHES[0].id]: ['500000.00', '-200000.00'],
  [BRANCHES[1].id]: ['250000.00', '50000.00'],
  [BRANCHES[2].id]: ['750000.00', '300000.00'],
};

const filters = { startDate: '2026-11-01', endDate: '2026-11-30' };

afterEach(() => {
  vi.clearAllMocks();
});

describe('ProfitLossBranchPanel', () => {
  it('lists stores by revenue, then the system branch with its note', async () => {
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === '/branches') return BRANCHES;
      const id = new URL(path, 'http://x').searchParams.get('branchId');
      if (path.startsWith('/reports/profit-loss') && id && PL[id]) {
        const [totalIncome, netProfit] = PL[id];
        return { totalIncome, netProfit };
      }
      throw new Error(`Unexpected apiFetch call: ${path}`);
    });

    renderWithClient(<ProfitLossBranchPanel filters={filters} />);

    const cards = await screen.findAllByTestId('branch-pl');
    expect(
      cards.map((c) => within(c).getAllByText(/./)[0].textContent),
    ).toEqual(['Depok', 'Kemang', 'Umum']);
    // Shares are of the summed revenue: 750k / 1.5M and 250k / 1.5M.
    expect(cards[0]).toHaveTextContent('50% pendapatan');
    expect(cards[1]).toHaveTextContent('17% pendapatan');
    expect(cards[2]).toHaveTextContent('Beban pusat, tidak dibagi ke cabang');
    expect(cards[2]).toHaveTextContent(/-Rp\s200\.000/);
    expect(cards[0]).not.toHaveTextContent('Beban pusat');
    // Every request is scoped to one branch and the selected range.
    const plCalls = vi
      .mocked(apiFetch)
      .mock.calls.map(([path]) => path)
      .filter((path) => path.startsWith('/reports/profit-loss'));
    expect(plCalls).toHaveLength(3);
    for (const path of plCalls) {
      expect(path).toContain('startDate=2026-11-01');
      expect(path).toContain('endDate=2026-11-30');
    }
  });
});
