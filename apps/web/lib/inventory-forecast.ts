import type { InventorySummaryRow } from '@ohmypos/api-contracts';

/** Saran beli covers this many days of usage above the minimum (UI.4, approved horizon). */
export const PURCHASE_HORIZON_DAYS = 7;

/** A full level bar is this many times the minimum; the minimum line sits at 1/LEVEL_SCALE. */
export const LEVEL_SCALE = 3;

/**
 * Days of `period` (`YYYY-MM`) that have passed by `now`: today counts in the
 * running month, a past month counts whole, a future month is 0.
 */
export function daysElapsed(period: string, now: Date): number {
  const [year, month] = period.split('-').map(Number);
  const target = year * 12 + (month - 1);
  const current = now.getFullYear() * 12 + now.getMonth();
  if (target > current) return 0;
  if (target < current) return new Date(year, month, 0).getDate();
  return now.getDate();
}

export interface StockForecast {
  /** null before any day of the period has passed. */
  avgOutPerDay: number | null;
  /** 0 = nothing left; null = not used this period, so it lasts indefinitely. */
  daysOfCover: number | null;
  /** null = "Belum perlu" (status OK); otherwise whole stock units, never negative. */
  suggestedBuy: number | null;
}

/** Display-only estimate from the server's figures; not money, so Number is precise enough. */
export function forecastRow(
  row: InventorySummaryRow,
  days: number,
): StockForecast {
  const closing = Number(row.closingQuantity);
  const minimum = Number(row.lowStockThreshold);
  const avgOutPerDay = days > 0 ? Number(row.outQuantity) / days : null;
  const daysOfCover =
    closing <= 0 ? 0 : avgOutPerDay ? closing / avgOutPerDay : null;
  // Rounded to the API's 4dp first so float noise (2.0000000001) does not add a whole unit.
  const need =
    Math.round(
      ((avgOutPerDay ?? 0) * PURCHASE_HORIZON_DAYS + minimum - closing) * 1e4,
    ) / 1e4;
  return {
    avgOutPerDay,
    daysOfCover,
    suggestedBuy: row.status === 'OK' ? null : Math.max(0, Math.ceil(need)),
  };
}

export function formatDaysOfCover(daysOfCover: number | null): string {
  if (daysOfCover === null) return 'Tidak dipakai';
  if (daysOfCover === 0) return 'Habis';
  if (daysOfCover < 1) return '< 1 hari';
  return `±${Math.floor(daysOfCover)} hari`;
}

/** Bar width in percent (2–100) against LEVEL_SCALE × minimum; a zero minimum fills the bar while stock remains. */
export function levelPercent(closing: number, minimum: number): number {
  const ratio =
    minimum > 0 ? closing / (minimum * LEVEL_SCALE) : closing > 0 ? 1 : 0;
  return Math.max(2, Math.min(100, ratio * 100));
}
