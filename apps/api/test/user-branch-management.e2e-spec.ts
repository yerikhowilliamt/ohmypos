import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { PostgresTriggerExceptionFilter } from '../src/common/filters/postgres-trigger-exception.filter';
import {
  PrismaService,
  UnscopedPrismaService,
} from '../src/common/prisma/prisma.service';
import { LastActiveOwnerException } from '../src/modules/auth/auth.exceptions';
import { assertAnotherActiveOwner } from '../src/modules/users/last-active-owner';
import { runWithTenant } from '../src/common/prisma/tenant-context';
import { tenantBoundExtension } from '../src/common/prisma/tenant.extension';
import { tenantFixture } from './tenant-fixture';
import { listenOnLoopback } from './listen-on-loopback';

/** `PATCH /users/:id` validates the merged role/branch state, not only the fields sent. */
describe('User & branch management — role/branch reassignment (e2e)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let unscoped: UnscopedPrismaService;

  let branchA: string;
  let branchB: string;

  const password = 'TestPass123!';
  const owner = { email: 'ubm-owner@test.local', cookies: [] as string[] };
  const OTHER_TENANT_SLUG = 'ubm-other-tenant';
  const OTHER_TENANT_OWNER_EMAIL = 'ubm-other-owner@test.local';
  const EDGE_TENANT_PREFIX = 'ubm-edge-';

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser());
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new PostgresTriggerExceptionFilter());
    await listenOnLoopback(app);

    ({ prisma, unscoped } = await tenantFixture(app));
    await cleanup();

    const [a, b] = await Promise.all([
      prisma.branch.create({ data: { name: 'UBM Branch A' } }),
      prisma.branch.create({ data: { name: 'UBM Branch B' } }),
    ]);
    branchA = a.id;
    branchB = b.id;

    const bcrypt = await import('bcrypt');
    const passwordHash = await bcrypt.hash(password, 10);
    await prisma.user.create({
      data: { name: 'Owner', email: owner.email, passwordHash, role: 'OWNER' },
    });

    owner.cookies = await login(owner.email);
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
    await prisma.user.deleteMany({
      where: {
        email: {
          in: [
            owner.email,
            'ubm-kasir@test.local',
            'ubm-admin@test.local',
            'ubm-reset-target@test.local',
            'ubm-owner2@test.local',
          ],
        },
      },
    });
    await prisma.branch.deleteMany({
      where: { name: { in: ['UBM Branch A', 'UBM Branch B'] } },
    });
    await unscoped.user.deleteMany({
      where: { email: OTHER_TENANT_OWNER_EMAIL },
    });
    await unscoped.tenant.deleteMany({ where: { slug: OTHER_TENANT_SLUG } });
    await unscoped.user.deleteMany({
      where: { tenant: { slug: { startsWith: EDGE_TENANT_PREFIX } } },
    });
    await unscoped.tenant.deleteMany({
      where: { slug: { startsWith: EDGE_TENANT_PREFIX } },
    });
  }

  describe('reassigning a KASIR between branches', () => {
    let kasirId: string;

    beforeAll(async () => {
      const bcrypt = await import('bcrypt');
      const created = await prisma.user.create({
        data: {
          name: 'UBM Kasir',
          email: 'ubm-kasir@test.local',
          passwordHash: await bcrypt.hash(password, 10),
          role: 'KASIR',
          branchId: branchA,
        },
      });
      kasirId = created.id;
    });

    it('lets an OWNER move a KASIR to a different branch by sending only branchId', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/users/${kasirId}`)
        .set('Cookie', owner.cookies)
        .send({ branchId: branchB })
        .expect(200);

      expect((res.body as { branchId: string }).branchId).toBe(branchB);
    });

    it('rejects un-assigning a KASIR from every branch (branchId: null) without changing role', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${kasirId}`)
        .set('Cookie', owner.cookies)
        .send({ branchId: null })
        .expect(400);

      const stillAssigned = await prisma.user.findUnique({
        where: { id: kasirId },
      });
      expect(stillAssigned?.branchId).not.toBeNull();
    });

    it('rejects promoting a KASIR to ADMIN without clearing branchId in the same request', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${kasirId}`)
        .set('Cookie', owner.cookies)
        .send({ role: 'ADMIN' })
        .expect(400);

      const stillKasir = await prisma.user.findUnique({
        where: { id: kasirId },
      });
      expect(stillKasir?.role).toBe('KASIR');
    });

    it('allows promoting a KASIR to ADMIN when branchId is cleared in the same request', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/users/${kasirId}`)
        .set('Cookie', owner.cookies)
        .send({ role: 'ADMIN', branchId: null })
        .expect(200);

      const body = res.body as { role: string; branchId: string | null };
      expect(body.role).toBe('ADMIN');
      expect(body.branchId).toBeNull();
    });

    it('rejects assigning a branch back to that now-ADMIN user without demoting them', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${kasirId}`)
        .set('Cookie', owner.cookies)
        .send({ branchId: branchA })
        .expect(400);
    });
  });

  describe('demoting an ADMIN to KASIR', () => {
    let adminId: string;

    beforeAll(async () => {
      const bcrypt = await import('bcrypt');
      const created = await prisma.user.create({
        data: {
          name: 'UBM Admin',
          email: 'ubm-admin@test.local',
          passwordHash: await bcrypt.hash(password, 10),
          role: 'ADMIN',
        },
      });
      adminId = created.id;
    });

    it('rejects demoting to KASIR without assigning a branch in the same request', async () => {
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${adminId}`)
        .set('Cookie', owner.cookies)
        .send({ role: 'KASIR' })
        .expect(400);
    });

    it('allows demoting to KASIR when a branch is assigned in the same request', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/users/${adminId}`)
        .set('Cookie', owner.cookies)
        .send({ role: 'KASIR', branchId: branchA })
        .expect(200);

      const body = res.body as { role: string; branchId: string | null };
      expect(body.role).toBe('KASIR');
      expect(body.branchId).toBe(branchA);
    });
  });

  /**
   * TASK-130 — the behavioural half of `PATCH /users/:id/password`. Who is
   * ALLOWED to call it is asserted in `auth-rbac.e2e-spec.ts`; what it does to
   * the target lives here, because proving it needs two `POST /auth/login`
   * calls and that suite already sits exactly on the route's 10/60s throttle.
   */
  describe('resetting a staff password (TASK-130)', () => {
    const staff = {
      email: 'ubm-reset-target@test.local',
      password: 'ResetTarget123!',
    };
    const NEW_PASSWORD = 'ResetTargetBaru456!';

    it('kills the staff member’s running session and makes the new password work', async () => {
      const created = await request(app.getHttpServer())
        .post('/api/v1/users')
        .set('Cookie', owner.cookies)
        .send({
          name: 'Reset Target',
          email: staff.email,
          password: staff.password,
          role: 'KASIR',
          branchId: branchA,
        })
        .expect(201);
      const staffId = (created.body as { id: string }).id;

      const session = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: staff.email, password: staff.password })
        .expect(200);
      const staffCookies = session.get('Set-Cookie') ?? [];

      // The session is genuinely alive first, so the 401 further down means
      // something rather than being the default answer.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', staffCookies)
        .expect(200);

      // JWT `iat` has one-second resolution, so revocation by `tokenValidFrom`
      // is precise to the second — a token minted in the same second as the
      // reset legitimately survives it. Crossing the boundary is what makes the
      // assertion below deterministic instead of timing-dependent.
      await new Promise((resolve) => setTimeout(resolve, 1100));

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${staffId}/password`)
        .set('Cookie', owner.cookies)
        .send({ newPassword: NEW_PASSWORD })
        .expect(200);

      // A cashier thrown out mid-shift is exactly what the dialog warns about —
      // this is the behaviour that warning describes.
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Cookie', staffCookies)
        .expect(401);

      // Read before the login below, which stores a fresh `refreshTokenHash`
      // and would make this assertion depend on statement order rather than on
      // behaviour. The old credential must also be gone, not merely joined by
      // a second working one.
      const row = await prisma.user.findUniqueOrThrow({
        where: { id: staffId },
      });
      expect(row.refreshTokenHash).toBeNull();
      const bcrypt = await import('bcrypt');
      await expect(
        bcrypt.compare(staff.password, row.passwordHash),
      ).resolves.toBe(false);

      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email: staff.email, password: NEW_PASSWORD })
        .expect(200);
    });
  });

  describe('branch existence check', () => {
    it('404s when reassigning a user to a branch that does not exist', async () => {
      const bcrypt = await import('bcrypt');
      const created = await prisma.user.create({
        data: {
          name: 'Temp Kasir',
          email: 'ubm-temp-kasir@test.local',
          passwordHash: await bcrypt.hash(password, 10),
          role: 'KASIR',
          branchId: branchA,
        },
      });

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${created.id}`)
        .set('Cookie', owner.cookies)
        .send({ branchId: '00000000-0000-4000-8000-00000000dead' })
        .expect(404);

      await prisma.user.delete({ where: { id: created.id } });
    });
  });

  // Review follow-up (BSA-TASK-149-03/04, DEBT-082). Each case gets its own
  // tenant, so the e2e tenant's OWNER count below is untouched.
  describe('the last active OWNER — edge cases', () => {
    let edgeSeq = 0;

    async function edgeTenant() {
      edgeSeq += 1;
      const tenant = await unscoped.tenant.create({
        data: {
          name: `UBM Edge ${edgeSeq}`,
          slug: `${EDGE_TENANT_PREFIX}${edgeSeq}`,
        },
      });
      const scoped = unscoped.$extends(
        tenantBoundExtension(tenant.id),
      ) as unknown as PrismaService;
      return { tenantId: tenant.id, scoped };
    }

    async function edgeOwner(
      tenantId: string,
      tag: string,
      isActive = true,
    ): Promise<{ id: string; email: string }> {
      const bcrypt = await import('bcrypt');
      return unscoped.user.create({
        data: {
          tenantId,
          name: `Edge ${tag}`,
          email: `ubm-edge-${edgeSeq}-${tag}@test.local`,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'OWNER',
          isActive,
        },
        select: { id: true, email: true },
      });
    }

    it('with a second active OWNER, an OWNER may demote themselves, and the one left is then protected', async () => {
      const { tenantId, scoped } = await edgeTenant();
      const a = await edgeOwner(tenantId, 'a');
      const b = await edgeOwner(tenantId, 'b');

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${a.id}`)
        .set('Cookie', await login(a.email))
        .send({ role: 'ADMIN' })
        .expect(200);

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${b.id}`)
        .set('Cookie', await login(b.email))
        .send({ role: 'ADMIN' })
        .expect(400);
      const left = await scoped.user.findUniqueOrThrow({ where: { id: b.id } });
      expect(left.role).toBe('OWNER');
    });

    it('the only active OWNER may still demote or deactivate an inactive OWNER', async () => {
      const { tenantId, scoped } = await edgeTenant();
      const a = await edgeOwner(tenantId, 'a');
      const b = await edgeOwner(tenantId, 'b', false);
      const c = await edgeOwner(tenantId, 'c', false);
      const cookies = await login(a.email);

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${b.id}`)
        .set('Cookie', cookies)
        .send({ role: 'ADMIN' })
        .expect(200);
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${c.id}/deactivate`)
        .set('Cookie', cookies)
        .expect(200);
      expect(
        (await scoped.user.findUniqueOrThrow({ where: { id: b.id } })).role,
      ).toBe('ADMIN');
    });

    it('a duplicate email on PATCH /users/:id still answers 409 from inside the transaction, and applies nothing', async () => {
      const { tenantId, scoped } = await edgeTenant();
      const a = await edgeOwner(tenantId, 'a');
      const b = await edgeOwner(tenantId, 'b');

      await request(app.getHttpServer())
        .patch(`/api/v1/users/${a.id}`)
        .set('Cookie', await login(a.email))
        .send({ role: 'ADMIN', email: b.email })
        .expect(409);
      const after = await scoped.user.findUniqueOrThrow({
        where: { id: a.id },
      });
      expect(after.role).toBe('OWNER');
      expect(after.email).toBe(a.email);
    });

    it("a second removal waits on the first one's lock, then is refused (DEBT-082)", async () => {
      const { tenantId, scoped } = await edgeTenant();
      const a = await edgeOwner(tenantId, 'a');
      const b = await edgeOwner(tenantId, 'b');

      let release!: () => void;
      const held = new Promise<void>((r) => (release = r));
      let firstHoldsLock!: () => void;
      const locked = new Promise<void>((r) => (firstHoldsLock = r));

      const removeOwner = (id: string, hold?: Promise<void>) =>
        runWithTenant(tenantId, () =>
          unscoped.$transaction(
            async (tx) => {
              await assertAnotherActiveOwner(tx);
              await tx.user.update({
                where: { id },
                data: { isActive: false },
              });
              if (hold) {
                firstHoldsLock();
                await hold;
              }
            },
            { timeout: 20000 },
          ),
        );

      const first = removeOwner(a.id, held);
      await locked;
      let secondSettled = false;
      const second = removeOwner(b.id).finally(() => (secondSettled = true));
      second.catch(() => undefined);

      try {
        // Barrier: the second transaction is observed waiting on a row lock.
        let waiting = false;
        for (let i = 0; i < 100 && !waiting; i++) {
          const [{ n }] = await unscoped.$queryRaw<{ n: bigint }[]>`
            SELECT count(*) AS n FROM pg_locks l
            JOIN pg_stat_activity a ON a.pid = l.pid
            WHERE NOT l.granted AND a.datname = current_database()`;
          waiting = n > 0n;
          if (!waiting) await new Promise((r) => setTimeout(r, 50));
        }
        expect(waiting).toBe(true);
        expect(secondSettled).toBe(false);
      } finally {
        release();
        await first;
      }
      await expect(second).rejects.toBeInstanceOf(LastActiveOwnerException);
      expect(
        await scoped.user.count({ where: { role: 'OWNER', isActive: true } }),
      ).toBe(1);
    });
  });

  // Last: the final case deactivates `owner`, which ends its session.
  describe('the last active OWNER (AU-4)', () => {
    const LAST_OWNER_MESSAGE =
      'Anda satu-satunya Owner yang masih aktif, jadi akun ini tidak bisa dinonaktifkan atau diturunkan perannya. Angkat Owner lain terlebih dahulu.';
    let ownerId: string;

    beforeAll(async () => {
      ownerId = (
        await prisma.user.findUniqueOrThrow({ where: { email: owner.email } })
      ).id;

      // An active OWNER of another tenant must not count as "another owner".
      const bcrypt = await import('bcrypt');
      const otherTenant = await unscoped.tenant.create({
        data: { name: 'UBM Other Tenant', slug: OTHER_TENANT_SLUG },
      });
      await unscoped.user.create({
        data: {
          tenantId: otherTenant.id,
          name: 'Other Tenant Owner',
          email: OTHER_TENANT_OWNER_EMAIL,
          passwordHash: await bcrypt.hash(password, 10),
          role: 'OWNER',
        },
      });
    });

    it('starts as the only active OWNER of this tenant, with another tenant holding one too (precondition)', async () => {
      expect(
        await prisma.user.count({ where: { role: 'OWNER', isActive: true } }),
      ).toBe(1);
      expect(
        await unscoped.user.count({ where: { role: 'OWNER', isActive: true } }),
      ).toBeGreaterThan(1);
    });

    it('cannot demote themselves from the Users page', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/users/${ownerId}`)
        .set('Cookie', owner.cookies)
        .send({ role: 'ADMIN' })
        .expect(400);
      expect((res.body as { message: string }).message).toBe(
        LAST_OWNER_MESSAGE,
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });
      expect(after.role).toBe('OWNER');
    });

    it('cannot deactivate themselves from the Users page', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/api/v1/users/${ownerId}/deactivate`)
        .set('Cookie', owner.cookies)
        .expect(400);
      expect((res.body as { message: string }).message).toBe(
        LAST_OWNER_MESSAGE,
      );
      const after = await prisma.user.findUniqueOrThrow({
        where: { id: ownerId },
      });
      expect(after.isActive).toBe(true);
    });

    it('can step down once another active OWNER exists in the same tenant', async () => {
      const bcrypt = await import('bcrypt');
      await prisma.user.create({
        data: {
          name: 'Owner 2',
          email: 'ubm-owner2@test.local',
          passwordHash: await bcrypt.hash(password, 10),
          role: 'OWNER',
        },
      });
      await request(app.getHttpServer())
        .patch(`/api/v1/users/${ownerId}/deactivate`)
        .set('Cookie', owner.cookies)
        .expect(200);
    });
  });
});
