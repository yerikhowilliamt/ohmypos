import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import {
  CashBalanceResponse,
  CashFlowResponseSchema,
  ProfitLossResponse,
} from '@ohmypos/api-contracts';
import { AppModule } from '../src/app.module';
import { PostgresTriggerExceptionFilter } from '../src/common/filters/postgres-trigger-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { tenantFixture } from './tenant-fixture';
import { listenOnLoopback } from './listen-on-loopback';
import { resetDatabase } from './reset-database';

/**
 * GET /reports/cash-flow. Cash flow is tenant-wide (no branch filter), so the
 * suite starts from an empty tenant and owns every figure below.
 *
 * Accounts: Cash (Kas Awal 1,000,000), Bank (Kas Awal 500,000).
 * Before March: Cash +200,000, Bank −100,000, and Cash −20,000 at 23:30 WIB on
 * 28 Feb (16:30 UTC)  → opening 1,580,000.
 * 1 Mar: Cash +10,000 at 03:00 WIB (20:00 UTC on 28 Feb), Cash +300,000 (sale),
 * Cash −300,000 (its void reversal).
 * The two entries around WIB midnight pin the opening cutoff: a cutoff at UTC
 * midnight would count the 03:00 WIB entry in both the opening and the period.
 * 2 Mar: nothing.
 * 3 Mar: Bank +400,000 at 05:00 WIB (22:00 UTC on 2 Mar), Bank −50,000 at 23:30 WIB.
 * 4 Mar 00:30 WIB: Cash +999,000 — outside the range.
 */
