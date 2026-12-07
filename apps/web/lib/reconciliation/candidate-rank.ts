import type { LedgerEntryResponse } from '@ohmypos/api-contracts';
import {
  MONEY_SCALE,
  compareFixed,
  isNegative,
  parseFixed,
  subFixed,
  zero,
  type Fixed,
} from '@/lib/decimal';
import { toMoneyString } from './allocation-draft';

const DAY_MS = 86_400_000;

export interface RankedCandidate {
  entry: LedgerEntryResponse;
  /** |entry.amount − remaining| as a money string; "0.00" means the amounts match. */
  amountGap: string;
  /** Whole days between the entry date and the bank date. */
  dayGap: number;
  /** min(remaining, entry.amount): what "Alokasikan ke kandidat teratas" sends. */
  allocatable: string;
}

function abs(value: Fixed): Fixed {
  return isNegative(value) ? subFixed(zero(value.scale), value) : value;
}

/**
 * Ledger entries ordered for the reconciliation panel (UI.5): closest amount
 * to what is still unallocated first, then nearest date. Entries already
 * allocated to this bank transaction are left out. The server still caps each
 * entry's total, so a candidate fully used by another transaction is rejected there.
 */
export function rankLedgerCandidates({
  txnDate,
  remaining,
  entries,
  excludeEntryIds,
  limit = 3,
}: {
  txnDate: string | Date;
  /** Unallocated part of the bank transaction, as a money string. */
  remaining: string;
  entries: ReadonlyArray<LedgerEntryResponse>;
  excludeEntryIds: ReadonlySet<string>;
  limit?: number;
}): RankedCandidate[] {
  const left = parseFixed(remaining, MONEY_SCALE);
  const anchor = new Date(txnDate).getTime();

  return entries
    .filter((entry) => !excludeEntryIds.has(entry.id))
    .map((entry) => {
      const amount = parseFixed(entry.amount, MONEY_SCALE);
      return {
        entry,
        gap: abs(subFixed(amount, left)),
        dayGap: Math.round(
          Math.abs(new Date(entry.entryDate).getTime() - anchor) / DAY_MS,
        ),
        allocatable: compareFixed(amount, left) < 0 ? amount : left,
      };
    })
    .sort((a, b) => compareFixed(a.gap, b.gap) || a.dayGap - b.dayGap)
    .slice(0, limit)
    .map(({ entry, gap, dayGap, allocatable }) => ({
      entry,
      amountGap: toMoneyString(gap),
      dayGap,
      allocatable: toMoneyString(allocatable),
    }));
}
