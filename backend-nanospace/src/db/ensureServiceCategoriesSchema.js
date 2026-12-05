const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'serviceCategories.sql');

async function ensureServiceCategoriesSchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureServiceCategoriesSchema;
