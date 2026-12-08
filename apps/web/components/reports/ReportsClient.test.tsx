import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithClient } from '@/test/test-utils';
import * as apiModule from '@/lib/api';

const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const BRANCH = '11111111-1111-4111-8111-111111111111';
const searchParams = vi.hoisted(() => ({ value: new URLSearchParams() }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/reports/cash-flow',
  useSearchParams: () => searchParams.value,
}));
vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
  API_BASE_URL: 'http://localhost:4015/api/v1',
}));

import { ReportsClient } from './ReportsClient';

describe('ReportsClient — Arus Kas tab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiModule.apiFetch).mockImplementation(async (path: string) =>
      path.startsWith('/reports/') ? undefined : [],
    );
  });

  it('hides the branch filter, shows the account filter, and queries by account only', async () => {
    // A stale branchId in the URL (from another report tab) must not reach the query.
    searchParams.value = new URLSearchParams(
      `startDate=2026-03-01&endDate=2026-03-03&branchId=${BRANCH}&accountId=${ACCOUNT}`,
    );
    renderWithClient(<ReportsClient forcedTab="cash-flow" />);

    expect(
      screen.getByRole('heading', { name: 'Arus Kas' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Akun')).toBeInTheDocument();
    expect(screen.queryByText('Cabang')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(apiModule.apiFetch).toHaveBeenCalledWith(
        `/reports/cash-flow?startDate=2026-03-01&endDate=2026-03-03&accountId=${ACCOUNT}`,
      ),
    );
    const reportCalls = vi
      .mocked(apiModule.apiFetch)
      .mock.calls.map(([path]) => path)
      .filter((path) => path.startsWith('/reports/'));
    expect(reportCalls).toEqual([
      `/reports/cash-flow?startDate=2026-03-01&endDate=2026-03-03&accountId=${ACCOUNT}`,
    ]);
  });

  it('defaults to all accounts', async () => {
    searchParams.value = new URLSearchParams(
      'startDate=2026-03-01&endDate=2026-03-03',
    );
    renderWithClient(<ReportsClient forcedTab="cash-flow" />);
    expect(await screen.findByText('Semua Akun')).toBeInTheDocument();
    await waitFor(() =>
      expect(apiModule.apiFetch).toHaveBeenCalledWith(
        '/reports/cash-flow?startDate=2026-03-01&endDate=2026-03-03',
      ),
    );
  });
});
