const router = require('express').Router();
const { randomUUID } = require('crypto');
const multer = require('multer');
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');
const {
  createRazorpayOrder,
  decryptSecret,
  encryptSecret,
  getBranchRazorpayCredentials,
  verifyRazorpayPayment,
} = require('../utils/razorpay');

const administrators = ['SUPER_ADMIN', 'BRANCH_ADMIN'];
const CONTACT_UNLOCK_PRICE_INR = 1;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const categoryImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, callback) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)) {
      return callback(new Error('Upload a JPG, PNG, or WebP image.'));
    }
    callback(null, true);
  },
});

function cleanText(value, field, maxLength, { required = false, nullable = false } = {}) {
  if (value === undefined) {
    if (required) throw new Error(`${field} is required.`);
    return undefined;
  }
  if (value === null && nullable) return null;
  if (typeof value !== 'string') throw new Error(`${field} must be text.`);
  const text = value.trim();
  if (required && !text) throw new Error(`${field} is required.`);
  if (text.length > maxLength) throw new Error(`${field} must be ${maxLength} characters or fewer.`);
  return text || (nullable ? null : '');
}

function readProviderInput(body = {}, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) body = {};
  const fields = {
    name: ['name', 180],
    category: ['category', 100],
    description: ['description', 10000],
    phone: ['phone', 40],
    email: ['email', 255],
    website: ['website', 500],
    serviceArea: ['serviceArea', 180],
  };
  const values = {};
  for (const [key, [label, maxLength]] of Object.entries(fields)) {
    if (partial && body[key] === undefined) continue;
    const value = body[key] === undefined && !['name', 'category'].includes(key) ? null : body[key];
    values[key] = cleanText(value, label, maxLength, {
      required: ['name', 'category'].includes(key),
      nullable: !['name', 'category'].includes(key),
    });
  }
  if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) {
    throw new Error('Enter a valid email address.');
  }
  if (values.website && !/^https?:\/\/\S+$/i.test(values.website)) {
    throw new Error('Website must start with http:// or https://.');
  }
  return values;
}

function getBranchScope(user, firstParam = 1) {
  if (user.role === 'SUPER_ADMIN') return { sql: '', params: [] };
  return { sql: ` AND (service.branch_id IS NULL OR service.branch_id = $${firstParam})`, params: [user.branch_id] };
}

function serializeProvider(provider, canAccessContacts) {
  return {
    id: provider.id,
    name: provider.name,
    category: provider.category,
    description: provider.description,
    phone: canAccessContacts ? provider.phone : null,
    email: canAccessContacts ? provider.email : null,
    website: canAccessContacts ? provider.website : null,
    hasPhone: Boolean(provider.phone),
    hasEmail: Boolean(provider.email),
    hasWebsite: Boolean(provider.website),
    hasContactDetails: Boolean(provider.phone || provider.email || provider.website),
    contactUnlocked: canAccessContacts,
    contactUnlockPrice: CONTACT_UNLOCK_PRICE_INR,
    service_area: provider.service_area,
    branch_id: provider.branch_id,
    branch_name: provider.branch_name,
    is_active: provider.is_active,
    created_at: provider.created_at,
    updated_at: provider.updated_at,
  };
}

router.get('/categories', ah(async (req, res) => {
  const result = await pool.query(
    `SELECT id, name, description, image_mime_type, image_data, created_at
     FROM service_categories ORDER BY LOWER(name)`
  );
  res.json({
    data: result.rows.map((category) => ({
      id: category.id,
      name: category.name,
      description: category.description,
      imageMimeType: category.image_mime_type,
      imageData: `data:${category.image_mime_type};base64,${category.image_data.toString('base64')}`,
      createdAt: category.created_at,
    })),
  });
}));

