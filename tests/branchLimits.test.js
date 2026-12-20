import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { branchLimitMessage, getBranchLimitState, isBranchLimitError } from '../src/utils/branchLimits.js';

const orgId = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

test('branch usage blocks at and above capacity and selects the next upgrade', () => {
  for (const [limit, nextPrice] of [[1, 99], [5, 149], [15, null], [25, null]]) {
    assert.equal(getBranchLimitState(limit - 1, limit).reached, false);
    for (const used of [limit, limit + 1]) {
      const state = getBranchLimitState(used, limit);
      assert.equal(state.reached, true);
      assert.equal(state.nextPlanPrice, nextPrice);
      assert.match(branchLimitMessage(state, (_ar, en) => en), /Branch limit reached/);
      assert.match(branchLimitMessage(state, (ar) => ar), /تم بلوغ حد الفروع/);
      if (nextPrice) assert.ok(branchLimitMessage(state, (_ar, en) => en).includes(`${nextPrice} SAR/month`));
      else assert.match(branchLimitMessage(state, (_ar, en) => en), /Contact support to expand/);
    }
  }
  for (const [used, limit] of [[-1, 5], [1, 0], [1, null], [1.5, 5], [NaN, 5]]) {
    assert.throws(() => getBranchLimitState(used, limit), /Invalid branch usage or limit/);
  }
  assert.equal(isBranchLimitError({ message: 'BRANCH_LIMIT_REACHED' }), true);
  assert.equal(isBranchLimitError({ message: 'Network error' }), false);
});

