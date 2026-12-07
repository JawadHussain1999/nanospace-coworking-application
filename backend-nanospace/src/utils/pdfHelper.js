const PDFDocument = require('pdfkit');
const path = require('path');
const { getQuotationBranchDetails } = require('./quotationBranchDetails');

const QUOTATION_LOGO_PATH = path.join(__dirname, '../../nanospace-quotation-logo.png');

function createPdfBuffer(builder, options = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 40, size: 'A4', ...options });
    const buffers = [];
    doc.on('data', buffers.push.bind(buffers));
    doc.on('end', () => resolve(Buffer.concat(buffers)));
    doc.on('error', reject);
    builder(doc);
    doc.end();
  });
}

async function generateAgreementPdf(agreement) {
  return createPdfBuffer((doc) => {
    const margin = 48;
    const contentWidth = doc.page.width - margin * 2;
    const colors = {
      navy: '#153b70',
      blue: '#2456a6',
      paleBlue: '#f2f6fc',
      paleRed: '#fff5f4',
      red: '#c83d42',
      ink: '#1d2939',
      muted: '#526176',
      rule: '#d7dfeb',
      white: '#ffffff',
    };
    const branchDetails = getQuotationBranchDetails(agreement.branch_name || agreement.branch);
    const date = (value) => value
      ? new Date(value).toLocaleDateString('en-IN', {
        day: '2-digit', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata',
      })
      : '________________';
    const money = (value) => `Rs. ${Number(value || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2, maximumFractionDigits: 2,
    })}`;
    const customerName = agreement.customer_name || agreement.customer || 'Customer';
    const companyName = agreement.company_name || customerName;
    const customerAddress = agreement.customer_address || 'Address not provided';
    const location = agreement.branch_address || branchDetails.address;
    const usage = agreement.service_description || agreement.workspace_name || 'As mutually agreed';
    const startDate = date(agreement.start_date);
    const endDate = agreement.end_date ? date(agreement.end_date) : '11 months from commencement';
    const monthlyRent = Number(agreement.contract_value || 0);
    const deposit = Number(agreement.deposit_amount || 0);
    const depositMonths = monthlyRent > 0 ? deposit / monthlyRent : null;
    const depositTerm = depositMonths !== null && Number.isInteger(depositMonths)
      ? `${depositMonths} Months`
      : 'As mutually agreed';
    let pageNumber = 1;
    const pageBottom = () => doc.page.height - 92;
    const drawPageChrome = () => {
      const oldX = doc.x;
      const oldY = doc.y;
      doc.save();
      doc.rect(0, 0, doc.page.width, 7).fill(colors.navy);
      doc.rect(0, 7, doc.page.width, 2).fill(colors.red);
      doc.image(QUOTATION_LOGO_PATH, margin, 13, { fit: [94, 54] });
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(9.5)
        .text('AGREEMENT & MEMORANDUM OF UNDERSTANDING', margin + 104, 20, {
          width: contentWidth - 104,
          align: 'right',
          lineBreak: false,
        });
      doc.fillColor(colors.muted).font('Helvetica').fontSize(8)
        .text(`NanoSpace Coworking  |  Agreement No. ${agreement.agreement_number || 'Pending'}`, margin + 104, 38, {
          width: contentWidth - 104,
          align: 'right',
          lineBreak: false,
        });
      doc.moveTo(margin, 76).lineTo(margin + contentWidth, 76).lineWidth(0.7).stroke(colors.rule);
      const footerY = doc.page.height - 68;
      doc.moveTo(margin, footerY - 8).lineTo(margin + contentWidth, footerY - 8).lineWidth(0.6).stroke(colors.rule);
      doc.fillColor(colors.muted).font('Helvetica').fontSize(7.5)
        .text('VIJAYA KRISHNA MOVIES ALLIANCE NANOSPACE INFRA  |  PRIVATE & CONFIDENTIAL', margin, footerY, {
          width: contentWidth - 54,
          lineBreak: false,
        });
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(7.5)
        .text(`Page ${pageNumber}`, margin + contentWidth - 46, footerY, {
          width: 46,
          align: 'right',
          lineBreak: false,
        });
      doc.restore();
      doc.x = oldX;
      doc.y = oldY;
    };
    drawPageChrome();
    const addPage = () => {
      doc.addPage();
      pageNumber += 1;
      doc.x = doc.page.margins.left;
      doc.y = doc.page.margins.top;
      drawPageChrome();
    };
    const ensureSpace = (height) => {
      if (doc.y + height > pageBottom()) addPage();
    };
    const measure = (value, { fontSize = 9, bold = false, width = contentWidth, lineGap = 2 } = {}) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
      return doc.heightOfString(String(value || ''), { width, lineGap });
    };
    const write = (value, { fontSize = 9, bold = false, indent = 0, after = 5, color = colors.ink, align, width: requestedWidth } = {}) => {
      const text = String(value || '');
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(fontSize);
      const width = requestedWidth || contentWidth - indent;
      const textHeight = doc.heightOfString(text, { width, lineGap: 2 });
      ensureSpace(textHeight + after);
      const options = { width, lineGap: 2 };
      if (align) options.align = align;
      doc.fillColor(color).text(text, margin + indent, doc.y, options);
      doc.y += after;
    };
    const section = (title) => {
      ensureSpace(32);
      const y = doc.y;
      const numberedTitle = title.match(/^(\d+)\.\s*(.*)$/);
      const badge = numberedTitle ? numberedTitle[1] : 'PAY';
      doc.roundedRect(margin, y + 1, 25, 18, 5).fill(colors.navy);
      doc.fillColor(colors.white).font('Helvetica-Bold').fontSize(numberedTitle ? 8.5 : 6.2)
        .text(badge, margin, y + 5, { width: 25, align: 'center', lineBreak: false });
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(10.2)
        .text(numberedTitle ? numberedTitle[2] : title, margin + 34, y + 4, {
          width: contentWidth - 34,
          lineBreak: false,
        });
      doc.moveTo(margin + 34, y + 23).lineTo(margin + contentWidth, y + 23).lineWidth(0.55).stroke(colors.rule);
      doc.y = y + 31;
    };
    const bullet = (text) => {
      const textWidth = contentWidth - 25;
      const textHeight = measure(text, { width: textWidth, fontSize: 9 });
      ensureSpace(textHeight + 4);
      const y = doc.y;
      doc.circle(margin + 7, y + 6, 2.2).fill(colors.blue);
      write(text, { indent: 18, fontSize: 9, after: 4 });
    };
    const numberedTerm = (index, text) => {
      const textWidth = contentWidth - 31;
      const textHeight = measure(text, { width: textWidth, fontSize: 8.8 });
      ensureSpace(Math.max(19, textHeight + 5));
      const y = doc.y;
      doc.circle(margin + 9, y + 6, 6).fill(colors.paleBlue).stroke(colors.rule);
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(7.2)
        .text(String(index), margin + 3, y + 3.2, { width: 12, align: 'center', lineBreak: false });
      write(text, { indent: 25, fontSize: 8.8, after: 5 });
    };
    const infoCard = (label, value, x, y, cardWidth, cardHeight, options = {}) => {
      doc.roundedRect(x, y, cardWidth, cardHeight, 6)
        .fillAndStroke(options.fill || colors.paleBlue, options.stroke || '#e0e8f2');
      doc.fillColor(colors.muted).font('Helvetica-Bold').fontSize(7.1)
        .text(label.toUpperCase(), x + 10, y + 8, { width: cardWidth - 20, lineBreak: false });
      doc.fillColor(colors.ink).font(options.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(options.fontSize || 8.7)
        .text(String(value || '—'), x + 10, y + 20, {
          width: cardWidth - 20,
          height: cardHeight - 24,
          lineGap: 1.5,
          ellipsis: true,
        });
    };
    const numberTerms = [
      'Rent must be paid between the 1st and 5th of every month. Delay beyond the 5th may constitute a breach and may attract applicable penalties as decided by Nanospace.',
      'The Client shall use the allocated premises strictly for official/business purposes and shall comply with the rules and regulations of Nanospace.',
      'Any damage to the premises, furniture, equipment, or other assets beyond normal wear and tear shall be the responsibility of the Client.',
      `The agreement shall be valid for 11 months from the date of commencement${agreement.end_date ? `, through ${endDate}` : ''}, and may be renewed upon mutual consent of both parties.`,
      'Rent will increase by 5% annually from the second year onward, subject to mutual continuation of the agreement.',
      'In case of vacating or terminating the workspace arrangement, a minimum 2-month prior written notice is required.',
      'Any advance/security deposit paid shall be non-refundable unless the applicable vacating notice and all agreed terms are duly honored.',
      'The Client shall not sub-let, transfer, assign, or otherwise allow any third party to use the allocated cabin without prior written consent from Nanospace.',
      'The Client shall maintain professional conduct within the premises and shall not engage in any activity that is illegal, hazardous, or disruptive to other occupants.',
    ];

    doc.info.Title = 'Agreement & Memorandum of Understanding';
    doc.info.Subject = 'NanoSpace coworking agreement';
    doc.y = 90;
    write('AGREEMENT & MEMORANDUM OF UNDERSTANDING (MOU)', {
      fontSize: 15,
      bold: true,
      color: colors.navy,
      after: 3,
      align: 'center',
    });
    write('COWORKING SPACE ALLOCATION AGREEMENT', {
      fontSize: 8,
      bold: true,
      color: colors.muted,
      after: 14,
      align: 'center',
    });
    const agreementDate = date(agreement.created_at || agreement.start_date);
    const intro = `This Agreement & Memorandum of Understanding ("MOU") is made and entered into on this ${agreementDate}, by and between:`;
    write(intro, { after: 9 });

    const partyGap = 12;
    const partyWidth = (contentWidth - partyGap) / 2;
    const partyOneTitle = 'PARTY 1. VIJAYA KRISHNA MOVIES ALLIANCE NANOSPACE INFRA';
    const partyOneDescription = `A coworking space provider located at ${location}, hereinafter referred to as "Nanospace", represented by its authorized representative.`;
    const partyTwoTitle = `PARTY 2. ${String(companyName).toUpperCase()}`;
    const partyTwoDescription = `Having its office at ${customerAddress}, represented by ${customerName}, hereinafter referred to as the "Client" / "Occupant".`;
    const partyBodyWidth = partyWidth - 24;
    const partyOneHeight = measure(partyOneTitle, { width: partyBodyWidth, fontSize: 9, bold: true }) +
      measure(partyOneDescription, { width: partyBodyWidth, fontSize: 8.1 }) + 58;
    const partyTwoHeight = measure(partyTwoTitle, { width: partyBodyWidth, fontSize: 9, bold: true }) +
      measure(partyTwoDescription, { width: partyBodyWidth, fontSize: 8.1 }) + 58;
    const partyCardHeight = Math.max(100, partyOneHeight, partyTwoHeight);
    ensureSpace(partyCardHeight + 12);
    const partyY = doc.y;
    const drawPartyCard = (x, label, title, description, gstin, accent) => {
      doc.roundedRect(x, partyY, partyWidth, partyCardHeight, 8)
        .fillAndStroke(colors.paleBlue, '#dfe7f1');
      doc.roundedRect(x, partyY, partyWidth, 5, 2).fill(accent);
      doc.fillColor(accent).font('Helvetica-Bold').fontSize(7.3)
        .text(label, x + 12, partyY + 13, { width: partyWidth - 24, lineBreak: false });
      let y = partyY + 29;
      doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(9)
        .text(title, x + 12, y, { width: partyBodyWidth, lineGap: 1.5 });
      y += measure(title, { width: partyBodyWidth, fontSize: 9, bold: true }) + 4;
      doc.fillColor(colors.muted).font('Helvetica').fontSize(8.1)
        .text(description, x + 12, y, { width: partyBodyWidth, lineGap: 1.5 });
      y += measure(description, { width: partyBodyWidth, fontSize: 8.1 }) + 5;
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(7.6)
        .text(`GSTIN: ${gstin || '________________'}`, x + 12, y, { width: partyBodyWidth, lineBreak: false });
    };
    drawPartyCard(margin, 'SERVICE PROVIDER', partyOneTitle, partyOneDescription, '36AADPN8265F1ZV', colors.navy);
    drawPartyCard(margin + partyWidth + partyGap, 'CLIENT OR OCCUPANT', partyTwoTitle, partyTwoDescription, agreement.gstin, colors.red);
    doc.y = partyY + partyCardHeight + 14;

    section('1. Purpose');
    write('This MOU outlines the terms and conditions under which Nanospace agrees to allocate and provide coworking space to the Client as per the mutually agreed terms.');

    section('2. Rent & Allocated Space & Terms');
    const infoGap = 9;
    const infoWidth = (contentWidth - infoGap) / 2;
    const productInfoHeight = Math.max(40, measure(usage, { width: contentWidth - 20, fontSize: 8.7 }) + 27);
    const locationInfoHeight = Math.max(48, measure(location, { width: contentWidth - 20, fontSize: 8.4 }) + 27);
    ensureSpace(productInfoHeight + locationInfoHeight + 86);
    let infoY = doc.y;
    infoCard('Cabin / Products Allocated', usage, margin, infoY, contentWidth, productInfoHeight, { bold: true });
    infoY += productInfoHeight + 8;
    infoCard('Location', location, margin, infoY, contentWidth, locationInfoHeight, { fontSize: 8.4 });
    infoY += locationInfoHeight + 8;
    infoCard('Usage Start Date', startDate, margin, infoY, infoWidth, 48);
    infoCard('Negotiated Rent per Month', `${money(monthlyRent)} + GST`, margin + infoWidth + infoGap, infoY, infoWidth, 48, { bold: true });
    infoY += 56;
    infoCard('Security Deposit Received', `${depositTerm}: ${money(deposit)} + GST`, margin, infoY, contentWidth, 48, { bold: true });
    doc.y = infoY + 58;

    let agreementItems = Array.isArray(agreement.items) ? agreement.items : [];
    if (typeof agreement.items === 'string') {
      try {
        agreementItems = JSON.parse(agreement.items);
      } catch (error) {
        agreementItems = [];
      }
    }
    if (agreementItems.length) {
      ensureSpace(64);
      write('Selected products / services and agreed amounts', { bold: true, fontSize: 9.2, color: colors.navy, after: 5 });
      const tableX = margin;
      const tableWidth = contentWidth;
      const columns = [tableX, tableX + 200, tableX + 260, tableX + 325, tableX + 378, tableX + tableWidth];
      const drawItemsHeader = (continued = false) => {
        if (continued) write('PRODUCTS / SERVICES (CONTINUED)', { fontSize: 8, bold: true, color: colors.navy, after: 4 });
        const y = doc.y;
        doc.roundedRect(tableX, y, tableWidth, 23, 5).fill(colors.navy);
        ['PRODUCT / SERVICE', 'QTY', 'RATE', 'GST', 'AMOUNT'].forEach((label, index) => {
          doc.fillColor(colors.white).font('Helvetica-Bold').fontSize(7)
            .text(label, columns[index] + 5, y + 8, {
              width: columns[index + 1] - columns[index] - 10,
              align: index === 0 ? 'left' : 'right',
              lineBreak: false,
            });
        });
        doc.y = y + 23;
      };
      drawItemsHeader();
      agreementItems.forEach((item, index) => {
        const rate = Number(item.unitRate ?? item.rate ?? 0);
        const quantity = Number(item.quantity ?? 1);
        const subtotal = Number(item.subtotal ?? rate * quantity);
        const tax = Number(item.taxAmount ?? (subtotal * Number(item.taxPercent || 0) / 100));
        const total = Number(item.total ?? subtotal + tax);
        const product = String(item.name || item.description || 'Workspace service');
        const description = item.description && item.name ? String(item.description) : '';
        const productHeight = measure(product, { width: columns[1] - columns[0] - 14, fontSize: 8.2, bold: true });
        const descriptionHeight = description
          ? measure(description, { width: columns[1] - columns[0] - 14, fontSize: 7.3 })
          : 0;
        const rowHeight = Math.max(29, productHeight + descriptionHeight + (description ? 10 : 14));
        if (doc.y + rowHeight + 55 > pageBottom()) {
          addPage();
          drawItemsHeader(true);
        }
        const rowY = doc.y;
        if (index % 2 === 0) doc.rect(tableX, rowY, tableWidth, rowHeight).fill(colors.paleBlue);
        doc.moveTo(tableX, rowY + rowHeight).lineTo(tableX + tableWidth, rowY + rowHeight).lineWidth(0.45).stroke(colors.rule);
        doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(8.2)
          .text(product, columns[0] + 7, rowY + 6, {
            width: columns[1] - columns[0] - 14,
            height: description ? rowHeight - 10 : rowHeight - 6,
            ellipsis: true,
          });
        if (description) {
          doc.fillColor(colors.muted).font('Helvetica').fontSize(7.3)
            .text(description, columns[0] + 7, rowY + 17, {
              width: columns[1] - columns[0] - 14,
              height: rowHeight - 17,
              ellipsis: true,
            });
        }
        doc.fillColor(colors.ink).font('Helvetica').fontSize(7.5)
          .text(`${quantity} ${item.unit || ''}`.trim(), columns[1] + 4, rowY + 9, {
            width: columns[2] - columns[1] - 8, align: 'right',
          })
          .text(money(rate), columns[2] + 4, rowY + 9, {
            width: columns[3] - columns[2] - 8, align: 'right',
          })
          .text(`${Number(item.taxPercent) || 0}%`, columns[3] + 4, rowY + 9, {
            width: columns[4] - columns[3] - 8, align: 'right',
          })
          .font('Helvetica-Bold').text(money(total), columns[4] + 4, rowY + 9, {
            width: columns[5] - columns[4] - 8, align: 'right',
          });
        doc.y = rowY + rowHeight;
      });
      const subtotal = Number(agreementItems.reduce((sum, item) => sum + Number(item.subtotal || 0), 0).toFixed(2));
      const tax = Number(agreementItems.reduce((sum, item) => sum + Number(item.taxAmount || 0), 0).toFixed(2));
      ensureSpace(70);
      const totalBoxWidth = 232;
      const totalBoxX = margin + contentWidth - totalBoxWidth;
      const totalBoxY = doc.y + 7;
      doc.roundedRect(totalBoxX, totalBoxY, totalBoxWidth, 58, 6).fillAndStroke(colors.paleBlue, '#dfe7f1');
      doc.fillColor(colors.muted).font('Helvetica').fontSize(8)
        .text(`Subtotal: ${money(subtotal)}`, totalBoxX + 12, totalBoxY + 8, { width: totalBoxWidth - 24, align: 'right' })
        .text(`GST / tax: ${money(tax)}`, totalBoxX + 12, totalBoxY + 22, { width: totalBoxWidth - 24, align: 'right' });
      doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(9)
        .text(`Total including tax: ${money(subtotal + tax)}`, totalBoxX + 12, totalBoxY + 39, {
          width: totalBoxWidth - 24,
          align: 'right',
        });
      doc.y = totalBoxY + 66;
    }

    section('3. Coworking Amenities Provided (Included in Rent)');
    [
      'Meeting room access as per the agreed monthly usage limit (10 hours).',
      'High-speed internet connectivity.',
      'Fully furnished cabin and workstations with ergonomic seating.',
      'Electricity, water, and air conditioning.',
      'Housekeeping and office support services.',
      'Tea, coffee, and drinking water.',
      'Cafeteria and pantry access.',
      'Reception and visitor handling.',
      'Common lounge area.',
    ].forEach(bullet);
    write('Charges for additional services, usage beyond the agreed limits, or any of the above facilities are subject to change as per the management decision of Nanospace.', {
      fontSize: 8.7,
      color: colors.muted,
      after: 7,
    });

    section('4. Terms & Conditions');
    numberTerms.forEach((term, index) => numberedTerm(index + 1, term));
    if (agreement.terms) {
      write('Additional terms agreed by the parties:', { bold: true, color: colors.navy, after: 4 });
      String(agreement.terms).split(/\r?\n/).filter(Boolean).forEach((term, index) => numberedTerm(numberTerms.length + index + 1, term));
    }

    section('Payments');
    write('All payments towards the rentals shall be made to the following account:', { after: 4 });
    const accountRows = [
      ['Company Account Number', '45487978548'],
      ['Account Name', 'Vijaya Krishna Movies'],
      ['IFSC', 'SBIN0018047'],
      ['Branch', 'SBI, NANAKRAMGUDA'],
      ['GSTIN', '36AADPN8265F1ZJ'],
    ];
    const accountCardHeight = 24 + accountRows.length * 22;
    ensureSpace(accountCardHeight + 8);
    const accountY = doc.y;
    doc.roundedRect(margin, accountY, contentWidth, accountCardHeight, 7).fillAndStroke(colors.paleBlue, '#dfe7f1');
    accountRows.forEach(([label, value], index) => {
      const rowY = accountY + 10 + index * 22;
      if (index > 0) doc.moveTo(margin + 12, rowY - 4).lineTo(margin + contentWidth - 12, rowY - 4).lineWidth(0.35).stroke(colors.rule);
      doc.fillColor(colors.muted).font('Helvetica-Bold').fontSize(8)
        .text(label, margin + 12, rowY, { width: 180, lineBreak: false });
      doc.fillColor(colors.ink).font('Helvetica').fontSize(8.2)
        .text(value, margin + 200, rowY, { width: contentWidth - 212, lineBreak: false });
    });
    doc.y = accountY + accountCardHeight + 9;

    section('5. Termination Clause');
    [
      'Non-payment of rent beyond the 6th of any month may lead to suspension or termination of the workspace arrangement at the discretion of Nanospace.',
      'In case of termination due to non-payment or breach of the agreed terms, refund of any advance/security deposit shall be subject to the applicable terms of this agreement.',
      'Nanospace reserves the right to terminate the agreement in case of material breach of the terms and conditions by the Client.',
    ].forEach(bullet);

    section('6. Governing Law');
    write('This MOU shall be governed by and interpreted in accordance with the laws of India, and any disputes arising out of or in connection with this MOU shall be subject to the jurisdiction of the courts in Hyderabad, Telangana.');

    section('7. Acknowledgment & Acceptance');
    write('By signing below, both parties acknowledge that they have read, understood, and agreed to the terms and conditions of this Agreement & Memorandum of Understanding.', {
      after: 8,
    });
    const signatureGap = 12;
    const signatureWidth = (contentWidth - signatureGap) / 2;
    const signatureHeight = agreement.gstin ? 146 : 133;
    ensureSpace(signatureHeight + 24);
    const signatureY = doc.y;
    const signatureCard = (x, title, accent, fields) => {
      doc.roundedRect(x, signatureY, signatureWidth, signatureHeight, 7).fillAndStroke(colors.white, colors.rule);
      doc.roundedRect(x, signatureY, signatureWidth, 28, 7).fill(accent);
      doc.rect(x, signatureY + 20, signatureWidth, 8).fill(accent);
      doc.fillColor(colors.white).font('Helvetica-Bold').fontSize(7.5)
        .text(title, x + 10, signatureY + 10, { width: signatureWidth - 20, lineBreak: false });
      let fieldY = signatureY + 38;
      fields.forEach(([label, value]) => {
        doc.fillColor(colors.muted).font('Helvetica-Bold').fontSize(7)
          .text(label, x + 10, fieldY, { width: 70, lineBreak: false });
        doc.fillColor(colors.ink).font('Helvetica').fontSize(7.4)
          .text(value || '________________________________', x + 78, fieldY, {
            width: signatureWidth - 88,
            lineBreak: false,
            ellipsis: true,
          });
        doc.moveTo(x + 78, fieldY + 12).lineTo(x + signatureWidth - 10, fieldY + 12).lineWidth(0.35).stroke(colors.rule);
        fieldY += 18;
      });
    };
    signatureCard(margin, 'FOR VIJAYA KRISHNA MOVIES ALLIANCE NANOSPACE INFRA', colors.navy, [
      ['Signature', ''],
      ['Name', ''],
      ['Designation', ''],
      ['Phone', '+91 90632 95358'],
      ['Email', 'admin@nanospaceindia.com'],
      ['Date', ''],
    ]);
    signatureCard(margin + signatureWidth + signatureGap, `FOR ${String(companyName).toUpperCase()}`, colors.red, [
      ['Signature', ''],
      ['Name', agreement.customer_signed_name || customerName],
      ['Company', companyName],
      ...(agreement.gstin ? [['GSTIN', agreement.gstin]] : []),
      ['Date', ''],
    ]);
    doc.y = signatureY + signatureHeight + 12;
    if (agreement.customer_signed_at) {
      write(`Electronically accepted by ${agreement.customer_signed_name || customerName} on ${new Date(agreement.customer_signed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}.`, {
        fontSize: 7.7,
        color: colors.muted,
        after: 2,
      });
      write(`Signing location: ${agreement.customer_sign_location || 'Not recorded'}`, { fontSize: 7.7, color: colors.muted, after: 8 });
    }
    ensureSpace(72);
    const witnessY = doc.y;
    doc.roundedRect(margin, witnessY, contentWidth, 66, 7).fillAndStroke(colors.paleBlue, '#dfe7f1');
    doc.fillColor(colors.navy).font('Helvetica-Bold').fontSize(8.5)
      .text('WITNESSES', margin + 12, witnessY + 9, { width: contentWidth - 24, lineBreak: false });
    const witnessWidth = (contentWidth - 36) / 2;
    const witness = (index, x) => {
      doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(7.7)
        .text(`${index}. Signature`, x, witnessY + 29, { width: 67, lineBreak: false });
      doc.moveTo(x + 66, witnessY + 40).lineTo(x + witnessWidth - 3, witnessY + 40).lineWidth(0.4).stroke(colors.rule);
      doc.fillColor(colors.ink).font('Helvetica-Bold').fontSize(7.7)
        .text('Name', x, witnessY + 47, { width: 67, lineBreak: false });
      doc.moveTo(x + 66, witnessY + 58).lineTo(x + witnessWidth - 3, witnessY + 58).lineWidth(0.4).stroke(colors.rule);
    };
    witness(1, margin + 12);
    witness(2, margin + 24 + witnessWidth);
    doc.y = witnessY + 72;
  }, { margin: { top: 88, right: 48, bottom: 56, left: 48 } });
}