router.post('/categories', allowRoles(...administrators), (req, res, next) => {
  categoryImageUpload.single('image')(req, res, (error) => {
    if (!error) return next();
    const status = error instanceof multer.MulterError ? 400 : 415;
    return res.status(status).json({ error: error.message || 'Category image could not be uploaded.' });
  });
}, ah(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
  const image = req.file;
  if (!name || name.length > 100) {
    return res.status(400).json({ error: 'Category name is required and must be 100 characters or fewer.' });
  }
  if (description.length > 500) {
    return res.status(400).json({ error: 'Category description must be 500 characters or fewer.' });
  }
  if (!image) return res.status(400).json({ error: 'Select a category image.' });
  const signatures = {
    'image/jpeg': image.buffer.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
    'image/png': image.buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    'image/webp': image.buffer.subarray(0, 12).toString('ascii').startsWith('RIFF') &&
      image.buffer.subarray(8, 12).toString('ascii') === 'WEBP',
  };
  if (!signatures[image.mimetype]) {
    return res.status(400).json({ error: 'The uploaded file is not a valid JPG, PNG, or WebP image.' });
  }
  try {
    const duplicate = await pool.query(
      'SELECT id FROM service_categories WHERE LOWER(name) = LOWER($1) LIMIT 1',
      [name]
    );
    if (duplicate.rowCount) {
      return res.status(409).json({ error: 'A service category with this name already exists.' });
    }
    const result = await pool.query(
      `INSERT INTO service_categories (name, description, image_mime_type, image_data, created_by)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, name, description, image_mime_type, image_data, created_at`,
      [name, description, image.mimetype, image.buffer, req.user.id]
    );
    const category = result.rows[0];
    return res.status(201).json({
      data: {
        id: category.id,
        name: category.name,
        description: category.description,
        imageMimeType: category.image_mime_type,
        imageData: `data:${category.image_mime_type};base64,${category.image_data.toString('base64')}`,
        createdAt: category.created_at,
      },
    });
  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({ error: 'A service category with this name already exists.' });
    }
    throw error;
  }
}));

router.get('/', ah(async (req, res) => {
  const isAdministrator = administrators.includes(req.user.role);
  const includeInactive = isAdministrator && req.query.includeInactive === 'true';
  const scope = getBranchScope(req.user, 2);
  const result = await pool.query(
    `SELECT service.id, service.name, service.category, service.description,
            service.phone, service.email, service.website, service.service_area,
            service.branch_id, branch.name AS branch_name, service.is_active,
            service.created_at, service.updated_at,
            COALESCE(contact_access.unlocked, FALSE) AS has_paid_access
     FROM other_services service
     LEFT JOIN branches branch ON branch.id = service.branch_id
     LEFT JOIN LATERAL (
       SELECT TRUE AS unlocked
       FROM other_service_contact_unlocks unlock
       WHERE unlock.service_id = service.id
         AND unlock.user_id = $1
         AND unlock.status = 'PAID'
       LIMIT 1
     ) contact_access ON TRUE
     WHERE ${includeInactive ? 'TRUE' : 'service.is_active = TRUE'}${scope.sql}
     ORDER BY LOWER(service.category), LOWER(service.name)`,
    [req.user.id, ...scope.params]
  );
  res.json({
    data: result.rows.map((provider) => serializeProvider(
      provider,
      isAdministrator || provider.has_paid_access,
    )),
  });
}));

