const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'leaveDuration.sql');

async function ensureLeaveDurationSchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureLeaveDurationSchema;