async function generateInvoicePdf(invoice) {
  const taxRate = Number(invoice.tax_rate ?? (invoice.subtotal ? invoice.tax_amount / invoice.subtotal * 100 : 18));
  const items = Array.isArray(invoice.items) && invoice.items.length
    ? invoice.items.map((item) => ({
      ...item,
      unitRate: item.unitRate ?? item.unit_rate ?? item.rate,
      taxPercent: item.taxPercent ?? item.tax_percent ?? taxRate,
    }))
    : [{
      name: 'Coworking services',
      unitRate: Number(invoice.subtotal || 0),
      quantity: 1,
      subtotal: Number(invoice.subtotal || 0),
      taxAmount: Number(invoice.tax_amount || 0),
      total: Number(invoice.total_amount || 0),
      taxPercent: taxRate,
      hsn_sac: '9973',
    }];
  const dueDate = invoice.due_date
    ? new Date(invoice.due_date).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    })
    : 'the due date shown above';

  return generateQuotationPdf({
    ...invoice,
    quotation_number: invoice.invoice_number || invoice.id,
    created_at: invoice.issue_date || invoice.created_at,
    valid_until: invoice.due_date,
    items,
    tax_rate: taxRate,
    tax_mode: invoice.tax_mode === 'IGST' ? 'IGST' : 'CGST_SGST',
    discount_amount: 0,
    terms_and_conditions: invoice.terms_and_conditions || [
      `Payment is due by ${dueDate}.`,
      'Please mention the invoice number when making payment.',
      'Applicable taxes are included as shown in the invoice totals.',
      'This is an electronically generated invoice.',
    ].join('\n'),
  }, 'invoice');
}

