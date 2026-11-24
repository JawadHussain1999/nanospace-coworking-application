const test = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const { generateAgreementPdf } = require('../src/utils/pdfHelper');

function extractPdfTextObjects(pdf) {
  const raw = pdf.toString('latin1');
  const textObjects = [];
  for (const match of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    try {
      const stream = zlib.inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1');
      for (const textMatch of stream.matchAll(/BT\s+1 0 0 1 ([\d.-]+) ([\d.-]+) Tm\s+\/F\d+\s+[\d.]+ Tf\s+\[([\s\S]*?)\]\s+TJ\s+ET/g)) {
        textObjects.push({
          x: Number(textMatch[1]),
          y: Number(textMatch[2]),
          text: Array.from(textMatch[3].matchAll(/<([a-f0-9]+)>/gi), ([, hex]) => Buffer.from(hex, 'hex').toString('latin1')).join(''),
        });
      }
    } catch (error) {
      if (!['Z_DATA_ERROR', 'Z_BUF_ERROR'].includes(error.code)) throw error;
    }
  }
  return textObjects;
}

test('agreement PDF follows the supplied MOU template and identifies both parties', async () => {
  const pdf = await generateAgreementPdf({
    agreement_number: 'NANAKRAMGUDA-AG-TEST',
    created_at: '2026-10-01',
    start_date: '2026-10-01',
    end_date: '2027-08-31',
    service_description: 'Cabin 01 (3 seater)',
    contract_value: 27000,
    deposit_amount: 54000,
    customer_name: 'Praneeth',
    company_name: 'Global Transfer Pricing Network (GTPN)',
    customer_address: '303, Prabhat Kiran Building, 17 Rajendra Place, Central Delhi, Delhi - 110008',
    customer_email: 'praneeth@example.com',
    gstin: '07ABDFG1657R1ZV',
    branch_name: 'NanoSpace - Nanakramguda',
    terms: 'Additional customer terms.',
  });
  const textObjects = extractPdfTextObjects(pdf);
  const text = textObjects.map(({ text: value }) => value).join(' ').replace(/\s+/g, ' ');

  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((pdf.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 3);
  const workspaceAddress = textObjects.find(({ text: value }) => value.includes('Vijaya Krishna Towers'));
  const documentTitle = textObjects.find(({ text: value }) =>
    value.includes('AGREEMENT & MEMORANDUM') && value.includes('(MOU)')
  );
  assert.ok(workspaceAddress);
  assert.ok(documentTitle);
  assert.ok(documentTitle.y - workspaceAddress.y > 20, 'workspace address should sit below the document title');
  assert.match(text, /PARTY 1\. VIJAYA KRISHNA MOVIES ALLIANCE NANOSPACE INFRA/);
  assert.match(text, /PARTY 2\. GLOBAL TRANSFER PRICING NETWORK \(GTPN\)/);
  assert.match(text, /1 Purpose/);
  assert.match(text, /2 Rent & Allocated Space & Terms/);
  assert.match(text, /3 Coworking Amenities Provided \(Included in Rent\)/);
  assert.match(text, /4 Terms & Conditions/);
  assert.match(text, /5 Termination Clause/);
  assert.match(text, /6 Governing Law/);
  assert.match(text, /7 Acknowledgment & Acceptance/);
  assert.match(text, /provider located at/);
  assert.match(text, /GSTIN: 36AADPN8265F1ZV/);
  assert.match(text, /GSTIN: 07ABDFG1657R1ZV/);
  assert.match(text, /Meeting room access as per the agreed monthly usage limit \(10 hours\)/);
  assert.match(text, /Company Account Number 45487978548/);
  assert.match(text, /IFSC SBIN0018047/);
  assert.match(text, /WITNESSES/);
  assert.match(text, /Page 1/);
  assert.match(text, /Page 2/);
  assert.match(text, /Page 3/);
  assert.match(text, /admin@nanospaceindia\.com/);
  assert.doesNotMatch(text, /PAYMENT RECEIPT|DEPOSIT & ADVANCE DETAILS|CLIENT DETAILS/);
  assert.match(text, /SECURITY DEPOSIT RECEIVED 2 Months/);
  assert.match(text, /Additional customer terms\./);
});

test('agreement PDF includes selected products and their price and tax totals', async () => {
  const pdf = await generateAgreementPdf({
    agreement_number: 'NANAKRAMGUDA-AG-PRICED',
    start_date: '2026-10-01',
    service_description: 'Cabin 01',
    contract_value: 27000,
    deposit_amount: 54000,
    customer_name: 'Praneeth',
    company_name: 'Global Transfer Pricing Network (GTPN)',
    branch_name: 'NanoSpace - Nanakramguda',
    items: [{
      name: 'Private cabin 3 seater',
      description: 'Monthly workspace',
      unit: 'month',
      quantity: 1,
      unitRate: 27000,
      taxPercent: 18,
      subtotal: 27000,
      taxAmount: 4860,
      total: 31860,
    }],
  });
  const text = extractPdfTextObjects(pdf).map(({ text: value }) => value).join(' ').replace(/\s+/g, ' ');

  assert.match(text, /Selected products \/ services and agreed amounts/);
  assert.match(text, /Private cabin 3 seater/);
  assert.match(text, /GST \/ tax: Rs\. 4,860\.00/);
  assert.match(text, /Total including tax: Rs\. 31,860\.00/);
});
