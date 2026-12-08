import { INestApplication, RequestMethod, Type } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PostgresTriggerExceptionFilter } from '../src/common/filters/postgres-trigger-exception.filter';
import {
  PrismaService,
  UnscopedPrismaService,
} from '../src/common/prisma/prisma.service';
import { tenantBoundExtension } from '../src/common/prisma/tenant.extension';
import { ReportsModule } from '../src/modules/reports/reports.module';
import { resetDatabase } from './reset-database';
import { listenOnLoopback } from './listen-on-loopback';

/**
 * Tenant isolation from the outside, across the extension, the composite FKs and
 * raw SQL. Fixtures share names across tenants on purpose; assertions use ids.
 * See test/README.md.
 */

const PASSWORD = 'IsoPass123!';

/** What one tenant's world looks like. Both are built identically. */
interface TenantWorld {
  tenantId: string;
  slug: string;
  prisma: PrismaService;
  cookies: string[];
  ownerId: string;
  /** A KASIR holding one point entry (ADR-027). */
  kasirId: string;
  branchId: string;
  systemBranchId: string;
  accountId: string;
  categoryId: string;
  /** The OUTFLOW category the in-range MANUAL expense is booked on. */
  outflowCategoryId: string;
  supplierId: string;
  rawMaterialId: string;
  productId: string;
  ledgerEntryId: string;
  /** The INFLOW amount, different per tenant so a report leak changes the sum. */
  inflow: string;
  /** Revenue of the tenant's one sale (DEBT-064), different per tenant like `inflow`. */
  saleTotal: string;
  /** COGS of that sale = hppAtSale × quantity, also different per tenant. */
  saleCogs: string;
  /** One in-range MANUAL OUTFLOW, different per tenant, for daily-income's expense query. */
  expense: string;
  /** Kas Awal of the account, non-zero and different per tenant, so cash-flow's opening can leak. */
  openingBalance: string;
  /** One INFLOW before the August range, different per tenant, for cash-flow's opening. */
  inflowBefore: string;
}

/** Sell price of the one product, equal in both tenants; only quantity and HPP differ. */
const UNIT_PRICE = 18000;

