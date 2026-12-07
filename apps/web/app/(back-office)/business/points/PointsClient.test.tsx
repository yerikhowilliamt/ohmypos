import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  EmployeePointHistoryResponse,
  EmployeePointLeaderboardRow,
} from '@ohmypos/api-contracts';
import { renderWithClient } from '@/test/test-utils';

const useEmployeePointLeaderboard = vi.fn();
const useEmployeePointHistory = vi.fn();
const mutateAsync = vi.fn();

vi.mock('@/hooks/useEmployeePoints', () => ({
  useEmployeePointLeaderboard: () => useEmployeePointLeaderboard(),
  useEmployeePointHistory: (userId: string | null) =>
    useEmployeePointHistory(userId),
  useCreateEmployeePointEntry: () => ({ mutateAsync, isPending: false }),
}));

import { PointsClient } from './PointsClient';

const ANDI = '11111111-1111-4111-8111-111111111111';
const BUDI = '22222222-2222-4222-8222-222222222222';
const DODI = '33333333-3333-4333-8333-333333333333';
const OWNER = '44444444-4444-4444-8444-444444444444';

/** Server order, already ranked: the page must not re-sort it. */
const ROWS: EmployeePointLeaderboardRow[] = [
  { userId: BUDI, name: 'Budi', branchName: 'Tebet', balance: 1001 },
  { userId: DODI, name: 'Dodi', branchName: null, balance: 0 },
  { userId: ANDI, name: 'Andi', branchName: 'Tebet', balance: -5 },
];

const HISTORY: EmployeePointHistoryResponse = {
  data: [
    {
      id: '55555555-5555-4555-8555-555555555555',
      userId: BUDI,
      delta: -10,
      reason: 'Komplain pelanggan',
      givenBy: { id: OWNER, name: 'Bu Owner' },
      createdAt: '2026-12-07T03:00:00.000Z',
    },
  ],
  meta: { total: 101, page: 1, limit: 100, totalPages: 2 },
};

function rowOf(name: string) {
  return screen.getByText(name).closest('tr') as HTMLElement;
}

describe('PointsClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useEmployeePointLeaderboard.mockReturnValue({
      data: ROWS,
      isLoading: false,
    });
    useEmployeePointHistory.mockReturnValue({
      data: undefined,
      isLoading: false,
    });
  });

  it('shows the ranking in server order with rank, branch and signed points', () => {
    renderWithClient(<PointsClient />);
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[1].textContent);
    expect(names).toEqual(['BudiTebet', 'Dodi—', 'AndiTebet']);
    expect(within(rowOf('Budi')).getByText('+1001')).toBeInTheDocument();
    expect(within(rowOf('Dodi')).getByText('0')).toBeInTheDocument();
    expect(within(rowOf('Andi')).getByText('-5')).toBeInTheDocument();
  });

  it('validates before sending, then sends userId, delta and reason', async () => {
    mutateAsync.mockResolvedValue({});
    renderWithClient(<PointsClient />);
    fireEvent.click(
      within(rowOf('Andi')).getByRole('button', { name: 'Beri / kurangi' }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(await screen.findByText('Masukkan jumlah poin')).toBeInTheDocument();
    expect(screen.getByText('Alasan wajib diisi')).toBeInTheDocument();
    expect(mutateAsync).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Jumlah poin'), {
      target: { value: '-10' },
    });
    fireEvent.change(screen.getByLabelText('Alasan'), {
      target: { value: 'Telat buka toko' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));

    await waitFor(() =>
      expect(mutateAsync).toHaveBeenCalledWith({
        userId: ANDI,
        delta: -10,
        reason: 'Telat buka toko',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText('Jumlah poin')).not.toBeInTheDocument(),
    );
  });

  it('shows a server error, and clears it after Batal', async () => {
    mutateAsync.mockRejectedValue(
      new Error('Poin hanya bisa diberikan ke kasir yang masih aktif.'),
    );
    renderWithClient(<PointsClient />);
    const open = () =>
      fireEvent.click(
        within(rowOf('Budi')).getByRole('button', { name: 'Beri / kurangi' }),
      );

    open();
    fireEvent.change(screen.getByLabelText('Jumlah poin'), {
      target: { value: '5' },
    });
    fireEvent.change(screen.getByLabelText('Alasan'), {
      target: { value: 'Rajin' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }));
    expect(
      await screen.findByText(
        'Poin hanya bisa diberikan ke kasir yang masih aktif.',
      ),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Batal' }));
    await waitFor(() =>
      expect(screen.queryByLabelText('Jumlah poin')).not.toBeInTheDocument(),
    );
    open();
    expect(await screen.findByLabelText('Jumlah poin')).toBeInTheDocument();
    expect(
      screen.queryByText(
        'Poin hanya bisa diberikan ke kasir yang masih aktif.',
      ),
    ).not.toBeInTheDocument();
  });

  it('opens the history of the chosen KASIR with giver and a truncation note', async () => {
    useEmployeePointHistory.mockReturnValue({
      data: HISTORY,
      isLoading: false,
    });
    renderWithClient(<PointsClient />);
    expect(useEmployeePointHistory).toHaveBeenLastCalledWith(null);

    fireEvent.click(
      within(rowOf('Budi')).getByRole('button', { name: 'Riwayat' }),
    );
    expect(useEmployeePointHistory).toHaveBeenLastCalledWith(BUDI);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Komplain pelanggan')).toBeInTheDocument();
    expect(within(dialog).getByText(/oleh Bu Owner/)).toBeInTheDocument();
    expect(
      within(dialog).getByText('Menampilkan 1 dari 101 entri terbaru.'),
    ).toBeInTheDocument();
  });
});
