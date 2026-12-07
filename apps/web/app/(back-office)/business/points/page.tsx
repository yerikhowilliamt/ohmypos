import type { Metadata } from 'next';
import { requireRole } from '@/lib/session';
import { PointsClient } from './PointsClient';

export const metadata: Metadata = {
  title: 'Poin Karyawan — OhMyPos',
  description: 'Beri atau kurangi poin kasir dan lihat peringkatnya',
};

export default async function Page() {
  await requireRole(['OWNER']);

  return (
    <main className="flex-1 p-6 max-w-5xl mx-auto w-full">
      <PointsClient />
    </main>
  );
}
