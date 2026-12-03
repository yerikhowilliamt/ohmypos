#!/usr/bin/env node
/**
 * DEBT-063 — no migration may drop a multi-tenancy constraint unnoticed.
 *
 * `20260829090000_add_multi_tenancy` adds 35 composite `(column, tenant_id)`
 * foreign keys and 13 composite `(id, tenant_id)` uniques as raw SQL, because
 * Prisma cannot model them (no `DEFERRABLE INITIALLY DEFERRED`). So
 * `prisma migrate dev` writes a DROP for every one of them on ANY later schema
 * change (measured with `prisma migrate diff` on 2026-12-03: exactly those 48
 * statements). The failure is silent: the app keeps working, only the
 * guarantee that a row cannot point at another tenant's row is gone.
 *
 * This checks migration TEXT, so it runs in the CI `quality` job without
 * Postgres. The check of the live database is
 * `apps/api/test/db-constraints.e2e-spec.ts`, which holds the counts; this
 * script deliberately counts nothing.
 *
 * Run: `node scripts/check-tenant-constraints.mjs`
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATIONS_DIR = 'apps/api/prisma/migrations';

/**
 * Tenant constraints whose name does not contain `tenant_id`: partial unique
 * indexes keyed on `tenant_id` (ERR-044, `20260830090000_scope_branch_flags_to_tenant`).
 */
const TENANT_CONSTRAINTS_WITHOUT_TENANT_IN_NAME = new Set([
  'branches_single_system',
  'branches_single_main_store',
]);

/**
 * Reviewed, intentional drops, keyed `<migration folder>/<name>`. Adding a line
 * is a design decision, not a way around the check: give the date and reason,
 * as `audit-allowlist.json` does.
 */
const ALLOWED_DROPS = {
  '20260830090000_scope_branch_flags_to_tenant/branches_single_system':
    '2026-12-03: dropped and recreated per tenant in the same migration (ERR-044)',
  '20260830090000_scope_branch_flags_to_tenant/branches_single_main_store':
    '2026-12-03: dropped and recreated per tenant in the same migration (ERR-044)',
};

// `DROP CONSTRAINT|INDEX [CONCURRENTLY] [IF EXISTS] ["schema".]"name"`.
const DROP =
  /DROP\s+(?:CONSTRAINT|INDEX)\s+(?:CONCURRENTLY\s+)?(?:IF\s+EXISTS\s+)?(?:"?\w+"?\.)?"?(\w+)"?/gi;

const isTenantConstraint = (name) =>
  name.includes('tenant_id') ||
  TENANT_CONSTRAINTS_WITHOUT_TENANT_IN_NAME.has(name);

const dirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort();

const violations = [];
const usedAllowances = new Set();

for (const dir of dirs) {
  const file = join(MIGRATIONS_DIR, dir, 'migration.sql');
  if (!existsSync(file)) continue;
  // Strip `--` comments so a commented-out DROP is not reported.
  const sql = readFileSync(file, 'utf8').replace(/--.*$/gm, '');
  for (const [, name] of sql.matchAll(DROP)) {
    if (!isTenantConstraint(name)) continue;
    const key = `${dir}/${name}`;
    if (key in ALLOWED_DROPS) usedAllowances.add(key);
    else violations.push(key);
  }
}

// An allowance that matches nothing is rotting documentation.
const stale = Object.keys(ALLOWED_DROPS).filter(
  (key) => !usedAllowances.has(key),
);

if (violations.length > 0 || stale.length > 0) {
  if (violations.length > 0) {
    console.error(
      '\nDEBT-063: a migration drops a multi-tenancy constraint:\n',
    );
    for (const key of violations) console.error(`  ${key}`);
    console.error(
      [
        '',
        '`prisma migrate dev` writes these lines itself, because the composite tenant',
        'constraints of ADR-025 are not (and cannot be) in `schema.prisma`.',
        'Open the migration named above and DELETE those DROP lines; keep the rest.',
        '',
        'If the drop is intentional, add `<migration folder>/<name>` to ALLOWED_DROPS',
        'in this script with a date and reason, and update the expected counts in',
        '`apps/api/test/db-constraints.e2e-spec.ts`.',
        '',
      ].join('\n'),
    );
  }
  if (stale.length > 0) {
    console.error(
      '\nDEBT-063: ALLOWED_DROPS entries that match no DROP in any migration:\n',
    );
    for (const key of stale) console.error(`  ${key}`);
    console.error('');
  }
  process.exit(1);
}

console.log(
  `DEBT-063 OK: ${dirs.length} migrations checked, no unreviewed DROP of a tenant constraint.`,
);
