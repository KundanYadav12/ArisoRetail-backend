const sharp = require('sharp');

const ESC = 0x1b;
const GS = 0x1d;

function escXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatCompactDateTime(dateVal) {
  const d = dateVal ? new Date(dateVal) : new Date();
  if (isNaN(d.getTime())) return '';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = String(d.getFullYear());
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}-${mm}-${yyyy} ${hh}:${min}:${ss}`;
}

function formatPaymentModeLabel(order = {}) {
  const pd = order.payment_details;
  if (pd) {
    try {
      const parsed = typeof pd === 'string' ? JSON.parse(pd) : pd;
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed
          .filter(p => p && (p.mode || p.method) && parseFloat(p.amount || 0) > 0)
          .map(p => `${String(p.mode || p.method).toUpperCase()}: ${parseFloat(p.amount).toFixed(0)}`)
          .join(' / ') || String(order.payment_mode || 'CASH').toUpperCase();
      }
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const entries = Object.entries(parsed).filter(([, v]) => parseFloat(v || 0) > 0);
        if (entries.length > 0) {
          return entries.map(([k, v]) => `${k.toUpperCase()}: ${parseFloat(v).toFixed(0)}`).join(' / ');
        }
      }
    } catch (_) {}
  }
  const raw = String(order.payment_mode || 'CASH').toUpperCase();
  if (['DUE', 'UDHAR', 'CREDIT'].includes(raw)) return 'CREDIT';
  return raw;
}

function wrapTextByChars(text, maxChars) {
  const clean = String(text || '').trim();
  if (!clean) return [''];
  const words = clean.split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      if (word.length <= maxChars) {
        current = word;
      } else {
        for (let i = 0; i < word.length; i += maxChars) {
          lines.push(word.slice(i, i + maxChars));
        }
      }
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      if (word.length <= maxChars) {
        current = word;
      } else {
        current = '';
        for (let i = 0; i < word.length; i += maxChars) {
          const slice = word.slice(i, i + maxChars);
          if (i + maxChars >= word.length) current = slice;
          else lines.push(slice);
        }
      }
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

function computeCompactData(order = {}, items = [], restaurant = {}, settings = {}) {
  const s = settings || {};
  const storeName = (s.restaurant_name || restaurant.name || 'RETAIL STORE').trim();
  const phone = (s.phone || restaurant.phone || '').trim();
  const address = (s.address || restaurant.address || '').trim();
  const showAddress = s.show_address === undefined ? true : Boolean(Number(s.show_address));
  const showMrpSavings = s.show_mrp_savings === undefined ? true : Boolean(Number(s.show_mrp_savings));
  const showThankYou = Boolean(Number(s.show_thank_you || 0));
  const showGstSummary = Boolean(Number(s.show_gst_summary || 0));
  const gstEnabled = s.gst_enabled === undefined ? true : Boolean(Number(s.gst_enabled));
  const gstNumber = (s.gst_number || restaurant.gst_number || '').trim();

  const taxAmount = parseFloat(order.tax_amount || 0) || 0;
  const discountAmount = parseFloat(order.discount_amount || 0) || 0;
  const totalAmount = parseFloat(order.total_amount || 0) || 0;
  const isGstTaxInvoice = gstEnabled && !!gstNumber && (taxAmount > 0 || order.tax_invoice_type === 'TAX_INVOICE');
  const includeGstBlock = showGstSummary || isGstTaxInvoice;

  let totalQty = 0;
  let mrpSavings = 0;

  const normalizedItems = (items || []).map((item, idx) => {
    const price = parseFloat(item.price ?? item.unit_price ?? 0) || 0;
    const isWeight = Boolean(item.is_weight_based);
    const weightVal = parseFloat(item.item_weight || 0) || 0;
    const qtyNum = isWeight ? (weightVal > 0 ? weightVal : 1) : (parseFloat(item.quantity ?? item.qty ?? 1) || 1);
    totalQty += isWeight ? 1 : qtyNum;

    const rawMrp = item.mrp !== undefined && item.mrp !== null && item.mrp !== '' ? parseFloat(item.mrp) : NaN;
    const effectiveMrp = !isNaN(rawMrp) && rawMrp > 0 ? rawMrp : price;
    if (effectiveMrp > price) {
      mrpSavings += (effectiveMrp - price) * qtyNum;
    }

    const lineTotal = item.total_price !== undefined && item.total_price !== null
      ? parseFloat(item.total_price)
      : price * qtyNum;

    const isOpenItem = Boolean(item.is_open_item);
    const code = isOpenItem ? '' : String(item.item_code || item.sku || item.barcode || '').trim();
    const qtyDisplay = isWeight
      ? `${qtyNum.toFixed(3)} ${item.weight_unit || 'kg'}`
      : (Number.isInteger(qtyNum) ? String(qtyNum) : qtyNum.toFixed(2));

    return {
      sn: idx + 1,
      name: String(item.name || item.item_name || 'Item'),
      code,
      qtyDisplay,
      mrpDisplay: effectiveMrp.toFixed(2),
      amountDisplay: lineTotal.toFixed(2)
    };
  });

  const billNo = order.unique_order_number || (order.id ? `ORD-${order.id}` : 'TEST-999');
  const dtStr = formatCompactDateTime(order.created_at);
  const paymentLabel = formatPaymentModeLabel(order);

  return {
    storeName,
    phone,
    address: showAddress ? address : '',
    gstNumber,
    includeGstBlock,
    taxType: order.tax_type || 'intra',
    taxAmount,
    discountAmount,
    totalAmount,
    totalQty: Number.isInteger(totalQty) ? String(totalQty) : totalQty.toFixed(2),
    mrpSavings,
    showMrpSavings,
    showThankYou,
    thankYouMessage: (s.thank_you_message || 'Thank You! Visit Again.').trim(),
    billNo,
    dtStr,
    paymentLabel,
    items: normalizedItems
  };
}

function buildCompactReceiptSvg(order, items, restaurant, settings = {}, is2Inch = false) {
  const width = is2Inch ? 384 : 576;
  const padX = is2Inch ? 4 : 8;
  const usableW = width - padX * 2;
  const data = computeCompactData(order, items, restaurant, settings);

  const fontSizeBase = is2Inch ? 11 : 14;
  const fontSizeSmall = is2Inch ? 10 : 12;
  const fontSizeTitle = is2Inch ? 16 : 21;
  const fontSizeTotal = is2Inch ? 15 : 20;
  const fontFamily = "'Segoe UI', 'Nirmala UI', 'Mangal', Arial, sans-serif";

  const colWidths = is2Inch
    ? [24, 136, 48, 46, 56, 66] // sum = 376
    : [34, 214, 76, 68, 78, 90]; // sum = 560

  const colX = [padX];
  for (let i = 0; i < colWidths.length; i++) {
    colX.push(colX[i] + colWidths[i]);
  }

  const elements = [];
  let y = is2Inch ? 10 : 14;

  // Header: Store name (bold + underlined)
  y += fontSizeTitle;
  elements.push(
    `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeTitle}" font-weight="800" text-decoration="underline" fill="#000">${escXml(data.storeName)}</text>`
  );
  y += 6;

  if (data.phone) {
    y += fontSizeSmall + 2;
    elements.push(
      `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">Mob: ${escXml(data.phone)}</text>`
    );
  }
  if (data.address) {
    const addrLines = wrapTextByChars(data.address, is2Inch ? 40 : 54);
    for (const al of addrLines) {
      y += fontSizeSmall + 2;
      elements.push(
        `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="500" fill="#000">${escXml(al)}</text>`
      );
    }
  }
  if (data.includeGstBlock && data.gstNumber) {
    y += fontSizeSmall + 2;
    elements.push(
      `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">GSTIN: ${escXml(data.gstNumber)}</text>`
    );
  }

  y += is2Inch ? 12 : 16;
  // Bill line: No: on left, Dt: on right
  elements.push(
    `<text x="${padX}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">No: ${escXml(data.billNo)}</text>`
  );
  elements.push(
    `<text x="${width - padX}" y="${y}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">Dt: ${escXml(data.dtStr)}</text>`
  );
  y += 6;

  // Table start
  const tableTop = y;
  const headerH = is2Inch ? 22 : 26;
  const headers = ['Sn', 'Particulars', 'Code', 'Qty', 'M.R.P.', 'Amount'];
  const headerAlign = ['middle', 'start', 'middle', 'end', 'end', 'end'];

  // Header background line
  y += headerH;
  elements.push(`<line x1="${padX}" y1="${y}" x2="${padX + usableW}" y2="${y}" stroke="#000" stroke-width="1.5"/>`);

  for (let c = 0; c < headers.length; c++) {
    const align = headerAlign[c];
    let tx = colX[c] + 4;
    if (align === 'middle') tx = colX[c] + colWidths[c] / 2;
    else if (align === 'end') tx = colX[c + 1] - 4;
    elements.push(
      `<text x="${tx}" y="${tableTop + headerH - 7}" text-anchor="${align}" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="800" fill="#000">${headers[c]}</text>`
    );
  }

  // Rows
  const maxPartChars = is2Inch ? 18 : 25;
  const lineH = is2Inch ? 14 : 18;

  for (const item of data.items) {
    const nameLines = wrapTextByChars(item.name, maxPartChars);
    const rowH = Math.max(is2Inch ? 20 : 24, nameLines.length * lineH + 6);
    const rowTop = y;

    // Sn
    elements.push(
      `<text x="${colX[0] + colWidths[0] / 2}" y="${rowTop + lineH}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">${item.sn}</text>`
    );
    // Particulars (wrapped)
    nameLines.forEach((nl, li) => {
      elements.push(
        `<text x="${colX[1] + 4}" y="${rowTop + lineH + li * lineH}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeBase}" font-weight="700" fill="#000">${escXml(nl)}</text>`
      );
    });
    // Code
    if (item.code) {
      elements.push(
        `<text x="${colX[2] + colWidths[2] / 2}" y="${rowTop + lineH}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall - 1}" font-weight="500" fill="#000">${escXml(item.code.slice(0, is2Inch ? 7 : 10))}</text>`
      );
    }
    // Qty
    elements.push(
      `<text x="${colX[4] - 3}" y="${rowTop + lineH}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">${escXml(item.qtyDisplay)}</text>`
    );
    // MRP
    elements.push(
      `<text x="${colX[5] - 3}" y="${rowTop + lineH}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">${escXml(item.mrpDisplay)}</text>`
    );
    // Amount
    elements.push(
      `<text x="${colX[6] - 3}" y="${rowTop + lineH}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeBase}" font-weight="700" fill="#000">${escXml(item.amountDisplay)}</text>`
    );

    y += rowH;
    elements.push(`<line x1="${padX}" y1="${y}" x2="${padX + usableW}" y2="${y}" stroke="#000" stroke-width="1"/>`);
  }

  const tableBottom = y;
  // Outer box & column vertical lines
  elements.push(`<rect x="${padX}" y="${tableTop}" width="${usableW}" height="${tableBottom - tableTop}" fill="none" stroke="#000" stroke-width="1.5"/>`);
  for (let c = 1; c < colX.length - 1; c++) {
    elements.push(`<line x1="${colX[c]}" y1="${tableTop}" x2="${colX[c]}" y2="${tableBottom}" stroke="#000" stroke-width="1"/>`);
  }

  // Optional Discount & GST Summary before Total
  if (data.discountAmount > 0) {
    y += fontSizeSmall + 6;
    elements.push(
      `<text x="${padX}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">Discount:</text>`
    );
    elements.push(
      `<text x="${width - padX}" y="${y}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">-Rs. ${data.discountAmount.toFixed(2)}</text>`
    );
  }

  if (data.includeGstBlock && data.taxAmount > 0) {
    if (data.taxType === 'inter') {
      y += fontSizeSmall + 5;
      elements.push(
        `<text x="${padX}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">IGST:</text>`
      );
      elements.push(
        `<text x="${width - padX}" y="${y}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">Rs. ${data.taxAmount.toFixed(2)}</text>`
      );
    } else {
      const half = (data.taxAmount / 2).toFixed(2);
      y += fontSizeSmall + 5;
      elements.push(
        `<text x="${padX}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="600" fill="#000">CGST + SGST:</text>`
      );
      elements.push(
        `<text x="${width - padX}" y="${y}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">Rs. ${half} + ${half}</text>`
      );
    }
  }

  // Footer: Large bold Total: with payment mode, total qty, and grand total
  y += fontSizeTotal + 10;
  elements.push(
    `<text x="${padX}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeTotal}" font-weight="800" fill="#000">Total:</text>`
  );
  elements.push(
    `<text x="${padX + (is2Inch ? 60 : 88)}" y="${y}" text-anchor="start" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="800" fill="#000">${escXml(data.paymentLabel)} | Qty: ${escXml(data.totalQty)}</text>`
  );
  elements.push(
    `<text x="${width - padX}" y="${y}" text-anchor="end" font-family="${fontFamily}" font-size="${fontSizeTotal}" font-weight="800" fill="#000">${data.totalAmount.toFixed(2)}</text>`
  );
  y += 6;
  elements.push(`<line x1="${padX}" y1="${y}" x2="${padX + usableW}" y2="${y}" stroke="#000" stroke-width="1.5"/>`);

  if (data.showMrpSavings && data.mrpSavings > 0.009) {
    y += fontSizeBase + 6;
    elements.push(
      `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeBase}" font-weight="800" fill="#000">You Saved (Rs.): ${data.mrpSavings.toFixed(2)}</text>`
    );
  }

  if (data.showThankYou && data.thankYouMessage) {
    y += fontSizeSmall + 6;
    elements.push(
      `<text x="${width / 2}" y="${y}" text-anchor="middle" font-family="${fontFamily}" font-size="${fontSizeSmall}" font-weight="700" fill="#000">${escXml(data.thankYouMessage)}</text>`
    );
  }

  const totalHeight = y + (is2Inch ? 14 : 18);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}">
    <rect x="0" y="0" width="${width}" height="${totalHeight}" fill="#ffffff"/>
    ${elements.join('\n    ')}
  </svg>`;

  return { svg, width, height: totalHeight };
}

async function renderCompactReceiptEscPosRaster(order, items, restaurant, settings = {}, is2Inch = false) {
  const { svg } = buildCompactReceiptSvg(order, items, restaurant, settings, is2Inch);
  const { data, info } = await sharp(Buffer.from(svg))
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = info.width;
  const height = info.height;
  const widthBytes = Math.ceil(width / 8);
  const chunks = [];

  chunks.push(Buffer.from([ESC, 0x40])); // ESC @ init
  chunks.push(Buffer.from([ESC, 0x61, 0x01])); // Center align

  const SLICE_HEIGHT = 256;
  for (let sliceY = 0; sliceY < height; sliceY += SLICE_HEIGHT) {
    const sliceH = Math.min(SLICE_HEIGHT, height - sliceY);
    const xL = widthBytes % 256;
    const xH = Math.floor(widthBytes / 256);
    const yL = sliceH % 256;
    const yH = Math.floor(sliceH / 256);

    chunks.push(Buffer.from([GS, 0x76, 0x30, 0x00, xL, xH, yL, yH]));
    const band = Buffer.alloc(widthBytes * sliceH);
    let bIdx = 0;

    for (let r = 0; r < sliceH; r++) {
      const gy = sliceY + r;
      for (let cb = 0; cb < widthBytes; cb++) {
        let byteVal = 0;
        for (let bit = 0; bit < 8; bit++) {
          const gx = cb * 8 + bit;
          if (gx < width && data[gy * width + gx] < 160) {
            byteVal |= (1 << (7 - bit));
          }
        }
        band[bIdx++] = byteVal;
      }
    }
    chunks.push(band);
  }

  chunks.push(Buffer.from([ESC, 0x64, 0x03])); // Feed 3 lines
  chunks.push(Buffer.from([ESC, 0x40])); // Reset
  chunks.push(Buffer.from([GS, 0x56, 0x42, 0x00])); // Cut paper

  return Buffer.concat(chunks);
}

module.exports = {
  buildCompactReceiptSvg,
  renderCompactReceiptEscPosRaster,
  computeCompactData
};

