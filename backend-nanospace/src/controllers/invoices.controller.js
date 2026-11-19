const router = require('express').Router();
const pool = require('../models/database.model');
const ah = require('../utils/asyncHandler');
const { allowRoles } = require('../middleware/auth');
const { generateInvoicePdf } = require('../utils/pdfHelper');
const staffRoles = ['SUPER_ADMIN', 'BRANCH_ADMIN', 'RECEPTION_ADMIN'];

function getInvoiceNumberPrefix(branch) {
  const branchLabel = `${branch.code || ''} ${branch.name || ''}`.toLowerCase();
  if (branchLabel.includes('kphb')) return 'KPHB';
  if (branchLabel.includes('nanakramguda') || /\bnng\b/.test(branchLabel)) return 'NNG';
  if (branchLabel.includes('jubilee') || /\bjbls\b/.test(branchLabel)) return 'JBLS';
  if (branchLabel.includes('kokapet') || /\bkkp\b/.test(branchLabel)) return 'KKP';
  return String(branch.code || branch.name || 'INV').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toUpperCase();
}

async function getNextInvoiceNumber(db, branch) {
  const prefix = getInvoiceNumberPrefix(branch);
  const result = await db.query(
    `SELECT COALESCE(MAX(SUBSTRING(invoice_number FROM '([0-9]+)$')::BIGINT), 0) AS latest
     FROM invoices
     WHERE branch_id = $1 AND invoice_number ~ $2`,
    [branch.id, `^${prefix}-INV-[0-9]+$`]
  );
  return `${prefix}-INV-${String(Number(result.rows[0].latest) + 1).padStart(2, '0')}`;
}

