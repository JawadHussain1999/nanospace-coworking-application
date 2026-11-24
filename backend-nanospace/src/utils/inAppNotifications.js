async function notifyBranchAdmins(client, branchId, title, message) {
  await client.query(
    `INSERT INTO notifications(user_id, title, message, created_at)
     SELECT id, $2, $3, NOW()
     FROM users
     WHERE is_active = TRUE
       AND (
         role = 'SUPER_ADMIN'
         OR (role IN ('BRANCH_ADMIN', 'RECEPTION_ADMIN') AND branch_id = $1)
       )`,
    [branchId || null, title, message]
  );
}

async function notifyUser(client, userId, title, message) {
  if (!userId) return;
  await client.query(
    `INSERT INTO notifications(user_id, title, message, created_at)
     SELECT id, $2, $3, NOW()
     FROM users
     WHERE id = $1 AND is_active = TRUE`,
    [userId, title, message]
  );
}

module.exports = { notifyBranchAdmins, notifyUser };
