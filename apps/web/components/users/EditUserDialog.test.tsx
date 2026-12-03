import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
// Side-effect import: installs the jsdom polyfills Radix Select needs.
import '@/test/test-utils';
import type { UserResponse } from '@ohmypos/api-contracts';

const BRANCH_ID = '11111111-1111-4111-8111-111111111111';

vi.mock('@/hooks/useBranches', () => ({
  useBranches: () => ({
    data: [
      {
        id: BRANCH_ID,
        name: 'Toko Melati',
        address: null,
        isSystem: false,
        isMainStore: true,
        createdAt: '2026-08-29T00:00:00.000Z',
        updatedAt: '2026-08-29T00:00:00.000Z',
      },
    ],
  }),
}));
const mutateAsync = vi.fn();
vi.mock('@/hooks/useUsers', () => ({
  useUpdateUser: () => ({ mutateAsync, isPending: false }),
}));

import { EditUserDialog } from './EditUserDialog';

const CASHIER = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Novi',
  email: 'novi@lospollos.id',
  role: 'KASIR',
  branchId: BRANCH_ID,
} as UserResponse;

describe('EditUserDialog — cashier branch picker', () => {
  // DEBT-058: `role` is read with `useWatch`; the picker must show the
  // cashier's own branch as soon as the dialog opens.
  it("shows the cashier's branch on open", () => {
    render(<EditUserDialog open onOpenChange={vi.fn()} user={CASHIER} />);

    expect(screen.getByLabelText('Cabang')).toHaveTextContent('Toko Melati');
  });
});

describe('EditUserDialog — reopening', () => {
  it('clears the previous server error when the dialog opens again', async () => {
    mutateAsync.mockRejectedValueOnce(new Error('Email sudah dipakai'));
    const { rerender } = render(
      <EditUserDialog open onOpenChange={vi.fn()} user={CASHIER} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }));
    expect(await screen.findByText('Email sudah dipakai')).toBeInTheDocument();

    rerender(
      <EditUserDialog open={false} onOpenChange={vi.fn()} user={CASHIER} />,
    );
    rerender(<EditUserDialog open onOpenChange={vi.fn()} user={CASHIER} />);

    expect(screen.queryByText('Email sudah dipakai')).not.toBeInTheDocument();
  });
});
