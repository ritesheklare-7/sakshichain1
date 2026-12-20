import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';

function safePdfText(value) {
  return String(value ?? '-')
    .replace(/[^\x20-\x7E]/g, '?')
    .trim() || '-';
}

function clip(value, max) {
  const s = safePdfText(value);
  return s.length > max ? `${s.slice(0, max - 2)}..` : s;
}

export async function generateCasePassedPdf(report, verifyUrl) {
  const pdfDoc = await PDFDocument.create();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const bold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  const navy = rgb(20 / 255, 43 / 255, 82 / 255);
  const blue = rgb(36 / 255, 107 / 255, 206 / 255);
  const green = rgb(22 / 255, 131 / 255, 74 / 255);
  const greenSoft = rgb(233 / 255, 246 / 255, 239 / 255);
  const textDark = rgb(16 / 255, 32 / 255, 56 / 255);
  const muted = rgb(75 / 255, 93 / 255, 119 / 255);
  const border = rgb(203 / 255, 213 / 255, 225 / 255);
  const lightBg = rgb(246 / 255, 248 / 255, 252 / 255);

  const A4 = [595.28, 841.89];
  const [width, height] = A4;

  const drawFrame = (p) => {
    p.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: navy, borderWidth: 2 });
    p.drawRectangle({ x: 29, y: 29, width: width - 58, height: height - 58, borderColor: border, borderWidth: 0.75 });
  };

  let page = pdfDoc.addPage(A4);
  drawFrame(page);

  const ensureSpace = (needed, currentY) => {
    if (currentY - needed < 66) {
      page = pdfDoc.addPage(A4);
      drawFrame(page);
      return height - 56;
    }
    return currentY;
  };

  // Header
  page.drawRectangle({ x: 29, y: height - 102, width: width - 58, height: 73, color: navy });
  page.drawText('SakshiChain', { x: 48, y: height - 60, size: 20, font: bold, color: rgb(1, 1, 1) });
  page.drawText('Official Case Status Report - PASSED (WIN)', {
    x: 48,
    y: height - 80,
    size: 11.5,
    font: bold,
    color: rgb(0.75, 0.94, 0.83),
  });
  page.drawText('DEMO ONLY', { x: width - 115, y: height - 60, size: 9, font: bold, color: rgb(0.99, 0.9, 0.54) });

  let y = height - 128;

  // Big Green PASSED / WIN banner
  page.drawRectangle({
    x: 44,
    y: y - 48,
    width: width - 88,
    height: 54,
    color: greenSoft,
    borderColor: green,
    borderWidth: 1.5,
  });
  page.drawText('CASE STATUS: PASSED - YOU WIN', {
    x: 58,
    y: y - 16,
    size: 13,
    font: bold,
    color: green,
  });
  page.drawText(
    `All evidence verified correct and approved by Court: ${safePdfText(report.closedByName)} (${safePdfText(report.closedByRole)})`,
    { x: 58, y: y - 34, size: 8.5, font, color: textDark }
  );

  y -= 72;

  // Case summary + QR
  const qrDataUrl = await QRCode.toDataURL(verifyUrl, {
    width: 220,
    margin: 1,
    color: { dark: '#142B52', light: '#FFFFFF' },
  });
  const qrBytes = Uint8Array.from(atob(qrDataUrl.split(',')[1]), (c) => c.charCodeAt(0));
  const qrImage = await pdfDoc.embedPng(qrBytes);

  page.drawText('Case Summary', { x: 44, y, size: 11.5, font: bold, color: navy });
  y -= 6;
  page.drawLine({ start: { x: 44, y }, end: { x: width - 44, y }, thickness: 1, color: blue });
  y -= 18;

  page.drawRectangle({
    x: width - 152,
    y: y - 92,
    width: 106,
    height: 108,
    color: lightBg,
    borderColor: border,
    borderWidth: 1,
  });
  page.drawImage(qrImage, { x: width - 144, y: y - 72, width: 90, height: 90 });
  page.drawText('Verify Link QR', { x: width - 129, y: y - 86, size: 7.5, font: bold, color: muted });

  const summary = [
    ['Case Title', clip(report.caseTitle, 48)],
    ['Case ID', clip(report.caseId, 42)],
    ['Final Status', 'PASSED - YOU WIN'],
    ['Created (UTC)', safePdfText(new Date(report.createdAt).toISOString())],
    ['Passed At (UTC)', report.closedAt ? safePdfText(new Date(report.closedAt).toISOString()) : '-'],
    ['Evidence Count', String(report.evidence.length)],
    ['Total Custody Steps', String(report.steps.length)],
  ];
  for (const [k, v] of summary) {
    page.drawText(`${k}:`, { x: 44, y, size: 8.8, font: bold, color: muted });
    page.drawText(v, {
      x: 152,
      y,
      size: 8.8,
      font: k === 'Final Status' ? bold : font,
      color: k === 'Final Status' ? green : textDark,
    });
    y -= 15;
  }

  y -= 18;
  page.drawText('Evidence List & SHA-256 Fingerprints', { x: 44, y, size: 11.5, font: bold, color: navy });
  y -= 6;
  page.drawLine({ start: { x: 44, y }, end: { x: width - 44, y }, thickness: 1, color: blue });
  y -= 18;

  for (let i = 0; i < report.evidence.length; i += 1) {
    const ev = report.evidence[i];
    y = ensureSpace(58, y);
    page.drawRectangle({
      x: 44,
      y: y - 40,
      width: width - 88,
      height: 46,
      color: lightBg,
      borderColor: border,
      borderWidth: 0.75,
    });
    page.drawText(`${i + 1}. ${clip(ev.fileName, 44)}  (${ev.size} bytes, ${clip(ev.mime, 24)})`, {
      x: 52,
      y: y - 9,
      size: 8.6,
      font: bold,
      color: navy,
    });
    page.drawText(
      `Chain: ${ev.chain?.intact ? 'INTACT' : `BROKEN #${ev.chain?.brokenAtSeq ?? '?'}`}  |  Holder: ${clip(ev.holderName, 18)} (${ev.holderRole})`,
      { x: 52, y: y - 21, size: 7.8, font, color: ev.chain?.intact ? green : textDark }
    );
    page.drawText(`SHA-256: ${safePdfText(ev.sha256)}`, {
      x: 52,
      y: y - 33,
      size: 7.5,
      font: mono,
      color: textDark,
    });
    y -= 54;
  }

  y -= 8;
  y = ensureSpace(46, y);
  page.drawText('Complete Step-by-Step Custody History', { x: 44, y, size: 11.5, font: bold, color: navy });
  y -= 6;
  page.drawLine({ start: { x: 44, y }, end: { x: width - 44, y }, thickness: 1, color: blue });
  y -= 18;

  const colX = [44, 68, 152, 244, 336, 448];
  const headers = ['#', 'Action', 'From', 'To', 'Timestamp (UTC)', 'Hash'];
  const drawTableHeader = () => {
    page.drawRectangle({ x: 44, y: y - 4, width: width - 88, height: 17, color: lightBg, borderColor: border, borderWidth: 0.75 });
    headers.forEach((h, i) => {
      page.drawText(h, { x: colX[i] + 3, y: y + 1.5, size: 7.5, font: bold, color: navy });
    });
    y -= 17;
  };
  drawTableHeader();

  for (let i = 0; i < report.steps.length; i += 1) {
    if (y < 72) {
      page = pdfDoc.addPage(A4);
      drawFrame(page);
      y = height - 56;
      drawTableHeader();
    }
    const s = report.steps[i];
    const fromTxt = s.fromName ? `${s.fromName} (${s.fromRole})` : '-';
    const toTxt = s.toName ? `${s.toName} (${s.toRole})` : '-';
    const tsTxt = new Date(s.ts).toISOString().replace('T', ' ').slice(0, 16);
    const vals = [
      String(i + 1),
      clip(s.action, 16),
      clip(fromTxt, 17),
      clip(toTxt, 17),
      tsTxt,
      clip(s.hashPrefix, 10),
    ];
    page.drawRectangle({ x: 44, y: y - 4, width: width - 88, height: 16, borderColor: border, borderWidth: 0.5 });
    vals.forEach((v, idx) => {
      page.drawText(v, {
        x: colX[idx] + 3,
        y: y + 1.2,
        size: 7,
        font: idx === 5 ? mono : font,
        color: s.action === 'CASE_CLOSED_PASSED' ? green : textDark,
      });
    });
    y -= 16;
  }

  // Final verdict line
  y = ensureSpace(72, y);
  y -= 14;
  page.drawRectangle({
    x: 44,
    y: y - 28,
    width: width - 88,
    height: 34,
    color: greenSoft,
    borderColor: green,
    borderWidth: 1.25,
  });
  page.drawText('CASE STATUS: PASSED - YOU WIN', {
    x: 168,
    y: y - 16,
    size: 13,
    font: bold,
    color: green,
  });

  // Disclaimer footer on final page
  page.drawText('Draft template, not legal advice. Integrity proof only, not proof the content is true.', {
    x: 44,
    y: 42,
    size: 8.2,
    font: bold,
    color: muted,
  });

  return pdfDoc.save();
}
