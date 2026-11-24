const router=require('express').Router();
const pool=require('../models/database.model');
const ah=require('../utils/asyncHandler');
const {allowRoles}=require('../middleware/auth');
const staff=['SUPER_ADMIN','BRANCH_ADMIN','RECEPTION_ADMIN'];
router.get('/',ah(async(req,res)=>{
const u=req.user;let result;
 const select = `SELECT q.*, c.full_name AS customer, c.full_name AS customer_name, b.name AS branch, b.name AS branch_name, q.total_amount AS amount, q.created_at AS date
                 FROM quotations q
                 JOIN customers c ON c.id=q.customer_id
                 LEFT JOIN branches b ON b.id=q.branch_id`;
 let sql = `${select} WHERE 1=1`;
 const p = [];
 if (u.role === 'CUSTOMER') {
   p.push(u.id);
   sql += ` AND c.user_id = $${p.length}`;
 } else if (u.role !== 'SUPER_ADMIN') {
   p.push(u.branch_id);
   sql += ` AND q.branch_id = $${p.length}`;
 } else if (String(req.query.branch || '').trim() && String(req.query.branch).trim().toLowerCase() !== 'all branches') {
   const bRes = await pool.query('SELECT id FROM branches WHERE name ILIKE $1 OR code ILIKE $1 LIMIT 1', [String(req.query.branch).trim()]);
   if (bRes.rowCount) {
     p.push(bRes.rows[0].id);
     sql += ` AND q.branch_id = $${p.length}`;
   }
 }
 sql += ' ORDER BY q.created_at DESC';
 result = await pool.query(sql, p);
 res.json({data:result.rows});
}));
router.get('/defaults',allowRoles(...staff),ah(async(req,res)=>{
 const branchId=String(req.query.branchId||'');
 const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuidPattern.test(branchId))return res.status(400).json({error:'A valid branch is required.'});
 if(req.user.role!=='SUPER_ADMIN'&&String(req.user.branch_id)!==branchId)return res.status(403).json({error:'You cannot view quotation defaults for this branch.'});
 const result=await pool.query("SELECT data->>'quotationTermsAndConditions' AS terms FROM settings WHERE branch_id=$1 LIMIT 1",[branchId]);
 res.json({data:{termsAndConditions:result.rows[0]?.terms??null}});
}));
router.patch('/defaults',allowRoles(...staff),ah(async(req,res)=>{
 const branchId=String(req.body.branchId||'');
 const termsAndConditions=typeof req.body.termsAndConditions==='string'?req.body.termsAndConditions:'';
 const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuidPattern.test(branchId))return res.status(400).json({error:'A valid branch is required.'});
 if(req.user.role!=='SUPER_ADMIN'&&String(req.user.branch_id)!==branchId)return res.status(403).json({error:'You cannot update quotation defaults for this branch.'});
 if(termsAndConditions.length>10000)return res.status(400).json({error:'Terms and conditions cannot exceed 10,000 characters.'});
 const result=await pool.query(
  `INSERT INTO settings(branch_id,settings_key,data,updated_by)
   VALUES($1,'branch',jsonb_build_object('quotationTermsAndConditions',$2),$3)
   ON CONFLICT(branch_id) DO UPDATE
   SET data=COALESCE(settings.data,'{}'::jsonb)||EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
   RETURNING data->>'quotationTermsAndConditions' AS terms`,
  [branchId,termsAndConditions,req.user.id]
 );
 res.json({data:{termsAndConditions:result.rows[0].terms}});
}));
router.post('/',allowRoles(...staff),ah(async(req,res)=>{
 const u=req.user;const {branchId,customerId,items,discountAmount=0,validUntil,notes,taxRate=18,taxMode='CGST_SGST',referenceNumber,subject,paymentTerms,termsAndConditions}=req.body;
 const branch=u.role==='SUPER_ADMIN'?branchId:u.branch_id;
 if(!branch||!customerId||!Array.isArray(items)||!items.length)return res.status(400).json({error:'branchId, customerId and a non-empty items array are required.'});
 const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
 if(!uuidPattern.test(String(branch))||!uuidPattern.test(String(customerId)))return res.status(400).json({error:'A valid branch and customer are required.'});
 const branchResult=await pool.query('SELECT id FROM branches WHERE id=$1 AND is_active=TRUE',[branch]);
 if(!branchResult.rowCount)return res.status(400).json({error:'Select an active branch for the quotation.'});
 const cust=await pool.query(
  `SELECT id,full_name,email,company_name,phone,gstin,address
   FROM customers WHERE id=$1 AND ($2='SUPER_ADMIN' OR branch_id=$3)`,
  [customerId,u.role,branch]
 );
 if(!cust.rowCount)return res.status(404).json({error:'Customer not found for this branch.'});
 const ids=[...new Set(items.map(i=>i.inventoryItemId))];
 if(ids.some(x=>!x))return res.status(400).json({error:'Every item requires inventoryItemId and quantity.'});
 const inv=await pool.query(
  `SELECT item.inventory_item_id AS id,item.name,item.description,item.hsn_sac,item.rate,item.tax_percent,item.unit
   FROM branch_inventory_items item
   WHERE item.inventory_item_id=ANY($1::uuid[]) AND item.branch_id=$2
     AND item.is_active=TRUE AND item.sellable=TRUE`,
  [ids,branch]
 );
 if(inv.rowCount!==ids.length)return res.status(400).json({error:'One or more inventory items are invalid.'});
 const map=new Map(inv.rows.map(i=>[i.id,i]));
 const rate=Number(taxRate);
 const mode=String(taxMode).toUpperCase();
 if(!Number.isFinite(rate)||rate<0||rate>100)return res.status(400).json({error:'taxRate must be between 0 and 100.'});
 if(!['CGST_SGST','IGST'].includes(mode))return res.status(400).json({error:'taxMode must be CGST_SGST or IGST.'});
 let subtotal=0;
 const snapshots=items.map(line=>{
   const item=map.get(line.inventoryItemId);const qty=Number(line.quantity);
   if(!Number.isFinite(qty)||qty<=0)throw Object.assign(new Error('Item quantity must be greater than zero.'),{status:400});
   const requestedRate=line.unitRate??line.rate;
   const unitRate=requestedRate===undefined?Number(item.rate):Number(requestedRate);
   const name=line.name===undefined?item.name:String(line.name).trim();
   const description=line.description===undefined?item.description:String(line.description).trim();
   if(!Number.isFinite(unitRate)||unitRate<0)throw Object.assign(new Error('Item prices must be valid non-negative amounts.'),{status:400});
   if(!name||name.length>180||description.length>1000)throw Object.assign(new Error('Item names are required and descriptions must be 1,000 characters or fewer.'),{status:400});
   const lineSubtotal=unitRate*qty;const lineTax=Number((lineSubtotal*Number(item.tax_percent)/100).toFixed(2));
   subtotal+=lineSubtotal;
   return {inventoryItemId:item.id,name,description,hsn_sac:item.hsn_sac,unit:item.unit,quantity:qty,unitRate,taxPercent:Number(item.tax_percent),subtotal:lineSubtotal,taxAmount:lineTax,total:Number((lineSubtotal+lineTax).toFixed(2))};
 });
 subtotal=Number(subtotal.toFixed(2));
 const discount=Number(discountAmount);
 if(!Number.isFinite(discount)||discount<0||discount>subtotal)return res.status(400).json({error:'Invalid discountAmount.'});
 const taxableSubtotal=Number((subtotal-discount).toFixed(2));
 const taxAmount=Number((taxableSubtotal*rate/100).toFixed(2));
 const total=Number((taxableSubtotal+taxAmount).toFixed(2));
 const discountRatio=subtotal>0?taxableSubtotal/subtotal:0;
 let accruedTaxable=0;let allocatedTaxable=0;let allocatedTax=0;
 const taxedSnapshots=snapshots.map((item,index)=>{
  accruedTaxable+=item.subtotal*discountRatio;
  const roundedTaxable=Number(accruedTaxable.toFixed(2));
  const taxableLine=Number((roundedTaxable-allocatedTaxable).toFixed(2));
  allocatedTaxable=roundedTaxable;
  const roundedTax=index===snapshots.length-1?taxAmount:Number((accruedTaxable*rate/100).toFixed(2));
  const lineTax=Number((roundedTax-allocatedTax).toFixed(2));
  allocatedTax=roundedTax;
  return {...item,taxPercent:rate,subtotal:taxableLine,taxAmount:lineTax,total:Number((taxableLine+lineTax).toFixed(2))};
 });
 const client=await pool.connect();
 let createdQuotation;
 try{
  await client.query('BEGIN');
  await client.query('SELECT pg_advisory_xact_lock(62514001)');
  const branchResult=await client.query('SELECT name FROM branches WHERE id=$1',[branch]);
  if(!branchResult.rowCount)throw Object.assign(new Error('Quotation branch not found.'),{status:404});
  const {getQuotationNumberPrefix}=require('../utils/quotationBranchDetails');
  const prefix=getQuotationNumberPrefix(branchResult.rows[0].name);
  const latest=await client.query(
   `SELECT COALESCE(MAX(SUBSTRING(quotation_number FROM '([0-9]+)$')::BIGINT),0) AS latest
    FROM quotations WHERE branch_id=$1 AND quotation_number ~ $2`,
   [branch,`^${prefix}-QT-[0-9]+$`]
  );
  const number=`${prefix}-QT-${String(Number(latest.rows[0].latest)+1).padStart(2,'0')}`;
  const result=await client.query(
   `INSERT INTO quotations(branch_id,customer_id,created_by,quotation_number,items,subtotal,tax_amount,discount_amount,total_amount,tax_rate,tax_mode,valid_until,notes,reference_number,subject,payment_terms,terms_and_conditions)
    VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
   [branch,customerId,u.id,number,JSON.stringify(taxedSnapshots),subtotal,taxAmount,discount,total,rate,mode,validUntil||null,notes||null,referenceNumber||null,subject||null,paymentTerms||null,termsAndConditions??null]
  );
  createdQuotation={
   ...result.rows[0],
   customer_name:cust.rows[0].full_name,
   customer_email:cust.rows[0].email,
   company_name:cust.rows[0].company_name,
   customer_phone:cust.rows[0].phone,
   customer_gstin:cust.rows[0].gstin,
   customer_address:cust.rows[0].address,
   branch_name:branchResult.rows[0].name,
  };
  await client.query('COMMIT');
 }catch(error){await client.query('ROLLBACK');throw error;}
 finally{client.release();}
 createdQuotation.email_sent_count=0;
 res.status(201).json({data:createdQuotation});
}));
router.get('/:id/pdf',allowRoles(...staff,'CUSTOMER'),ah(async(req,res)=>{
 const u=req.user;const params=[req.params.id];let scope="($1='SUPER_ADMIN' OR 1=0)";
 if(u.role==='SUPER_ADMIN')scope='TRUE';
 else if(u.role==='CUSTOMER')scope=`c.user_id='${u.id}'`;
 else scope=`q.branch_id='${u.branch_id}'`;
 const result=await pool.query(`SELECT q.*,c.full_name AS customer_name,c.company_name,c.email AS customer_email,c.phone AS customer_phone,c.gstin AS customer_gstin,c.address AS customer_address,b.name AS branch_name,b.address AS branch_address
  FROM quotations q JOIN customers c ON c.id=q.customer_id LEFT JOIN branches b ON b.id=q.branch_id
  WHERE (q.id::text=$1 OR q.quotation_number=$1) AND (${scope}) LIMIT 1`,params);
 if(!result.rowCount)return res.status(404).json({error:'Quotation not found.'});
 const {generateQuotationPdf}=require('../utils/pdfHelper');const pdf=await generateQuotationPdf(result.rows[0]);const filename=String(result.rows[0].quotation_number||req.params.id).replace(/[^a-zA-Z0-9_-]/g,'_');
 res.setHeader('Content-Type','application/pdf');res.setHeader('Content-Disposition',`attachment; filename="${filename}.pdf"`);res.send(pdf);
}));
router.post('/:id/email',allowRoles(...staff),ah(async(req,res)=>{
 const u=req.user;const params=[req.params.id];let scope='TRUE';
 if(u.role!=='SUPER_ADMIN'){params.push(u.branch_id);scope=`q.branch_id=$${params.length}`;}
 const result=await pool.query(`SELECT q.*,c.full_name AS customer_name,c.email AS customer_email,c.company_name,c.phone AS customer_phone,c.gstin AS customer_gstin,c.address AS customer_address,b.name AS branch_name,b.address AS branch_address
  FROM quotations q JOIN customers c ON c.id=q.customer_id LEFT JOIN branches b ON b.id=q.branch_id
  WHERE (q.id::text=$1 OR q.quotation_number=$1) AND ${scope} LIMIT 1`,params);
 if(!result.rowCount)return res.status(404).json({error:'Quotation not found.'});
 const quotation=result.rows[0];
 if(!quotation.customer_email)return res.status(400).json({error:'The selected customer does not have an email address.'});
 const {generateQuotationPdf}=require('../utils/pdfHelper');
 const {getQuotationBranchDetails}=require('../utils/quotationBranchDetails');
 const {sendQuotationEmail}=require('../utils/mailer');
 const branchDetails=getQuotationBranchDetails(quotation.branch_name||quotation.branch);
 const pdf=await generateQuotationPdf(quotation);
 try{
  await sendQuotationEmail({
   email:quotation.customer_email,
   customerName:quotation.customer_name,
   quotationNumber:quotation.quotation_number,
   quotationDate:new Date(quotation.created_at).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}),
   validUntil:quotation.valid_until?new Date(quotation.valid_until).toLocaleDateString('en-IN',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Kolkata'}):null,
   branchName:branchDetails.name,
   branchAddress:branchDetails.address,
   branchPhone:branchDetails.phone,
   branchEmail:branchDetails.email,
   total:quotation.total_amount,
   pdf,
  });
 }catch(error){
  console.error(`Could not email quotation ${quotation.quotation_number} to its customer:`,error.message);
  return res.status(502).json({error:error.message.includes('SMTP is not configured')?error.message:'The quotation email could not be delivered. Check the SMTP configuration and try again.'});
 }
 const updateResult=await pool.query(
  `UPDATE quotations
   SET email_sent_count=COALESCE(email_sent_count,0)+1,
       status=CASE WHEN status='DRAFT' THEN 'SENT' ELSE status END,
       updated_at=NOW()
   WHERE id=$1
   RETURNING status,email_sent_count`,
  [quotation.id]
 );
 if(!updateResult.rowCount)return res.status(404).json({error:'Quotation could not be updated after sending the email.'});
 res.json({data:{
  quotation_number:quotation.quotation_number,
  email:quotation.customer_email,
  status:updateResult.rows[0].status,
  email_sent_count:updateResult.rows[0].email_sent_count,
 }});
}));
router.patch('/:id/status',ah(async(req,res)=>{
 const {status}=req.body;const u=req.user;
 if(!['SENT','ACCEPTED','REJECTED','EXPIRED','DRAFT'].includes(status))return res.status(400).json({error:'Invalid quotation status.'});
 let result;
 if(staff.includes(u.role)){
  const p=[req.params.id,status];let sql='UPDATE quotations SET status=$2,updated_at=NOW() WHERE id=$1';
  if(u.role!=='SUPER_ADMIN'){p.push(u.branch_id);sql+=` AND branch_id=$${p.length}`;}
  sql+=' RETURNING *';result=await pool.query(sql,p);
 }else if(u.role==='CUSTOMER'&&['ACCEPTED','REJECTED'].includes(status)){
  result=await pool.query(`UPDATE quotations q SET status=$2,updated_at=NOW() FROM customers c WHERE q.id=$1 AND q.customer_id=c.id AND c.user_id=$3 AND q.status='SENT' RETURNING q.*`,[req.params.id,status,u.id]);
 }else return res.status(403).json({error:'You cannot change quotation status.'});
 if(!result.rowCount)return res.status(404).json({error:'Quotation not found or status transition not allowed.'});
 res.json({data:result.rows[0]});
}));
module.exports=router;
