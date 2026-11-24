const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'branchInventory.sql');

async function ensureBranchInventorySchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureBranchInventorySchema;
