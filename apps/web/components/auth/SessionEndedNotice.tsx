'use client';

import { cn } from '@ohmypos/ui/lib/utils';
import { useSearchParams } from 'next/navigation';

/** Shown on a login page when a server page rejected the session (`?reason=session`, ERR-058). Render inside `Suspense`. */
export function SessionEndedNotice({ className }: { className?: string }) {
  const reason = useSearchParams().get('reason');
  if (reason !== 'session') return null;
  return (
    <p
      role="status"
      className={cn(
        'rounded-sm border border-border-default bg-surface-muted p-3 text-xs text-text-primary',
        className,
      )}
    >
      Sesi Anda berakhir, silakan masuk lagi.
    </p>
  );
}
