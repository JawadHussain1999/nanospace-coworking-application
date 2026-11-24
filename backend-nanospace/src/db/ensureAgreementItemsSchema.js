const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'agreementItems.sql');

async function ensureAgreementItemsSchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureAgreementItemsSchema;
