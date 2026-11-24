ALTER TABLE inventory_items
  ADD COLUMN IF NOT EXISTS shared_catalog BOOLEAN NOT NULL DEFAULT TRUE;

CREATE TABLE IF NOT EXISTS branch_inventory_items (
  branch_id UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  inventory_item_id UUID NOT NULL REFERENCES inventory_items(id) ON DELETE CASCADE,
  name VARCHAR(180) NOT NULL,
  description TEXT,
  hsn_sac VARCHAR(40),
  rate NUMERIC(12,2) NOT NULL CHECK (rate >= 0),
  unit VARCHAR(60) NOT NULL,
  tax_percent NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (tax_percent >= 0 AND tax_percent <= 100),
  product_type VARCHAR(50) NOT NULL DEFAULT 'WORKSPACE',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sellable BOOLEAN NOT NULL DEFAULT TRUE,
  track_inventory BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (branch_id, inventory_item_id)
);

INSERT INTO branch_inventory_items(
  branch_id, inventory_item_id, name, description, hsn_sac, rate, unit,
  tax_percent, product_type, is_active, sellable, track_inventory
)
SELECT branch.id, item.id, item.name, item.description, item.hsn_sac, item.rate, item.unit,
       item.tax_percent, item.product_type, item.is_active, item.sellable, item.track_inventory
FROM branches branch
CROSS JOIN inventory_items item
WHERE item.shared_catalog = TRUE
ON CONFLICT (branch_id, inventory_item_id) DO NOTHING;

CREATE OR REPLACE FUNCTION initialize_branch_inventory_item()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.shared_catalog THEN
    INSERT INTO branch_inventory_items(
      branch_id, inventory_item_id, name, description, hsn_sac, rate, unit,
      tax_percent, product_type, is_active, sellable, track_inventory
    )
    SELECT branch.id, NEW.id, NEW.name, NEW.description, NEW.hsn_sac, NEW.rate, NEW.unit,
           NEW.tax_percent, NEW.product_type, NEW.is_active, NEW.sellable, NEW.track_inventory
    FROM branches branch
    ON CONFLICT (branch_id, inventory_item_id) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS inventory_items_initialize_branches ON inventory_items;
CREATE TRIGGER inventory_items_initialize_branches
AFTER INSERT OR UPDATE ON inventory_items
FOR EACH ROW EXECUTE FUNCTION initialize_branch_inventory_item();

CREATE OR REPLACE FUNCTION initialize_branch_inventory()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO branch_inventory_items(
    branch_id, inventory_item_id, name, description, hsn_sac, rate, unit,
    tax_percent, product_type, is_active, sellable, track_inventory
  )
  SELECT NEW.id, item.id, item.name, item.description, item.hsn_sac, item.rate, item.unit,
         item.tax_percent, item.product_type, item.is_active, item.sellable, item.track_inventory
  FROM inventory_items item
  WHERE item.shared_catalog = TRUE
  ON CONFLICT (branch_id, inventory_item_id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS branches_initialize_inventory ON branches;
CREATE TRIGGER branches_initialize_inventory
AFTER INSERT ON branches
FOR EACH ROW EXECUTE FUNCTION initialize_branch_inventory();
