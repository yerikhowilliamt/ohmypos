import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../src/app.module';
import { UnscopedPrismaService } from '../src/common/prisma/prisma.service';

/**
 * DEBT-063 and DEBT-068: invariants that live in raw SQL, not in
 * `schema.prisma`, and that no review of the schema file can see.
 *
 *   1. The composite `(column, tenant_id)` foreign keys and `(id, tenant_id)`
 *      uniques of ADR-025 Decision 1. `prisma migrate dev` writes a DROP for
 *      every one of them on any later schema change (DEBT-063).
 *   2. Unique indexes that are global on purpose (`users_email_key`, ADR-025
 *      Decision 6) next to ones that must be per tenant. ERR-044 is what
 *      happens when the second kind is written as the first.
 *   3. The three PL/pgSQL triggers on `allocations`.
 *
 * Not a full snapshot of the catalog: a snapshot goes red on every legitimate
 * migration and gets updated without being read. Only these three things are
 * asserted. The text-side guard, which catches the DROP before it is applied
 * anywhere, is `scripts/check-tenant-constraints.mjs` in the CI `quality` job.
 *
 * Read-only: no fixtures and no resetDatabase, so it cannot disturb the other
 * suites under --runInBand.
 */

// Measured on ohmypos_e2e on 2026-12-03, all from `20260829090000_add_multi_tenancy`.
const COMPOSITE_TENANT_FK_COUNT = 35;
const COMPOSITE_TENANT_UNIQUE_COUNT = 13;

/**
 * Non-primary-key unique indexes WITHOUT `tenant_id`, each with why that is
 * safe. A new line here is a design decision, not a test fix: if the reason
 * cannot be written, the index most likely needs `tenant_id` (ERR-044).
 *
 *   (a) Global on purpose: ADR-025, or a platform table with no tenant.
 *   (b) Per tenant by derivation: the key includes a column that references a
 *       row owned by one tenant, so two tenants cannot collide on it.
 */
const GLOBAL_UNIQUE_ALLOWLIST: Record<string, string> = {
  // (a) global on purpose
  users_email_key:
    'ADR-025 Decision 6: one email is one account, so login needs no tenant picker',
  devices_activation_code_key:
    'ADR-025 Decision 6: the code is redeemed before any tenant is known',
  tenants_slug_key: 'platform table, has no tenant_id',
  platform_admins_email_key: 'platform table, has no tenant_id',

  // (b) per tenant through the parent row
  allocations_bank_transaction_id_idempotency_key_key:
    'bank_transaction_id belongs to one tenant',
  bank_transactions_account_id_dedup_hash_key:
    'account_id belongs to one tenant',
  bank_transactions_account_id_external_ref_key:
    'account_id belongs to one tenant',
  opening_stocks_raw_material_id_period_month_key:
    'raw_material_id belongs to one tenant',
  payable_settlements_ledger_entry_id_key:
    'ledger_entry_id belongs to one tenant',
  payables_supplier_purchase_id_key:
    'supplier_purchase_id belongs to one tenant',
  recipe_items_product_id_raw_material_id_key:
    'product_id belongs to one tenant',
  sales_ledger_entry_id_key: 'ledger_entry_id belongs to one tenant',
  supplier_purchase_items_supplier_purchase_id_raw_material_i_key:
    'supplier_purchase_id belongs to one tenant',
  supplier_purchases_ledger_entry_id_key:
    'ledger_entry_id belongs to one tenant',
};

/** `<table>.<trigger>`; the triggers write the TransactionStatus literals (ADR-012). */
const EXPECTED_TRIGGERS = [
  'allocations.trg_check_allocation_sum',
  'allocations.trg_check_ledger_allocation_sum',
  'allocations.trg_sync_transaction_status',
];

