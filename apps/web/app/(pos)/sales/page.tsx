import { redirect } from 'next/navigation';
import { PosScreen } from '@/components/pos/PosScreen';
import { getSession, SESSION_ENDED_LOGIN } from '@/lib/session';

/** POS (design.md §11.1). KASIR sells at their own branch; OWNER picks one. */
export default async function SalesPage() {
  const user = await getSession();

  if (!user) {
    redirect(SESSION_ENDED_LOGIN);
  }

  // ADR-011 §2: `branchId` is required when `role = KASIR`.
  // A KASIR without one cannot record a sale — `BranchScopeGuard` would reject
  // every attempt — so this fails loudly here rather than at submit time.
  if (!user.branchId && user.role === 'KASIR') {
    return (
      <div
        role="alert"
        className="rounded-sm border border-status-danger/30 bg-status-danger/10 p-4 text-sm text-status-danger"
      >
        Akun Anda belum terhubung ke cabang mana pun, sehingga penjualan tidak
        dapat dicatat. Hubungi Owner untuk menetapkan cabang.
      </div>
    );
  }

  return <PosScreen branchId={user.branchId ?? null} role={user.role} />;
}
