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
    ? await pool.query('SELECT id, name, code FROM branches WHERE id = $1 AND is_active=TRUE', [branchValue])
    : await pool.query('SELECT id, name, code FROM branches WHERE (name ILIKE $1 OR code ILIKE $1) AND is_active=TRUE LIMIT 1', [branchValue]);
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
  const { customerId, customer, branchId, branch, dueDate, date, totalAmount, amount, subtotal: requestedSubtotal, taxAmount: requestedTax, taxRate, taxMode = 'CGST_SGST', paidAmount: requestedPaidAmount, items: requestedItems, status = 'PENDING', notes } = req.body;
  const normalizedTaxMode = String(taxMode).toUpperCase();
  const normalizedTaxRate = taxRate === undefined ? null : Number(taxRate);
  if (!['CGST_SGST', 'IGST'].includes(normalizedTaxMode)) {
    return res.status(400).json({ error: 'taxMode must be CGST_SGST or IGST.' });
  }
  if (normalizedTaxRate !== null &&
      (!Number.isFinite(normalizedTaxRate) || normalizedTaxRate < 0 || normalizedTaxRate > 100)) {
    return res.status(400).json({ error: 'taxRate must be between 0 and 100.' });
  }

  const invoiceBranch = await findInvoiceBranch(u.role === 'SUPER_ADMIN' ? (branchId || branch) : u.branch_id);
  if (!invoiceBranch) return res.status(400).json({ error: 'Select an active branch to create the invoice.' });
  const branchResolved = invoiceBranch.id;

  let custId = customerId;
  if (!custId || !/^[0-9a-f]{8}-/i.test(custId)) {
    const customerScope = u.role === 'SUPER_ADMIN' ? '' : ' AND branch_id=$2';
    const customerParams = u.role === 'SUPER_ADMIN' ? [customer || ''] : [customer || '', branchResolved];
    const cRes = await pool.query(
      `SELECT id FROM customers WHERE (full_name ILIKE $1 OR email ILIKE $1)${customerScope} LIMIT 1`,
      customerParams
    );
    custId = cRes.rows[0]?.id;
  }
  if (!custId) return res.status(404).json({ error: 'Select a customer you are authorized to use.' });
  const customerScope = u.role === 'SUPER_ADMIN' ? '' : ' AND branch_id=$2';
  const customerParams = u.role === 'SUPER_ADMIN' ? [custId] : [custId, branchResolved];
  const customerResult = await pool.query(
    `SELECT id FROM customers WHERE id=$1${customerScope}`,
    customerParams
  );
  if (!customerResult.rowCount) return res.status(404).json({ error: 'Select a customer you are authorized to use.' });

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
      `SELECT item.inventory_item_id AS id,item.name,item.description,item.hsn_sac,item.rate,item.unit,item.tax_percent
       FROM branch_inventory_items item
       WHERE item.inventory_item_id=ANY($1::uuid[]) AND item.branch_id=$2
         AND item.is_active=TRUE AND item.sellable=TRUE`,
      [inventoryIds, branchResolved]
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
      const requestedRate = line.unitRate ?? line.rate;
      const unitRate = requestedRate === undefined ? Number(inventoryItem.rate) : Number(requestedRate);
      const name = line.name === undefined ? inventoryItem.name : String(line.name).trim();
      const description = line.description === undefined ? inventoryItem.description : String(line.description).trim();
      if (!Number.isFinite(unitRate) || unitRate < 0) {
        throw Object.assign(new Error('Invoice item prices must be valid non-negative amounts.'), { status: 400 });
      }
      if (!name || name.length > 180 || description.length > 1000) {
        throw Object.assign(new Error('Invoice item names are required and descriptions must be 1,000 characters or fewer.'), { status: 400 });
      }
      return {
        inventoryItemId: inventoryItem.id,
        name,
        description,
        hsn_sac: inventoryItem.hsn_sac,
        unit: inventoryItem.unit,
        quantity,
        unitRate,
        taxPercent: normalizedTaxRate ?? Number(inventoryItem.tax_percent),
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
    ? Number(invoiceItems.reduce((sum, item) =>
      sum + Number((item.subtotal * item.taxPercent / 100).toFixed(2)), 0).toFixed(2))
    : normalizedTaxRate !== null
      ? Number((subtotal * normalizedTaxRate / 100).toFixed(2))
      : Number(Number(requestedTax ?? 0).toFixed(2));
  const total = invoiceItems.length
    ? Number((subtotal + tax).toFixed(2))
    : normalizedTaxRate !== null
      ? Number((subtotal + tax).toFixed(2))
      : Number(totalAmount ?? (typeof amount === 'string' ? amount.replace(/[^\d.]/g, '') : amount) ?? subtotal + tax);
  const storedTaxRate = normalizedTaxRate ?? Number(subtotal ? (tax / subtotal * 100).toFixed(2) : 18);
  const paid = Number(requestedPaidAmount ?? 0);
  if (invoiceItems.length) {
    invoiceItems = invoiceItems.map((item) => {
      const taxAmount = Number((item.subtotal * item.taxPercent / 100).toFixed(2));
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
  const client = await pool.connect();
  let result;
  let transactionStarted = false;
  try {
    await client.query('BEGIN');
    transactionStarted = true;
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`invoice:${invoiceBranch.id}`]);
    const num = await getNextInvoiceNumber(client, invoiceBranch);
    result = await client.query(
      `INSERT INTO invoices(invoice_number, customer_id, branch_id, issue_date, due_date, subtotal, tax_amount, tax_rate, tax_mode, total_amount, paid_amount, status, notes, items)
       VALUES($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
       RETURNING *`,
      [num, custId, invoiceBranch.id, issueDate, dDate, subtotal, tax, storedTaxRate, normalizedTaxMode, total, paid, paid >= total && total > 0 ? 'PAID' : String(status).toUpperCase(), notes || null, JSON.stringify(invoiceItems)]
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
  res.status(201).json({
    data: {
      ...createdInvoice,
      id: createdInvoice.invoice_number,
      amount: `₹${Number(createdInvoice.total_amount || 0).toLocaleString('en-IN')}`,
    },
  });
}));

router.post('/:id/email', allowRoles(...staffRoles), ah(async (req, res) => {
  const params = [req.params.id];
  let scope = 'TRUE';
  if (req.user.role !== 'SUPER_ADMIN') {
    params.push(req.user.branch_id);
    scope = `inv.branch_id = $${params.length}`;
  }
  const result = await pool.query(
    `SELECT inv.*, c.full_name AS customer_name, c.email AS customer_email,
            b.name AS branch_name, b.address AS branch_address
     FROM invoices inv
     JOIN customers c ON c.id = inv.customer_id
     LEFT JOIN branches b ON b.id = inv.branch_id
     WHERE (inv.id::text = $1 OR inv.invoice_number = $1) AND ${scope}
     LIMIT 1`,
    params
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Invoice not found.' });

  const invoice = result.rows[0];
  const customerEmail = String(invoice.customer_email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
    return res.status(400).json({ error: 'The selected customer does not have a valid email address.' });
  }

  try {
    const { sendInvoiceEmail } = require('../utils/mailer');
    const pdf = await generateInvoicePdf(invoice);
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
      customerName: invoice.customer_name,
      invoiceNumber: invoice.invoice_number,
      invoiceDate: formatEmailDate(invoice.issue_date),
      dueDate: formatEmailDate(invoice.due_date),
      branchName: invoice.branch_name || '',
      branchAddress: invoice.branch_address || '',
      total: invoice.total_amount,
      pdf,
    });
  } catch (error) {
    console.error(`Could not email invoice ${invoice.invoice_number} to its customer:`, error.message);
    return res.status(502).json({
      error: error.message.includes('SMTP is not configured')
        ? error.message
        : 'The invoice email could not be delivered. Check the SMTP configuration and try again.',
    });
  }

  res.json({ data: { invoice_number: invoice.invoice_number, email: customerEmail } });
}));

