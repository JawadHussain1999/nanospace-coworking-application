const router = require('express').Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');
const { createPasswordSetupLink } = require('../utils/accountWelcome');
const { sendAccountWelcomeEmail } = require('../utils/mailer');
const { notifyBranchAdmins } = require('../utils/inAppNotifications');
const gstinLookupLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: true,
  legacyHeaders: false,
});
const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const phonePattern = /^\d{7,15}$/;

router.get('/', ah(async (req, res) => {
  const { role, id, branch_id } = req.user;
  const p = [];
  let sql = `SELECT c.*, b.name AS branch_name,
                    COALESCE(c.advance_amount, 0) AS customer_advance_amount,
                    COALESCE(c.advance_amount, 0) +
                    COALESCE((SELECT SUM(bk.advance_amount) FROM bookings bk WHERE bk.customer_id = c.id AND bk.status != 'CANCELLED'), 0) AS advance_amount
             FROM customers c
             LEFT JOIN branches b ON b.id = c.branch_id
             WHERE 1=1`;

  if (role === 'CUSTOMER') {
    p.push(id);
    sql += ` AND c.user_id = $${p.length}`;
  } else if (role !== 'SUPER_ADMIN') {
    p.push(branch_id);
    sql += ` AND c.branch_id = $${p.length}`;
  } else if (req.query.branch && req.query.branch.toLowerCase() !== 'all branches') {
    const bRes = await pool.query('SELECT id FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [req.query.branch]);
    if (bRes.rowCount) {
      p.push(bRes.rows[0].id);
      sql += ` AND c.branch_id = $${p.length}`;
    }
  }

  sql += ' ORDER BY c.created_at DESC';
  const result = await pool.query(sql, p);
  res.json({ data: result.rows });
}));

router.get('/gstin/:gstin', allowRoles('SUPER_ADMIN', 'BRANCH_ADMIN', 'RECEPTION_ADMIN'), gstinLookupLimiter, ah(async (req, res) => {
  const gstin = String(req.params.gstin || '').trim().toUpperCase();
  if (!gstinPattern.test(gstin)) {
    return res.status(400).json({ error: 'Please enter a valid 15-character GSTIN.' });
  }

  const token = process.env.SUREPASS_TOKEN;
  if (!token) {
    return res.status(503).json({ error: 'GSTIN lookup is not configured. Add SUREPASS_TOKEN to the backend environment.' });
  }

  const baseUrl = (process.env.SUREPASS_BASE_URL || 'https://kyc-api.surepass.io/api/v1').replace(/\/+$/, '');
  let providerResponse;
  let providerData;
  try {
    providerResponse = await fetch(`${baseUrl}/corporate/gstin`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id_number: gstin }),
      signal: AbortSignal.timeout(10000),
    });
    providerData = await providerResponse.json();
  } catch (error) {
    console.error('GSTIN provider request failed:', error);
    if (error.name === 'AbortError' || error.name === 'TimeoutError') {
      return res.status(504).json({ error: 'GSTIN lookup timed out. Please try again.' });
    }
    return res.status(502).json({ error: 'GSTIN lookup provider could not be reached. Please try again.' });
  }

  if (!providerResponse.ok || providerData?.success !== true) {
    const providerMessage = String(providerData?.message || '');
    if (/invalid|not found|does ?n.?t exist|no record|not registered/i.test(providerMessage)) {
      return res.status(404).json({ error: 'No registered taxpayer was found for this GSTIN. Please check the number.' });
    }
    console.error('GSTIN provider returned an unsuccessful response:', providerResponse.status, providerData?.message || 'Unknown provider error');
    return res.status(502).json({ error: 'GSTIN lookup provider could not verify this number. Please try again.' });
  }

  const details = providerData.data || {};
  const companyName = details.legal_name || details.business_name;
  if (!companyName) {
    console.error('GSTIN provider response did not include a registered business name.');
    return res.status(502).json({ error: 'GSTIN lookup returned no registered company name. Please enter it manually.' });
  }

  return res.json({
    data: {
      gstin,
      companyName,
      tradeName: details.additional_trade_name || null,
      status: details.gstin_status || null,
    },
  });
}));

router.get('/:id/documents', ah(async (req, res) => {
  const result = await pool.query(
    `SELECT d.*, b.name AS branch_name
     FROM documents d
     LEFT JOIN branches b ON b.id = d.branch_id
     WHERE d.customer_id::text = $1
     ORDER BY d.created_at DESC`,
    [req.params.id]
  );
  res.json({ data: result.rows });
}));

