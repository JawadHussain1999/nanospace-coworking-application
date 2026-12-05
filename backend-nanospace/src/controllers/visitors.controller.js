const router = require('express').Router();
const pool = require('../models/database.model');
const asyncHandler = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');
const { createSigningToken } = require('../utils/agreementSigning');

const staffRoles = ['SUPER_ADMIN', 'BRANCH_ADMIN', 'RECEPTION_ADMIN'];
const visitTypes = new Set(['CUSTOMER_CABIN', 'SITE_VISIT', 'CLEANING_SERVICE', 'OTHER_SERVICES']);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function frontendBaseUrl() {
  const configured = process.env.FRONTEND_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    String(process.env.CORS_ORIGIN || '').split(',')[0] ||
    'http://localhost:3000';
  return configured.trim().replace(/\/+$/, '');
}

function formatEmailDate(value) {
  return new Date(value).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Kolkata',
  });
}

router.get('/', allowRoles(...staffRoles), asyncHandler(async (req, res) => {
  const parameters = [];
  let where = '';

  if (req.user.role !== 'SUPER_ADMIN') {
    parameters.push(req.user.branch_id);
    where = `WHERE visitor.branch_id = $${parameters.length}`;
  } else if (req.query.branch && String(req.query.branch).toLowerCase() !== 'all branches') {
    const branch = String(req.query.branch).trim();
    const branchResult = uuidPattern.test(branch)
      ? await pool.query('SELECT id FROM branches WHERE id = $1', [branch])
      : await pool.query('SELECT id FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [branch]);
    if (branchResult.rowCount) {
      parameters.push(branchResult.rows[0].id);
      where = `WHERE visitor.branch_id = $${parameters.length}`;
    } else {
      where = 'WHERE FALSE';
    }
  }

  const result = await pool.query(
    `SELECT visitor.id, visitor.branch_id, visitor.customer_id, visitor.visitor_name,
            visitor.company_name, visitor.phone, visitor.email, visitor.visit_type,
            visitor.check_in_at, visitor.visit_reason, visitor.notes,
            CASE
              WHEN visitor.approval_status = 'PENDING' AND visitor.approval_expires_at <= NOW()
                THEN 'EXPIRED'
              ELSE visitor.approval_status
            END AS approval_status,
            visitor.approval_expires_at, visitor.approval_decided_at, visitor.created_at,
            branch.name AS branch, customer.full_name AS customer_name,
            creator.full_name AS recorded_by
     FROM visitor_logs visitor
     JOIN branches branch ON branch.id = visitor.branch_id
     LEFT JOIN customers customer ON customer.id = visitor.customer_id
     LEFT JOIN users creator ON creator.id = visitor.created_by
     ${where}
     ORDER BY visitor.check_in_at DESC, visitor.created_at DESC`,
    parameters,
  );
  res.json({ data: result.rows });
}));

router.post('/', allowRoles(...staffRoles), asyncHandler(async (req, res) => {
  const {
    visitorName,
    companyName,
    phone,
    email,
    visitType,
    customerId,
    branchId,
    checkInAt,
    visitReason,
    notes,
  } = req.body;
  const name = String(visitorName || '').trim();
  const visitorPhone = String(phone || '').trim();
  const visitorEmail = String(email || '').trim().toLowerCase();
  const visitorCompany = String(companyName || '').trim();
  const reason = String(visitReason || '').trim();
  const visitorNotes = String(notes || '').trim();
  const type = String(visitType || '').trim().toUpperCase();
  const branch = req.user.role === 'SUPER_ADMIN' ? String(branchId || '') : String(req.user.branch_id || '');

  if (!name || name.length > 160) {
    return res.status(400).json({ error: 'Visitor name is required and must be 160 characters or fewer.' });
  }
  if (visitorPhone.length > 40 || visitorPhone.replace(/\D/g, '').length < 7 || !/^[+0-9\s().-]+$/.test(visitorPhone)) {
    return res.status(400).json({ error: 'Enter a valid visitor phone number.' });
  }
  if (visitorCompany.length > 180) {
    return res.status(400).json({ error: 'Company name must be 180 characters or fewer.' });
  }
  if (visitorEmail && (visitorEmail.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(visitorEmail))) {
    return res.status(400).json({ error: 'Enter a valid visitor email address.' });
  }
  if (type === 'SITE_VISIT' && !visitorEmail) {
    return res.status(400).json({ error: 'A visitor email address is required for site visit enquiries.' });
  }
  if (!visitTypes.has(type)) {
    return res.status(400).json({ error: 'Select a valid visit purpose.' });
  }
  if (type === 'CUSTOMER_CABIN' && (!reason || reason.length > 500)) {
    return res.status(400).json({ error: 'Enter the visit purpose (up to 500 characters) for customer approval.' });
  }
  if (reason.length > 500) {
    return res.status(400).json({ error: 'Visit purpose must be 500 characters or fewer.' });
  }
  if (!uuidPattern.test(branch)) {
    return res.status(400).json({ error: 'Select a valid branch for this visitor.' });
  }
  if (visitorNotes.length > 2000) {
    return res.status(400).json({ error: 'Visit notes must be 2,000 characters or fewer.' });
  }

  const checkedInAt = checkInAt ? new Date(checkInAt) : new Date();
  if (Number.isNaN(checkedInAt.getTime())) {
    return res.status(400).json({ error: 'Enter a valid check-in date and time.' });
  }

  const branchResult = await pool.query('SELECT id, name FROM branches WHERE id = $1 AND is_active = TRUE', [branch]);
  if (!branchResult.rowCount) {
    return res.status(400).json({ error: 'Select an active branch for this visitor.' });
  }

  let selectedCustomerId = null;
  let selectedCustomer = null;
  if (type === 'CUSTOMER_CABIN') {
    if (!uuidPattern.test(String(customerId || ''))) {
      return res.status(400).json({ error: 'Select a customer for a customer-cabin visit.' });
    }
    const customerResult = await pool.query(
      'SELECT id, full_name, NULLIF(BTRIM(email), \'\') AS email FROM customers WHERE id = $1 AND branch_id = $2',
      [customerId, branch],
    );
    if (!customerResult.rowCount) {
      return res.status(400).json({ error: 'Select a customer from the visitor branch.' });
    }
    selectedCustomer = customerResult.rows[0];
    if (!selectedCustomer.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(selectedCustomer.email)) {
      return res.status(400).json({ error: 'The selected customer does not have a valid email address for approval.' });
    }
    selectedCustomerId = customerId;
  }

  const approvalStatus = type === 'CUSTOMER_CABIN' ? 'PENDING' : 'NOT_REQUIRED';
  const approvalToken = type === 'CUSTOMER_CABIN' ? createSigningToken() : null;
  const approvalExpiresAt = approvalToken
    ? new Date(Date.now() + 24 * 60 * 60 * 1000)
    : null;
  const result = await pool.query(
    `INSERT INTO visitor_logs
       (branch_id, customer_id, created_by, visitor_name, company_name, phone, email,
        visit_type, check_in_at, visit_reason, notes, approval_status, approval_token_hash, approval_expires_at)
     VALUES ($1, $2, $3, $4, NULLIF($5, ''), $6, NULLIF($7, ''), $8, $9, NULLIF($10, ''),
             NULLIF($11, ''), $12, $13, $14)
     RETURNING id, branch_id, customer_id, visitor_name, company_name, phone, email,
               visit_type, check_in_at, visit_reason, notes, approval_status,
               approval_expires_at, approval_decided_at, created_at`,
    [
      branch,
      selectedCustomerId,
      req.user.id,
      name,
      visitorCompany,
      visitorPhone,
      visitorEmail,
      type,
      checkedInAt,
      reason,
      visitorNotes,
      approvalStatus,
      approvalToken?.tokenHash || null,
      approvalExpiresAt,
    ],
  );
  const visitor = result.rows[0];
  if (approvalToken) {
    try {
      const { sendVisitorApprovalEmail } = require('../utils/mailer');
      await sendVisitorApprovalEmail({
        email: selectedCustomer.email,
        customerName: selectedCustomer.full_name,
        visitorName: name,
        visitorCompany,
        visitorPhone,
        visitReason: reason,
        branchName: branchResult.rows[0].name || req.user.branch || 'NanoSpace',
        visitAt: formatEmailDate(checkedInAt),
        approvalUrl: `${frontendBaseUrl()}/visitor-approval/${approvalToken.token}`,
        expiresAt: formatEmailDate(approvalExpiresAt),
      });
    } catch (error) {
      console.error('Could not send visitor approval email:', error.message);
      await pool.query(
        'DELETE FROM visitor_logs WHERE id = $1 AND approval_status = $2',
        [visitor.id, 'PENDING'],
      );
      return res.status(502).json({
        error: error.message.includes('SMTP is not configured')
          ? error.message
          : 'Visitor was not saved because the customer approval email could not be delivered. Check email configuration and try again.',
      });
    }
  }
  if (type === 'SITE_VISIT') {
    try {
      const { sendVisitorSiteVisitEmail } = require('../utils/mailer');
      await sendVisitorSiteVisitEmail({
        email: visitorEmail,
        visitorName: name,
        branchName: branchResult.rows[0].name || req.user.branch || 'NanoSpace',
        visitAt: formatEmailDate(checkedInAt),
        registrationUrl: `${frontendBaseUrl()}/signup`,
      });
    } catch (error) {
      console.error('Could not send site visit thank-you email:', error.message);
      await pool.query('DELETE FROM visitor_logs WHERE id = $1', [visitor.id]);
      return res.status(502).json({
        error: error.message.includes('SMTP is not configured')
          ? error.message
          : 'Visitor was not saved because the site visit email could not be delivered. Check email configuration and try again.',
      });
    }
  }
  res.status(201).json({ data: visitor });
}));

module.exports = router;
