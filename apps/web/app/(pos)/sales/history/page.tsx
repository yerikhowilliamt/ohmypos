import { redirect } from 'next/navigation';
import { getSession, SESSION_ENDED_LOGIN } from '@/lib/session';
import { SalesHistoryClient } from './SalesHistoryClient';

/**
 * Sales History page (/sales/history).
 * Available for KASIR and OWNER.
 */
export default async function SalesHistoryPage() {
  const user = await getSession();

  if (!user) {
    redirect(SESSION_ENDED_LOGIN);
  }

  return <SalesHistoryClient user={user} />;
}
