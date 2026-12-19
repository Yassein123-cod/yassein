import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

test('branch isolation protects direct access and privileged RPCs', async (context) => {
  const db = new PGlite();
  context.after(() => db.close());
  const org = '00000000-0000-0000-0000-000000000001';
  const branchA = '00000000-0000-0000-0000-000000000002';
  const branchB = '00000000-0000-0000-0000-000000000003';
  const user = '00000000-0000-0000-0000-000000000004';
  const owner = '00000000-0000-0000-0000-000000000005';
  const allBranchesUser = '00000000-0000-0000-0000-000000000020';
  const membership = '00000000-0000-0000-0000-000000000006';
  const entryA = '00000000-0000-0000-0000-000000000007';
  const entryB = '00000000-0000-0000-0000-000000000008';
  const lineA = '00000000-0000-0000-0000-000000000010';
  const lineB = '00000000-0000-0000-0000-000000000011';
  const invoiceA = '00000000-0000-0000-0000-000000000012';
  const invoiceB = '00000000-0000-0000-0000-000000000013';

  await db.exec(`
    CREATE ROLE anon;
    CREATE ROLE authenticated;
    CREATE SCHEMA auth;
    GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    CREATE TABLE public.branches (id uuid PRIMARY KEY, org_id uuid NOT NULL);
    CREATE TABLE public.org_users (
      id uuid PRIMARY KEY, org_id uuid NOT NULL, auth_user_id uuid, role text,
      is_active boolean, full_name text, email text, branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL
    );
    ALTER TABLE public.org_users ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.org_users, public.branches TO authenticated;
    CREATE POLICY users_read ON public.org_users FOR SELECT TO authenticated USING (true);
    CREATE TABLE public.invoices (id uuid PRIMARY KEY, org_id uuid, branch_id uuid, share_token uuid);
    CREATE TABLE public.purchase_invoices (id uuid PRIMARY KEY, org_id uuid, branch_id uuid);
    CREATE TABLE public.journal_entries (id uuid PRIMARY KEY, org_id uuid, branch_id uuid);
    CREATE TABLE public.journal_lines (id uuid PRIMARY KEY, entry_id uuid REFERENCES public.journal_entries(id));
    CREATE TABLE public.bank_reconciliations (id uuid PRIMARY KEY, org_id uuid, branch_id uuid);
    CREATE TABLE public.bank_reconciliation_items (id uuid PRIMARY KEY, org_id uuid, journal_line_id uuid);
    GRANT ALL ON public.invoices, public.purchase_invoices, public.journal_entries, public.journal_lines TO authenticated, anon;
    GRANT SELECT ON public.bank_reconciliations, public.bank_reconciliation_items TO authenticated, anon;
    ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.purchase_invoices ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.journal_lines ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.bank_reconciliations ENABLE ROW LEVEL SECURITY;
    ALTER TABLE public.bank_reconciliation_items ENABLE ROW LEVEL SECURITY;
    CREATE POLICY allow_all ON public.invoices FOR ALL TO authenticated USING (true) WITH CHECK (true);
    CREATE POLICY allow_all ON public.purchase_invoices FOR ALL TO authenticated USING (true) WITH CHECK (true);
    CREATE POLICY allow_all ON public.journal_entries FOR ALL TO authenticated USING (true) WITH CHECK (true);
    CREATE POLICY allow_all ON public.journal_lines FOR ALL TO authenticated USING (true) WITH CHECK (true);
    CREATE POLICY allow_all ON public.bank_reconciliations FOR SELECT TO authenticated USING (true);
    CREATE POLICY allow_all ON public.bank_reconciliation_items FOR SELECT TO authenticated USING (true);
    CREATE FUNCTION public.test_definer_insert(p_branch_id uuid) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
      INSERT INTO public.journal_entries VALUES ('00000000-0000-0000-0000-000000000015','${org}',p_branch_id)
    $$;
    CREATE FUNCTION public.issue_invoice_share_token(p_invoice_id uuid) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
      SELECT share_token FROM public.invoices WHERE id = p_invoice_id
    $$;
    CREATE FUNCTION public.get_bank_reconciliation_lines(uuid, uuid, date, date)
      RETURNS SETOF uuid LANGUAGE sql SECURITY DEFINER AS $$ SELECT id FROM public.journal_lines $$;
    CREATE FUNCTION public.get_expense_baseline(uuid, uuid, uuid, date, integer)
      RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$ SELECT count(*) FROM public.journal_entries $$;
    INSERT INTO public.branches VALUES ('${branchA}','${org}'), ('${branchB}','${org}');
    INSERT INTO public.org_users VALUES
      ('${membership}','${org}','${user}','employee',true,'Employee',null,'${branchA}'),
      ('00000000-0000-0000-0000-000000000009','${org}','${owner}','owner',true,'Owner',null,'${branchB}'),
      ('00000000-0000-0000-0000-000000000021','${org}','${allBranchesUser}','employee',true,'All',null,null);
    INSERT INTO public.journal_entries VALUES ('${entryA}','${org}','${branchA}'), ('${entryB}','${org}','${branchB}');
    INSERT INTO public.journal_lines VALUES ('${lineA}','${entryA}'), ('${lineB}','${entryB}');
    INSERT INTO public.invoices VALUES ('${invoiceA}','${org}','${branchA}',null), ('${invoiceB}','${org}','${branchB}',null),
      ('00000000-0000-0000-0000-000000000022','${org}',null,null);
    INSERT INTO public.purchase_invoices VALUES ('00000000-0000-0000-0000-000000000023','${org}','${branchA}'),
      ('00000000-0000-0000-0000-000000000024','${org}','${branchB}');
    INSERT INTO public.bank_reconciliations VALUES
      ('00000000-0000-0000-0000-000000000016','${org}','${branchA}'),
      ('00000000-0000-0000-0000-000000000017','${org}','${branchB}');
    INSERT INTO public.bank_reconciliation_items VALUES
      ('00000000-0000-0000-0000-000000000018','${org}','${lineA}'),
      ('00000000-0000-0000-0000-000000000019','${org}','${lineB}');
  `);

  const migration = await readFile(new URL('../supabase/migrations/20261219000020_branch_isolation.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.sub = '${user}';`);
  for (const table of ['invoices', 'purchase_invoices', 'journal_entries', 'journal_lines', 'bank_reconciliations', 'bank_reconciliation_items']) {
    assert.equal((await db.query(`SELECT id FROM public.${table}`)).rows.length, 1, table);
  }
  assert.equal((await db.query(`SELECT * FROM public.get_bank_reconciliation_lines('${org}',null,null,null)`)).rows.length, 1);
  assert.equal(Number((await db.query(`SELECT public.get_expense_baseline('${org}',null,null,null,null) AS count`)).rows[0].count), 1);
  await assert.rejects(db.exec(`SELECT public.issue_invoice_share_token('${invoiceB}')`));
  assert.ok((await db.query(`SELECT public.issue_invoice_share_token('${invoiceA}') AS token`)).rows[0].token);
  await assert.rejects(db.exec(`SELECT public.test_definer_insert('${branchB}')`));
  await assert.rejects(db.exec(`UPDATE public.invoices SET branch_id = '${branchB}' WHERE id = '${invoiceA}'`));
  await db.exec(`SELECT public.test_definer_insert('${branchA}')`);
  await assert.rejects(db.exec(`SELECT public.set_user_branch('${org}', '${membership}', NULL)`));
  await assert.rejects(db.exec(`SELECT * FROM public.list_user_branches('${org}')`));
  await db.exec(`SET request.jwt.claim.sub = '${owner}';`);
  assert.equal((await db.query('SELECT id FROM public.invoices')).rows.length, 3);
  assert.equal((await db.query(`SELECT * FROM public.list_user_branches('${org}')`)).rows.length, 3);
  await db.exec(`SET request.jwt.claim.sub = '${allBranchesUser}';`);
  assert.equal((await db.query('SELECT id FROM public.invoices')).rows.length, 3);
  await db.exec(`SET request.jwt.claim.sub = '${owner}';`);
  await db.exec('RESET ROLE');
  await assert.rejects(db.exec(`DELETE FROM public.branches WHERE id = '${branchA}'`));
  await db.exec('SET ROLE authenticated');
  await assert.rejects(db.exec(`SELECT public.set_user_branch('${org}', '${membership}', '00000000-0000-0000-0000-000000000099')`));
  await db.exec(`SELECT public.set_user_branch('${org}', '${membership}', '${branchB}')`);
  await db.exec(`SET request.jwt.claim.sub = '${user}';`);
  assert.deepEqual((await db.query('SELECT branch_id FROM public.invoices')).rows, [{ branch_id: branchB }]);
  await db.exec('RESET ROLE; SET ROLE anon;');
  await assert.rejects(db.exec('SELECT * FROM public.invoices'));
});
