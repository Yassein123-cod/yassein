ALTER TABLE public.accounts
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS normal_balance TEXT,
  ADD COLUMN IF NOT EXISTS is_group BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.accounts
SET normal_balance = CASE
  WHEN account_type IN ('asset', 'expense') THEN 'debit'
  ELSE 'credit'
END
WHERE normal_balance IS NULL;

WITH proposed_parents AS (
  SELECT child.id AS child_id,
         (
           SELECT parent.id
           FROM public.accounts AS parent
           WHERE parent.org_id = child.org_id
             AND parent.account_type = child.account_type
             AND length(parent.code) < length(child.code)
             AND left(child.code, length(parent.code)) = parent.code
             AND NOT EXISTS (
               SELECT 1
               FROM public.journal_lines
               WHERE journal_lines.account_id = parent.id
             )
           ORDER BY length(parent.code) DESC
           LIMIT 1
         ) AS parent_id
  FROM public.accounts AS child
  WHERE child.parent_id IS NULL
)
UPDATE public.accounts AS child
SET parent_id = proposed_parents.parent_id
FROM proposed_parents
WHERE child.id = proposed_parents.child_id
  AND proposed_parents.parent_id IS NOT NULL;

UPDATE public.accounts AS parent
SET is_group = TRUE
WHERE EXISTS (
  SELECT 1
  FROM public.accounts AS child
  WHERE child.parent_id = parent.id
);

ALTER TABLE public.accounts
  ALTER COLUMN normal_balance SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'accounts_normal_balance_check'
      AND conrelid = 'public.accounts'::regclass
  ) THEN
    ALTER TABLE public.accounts
      ADD CONSTRAINT accounts_normal_balance_check
      CHECK (normal_balance IN ('debit', 'credit'));
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS accounts_org_parent_id_idx
  ON public.accounts (org_id, parent_id);

CREATE OR REPLACE FUNCTION public.enforce_account_hierarchy()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parent public.accounts%ROWTYPE;
BEGIN
  IF NEW.normal_balance IS NULL THEN
    NEW.normal_balance := CASE
      WHEN NEW.account_type IN ('asset', 'expense') THEN 'debit'
      ELSE 'credit'
    END;
  END IF;

  IF NEW.parent_id = NEW.id THEN
    RAISE EXCEPTION 'An account cannot be its own parent';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF (
      NEW.parent_id IS DISTINCT FROM OLD.parent_id
      OR NEW.account_type IS DISTINCT FROM OLD.account_type
      OR NEW.normal_balance IS DISTINCT FROM OLD.normal_balance
      OR NEW.is_group IS DISTINCT FROM OLD.is_group
    ) AND (
      EXISTS (SELECT 1 FROM public.journal_lines WHERE account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.accounts WHERE parent_id = OLD.id)
    ) THEN
      RAISE EXCEPTION 'An account with journal lines or child accounts cannot be reclassified or moved';
    END IF;

    IF OLD.is_active AND NOT NEW.is_active AND (
      EXISTS (SELECT 1 FROM public.journal_lines WHERE account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.accounts WHERE parent_id = OLD.id)
    ) THEN
      RAISE EXCEPTION 'An account with journal lines or child accounts cannot be archived';
    END IF;
  END IF;

  IF NEW.parent_id IS NOT NULL THEN
    SELECT * INTO v_parent
    FROM public.accounts
    WHERE id = NEW.parent_id
    FOR KEY SHARE;

    IF NOT FOUND OR v_parent.org_id IS DISTINCT FROM NEW.org_id THEN
      RAISE EXCEPTION 'The parent account must belong to the same organization';
    END IF;
    IF NOT v_parent.is_group THEN
      RAISE EXCEPTION 'A child account must belong to an aggregate parent account';
    END IF;
    IF v_parent.account_type IS DISTINCT FROM NEW.account_type THEN
      RAISE EXCEPTION 'A child account must use the same account type as its parent';
    END IF;

    IF TG_OP = 'UPDATE' THEN
      IF EXISTS (
        WITH RECURSIVE descendants(id) AS (
          SELECT id FROM public.accounts WHERE parent_id = OLD.id
          UNION
          SELECT child.id
          FROM public.accounts AS child
          JOIN descendants ON child.parent_id = descendants.id
        )
        SELECT 1 FROM descendants WHERE id = NEW.parent_id
      ) THEN
        RAISE EXCEPTION 'An account cannot be moved below one of its descendants';
      END IF;
    END IF;
  END IF;

  IF NOT NEW.is_group AND EXISTS (
    SELECT 1 FROM public.accounts WHERE parent_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'An account with child accounts must remain an aggregate account';
  END IF;
  IF NEW.is_group AND EXISTS (
    SELECT 1 FROM public.journal_lines WHERE account_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'An account with journal lines cannot be converted to an aggregate account';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS accounts_hierarchy_guard ON public.accounts;
CREATE TRIGGER accounts_hierarchy_guard
BEFORE INSERT OR UPDATE ON public.accounts
FOR EACH ROW EXECUTE FUNCTION public.enforce_account_hierarchy();

CREATE OR REPLACE FUNCTION public.enforce_postable_journal_account()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_is_active BOOLEAN;
  v_is_group BOOLEAN;
BEGIN
  SELECT is_active, is_group
  INTO v_is_active, v_is_group
  FROM public.accounts
  WHERE id = NEW.account_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'The journal account does not exist';
  END IF;
  IF NOT v_is_active THEN
    RAISE EXCEPTION 'Journal entries can only use active accounts';
  END IF;
  IF v_is_group THEN
    RAISE EXCEPTION 'Journal entries can only use posting accounts, not aggregate accounts';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS journal_lines_postable_account_guard ON public.journal_lines;
CREATE TRIGGER journal_lines_postable_account_guard
BEFORE INSERT OR UPDATE OF account_id ON public.journal_lines
FOR EACH ROW EXECUTE FUNCTION public.enforce_postable_journal_account();

NOTIFY pgrst, 'reload schema';
