# ADR-027: Employee points are an append-only, Owner-given ledger, never converted to money

**Status:** Accepted (2026-12-07; partially extends PRD §3 & §10 Non-Goals, as ADR-021 did for attendance and leave)

**Context:**
The owner wants to run the business from one app: daily reports, POS reports, cashflow, attendance and employee points. Everything on that list already exists except points — attendance and leave arrived with ADR-021, reports with ADR-008/ADR-017. PRD §3 and §10 list employee shift/payroll management as a non-goal, so points need a recorded decision before they ship.

Three constraints shaped it:
1. **The source of points.** The user chose manual grants by the OWNER. Deriving points from attendance was not possible: `AttendanceRecord` (ADR-021) records a login and whether the device was valid, but there is no shift schedule and so no notion of lateness to score against.
2. **The purpose of points.** They exist for ranking and evaluation. The user ruled out redeeming them for money or a bonus, so points must stay outside `LedgerEntry` and every money rule (Playbook §7, ADR-006).
3. **Multi-tenancy (ADR-025).** Any new business table needs `tenantId` and composite tenant foreign keys, and is counted by `db-constraints.e2e-spec.ts`.

**Decision:**
1. **One append-only table, `employee_point_entries`** (model `EmployeePointEntry`): `tenantId`, `userId` (the KASIR receiving the points), `delta Int`, `reason` (mandatory, at most 200 characters), `givenByUserId` (the OWNER who recorded it), `createdAt`. There is no update or delete path in `EmployeePointsService` or the controller. A wrong entry is corrected by a new entry with the opposite delta.
2. **`delta` is a non-zero integer within ±1000,** enforced twice: by `CreateEmployeePointEntrySchema` in `packages/api-contracts` (`EMPLOYEE_POINT_MAX_DELTA = 1000`) and by the DB check `employee_point_entries_delta_check` (`delta <> 0 AND delta BETWEEN -1000 AND 1000`).
3. **A balance is `SUM(delta)` at query time,** consistent with ADR-008. No balance column exists anywhere. Points accumulate with no periodic reset, and a balance may go negative.
4. **Composite tenant foreign keys per ADR-025:** `(user_id, tenant_id)` and `(given_by_user_id, tenant_id)` both reference `users(id, tenant_id)`, `DEFERRABLE INITIALLY DEFERRED`, written as raw SQL in migration `20261207115540_add_employee_points` because Prisma cannot model them. A point entry therefore cannot name a receiver or giver from another tenant.
5. **Points never touch money.** No `LedgerEntry`, `Account`, or report query reads or writes `employee_point_entries`.
6. **OWNER-only endpoints,** via `RoleGuard` + `@Roles('OWNER')` on the `employee-points` controller:
   - `POST /employee-points` — records one entry. The recipient must be an active `KASIR`.
   - `GET /employee-points/leaderboard` — every active `KASIR`, including those with a zero balance, sorted by balance descending.
   - `GET /employee-points?userId=` — one user's history, newest first.
7. **Web page `/business/points`** (`(back-office)/business/points`), OWNER only. A `KASIR` cannot see their own points in v1.
8. **A deactivated KASIR leaves the leaderboard,** but their entries stay in the table. Their history stays readable through the API (`GET /employee-points?userId=`) only: the page opens history from a leaderboard row, so v1 has no screen for it. Reactivating the KASIR brings them back with the same balance.

**Consequences:**
- (+) Every change carries who gave it, when, and why. The evaluation use case depends on that trail, and nothing can rewrite it.
- (+) Two concurrent grants to the same KASIR are two independent inserts. Neither can overwrite the other, so no `FOR UPDATE` lock is needed (contrast ADR-007).
- (+) Keeping points outside the ledger means the Playbook §7 transaction rules and the reconciliation flow are unaffected.
- (−) A new tenant table. The composite tenant FK count asserted in `db-constraints.e2e-spec.ts` rises from 35 to 37, and the business-model count quoted in the ERD and System Design rises from 23 to 24.
- (−) The leaderboard runs a `groupBy` sum over all entries on every request. That is cheap at one business's KASIR count; if entry volume grows, it should be revisited together with ADR-008.
- (−) A wrong entry stays visible forever. It can only be offset by an opposite entry, so the history shows both the mistake and the correction.
- (−) KASIR self-view is ruled out for v1. It is a possible later change. The likely shape, not yet decided, is a separate caller-scoped read endpoint rather than a widening of the OWNER-only controller.
- (−) This is another partial step into the PRD's employee-management non-goal, after ADR-021. Payroll itself remains out of scope.

**Alternatives considered:**
- _Option B: a `points` balance column on `User` plus a history table_: rejected. It gives two sources of truth that must be kept in sync inside a transaction with `FOR UPDATE`, and any write path that forgets one of them drifts.
- _Option C: a `points` column on `User` only_: the smallest change, but rejected because it keeps no record of who gave points or why, which defeats the evaluation purpose.
- _Points derived from sales volume, from attendance, or from shift punctuality_: rejected by the user in favour of manual OWNER grants. Punctuality would also need a shift schedule feature first.
- _Redeeming points for money or a bonus_: rejected by the user, because it would bring points into the ledger and its money rules.
- _A monthly reset_: rejected by the user in favour of accumulation.
- _Showing inactive KASIR on the leaderboard_: rejected. They are hidden and their history is kept.
