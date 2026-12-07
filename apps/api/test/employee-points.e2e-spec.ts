import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import type {
  EmployeePointEntryResponse,
  EmployeePointHistoryResponse,
  EmployeePointLeaderboardRow,
} from '@ohmypos/api-contracts';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PostgresTriggerExceptionFilter } from '../src/common/filters/postgres-trigger-exception.filter';
import { PrismaService } from '../src/common/prisma/prisma.service';
import { UnscopedPrismaService } from '../src/common/prisma/prisma.service';
import { tenantFixture } from './tenant-fixture';
import { listenOnLoopback } from './listen-on-loopback';

/** Employee points (ADR-027): OWNER-only, append-only, balance may go negative. */
describe('Employee Points (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let unscoped: UnscopedPrismaService;
  let tenantId: string;

  const password = 'TestPass123!';
  const EMAIL = {
    owner: 'points-owner@test.local',
    admin: 'points-admin@test.local',
    kasirA: 'points-kasir-a@test.local',
    kasirB: 'points-kasir-b@test.local',
    kasirC: 'points-kasir-c@test.local',
    kasirD: 'points-kasir-d@test.local',
    inactive: 'points-kasir-inactive@test.local',
    foreign: 'points-kasir-foreign@test.local',
  };
  const FOREIGN_SLUG = 'points-foreign';
  const ids: Record<keyof typeof EMAIL, string> = {
    owner: '',
    admin: '',
    kasirA: '',
    kasirB: '',
    kasirC: '',
    kasirD: '',
    inactive: '',
    foreign: '',
  };
  const cookies: Record<'owner' | 'admin' | 'kasir', string[]> = {
    owner: [],
    admin: [],
    kasir: [],
  };
  let branchId = '';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new PostgresTriggerExceptionFilter());
    await listenOnLoopback(app);

    ({ prisma, unscoped, tenantId } = await tenantFixture(app));
    await cleanup();

    const bcrypt = await import('bcrypt');
    const passwordHash = await bcrypt.hash(password, 10);

    branchId = (await prisma.branch.create({ data: { name: 'Points Branch' } }))
      .id;
    const user = (
      name: string,
      email: string,
      role: 'OWNER' | 'ADMIN' | 'KASIR',
      isActive = true,
    ) =>
      prisma.user.create({
        data: {
          name,
          email,
          passwordHash,
          role,
          isActive,
          branchId: role === 'KASIR' ? branchId : null,
        },
      });
    ids.owner = (await user('Points Owner', EMAIL.owner, 'OWNER')).id;
    ids.admin = (await user('Points Admin', EMAIL.admin, 'ADMIN')).id;
    ids.kasirA = (await user('Andi Kasir', EMAIL.kasirA, 'KASIR')).id;
    ids.kasirB = (await user('Budi Kasir', EMAIL.kasirB, 'KASIR')).id;
    ids.kasirC = (await user('Caca Kasir', EMAIL.kasirC, 'KASIR')).id;
    ids.kasirD = (await user('Dodi Kasir', EMAIL.kasirD, 'KASIR')).id;
    ids.inactive = (
      await user('Cici Nonaktif', EMAIL.inactive, 'KASIR', false)
    ).id;

    // A KASIR in another tenant: must never be reachable from this one.
    const foreignTenant = await unscoped.tenant.create({
      data: { name: 'Points Foreign', slug: FOREIGN_SLUG },
    });
    const foreignBranch = await unscoped.branch.create({
      data: { name: 'Foreign Branch', tenantId: foreignTenant.id },
    });
    ids.foreign = (
      await unscoped.user.create({
        data: {
          name: 'Foreign Kasir',
          email: EMAIL.foreign,
          passwordHash,
          role: 'KASIR',
          branchId: foreignBranch.id,
          tenantId: foreignTenant.id,
        },
      })
    ).id;

    cookies.owner = await login(EMAIL.owner);
    cookies.admin = await login(EMAIL.admin);
    cookies.kasir = await login(EMAIL.kasirA);
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  async function login(email: string): Promise<string[]> {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password })
      .expect(200);
    return res.get('Set-Cookie') ?? [];
  }

  async function cleanup() {
    const emails = Object.values(EMAIL);
    await unscoped.employeePointEntry.deleteMany({
      where: { user: { email: { in: emails } } },
    });
    await unscoped.attendanceRecord.deleteMany({
      where: { user: { email: { in: emails } } },
    });
    await unscoped.user.deleteMany({ where: { email: { in: emails } } });
    await unscoped.branch.deleteMany({
      where: { name: { in: ['Points Branch', 'Foreign Branch'] } },
    });
    await unscoped.tenant.deleteMany({ where: { slug: FOREIGN_SLUG } });
  }

  const give = (
    as: string[],
    body: { userId: string; delta: unknown; reason: unknown },
  ) =>
    request(app.getHttpServer())
      .post('/api/v1/employee-points')
      .set('Cookie', as)
      .send(body);

  const leaderboard = async () =>
    (
      await request(app.getHttpServer())
        .get('/api/v1/employee-points/leaderboard')
        .set('Cookie', cookies.owner)
        .expect(200)
    ).body as EmployeePointLeaderboardRow[];

  const balanceOf = async (userId: string) =>
    (await leaderboard()).find((r) => r.userId === userId)?.balance;

  it('rejects KASIR and ADMIN with 403 on every endpoint', async () => {
    for (const as of [cookies.kasir, cookies.admin]) {
      await give(as, {
        userId: ids.kasirA,
        delta: 5,
        reason: 'x',
      }).expect(403);
      await request(app.getHttpServer())
        .get('/api/v1/employee-points/leaderboard')
        .set('Cookie', as)
        .expect(403);
      await request(app.getHttpServer())
        .get(`/api/v1/employee-points?userId=${ids.kasirA}`)
        .set('Cookie', as)
        .expect(403);
    }
    expect(await prisma.employeePointEntry.count()).toBe(0);
  });

  it('only a same-tenant active KASIR can receive points', async () => {
    for (const userId of [ids.admin, ids.owner, ids.inactive]) {
      await give(cookies.owner, { userId, delta: 5, reason: 'x' }).expect(400);
    }
    await give(cookies.owner, {
      userId: ids.foreign,
      delta: 5,
      reason: 'x',
    }).expect(404);
    expect(await unscoped.employeePointEntry.count()).toBe(0);
  });

  it('rejects invalid delta and empty reason', async () => {
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: 5,
      reason: 'a'.repeat(201),
    }).expect(400);
    for (const delta of [0, 1.5, 1001, -1001, '10']) {
      await give(cookies.owner, {
        userId: ids.kasirA,
        delta,
        reason: 'x',
      }).expect(400);
    }
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: 5,
      reason: '   ',
    }).expect(400);
    await request(app.getHttpServer())
      .post('/api/v1/employee-points')
      .set('Cookie', cookies.owner)
      .send({ userId: ids.kasirA, delta: 5 })
      .expect(400);
    expect(await prisma.employeePointEntry.count()).toBe(0);
  });

  it('balance can go negative, and equals the sum of entries after a correction', async () => {
    const res = await give(cookies.owner, {
      userId: ids.kasirA,
      delta: -10,
      reason: 'Komplain pelanggan',
    }).expect(201);
    const entry = res.body as EmployeePointEntryResponse;
    expect(entry).toMatchObject({
      userId: ids.kasirA,
      delta: -10,
      reason: 'Komplain pelanggan',
      givenBy: { id: ids.owner, name: 'Points Owner' },
    });
    expect(await balanceOf(ids.kasirA)).toBe(-10);

    // No edit path: a correction is an opposite entry.
    await request(app.getHttpServer())
      .delete(`/api/v1/employee-points/${entry.id}`)
      .set('Cookie', cookies.owner)
      .expect(404);
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: 10,
      reason: 'Koreksi: salah input',
    }).expect(201);
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: 1000,
      reason: 'Kasir terbaik bulan ini',
    }).expect(201);
    expect(await balanceOf(ids.kasirA)).toBe(1000);

    const history = (
      await request(app.getHttpServer())
        .get(`/api/v1/employee-points?userId=${ids.kasirA}`)
        .set('Cookie', cookies.owner)
        .expect(200)
    ).body as EmployeePointHistoryResponse;
    expect(history.meta.total).toBe(3);
    expect(history.data.map((e) => e.delta)).toEqual([1000, 10, -10]);

    // -1000 is the lower bound, accepted; offset so the balance stays 1000.
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: -1000,
      reason: 'Batas bawah',
    }).expect(201);
    await give(cookies.owner, {
      userId: ids.kasirA,
      delta: 1000,
      reason: 'Koreksi batas bawah',
    }).expect(201);
    expect(await balanceOf(ids.kasirA)).toBe(1000);
  });

  it('takes the giver from the session, ignoring givenByUserId and tenantId in the body; no PATCH or PUT', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/employee-points')
      .set('Cookie', cookies.owner)
      .send({
        userId: ids.kasirB,
        delta: 1000,
        reason: 'Penjualan terbaik',
        givenByUserId: ids.kasirA,
        tenantId: 'another-tenant',
      })
      .expect(201);
    const entry = res.body as EmployeePointEntryResponse;
    expect(entry.givenBy.id).toBe(ids.owner);
    const stored = await unscoped.employeePointEntry.findUniqueOrThrow({
      where: { id: entry.id },
    });
    expect(stored).toMatchObject({ tenantId, givenByUserId: ids.owner });

    for (const method of ['patch', 'put'] as const) {
      await request(app.getHttpServer())
        [method](`/api/v1/employee-points/${entry.id}`)
        .set('Cookie', cookies.owner)
        .send({ delta: 1 })
        .expect(404);
    }
    // Budi now outranks Andi (1001 vs 1000) although his name sorts after.
    await give(cookies.owner, {
      userId: ids.kasirB,
      delta: 1,
      reason: 'Bonus kecil',
    }).expect(201);
  });

  it('leaderboard ranks active KASIR only, includes zero-point KASIR, and is tenant-scoped', async () => {
    // A 200-character reason is the upper bound, accepted.
    await give(cookies.owner, {
      userId: ids.kasirC,
      delta: -5,
      reason: 'a'.repeat(200),
    }).expect(201);

    // Name order is Andi, Budi, Caca, Dodi; balance order must win,
    // and a negative balance ranks below zero.
    const rows = await leaderboard();
    expect(rows.map((r) => [r.userId, r.balance])).toEqual([
      [ids.kasirB, 1001],
      [ids.kasirA, 1000],
      [ids.kasirD, 0],
      [ids.kasirC, -5],
    ]);
    expect(rows[2]).toEqual({
      userId: ids.kasirD,
      name: 'Dodi Kasir',
      branchName: 'Points Branch',
      balance: 0,
    });
  });

  it('a deactivated KASIR leaves the ranking, keeps a readable history, and returns with the same balance', async () => {
    await prisma.user.update({
      where: { id: ids.kasirB },
      data: { isActive: false },
    });
    expect((await leaderboard()).map((r) => r.userId)).not.toContain(
      ids.kasirB,
    );
    const history = (
      await request(app.getHttpServer())
        .get(`/api/v1/employee-points?userId=${ids.kasirB}`)
        .set('Cookie', cookies.owner)
        .expect(200)
    ).body as EmployeePointHistoryResponse;
    expect(history.data.map((e) => e.delta)).toEqual([1, 1000]);

    await prisma.user.update({
      where: { id: ids.kasirB },
      data: { isActive: true },
    });
    expect(await balanceOf(ids.kasirB)).toBe(1001);
  });

  it('the database refuses an out-of-range delta, and a receiver or giver from another tenant', async () => {
    for (const delta of [0, 1001, -1001]) {
      await expect(
        prisma.employeePointEntry.create({
          data: {
            userId: ids.kasirB,
            delta,
            reason: 'x',
            givenByUserId: ids.owner,
          },
        }),
      ).rejects.toThrow(/employee_point_entries_delta_check/);
    }
    await expect(
      unscoped.employeePointEntry.create({
        data: {
          tenantId,
          userId: ids.kasirB,
          delta: 5,
          reason: 'x',
          givenByUserId: ids.foreign,
        },
      }),
    ).rejects.toThrow(/employee_point_entries_given_by_user_id_tenant_id_fkey/);
    await expect(
      unscoped.employeePointEntry.create({
        data: {
          tenantId,
          userId: ids.foreign,
          delta: 5,
          reason: 'x',
          givenByUserId: ids.owner,
        },
      }),
    ).rejects.toThrow(/employee_point_entries_user_id_tenant_id_fkey/);
  });
});