async function findInvoiceBranch(branch) {
  if (!branch) return null;
  const branchValue = String(branch);
  const result = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(branchValue)
    ? await pool.query('SELECT id, name, code FROM branches WHERE id = $1', [branchValue])
    : await pool.query('SELECT id, name, code FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [branchValue]);
  return result.rows[0] || null;
}

function formatDateOnly(value) {
  if (!value) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
}

router.get('/', ah(async (req, res) => {
  const u = req.user;
  const p = [];
  let sql = `SELECT inv.*, c.full_name AS customer_name, c.company_name, c.email AS customer_email, c.phone AS customer_phone, b.name AS branch_name
             FROM invoices inv
             JOIN customers c ON c.id = inv.customer_id
             LEFT JOIN branches b ON b.id = inv.branch_id
             WHERE 1=1`;

  if (u.role === 'CUSTOMER') {
    p.push(u.id);
    sql += ` AND c.user_id=$${p.length}`;
  } else if (u.role !== 'SUPER_ADMIN') {
    p.push(u.branch_id);
    sql += ` AND inv.branch_id=$${p.length}`;
  }

  sql += ' ORDER BY inv.created_at DESC';
  const result = await pool.query(sql, p);

  const rows = result.rows.map(r => ({
    ...r,
    id: r.invoice_number || r.id,
    _id: r.id,
    customer: r.customer_name,
    branch: r.branch_name,
    date: formatDateOnly(r.issue_date),
    issued_at: r.created_at,
    amount: `₹${Number(r.total_amount || 0).toLocaleString('en-IN')}`,
  }));

  res.json({ data: rows });
}));

router.get('/next-number', allowRoles(...staffRoles), ah(async (req, res) => {
  const branchValue = req.user.role === 'SUPER_ADMIN' ? req.query.branch : req.user.branch_id;
  const branch = await findInvoiceBranch(branchValue);
  if (!branch) return res.status(400).json({ error: 'A valid branch is required to generate an invoice number.' });
  res.json({ data: { invoiceNumber: await getNextInvoiceNumber(pool, branch) } });
}));

router.get('/:id', ah(async (req, res) => {
  const result = await pool.query(
    `SELECT inv.*, c.full_name AS customer_name, c.company_name, c.email AS customer_email, c.phone AS customer_phone, b.name AS branch_name
     FROM invoices inv
     JOIN customers c ON c.id = inv.customer_id
     LEFT JOIN branches b ON b.id = inv.branch_id
     WHERE (inv.id::text = $1 OR inv.invoice_number = $1)
       AND (
         $2 = 'SUPER_ADMIN'
         OR ($2 = 'CUSTOMER' AND c.user_id = $3)
         OR ($2 NOT IN ('SUPER_ADMIN', 'CUSTOMER') AND inv.branch_id = $4)
       )`,
    [req.params.id, req.user.role, req.user.id, req.user.branch_id]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
  const r = result.rows[0];
  res.json({
    data: {
      ...r,
      id: r.invoice_number || r.id,
      _id: r.id,
      customer: r.customer_name,
      branch: r.branch_name,
      date: formatDateOnly(r.issue_date),
      issued_at: r.created_at,
      amount: `₹${Number(r.total_amount || 0).toLocaleString('en-IN')}`,
    }
  });
}));

router.get('/:id/pdf', ah(async (req, res) => {
  const result = await pool.query(
    `SELECT inv.*, c.full_name AS customer_name, c.company_name, c.email AS customer_email, c.phone AS customer_phone, b.name AS branch_name
     FROM invoices inv
     JOIN customers c ON c.id = inv.customer_id
     LEFT JOIN branches b ON b.id = inv.branch_id
     WHERE (inv.id::text = $1 OR inv.invoice_number = $1)
       AND (
         $2 = 'SUPER_ADMIN'
         OR ($2 = 'CUSTOMER' AND c.user_id = $3)
         OR ($2 NOT IN ('SUPER_ADMIN', 'CUSTOMER') AND inv.branch_id = $4)
       )`,
    [req.params.id, req.user.role, req.user.id, req.user.branch_id]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
  const invoice = result.rows[0];
  const pdfBuffer = await generateInvoicePdf(invoice);
  const filename = String(invoice.invoice_number || req.params.id).replace(/[^a-zA-Z0-9_-]/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="invoice-${filename}.pdf"`);
  res.send(pdfBuffer);
}));

router.post('/', allowRoles(...staffRoles), ah(async (req, res) => {
  const u = req.user;
  const { customerId, customer, branchId, branch, dueDate, date, totalAmount, amount, subtotal: requestedSubtotal, taxAmount: requestedTax, paidAmount: requestedPaidAmount, items: requestedItems, status = 'PENDING', notes } = req.body;

  let branchResolved = u.role === 'SUPER_ADMIN' ? (branchId || branch) : u.branch_id;
  if (branchResolved && !/^[0-9a-f]{8}-/i.test(branchResolved)) {
    const bRes = await pool.query('SELECT id FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [branchResolved]);
    branchResolved = bRes.rows[0]?.id || u.branch_id;
  }
  if (!branchResolved) {
    const bRes = await pool.query('SELECT id FROM branches LIMIT 1');
    branchResolved = bRes.rows[0]?.id;
  }

  let custId = customerId;
  if (!custId || !/^[0-9a-f]{8}-/i.test(custId)) {
    const cRes = await pool.query('SELECT id FROM customers WHERE full_name ILIKE $1 OR email ILIKE $1 LIMIT 1', [customer || '']);
    custId = cRes.rows[0]?.id;
  }
  if (!custId) {
    const cRes = await pool.query('SELECT id FROM customers LIMIT 1');
    custId = cRes.rows[0]?.id;
  }

  if (requestedItems !== undefined && !Array.isArray(requestedItems)) {
    return res.status(400).json({ error: 'Invoice items must be an array.' });
  }
  const invoiceItemsInput = Array.isArray(requestedItems) ? requestedItems : [];
  let invoiceItems = [];
  if (invoiceItemsInput.length) {
    const inventoryIds = [...new Set(invoiceItemsInput.map((item) => String(item?.inventoryItemId || '')))];
    const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (inventoryIds.some((id) => !uuidPattern.test(id))) {
      return res.status(400).json({ error: 'Every invoice line must reference a valid inventory item.' });
    }
    const inventoryResult = await pool.query(
      'SELECT id, name, description, hsn_sac, rate, unit FROM inventory_items WHERE id = ANY($1::uuid[]) AND is_active = TRUE AND sellable = TRUE',
      [inventoryIds]
    );
    if (inventoryResult.rowCount !== inventoryIds.length) {
      return res.status(400).json({ error: 'One or more invoice products are unavailable.' });
    }
    const inventoryById = new Map(inventoryResult.rows.map((item) => [item.id, item]));
    invoiceItems = invoiceItemsInput.map((line) => {
      const inventoryItem = inventoryById.get(String(line.inventoryItemId));
      const quantity = Number(line.quantity);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw Object.assign(new Error('Invoice item quantities must be greater than zero.'), { status: 400 });
      }
      const unitRate = Number(inventoryItem.rate);
      return {
        inventoryItemId: inventoryItem.id,
        name: inventoryItem.name,
        description: inventoryItem.description,
        hsn_sac: inventoryItem.hsn_sac,
        unit: inventoryItem.unit,
        quantity,
        unitRate,
        taxPercent: 18,
        subtotal: Number((unitRate * quantity).toFixed(2)),
      };
    });
  }

  const issueDate = date || new Date().toISOString().slice(0, 10);
  const dDate = dueDate || new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
  const itemSubtotal = Number(invoiceItems.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
  const subtotal = invoiceItems.length
    ? itemSubtotal
    : Number(Number(requestedSubtotal ?? 0).toFixed(2));
  const tax = invoiceItems.length
    ? Number((subtotal * 0.18).toFixed(2))
    : Number(Number(requestedTax ?? 0).toFixed(2));
  const total = invoiceItems.length
    ? Number((subtotal + tax).toFixed(2))
    : Number(totalAmount ?? (typeof amount === 'string' ? amount.replace(/[^\d.]/g, '') : amount) ?? subtotal + tax);
  const paid = Number(requestedPaidAmount ?? 0);
  if (invoiceItems.length) {
    let accruedSubtotal = 0;
    let allocatedTax = 0;
    invoiceItems = invoiceItems.map((item, index) => {
      accruedSubtotal += item.subtotal;
      const roundedTax = index === invoiceItems.length - 1
        ? tax
        : Number((accruedSubtotal * 0.18).toFixed(2));
      const taxAmount = Number((roundedTax - allocatedTax).toFixed(2));
      allocatedTax = roundedTax;
      return {
        ...item,
        taxAmount,
        total: Number((item.subtotal + taxAmount).toFixed(2)),
      };
    });
  }
  if (!Number.isFinite(total) || total < 0 || !Number.isFinite(subtotal) || subtotal < 0 ||
      !Number.isFinite(tax) || tax < 0 || !Number.isFinite(paid) || paid < 0 || paid > total) {
    return res.status(400).json({ error: 'Invoice amounts must be valid non-negative values, and payment cannot exceed the invoice total.' });
  }
  const invoiceBranch = await findInvoiceBranch(branchResolved);
  if (!invoiceBranch) return res.status(400).json({ error: 'A valid branch is required to create an invoice.' });

  const client = await pool.connect();
  let result;
  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice:${invoiceBranch.id}`]);
    const num = await getNextInvoiceNumber(client, invoiceBranch);
    result = await client.query(
      `INSERT INTO invoices(invoice_number, customer_id, branch_id, issue_date, due_date, subtotal, tax_amount, total_amount, paid_amount, status, notes, items)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb)
       RETURNING *`,
      [num, custId, invoiceBranch.id, issueDate, dDate, subtotal, tax, total, paid, paid >= total && total > 0 ? 'PAID' : String(status).toUpperCase(), notes || null, JSON.stringify(invoiceItems)]
    );
    await client.query('COMMIT');
  } catch (error) {
    if (transactionStarted) await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const invoiceResult = await pool.query(
    `SELECT inv.*, c.full_name AS customer_name, c.company_name, c.email AS customer_email,
            c.phone AS customer_phone, c.address AS customer_address, c.gstin AS customer_gstin,
            b.name AS branch_name, b.address AS branch_address
     FROM invoices inv
     JOIN customers c ON c.id = inv.customer_id
     LEFT JOIN branches b ON b.id = inv.branch_id
     WHERE inv.id = $1`,
    [result.rows[0].id]
  );
  const createdInvoice = invoiceResult.rows[0];
  let emailStatus = 'no_email';
  const customerEmail = String(createdInvoice.customer_email || '').trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    try {
      const { sendInvoiceEmail } = require('../utils/mailer');
      const pdf = await generateInvoicePdf(createdInvoice);
      const formatEmailDate = (value) => value
        ? new Date(value).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          timeZone: 'Asia/Kolkata',
        })
        : '—';
      await sendInvoiceEmail({
        email: customerEmail,
        customerName: createdInvoice.customer_name,
        invoiceNumber: createdInvoice.invoice_number,
        invoiceDate: formatEmailDate(createdInvoice.issue_date),
        dueDate: formatEmailDate(createdInvoice.due_date),
        branchName: createdInvoice.branch_name || invoiceBranch.name,
        branchAddress: createdInvoice.branch_address || '',
        total: createdInvoice.total_amount,
        pdf,
      });
      emailStatus = 'sent';
    } catch (error) {
      console.error(`Invoice ${createdInvoice.invoice_number} was created, but its email could not be sent:`, error.message);
      emailStatus = 'failed';
    }
  }

  res.status(201).json({
    data: {
      ...createdInvoice,
      id: createdInvoice.invoice_number,
      amount: `₹${Number(createdInvoice.total_amount || 0).toLocaleString('en-IN')}`,
      emailStatus,
    },
    emailStatus,
  });
}));

router.patch('/:id', allowRoles(...staffRoles), ah(async (req, res) => {
  const { status, totalAmount, amount, dueDate, notes } = req.body;
  const val = totalAmount || (amount ? Number(String(amount).replace(/[^\d.]/g, '')) : null);
  const result = await pool.query(
    `UPDATE invoices
     SET status=COALESCE($2, status),
         total_amount=COALESCE($3, total_amount),
         due_date=COALESCE($4, due_date),
         notes=COALESCE($5, notes),
         updated_at=NOW()
     WHERE id::text = $1 OR invoice_number = $1
     RETURNING *`,
    [req.params.id, status ? String(status).toUpperCase() : null, val, dueDate, notes]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });
  res.json({ data: result.rows[0] });
}));

module.exports = router;
