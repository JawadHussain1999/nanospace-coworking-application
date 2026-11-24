const crypto = require('crypto');
const path = require('path');
const router = require('express').Router();
const multer = require('multer');
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');
const { generateAgreementPdf } = require('../utils/pdfHelper');
const { createSigningToken } = require('../utils/agreementSigning');
const { acceptAgreement } = require('../services/agreementAcceptance');
const liveChanges = require('../utils/liveChanges');
const staffRoles = ['SUPER_ADMIN', 'BRANCH_ADMIN', 'RECEPTION_ADMIN'];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validStatus = new Set(['DRAFT', 'SENT', 'ACCEPTED', 'ACTIVE', 'EXPIRED', 'TERMINATED']);
const agreementSelect = `SELECT ag.*, c.full_name AS customer_name, c.company_name, c.email AS customer_email,
                                c.gstin,
                                c.address AS customer_address, c.phone AS customer_phone,
                                w.name AS workspace_name, b.name AS branch_name, b.address AS branch_address
                         FROM agreements ag
                         JOIN customers c ON c.id=ag.customer_id
                         LEFT JOIN workspaces w ON w.id=ag.workspace_id
                         LEFT JOIN branches b ON b.id=ag.branch_id`;
const extensionsByMime = {
  'application/pdf': new Set(['.pdf']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/png': new Set(['.png']),
};
const attachmentUpload = multer({
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname || '').toLowerCase();
    if (!extensionsByMime[file.mimetype]?.has(extension)) {
      return callback(Object.assign(new Error('Attachments must be PDF, JPG, JPEG or PNG files.'), { status: 400 }));
    }
    callback(null, true);
  },
});

function agreementScope(user, alias, params) {
  if (user.role === 'SUPER_ADMIN') return 'TRUE';
  if (user.role === 'CUSTOMER') {
    params.push(user.id);
    return `EXISTS (SELECT 1 FROM customers scoped_customer WHERE scoped_customer.id=${alias}.customer_id AND scoped_customer.user_id=$${params.length})`;
  }
  params.push(user.branch_id);
  return `${alias}.branch_id=$${params.length}`;
}

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) &&
    !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) &&
    new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function frontendBaseUrl() {
  const configured = process.env.FRONTEND_URL ||
    process.env.NEXT_PUBLIC_APP_URL ||
    String(process.env.CORS_ORIGIN || '').split(',')[0] ||
    'http://localhost:3000';
  return configured.trim().replace(/\/+$/, '');
}

function formatEmailDate(value) {
  return value
    ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : 'Ongoing';
}

async function sendAgreementInvitation(agreement) {
  if (!agreement.customer_email) {
    return { sent: false, error: 'The selected customer does not have an email address.' };
  }
  const { token, tokenHash } = createSigningToken();
  const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
  await pool.query(
    'INSERT INTO agreement_signing_tokens(token_hash,agreement_id,expires_at) VALUES($1,$2,$3)',
    [tokenHash, agreement.id, expiresAt]
  );
  const statusResult = await pool.query(
    `UPDATE agreements SET status='SENT',updated_at=NOW()
     WHERE id=$1 AND status IN ('DRAFT','SENT') AND customer_signed_at IS NULL
     RETURNING id`,
    [agreement.id]
  );
  if (!statusResult.rowCount) {
    await pool.query('DELETE FROM agreement_signing_tokens WHERE token_hash=$1', [tokenHash]);
    return { sent: false, error: 'This agreement can no longer be sent for customer acceptance.' };
  }

  try {
    const { sendAgreementInvitationEmail } = require('../utils/mailer');
    const pdf = await generateAgreementPdf(agreement);
    await sendAgreementInvitationEmail({
      email: agreement.customer_email,
      customerName: agreement.customer_name,
      agreementNumber: agreement.agreement_number,
      branchName: agreement.branch_name,
      workspaceName: agreement.workspace_name,
      serviceDescription: agreement.service_description,
      startDate: formatEmailDate(agreement.start_date),
      endDate: formatEmailDate(agreement.end_date),
      contractValue: agreement.contract_value,
      depositAmount: agreement.deposit_amount,
      signingUrl: `${frontendBaseUrl()}/agreement-response/${token}`,
      expiresAt: formatEmailDate(expiresAt),
      pdf,
    });
    return { sent: true };
  } catch (error) {
    console.error(`Could not send agreement ${agreement.agreement_number} invitation:`, error.message);
    await pool.query('DELETE FROM agreement_signing_tokens WHERE token_hash=$1', [tokenHash]);
    await pool.query(
      `UPDATE agreements SET status='DRAFT',updated_at=NOW()
       WHERE id=$1 AND status='SENT' AND customer_signed_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM agreement_signing_tokens
           WHERE agreement_id=$1 AND used_at IS NULL AND expires_at>NOW()
         )`,
      [agreement.id]
    );
    return {
      sent: false,
      error: error.message.includes('SMTP is not configured')
        ? error.message
        : 'Agreement was saved, but its invitation email could not be delivered. Check SMTP configuration and retry.',
    };
  }
}

