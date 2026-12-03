import { requireTenantId } from '../../common/prisma/tenant-context';
import type { Prisma } from '../../generated/prisma/client';
import { LastActiveOwnerException } from '../auth/auth.exceptions';

/**
 * Throws unless another active OWNER remains. Locks the tenant's active OWNER
 * rows first, so two concurrent removals serialize instead of both passing.
 */
export async function assertAnotherActiveOwner(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const owners = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM users
    WHERE tenant_id = ${requireTenantId()} AND role = 'OWNER' AND is_active = true
    FOR UPDATE`;
  if (owners.length <= 1) {
    throw new LastActiveOwnerException();
  }
}