describe('Reports — cash flow (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const password = 'TestPassword123!';
  const owner = { email: 'cf-owner@test.local', cookies: [] as string[] };
  const admin = { email: 'cf-admin@test.local', cookies: [] as string[] };
  const kasir = { email: 'cf-kasir@test.local', cookies: [] as string[] };
  const MARCH = { startDate: '2026-03-01', endDate: '2026-03-03' };

  let cashId: string;
  let bankId: string;
  let penjualanId: string;
  let operasionalId: string;
  let sewaId: string;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new PostgresTriggerExceptionFilter());
    await listenOnLoopback(app);

    ({ prisma } = await tenantFixture(app));
    await resetDatabase(prisma);

    const branchId = (
      await prisma.branch.create({ data: { name: 'CF Branch' } })
    ).id;
    cashId = (
      await prisma.account.create({
        data: { name: 'CF Cash', type: 'CASH', openingBalance: '1000000' },
      })
    ).id;
    bankId = (
      await prisma.account.create({
        data: { name: 'CF Bank', type: 'BANK', openingBalance: '500000' },
      })
    ).id;
    const category = (name: string, type: 'INFLOW' | 'OUTFLOW') =>
      prisma.category.create({ data: { name, type } });
    penjualanId = (await category('Penjualan', 'INFLOW')).id;
    operasionalId = (await category('Operasional', 'OUTFLOW')).id;
    sewaId = (await category('Sewa', 'OUTFLOW')).id;

    const entry = (
      accountId: string,
      categoryId: string,
      wib: string,
      amount: string,
      type: 'INFLOW' | 'OUTFLOW',
      sourceType: 'MANUAL' | 'SALE' | 'SALE_VOID' = 'MANUAL',
    ) =>
      prisma.ledgerEntry.create({
        data: {
          accountId,
          categoryId,
          branchId,
          entryDate: new Date(`${wib}+07:00`),
          amount,
          type,
          sourceType,
        },
      });
    await entry(cashId, penjualanId, '2026-02-28T10:00:00', '200000', 'INFLOW');
    await entry(bankId, sewaId, '2026-02-27T10:00:00', '100000', 'OUTFLOW');
    await entry(
      cashId,
      operasionalId,
      '2026-02-28T23:30:00',
      '20000',
      'OUTFLOW',
    );
    await entry(cashId, penjualanId, '2026-03-01T03:00:00', '10000', 'INFLOW');
    await entry(
      cashId,
      penjualanId,
      '2026-03-01T09:00:00',
      '300000',
      'INFLOW',
      'SALE',
    );
    await entry(
      cashId,
      penjualanId,
      '2026-03-01T20:00:00',
      '300000',
      'OUTFLOW',
      'SALE_VOID',
    );
    await entry(bankId, penjualanId, '2026-03-03T05:00:00', '400000', 'INFLOW');
    await entry(
      bankId,
      operasionalId,
      '2026-03-03T23:30:00',
      '50000',
      'OUTFLOW',
    );
    await entry(cashId, penjualanId, '2026-03-04T00:30:00', '999000', 'INFLOW');

    const bcrypt = await import('bcrypt');
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.createMany({
      data: [
        { name: 'CF Owner', email: owner.email, passwordHash, role: 'OWNER' },
        { name: 'CF Admin', email: admin.email, passwordHash, role: 'ADMIN' },
        {
          name: 'CF Kasir',
          email: kasir.email,
          passwordHash,
          role: 'KASIR',
          branchId,
        },
      ],
    });
    for (const user of [owner, admin, kasir]) {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: user.email, password })
        .expect(200);
      user.cookies = res.get('Set-Cookie') ?? [];
    }
  });

  afterAll(async () => {
    await resetDatabase(prisma);
    await app.close();
  });

  function getReport(
    path: string,
    query: Record<string, string>,
    cookies: string[] = owner.cookies,
  ) {
    return request(app.getHttpServer())
      .get(`/api/v1/reports/${path}`)
      .set('Cookie', cookies)
      .query(query);
  }

  const cashFlow = async (query: Record<string, string>) =>
    CashFlowResponseSchema.parse(
      (await getReport('cash-flow', query).expect(200)).body,
    );

  it.each([
    ['KASIR', kasir],
    ['ADMIN', admin],
  ])('rejects %s with 403', async (_role, user) => {
    await getReport('cash-flow', MARCH, user.cookies).expect(403);
  });

  it('closing equals opening plus net, and the last day carries the same balance', async () => {
    const body = await cashFlow(MARCH);
    expect(body).toMatchObject({
      accountId: null,
      accountName: null,
      openingBalance: '1580000.00',
      totalInflow: '710000.00',
      totalOutflow: '350000.00',
      netCashFlow: '360000.00',
      closingBalance: '1940000.00',
    });
    expect(body.period).toMatchObject({
      ...MARCH,
      dayCount: 3,
      branchId: null,
    });
    expect(body.days.at(-1)?.closingBalance).toBe(body.closingBalance);
  });

  it('fills days with no movement and uses WIB day boundaries', async () => {
    const body = await cashFlow(MARCH);
    expect(
      body.days.map((d) => [d.date, d.inflow, d.outflow, d.closingBalance]),
    ).toEqual([
      ['2026-03-01', '310000.00', '300000.00', '1590000.00'],
      ['2026-03-02', '0.00', '0.00', '1590000.00'],
      // 05:00 WIB on the 3rd is the 2nd in UTC but belongs to the 3rd; 23:30 WIB
      // on the 3rd is in; 00:30 WIB on the 4th (17:30 UTC on the 3rd) is not.
      ['2026-03-03', '400000.00', '50000.00', '1940000.00'],
    ]);
  });

  it('a voided sale shows its inflow and its reversal; categories sum to the totals', async () => {
    const body = await cashFlow(MARCH);
    expect(body.inflowByCategory).toEqual([
      {
        categoryId: penjualanId,
        categoryName: 'Penjualan',
        amount: '710000.00',
      },
    ]);
    expect(body.outflowByCategory).toEqual([
      {
        categoryId: penjualanId,
        categoryName: 'Penjualan',
        amount: '300000.00',
      },
      {
        categoryId: operasionalId,
        categoryName: 'Operasional',
        amount: '50000.00',
      },
    ]);
  });

  it('agrees with cash-balance and the profit-loss cash view', async () => {
    const body = await cashFlow(MARCH);
    const balanceOn = async (asOfDate: string) =>
      (
        (await getReport('cash-balance', { asOfDate }).expect(200))
          .body as CashBalanceResponse
      ).totalBalance;
    expect(await balanceOn('2026-03-01')).toBe(body.openingBalance);
    expect(await balanceOn('2026-03-04')).toBe(body.closingBalance);

    const pl = (await getReport('profit-loss', MARCH).expect(200))
      .body as ProfitLossResponse;
    expect(pl.cash.totalInflow).toBe(body.totalInflow);
    expect(pl.cash.totalOutflow).toBe(body.totalOutflow);
  });

  it('accountId narrows the opening balance and the movements', async () => {
    const cash = await cashFlow({ ...MARCH, accountId: cashId });
    expect(cash).toMatchObject({
      accountId: cashId,
      accountName: 'CF Cash',
      openingBalance: '1180000.00',
      totalInflow: '310000.00',
      totalOutflow: '300000.00',
      closingBalance: '1190000.00',
    });

    const bank = await cashFlow({ ...MARCH, accountId: bankId });
    expect(bank).toMatchObject({
      openingBalance: '400000.00',
      totalInflow: '400000.00',
      totalOutflow: '50000.00',
      closingBalance: '750000.00',
    });
    expect(bank.days.map((d) => d.closingBalance)).toEqual([
      '400000.00',
      '400000.00',
      '750000.00',
    ]);
  });

  it('an unknown accountId yields zeros, not another account', async () => {
    const body = await cashFlow({
      ...MARCH,
      accountId: '00000000-0000-4000-8000-000000000000',
    });
    expect(body).toMatchObject({
      accountName: null,
      openingBalance: '0.00',
      totalInflow: '0.00',
      totalOutflow: '0.00',
      closingBalance: '0.00',
      inflowByCategory: [],
      outflowByCategory: [],
    });
  });

  it('ignores a branchId and rejects a range over the limit', async () => {
    const withBranch = await cashFlow({
      ...MARCH,
      branchId: '00000000-0000-4000-8000-000000000000',
    });
    expect(withBranch.totalInflow).toBe('710000.00');

    await getReport('cash-flow', {
      startDate: '2025-01-01',
      endDate: '2026-03-01',
    }).expect(400);
    await getReport('cash-flow', {
      startDate: '2026-03-03',
      endDate: '2026-03-01',
    }).expect(400);
  });
});
