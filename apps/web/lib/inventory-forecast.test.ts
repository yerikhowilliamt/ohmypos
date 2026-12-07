import { describe, expect, it } from 'vitest';
import type { InventorySummaryRow } from '@ohmypos/api-contracts';
import {
  daysElapsed,
  forecastRow,
  formatDaysOfCover,
  levelPercent,
} from './inventory-forecast';

function row(
  overrides: Partial<InventorySummaryRow> = {},
): InventorySummaryRow {
  return {
    rawMaterialId: '11111111-1111-4111-8111-111111111111',
    name: 'Susu UHT',
    unit: 'liter',
    openingQuantity: '20.0000',
    inQuantity: '0.0000',
    outQuantity: '14.0000',
    closingQuantity: '6.0000',
    lowStockThreshold: '8.0000',
    status: 'LOW',
    ...overrides,
  };
}

describe('daysElapsed', () => {
  it('counts today in the running month and the whole month in a past one', () => {
    const now = new Date(2026, 11, 7);
    expect(daysElapsed('2026-12', now)).toBe(7);
    expect(daysElapsed('2026-11', now)).toBe(30);
    expect(daysElapsed('2026-02', now)).toBe(28);
    expect(daysElapsed('2025-12', now)).toBe(31);
    expect(daysElapsed('2027-01', now)).toBe(0);
  });

  it('counts the first day of a month as one day', () => {
    expect(daysElapsed('2027-01', new Date(2027, 0, 1))).toBe(1);
  });
});

describe('forecastRow', () => {
  it('averages out per elapsed day and covers the stock left', () => {
    // 14 liter out over 7 days = 2/day; 6 left lasts 3 days.
    const f = forecastRow(row(), 7);
    expect(f.avgOutPerDay).toBe(2);
    expect(f.daysOfCover).toBe(3);
  });

  it('suggestedBuy covers 7 days above the minimum', () => {
    // 2/day × 7 + 8 minimum − 6 left = 16
    expect(forecastRow(row(), 7).suggestedBuy).toBe(16);
    // Negative closing (sold past zero) is part of what must be bought back.
    expect(
      forecastRow(row({ closingQuantity: '-2.0000', status: 'OUT' }), 7)
        .suggestedBuy,
    ).toBe(24);
    // Rounds a fraction up to a whole unit, but float noise never adds one.
    expect(
      forecastRow(row({ outQuantity: '2.1000', closingQuantity: '0.3000' }), 7)
        .suggestedBuy,
    ).toBe(10);
  });

  it('says "Belum perlu" (null) for a material that is OK, and never goes negative', () => {
    expect(forecastRow(row({ status: 'OK' }), 7).suggestedBuy).toBeNull();
    expect(
      forecastRow(
        row({ outQuantity: '0.0000', closingQuantity: '100.0000' }),
        7,
      ).suggestedBuy,
    ).toBe(0);
  });

  it('daysOfCover never returns NaN or Infinity', () => {
    const unused = forecastRow(row({ outQuantity: '0.0000' }), 7);
    expect(unused.daysOfCover).toBeNull();
    const empty = forecastRow(row({ closingQuantity: '0.0000' }), 7);
    expect(empty.daysOfCover).toBe(0);
    const future = forecastRow(row(), 0);
    expect(future.avgOutPerDay).toBeNull();
    expect(future.daysOfCover).toBeNull();
    for (const f of [unused, empty, future]) {
      // JSON.stringify would print NaN as null, so check each value directly.
      for (const value of Object.values(f)) {
        expect(value === null || Number.isFinite(value)).toBe(true);
      }
    }
  });
});

describe('formatDaysOfCover', () => {
  it('labels every case', () => {
    expect(formatDaysOfCover(null)).toBe('Tidak dipakai');
    expect(formatDaysOfCover(0)).toBe('Habis');
    expect(formatDaysOfCover(0.4)).toBe('< 1 hari');
    expect(formatDaysOfCover(3.9)).toBe('±3 hari');
  });
});

describe('levelPercent', () => {
  it('fills against three times the minimum, clamped to 2–100', () => {
    expect(levelPercent(8, 8)).toBeCloseTo(33.33, 1);
    expect(levelPercent(48, 8)).toBe(100);
    expect(levelPercent(-2, 8)).toBe(2);
  });

  it('fills the bar while stock remains when there is no minimum', () => {
    expect(levelPercent(5, 0)).toBe(100);
    expect(levelPercent(0, 0)).toBe(2);
  });
});
