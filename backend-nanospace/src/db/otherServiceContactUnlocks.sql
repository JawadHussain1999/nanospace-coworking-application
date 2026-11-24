CREATE TABLE IF NOT EXISTS other_service_contact_unlocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  service_id UUID NOT NULL REFERENCES other_services(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount = 1.00),
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PAID', 'CANCELLED')),
  gateway_order_id VARCHAR(100) NOT NULL UNIQUE,
  gateway_payment_id VARCHAR(100),
  gateway_key_id VARCHAR(120) NOT NULL,
  gateway_key_secret_encrypted TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_other_service_unlock_gateway_payment
  ON other_service_contact_unlocks(gateway_payment_id)
  WHERE gateway_payment_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_other_service_unlock_user_service_paid
  ON other_service_contact_unlocks(user_id, service_id, status);
