const router = require('express').Router();
const pool = require('../models/database.model');
const asyncHandler = require('../utils/asyncHandler');
const { hashSigningToken } = require('../utils/agreementSigning');
const liveChanges = require('../utils/liveChanges');

function getTokenHash(token) {
  return /^[a-f0-9]{64}$/i.test(String(token || '')) ? hashSigningToken(token) : null;
}

async function findVisitor(tokenHash) {
  return pool.query(
    `SELECT visitor.visitor_name, visitor.company_name, visitor.visit_reason,
            visitor.check_in_at, visitor.approval_status, visitor.approval_expires_at,
            customer.full_name AS customer_name, branch.name AS branch_name,
            CASE
              WHEN visitor.approval_status = 'PENDING' AND visitor.approval_expires_at <= NOW()
                THEN 'EXPIRED'
              ELSE visitor.approval_status
            END AS current_status
     FROM visitor_logs visitor
     JOIN customers customer ON customer.id = visitor.customer_id
     JOIN branches branch ON branch.id = visitor.branch_id
     WHERE visitor.approval_token_hash = $1`,
    [tokenHash],
  );
}

router.get('/:token', asyncHandler(async (req, res) => {
  const tokenHash = getTokenHash(req.params.token);
  if (!tokenHash) return res.status(404).json({ error: 'Visitor approval link is invalid or unavailable.' });

  const result = await findVisitor(tokenHash);
  if (!result.rowCount) return res.status(404).json({ error: 'Visitor approval link is invalid or unavailable.' });

  const visitor = result.rows[0];
  res.json({
    data: {
      visitor_name: visitor.visitor_name,
      company_name: visitor.company_name,
      visit_reason: visitor.visit_reason,
      check_in_at: visitor.check_in_at,
      customer_name: visitor.customer_name,
      branch_name: visitor.branch_name,
      status: visitor.current_status,
    },
  });
}));

router.post('/:token/respond', asyncHandler(async (req, res) => {
  const tokenHash = getTokenHash(req.params.token);
  if (!tokenHash) return res.status(404).json({ error: 'Visitor approval link is invalid or unavailable.' });

  const decision = String(req.body?.decision || '').toUpperCase();
  if (!['APPROVED', 'DECLINED'].includes(decision)) {
    return res.status(400).json({ error: 'Choose whether to approve or decline this visit.' });
  }

  const result = await pool.query(
    `UPDATE visitor_logs
     SET approval_status = $2, approval_decided_at = NOW()
     WHERE approval_token_hash = $1
       AND approval_status = 'PENDING'
       AND approval_expires_at > NOW()
     RETURNING approval_status`,
    [tokenHash, decision],
  );
  if (result.rowCount) {
    await liveChanges.publish(pool);
    return res.json({ data: { status: result.rows[0].approval_status } });
  }

  const visitorResult = await findVisitor(tokenHash);
  if (!visitorResult.rowCount) {
    return res.status(404).json({ error: 'Visitor approval link is invalid or unavailable.' });
  }
  const visitor = visitorResult.rows[0];
  if (visitor.current_status === 'EXPIRED') {
    return res.status(410).json({ error: 'This visitor approval link has expired. Contact your NanoSpace branch for help.' });
  }
  return res.status(409).json({
    error: 'This visitor request has already been decided.',
    data: { status: visitor.current_status },
  });
}));

module.exports = router;
