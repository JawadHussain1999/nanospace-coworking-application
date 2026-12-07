ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS tax_rate NUMERIC(5,2);

ALTER TABLE invoices
  ADD COLUMN IF NOT EXISTS tax_mode VARCHAR(20) NOT NULL DEFAULT 'CGST_SGST';

UPDATE invoices
SET tax_rate = CASE
  WHEN subtotal > 0 THEN ROUND(tax_amount / subtotal * 100, 2)
  ELSE 18
END
WHERE tax_rate IS NULL;

ALTER TABLE invoices
  ALTER COLUMN tax_rate SET DEFAULT 18,
  ALTER COLUMN tax_rate SET NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'invoices'::regclass
      AND conname = 'invoices_tax_rate_valid_check'
  ) THEN
    ALTER TABLE invoices
      ADD CONSTRAINT invoices_tax_rate_valid_check
      CHECK (tax_rate >= 0 AND tax_rate <= 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'invoices'::regclass
      AND conname = 'invoices_tax_mode_valid_check'
  ) THEN
    ALTER TABLE invoices
      ADD CONSTRAINT invoices_tax_mode_valid_check
      CHECK (tax_mode IN ('CGST_SGST', 'IGST'));
  END IF;
END $$;
