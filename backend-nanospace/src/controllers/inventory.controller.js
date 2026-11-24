const router = require('express').Router();
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requestedBranch(req) {
  if (req.user.role !== 'SUPER_ADMIN' && req.user.role !== 'CUSTOMER') return req.user.branch_id;
  return String(req.query.branchId || req.query.branch_id || req.user.branch_id || '');
}

router.get('/', ah(async (req, res) => {
  const branchId = requestedBranch(req);
  if (branchId && !uuidPattern.test(String(branchId))) {
    return res.status(400).json({ error: 'Select a valid branch to view its inventory.' });
  }
  if (branchId && (req.user.role === 'SUPER_ADMIN' || req.user.role === 'CUSTOMER')) {
    const branch = await pool.query('SELECT id FROM branches WHERE id=$1 AND is_active=TRUE', [branchId]);
    if (!branch.rowCount) return res.status(404).json({ error: 'The selected branch is not active.' });
  }
  if (req.user.role === 'SUPER_ADMIN' && !branchId) {
    const result = await pool.query(
      'SELECT * FROM inventory_items WHERE shared_catalog=TRUE AND is_active=TRUE ORDER BY name'
    );
    return res.json({ data: result.rows });
  }
  if (!branchId) return res.status(400).json({ error: 'Inventory is not associated with a branch.' });
  const result = await pool.query(
    `SELECT item.id, branch_item.name, branch_item.description, branch_item.hsn_sac,
            branch_item.rate, branch_item.unit, branch_item.tax_percent, branch_item.product_type,
            branch_item.is_active, branch_item.sellable, branch_item.track_inventory,
            branch_item.branch_id, branch.name AS branch_name, branch_item.updated_at
     FROM branch_inventory_items branch_item
     JOIN inventory_items item ON item.id=branch_item.inventory_item_id
     JOIN branches branch ON branch.id=branch_item.branch_id
     WHERE branch_item.branch_id=$1
     ORDER BY branch_item.name`,
    [branchId]
  );
  res.json({ data: result.rows });
}));

router.post('/', allowRoles('SUPER_ADMIN'), ah(async (req, res) => {
  const {
    name,
    description,
    hsnSac,
    rate,
    unit,
    taxPercent = 0,
    productType = 'WORKSPACE',
    sellable = true,
    trackInventory = false,
    branchId,
  } = req.body;
  const normalizedName = String(name || '').trim();
  const numericRate = Number(rate);
  const numericTax = Number(taxPercent);
  if (!normalizedName || normalizedName.length > 180 || !Number.isFinite(numericRate) || numericRate < 0 || !unit) {
    return res.status(400).json({ error: 'A valid item name, non-negative rate, and billing unit are required.' });
  }
  if (!Number.isFinite(numericTax) || numericTax < 0 || numericTax > 100) {
    return res.status(400).json({ error: 'Tax percent must be between 0 and 100.' });
  }
  if (!uuidPattern.test(String(branchId || ''))) {
    return res.status(400).json({ error: 'Select a valid branch for this inventory item.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const branch = await client.query('SELECT id FROM branches WHERE id=$1', [branchId]);
    if (!branch.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Branch not found.' });
    }
    const inserted = await client.query(
      `INSERT INTO inventory_items(name,description,hsn_sac,rate,unit,tax_percent,product_type,
                                   sellable,track_inventory,shared_catalog,is_active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,FALSE,TRUE)
       RETURNING id`,
      [normalizedName, description || null, hsnSac || null, numericRate, unit, numericTax, productType, sellable, trackInventory]
    );
    const result = await client.query(
      `INSERT INTO branch_inventory_items(branch_id,inventory_item_id,name,description,hsn_sac,rate,unit,
                                          tax_percent,product_type,is_active,sellable,track_inventory)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE,$10,$11)
       RETURNING *, inventory_item_id AS id`,
      [branchId, inserted.rows[0].id, normalizedName, description || null, hsnSac || null,
        numericRate, unit, numericTax, productType, sellable, trackInventory]
    );
    await client.query('COMMIT');
    res.status(201).json({ data: result.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

router.patch('/:id', allowRoles('SUPER_ADMIN'), ah(async (req, res) => {
  const { name, description, hsnSac, rate, unit, taxPercent, productType, isActive, sellable, trackInventory, branchId } = req.body;
  if (!uuidPattern.test(String(branchId || '')) || !uuidPattern.test(String(req.params.id || ''))) {
    return res.status(400).json({ error: 'A valid branch and inventory item are required.' });
  }
  if (name !== undefined && (!String(name).trim() || String(name).trim().length > 180)) {
    return res.status(400).json({ error: 'Item name is required and must be 180 characters or fewer.' });
  }
  if (rate !== undefined && (!Number.isFinite(Number(rate)) || Number(rate) < 0)) {
    return res.status(400).json({ error: 'Rate must be a non-negative amount.' });
  }
  if (taxPercent !== undefined && (!Number.isFinite(Number(taxPercent)) || Number(taxPercent) < 0 || Number(taxPercent) > 100)) {
    return res.status(400).json({ error: 'Tax percent must be between 0 and 100.' });
  }
  const result = await pool.query(
    `UPDATE branch_inventory_items SET
       name=COALESCE($3,name), description=COALESCE($4,description), hsn_sac=COALESCE($5,hsn_sac),
       rate=COALESCE($6,rate), unit=COALESCE($7,unit), tax_percent=COALESCE($8,tax_percent),
       product_type=COALESCE($9,product_type), is_active=COALESCE($10,is_active),
       sellable=COALESCE($11,sellable), track_inventory=COALESCE($12,track_inventory), updated_at=NOW()
     WHERE branch_id=$1 AND inventory_item_id=$2
     RETURNING *, inventory_item_id AS id`,
    [branchId, req.params.id, name === undefined ? null : String(name).trim(),
      description, hsnSac, rate, unit, taxPercent, productType, isActive, sellable, trackInventory]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Inventory item not found for this branch.' });
  res.json({ data: result.rows[0] });
}));

module.exports = router;
