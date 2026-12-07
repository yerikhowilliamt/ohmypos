import { describe, expect, it } from 'vitest';
import type { LedgerEntryResponse } from '@ohmypos/api-contracts';
import { rankLedgerCandidates } from './candidate-rank';

function entry(
  id: string,
  amount: string,
  entryDate: string,
): LedgerEntryResponse {
  return {
    id,
    accountId: 'acc',
    categoryId: 'cat',
    branchId: 'branch',
    entryDate,
    amount,
    type: 'OUTFLOW',
    sourceType: 'MANUAL',
    sourceId: null,
    note: null,
    createdAt: entryDate,
    updatedAt: entryDate,
  };
}

const TXN_DATE = '2026-12-05T00:00:00.000Z';

describe('rankLedgerCandidates', () => {
  it('orders by amount gap, then date, and skips allocated entries', () => {
    const ranked = rankLedgerCandidates({
      txnDate: TXN_DATE,
      remaining: '2400000.00',
      entries: [
        // Nearest date but the wrong amount.
        entry('near', '1200000.00', '2026-12-05T00:00:00.000Z'),
        // Exact amount, 3 days away.
        entry('exact-far', '2400000.00', '2026-12-08T00:00:00.000Z'),
        // Exact amount, 1 day away: wins the tie on date.
        entry('exact-near', '2400000.00', '2026-12-04T00:00:00.000Z'),
        // Exact amount and same day, but already allocated to this transaction.
        entry('taken', '2400000.00', '2026-12-05T00:00:00.000Z'),
      ],
      excludeEntryIds: new Set(['taken']),
    });

    expect(ranked.map((c) => c.entry.id)).toEqual([
      'exact-near',
      'exact-far',
      'near',
    ]);
    expect(ranked[0]).toMatchObject({ amountGap: '0.00', dayGap: 1 });
    expect(ranked[2]).toMatchObject({ amountGap: '1200000.00', dayGap: 0 });
  });

  it('allocates the smaller of the remainder and the entry amount', () => {
    const ranked = rankLedgerCandidates({
      txnDate: TXN_DATE,
      remaining: '865000.00',
      entries: [
        entry('smaller', '750000.00', TXN_DATE),
        entry('larger', '900000.50', TXN_DATE),
      ],
      excludeEntryIds: new Set(),
    });

    const byId = Object.fromEntries(ranked.map((c) => [c.entry.id, c]));
    expect(byId.smaller.allocatable).toBe('750000.00');
    expect(byId.larger.allocatable).toBe('865000.00');
    // Exact decimals, no float drift: |900000.50 − 865000.00|
    expect(byId.larger.amountGap).toBe('35000.50');
  });

  it('keeps at most the limit', () => {
    const entries = ['a', 'b', 'c', 'd'].map((id) =>
      entry(id, '1000.00', TXN_DATE),
    );
    expect(
      rankLedgerCandidates({
        txnDate: TXN_DATE,
        remaining: '1000.00',
        entries,
        excludeEntryIds: new Set(),
      }),
    ).toHaveLength(3);
  });
});
