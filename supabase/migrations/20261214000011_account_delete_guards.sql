CREATE OR REPLACE FUNCTION public.enforce_account_reference_safety()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_parent_active BOOLEAN;
BEGIN
  IF TG_OP <> 'DELETE' THEN
    IF NEW.parent_id IS NOT NULL THEN
      SELECT is_active INTO v_parent_active
      FROM public.accounts
      WHERE id = NEW.parent_id
      FOR KEY SHARE;
      IF NOT FOUND OR NOT v_parent_active THEN
        RAISE EXCEPTION 'A child account must belong to an active parent account';
      END IF;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF OLD.is_active AND NOT NEW.is_active AND (
      EXISTS (SELECT 1 FROM public.branches WHERE cash_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliation_items WHERE bank_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliations WHERE bank_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliations WHERE expense_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.payroll_runs WHERE payment_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.purchase_invoices WHERE expense_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.purchase_invoices WHERE payment_account_id = OLD.id)
    ) THEN
      RAISE EXCEPTION 'An account referenced by financial records cannot be archived';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM public.journal_lines WHERE account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.accounts WHERE parent_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.branches WHERE cash_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliation_items WHERE bank_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliations WHERE bank_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.bank_reconciliations WHERE expense_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.payroll_runs WHERE payment_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.purchase_invoices WHERE expense_account_id = OLD.id)
      OR EXISTS (SELECT 1 FROM public.purchase_invoices WHERE payment_account_id = OLD.id)
    THEN
      RAISE EXCEPTION 'An account referenced by journal lines, child accounts, or financial records cannot be deleted';
    END IF;
    RETURN OLD;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS accounts_reference_safety_guard ON public.accounts;
CREATE TRIGGER accounts_reference_safety_guard
BEFORE INSERT OR UPDATE OR DELETE ON public.accounts
FOR EACH ROW EXECUTE FUNCTION public.enforce_account_reference_safety();

NOTIFY pgrst, 'reload schema';
