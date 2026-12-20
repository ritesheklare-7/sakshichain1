import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

// WinAnsi-safe sanitizer for StandardFonts in pdf-lib
function safePdfText(value) {
  return String(value ?? '—')
    .replace(/[^\x20-\x7E]/g, '?')
    .trim() || '—';
}

function wrapText(text, maxChars) {
  const str = safePdfText(text);
  const lines = [];
  for (let i = 0; i < str.length; i += maxChars) {
    lines.push(str.slice(i, i + maxChars));
  }
  return lines.length ? lines : ['—'];
}

export async function generateCertificatePdf(evidence, verifyUrl) {
  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4
  const { width, height } = page.getSize();

  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  const navy = rgb(20 / 255, 43 / 255, 82 / 255);
  const blue = rgb(36 / 255, 107 / 255, 206 / 255);
  const textDark = rgb(16 / 255, 32 / 255, 56 / 255);
  const muted = rgb(75 / 255, 93 / 255, 119 / 255);
  const green = rgb(22 / 255, 131 / 255, 74 / 255);
  const red = rgb(217 / 255, 54 / 255, 54 / 255);
  const border = rgb(203 / 255, 213 / 255, 225 / 255);
  const lightBg = rgb(246 / 255, 248 / 255, 252 / 255);

  // Outer frame
  page.drawRectangle({
    x: 24,
    y: 24,
    width: width - 48,
    height: height - 48,
    borderColor: navy,
    borderWidth: 2,
  });
  page.drawRectangle({
    x: 29,
    y: 29,
    width: width - 58,
    height: height - 58,
    borderColor: border,
    borderWidth: 0.75,
  });

  // Header band
  page.drawRectangle({
    x: 29,
    y: height - 104,
    width: width - 58,
    height: 75,
    color: navy,
  });

  page.drawText('SakshiChain', {
    x: 48,
    y: height - 62,
    size: 20,
    font: bold,
    color: rgb(1, 1, 1),
  });
  page.drawText('Section 63 BSA Style DRAFT Certificate', {
    x: 48,
    y: height - 82,
    size: 12,
    font: bold,
    color: rgb(0.75, 0.87, 1),
  });
  page.drawText('DEMO ONLY - USE DUMMY FILES', {
    x: width - 220,
    y: height - 62,
    size: 9,
    font: bold,
    color: rgb(0.99, 0.9, 0.54),
  });

  // QR Code
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 240,
    margin: 1,
    color: { dark: '#142B52', light: '#FFFFFF' },
  });
  const qrBytes = Uint8Array.from(atob(qrDataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const qrImage = await pdfDoc.embedPng(qrBytes);

  let y = height - 130;

  // Section heading: Evidence Details
  page.drawText('Evidence Identification & Hash Record', {
    x: 48,
    y,
    size: 12,
    font: bold,
    color: navy,
  });
  y -= 8;
  page.drawLine({ start: { x: 48, y }, end: { x: width - 48, y }, thickness: 1, color: blue });
  y -= 18;

  // Draw QR on right side
  page.drawRectangle({
    x: width - 162,
    y: y - 102,
    width: 112,
    height: 120,
    color: lightBg,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawImage(qrImage, { x: width - 154, y: y - 80, width: 96, height: 96 });
  page.drawText('Scan to verify', { x: width - 135, y: y - 95, size: 8, font: bold, color: muted });

  const detailRows = [
    ['Case Title', safePdfText(evidence.caseTitle)],
    ['File Name', safePdfText(evidence.fileName)],
    ['File Size', `${evidence.size} bytes`],
    ['MIME Type', safePdfText(evidence.mime)],
    ['Algorithm', 'SHA-256 (Browser WebCrypto)'],
    ['Upload Time (UTC)', safePdfText(new Date(evidence.createdAt).toISOString())],
    [
      'Chain Status',
      evidence.chain?.intact
        ? 'INTACT - All entries verified'
        : `BROKEN at entry #${evidence.chain?.brokenAtSeq ?? '?'}`,
    ],
  ];

  for (const [label, value] of detailRows) {
    page.drawText(`${label}:`, { x: 48, y, size: 9, font: bold, color: muted });
    const isStatus = label === 'Chain Status';
    const valColor = isStatus ? (evidence.chain?.intact ? green : red) : textDark;
    const clipped = value.length > 44 ? `${value.slice(0, 41)}...` : value;
    page.drawText(clipped, { x: 158, y, size: 9, font: isStatus ? bold : font, color: valColor });
    y -= 16;
  }

  y -= 8;
  page.drawText('SHA-256 Digest:', { x: 48, y, size: 9, font: bold, color: muted });
  y -= 14;
  page.drawRectangle({
    x: 48,
    y: y - 6,
    width: width - 96,
    height: 22,
    color: lightBg,
    borderColor: border,
    borderWidth: 0.75,
  });
  page.drawText(safePdfText(evidence.sha256), { x: 56, y: y + 1, size: 8.5, font: mono, color: navy });
  y -= 28;

  // Full Custody Table
  page.drawText('Chain of Custody Log (Append-Only)', {
    x: 48,
    y,
    size: 12,
    font: bold,
    color: navy,
  });
  y -= 8;
  page.drawLine({ start: { x: 48, y }, end: { x: width - 48, y }, thickness: 1, color: blue });
  y -= 20;

  const colX = [48, 76, 136, 240, 344, 466];
  const headers = ['#', 'Action', 'From', 'To', 'Timestamp (UTC)', 'Hash Prefix'];
  page.drawRectangle({ x: 48, y: y - 4, width: width - 96, height: 18, color: lightBg, borderColor: border, borderWidth: 0.75 });
  headers.forEach((h, i) => {
    page.drawText(h, { x: colX[i] + 3, y: y + 2, size: 8, font: bold, color: navy });
  });
  y -= 18;

  const rows = evidence.timeline || [];
  const maxRows = Math.min(rows.length, 10);
  for (let i = 0; i < maxRows; i += 1) {
    const r = rows[i];
    const fromTxt = r.fromName ? `${r.fromName} (${r.fromRole})` : '—';
    const toTxt = r.toName ? `${r.toName} (${r.toRole})` : '—';
    const tsTxt = new Date(r.ts).toISOString().replace('T', ' ').slice(0, 16);
    const clip = (s, n) => {
      const clean = safePdfText(s);
      return clean.length > n ? `${clean.slice(0, n - 2)}..` : clean;
    };
    const vals = [String(r.seq), r.action, clip(fromTxt, 19), clip(toTxt, 19), tsTxt, clip(r.hashPrefix, 10)];
    page.drawRectangle({ x: 48, y: y - 4, width: width - 96, height: 17, borderColor: border, borderWidth: 0.5 });
    vals.forEach((v, idx) => {
      page.drawText(v, {
        x: colX[idx] + 3,
        y: y + 1.5,
        size: 7.5,
        font: idx === 5 ? mono : font,
        color: r.isBroken ? red : textDark,
      });
    });
    y -= 17;
  }
  if (rows.length > maxRows) {
    page.drawText(`(+${rows.length - maxRows} additional entries stored in SakshiChain)`, {
      x: 48,
      y: y + 2,
      size: 7.5,
      font,
      color: muted,
    });
    y -= 14;
  }

  y -= 18;

  // Part A & Part B blank signature boxes
  const boxY = Math.max(y - 165, 92);
  const boxW = (width - 110) / 2;

  // Part A
  page.drawRectangle({ x: 48, y: boxY, width: boxW, height: 155, borderColor: navy, borderWidth: 1 });
  page.drawText('Part A - Custodian Declaration (Blank)', { x: 58, y: boxY + 136, size: 9, font: bold, color: navy });
  page.drawText('Name & Designation:', { x: 58, y: boxY + 114, size: 8, font, color: muted });
  page.drawLine({ start: { x: 58, y: boxY + 98 }, end: { x: 48 + boxW - 10, y: boxY + 98 }, thickness: 0.7, color: border });
  page.drawText('Signature:', { x: 58, y: boxY + 78, size: 8, font, color: muted });
  page.drawLine({ start: { x: 58, y: boxY + 54 }, end: { x: 48 + boxW - 10, y: boxY + 54 }, thickness: 0.7, color: border });
  page.drawText('Date & Place:', { x: 58, y: boxY + 34, size: 8, font, color: muted });
  page.drawLine({ start: { x: 58, y: boxY + 18 }, end: { x: 48 + boxW - 10, y: boxY + 18 }, thickness: 0.7, color: border });

  // Part B
  const rightX = 48 + boxW + 14;
  page.drawRectangle({ x: rightX, y: boxY, width: boxW, height: 155, borderColor: navy, borderWidth: 1 });
  page.drawText('Part B - Expert Verification (Blank)', { x: rightX + 10, y: boxY + 136, size: 9, font: bold, color: navy });
  page.drawText('Name & Designation:', { x: rightX + 10, y: boxY + 114, size: 8, font, color: muted });
  page.drawLine({ start: { x: rightX + 10, y: boxY + 98 }, end: { x: rightX + boxW - 10, y: boxY + 98 }, thickness: 0.7, color: border });
  page.drawText('Signature:', { x: rightX + 10, y: boxY + 78, size: 8, font, color: muted });
  page.drawLine({ start: { x: rightX + 10, y: boxY + 54 }, end: { x: rightX + boxW - 10, y: boxY + 54 }, thickness: 0.7, color: border });
  page.drawText('Date & Place:', { x: rightX + 10, y: boxY + 34, size: 8, font, color: muted });
  page.drawLine({ start: { x: rightX + 10, y: boxY + 18 }, end: { x: rightX + boxW - 10, y: boxY + 18 }, thickness: 0.7, color: border });

  // Verify URL line
  const urlLines = wrapText(`Verify URL: ${verifyUrl}`, 95);
  page.drawText(urlLines[0], { x: 48, y: 60, size: 7.5, font: mono, color: muted });

  // Mandatory Disclaimer
  page.drawText('Draft template, not legal advice. Integrity proof only, not proof the content is true.', {
    x: 48,
    y: 42,
    size: 8.5,
    font: bold,
    color: muted,
  });

  return pdfDoc.save();
}
