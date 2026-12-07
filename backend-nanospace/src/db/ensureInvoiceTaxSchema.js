const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'invoiceTax.sql');

async function ensureInvoiceTaxSchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureInvoiceTaxSchema;
