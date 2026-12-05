CREATE TABLE IF NOT EXISTS visitor_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  visitor_name VARCHAR(160) NOT NULL,
  company_name VARCHAR(180),
  phone VARCHAR(40) NOT NULL,
  email VARCHAR(255),
  visit_type VARCHAR(30) NOT NULL,
  check_in_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  visit_reason TEXT,
  notes TEXT,
  approval_status VARCHAR(20) NOT NULL DEFAULT 'NOT_REQUIRED',
  approval_token_hash CHAR(64),
  approval_expires_at TIMESTAMPTZ,
  approval_decided_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT visitor_logs_approval_status_check
    CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'DECLINED')),
  CHECK (visit_type = 'CUSTOMER_CABIN' OR customer_id IS NULL)
);

ALTER TABLE visitor_logs
  ADD COLUMN IF NOT EXISTS visit_reason TEXT,
  ADD COLUMN IF NOT EXISTS approval_status VARCHAR(20) NOT NULL DEFAULT 'NOT_REQUIRED',
  ADD COLUMN IF NOT EXISTS approval_token_hash CHAR(64),
  ADD COLUMN IF NOT EXISTS approval_expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS approval_decided_at TIMESTAMPTZ;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'visitor_logs'::regclass
      AND conname = 'visitor_logs_visit_type_check'
      AND pg_get_constraintdef(oid) LIKE '%OTHER_SERVICES%'
  ) THEN
    ALTER TABLE visitor_logs DROP CONSTRAINT IF EXISTS visitor_logs_visit_type_check;
    ALTER TABLE visitor_logs
      ADD CONSTRAINT visitor_logs_visit_type_check
      CHECK (visit_type IN ('CUSTOMER_CABIN', 'SITE_VISIT', 'CLEANING_SERVICE', 'OTHER_SERVICES'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'visitor_logs'::regclass
      AND conname = 'visitor_logs_approval_status_check'
  ) THEN
    ALTER TABLE visitor_logs
      ADD CONSTRAINT visitor_logs_approval_status_check
      CHECK (approval_status IN ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'DECLINED'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_visitor_logs_branch_check_in
  ON visitor_logs(branch_id, check_in_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_visitor_logs_approval_token_hash
  ON visitor_logs(approval_token_hash) WHERE approval_token_hash IS NOT NULL;
