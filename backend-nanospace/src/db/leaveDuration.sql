ALTER TABLE leaves
  ADD COLUMN IF NOT EXISTS leave_duration VARCHAR(20) NOT NULL DEFAULT 'FULL_DAY';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'leaves'::regclass
      AND conname = 'leaves_duration_valid_check'
  ) THEN
    ALTER TABLE leaves
      ADD CONSTRAINT leaves_duration_valid_check
      CHECK (leave_duration IN ('FULL_DAY', 'FIRST_HALF', 'SECOND_HALF'));
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'leaves'::regclass
      AND conname = 'leaves_half_day_date_check'
  ) THEN
    ALTER TABLE leaves
      ADD CONSTRAINT leaves_half_day_date_check
      CHECK (leave_duration = 'FULL_DAY' OR start_date = end_date);
  END IF;
END $$;