router.post('/', allowRoles('SUPER_ADMIN', 'BRANCH_ADMIN', 'RECEPTION_ADMIN'), ah(async (req, res) => {
  const { fullName, email, phone, companyName, gstin, panNumber, branchId, branch, plan, advanceAmount } = req.body;
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const normalizedPhone = String(phone || '').trim();
  const normalizedAdvance = advanceAmount === undefined ? 0 : Number(advanceAmount);
  const normalizedGstin = gstin === undefined ? null : String(gstin).trim().toUpperCase();
  const normalizedPan = panNumber === undefined ? null : String(panNumber).trim().toUpperCase();
  if (!String(fullName || '').trim()) return res.status(400).json({ error: 'Customer name is required.' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return res.status(400).json({ error: 'A valid customer email address is required.' });
  }
  if (!normalizedPhone) return res.status(400).json({ error: 'A customer phone number is required.' });
  if (!phonePattern.test(normalizedPhone)) {
    return res.status(400).json({ error: 'Please enter a valid phone number using 7 to 15 digits only.' });
  }
  if (!Number.isFinite(normalizedAdvance) || normalizedAdvance < 0) {
    return res.status(400).json({ error: 'Advance paid must be a non-negative amount.' });
  }
  if (normalizedGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(normalizedGstin)) {
    return res.status(400).json({ error: 'Please enter a valid 15-character GSTIN.' });
  }
  if (normalizedPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalizedPan)) {
    return res.status(400).json({ error: 'Please enter a valid 10-character PAN number.' });
  }

  let assignedBranch = req.user.role === 'SUPER_ADMIN' ? (branchId || branch) : req.user.branch_id;
  if (assignedBranch && !/^[0-9a-f]{8}-/i.test(assignedBranch)) {
    const bRes = await pool.query('SELECT id FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [assignedBranch]);
    assignedBranch = bRes.rows[0]?.id || req.user.branch_id;
  }
  if (!assignedBranch) {
    const bRes = await pool.query('SELECT id FROM branches LIMIT 1');
    assignedBranch = bRes.rows[0]?.id;
  }

  const existingUser = await pool.query('SELECT 1 FROM users WHERE LOWER(email) = $1 LIMIT 1', [normalizedEmail]);
  if (existingUser.rowCount) return res.status(409).json({ error: 'An account already exists for this email address.' });

  const client = await pool.connect();
  let createdUser;
  let customer;
  let passwordSetupUrl;
  try {
    await client.query('BEGIN');
    const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), 12);
    const userResult = await client.query(
      `INSERT INTO users(full_name, email, password_hash, role, branch_id)
       VALUES($1, $2, $3, 'CUSTOMER', $4)
       RETURNING id, full_name, email`,
      [fullName.trim(), normalizedEmail, passwordHash, assignedBranch]
    );
    createdUser = userResult.rows[0];

    const result = await client.query(
      `INSERT INTO customers(user_id, branch_id, full_name, email, phone, company_name, gstin, pan_number, plan, status, advance_amount)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, COALESCE(NULLIF($9, ''), 'Dedicated Member'), 'ACTIVE', $10) RETURNING *`,
      [createdUser.id, assignedBranch, fullName.trim(), normalizedEmail, normalizedPhone, companyName || null, normalizedGstin, normalizedPan, String(plan || ''), normalizedAdvance]
    );
    customer = result.rows[0];
    const branchResult = assignedBranch
      ? await client.query('SELECT name FROM branches WHERE id = $1', [assignedBranch])
      : { rows: [] };
    const companyLabel = customer.company_name ? ` (${customer.company_name})` : '';
    const branchLabel = branchResult.rows[0]?.name ? ` at ${branchResult.rows[0].name}` : '';
    await notifyBranchAdmins(
      client,
      assignedBranch,
      'New customer added',
      `${customer.full_name}${companyLabel} was added${branchLabel}.`
    );
    passwordSetupUrl = await createPasswordSetupLink(client, createdUser.id);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') {
      return res.status(409).json({ error: 'An account already exists for this email address.' });
    }
    throw error;
  } finally {
    client.release();
  }
  const frontendUrl = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const emailResult = await sendAccountWelcomeEmail({
    email: createdUser.email,
    userName: createdUser.full_name,
    userId: createdUser.email,
    role: 'Customer',
    loginUrl: `${frontendUrl}/`,
    passwordSetupUrl,
  });
  res.status(201).json({
    data: {
      ...customer,
      welcomeEmail: {
        sent: Boolean(emailResult.success && !emailResult.isMock),
        simulated: Boolean(emailResult.isMock && process.env.NODE_ENV !== 'production'),
      },
    },
    loginCreated: true,
  });
}));

router.get('/:id', ah(async (req, res) => {
  const { role, id, branch_id } = req.user;
  const p = [req.params.id];
  let sql = `SELECT c.*, b.name AS branch_name
             FROM customers c
             LEFT JOIN branches b ON b.id = c.branch_id
             WHERE c.id = $1`;

  if (role === 'CUSTOMER') {
    p.push(id);
    sql += ` AND c.user_id = $${p.length}`;
  } else if (role !== 'SUPER_ADMIN') {
    p.push(branch_id);
    sql += ` AND c.branch_id = $${p.length}`;
  }

  const result = await pool.query(sql, p);
  if (!result.rowCount) return res.status(404).json({ error: 'Customer not found.' });
  res.json({ data: result.rows[0] });
}));

