import { CreateSupplierPurchaseSchema } from '@ohmypos/api-contracts';

/** AU-5: `purchaseDate` may be up to one day ahead, no further (calendar date read as UTC midnight). */
describe('CreateSupplierPurchaseSchema.purchaseDate upper bound', () => {
  const HOUR = 60 * 60 * 1000;
  const body = (purchaseDate: string) => ({
    supplierId: '00000000-0000-4000-8000-000000000001',
    branchId: null,
    purchaseDate,
    paymentStatus: 'UNPAID',
    items: [
      {
        rawMaterialId: '00000000-0000-4000-8000-000000000002',
        purchaseQuantity: '1.0000',
        lineTotal: '12000.00',
      },
    ],
  });
  const at = (offsetMs: number) =>
    new Date(Date.now() + offsetMs).toISOString();

  it('accepts a date 23 hours ahead, so a WIB "today" sent as UTC midnight still passes', () => {
    expect(
      CreateSupplierPurchaseSchema.safeParse(body(at(23 * HOUR))).success,
    ).toBe(true);
  });

  it('rejects a date 25 hours ahead with the purchase-date message', () => {
    const result = CreateSupplierPurchaseSchema.safeParse(body(at(25 * HOUR)));
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.message)).toContain(
      'Tanggal pembelian tidak boleh di masa depan',
    );
  });
});
