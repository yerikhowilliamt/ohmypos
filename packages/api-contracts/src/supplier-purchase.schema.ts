import { z } from 'zod';
import {
  DateTimeString,
  IdempotencyKey,
  MoneyString,
  QuantityString,
  UnitCostString,
  UuidString,
} from './primitives';
import { PaymentStatus, PurchasePaymentStatusInput } from './enums';
import { PaginationQuerySchema, SortOrderSchema } from './pagination.schema';

export const SupplierPurchaseItemInputSchema = z.object({
  rawMaterialId: UuidString,
  /** Quantity in the material's purchase unit; strictly positive (ADR-024). */
  purchaseQuantity: QuantityString.refine(
    (v) => Number(v) > 0,
    'Harus lebih besar dari 0',
  ),
  /** The total price for the whole line, as on the nota. The server derives quantity and unit cost (ADR-024). */
  lineTotal: MoneyString.refine(
    (v) => Number(v) > 0,
    'Harus lebih besar dari 0',
  ),
});
export type SupplierPurchaseItemInput = z.infer<
  typeof SupplierPurchaseItemInputSchema
>;

export const CreateSupplierPurchaseSchema = z
  .object({
    supplierId: UuidString,
    /** Required key; `null` means a central purchase (ADR-004). */
    branchId: UuidString.nullable(),
    /** At most one day ahead: the form sends a calendar date, read as UTC midnight (WIB is +7). */
    purchaseDate: DateTimeString.refine(
      (v) => new Date(v).getTime() <= Date.now() + 24 * 60 * 60 * 1000,
      'Tanggal pembelian tidak boleh di masa depan',
    ),
    paymentStatus: PurchasePaymentStatusInput,
    /** The account the money left, when paymentStatus = PAID. Forbidden otherwise. */
    accountId: UuidString.optional(),
    note: z.string().trim().max(500).optional(),
    idempotencyKey: IdempotencyKey.optional(),
    items: z.array(SupplierPurchaseItemInputSchema).min(1),
    // No totalAmount: the server computes it.
  })
  .superRefine((dto, ctx) => {
    // ADR-006: PAID requires an account; UNPAID must not name one.
    if (dto.paymentStatus === 'PAID' && !dto.accountId) {
      ctx.addIssue({
        code: 'custom',
        path: ['accountId'],
        message: 'Pilih akun sumber dana untuk pembelian yang sudah lunas',
      });
    }
    if (dto.paymentStatus === 'UNPAID' && dto.accountId) {
      ctx.addIssue({
        code: 'custom',
        path: ['accountId'],
        message:
          'accountId must be omitted when paymentStatus is UNPAID — no money moves until settlement (ADR-006)',
      });
    }
    // One line per raw material, so the lock set is unambiguous.
    // Number.MAX_SAFE_INTEGER = 9_007_199_254_740_991 (~9 * 10^15), safe in JS numbers
    const MAX_LINE_TOTAL = Number.MAX_SAFE_INTEGER;
    let purchaseTotal = 0;
    const seen = new Set<string>();
    dto.items.forEach((item, index) => {
      const lineTotal = Number(item.lineTotal);
      purchaseTotal += lineTotal;
      if (lineTotal > MAX_LINE_TOTAL) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'lineTotal'],
          message:
            'total baris melebihi nilai maksimum yang bisa disimpan (Decimal(18,2))',
        });
      }
      if (seen.has(item.rawMaterialId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['items', index, 'rawMaterialId'],
          message:
            'Bahan baku yang sama tercantum dua kali. Gabungkan menjadi satu baris.',
        });
      }
      seen.add(item.rawMaterialId);
    });

    if (purchaseTotal > MAX_LINE_TOTAL) {
      ctx.addIssue({
        code: 'custom',
        path: ['items'],
        message:
          'total pembelian melebihi nilai maksimum yang bisa disimpan (Decimal(18,2))',
      });
    }
  });
export type CreateSupplierPurchase = z.infer<
  typeof CreateSupplierPurchaseSchema
>;

export const SupplierPurchaseItemResponseSchema = z.object({
  id: UuidString,
  rawMaterialId: UuidString,
  rawMaterialName: z.string(),
  /** The material's STOCK unit, which `quantity` and `unitCost` are in. */
  unit: z.string(),
  /** What was bought: snapshot frozen at recording time (ADR-024). */
  purchaseQuantity: QuantityString,
  purchaseUnit: z.string(),
  conversionFactor: QuantityString,
  /** What stock received: purchaseQuantity × conversionFactor, in `unit`. */
  quantity: QuantityString,
  /** Normalized cost per stock unit — lineTotal ÷ quantity (ADR-024). */
  unitCost: UnitCostString,
  /** The total price the user entered for this line. */
  lineTotal: MoneyString,
});
export type SupplierPurchaseItemResponse = z.infer<
  typeof SupplierPurchaseItemResponseSchema
>;

export const SupplierPurchaseResponseSchema = z.object({
  id: UuidString,
  supplierId: UuidString,
  supplierName: z.string(),
  branchId: UuidString.nullable(),
  isCentral: z.boolean(),
  purchaseDate: DateTimeString,
  paymentStatus: PaymentStatus,
  totalAmount: MoneyString,
  ledgerEntryId: UuidString.nullable(),
  payableId: UuidString.nullable(),
  note: z.string().nullable(),
  items: z.array(SupplierPurchaseItemResponseSchema),
  createdAt: DateTimeString,
  updatedAt: DateTimeString,
});
export type SupplierPurchaseResponse = z.infer<
  typeof SupplierPurchaseResponseSchema
>;

export const SupplierPurchaseSortBySchema = z.enum([
  'purchaseDate',
  'totalAmount',
  'createdAt',
]);
export type SupplierPurchaseSortBy = z.infer<
  typeof SupplierPurchaseSortBySchema
>;

export const SupplierPurchaseQuerySchema = PaginationQuerySchema.extend({
  supplierId: UuidString.optional(),
  branchId: UuidString.optional(),
  paymentStatus: PaymentStatus.optional(),
  startDate: DateTimeString.optional(),
  endDate: DateTimeString.optional(),
  sortBy: SupplierPurchaseSortBySchema.optional(),
  sortOrder: SortOrderSchema.optional(),
});
export type SupplierPurchaseQuery = z.infer<typeof SupplierPurchaseQuerySchema>;