router.post('/:id/contact-unlock/order', allowRoles('CUSTOMER'), ah(async (req, res) => {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid service ID.' });
  const serviceResult = await pool.query(
    `SELECT id, name, branch_id, phone, email, website
     FROM other_services
     WHERE id = $1 AND is_active = TRUE
       AND (branch_id IS NULL OR branch_id = $2)`,
    [req.params.id, req.user.branch_id]
  );
  if (!serviceResult.rowCount) return res.status(404).json({ error: 'Service provider not found.' });
  const provider = serviceResult.rows[0];
  if (!provider.phone && !provider.email && !provider.website) {
    return res.status(409).json({ error: 'This provider has not shared contact details yet.' });
  }

  const accessResult = await pool.query(
    `SELECT id FROM other_service_contact_unlocks
     WHERE user_id = $1 AND service_id = $2 AND status = 'PAID'
     LIMIT 1`,
    [req.user.id, provider.id]
  );
  if (accessResult.rowCount) {
    return res.json({
      data: {
        alreadyUnlocked: true,
        provider: serializeProvider(provider, true),
      },
    });
  }

  const branchId = provider.branch_id || req.user.branch_id;
  if (!branchId) {
    return res.status(503).json({ error: 'Online contact unlock payments are not configured for this service.' });
  }
  const credentials = await getBranchRazorpayCredentials(branchId);
  if (!credentials) {
    return res.status(503).json({ error: 'Online payments are not configured for this service branch.' });
  }

  const unlockId = randomUUID();
  const amountPaise = CONTACT_UNLOCK_PRICE_INR * 100;
  const order = await createRazorpayOrder(credentials, {
    amount: amountPaise,
    receipt: `svc-${unlockId.replace(/-/g, '').slice(0, 24)}`,
    notes: {
      purpose: 'provider_contact_unlock',
      contactUnlockId: unlockId,
      serviceId: provider.id,
      userId: req.user.id,
    },
  });
  await pool.query(
    `INSERT INTO other_service_contact_unlocks
       (id, user_id, service_id, amount, gateway_order_id, gateway_key_id, gateway_key_secret_encrypted)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      unlockId,
      req.user.id,
      provider.id,
      CONTACT_UNLOCK_PRICE_INR,
      order.id,
      credentials.keyId,
      encryptSecret(credentials.keySecret),
    ]
  );
  res.status(201).json({
    data: {
      unlockId,
      orderId: order.id,
      keyId: credentials.keyId,
      amount: amountPaise,
      currency: 'INR',
      providerName: provider.name,
    },
  });
}));

router.post('/:id/contact-unlock/verify', allowRoles('CUSTOMER'), ah(async (req, res) => {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid service ID.' });
  const { unlockId, orderId, paymentId, signature } = req.body || {};
  if (!uuidPattern.test(String(unlockId || '')) || !orderId || !paymentId || !signature) {
    return res.status(400).json({ error: 'Payment verification details are incomplete.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query(
      `SELECT unlock.*, service.id AS service_id, service.name, service.category,
              service.description, service.phone, service.email, service.website,
              service.service_area, service.branch_id,
              branch.name AS branch_name, service.is_active,
              service.created_at, service.updated_at
       FROM other_service_contact_unlocks unlock
       JOIN other_services service ON service.id = unlock.service_id
       LEFT JOIN branches branch ON branch.id = service.branch_id
       WHERE unlock.id = $1 AND unlock.service_id = $2
         AND unlock.user_id = $3 AND unlock.gateway_order_id = $4
       FOR UPDATE OF unlock`,
      [unlockId, req.params.id, req.user.id, orderId]
    );
    if (!result.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Contact unlock payment was not found.' });
    }

    const unlock = result.rows[0];
    if (unlock.status !== 'PAID') {
      if (unlock.status !== 'PENDING') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This contact unlock payment is no longer pending.' });
      }
      const verified = await verifyRazorpayPayment({
        keyId: unlock.gateway_key_id,
        keySecret: decryptSecret(unlock.gateway_key_secret_encrypted),
      }, {
        orderId,
        paymentId,
        signature,
        amount: Math.round(Number(unlock.amount) * 100),
      });
      if (!verified) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Razorpay could not verify this payment. Contact details remain locked.' });
      }
      await client.query(
        `UPDATE other_service_contact_unlocks
         SET status = 'PAID', gateway_payment_id = $2,
             gateway_key_secret_encrypted = NULL, paid_at = NOW(), updated_at = NOW()
         WHERE id = $1`,
        [unlock.id, paymentId]
      );
    }

    await client.query('COMMIT');
    const { id, ...provider } = unlock;
    res.json({
      success: true,
      data: {
        provider: serializeProvider({
          ...provider,
          id: unlock.service_id,
        }, true),
      },
    });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

router.post('/', allowRoles(...administrators), ah(async (req, res) => {
  const body = req.body || {};
  let values;
  try {
    values = readProviderInput(body);
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  const branchId = req.user.role === 'SUPER_ADMIN'
    ? (body.branchId || null)
    : req.user.branch_id;
  if (branchId && !uuidPattern.test(String(branchId))) {
    return res.status(400).json({ error: 'Select a valid branch.' });
  }
  if (branchId) {
    const branch = await pool.query('SELECT id FROM branches WHERE id = $1 AND is_active = TRUE', [branchId]);
    if (!branch.rowCount) return res.status(400).json({ error: 'The selected branch is not active.' });
  }

  const result = await pool.query(
    `INSERT INTO other_services
       (name, category, description, phone, email, website, service_area, branch_id, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     RETURNING *`,
    [
      values.name,
      values.category,
      values.description,
      values.phone,
      values.email,
      values.website,
      values.serviceArea,
      branchId,
      req.user.id,
    ]
  );
  res.status(201).json({ data: result.rows[0] });
}));

router.patch('/:id', allowRoles(...administrators), ah(async (req, res) => {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid service ID.' });

  const body = req.body || {};
  let values;
  try {
    values = readProviderInput(body, { partial: true });
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }
  if (body.isActive !== undefined && typeof body.isActive !== 'boolean') {
    return res.status(400).json({ error: 'isActive must be true or false.' });
  }
  if (req.user.role === 'SUPER_ADMIN' && body.branchId !== undefined &&
      body.branchId !== null && !uuidPattern.test(String(body.branchId))) {
    return res.status(400).json({ error: 'Select a valid branch.' });
  }
  if (req.user.role === 'SUPER_ADMIN' && body.branchId) {
    const branch = await pool.query('SELECT id FROM branches WHERE id = $1 AND is_active = TRUE', [body.branchId]);
    if (!branch.rowCount) return res.status(400).json({ error: 'The selected branch is not active.' });
  }

  const columns = {
    name: 'name',
    category: 'category',
    description: 'description',
    phone: 'phone',
    email: 'email',
    website: 'website',
    serviceArea: 'service_area',
  };
  const updates = [];
  const params = [req.params.id];
  for (const [key, column] of Object.entries(columns)) {
    if (values[key] === undefined) continue;
    params.push(values[key]);
    updates.push(`${column} = $${params.length}`);
  }
  if (req.user.role === 'SUPER_ADMIN' && body.branchId !== undefined) {
    params.push(body.branchId || null);
    updates.push(`branch_id = $${params.length}`);
  }
  if (body.isActive !== undefined) {
    params.push(body.isActive);
    updates.push(`is_active = $${params.length}`);
  }
  if (!updates.length) return res.status(400).json({ error: 'Provide at least one field to update.' });

  let scopeClause = '';
  if (req.user.role !== 'SUPER_ADMIN') {
    params.push(req.user.branch_id);
    scopeClause = ` AND branch_id = $${params.length}`;
  }
  const result = await pool.query(
    `UPDATE other_services SET ${updates.join(', ')}, updated_at = NOW()
     WHERE id = $1${scopeClause} RETURNING *`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Service provider not found.' });
  res.json({ data: result.rows[0] });
}));

router.delete('/:id', allowRoles(...administrators), ah(async (req, res) => {
  if (!uuidPattern.test(req.params.id)) return res.status(400).json({ error: 'Invalid service ID.' });
  const params = [req.params.id];
  const scopeClause = req.user.role === 'SUPER_ADMIN' ? '' : ' AND branch_id = $2';
  if (req.user.role !== 'SUPER_ADMIN') params.push(req.user.branch_id);
  const result = await pool.query(
    `UPDATE other_services SET is_active = FALSE, updated_at = NOW()
     WHERE id = $1${scopeClause} RETURNING id`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Service provider not found.' });
  res.json({ success: true });
}));

module.exports = router;
module.exports.getBranchScope = getBranchScope;
module.exports.readProviderInput = readProviderInput;
module.exports.serializeProvider = serializeProvider;
module.exports.readProviderInput = readProviderInput;
module.exports.getBranchScope = getBranchScope;
