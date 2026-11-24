const test = require('node:test');
const assert = require('node:assert/strict');
const ensureBranchInventorySchema = require('../src/db/ensureBranchInventorySchema');
const ensureAgreementItemsSchema = require('../src/db/ensureAgreementItemsSchema');

test('branch inventory migration creates and initializes branch-specific catalogs', async () => {
  let migration;
  await ensureBranchInventorySchema({
    query: async (sql) => {
      migration = sql;
    },
  });

  assert.match(migration, /CREATE TABLE IF NOT EXISTS branch_inventory_items/i);
  assert.match(migration, /PRIMARY KEY \(branch_id, inventory_item_id\)/i);
  assert.match(migration, /ON CONFLICT \(branch_id, inventory_item_id\) DO NOTHING/i);
  assert.match(migration, /CREATE TRIGGER branches_initialize_inventory/i);
});

test('agreement item migration adds a JSON snapshot column safely', async () => {
  let migration;
  await ensureAgreementItemsSchema({
    query: async (sql) => {
      migration = sql;
    },
  });

  assert.match(migration, /ALTER TABLE agreements/i);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS items JSONB NOT NULL DEFAULT '\[\]'/i);
});

test('branch inventory migration surfaces database errors', async () => {
  const expectedError = new Error('migration failed');
  await assert.rejects(
    ensureBranchInventorySchema({
      query: async () => {
        throw expectedError;
      },
    }),
    (error) => error === expectedError,
  );
});