router.get('/', ah(async (req, res) => {
  const params = [];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `${agreementSelect} WHERE ${scope} ORDER BY ag.created_at DESC`,
    params
  );
  const rows = result.rows.map((row) => ({
    ...row,
    customer: row.customer_name,
    branch: row.branch_name,
    date: row.start_date ? String(row.start_date).slice(0, 10) : '',
    amount: `₹${Number(row.contract_value || 0).toLocaleString('en-IN')}`,
  }));
  res.json({ data: rows });
}));

router.get('/:id/attachments', ah(async (req, res) => {
  const params = [req.params.id];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `SELECT attachment.id, attachment.file_name, attachment.mime_type, attachment.file_size,
            attachment.document_type, attachment.uploaded_at
     FROM agreement_attachments attachment
     JOIN agreements ag ON ag.id=attachment.agreement_id
     WHERE ag.id=$1 AND ${scope}
     ORDER BY attachment.uploaded_at`,
    params
  );
  res.json({ data: result.rows });
}));

router.get('/:id/attachments/:attachmentId', ah(async (req, res) => {
  const params = [req.params.id, req.params.attachmentId];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `SELECT attachment.file_name, attachment.mime_type, attachment.file_data
     FROM agreement_attachments attachment
     JOIN agreements ag ON ag.id=attachment.agreement_id
     WHERE ag.id=$1 AND attachment.id=$2 AND ${scope}`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Agreement attachment not found.' });
  const attachment = result.rows[0];
  res.setHeader('Content-Type', attachment.mime_type);
  res.setHeader('Content-Disposition', `attachment; filename="${path.basename(attachment.file_name).replace(/["\\]/g, '_')}"`);
  res.send(attachment.file_data);
}));

