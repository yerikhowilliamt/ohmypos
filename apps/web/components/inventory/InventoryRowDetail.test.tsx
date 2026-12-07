import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  InventorySummaryRow,
  ProductWithHppResponse,
  StockMovementListResponse,
} from '@ohmypos/api-contracts';
import { apiFetch } from '@/lib/api';
import { renderWithClient } from '@/test/test-utils';
import { InventorySummaryTable } from './InventorySummaryTable';

vi.mock('@/lib/api', async () => {
  const actual = await vi.importActual<typeof import('@/lib/api')>('@/lib/api');
  return { ...actual, apiFetch: vi.fn() };
});

const SUSU = '22222222-2222-4222-8222-222222222222';
const KOPI = '11111111-1111-4111-8111-111111111111';
const NOW = new Date(2026, 11, 7);

const rows: InventorySummaryRow[] = [
  {
    rawMaterialId: KOPI,
    name: 'Biji Kopi Arabika',
    unit: 'kg',
    openingQuantity: '30.0000',
    inQuantity: '50.0000',
    outQuantity: '7.0000',
    closingQuantity: '73.0000',
    lowStockThreshold: '10.0000',
    status: 'OK',
  },
  {
    rawMaterialId: SUSU,
    name: 'Susu UHT',
    unit: 'liter',
    openingQuantity: '20.0000',
    inQuantity: '0.0000',
    outQuantity: '14.0000',
    closingQuantity: '6.0000',
    lowStockThreshold: '8.0000',
    status: 'LOW',
  },
];

const movements = {
  data: [
    {
      id: '33333333-3333-4333-8333-333333333333',
      rawMaterialId: SUSU,
      rawMaterialName: 'Susu UHT',
      rawMaterialUnit: 'liter',
      branchId: null,
      branchName: null,
      direction: 'OUT',
      quantity: '0.2000',
      referenceType: 'SALE',
      referenceId: null,
      unitCostAtMovement: '18000.000000',
      movementDate: '2026-12-07T02:42:00.000Z',
    },
  ],
  meta: { page: 1, limit: 5, total: 1, totalPages: 1 },
} as unknown as StockMovementListResponse;

const products = [
  { recipeItems: [{ rawMaterialId: SUSU, quantityUsed: '0.2000' }] },
  {
    recipeItems: [
      { rawMaterialId: SUSU, quantityUsed: '0.1500' },
      { rawMaterialId: KOPI, quantityUsed: '0.0180' },
    ],
  },
  { recipeItems: [{ rawMaterialId: KOPI, quantityUsed: '0.0180' }] },
] as unknown as ProductWithHppResponse[];

function mockApi() {
  vi.mocked(apiFetch).mockImplementation(async (path: string) =>
    path.startsWith('/stock-movements') ? movements : products,
  );
}

const movementRequests = () =>
  vi
    .mocked(apiFetch)
    .mock.calls.map(([path]) => String(path))
    .filter((path) => path.startsWith('/stock-movements'));

afterEach(() => {
  vi.clearAllMocks();
});

describe('InventorySummaryTable row detail', () => {
  it('requests movements for the opened material only', async () => {
    mockApi();
    renderWithClient(
      <InventorySummaryTable rows={rows} period="2026-12" now={NOW} />,
    );
    expect(movementRequests()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Susu UHT' }));

    await waitFor(() => expect(movementRequests()).toHaveLength(1));
    const query = new URL(movementRequests()[0], 'http://x').searchParams;
    expect(query.get('rawMaterialId')).toBe(SUSU);
    expect(query.get('sortBy')).toBe('movementDate');
    expect(query.get('sortOrder')).toBe('desc');
    expect(await screen.findByText('Penjualan · Pusat')).toBeInTheDocument();
    expect(screen.getByText('−0,2 liter')).toBeInTheDocument();
  });

  it('shows the forecast and recipe use for the opened material', async () => {
    mockApi();
    renderWithClient(
      <InventorySummaryTable rows={rows} period="2026-12" now={NOW} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Susu UHT' }));

    // 14 liter out over 7 days = 2/day; 6 left; 2 × 7 + 8 − 6 = 16.
    const tile = (label: string) =>
      screen.getByText(label).parentElement as HTMLElement;
    expect(within(tile('Rata-rata keluar')).getByText('2 liter/hari'));
    expect(within(tile('Cukup untuk')).getByText('±3 hari'));
    expect(within(tile('Saran beli (7 hari)')).getByText('16 liter'));
    expect(
      await within(tile('Dipakai di')).findByText('2 produk'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Riwayat lengkap' }),
    ).toHaveAttribute('href', `/inventory/movements?rawMaterialId=${SUSU}`);
    expect(
      screen.getByRole('link', { name: 'Catat pembelian' }),
    ).toHaveAttribute('href', '/expenses/purchases');
  });

  it('keeps one row open at a time', () => {
    mockApi();
    renderWithClient(
      <InventorySummaryTable rows={rows} period="2026-12" now={NOW} />,
    );
    const susu = screen.getByRole('button', { name: 'Susu UHT' });
    const kopi = screen.getByRole('button', { name: 'Biji Kopi Arabika' });

    fireEvent.click(susu);
    fireEvent.click(kopi);

    expect(kopi).toHaveAttribute('aria-expanded', 'true');
    expect(susu).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getAllByText('Perkiraan')).toHaveLength(1);
    expect(screen.getByText('Belum perlu')).toBeInTheDocument();

    fireEvent.click(kopi);
    expect(screen.queryByText('Perkiraan')).not.toBeInTheDocument();
  });

  it('keeps the detail on the same material when a filter card hides other rows', () => {
    mockApi();
    renderWithClient(
      <InventorySummaryTable rows={rows} period="2026-12" now={NOW} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Susu UHT' }));

    fireEvent.click(screen.getByRole('button', { name: /^Menipis/ }));

    expect(screen.getByRole('button', { name: 'Susu UHT' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByText('16 liter')).toBeInTheDocument();
  });
});
