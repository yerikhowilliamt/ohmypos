import { z } from 'zod';
import { UuidString } from './primitives';
import {
  PaginationMetaSchema,
  PaginationQuerySchema,
} from './pagination.schema';

/** Bound on one entry; the DB check `employee_point_entries_delta_check` matches it (ADR-027). */
export const EMPLOYEE_POINT_MAX_DELTA = 1000;

export const CreateEmployeePointEntrySchema = z.object({
  userId: UuidString,
  delta: z
    .number({ error: 'Masukkan jumlah poin' })
    .int('Poin harus bilangan bulat')
    .min(-EMPLOYEE_POINT_MAX_DELTA, `Minimal -${EMPLOYEE_POINT_MAX_DELTA} poin`)
    .max(EMPLOYEE_POINT_MAX_DELTA, `Maksimal ${EMPLOYEE_POINT_MAX_DELTA} poin`)
    .refine((v) => v !== 0, 'Poin tidak boleh 0'),
  reason: z.string().trim().min(1, 'Alasan wajib diisi').max(200),
});
export type CreateEmployeePointEntry = z.infer<
  typeof CreateEmployeePointEntrySchema
>;

export const EmployeePointHistoryQuerySchema = PaginationQuerySchema.extend({
  userId: UuidString,
});
export type EmployeePointHistoryQuery = z.infer<
  typeof EmployeePointHistoryQuerySchema
>;

export const EmployeePointEntryResponseSchema = z.object({
  id: UuidString,
  userId: UuidString,
  delta: z.number().int(),
  reason: z.string(),
  givenBy: z.object({ id: UuidString, name: z.string() }),
  createdAt: z.date().or(z.string()),
});
export type EmployeePointEntryResponse = z.infer<
  typeof EmployeePointEntryResponseSchema
>;

export const EmployeePointHistoryResponseSchema = z.object({
  data: z.array(EmployeePointEntryResponseSchema),
  meta: PaginationMetaSchema,
});
export type EmployeePointHistoryResponse = z.infer<
  typeof EmployeePointHistoryResponseSchema
>;

/** One active KASIR; `balance` is the sum of all their entries, possibly negative. */
export const EmployeePointLeaderboardRowSchema = z.object({
  userId: UuidString,
  name: z.string(),
  branchName: z.string().nullable(),
  balance: z.number().int(),
});
export type EmployeePointLeaderboardRow = z.infer<
  typeof EmployeePointLeaderboardRowSchema
>;
