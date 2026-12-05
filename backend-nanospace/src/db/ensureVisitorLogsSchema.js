const fs = require('fs');
const path = require('path');

const migrationPath = path.join(__dirname, 'visitorLogs.sql');

async function ensureVisitorLogsSchema(database) {
  const migration = fs.readFileSync(migrationPath, 'utf8');
  await database.query(migration);
}

module.exports = ensureVisitorLogsSchema;