router.get('/:id/pdf', ah(async (req, res) => {
  const params = [req.params.id];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `${agreementSelect} WHERE ag.id=$1 AND ${scope}`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Agreement not found.' });
  const pdfBuffer = await generateAgreementPdf(result.rows[0]);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename=agreement-${result.rows[0].agreement_number}.pdf`);
  res.send(pdfBuffer);
}));

router.get('/defaults', allowRoles(...staffRoles), ah(async (req, res) => {
  const branchId = String(req.query.branchId || '');
  if (!uuidPattern.test(branchId)) return res.status(400).json({ error: 'A valid branch is required.' });
  if (req.user.role !== 'SUPER_ADMIN' && String(req.user.branch_id) !== branchId) {
    return res.status(403).json({ error: 'You cannot view agreement defaults for this branch.' });
  }
  const result = await pool.query(
    "SELECT data->>'agreementTermsAndConditions' AS terms FROM settings WHERE branch_id=$1 LIMIT 1",
    [branchId]
  );
  res.json({ data: { termsAndConditions: result.rows[0]?.terms ?? null } });
}));

router.patch('/defaults', allowRoles(...staffRoles), ah(async (req, res) => {
  const branchId = String(req.body.branchId || '');
  const termsAndConditions = typeof req.body.termsAndConditions === 'string' ? req.body.termsAndConditions : '';
  if (!uuidPattern.test(branchId)) return res.status(400).json({ error: 'A valid branch is required.' });
  if (req.user.role !== 'SUPER_ADMIN' && String(req.user.branch_id) !== branchId) {
    return res.status(403).json({ error: 'You cannot update agreement defaults for this branch.' });
  }
  if (termsAndConditions.length > 10000) {
    return res.status(400).json({ error: 'Terms and conditions cannot exceed 10,000 characters.' });
  }
  const result = await pool.query(
    `INSERT INTO settings(branch_id,settings_key,data,updated_by)
     VALUES($1,'branch',jsonb_build_object('agreementTermsAndConditions',$2),$3)
     ON CONFLICT(branch_id) DO UPDATE
     SET data=COALESCE(settings.data,'{}'::jsonb)||EXCLUDED.data,
         updated_by=EXCLUDED.updated_by,updated_at=NOW()
     RETURNING data->>'agreementTermsAndConditions' AS terms`,
    [branchId, termsAndConditions, req.user.id]
  );
  res.json({ data: { termsAndConditions: result.rows[0].terms } });
}));

router.get('/:id', ah(async (req, res) => {
  const params = [req.params.id];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `${agreementSelect} WHERE ag.id=$1 AND ${scope}`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Agreement not found.' });
  res.json({ data: result.rows[0] });
}));

router.post('/', allowRoles(...staffRoles), ah(async (req, res) => {
  const user = req.user;
  const {
    customerId,
    branchId,
    workspaceId,
    serviceDescription,
    startDate,
    endDate,
    contractValue,
    depositAmount = 0,
    items: requestedItems,
    terms,
  } = req.body;
  const branch = user.role === 'SUPER_ADMIN' ? branchId : user.branch_id;
  if (!uuidPattern.test(String(branch || '')) || !uuidPattern.test(String(customerId || ''))) {
    return res.status(400).json({ error: 'Select a valid branch and customer.' });
  }
  if (!isValidDate(startDate) || (endDate && !isValidDate(endDate))) {
    return res.status(400).json({ error: 'Enter valid agreement start and end dates.' });
  }
  if (endDate && endDate < startDate) {
    return res.status(400).json({ error: 'Agreement end date must be on or after the start date.' });
  }
  if (requestedItems !== undefined && !Array.isArray(requestedItems)) {
    return res.status(400).json({ error: 'Agreement items must be an array.' });
  }
  const agreementItemsInput = Array.isArray(requestedItems) ? requestedItems : [];
  let agreementItems = [];
  if (agreementItemsInput.length) {
    const inventoryIds = [...new Set(agreementItemsInput.map((item) => String(item?.inventoryItemId || '')))];
    if (inventoryIds.some((id) => !uuidPattern.test(id))) {
      return res.status(400).json({ error: 'Every agreement item must reference a valid inventory item.' });
    }
    const inventoryResult = await pool.query(
      `SELECT inventory_item_id AS id,name,description,hsn_sac,rate,unit,tax_percent
       FROM branch_inventory_items
       WHERE branch_id=$1 AND inventory_item_id=ANY($2::uuid[])
         AND is_active=TRUE AND sellable=TRUE`,
      [branch, inventoryIds]
    );
    if (inventoryResult.rowCount !== inventoryIds.length) {
      return res.status(400).json({ error: 'One or more selected products are unavailable in this branch.' });
    }
    const inventoryById = new Map(inventoryResult.rows.map((item) => [item.id, item]));
    agreementItems = agreementItemsInput.map((line) => {
      const inventoryItem = inventoryById.get(String(line.inventoryItemId));
      const quantity = Number(line.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1000000) {
        throw Object.assign(new Error('Agreement item quantities must be greater than zero.'), { status: 400 });
      }
      const unitRate = Number(inventoryItem.rate);
      const taxPercent = Number(inventoryItem.tax_percent);
      const subtotal = Number((unitRate * quantity).toFixed(2));
      const taxAmount = Number((subtotal * taxPercent / 100).toFixed(2));
      return {
        inventoryItemId: inventoryItem.id,
        name: inventoryItem.name,
        description: inventoryItem.description,
        hsn_sac: inventoryItem.hsn_sac,
        unit: inventoryItem.unit,
        quantity,
        unitRate,
        taxPercent,
        subtotal,
        taxAmount,
        total: Number((subtotal + taxAmount).toFixed(2)),
      };
    });
  }
  const itemSubtotal = Number(agreementItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  const itemTax = Number(agreementItems.reduce((sum, item) => sum + item.taxAmount, 0).toFixed(2));
  const value = agreementItems.length ? itemSubtotal : Number(contractValue);
  const deposit = Number(depositAmount);
  if (!Number.isFinite(value) || value < 0 || value > 9999999999.99 ||
      !Number.isFinite(deposit) || deposit < 0 || deposit > 9999999999.99) {
    return res.status(400).json({ error: 'Contract value and security deposit must be valid non-negative amounts.' });
  }
  const selectedProductDescription = agreementItems.map((item) =>
    `${item.name} (${item.quantity} ${item.unit}${item.quantity === 1 ? '' : 's'})`
  ).join(', ');
  const extraDescription = String(serviceDescription || '').trim();
  const description = [selectedProductDescription, extraDescription].filter(Boolean).join(' — ');
  const agreementTerms = String(terms || '').trim();
  if (!description || description.length > 500) {
    return res.status(400).json({ error: 'Enter a workspace or service description (500 characters or fewer).' });
  }
  if (!agreementTerms || agreementTerms.length > 10000) {
    return res.status(400).json({ error: 'Agreement terms are required and cannot exceed 10,000 characters.' });
  }
  const branchResult = await pool.query('SELECT id,name FROM branches WHERE id=$1 AND is_active=TRUE', [branch]);
  if (!branchResult.rowCount) return res.status(400).json({ error: 'Select an active branch for the agreement.' });
  const customerResult = await pool.query(
    `SELECT id,full_name,company_name,email,address
     FROM customers WHERE id=$1 AND ($2='SUPER_ADMIN' OR branch_id=$3)`,
    [customerId, user.role, branch]
  );
  if (!customerResult.rowCount) return res.status(404).json({ error: 'Select a customer you are authorized to use.' });
  let workspaceName = null;
  if (workspaceId) {
    if (!uuidPattern.test(String(workspaceId))) return res.status(400).json({ error: 'Select a valid workspace.' });
    const workspaceResult = await pool.query(
      'SELECT id,name FROM workspaces WHERE id=$1 AND branch_id=$2 AND is_active=TRUE',
      [workspaceId, branch]
    );
    if (!workspaceResult.rowCount) return res.status(404).json({ error: 'Workspace not found for the selected branch.' });
    workspaceName = workspaceResult.rows[0].name;
  }

  const branchName = branchResult.rows[0].name;
  const { getQuotationNumberPrefix } = require('../utils/quotationBranchDetails');
  const prefix = getQuotationNumberPrefix(branchName);
  const agreementNumber = `${prefix}-AG-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const inserted = await pool.query(
    `INSERT INTO agreements(
       agreement_number,customer_id,branch_id,workspace_id,start_date,end_date,service_description,items,
       contract_value,deposit_amount,status,terms,created_by
     )
     VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,'DRAFT',$11,$12)
     RETURNING id`,
    [
      agreementNumber,
      customerId,
      branch,
      workspaceId || null,
      startDate,
      endDate || null,
      description,
      JSON.stringify(agreementItems),
      value,
      deposit,
      agreementTerms,
      user.id,
    ]
  );
  const agreementResult = await pool.query(
    `${agreementSelect} WHERE ag.id=$1`,
    [inserted.rows[0].id]
  );
  const agreement = agreementResult.rows[0];
  agreement.items = agreementItems;
  agreement.tax_amount = itemTax;
  agreement.total_amount = Number((value + itemTax).toFixed(2));
  const returnedAgreement = { ...agreement, workspace_name: workspaceName || agreement.workspace_name };
  res.status(201).json({
    data: returnedAgreement,
    invitation: { sent: false, pending: Boolean(agreement.customer_email) },
  });
  setImmediate(async () => {
    try {
      const invitation = await sendAgreementInvitation(agreement);
      if (!invitation.sent) {
        console.warn(`Agreement ${agreement.agreement_number} invitation was not sent: ${invitation.error}`);
      }
    } catch (error) {
      console.error(`Could not send agreement ${agreement.agreement_number} invitation:`, error.message);
    } finally {
      await liveChanges.publish(pool);
    }
  });
}));