router.patch('/:id', ah(async (req, res) => {
  const { role, id, branch_id } = req.user;
  const { fullName, email, phone, companyName, gstin, panNumber, address, plan, advanceAmount, status } = req.body;
  if (phone !== undefined && !phonePattern.test(String(phone).trim())) {
    return res.status(400).json({ error: 'Please enter a valid phone number using 7 to 15 digits only.' });
  }
  let currentEmail;
  if (email) {
    const currentCustomer = role === 'SUPER_ADMIN'
      ? await pool.query('SELECT email FROM customers WHERE id = $1', [req.params.id])
      : role === 'CUSTOMER'
        ? await pool.query('SELECT email FROM customers WHERE id = $1 AND user_id = $2', [req.params.id, id])
        : await pool.query('SELECT email FROM customers WHERE id = $1 AND branch_id = $2', [req.params.id, branch_id]);
    if (!currentCustomer.rowCount) return res.status(404).json({ error: 'Customer not found.' });
    currentEmail = currentCustomer.rows[0].email;
    if (String(email).trim().toLowerCase() !== String(currentEmail || '').trim().toLowerCase()) {
      return res.status(400).json({ error: 'Email address cannot be changed after account creation.' });
    }
  }
  const immutableEmail = email ? currentEmail : null;
  const normalizedAdvance = advanceAmount === undefined ? null : Number(advanceAmount);
  if (normalizedAdvance !== null && (!Number.isFinite(normalizedAdvance) || normalizedAdvance < 0)) {
    return res.status(400).json({ error: 'Advance paid must be a non-negative amount.' });
  }
  const statusVal = status !== undefined ? String(status).trim().toUpperCase() : null;
  const normalizedGstin = gstin === undefined ? undefined : String(gstin).trim().toUpperCase();
  const normalizedPan = panNumber === undefined ? undefined : String(panNumber).trim().toUpperCase();
  if (normalizedGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(normalizedGstin)) {
    return res.status(400).json({ error: 'Please enter a valid 15-character GSTIN.' });
  }
  if (normalizedPan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(normalizedPan)) {
    return res.status(400).json({ error: 'Please enter a valid 10-character PAN number.' });
  }
  const result = role === 'SUPER_ADMIN'
    ? await pool.query(
          `UPDATE customers
           SET full_name=COALESCE($2, full_name),
               email=COALESCE($3, email),
               phone=COALESCE($4, phone),
               company_name=COALESCE($5, company_name),
               gstin=COALESCE($6, gstin),
               pan_number=COALESCE($7, pan_number),
               address=COALESCE($8, address),
               plan=COALESCE($9, plan),
               advance_amount=COALESCE($10, advance_amount),
               status=COALESCE($11, status),
               updated_at=NOW()
           WHERE id=$1 RETURNING *`,
          [req.params.id, fullName || null, immutableEmail, phone || null, companyName || null, normalizedGstin ?? null, normalizedPan ?? null, address ?? null, plan || null, normalizedAdvance, statusVal]
        )
    : role === 'CUSTOMER'
        ? await pool.query(
          `UPDATE customers
           SET full_name=COALESCE($3, full_name),
                 email=COALESCE($4, email),
                 phone=COALESCE($5, phone),
                 company_name=COALESCE($6, company_name),
                 gstin=CASE WHEN $7::boolean THEN NULLIF($8, '') ELSE gstin END,
                 pan_number=CASE WHEN $9::boolean THEN NULLIF($10, '') ELSE pan_number END,
                 address=CASE WHEN $11::boolean THEN NULLIF($12, '') ELSE address END,
                 updated_at=NOW()
           WHERE id=$1 AND user_id=$2 RETURNING *`,
            [
              req.params.id, id, fullName || null, immutableEmail, phone || null, companyName || null,
              gstin !== undefined, normalizedGstin ?? null,
              panNumber !== undefined, normalizedPan ?? null,
              address !== undefined, address === undefined ? null : String(address).trim(),
            ]
        )
        : await pool.query(
          `UPDATE customers
           SET full_name=COALESCE($3, full_name),
                 email=COALESCE($4, email),
                 phone=COALESCE($5, phone),
                 company_name=COALESCE($6, company_name),
                 gstin=COALESCE($7, gstin),
                 pan_number=COALESCE($8, pan_number),
                 address=COALESCE($9, address),
                 plan=COALESCE($10, plan),
                 advance_amount=COALESCE($11, advance_amount),
                 status=COALESCE($12, status),
                 updated_at=NOW()
           WHERE id=$1 AND branch_id=$2 RETURNING *`,
            [req.params.id, branch_id, fullName || null, immutableEmail, phone || null, companyName || null, normalizedGstin ?? null, normalizedPan ?? null, address ?? null, plan || null, normalizedAdvance, statusVal]
        );

  if (!result.rowCount) return res.status(404).json({ error: 'Customer not found.' });
  res.json({ data: result.rows[0] });
}));

module.exports = router;