async function generateQuotationPdf(quotation, documentType = 'quotation') {
  return createPdfBuffer((doc) => {
    const isInvoice = documentType === 'invoice';
    const documentTitle = isInvoice ? 'INVOICE' : 'QUOTATION';
    const documentNumber = isInvoice
      ? quotation.invoice_number || quotation.quotation_number || quotation.id || 'INV-01'
      : quotation.quotation_number || quotation.id || 'QT-01';
    const money = (value) => `INR ${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const left = 40;
    const right = doc.page.width - 40;
    const width = right - left;
    const items = Array.isArray(quotation.items) ? quotation.items : [];
    const subtotal = Number(quotation.subtotal || 0);
    const tax = Number(quotation.tax_amount || 0);
    const cgst = Number((tax / 2).toFixed(2));
    const sgst = Number((tax - cgst).toFixed(2));
    const discount = Number(quotation.discount_amount || 0);
    const total = Number(quotation.total_amount || subtotal + tax - discount);
    const taxRate = Number(quotation.tax_rate ?? 18);
    const taxMode = quotation.tax_mode === 'IGST' ? 'IGST' : 'CGST_SGST';
    const branchDetails = getQuotationBranchDetails(quotation.branch_name || quotation.branch);
    const defaultQuotationTerms = isInvoice ? [
      `Payment is due by ${quotation.due_date ? new Date(quotation.due_date).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }) : 'the due date shown above'}.`,
      'Please mention the invoice number when making payment.',
      'Applicable taxes are included as shown in the invoice totals.',
      'This is an electronically generated invoice.',
    ] : [
      'Facilities and amenities are as described in this quotation and selected plan.',
      "Security deposit: two months' rent; one month's advance rent.",
      'Payments made are non-refundable.',
      'A two-month notice period applies to termination.',
      'Operating hours: 9:00 AM-6:00 PM.',
      'One shift, with a maximum of 10 hours per day.',
      'This quotation is valid until the expiry date shown above.',
      'Applicable government taxes will be charged in addition to the quoted amounts.',
      'Late payment penalty: 2% monthly.',
      'KYC documents are required before onboarding.',
      'The customer is responsible for property damage.',
      'NanoSpace is not liable for loss of or damage to personal belongings.',
      'Guest visits are limited to 45 minutes.',
      'Network use must follow NanoSpace policies and applicable law.',
    ];
    const terms = quotation.terms_and_conditions
      ? String(quotation.terms_and_conditions).split(/\r?\n/).map((term) => term.trim()).filter(Boolean)
      : defaultQuotationTerms;
    const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    const twoDigits = (number) => number < 20 ? units[number] : `${tens[Math.floor(number / 10)]}${number % 10 ? ` ${units[number % 10]}` : ''}`;
    const threeDigits = (number) => number < 100 ? twoDigits(number) : `${units[Math.floor(number / 100)]} Hundred${number % 100 ? ` ${twoDigits(number % 100)}` : ''}`;
    const amountWords = (amount) => {
      let rupees = Math.floor(Number(amount) || 0);
      let words = '';
      for (const [place, label] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand'], [100, 'Hundred']]) {
        if (rupees >= place) {
          const count = Math.floor(rupees / place);
          words += `${words ? ' ' : ''}${place === 100 ? threeDigits(count) : `${twoDigits(count)} ${label}`}`;
          rupees %= place;
        }
      }
      if (rupees) words += `${words ? ' ' : ''}${twoDigits(rupees)}`;
      const paise = Math.round(((Number(amount) || 0) % 1) * 100);
      return `Indian Rupees ${words || 'Zero'}${paise ? ` and ${twoDigits(paise)} Paise` : ''} Only`;
    };
    const ink = '#1c2b3d';
    const navy = '#18304e';
    const muted = '#64748b';
    const pale = '#f4f7fb';
    const accent = '#1c748e';
    const drawPage = (continuation = false) => {
      doc.rect(left, 32, width, 4).fill(accent);
      doc.image(QUOTATION_LOGO_PATH, left + 4, 45, { fit: [92, 54] });
      doc.fillColor(ink).font('Helvetica-Bold').fontSize(10).text(branchDetails.headerName, left + 112, 47, { width: 225 });
      doc.font('Helvetica-Bold').fontSize(8).text('NanoSpace Co-Working', left + 112, 62);
      doc.font('Helvetica').fontSize(7).fillColor(muted);
      doc.text(branchDetails.address, left + 112, 76, { width: 225 });
      const addressHeight = doc.heightOfString(branchDetails.address, { width: 225 });
      let contactY = 76 + addressHeight + 3;
      if (branchDetails.isHeadOffice) {
        doc.text('GSTIN  36AADPN8265F1ZJ', left + 112, contactY);
        contactY += 12;
      }
      const branchContact = [branchDetails.phone, branchDetails.email].filter(Boolean).join('  ·  ');
      if (branchContact) {
        doc.text(branchContact, left + 112, contactY);
        contactY += 12;
      }
      if (branchDetails.isHeadOffice) {
        doc.text('www.nanospaceindia.com', left + 112, contactY);
      }
      doc.fillColor(navy).font('Helvetica-Bold').fontSize(14)
        .text(continuation ? `${documentTitle} - CONTINUED` : documentTitle, right - 230, 52, { width: 218, align: 'right' });
      doc.fillColor(accent).fontSize(10)
        .text(documentNumber, right - 230, 76, { width: 218, align: 'right' });
      return 135;
    };
    const date = (value) => value
      ? new Date(value).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })
      : '-';
    let y = drawPage();
    doc.rect(left, y, width, 34).fill(pale);
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(7)
      .text('PLACE OF SUPPLY', left + 12, y + 8)
      .text(isInvoice ? 'INVOICE DATE' : 'QUOTE DATE', left + 190, y + 8)
      .text(isInvoice ? 'DUE DATE' : 'VALID UNTIL', left + 360, y + 8);
    doc.font('Helvetica').fontSize(9).fillColor(ink)
      .text('Telangana (36)', left + 12, y + 20)
      .text(date(quotation.created_at || Date.now()), left + 190, y + 20)
      .text(date(isInvoice ? quotation.due_date || quotation.valid_until : quotation.valid_until), left + 360, y + 20);
    doc.moveTo(left + 174, y + 5).lineTo(left + 174, y + 29).stroke('#d7e0eb');
    doc.moveTo(left + 344, y + 5).lineTo(left + 344, y + 29).stroke('#d7e0eb');
    y += 40;

    const cardWidth = (width - 12) / 2;
    const cardY = y;
    doc.rect(left, cardY, cardWidth, 86).fill('#fafbfd');
    doc.rect(left, cardY, cardWidth, 3).fill(accent);
    doc.rect(left + cardWidth + 12, cardY, cardWidth, 86).fill('#fafbfd');
    doc.rect(left + cardWidth + 12, cardY, cardWidth, 3).fill(accent);
    doc.fillColor(muted).font('Helvetica-Bold').fontSize(7).text('PREPARED FOR', left + 10, cardY + 13);
    doc.fillColor(ink).fontSize(11).text(quotation.customer_name || quotation.customer || 'N/A', left + 10, cardY + 27, { width: cardWidth - 20 });
    doc.font('Helvetica').fontSize(8).fillColor(muted)
      .text(quotation.company_name || 'Individual', left + 10, cardY + 43, { width: cardWidth - 20 })
      .text(quotation.customer_address || 'Address not provided', left + 10, cardY + 54, { width: cardWidth - 20, height: 10, ellipsis: true })
      .text(`${[quotation.customer_email, quotation.customer_phone].filter(Boolean).join('  |  ') || 'Contact not provided'}  |  GSTIN ${quotation.customer_gstin || '—'}`, left + 10, cardY + 67, { width: cardWidth - 20, height: 10, ellipsis: true });
    const locationX = left + cardWidth + 22;
    doc.fillColor(muted).font('Helvetica-Bold').fontSize(7).text('SELECTED BRANCH / SERVICE LOCATION', locationX, cardY + 13);
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(10)
      .text(branchDetails.name, locationX, cardY + 27, { width: cardWidth - 20 });
    doc.font('Helvetica').fontSize(7.5).fillColor(muted)
      .text(branchDetails.address, locationX, cardY + 41, { width: cardWidth - 20, height: 20, ellipsis: true });
    const branchContacts = [branchDetails.phone, branchDetails.email].filter(Boolean).join('  |  ');
    if (branchContacts) {
      doc.fontSize(7).fillColor(ink).text(branchContacts, locationX, cardY + 64, { width: cardWidth - 20, height: 10, ellipsis: true });
    }
    y += 86;
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(10).text(`${documentTitle} DETAILS`, left, y);
    doc.fillColor(muted).font('Helvetica').fontSize(8)
      .text(`${items.length} ${items.length === 1 ? 'item' : 'items'}  |  ${taxMode === 'IGST' ? `IGST ${taxRate}%` : `GST ${taxRate}%`}`, right - 220, y + 1, { width: 220, align: 'right' });
    y += 12;

    const columns = [left, left + 26, left + 236, left + 292, left + 334, left + 404, left + 454, right];
    const drawTableHeader = () => {
      doc.rect(left, y, width, 26).fill(navy);
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7);
      const labels = ['#', 'ITEM / DESCRIPTION', 'SAC', 'QTY', 'RATE (INR)', taxMode === 'IGST' ? 'IGST' : 'GST', 'AMOUNT (INR)'];
      labels.forEach((label, index) => {
        const x = index === 1 ? columns[index] + 8 : columns[index] + 3;
        const textWidth = columns[index + 1] - columns[index] - (index === 1 ? 12 : 6);
        doc.text(label, x, y + 10, { width: textWidth, align: index === 1 ? 'left' : index < 4 ? 'center' : 'right' });
      });
      y += 26;
    };
    drawTableHeader();
    items.forEach((item, index) => {
      const description = String(item.name || item.description || 'Workspace service');
      const detail = item.description && item.name ? String(item.description) : '';
      doc.font('Helvetica').fontSize(8);
      const nameLines = doc.heightOfString(description, { width: columns[2] - columns[1] - 16 });
      const detailLines = detail ? doc.heightOfString(detail, { width: columns[2] - columns[1] - 16 }) : 0;
      const rowHeight = Math.max(26, nameLines + detailLines + (detail ? 8 : 12));
      if (y + rowHeight > 570) {
        doc.addPage();
        y = drawPage(true);
        drawTableHeader();
      }
      if (index % 2 === 0) doc.rect(left, y, width, rowHeight).fill('#f7f9fc');
      doc.moveTo(left, y + rowHeight).lineTo(right, y + rowHeight).stroke('#d7e0eb');
      const rate = Number(item.unitRate ?? item.rate ?? 0);
      const quantity = Number(item.quantity ?? item.qty ?? 1);
      const lineSubtotal = Number(item.subtotal ?? item.lineTotal ?? rate * quantity);
      const lineTaxRate = Number(item.taxPercent ?? item.tax_percent ?? taxRate);
      const lineTax = Number(item.taxAmount ?? (lineSubtotal * lineTaxRate / 100).toFixed(2));
      const lineTotal = Number(item.total ?? (lineSubtotal + lineTax).toFixed(2));
      const middle = y + rowHeight / 2 - 4;
      doc.fillColor(ink).font('Helvetica').fontSize(8)
        .text(String(index + 1), columns[0] + 3, middle, { width: columns[1] - columns[0] - 6, align: 'center' })
        .font('Helvetica-Bold').fontSize(8.5)
        .text(description, columns[1] + 8, y + 7, { width: columns[2] - columns[1] - 16, height: detail ? 13 : rowHeight - 8, ellipsis: true })
        .font('Helvetica').fontSize(7.5).fillColor(muted);
      if (detail) doc.text(detail, columns[1] + 8, y + 20, { width: columns[2] - columns[1] - 16, height: rowHeight - 20, ellipsis: true });
      doc.fillColor(ink).font('Helvetica').fontSize(8)
        .text(item.hsn_sac || item.hsn || '-', columns[2] + 2, middle, { width: columns[3] - columns[2] - 5, align: 'center' })
        .text(String(quantity), columns[3] + 2, middle, { width: columns[4] - columns[3] - 5, align: 'center' })
        .text(money(rate), columns[4] + 2, middle, { width: columns[5] - columns[4] - 5, align: 'right' })
        .text(`${lineTaxRate}%`, columns[5] + 2, middle, { width: columns[6] - columns[5] - 5, align: 'right' })
        .font('Helvetica-Bold').text(money(lineTotal), columns[6] + 2, middle, { width: columns[7] - columns[6] - 6, align: 'right' });
      y += rowHeight;
    });

    const totals = [
      ['Subtotal', subtotal],
      ['Discount', -discount],
      ...(taxMode === 'IGST'
        ? [[`IGST (${taxRate}%)`, tax]]
        : [[`CGST (${taxRate / 2}%)`, cgst], [`SGST (${taxRate / 2}%)`, sgst]]),
      ['Grand Total', total],
    ];
    const summaryHeight = 66;
    if (y + summaryHeight + 190 > 760) {
      doc.addPage();
      y = drawPage(true);
    }
    y += 12;
    const summaryX = left + 306;
    doc.rect(left, y, 290, summaryHeight).fill(pale);
    doc.fillColor(muted).font('Helvetica-Bold').fontSize(7).text('AMOUNT IN WORDS', left + 12, y + 15);
    doc.fillColor(ink).font('Helvetica').fontSize(9)
      .text(amountWords(total), left + 12, y + 31, { width: 262, lineGap: 3 });
    doc.rect(summaryX, y, right - summaryX, summaryHeight).fill('#fafbfd');
    totals.forEach(([label, amount], index) => {
      const rowY = y + 12 + index * 12;
      if (index === totals.length - 1) doc.rect(summaryX + 6, rowY - 4, right - summaryX - 12, 17).fill('#e0edfa');
      doc.fillColor(index === totals.length - 1 ? navy : ink)
        .font(index === totals.length - 1 ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
        .text(label, summaryX + 12, rowY, { width: 115 })
        .text(money(amount), right - 12 - 105, rowY, { width: 105, align: 'right' });
    });
    y += summaryHeight + 8;
    if (quotation.notes) {
      const noteLines = doc.heightOfString(String(quotation.notes), { width, font: 'Helvetica', fontSize: 8 });
      if (y + noteLines + 160 > 760) {
        doc.addPage();
        y = drawPage(true);
      }
      doc.fillColor(ink).font('Helvetica-Bold').fontSize(8).text('Note', left, y);
      doc.font('Helvetica').fontSize(8).fillColor(muted).text(quotation.notes, left + 36, y, { width: width - 36 });
      y += noteLines + 13;
    }

    const termColumns = [terms.slice(0, 7), terms.slice(7)];
    const termFontSize = 7.2;
    const termColumnWidth = (width - 30) / 2;
    const measuredTerms = termColumns.map((column, columnIndex) => column.map((term, index) => ({
      number: columnIndex * 7 + index + 1,
      text: term,
      height: Math.max(12, doc.heightOfString(term, { width: termColumnWidth - 18, font: 'Helvetica', fontSize: termFontSize }) + 2),
    })));
    const termBodyHeight = Math.max(...measuredTerms.map((column) => column.reduce((sum, item) => sum + item.height, 0)));
    const termSectionHeight = 28 + termBodyHeight + 7;
    if (y + termSectionHeight + 65 > 760) {
      doc.addPage();
      y = drawPage(true);
    }
    doc.rect(left, y, width, termSectionHeight).fill('#fafbfd');
    doc.rect(left, y, width, 22).fill(navy);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5).text('TERMS & CONDITIONS', left + 12, y + 7);
    doc.fillColor('#dbeafe').font('Helvetica').fontSize(6.5)
      .text('Please review before confirming', right - 220, y + 8, { width: 208, align: 'right' });
    doc.moveTo(left + width / 2, y + 26).lineTo(left + width / 2, y + termSectionHeight - 5).stroke('#d7e0eb');
    measuredTerms.forEach((column, columnIndex) => {
      let termY = y + 34;
      column.forEach((item) => {
        const columnX = columnIndex === 0 ? left + 10 : left + width / 2 + 10;
        doc.fillColor(accent).font('Helvetica-Bold').fontSize(7.5).text(`${item.number}.`, columnX, termY);
        doc.fillColor(ink).font('Helvetica').fontSize(termFontSize)
          .text(item.text, columnX + 17, termY, { width: termColumnWidth - 19 });
        termY += item.height;
      });
    });
    y += termSectionHeight + 22;
    doc.moveTo(right - 170, y).lineTo(right, y).stroke('#64748b');
    doc.fillColor(ink).font('Helvetica').fontSize(7.5)
      .text(`For ${branchDetails.headerName}`, right - 230, y + 8, { width: 230, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(8).text('Authorized Signatory', right - 230, y + 23, { width: 230, align: 'right' });
    doc.font('Helvetica').fontSize(7).fillColor(muted)
      .text('Thank you for choosing NanoSpace Co-Working.', left, doc.page.height - 60, { width, align: 'center' });
  });
}

async function generatePayslipPdf(payroll) {
  return createPdfBuffer((doc) => {
    doc.rect(0, 0, doc.page.width, 36).fill('#0f766e');
    doc.fillColor('#ffffff').fontSize(16).font('Helvetica-Bold').text('NANOSPACE SALARY PAYSLIP', 40, 12);

    doc.fillColor('#1e293b').fontSize(12).font('Helvetica-Bold').text(`Pay Period: ${payroll.pay_period}`, 40, 60);
    doc.fontSize(10).font('Helvetica')
      .text(`Employee: ${payroll.employee_name || payroll.full_name || 'N/A'}`, 40, 78)
      .text(`Designation: ${payroll.role || 'Employee'}`, 40, 94)
      .text(`Branch: ${payroll.branch_name || 'N/A'}`, 40, 110);

    doc.rect(40, 130, doc.page.width - 80, 1).fill('#cbd5e1');

    doc.rect(40, 145, doc.page.width - 80, 20).fill('#f1f5f9');
    doc.fillColor('#1e293b').fontSize(10).font('Helvetica-Bold')
      .text('Earnings', 50, 151)
      .text('Amount (INR)', 220, 151)
      .text('Deductions', 330, 151)
      .text('Amount (INR)', doc.page.width - 120, 151);

    const basic = Number(payroll.basic_salary || 0);
    const allowances = Number(payroll.allowances || 0);
    const deductions = Number(payroll.deductions || 0);
    const net = Number(payroll.net_salary || (basic + allowances - deductions));

    doc.font('Helvetica').fontSize(9)
      .text('Basic Salary', 50, 175).text(`INR ${basic.toLocaleString('en-IN')}`, 220, 175)
      .text('Provident Fund & Taxes', 330, 175).text(`INR ${deductions.toLocaleString('en-IN')}`, doc.page.width - 120, 175)
      .text('HRA & Allowances', 50, 195).text(`INR ${allowances.toLocaleString('en-IN')}`, 220, 195);

    doc.rect(40, 230, doc.page.width - 80, 1).fill('#cbd5e1');

    doc.font('Helvetica-Bold').fontSize(12)
      .text('Net Salary Paid:', 50, 245)
      .text(`INR ${net.toLocaleString('en-IN')}`, doc.page.width - 150, 245);

    doc.fontSize(9).font('Helvetica').fillColor('#64748b')
      .text(`Status: ${payroll.status || 'COMPLETED'} · Payment Date: ${payroll.pay_date ? new Date(payroll.pay_date).toLocaleDateString('en-IN') : 'Processed'}`, 40, 280);
  });
}

async function generateReceiptPdf(payment) {
  return createPdfBuffer((doc) => {
    doc.rect(0, 0, doc.page.width, 36).fill('#15803d');
    doc.fillColor('#ffffff').fontSize(16).font('Helvetica-Bold').text('NANOSPACE PAYMENT RECEIPT', 40, 12);

    doc.fillColor('#1e293b').fontSize(12).font('Helvetica-Bold').text(`Receipt Ref: ${payment.payment_number || payment.id}`, 40, 60);
    doc.fontSize(10).font('Helvetica')
      .text(`Date: ${new Date(payment.payment_date || payment.due_date || Date.now()).toLocaleDateString('en-IN')}`, 40, 78)
      .text(`Payer: ${payment.customer_name || 'Client'}`, 40, 94)
      .text(`Branch: ${payment.branch_name || 'N/A'}`, 40, 110);

    doc.rect(40, 130, doc.page.width - 80, 1).fill('#cbd5e1');

    doc.fontSize(11).font('Helvetica-Bold').text('Payment Particulars', 40, 145);
    doc.fontSize(10).font('Helvetica')
      .text(`Amount Received: INR ${Number(payment.amount || 0).toLocaleString('en-IN')}`, 40, 165)
      .text(`Payment Mode: ${payment.payment_method || 'UPI'}`, 40, 182)
      .text(`Transaction Status: ${payment.status || 'COMPLETED'}`, 40, 199)
      .text(`Invoice Reference: ${payment.invoice_number || 'INV-DIRECT'}`, 40, 216);

    doc.rect(40, 245, doc.page.width - 80, 1).fill('#cbd5e1');
    doc.fontSize(9).font('Helvetica').fillColor('#64748b')
      .text('This is an electronically generated receipt issued by NanoSpace Coworking.', 40, 265);
  });
}

module.exports = {
  generateAgreementPdf,
  generateInvoicePdf,
  generateQuotationPdf,
  generatePayslipPdf, 
  generateReceiptPdf,
};
