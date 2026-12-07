import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithClient } from '@/test/test-utils';
import { ReconciliationClient } from './ReconciliationClient';
import * as apiModule from '@/lib/api';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, apiFetch: vi.fn() };
});

describe('ReconciliationClient', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows an access-denied notice when the API answers 403', async () => {
    // A KASIR is redirected server-side by requireRole (ADR-011), so a 403 here
    // means the session's role changed after render. The screen reports the
    // server's refusal; it never re-implements the check.
    vi.mocked(apiModule.apiFetch).mockRejectedValue(
      new apiModule.ApiError('Forbidden resource', 403),
    );

    renderWithClient(<ReconciliationClient />);

    expect(await screen.findByTestId('reconciliation-forbidden')).toBeDefined();
    expect(screen.getByText(/akses ditolak/i)).toBeDefined();
    // The write surfaces must not be reachable in this state.
    expect(screen.queryByRole('button', { name: /impor csv/i })).toBeNull();
    expect(
      screen.queryByRole('button', { name: /jalankan pencocokan otomatis/i }),
    ).toBeNull();
  });

  it('renders the reconciliation surfaces for an authorized user', async () => {
    vi.mocked(apiModule.apiFetch).mockImplementation((path: string) => {
      if (path === '/accounts') return Promise.resolve([]);
      if (path.startsWith('/reconciliation/summary')) {
        return Promise.resolve({
          counts: {
            UNRESOLVED: 2,
            PENDING_REVIEW: 1,
            PARTIALLY_ALLOCATED: 0,
            MATCHED: 5,
          },
          actualBankBalance: '1500000.00',
          recordedLedgerBalance: '1400000.00',
          variance: '100000.00',
        });
      }
      if (path.startsWith('/reconciliation/transactions')) {
        return Promise.resolve({
          data: [],
          meta: { total: 0, page: 1, limit: 50, totalPages: 0 },
        });
      }
      return Promise.reject(new Error(`Unexpected apiFetch call: ${path}`));
    });

    renderWithClient(<ReconciliationClient />);

    expect(await screen.findByTestId('summary-count-total')).toHaveTextContent(
      '8',
    );
    expect(screen.getByTestId('summary-count-matched')).toHaveTextContent('5');
    // A proposal waiting for review is not matched yet: 2 + 1.
    expect(screen.getByTestId('summary-count-unmatched')).toHaveTextContent(
      '3',
    );
    expect(screen.getByTestId('summary-count-partial')).toHaveTextContent('0');
    expect(screen.getByTestId('summary-variance')).toHaveTextContent(
      /100\.000/,
    );
    expect(screen.queryByTestId('reconciliation-forbidden')).toBeNull();
  });

  it('selecting a row fills the panel and Pisah opens the split dialog for it', async () => {
    const transaction = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      accountId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      txnDate: '2026-12-05T00:00:00.000Z',
      amount: '2400000.00',
      type: 'OUTFLOW',
      description: 'TRF KE PT SUMBER SUSU',
      externalRef: null,
      status: 'UNRESOLVED',
      importedAt: '2026-12-06T00:00:00.000Z',
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    };
    vi.mocked(apiModule.apiFetch).mockImplementation((path: string) => {
      if (path === '/accounts') return Promise.resolve([]);
      if (path.startsWith('/reconciliation/summary')) {
        return Promise.resolve({
          counts: {
            UNRESOLVED: 1,
            PENDING_REVIEW: 0,
            PARTIALLY_ALLOCATED: 0,
            MATCHED: 0,
          },
          actualBankBalance: '0.00',
          recordedLedgerBalance: '0.00',
          variance: '0.00',
        });
      }
      if (path.startsWith('/reconciliation/transactions')) {
        return Promise.resolve({
          data: [transaction],
          meta: { total: 1, page: 1, limit: 10, totalPages: 1 },
        });
      }
      if (path.startsWith('/allocations/transaction/')) {
        return Promise.resolve([]);
      }
      if (path.startsWith('/ledger-entries')) {
        return Promise.resolve({
          data: [],
          meta: { total: 0, page: 1, limit: 100, totalPages: 0 },
        });
      }
      return Promise.reject(new Error(`Unexpected apiFetch call: ${path}`));
    });

    renderWithClient(<ReconciliationClient />);

    expect(
      await screen.findByText('Pilih mutasi di kiri untuk dicocokkan.'),
    ).toBeInTheDocument();
    const select = await screen.findByRole('button', {
      name: 'TRF KE PT SUMBER SUSU',
    });
    fireEvent.click(select);

    const panel = screen.getByRole('region', {
      name: 'Cocokkan mutasi terpilih',
    });
    expect(panel).toHaveTextContent('TRF KE PT SUMBER SUSU');
    expect(select).toHaveAttribute('aria-pressed', 'true');
    expect(select.closest('tr')).toHaveAttribute('data-state', 'selected');

    fireEvent.click(screen.getByRole('button', { name: 'Pisah' }));
    expect(
      await screen.findByRole('dialog', { name: 'Bagi Alokasi Transaksi' }),
    ).toBeInTheDocument();
  });

  /**
   * Sorting used to be a literal in `buildQuery` (`sortBy: 'txnDate'`), so the
   * three sort headers on this table reordered the visible page and nothing
   * else. These cases exist so that cannot come back (TASK-068).
   */
  describe('server-driven sorting and pagination', () => {
    function mockApi(
      metaOverride?: Partial<{
        total: number;
        page: number;
        limit: number;
        totalPages: number;
      }>,
    ) {
      vi.mocked(apiModule.apiFetch).mockImplementation((path: string) => {
        if (path === '/accounts') return Promise.resolve([]);
        if (path.startsWith('/reconciliation/summary')) {
          return Promise.resolve({
            counts: {
              UNRESOLVED: 1,
              PENDING_REVIEW: 0,
              PARTIALLY_ALLOCATED: 0,
              MATCHED: 0,
            },
            actualBankBalance: '0.00',
            recordedLedgerBalance: '0.00',
            variance: '0.00',
          });
        }
        if (path.startsWith('/reconciliation/transactions')) {
          return Promise.resolve({
            data: [
              {
                id: 'aaaaaaaa-1111-4111-8111-111111111111',
                accountId: 'bbbbbbbb-1111-4111-8111-111111111111',
                txnDate: '2026-08-20T00:00:00.000Z',
                amount: '250000.00',
                type: 'INFLOW',
                description: 'Setoran tunai',
                externalRef: null,
                status: 'UNRESOLVED',
                importedAt: '2026-08-21T00:00:00.000Z',
                createdAt: '2026-08-21T00:00:00.000Z',
                updatedAt: '2026-08-21T00:00:00.000Z',
              },
            ],
            meta: {
              total: 1,
              page: 1,
              limit: 50,
              totalPages: 1,
              ...metaOverride,
            },
          });
        }
        return Promise.reject(new Error(`Unexpected apiFetch call: ${path}`));
      });
    }

    function lastPath(prefix: string): string {
      const calls = vi
        .mocked(apiModule.apiFetch)
        .mock.calls.map((c) => c[0] as string)
        .filter((path) => path.startsWith(prefix));
      return calls[calls.length - 1] ?? '';
    }

    function countPaths(prefix: string): number {
      return vi
        .mocked(apiModule.apiFetch)
        .mock.calls.filter((c) => (c[0] as string).startsWith(prefix)).length;
    }

    it('sends the default sort to the API on first render', async () => {
      mockApi();
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');

      expect(lastPath('/reconciliation/transactions')).toContain(
        'sortBy=txnDate',
      );
      expect(lastPath('/reconciliation/transactions')).toContain(
        'sortOrder=desc',
      );
    });

    it('sends the column and direction when a sort header is clicked', async () => {
      mockApi();
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');

      fireEvent.click(
        screen.getByRole('button', { name: 'Urutkan kolom Jumlah' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain(
          'sortBy=amount',
        );
      });
      expect(lastPath('/reconciliation/transactions')).toContain(
        'sortOrder=asc',
      );

      fireEvent.click(
        screen.getByRole('button', { name: 'Urutkan kolom Jumlah' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain(
          'sortOrder=desc',
        );
      });
    });

    it('treats Keterangan as a real backend sort key', async () => {
      mockApi();
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');

      fireEvent.click(
        screen.getByRole('button', { name: 'Urutkan kolom Keterangan' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain(
          'sortBy=description',
        );
      });
    });

    it('resets to page 1 when the sort changes', async () => {
      mockApi({ total: 120, totalPages: 3 });
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');

      fireEvent.click(
        screen.getByRole('button', { name: 'Halaman berikutnya' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain('page=2');
      });

      fireEvent.click(
        screen.getByRole('button', { name: 'Urutkan kolom Jumlah' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain(
          'sortBy=amount',
        );
      });
      expect(lastPath('/reconciliation/transactions')).toContain('page=1');
    });

    it('does not refetch the summary when only the sort changes', async () => {
      mockApi();
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');

      const before = countPaths('/reconciliation/summary');

      fireEvent.click(
        screen.getByRole('button', { name: 'Urutkan kolom Jumlah' }),
      );
      await waitFor(() => {
        expect(lastPath('/reconciliation/transactions')).toContain(
          'sortBy=amount',
        );
      });

      expect(countPaths('/reconciliation/summary')).toBe(before);
    });

    it('renders the shared DataTable footer, with the page counter only when it means something', async () => {
      mockApi();
      const { unmount } = renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');
      // One page: footer present, range shown, both chevrons disabled.
      expect(screen.getByTestId('data-table-pagination')).toHaveTextContent(
        'Menampilkan 1–1 dari 1 transaksi',
      );
      expect(
        screen.getByRole('button', { name: 'Halaman berikutnya' }),
      ).toBeDisabled();
      unmount();

      vi.clearAllMocks();
      mockApi({ total: 120, totalPages: 3 });
      renderWithClient(<ReconciliationClient />);
      await screen.findByText('Setoran tunai');
      await waitFor(() => {
        expect(screen.getByTestId('data-table-pagination')).toHaveTextContent(
          'Menampilkan 1–50 dari 120 transaksi',
        );
      });
      expect(screen.getByTestId('data-table-page-indicator')).toHaveTextContent(
        '1 / 3',
      );
    });

    /**
     * The search box used to be a client-side column filter over the page on
     * screen (DEBT-047). These cases pin the two things that make the
     * server-side version correct rather than merely different.
     */
    describe('server-side search', () => {
      it('sends the keyword to the transactions endpoint once typing settles', async () => {
        mockApi();
        renderWithClient(<ReconciliationClient />);
        await screen.findByText('Setoran tunai');

        fireEvent.change(screen.getByLabelText('Cari transaksi bank'), {
          target: { value: 'setoran' },
        });

        await waitFor(() => {
          expect(lastPath('/reconciliation/transactions')).toContain(
            'search=setoran',
          );
        });
      });

      it('NEVER sends the keyword to the summary endpoint', async () => {
        // The summary derives `variance = bank - ledger`. The keyword only
        // matches a bank transaction's description, so filtering the bank side
        // while the ledger side stays whole produces a wrong number that still
        // looks official. This is the regression this test exists to block.
        mockApi();
        renderWithClient(<ReconciliationClient />);
        await screen.findByText('Setoran tunai');

        fireEvent.change(screen.getByLabelText('Cari transaksi bank'), {
          target: { value: 'setoran' },
        });

        await waitFor(() => {
          expect(lastPath('/reconciliation/transactions')).toContain(
            'search=setoran',
          );
        });

        const summaryPaths = vi
          .mocked(apiModule.apiFetch)
          .mock.calls.map((c) => c[0] as string)
          .filter((path) => path.startsWith('/reconciliation/summary'));
        expect(summaryPaths.length).toBeGreaterThan(0);
        for (const path of summaryPaths) {
          expect(path).not.toContain('search=');
        }
      });

      it('returns to page 1 when the keyword changes', async () => {
        // Page 7 of the old result set is past the end of the new one, and an
        // out-of-range page renders as "nothing found".
        mockApi({ total: 120, totalPages: 3 });
        renderWithClient(<ReconciliationClient />);
        await screen.findByText('Setoran tunai');

        fireEvent.click(
          screen.getByRole('button', { name: 'Halaman berikutnya' }),
        );
        await waitFor(() => {
          expect(lastPath('/reconciliation/transactions')).toContain('page=2');
        });

        fireEvent.change(screen.getByLabelText('Cari transaksi bank'), {
          target: { value: 'setoran' },
        });

        // Both in one waitFor: asserting the page separately could read an
        // intermediate render and pass on timing rather than on behaviour.
        await waitFor(() => {
          const path = lastPath('/reconciliation/transactions');
          expect(path).toContain('search=setoran');
          expect(path).toContain('page=1');
        });
      });

      it('omits the parameter entirely when the box is cleared', async () => {
        mockApi();
        renderWithClient(<ReconciliationClient />);
        await screen.findByText('Setoran tunai');

        const box = screen.getByLabelText('Cari transaksi bank');
        fireEvent.change(box, { target: { value: 'setoran' } });
        await waitFor(() => {
          expect(lastPath('/reconciliation/transactions')).toContain('search=');
        });

        fireEvent.change(box, { target: { value: '' } });
        await waitFor(() => {
          expect(lastPath('/reconciliation/transactions')).not.toContain(
            'search=',
          );
        });
      });
    });
  });
});
