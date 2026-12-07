require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('./pool');
const ensureBranchInventorySchema = require('./ensureBranchInventorySchema');
const ensureAgreementItemsSchema = require('./ensureAgreementItemsSchema');
const ensureOtherServiceContactUnlocksSchema = require('./ensureOtherServiceContactUnlocksSchema');
const ensureServiceCategoriesSchema = require('./ensureServiceCategoriesSchema');
const ensureVisitorLogsSchema = require('./ensureVisitorLogsSchema');
const ensureLeaveDurationSchema = require('./ensureLeaveDurationSchema');
const ensureInvoiceTaxSchema = require('./ensureInvoiceTaxSchema');

(async () => {
  try {
    const sql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
    await pool.query(sql);
    await ensureBranchInventorySchema(pool);
    await ensureAgreementItemsSchema(pool);
    await ensureOtherServiceContactUnlocksSchema(pool);
    await ensureServiceCategoriesSchema(pool);
    await ensureVisitorLogsSchema(pool);
    await ensureLeaveDurationSchema(pool);
    await ensureInvoiceTaxSchema(pool);
    console.log('Database schema created/verified successfully.');
  } catch (err) {
    console.error('Database setup failed:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