router.post('/:id/send-invitation', allowRoles(...staffRoles), ah(async (req, res) => {
  const params = [req.params.id];
  const scope = agreementScope(req.user, 'ag', params);
  const result = await pool.query(
    `${agreementSelect} WHERE ag.id=$1 AND ${scope}`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Agreement not found.' });
  const agreement = result.rows[0];
  if (agreement.status === 'ACCEPTED' || agreement.customer_signed_at) {
    return res.status(409).json({ error: 'This agreement has already been accepted.' });
  }
  const invitation = await sendAgreementInvitation(agreement);
  if (!invitation.sent) return res.status(502).json({ error: invitation.error });
  res.json({ data: { id: agreement.id, status: 'SENT', sent: true } });
}));

router.post('/:id/accept', allowRoles('CUSTOMER'), attachmentUpload.array('files', 5), ah(async (req, res) => {
  const acceptance = await acceptAgreement({
    agreementId: req.params.id,
    customerUserId: req.user.id,
    submission: req.body,
    files: req.files || [],
  });
  res.json({ data: acceptance });
}));

router.patch('/:id/status', allowRoles(...staffRoles), ah(async (req, res) => {
  const normalized = String(req.body.status || '').toUpperCase();
  if (!validStatus.has(normalized)) return res.status(400).json({ error: 'Invalid agreement status.' });
  if (normalized === 'ACCEPTED') {
    return res.status(400).json({ error: 'Customers must accept agreements through the signed acceptance flow.' });
  }
  const params = [req.params.id, normalized];
  let scope = 'TRUE';
  if (req.user.role !== 'SUPER_ADMIN') {
    params.push(req.user.branch_id);
    scope = `branch_id=$${params.length}`;
  }
  const result = await pool.query(
    `UPDATE agreements SET status=$2,updated_at=NOW()
     WHERE id=$1 AND ${scope} AND customer_signed_at IS NULL
     RETURNING *`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Agreement not found or already signed.' });
  res.json({ data: result.rows[0] });
}));

router.patch('/:id', allowRoles(...staffRoles), ah(async (req, res) => {
  const { contractValue, depositAmount, startDate, endDate, serviceDescription, terms } = req.body;
  const hasEndDate = Object.prototype.hasOwnProperty.call(req.body, 'endDate');
  const value = contractValue === undefined ? null : Number(contractValue);
  const deposit = depositAmount === undefined ? null : Number(depositAmount);
  if (value !== null && (!Number.isFinite(value) || value < 0)) {
    return res.status(400).json({ error: 'Contract value must be a non-negative amount.' });
  }
  if (deposit !== null && (!Number.isFinite(deposit) || deposit < 0)) {
    return res.status(400).json({ error: 'Security deposit must be a non-negative amount.' });
  }
  if (startDate !== undefined && startDate !== null && !isValidDate(startDate)) {
    return res.status(400).json({ error: 'Enter a valid agreement start date.' });
  }
  if (endDate !== undefined && endDate !== null && !isValidDate(endDate)) {
    return res.status(400).json({ error: 'Enter a valid agreement end date.' });
  }
  const params = [req.params.id, value, deposit, startDate ?? null, endDate ?? null,
    serviceDescription === undefined ? null : String(serviceDescription).trim(),
    terms === undefined ? null : String(terms).trim()];
  let scope = 'TRUE';
  if (req.user.role !== 'SUPER_ADMIN') {
    params.push(req.user.branch_id);
    scope = `branch_id=$${params.length}`;
  }
  params.push(hasEndDate);
  const hasEndDateParameter = params.length;
  const result = await pool.query(
    `UPDATE agreements
     SET contract_value=COALESCE($2,contract_value),
         deposit_amount=COALESCE($3,deposit_amount),
         start_date=COALESCE($4,start_date),
         end_date=CASE WHEN $${hasEndDateParameter} THEN $5 ELSE end_date END,
         service_description=COALESCE($6,service_description),
         terms=COALESCE($7,terms),
         updated_at=NOW()
     WHERE id=$1 AND ${scope} AND status='DRAFT' AND customer_signed_at IS NULL
     RETURNING *`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Draft agreement not found or it has already been sent.' });
  res.json({ data: result.rows[0] });
}));

module.exports = router;