test('database limits preserve legacy branches, enforce exact capacities and protect tenant configuration', async (context) => {
  const db = new PGlite();
  context.after(() => db.close());
  const user = orgId(100);
  const otherUser = orgId(101);
  const admin = orgId(102);
  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE FUNCTION public.is_super_admin() RETURNS boolean LANGUAGE sql STABLE AS $$
      SELECT auth.uid() = '${admin}'::uuid
    $$;
    CREATE TABLE public.organizations (id uuid PRIMARY KEY, name text);
    CREATE TABLE public.branches (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      org_id uuid NOT NULL REFERENCES public.organizations(id), name text
    );
    CREATE TABLE public.org_users (org_id uuid, auth_user_id uuid, is_active boolean);
    GRANT USAGE ON SCHEMA public, auth TO authenticated, anon;
    GRANT ALL ON public.organizations, public.branches TO authenticated;
    ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
    CREATE POLICY visible_branches ON public.branches FOR SELECT TO authenticated USING (name = 'Visible');
    CREATE POLICY branch_insert ON public.branches FOR INSERT TO authenticated WITH CHECK (true);
    CREATE POLICY branch_update ON public.branches FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
    INSERT INTO public.organizations (id, name) VALUES
      ('${orgId(1)}', 'Basic'), ('${orgId(2)}', 'Standard'), ('${orgId(3)}', 'Comprehensive'),
      ('${orgId(4)}', 'Legacy'), ('${orgId(5)}', 'Trial'), ('${orgId(6)}', 'Expanded');
    INSERT INTO public.branches (org_id, name)
      SELECT '${orgId(4)}', 'Legacy branch' FROM generate_series(1, 18);
    INSERT INTO public.org_users VALUES
      ('${orgId(1)}','${user}',true), ('${orgId(2)}','${user}',true),
      ('${orgId(3)}','${user}',true), ('${orgId(5)}','${user}',false);
  `);
  const migration = await readFile(new URL('../supabase/migrations/20261220000021_enforce_branch_limits.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  assert.equal((await db.query(`SELECT branch_limit FROM public.organizations WHERE id = '${orgId(4)}'`)).rows[0].branch_limit, 18);
  assert.equal((await db.query(`SELECT branch_limit FROM public.organizations WHERE id = '${orgId(5)}'`)).rows[0].branch_limit, 15);
  await db.exec(`
    UPDATE public.organizations SET branch_limit = 1 WHERE id = '${orgId(1)}';
    UPDATE public.organizations SET branch_limit = 5 WHERE id = '${orgId(2)}';
    UPDATE public.organizations SET branch_limit = 15 WHERE id = '${orgId(3)}';
    UPDATE public.organizations SET branch_limit = 20 WHERE id = '${orgId(6)}';
  `);
  await db.exec(migration);
  assert.equal((await db.query(`SELECT branch_limit FROM public.organizations WHERE id = '${orgId(1)}'`)).rows[0].branch_limit, 1);
  await assert.rejects(db.exec(`UPDATE public.organizations SET branch_limit = 0 WHERE id = '${orgId(1)}'`), /organizations_branch_limit_check/);
  await assert.rejects(db.exec(`UPDATE public.organizations SET branch_limit = NULL WHERE id = '${orgId(1)}'`), /not-null/);

  for (const [org, limit] of [[1, 1], [2, 5], [3, 15], [5, 15], [6, 20]]) {
    await db.exec(`INSERT INTO public.branches (org_id, name) SELECT '${orgId(org)}', 'Visible' FROM generate_series(1, ${limit})`);
    await assert.rejects(db.exec(`INSERT INTO public.branches (org_id, name) VALUES ('${orgId(org)}', 'Extra')`), /BRANCH_LIMIT_REACHED/);
    assert.equal(Number((await db.query(`SELECT count(*) AS count FROM public.branches WHERE org_id = '${orgId(org)}'`)).rows[0].count), limit);
  }
  await db.exec(`UPDATE public.branches SET name = 'Edited' WHERE org_id = '${orgId(4)}'`);
  await assert.rejects(db.exec(`UPDATE public.branches SET org_id = '${orgId(1)}' WHERE org_id = '${orgId(4)}'`), /BRANCH_LIMIT_REACHED/);
  await assert.rejects(db.exec(`INSERT INTO public.branches (org_id) VALUES ('${orgId(999)}')`), /ORGANIZATION_NOT_FOUND/);
  await db.exec(`DELETE FROM public.branches WHERE org_id = '${orgId(1)}'`);
  await assert.rejects(db.exec(`INSERT INTO public.branches (org_id) VALUES ('${orgId(1)}'), ('${orgId(1)}')`), /BRANCH_LIMIT_REACHED/);
  assert.equal(Number((await db.query(`SELECT count(*) AS count FROM public.branches WHERE org_id = '${orgId(1)}'`)).rows[0].count), 0);
  await db.exec(`INSERT INTO public.branches (org_id, name) VALUES ('${orgId(1)}', 'Hidden'); SET ROLE authenticated; SET request.jwt.claim.sub = '${user}';`);
  assert.equal((await db.query(`SELECT id FROM public.branches WHERE org_id = '${orgId(1)}'`)).rows.length, 0);
  assert.deepEqual((await db.query(`SELECT * FROM public.get_branch_usage('${orgId(1)}')`)).rows, [{ used_branches: 1, branch_limit: 1 }]);
  await assert.rejects(db.exec(`INSERT INTO public.branches (org_id) VALUES ('${orgId(1)}')`), /BRANCH_LIMIT_REACHED/);
  await assert.rejects(db.exec(`UPDATE public.organizations SET branch_limit = 50 WHERE id = '${orgId(1)}'`), /platform administrator/);
  await db.exec(`UPDATE public.organizations SET name = 'Renamed' WHERE id = '${orgId(1)}'`);
  await db.exec(`INSERT INTO public.organizations (id, branch_limit) VALUES ('${orgId(7)}', 999)`);
  assert.equal((await db.query(`SELECT branch_limit FROM public.organizations WHERE id = '${orgId(7)}'`)).rows[0].branch_limit, 15);
  await assert.rejects(db.exec(`SELECT * FROM public.get_branch_usage('${orgId(5)}')`), /PERMISSION_DENIED/);
  await db.exec(`SET request.jwt.claim.sub = '${otherUser}'`);
  await assert.rejects(db.exec(`SELECT * FROM public.get_branch_usage('${orgId(1)}')`), /PERMISSION_DENIED/);
  await db.exec(`SET request.jwt.claim.sub = '${admin}'; UPDATE public.organizations SET branch_limit = 5 WHERE id = '${orgId(1)}';`);
  await db.exec(`INSERT INTO public.branches (org_id, name) VALUES ('${orgId(1)}', 'Visible')`);
  await db.exec(`RESET ROLE; SET ROLE anon`);
  await assert.rejects(db.exec(`SELECT * FROM public.get_branch_usage('${orgId(1)}')`), /permission denied/);
});
