import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import type {
  AllocationWithLedgerEntry,
  BankTransactionResponse,
  LedgerEntryResponse,
} from '@ohmypos/api-contracts';
import { ApiError, apiFetch } from '@/lib/api';
import { renderWithClient } from '@/test/test-utils';
import { ReconciliationMatchPanel } from './ReconciliationMatchPanel';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, apiFetch: vi.fn() };
});

const transaction: BankTransactionResponse = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  accountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  txnDate: '2026-12-06T00:00:00.000Z',
  amount: '865000.00',
  type: 'INFLOW',
  description: 'TRF DARI GOFOOD',
  externalRef: null,
  status: 'PARTIALLY_ALLOCATED',
  importedAt: '2026-12-06T00:00:00.000Z',
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
};

function entry(id: string, amount: string, note: string): LedgerEntryResponse {
  return {
    id,
    accountId: transaction.accountId,
    categoryId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    branchId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    entryDate: '2026-12-05T00:00:00.000Z',
    amount,
    type: 'INFLOW',
    sourceType: 'SALE',
    sourceId: null,
    note,
    createdAt: '2026-12-05T00:00:00.000Z',
    updatedAt: '2026-12-05T00:00:00.000Z',
  };
}

const ENTRIES = [
  entry('e1111111-1111-4111-8111-111111111111', '100000.00', 'Penjualan kecil'),
  entry(
    'e2222222-2222-4222-8222-222222222222',
    '750000.00',
    'Penjualan online',
  ),
];

/** Allocations already on the transaction: 115.000 active, 500.000 revoked. */
const ALLOCATIONS = [
  {
    id: 'f1111111-1111-4111-8111-111111111111',
    ledgerEntryId: 'e9999999-9999-4999-8999-999999999999',
    amountPortion: '115000.00',
    status: 'ACTIVE',
  },
  {
    id: 'f2222222-2222-4222-8222-222222222222',
    ledgerEntryId: 'e8888888-8888-4888-8888-888888888888',
    amountPortion: '500000.00',
    status: 'REVOKED',
  },
] as unknown as AllocationWithLedgerEntry[];

function mockApi({
  allocations = ALLOCATIONS,
  entries = ENTRIES,
  onPost = async () => [],
}: {
  allocations?: AllocationWithLedgerEntry[];
  entries?: LedgerEntryResponse[];
  onPost?: (body: unknown) => Promise<unknown>;
} = {}) {
  vi.mocked(apiFetch).mockImplementation(
    async (path: string, init?: RequestInit) => {
      if (path.startsWith('/allocations/transaction/')) return allocations;
      if (path.startsWith('/ledger-entries')) {
        return {
          data: entries,
          meta: { total: entries.length, page: 1, limit: 100, totalPages: 1 },
        };
      }
      if (path === '/allocations' && init?.method === 'POST') {
        return onPost(JSON.parse(String(init.body)));
      }
      throw new Error(`Unexpected apiFetch call: ${path}`);
    },
  );
}

const posts = () =>
  vi
    .mocked(apiFetch)
    .mock.calls.filter(([path, init]) => path === '/allocations' && init)
    .map(([, init]) => JSON.parse(String(init?.body)));

afterEach(() => {
  vi.clearAllMocks();
});

describe('ReconciliationMatchPanel', () => {
  it('asks for a selection when nothing is selected', () => {
    renderWithClient(
      <ReconciliationMatchPanel transaction={null} onSplit={vi.fn()} />,
    );
    expect(
      screen.getByText('Pilih mutasi di kiri untuk dicocokkan.'),
    ).toBeInTheDocument();
  });

  it('ranks candidates against the remainder, ignoring revoked allocations', async () => {
    mockApi();
    renderWithClient(
      <ReconciliationMatchPanel transaction={transaction} onSplit={vi.fn()} />,
    );

    // 865.000 − 115.000 active = 750.000; the revoked 500.000 does not count.
    await waitFor(() =>
      expect(screen.getByTestId('match-remaining')).toHaveTextContent(
        /750\.000/,
      ),
    );
    const candidates = await screen.findAllByTestId('match-candidate');
    expect(candidates[0]).toHaveTextContent('Penjualan online');
    expect(candidates[0]).toHaveTextContent('Jumlah sama · ±1 hari');
    expect(candidates[1]).toHaveTextContent(/Selisih Rp\s650\.000/);
  });

  it('allocates the smaller of the remainder and the entry amount', async () => {
    mockApi({
      entries: [entry(ENTRIES[1].id, '900000.00', 'Penjualan online')],
    });
    renderWithClient(
      <ReconciliationMatchPanel transaction={transaction} onSplit={vi.fn()} />,
    );
    await screen.findAllByTestId('match-candidate');

    fireEvent.click(
      screen.getByRole('button', { name: 'Alokasikan ke kandidat teratas' }),
    );

    await waitFor(() => expect(posts()).toHaveLength(1));
    expect(posts()[0].allocations).toEqual([
      expect.objectContaining({
        bankTransactionId: transaction.id,
        ledgerEntryId: ENTRIES[1].id,
        amountPortion: '750000.00',
      }),
    ]);
  });

  it('a retry after a failure reuses the idempotency key', async () => {
    let calls = 0;
    mockApi({
      onPost: async () => {
        calls += 1;
        if (calls === 1) throw new ApiError('Koneksi terputus', 503);
        return [];
      },
    });
    renderWithClient(
      <ReconciliationMatchPanel transaction={transaction} onSplit={vi.fn()} />,
    );
    await screen.findAllByTestId('match-candidate');
    const button = screen.getByRole('button', {
      name: 'Alokasikan ke kandidat teratas',
    });

    fireEvent.click(button);
    expect(await screen.findByText('Koneksi terputus')).toBeInTheDocument();
    fireEvent.click(button);

    await waitFor(() => expect(posts()).toHaveLength(2));
    const [first, second] = posts().map(
      (body) => body.allocations[0].idempotencyKey,
    );
    expect(first).toEqual(expect.any(String));
    expect(second).toBe(first);
  });

  it('disables allocation when nothing is left', async () => {
    mockApi({
      allocations: [
        {
          id: 'f3333333-3333-4333-8333-333333333333',
          ledgerEntryId: 'e7777777-7777-4777-8777-777777777777',
          amountPortion: '865000.00',
          status: 'ACTIVE',
        },
      ] as unknown as AllocationWithLedgerEntry[],
    });
    renderWithClient(
      <ReconciliationMatchPanel transaction={transaction} onSplit={vi.fn()} />,
    );

    await waitFor(() =>
      expect(screen.getByTestId('match-remaining')).toHaveTextContent(/Rp\s0/),
    );
    await screen.findAllByTestId('match-candidate');
    expect(
      screen.getByRole('button', { name: 'Alokasikan ke kandidat teratas' }),
    ).toBeDisabled();
  });

  it('says so when no ledger entry is in range', async () => {
    mockApi({ entries: [] });
    renderWithClient(
      <ReconciliationMatchPanel transaction={transaction} onSplit={vi.fn()} />,
    );
    expect(
      await screen.findByText(/Tidak ada catatan yang cocok dalam ±30 hari/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Alokasikan ke kandidat teratas' }),
    ).toBeDisabled();
  });
});