router.patch('/:id', allowRoles(...staffRoles), ah(async (req, res) => {
  const u = req.user;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const invoiceResult = await client.query(
      `SELECT * FROM invoices
       WHERE (id::text = $1 OR invoice_number = $1)
         AND ($2 = 'SUPER_ADMIN' OR branch_id = $3)
       FOR UPDATE`,
      [req.params.id, u.role, u.branch_id]
    );
    if (!invoiceResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Invoice not found.' });
    }

    const current = invoiceResult.rows[0];
    const body = req.body || {};
    const taxMode = String(body.taxMode ?? current.tax_mode ?? 'CGST_SGST').toUpperCase();
    const taxRate = body.taxRate === undefined ? Number(current.tax_rate ?? 18) : Number(body.taxRate);
    if (!['CGST_SGST', 'IGST'].includes(taxMode)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'taxMode must be CGST_SGST or IGST.' });
    }
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'taxRate must be between 0 and 100.' });
    }
    const branch = u.role === 'SUPER_ADMIN' && (body.branchId || body.branch)
      ? await findInvoiceBranch(body.branchId || body.branch)
      : await findInvoiceBranch(current.branch_id);
    if (!branch) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Select an active branch for the invoice.' });
    }

    let customerId = body.customerId || current.customer_id;
    if (body.customer && !body.customerId) {
      const customerScope = u.role === 'SUPER_ADMIN' ? '' : ' AND branch_id=$2';
      const customerParams = u.role === 'SUPER_ADMIN'
        ? [body.customer]
        : [body.customer, branch.id];
      const customerMatch = await client.query(
        `SELECT id FROM customers
         WHERE (id::text=$1 OR full_name ILIKE $1 OR email ILIKE $1)${customerScope}
         LIMIT 1`,
        customerParams
      );
      customerId = customerMatch.rows[0]?.id;
    }
    const customerScope = u.role === 'SUPER_ADMIN' ? '' : ' AND branch_id=$2';
    const customerParams = u.role === 'SUPER_ADMIN' ? [customerId] : [customerId, branch.id];
    const customerResult = await client.query(
      `SELECT id FROM customers WHERE id=$1${customerScope}`,
      customerParams
    );
    if (!customerResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Select a customer you are authorized to use.' });
    }

    let items = current.items || [];
    let subtotal = Number(body.subtotal ?? current.subtotal);
    let taxAmount = Number(body.taxAmount ?? current.tax_amount);
    let totalAmount = Number(body.totalAmount ?? body.amount ?? current.total_amount);
    if (body.taxRate !== undefined && body.taxAmount === undefined &&
        (!Array.isArray(body.items) || body.items.length === 0)) {
      taxAmount = Number((subtotal * taxRate / 100).toFixed(2));
      totalAmount = Number((subtotal + taxAmount).toFixed(2));
    }
    if (body.items !== undefined) {
      if (!Array.isArray(body.items)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Invoice items must be an array.' });
      }
      if (body.items.length) {
        const inventoryIds = [...new Set(body.items.map((item) => String(item?.inventoryItemId || '')))];
        const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
        if (inventoryIds.some((id) => !uuidPattern.test(id))) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'Every invoice line must reference a valid inventory item.' });
        }
        const inventoryResult = await client.query(
          `SELECT item.inventory_item_id AS id,item.name,item.description,item.hsn_sac,item.unit,item.tax_percent
           FROM branch_inventory_items item
           WHERE item.inventory_item_id=ANY($1::uuid[]) AND item.branch_id=$2
             AND item.is_active=TRUE AND item.sellable=TRUE`,
          [inventoryIds, branch.id]
        );
        if (inventoryResult.rowCount !== inventoryIds.length) {
          await client.query('ROLLBACK');
          return res.status(400).json({ error: 'One or more invoice products are unavailable.' });
        }
        const inventoryById = new Map(inventoryResult.rows.map((item) => [item.id, item]));
        items = body.items.map((line) => {
          const inventoryItem = inventoryById.get(String(line.inventoryItemId));
          const quantity = Number(line.quantity);
          const unitRate = Number(line.unitRate ?? line.rate);
          const name = String(line.name || inventoryItem.name).trim();
          const description = String(line.description || '').trim();
          if (!Number.isFinite(quantity) || quantity <= 0 ||
              !Number.isFinite(unitRate) || unitRate < 0 ||
              !name || name.length > 180 || description.length > 1000) {
            throw Object.assign(new Error('Invoice line details are invalid.'), { status: 400 });
          }
          const lineSubtotal = Number((unitRate * quantity).toFixed(2));
          const lineTaxRate = body.taxRate === undefined ? Number(inventoryItem.tax_percent) : taxRate;
          const lineTax = Number((lineSubtotal * lineTaxRate / 100).toFixed(2));
          return {
            inventoryItemId: inventoryItem.id,
            name,
            description,
            hsn_sac: inventoryItem.hsn_sac,
            unit: inventoryItem.unit,
            quantity,
            unitRate,
            taxPercent: lineTaxRate,
            subtotal: lineSubtotal,
            taxAmount: lineTax,
            total: Number((lineSubtotal + lineTax).toFixed(2)),
          };
        });
        subtotal = Number(items.reduce((sum, item) => sum + item.subtotal, 0).toFixed(2));
        taxAmount = Number(items.reduce((sum, item) => sum + item.taxAmount, 0).toFixed(2));
        totalAmount = Number((subtotal + taxAmount).toFixed(2));
      } else {
        items = [];
      }
    }

    const paidAmount = Number(body.paidAmount ?? current.paid_amount);
    if (![subtotal, taxAmount, totalAmount, paidAmount].every(Number.isFinite) ||
        subtotal < 0 || taxAmount < 0 || totalAmount < 0 || paidAmount < 0 || paidAmount > totalAmount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invoice amounts must be valid non-negative values, and payment cannot exceed the invoice total.' });
    }

    const issueDate = body.date ?? current.issue_date;
    const dueDate = body.dueDate ?? current.due_date;
    const status = body.status
      ? String(body.status).toUpperCase()
      : paidAmount >= totalAmount && totalAmount > 0
        ? 'PAID'
        : 'PENDING';
    const updated = await client.query(
      `UPDATE invoices
       SET customer_id=$2, branch_id=$3, issue_date=$4, due_date=$5,
           subtotal=$6, tax_amount=$7, tax_rate=$8, tax_mode=$9,
           total_amount=$10, paid_amount=$11, status=$12,
           notes=$13, items=$14::jsonb, updated_at=NOW()
       WHERE id=$1
       RETURNING *`,
      [
        current.id,
        customerId,
        branch.id,
        issueDate,
        dueDate,
        subtotal,
        taxAmount,
        taxRate,
        taxMode,
        totalAmount,
        paidAmount,
        status,
        body.notes !== undefined ? (body.notes || null) : current.notes,
        JSON.stringify(items),
      ]
    );
    await client.query('COMMIT');
    res.json({ data: updated.rows[0] });
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}));

module.exports = router;