describe('Database constraints outside schema.prisma (e2e)', () => {
  let moduleFixture: TestingModule;
  let prisma: UnscopedPrismaService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    // The catalog has no tenant_id; the tenant-scoped client must not be used.
    prisma = moduleFixture.get(UnscopedPrismaService);
  });

  afterAll(async () => {
    await moduleFixture.close();
  });

  // Two-column constraints whose columns include tenant_id: found by column,
  // not by name, so a renamed constraint still counts.
  const compositeTenantFks = () =>
    prisma.$queryRaw<{ conname: string; deferred: boolean }[]>`
      SELECT c.conname, (c.condeferrable AND c.condeferred) AS deferred
        FROM pg_constraint c
       WHERE c.contype = 'f'
         AND array_length(c.conkey, 1) = 2
         AND EXISTS (
           SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = c.conrelid
              AND a.attnum = ANY (c.conkey)
              AND a.attname = 'tenant_id')
       ORDER BY c.conname`;

  describe('composite tenant constraints (DEBT-063)', () => {
    it(`keeps all ${COMPOSITE_TENANT_FK_COUNT} composite (column, tenant_id) foreign keys`, async () => {
      const names = (await compositeTenantFks()).map((row) => row.conname);
      // The names are in the failure message, so the missing one shows at once.
      expect({ count: names.length, names }).toEqual({
        count: COMPOSITE_TENANT_FK_COUNT,
        names: expect.any(Array),
      });
    });

    it(`keeps all ${COMPOSITE_TENANT_UNIQUE_COUNT} composite (id, tenant_id) uniques`, async () => {
      const rows = await prisma.$queryRaw<{ conname: string }[]>`
        SELECT c.conname
          FROM pg_constraint c
         WHERE c.contype = 'u'
           AND (SELECT array_agg(a.attname::text ORDER BY a.attname)
                  FROM pg_attribute a
                 WHERE a.attrelid = c.conrelid
                   AND a.attnum = ANY (c.conkey)) = ARRAY['id', 'tenant_id']
         ORDER BY c.conname`;
      const names = rows.map((row) => row.conname);
      expect({ count: names.length, names }).toEqual({
        count: COMPOSITE_TENANT_UNIQUE_COUNT,
        names: expect.any(Array),
      });
    });

    it('keeps every composite tenant foreign key DEFERRABLE INITIALLY DEFERRED', async () => {
      // ADR-025 Decision 1: deferral lets parent and child be written in one
      // transaction in any order. A key re-added without it passes the count.
      const notDeferred = (await compositeTenantFks())
        .filter((row) => !row.deferred)
        .map((row) => row.conname);
      expect(notDeferred).toEqual([]);
    });
  });

  describe('unique indexes without tenant_id (DEBT-068)', () => {
    it('has no unexplained global unique index', async () => {
      const rows = await prisma.$queryRaw<{ indexname: string }[]>`
        SELECT indexname
          FROM pg_indexes
         WHERE schemaname = 'public'
           AND indexdef LIKE '%UNIQUE%'
           AND indexdef NOT LIKE '%tenant_id%'
           AND indexname NOT LIKE '%\\_pkey'
         ORDER BY indexname`;
      const unexplained = rows
        .map((row) => row.indexname)
        .filter((name) => !(name in GLOBAL_UNIQUE_ALLOWLIST));
      // Do not add a name here by reflex. Ask first: may two tenants hold the
      // same value in this column? If yes, the index is wrong (ERR-044).
      expect(unexplained).toEqual([]);
    });

    it('has no stale entry in the allowlist', async () => {
      const rows = await prisma.$queryRaw<{ indexname: string }[]>`
        SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`;
      const live = new Set(rows.map((row) => row.indexname));
      const stale = Object.keys(GLOBAL_UNIQUE_ALLOWLIST).filter(
        (name) => !live.has(name),
      );
      expect(stale).toEqual([]);
    });
  });

  describe('PL/pgSQL triggers (DEBT-068)', () => {
    it('keeps the three allocation triggers', async () => {
      const rows = await prisma.$queryRaw<{ name: string }[]>`
        SELECT c.relname || '.' || t.tgname AS name
          FROM pg_trigger t
          JOIN pg_class c ON c.oid = t.tgrelid
         WHERE NOT t.tgisinternal
         ORDER BY 1`;
      // Presence, not exclusivity: a new trigger elsewhere is not a failure.
      expect(rows.map((row) => row.name)).toEqual(
        expect.arrayContaining(EXPECTED_TRIGGERS),
      );
    });
  });
});