describe('Tenant isolation (e2e)', () => {
  let app: INestApplication<App>;
  let unscoped: UnscopedPrismaService;
  let a: TenantWorld;
  let b: TenantWorld;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new PostgresTriggerExceptionFilter());
    await listenOnLoopback(app);

    unscoped = app.get(UnscopedPrismaService);
    await resetDatabase(unscoped);
    await deleteIsolationTenants();

    // Every figure differs per tenant on purpose: a dropped predicate must show
    // up as a WRONG NUMBER, not as an extra row.
    a = await buildWorld(
      'iso-a',
      '100000.00',
      { qty: 2, hpp: '5000.00' },
      '30000.00',
      { openingBalance: '1000000.00', inflowBefore: '70000.00' },
    );
    b = await buildWorld(
      'iso-b',
      '250000.00',
      { qty: 5, hpp: '7000.00' },
      '45000.00',
      { openingBalance: '3000000.00', inflowBefore: '90000.00' },
    );
  });

  afterAll(async () => {
    await resetDatabase(unscoped);
    await deleteIsolationTenants();
    await app.close();
  });

  // --- fixtures ------------------------------------------------------------

  async function deleteIsolationTenants(): Promise<void> {
    const rows = await unscoped.tenant.findMany({
      where: { slug: { startsWith: 'iso-' } },
      select: { id: true },
    });
    if (rows.length === 0) return;
    const ids = rows.map((t) => t.id);
    // `resetDatabase` leaves `business_profiles` alone (it is a per-tenant
    // singleton every other suite upserts), so it has to go before the tenant.
    await unscoped.businessProfile.deleteMany({
      where: { tenantId: { in: ids } },
    });
    await unscoped.tenant.deleteMany({ where: { id: { in: ids } } });
  }

  async function buildWorld(
    slug: string,
    inflow: string,
    sale: { qty: number; hpp: string },
    expense: string,
    cash: { openingBalance: string; inflowBefore: string },
  ): Promise<TenantWorld> {
    const tenant = await unscoped.tenant.create({
      data: { name: `Bisnis ${slug}`, slug },
    });
    const prisma = unscoped.$extends(
      tenantBoundExtension(tenant.id),
    ) as unknown as PrismaService;

    // Identical names in both tenants, on purpose — see the file comment.
    const systemBranch = await prisma.branch.create({
      data: { name: 'Umum', isSystem: true },
    });
    const branch = await prisma.branch.create({
      data: { name: 'Cabang Utama', isMainStore: true },
    });
    const account = await prisma.account.create({
      data: {
        name: 'Kas Utama',
        type: 'CASH',
        openingBalance: cash.openingBalance,
      },
    });
    const category = await prisma.category.create({
      data: { name: 'Penjualan', type: 'INFLOW' },
    });
    const outflowCategory = await prisma.category.create({
      data: { name: 'Pembelian Bahan Baku', type: 'OUTFLOW' },
    });
    const supplier = await prisma.supplier.create({
      data: { name: 'PT Pemasok Sama' },
    });
    const rawMaterial = await prisma.rawMaterial.create({
      data: {
        name: 'Gula',
        unit: 'gram',
        purchaseUnit: 'kg',
        conversionFactor: '1000',
        unitCost: '15.000000',
      },
    });
    const product = await prisma.product.create({
      data: { name: 'Es Kopi Susu', sellPrice: '18000' },
    });

    const ledgerEntry = await prisma.ledgerEntry.create({
      data: {
        accountId: account.id,
        categoryId: category.id,
        branchId: branch.id,
        entryDate: new Date('2026-08-15T03:00:00.000Z'),
        amount: inflow,
        type: 'INFLOW',
        sourceType: 'MANUAL',
        note: `Pemasukan ${slug}`,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        accountId: account.id,
        categoryId: category.id,
        branchId: branch.id,
        entryDate: new Date('2026-07-20T03:00:00.000Z'),
        amount: cash.inflowBefore,
        type: 'INFLOW',
        sourceType: 'MANUAL',
        note: `Pemasukan sebelum Agustus ${slug}`,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        accountId: account.id,
        categoryId: outflowCategory.id,
        branchId: branch.id,
        entryDate: new Date('2026-08-17T03:00:00.000Z'),
        amount: expense,
        type: 'OUTFLOW',
        sourceType: 'MANUAL',
        note: `Pengeluaran ${slug}`,
      },
    });

    // Email is the one thing that CANNOT collide (ADR-025 Decision 6).
    const owner = await prisma.user.create({
      data: {
        name: 'Owner',
        email: `owner-${slug}@test.local`,
        passwordHash: await bcrypt.hash(PASSWORD, 10),
        role: 'OWNER',
      },
    });

    // One KASIR with one point entry, so the employee-points routes have a row to leak.
    const kasir = await prisma.user.create({
      data: {
        name: 'Kasir',
        email: `kasir-${slug}@test.local`,
        passwordHash: 'x',
        role: 'KASIR',
        branchId: branch.id,
      },
    });
    await prisma.employeePointEntry.create({
      data: {
        userId: kasir.id,
        delta: 10,
        reason: 'Sama',
        givenByUserId: owner.id,
      },
    });

    // product-profit and top-products read `sale_items`, which a bare ledger
    // entry never touches. The sale is written through the scoped client, not
    // POST /sales: what is under test is the raw SQL in reports.service.ts, and
    // `hppAtSale` written here is the COGS expected, not one recomputed here.
    // Order as in sales.service.ts: entry, then sale, then the entry's sourceId.
    const saleTotal = (UNIT_PRICE * sale.qty).toFixed(2);
    const saleCogs = (Number(sale.hpp) * sale.qty).toFixed(2);
    const soldAt = new Date('2026-08-16T03:00:00.000Z');
    const saleEntry = await prisma.ledgerEntry.create({
      data: {
        accountId: account.id,
        categoryId: category.id,
        branchId: branch.id,
        entryDate: soldAt,
        amount: saleTotal,
        type: 'INFLOW',
        sourceType: 'SALE',
        sourceId: null,
        note: `Penjualan ${slug}`,
      },
    });
    const saleRow = await prisma.sale.create({
      data: {
        branchId: branch.id,
        accountId: account.id,
        userId: owner.id,
        ledgerEntryId: saleEntry.id,
        totalAmount: saleTotal,
        soldAt,
        items: {
          create: [
            {
              productId: product.id,
              quantity: String(sale.qty),
              unitPriceAtSale: String(UNIT_PRICE),
              hppAtSale: sale.hpp,
              lineTotal: saleTotal,
            },
          ],
        },
      },
    });
    await prisma.ledgerEntry.update({
      where: { id: saleEntry.id },
      data: { sourceId: saleRow.id },
    });

    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: owner.email, password: PASSWORD })
      .expect(200);

    return {
      tenantId: tenant.id,
      slug,
      prisma,
      cookies: res.get('Set-Cookie') ?? [],
      ownerId: owner.id,
      kasirId: kasir.id,
      branchId: branch.id,
      systemBranchId: systemBranch.id,
      accountId: account.id,
      categoryId: category.id,
      outflowCategoryId: outflowCategory.id,
      supplierId: supplier.id,
      rawMaterialId: rawMaterial.id,
      productId: product.id,
      ledgerEntryId: ledgerEntry.id,
      inflow,
      saleTotal,
      saleCogs,
      expense,
      ...cash,
    };
  }

  function readBody<T>(res: { body: unknown }): T {
    return res.body as T;
  }

  /** Ids in a list response, whether it is a bare array or `{ data: [...] }`. */
  function idsOf(res: { body: unknown }): string[] {
    const body = res.body as { data?: { id: string }[] } | { id: string }[];
    const rows = Array.isArray(body) ? body : (body.data ?? []);
    return rows.map((row) => row.id);
  }

  // --- the fixtures themselves prove the composite uniques -----------------

  it('let both tenants hold identically named rows', () => {
    // A global unique would have made the second `buildWorld` throw.
    expect(a.tenantId).not.toBe(b.tenantId);
    expect(a.branchId).not.toBe(b.branchId);
    expect(a.productId).not.toBe(b.productId);
  });

  it('keeps user email globally unique across tenants (ADR-025 Decision 6)', async () => {
    await expect(
      b.prisma.user.create({
        data: {
          name: 'Bentrok',
          email: `owner-${a.slug}@test.local`,
          passwordHash: 'x',
          role: 'ADMIN',
          branchId: b.branchId,
        },
      }),
    ).rejects.toThrow();
  });

  // --- list endpoints ------------------------------------------------------

  const LIST_ROUTES = [
    '/api/v1/accounts',
    '/api/v1/branches',
    '/api/v1/categories',
    '/api/v1/suppliers',
    '/api/v1/raw-materials',
    '/api/v1/products',
    '/api/v1/users',
    '/api/v1/ledger-entries',
    '/api/v1/sales',
    '/api/v1/supplier-purchases',
    '/api/v1/payables',
    '/api/v1/stock-movements',
    '/api/v1/devices',
    '/api/v1/leave-requests',
  ];

  describe('list endpoints never return the other tenant’s rows', () => {
    it.each(LIST_ROUTES)('%s', async (route) => {
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer()).get(route).set('Cookie', a.cookies),
        request(app.getHttpServer()).get(route).set('Cookie', b.cookies),
      ]);

      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);

      const idsA = idsOf(resA);
      const idsB = idsOf(resB);

      // Compared by ID, never by name — every fixture shares a name with its
      // twin, so a name-based assertion would pass on a leak.
      const overlap = idsA.filter((id) => idsB.includes(id));
      expect({ route, overlap }).toEqual({ route, overlap: [] });
    });

    it('/inventory/summary — keyed on rawMaterialId, not id', async () => {
      // Its own case because this response is `{ period, data: [...] }` with
      // `rawMaterialId` rather than `id`, and it takes a calendar month rather
      // than a date range.
      const route = '/api/v1/inventory/summary?period=2026-08';
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer()).get(route).set('Cookie', a.cookies),
        request(app.getHttpServer()).get(route).set('Cookie', b.cookies),
      ]);
      expect(resA.status).toBe(200);
      expect(resB.status).toBe(200);

      const pick = (res: { body: unknown }) =>
        readBody<{ data: { rawMaterialId: string }[] }>(res).data.map(
          (row) => row.rawMaterialId,
        );
      expect(pick(resA)).toEqual([a.rawMaterialId]);
      expect(pick(resB)).toEqual([b.rawMaterialId]);
    });

    it('/employee-points — leaderboard, history and grants stay in the tenant (ADR-027)', async () => {
      // Its own case: the leaderboard keys rows on `userId`, and history needs a `userId`.
      const leaderboard = async (w: TenantWorld) =>
        readBody<{ userId: string }[]>(
          await request(app.getHttpServer())
            .get('/api/v1/employee-points/leaderboard')
            .set('Cookie', w.cookies)
            .expect(200),
        ).map((row) => row.userId);
      expect(await leaderboard(a)).toEqual([a.kasirId]);
      expect(await leaderboard(b)).toEqual([b.kasirId]);

      const historyTotal = async (w: TenantWorld, userId: string) =>
        readBody<{ meta: { total: number } }>(
          await request(app.getHttpServer())
            .get(`/api/v1/employee-points?userId=${userId}`)
            .set('Cookie', w.cookies)
            .expect(200),
        ).meta.total;
      expect(await historyTotal(a, a.kasirId)).toBe(1);
      expect(await historyTotal(a, b.kasirId)).toBe(0);

      await request(app.getHttpServer())
        .post('/api/v1/employee-points')
        .set('Cookie', a.cookies)
        .send({ userId: b.kasirId, delta: 5, reason: 'x' })
        .expect(404);
    });

    it('returns each tenant its OWN rows, not an empty list', async () => {
      // Guards against the opposite failure: a filter so tight it returns
      // nothing would pass every disjointness check above.
      const res = await request(app.getHttpServer())
        .get('/api/v1/branches')
        .set('Cookie', a.cookies);
      expect(idsOf(res)).toEqual(
        expect.arrayContaining([a.branchId, a.systemBranchId]),
      );
      expect(idsOf(res)).not.toContain(b.branchId);
    });
  });

  // --- detail endpoints ----------------------------------------------------

  describe('detail endpoints answer 404 for the other tenant’s id', () => {
    /**
     * 404, never 403. A 403 would confirm the row exists — which is itself the
     * leak, one bit at a time: an operator of tenant A could walk ids and learn
     * exactly which of them belong to somebody. The extension produces this for
     * free by narrowing the `where`, so what is really being asserted is that
     * no endpoint hand-rolls a "not yours" branch on top of it.
     */
    it.each([
      ['accounts', () => b.accountId],
      ['branches', () => b.branchId],
      ['categories', () => b.categoryId],
      ['suppliers', () => b.supplierId],
      ['raw-materials', () => b.rawMaterialId],
      ['products', () => b.productId],
      ['users', () => b.ownerId],
      ['ledger-entries', () => b.ledgerEntryId],
    ])('GET /%s/:id', async (resource, idOf) => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/${resource}/${idOf()}`)
        .set('Cookie', a.cookies);
      expect({ resource, status: res.status }).toEqual({
        resource,
        status: 404,
      });
    });

    it('still returns 200 for the tenant’s own id', async () => {
      await request(app.getHttpServer())
        .get(`/api/v1/products/${a.productId}`)
        .set('Cookie', a.cookies)
        .expect(200);
    });
  });

  // --- writes that reference the other tenant ------------------------------

  describe('writes cannot reach across tenants', () => {
    it('rejects a ledger entry pointing at the other tenant’s account', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/ledger-entries')
        .set('Cookie', a.cookies)
        .send({
          accountId: b.accountId,
          categoryId: a.categoryId,
          branchId: a.branchId,
          entryDate: '2026-08-15',
          amount: '5000.00',
          type: 'OUTFLOW',
        });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });

    it('rejects a ledger entry pointing at the other tenant’s branch', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/ledger-entries')
        .set('Cookie', a.cookies)
        .send({
          accountId: a.accountId,
          categoryId: a.categoryId,
          branchId: b.branchId,
          entryDate: '2026-08-15',
          amount: '5000.00',
          type: 'OUTFLOW',
        });
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });

    it('refuses to update the other tenant’s row', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/suppliers/${b.supplierId}`)
        .set('Cookie', a.cookies)
        .send({ name: 'Diambil alih' });
      expect(res.status).toBe(404);

      // And the row is untouched, which is the assertion that matters — a 404
      // returned after a successful write would be the worst of both.
      const supplier = await b.prisma.supplier.findUniqueOrThrow({
        where: { id: b.supplierId },
      });
      expect(supplier.name).toBe('PT Pemasok Sama');
    });

    it('refuses to reset the other tenant’s OWNER password', async () => {
      // TASK-130. The reset endpoint is the one write in the tenant API that
      // hands somebody a working credential, so "the extension already scopes
      // it" is exactly the kind of claim that deserves an assertion.
      //
      // 404, not 403, for the same reason as every other detail endpoint here:
      // a 403 would confirm the id belongs to someone.
      const before = await b.prisma.user.findUniqueOrThrow({
        where: { id: b.ownerId },
      });

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${b.ownerId}/password`)
        .set('Cookie', a.cookies)
        .send({ newPassword: 'DiambilAlih123!' })
        .expect(404);

      // And nothing moved — a 404 returned after a successful write would be
      // the worst of both.
      const after = await b.prisma.user.findUniqueOrThrow({
        where: { id: b.ownerId },
      });
      expect(after.passwordHash).toBe(before.passwordHash);
      expect(after.tokenValidFrom).toEqual(before.tokenValidFrom);
    });

    it('refuses to delete the other tenant’s row', async () => {
      const res = await request(app.getHttpServer())
        .delete(`/api/v1/suppliers/${b.supplierId}`)
        .set('Cookie', a.cookies);
      expect(res.status).toBe(404);
      await expect(
        b.prisma.supplier.findUnique({ where: { id: b.supplierId } }),
      ).resolves.not.toBeNull();
    });

    it('stops a cross-tenant reference at the DATABASE, not just the service', async () => {
      // The composite FK layer (ADR-025 Decision 3b) on its own, with the
      // client extension deliberately bypassed. This is the guarantee that
      // survives a service-layer mistake.
      await expect(
        unscoped.ledgerEntry.create({
          data: {
            tenantId: a.tenantId,
            accountId: b.accountId,
            categoryId: a.categoryId,
            branchId: a.branchId,
            entryDate: new Date(),
            amount: '1.00',
            type: 'OUTFLOW',
          },
        }),
      ).rejects.toThrow();
    });
  });

  // --- reports: the raw-SQL layer the extension cannot see ------------------

  describe('reports (DEBT-064 — hand-written tenant_id predicates)', () => {
    const RANGE = 'startDate=2026-08-01&endDate=2026-08-31';

    it('profit-loss counts only the caller’s money', async () => {
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .get(`/api/v1/reports/profit-loss?${RANGE}`)
          .set('Cookie', a.cookies)
          .expect(200),
        request(app.getHttpServer())
          .get(`/api/v1/reports/profit-loss?${RANGE}`)
          .set('Cookie', b.cookies)
          .expect(200),
      ]);

      const totalA = readBody<{ otherIncome: string }>(resA).otherIncome;
      const totalB = readBody<{ otherIncome: string }>(resB).otherIncome;

      // The amounts differ per tenant precisely so a missing predicate shows up
      // as a wrong NUMBER rather than as an extra row nobody looks at: leaking
      // would make both sides 350000.00.
      expect(Number(totalA)).toBe(Number(a.inflow));
      expect(Number(totalB)).toBe(Number(b.inflow));
    });

    it('profit-loss opex by category lists only the caller’s categories and money', async () => {
      // Both tenants book their expense on a category with the SAME name, so a
      // leak shows up as a foreign id or a summed amount, not a new name.
      for (const world of [a, b]) {
        const res = await request(app.getHttpServer())
          .get(`/api/v1/reports/profit-loss?${RANGE}`)
          .set('Cookie', world.cookies)
          .expect(200);
        const rows = readBody<{
          operatingExpensesByCategory: { categoryId: string; amount: string }[];
        }>(res).operatingExpensesByCategory;

        expect(rows).toEqual([
          {
            categoryId: world.outflowCategoryId,
            categoryName: 'Pembelian Bahan Baku',
            amount: Number(world.expense).toFixed(2),
          },
        ]);
      }
    });

    it('daily-income counts only the caller’s money', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/reports/daily-income?${RANGE}`)
        .set('Cookie', a.cookies)
        .expect(200);

      const body = readBody<{ rows: { income: string }[]; total: string }>(res);
      const sum = body.rows.reduce(
        (total, day) => total + Number(day.income),
        0,
      );
      // Two INFLOWs in range: the manual income and the sale.
      const expected = Number(a.inflow) + Number(a.saleTotal);
      expect(sum).toBe(expected);
      expect(Number(body.total)).toBe(expected);
    });

    it('daily-income COGS and expenses count only the caller’s rows', async () => {
      // daily-income runs three scoped queries; the test above covers the
      // income one. COGS and operating expenses only surface per day, through
      // `cogs` and `netProfit` (income − COGS − expenses).
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .get(`/api/v1/reports/daily-income?${RANGE}`)
          .set('Cookie', a.cookies)
          .expect(200),
        request(app.getHttpServer())
          .get(`/api/v1/reports/daily-income?${RANGE}`)
          .set('Cookie', b.cookies)
          .expect(200),
      ]);

      type Row = { cogs: string; netProfit: string };
      const sum = (res: { body: unknown }, field: keyof Row) =>
        readBody<{ rows: Row[] }>(res).rows.reduce(
          (total, day) => total + Number(day[field]),
          0,
        );
      for (const [res, w] of [
        [resA, a],
        [resB, b],
      ] as const) {
        expect(sum(res, 'cogs')).toBe(Number(w.saleCogs));
        expect(sum(res, 'netProfit')).toBe(
          Number(w.inflow) +
            Number(w.saleTotal) -
            Number(w.saleCogs) -
            Number(w.expense),
        );
      }
    });

    it('cash-balance counts only the caller’s accounts', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/reports/cash-balance?asOfDate=2026-08-31')
        .set('Cookie', a.cookies)
        .expect(200);

      const body = readBody<{ accounts: { accountId: string }[] }>(res);
      const ids = body.accounts.map((account) => account.accountId);
      expect(ids).toContain(a.accountId);
      expect(ids).not.toContain(b.accountId);
    });

    it('cash-flow counts only the caller’s ledger, and another tenant’s account yields zeros', async () => {
      // Every figure is checked, because each comes from its own query: opening
      // (Kas Awal + movements before the range), categories, account name, days.
      const cashFlow = async (query: string) =>
        readBody<{
          accountName: string | null;
          openingBalance: string;
          totalInflow: string;
          totalOutflow: string;
          closingBalance: string;
          days: { inflow: string; outflow: string; closingBalance: string }[];
        }>(
          await request(app.getHttpServer())
            .get(`/api/v1/reports/cash-flow?${RANGE}${query}`)
            .set('Cookie', a.cookies)
            .expect(200),
        );
      const sumOf = (
        days: { inflow: string; outflow: string }[],
        key: 'inflow' | 'outflow',
      ) => days.reduce((total, day) => total + Number(day[key]), 0);
      const opening = Number(a.openingBalance) + Number(a.inflowBefore);
      const inflow = Number(a.inflow) + Number(a.saleTotal);
      const outflow = Number(a.expense);

      const own = await cashFlow('');
      expect(Number(own.openingBalance)).toBe(opening);
      expect(Number(own.totalInflow)).toBe(inflow);
      expect(Number(own.totalOutflow)).toBe(outflow);
      expect(sumOf(own.days, 'inflow')).toBe(inflow);
      expect(sumOf(own.days, 'outflow')).toBe(outflow);
      expect(Number(own.days.at(-1)?.closingBalance)).toBe(
        opening + inflow - outflow,
      );

      const ownAccount = await cashFlow(`&accountId=${a.accountId}`);
      expect(ownAccount.accountName).toBe('Kas Utama');
      expect(Number(ownAccount.openingBalance)).toBe(opening);

      const foreign = await cashFlow(`&accountId=${b.accountId}`);
      expect(foreign).toMatchObject({
        accountName: null,
        openingBalance: '0.00',
        totalInflow: '0.00',
        totalOutflow: '0.00',
        closingBalance: '0.00',
      });
      expect(
        foreign.days.every(
          (day) =>
            Number(day.inflow) === 0 &&
            Number(day.outflow) === 0 &&
            Number(day.closingBalance) === 0,
        ),
      ).toBe(true);
    });

    it('income-by-payment-method counts only the caller’s accounts', async () => {
      const res = await request(app.getHttpServer())
        .get(`/api/v1/reports/income-by-payment-method?${RANGE}`)
        .set('Cookie', a.cookies)
        .expect(200);

      const body = readBody<{
        rows: { accountId: string }[];
        total: string;
      }>(res);
      const ids = body.rows.map((row) => row.accountId);
      expect(ids).toContain(a.accountId);
      expect(ids).not.toContain(b.accountId);
      expect(Number(body.total)).toBe(Number(a.inflow) + Number(a.saleTotal));
    });

    it('product-profit counts only the caller’s sale lines', async () => {
      const [resA, resB] = await Promise.all([
        request(app.getHttpServer())
          .get(`/api/v1/reports/product-profit?${RANGE}`)
          .set('Cookie', a.cookies)
          .expect(200),
        request(app.getHttpServer())
          .get(`/api/v1/reports/product-profit?${RANGE}`)
          .set('Cookie', b.cookies)
          .expect(200),
      ]);

      type Row = { productId: string; revenue: string; cogs: string };
      const rowsA = readBody<{ rows: Row[] }>(resA).rows;
      const rowsB = readBody<{ rows: Row[] }>(resB).rows;

      // Both products share a name, so ids and amounts are compared.
      expect(rowsA.map((row) => row.productId)).toEqual([a.productId]);
      expect(rowsB.map((row) => row.productId)).toEqual([b.productId]);
      expect(Number(rowsA[0].revenue)).toBe(Number(a.saleTotal));
      expect(Number(rowsA[0].cogs)).toBe(Number(a.saleCogs));
      expect(Number(rowsB[0].revenue)).toBe(Number(b.saleTotal));
      expect(Number(rowsB[0].cogs)).toBe(Number(b.saleCogs));
    });

    it('top-products counts only the caller’s sale lines', async () => {
      // limit=10 exceeds the product count, so a leak shows as a second row
      // instead of being cut off by LIMIT.
      const res = await request(app.getHttpServer())
        .get(`/api/v1/reports/top-products?${RANGE}&rankBy=revenue&limit=10`)
        .set('Cookie', a.cookies)
        .expect(200);

      type Row = { productId: string; revenue: string; cogs: string };
      const rows = readBody<{ rows: Row[] }>(res).rows;
      expect(rows.map((row) => row.productId)).toEqual([a.productId]);
      expect(Number(rows[0].revenue)).toBe(Number(a.saleTotal));
      expect(Number(rows[0].cogs)).toBe(Number(a.saleCogs));
    });

    it('profit-loss reports the caller’s own sales revenue and COGS', async () => {
      // profitLoss() runs two scoped queries (ledger_entries and sale_items);
      // otherIncome above only covers the first, this covers both sale sides.
      const res = await request(app.getHttpServer())
        .get(`/api/v1/reports/profit-loss?${RANGE}`)
        .set('Cookie', a.cookies)
        .expect(200);

      const body = readBody<{ salesRevenue: string; cogs: string }>(res);
      expect(Number(body.salesRevenue)).toBe(Number(a.saleTotal));
      expect(Number(body.cogs)).toBe(Number(a.saleCogs));
    });

    /**
     * Guards the NEXT report. Every report query is raw SQL the tenant extension
     * cannot see, so a new route that forgets its predicate returns wrong
     * numbers, not an error. Routes come from `ReportsModule` metadata (as in
     * platform.e2e-spec.ts), so a new handler cannot slip past this list.
     * Keyed on controller path, method and route path, so a second handler on
     * a listed path (another method, another controller) is still new.
     */
    const COVERED_REPORT_ROUTES = [
      'reports GET profit-loss',
      'reports GET product-profit',
      'reports GET income-by-payment-method',
      'reports GET top-products',
      'reports GET daily-income',
      'reports GET cash-balance',
      'reports GET cash-flow',
    ];

    it('has a tenant assertion for every route on ReportsController', () => {
      const controllers =
        (Reflect.getMetadata('controllers', ReportsModule) as
          Type<object>[] | undefined) ?? [];
      expect(controllers.length).toBeGreaterThan(0);

      const routed: string[] = [];
      for (const controller of controllers) {
        const base = Reflect.getMetadata(PATH_METADATA, controller) as string;
        const proto = controller.prototype as Record<string, unknown>;
        for (const key of Object.getOwnPropertyNames(proto)) {
          const handler = proto[key];
          if (key === 'constructor' || typeof handler !== 'function') continue;
          const path = Reflect.getMetadata(PATH_METADATA, handler) as
            string | undefined;
          const code = Reflect.getMetadata(METHOD_METADATA, handler) as
            RequestMethod | undefined;
          // Any HTTP method: a POST report would be raw SQL too.
          if (path === undefined || code === undefined) continue;
          routed.push(`${base} ${RequestMethod[code]} ${path}`);
        }
      }

      // Red here means a new report route: write its two-tenant assertion in
      // this describe block (different numbers per tenant), THEN list it.
      const uncovered = routed.filter(
        (route) => !COVERED_REPORT_ROUTES.includes(route),
      );
      expect({ uncovered }).toEqual({ uncovered: [] });

      // A listed route that no longer exists is a dead assertion posing as coverage.
      const stale = COVERED_REPORT_ROUTES.filter(
        (route) => !routed.includes(route),
      );
      expect({ stale }).toEqual({ stale: [] });
    });
  });

  // --- suspension ----------------------------------------------------------

  it('suspending one tenant does not touch the other', async () => {
    await unscoped.tenant.update({
      where: { id: b.tenantId },
      data: { status: 'SUSPENDED' },
    });

    await request(app.getHttpServer())
      .get('/api/v1/branches')
      .set('Cookie', b.cookies)
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/branches')
      .set('Cookie', a.cookies)
      .expect(200);

    await unscoped.tenant.update({
      where: { id: b.tenantId },
      data: { status: 'ACTIVE' },
    });
  });
});
