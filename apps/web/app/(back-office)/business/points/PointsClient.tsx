'use client';

import * as React from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  CreateEmployeePointEntrySchema,
  type CreateEmployeePointEntry,
  type EmployeePointLeaderboardRow,
} from '@ohmypos/api-contracts';
import { Button } from '@ohmypos/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@ohmypos/ui/components/dialog';
import { Input } from '@ohmypos/ui/components/input';
import { Label } from '@ohmypos/ui/components/label';
import { DataTable } from '@/components/ui/data-table';
import {
  useCreateEmployeePointEntry,
  useEmployeePointHistory,
  useEmployeePointLeaderboard,
} from '@/hooks/useEmployeePoints';

/** ADR-023: every date on screen is Asia/Jakarta. */
const DATE_TIME = new Intl.DateTimeFormat('id-ID', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Jakarta',
});

function Points({ value }: { value: number }) {
  const tone =
    value > 0
      ? 'text-status-success'
      : value < 0
        ? 'text-status-danger'
        : 'text-text-secondary';
  return (
    <span className={`font-medium tabular-nums ${tone}`}>
      {value > 0 ? `+${value}` : value}
    </span>
  );
}

export function PointsClient() {
  const { data: rows = [], isLoading } = useEmployeePointLeaderboard();
  const [giving, setGiving] =
    React.useState<EmployeePointLeaderboardRow | null>(null);
  const [viewing, setViewing] =
    React.useState<EmployeePointLeaderboardRow | null>(null);

  const columns: ColumnDef<EmployeePointLeaderboardRow>[] = [
    {
      id: 'rank',
      header: '#',
      cell: ({ row }) => (
        <span className="tabular-nums text-text-tertiary">{row.index + 1}</span>
      ),
    },
    {
      accessorKey: 'name',
      header: 'Kasir',
      cell: ({ row }) => (
        <div>
          <div className="font-medium text-text-primary">
            {row.original.name}
          </div>
          <div className="text-xs text-text-tertiary">
            {row.original.branchName ?? '—'}
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'balance',
      header: 'Poin',
      meta: { align: 'right' },
      cell: ({ row }) => <Points value={row.original.balance} />,
    },
    {
      header: 'Aksi',
      meta: { align: 'center' },
      cell: ({ row }) => (
        <div className="flex items-center justify-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setGiving(row.original)}
          >
            Beri / kurangi
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setViewing(row.original)}
          >
            Riwayat
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-text-primary">
          Poin Karyawan
        </h1>
        <p className="mt-1 text-sm text-text-secondary">
          Peringkat kasir aktif berdasarkan total poin. Poin hanya untuk
          penilaian dan tidak bisa ditukar uang.
        </p>
      </div>

      <DataTable
        columns={columns}
        data={rows}
        isLoading={isLoading}
        searchColumns={['name']}
        searchPlaceholder="Cari nama kasir…"
        emptyMessage="Belum ada kasir aktif."
        emptyDescription="Tambahkan kasir di menu Pengguna."
      />

      <GivePointsDialog kasir={giving} onClose={() => setGiving(null)} />
      <HistoryDialog kasir={viewing} onClose={() => setViewing(null)} />
    </div>
  );
}

function GivePointsDialog({
  kasir,
  onClose,
}: {
  kasir: EmployeePointLeaderboardRow | null;
  onClose: () => void;
}) {
  const mutation = useCreateEmployeePointEntry();
  const [serverError, setServerError] = React.useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateEmployeePointEntry>({
    resolver: zodResolver(CreateEmployeePointEntrySchema),
  });

  React.useEffect(() => {
    if (kasir) reset({ userId: kasir.userId, reason: '' });
  }, [kasir, reset]);

  const onSubmit = async (values: CreateEmployeePointEntry) => {
    setServerError(null);
    try {
      await mutation.mutateAsync(values);
      close();
    } catch (error) {
      setServerError(
        error instanceof Error ? error.message : 'Gagal menyimpan poin.',
      );
    }
  };

  const isPending = isSubmitting || mutation.isPending;
  // Every way out clears the error, so it never greets the next opening.
  const close = () => {
    setServerError(null);
    onClose();
  };

  return (
    <Dialog open={kasir !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent className="sm:max-w-[440px]">
        <form onSubmit={handleSubmit(onSubmit)} noValidate>
          <DialogHeader>
            <DialogTitle>Beri atau kurangi poin</DialogTitle>
            <DialogDescription>
              {kasir?.name}. Saldo sekarang {kasir?.balance ?? 0} poin. Poin
              yang sudah disimpan tidak bisa diubah: koreksi dengan entri lawan.
            </DialogDescription>
          </DialogHeader>

          <div className="mt-4 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="points-delta">Jumlah poin</Label>
              <Input
                id="points-delta"
                type="number"
                inputMode="numeric"
                step={1}
                placeholder="Contoh: 10 atau -5"
                aria-invalid={Boolean(errors.delta)}
                aria-describedby="points-delta-hint"
                {...register('delta', { valueAsNumber: true })}
              />
              <p id="points-delta-hint" className="text-xs text-text-tertiary">
                Pakai tanda minus untuk mengurangi. Maksimal 1000 per entri.
              </p>
              {errors.delta && (
                <p role="alert" className="text-xs text-status-danger">
                  {errors.delta.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="points-reason">Alasan</Label>
              <Input
                id="points-reason"
                placeholder="Contoh: pelayanan pelanggan sangat baik"
                maxLength={200}
                aria-invalid={Boolean(errors.reason)}
                {...register('reason')}
              />
              {errors.reason && (
                <p role="alert" className="text-xs text-status-danger">
                  {errors.reason.message}
                </p>
              )}
            </div>

            {serverError && (
              <div
                role="alert"
                className="rounded-sm border border-status-danger/30 bg-status-danger/10 p-3 text-xs text-status-danger"
              >
                {serverError}
              </div>
            )}
          </div>

          <DialogFooter className="mt-6 gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={close}
            >
              Batal
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({
  kasir,
  onClose,
}: {
  kasir: EmployeePointLeaderboardRow | null;
  onClose: () => void;
}) {
  const { data, isLoading } = useEmployeePointHistory(kasir?.userId ?? null);
  const entries = data?.data ?? [];

  return (
    <Dialog open={kasir !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-[560px]">
        <DialogHeader>
          <DialogTitle>Riwayat poin: {kasir?.name}</DialogTitle>
          <DialogDescription>
            Total {kasir?.balance ?? 0} poin. Terbaru di atas.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-2 max-h-[60vh] overflow-y-auto">
          {isLoading ? (
            <p className="py-6 text-center text-sm text-text-secondary">
              Memuat…
            </p>
          ) : entries.length === 0 ? (
            <p className="py-6 text-center text-sm text-text-secondary">
              Belum ada poin untuk kasir ini.
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {entries.map((entry) => (
                <li key={entry.id} className="flex items-start gap-4 py-3">
                  <div className="w-16 shrink-0 text-right">
                    <Points value={entry.delta} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-text-primary">{entry.reason}</p>
                    <p className="text-xs text-text-tertiary">
                      {DATE_TIME.format(new Date(entry.createdAt))} oleh{' '}
                      {entry.givenBy.name}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {data && data.meta.total > entries.length && (
            <p className="pt-2 text-center text-xs text-text-tertiary">
              Menampilkan {entries.length} dari {data.meta.total} entri terbaru.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
