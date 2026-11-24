const pool = require('../models/database.model');
const { notifyBranchAdmins } = require('../utils/inAppNotifications');
const { validateSigningSubmission } = require('../utils/agreementSigning');

async function acceptAgreement({ agreementId, tokenHash, customerUserId, submission, files }) {
  const validation = validateSigningSubmission(submission, files);
  if (validation.error) throw Object.assign(new Error(validation.error), { status: 400 });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const agreementResult = await client.query(
      `SELECT ag.id, ag.status, ag.customer_signed_at, ag.branch_id, ag.agreement_number,
              c.user_id AS customer_user_id, c.full_name AS customer_name
       FROM agreements ag
       JOIN customers c ON c.id=ag.customer_id
       WHERE ag.id=$1
       FOR UPDATE OF ag`,
      [agreementId]
    );
    if (!agreementResult.rowCount) throw Object.assign(new Error('Agreement not found.'), { status: 404 });
    const agreement = agreementResult.rows[0];
    if (customerUserId && String(agreement.customer_user_id) !== String(customerUserId)) {
      throw Object.assign(new Error('This agreement does not belong to your customer account.'), { status: 403 });
    }

    if (tokenHash) {
      const tokenResult = await client.query(
        `SELECT token_hash FROM agreement_signing_tokens
         WHERE token_hash=$1 AND agreement_id=$2 AND used_at IS NULL AND expires_at > NOW()
         FOR UPDATE`,
        [tokenHash, agreementId]
      );
      if (!tokenResult.rowCount) {
        throw Object.assign(new Error('This signing link is invalid, expired, or already used.'), { status: 410 });
      }
    }

    if (agreement.status !== 'SENT' || agreement.customer_signed_at) {
      throw Object.assign(new Error('This agreement is no longer waiting for customer acceptance.'), { status: 409 });
    }

    const { fullName, location, latitude, longitude, documents } = validation.value;
    const updated = await client.query(
      `UPDATE agreements
       SET status='ACCEPTED',
           customer_signed_name=$2,
           customer_signed_at=NOW(),
           customer_consented_at=NOW(),
           customer_sign_location=$3,
           customer_sign_latitude=$4,
           customer_sign_longitude=$5,
           updated_at=NOW()
       WHERE id=$1 AND status='SENT' AND customer_signed_at IS NULL
       RETURNING customer_signed_at`,
      [agreementId, fullName, location, latitude, longitude]
    );
    if (!updated.rowCount) {
      throw Object.assign(new Error('This agreement has already been accepted.'), { status: 409 });
    }

    for (const { file, documentType } of documents) {
      await client.query(
        `INSERT INTO agreement_attachments(agreement_id,file_name,mime_type,file_size,file_data,document_type)
         VALUES($1,$2,$3,$4,$5,$6)`,
        [agreementId, file.originalname, file.mimetype, file.size, file.buffer, documentType]
      );
    }
    await client.query(
      'UPDATE agreement_signing_tokens SET used_at=NOW() WHERE agreement_id=$1 AND used_at IS NULL',
      [agreementId]
    );
    await notifyBranchAdmins(
      client,
      agreement.branch_id,
      'Agreement accepted by customer',
      `${fullName} accepted agreement ${agreement.agreement_number} and attached ${files.length} supporting document${files.length === 1 ? '' : 's'}.`
    );
    await client.query('COMMIT');
    return {
      status: 'ACCEPTED',
      agreementNumber: agreement.agreement_number,
      fullName,
      signedAt: updated.rows[0].customer_signed_at,
      attachmentCount: files.length,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { acceptAgreement };
