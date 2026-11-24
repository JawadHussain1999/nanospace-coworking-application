const router = require('express').Router();
const multer = require('multer');
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { generateAgreementPdf } = require('../utils/pdfHelper');
const { hashSigningToken } = require('../utils/agreementSigning');
const { acceptAgreement } = require('../services/agreementAcceptance');
const liveChanges = require('../utils/liveChanges');

const extensionsByMime = {
  'application/pdf': new Set(['.pdf']),
  'image/jpeg': new Set(['.jpg', '.jpeg']),
  'image/png': new Set(['.png']),
};
const upload = multer({
  limits: { fileSize: 10 * 1024 * 1024, files: 5 },
  fileFilter: (req, file, callback) => {
    const extension = require('path').extname(file.originalname || '').toLowerCase();
    if (!extensionsByMime[file.mimetype]?.has(extension)) {
      return callback(Object.assign(new Error('Attachments must be PDF, JPG, JPEG or PNG files.'), { status: 400 }));
    }
    callback(null, true);
  },
});

function getTokenHash(token) {
  return /^[a-f0-9]{64}$/i.test(String(token || '')) ? hashSigningToken(token) : null;
}

async function findSigningAgreement(tokenHash) {
  return pool.query(
    `SELECT t.expires_at, t.used_at,
            ag.id, ag.agreement_number, ag.branch_id, ag.workspace_id, ag.start_date, ag.end_date,
            ag.service_description, ag.contract_value, ag.deposit_amount, ag.status, ag.terms,
            ag.customer_signed_name, ag.customer_signed_at, ag.customer_sign_location,
            c.full_name AS customer_name, c.company_name, c.email AS customer_email, c.gstin, c.address AS customer_address,
            b.name AS branch_name, b.address AS branch_address, w.name AS workspace_name
     FROM agreement_signing_tokens t
     JOIN agreements ag ON ag.id=t.agreement_id
     JOIN customers c ON c.id=ag.customer_id
     LEFT JOIN branches b ON b.id=ag.branch_id
     LEFT JOIN workspaces w ON w.id=ag.workspace_id
     WHERE t.token_hash=$1
     ORDER BY t.created_at DESC
     LIMIT 1`,
    [tokenHash]
  );
}

router.get('/:token', ah(async (req, res) => {
  const tokenHash = getTokenHash(req.params.token);
  if (!tokenHash) return res.status(404).json({ error: 'Signing link is invalid or unavailable.' });
  const result = await findSigningAgreement(tokenHash);
  if (!result.rowCount) return res.status(404).json({ error: 'Signing link is invalid or unavailable.' });
  const agreement = result.rows[0];
  if (agreement.status === 'ACCEPTED' && agreement.customer_signed_at) {
    return res.json({ data: { status: 'ACCEPTED', agreement_number: agreement.agreement_number } });
  }
  if (agreement.used_at || new Date(agreement.expires_at) <= new Date() || agreement.status !== 'SENT') {
    return res.status(410).json({ error: 'This signing link has expired or is no longer available. Contact your NanoSpace branch for a new link.' });
  }
  res.json({ data: agreement });
}));

router.get('/:token/pdf', ah(async (req, res) => {
  const tokenHash = getTokenHash(req.params.token);
  if (!tokenHash) return res.status(404).json({ error: 'Signing link is invalid or unavailable.' });
  const result = await findSigningAgreement(tokenHash);
  if (!result.rowCount) return res.status(404).json({ error: 'Signing link is invalid or unavailable.' });
  const agreement = result.rows[0];
  if (agreement.status !== 'SENT' || agreement.used_at || new Date(agreement.expires_at) <= new Date()) {
    return res.status(410).json({ error: 'This agreement can no longer be reviewed through this link.' });
  }
  const pdfBuffer = await generateAgreementPdf(agreement);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename=agreement-${agreement.agreement_number}.pdf`);
  res.send(pdfBuffer);
}));

router.post('/:token/accept', upload.array('files', 5), ah(async (req, res) => {
  const tokenHash = getTokenHash(req.params.token);
  if (!tokenHash) return res.status(404).json({ error: 'Signing link is invalid or unavailable.' });
  const tokenResult = await pool.query(
    'SELECT agreement_id FROM agreement_signing_tokens WHERE token_hash=$1 AND used_at IS NULL AND expires_at>NOW()',
    [tokenHash]
  );
  if (!tokenResult.rowCount) return res.status(410).json({ error: 'This signing link is invalid, expired, or already used.' });
  const acceptance = await acceptAgreement({
    agreementId: tokenResult.rows[0].agreement_id,
    tokenHash,
    submission: req.body,
    files: req.files || [],
  });
  await liveChanges.publish(pool);
  res.json({ data: acceptance });
}));

module.exports = router;
