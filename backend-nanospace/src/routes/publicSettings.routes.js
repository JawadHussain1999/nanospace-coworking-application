const router = require('express').Router();
const pool = require('../db/pool');
const ah = require('../utils/asyncHandler');

router.get('/demo-settings', ah(async (_req, res) => {
  const result = await pool.query(
    "SELECT data->>'showDemoLogin' AS enabled FROM settings WHERE branch_id IS NULL AND settings_key='organization' ORDER BY updated_at DESC, id DESC LIMIT 1"
  );
  const settingValue = result.rows[0]?.enabled;
  res.set('Cache-Control', 'no-store');
  res.json({ data: { enabled: settingValue === null || settingValue === undefined ? true : settingValue === 'true' } });
}));

module.exports = router;
