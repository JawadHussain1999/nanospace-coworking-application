const test = require('node:test');
const assert = require('node:assert/strict');
const { notifyBranchAdmins, notifyUser } = require('../src/utils/inAppNotifications');

test('branch notifications target active super and branch administrators', async () => {
  let call;
  const client = {
    query: async (sql, params) => { call = { sql, params }; },
  };

  await notifyBranchAdmins(client, 'branch-id', 'KYC submitted', 'A company document needs review.');

  assert.match(call.sql, /role = 'SUPER_ADMIN'/);
  assert.match(call.sql, /role IN \('BRANCH_ADMIN', 'RECEPTION_ADMIN'\) AND branch_id = \$1/);
  assert.match(call.sql, /is_active = TRUE/);
  assert.deepEqual(call.params, ['branch-id', 'KYC submitted', 'A company document needs review.']);
});

test('user notifications are scoped to active users and skip missing owners', async () => {
  const calls = [];
  const client = {
    query: async (sql, params) => calls.push({ sql, params }),
  };

  await notifyUser(client, null, 'KYC approved', 'Your document was approved.');
  await notifyUser(client, 'user-id', 'KYC approved', 'Your document was approved.');

  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /WHERE id = \$1 AND is_active = TRUE/);
  assert.deepEqual(calls[0].params, ['user-id', 'KYC approved', 'Your document was approved.']);
});
