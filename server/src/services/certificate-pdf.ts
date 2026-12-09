import qrcode from 'qrcode-generator';
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from 'pdf-lib';

/** Everything printed on a certificate. All values come from the certificate row. */
export type CertificatePdfData = {
  certificateNumber: string;
  issueDate: string;
  expiryDate: string;
  instrumentType: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  capacity: string;
  accuracyClass: string;
  location: string;
  inspectionDate: string | null;
  ownerName: string;
  businessName: string;
  jurisdiction: string;
  issuedBy: string;
  keyId: string;
  signature: string;
  verifyUrl: string;
};

/** QR modules as a boolean matrix (error correction M, smallest version that fits). */
export function qrMatrix(text: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(text, 'Byte');
  qr.make();
  const n = qr.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
}

// Standard PDF fonts only cover WinAnsi; replace anything else so rendering never throws.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
export function pdfSafe(text: string): string {
  return Array.from(text.normalize('NFC').replace(/₹\s?/g, 'Rs. '))
    .map((ch) => {
      const c = ch.codePointAt(0)!;
      if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || WIN_ANSI_EXTRA.includes(ch)) return ch;
      return c < 0x20 ? ' ' : '?';
    })
    .join('');
}

const INK = rgb(0.11, 0.15, 0.22);
const MUTED = rgb(0.38, 0.42, 0.5);
const ACCENT = rgb(0.06, 0.36, 0.42);
const RULE = rgb(0.85, 0.87, 0.9);

const TYPE_LABELS: Record<string, string> = {
  weighing_scale: 'Weighing scale',
  fuel_dispenser: 'Fuel dispenser',
  weighbridge: 'Weighbridge',
  bench_balance: 'Bench balance',
  flow_meter: 'Flow meter',
  other: 'Other instrument',
};

const longDate = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric', timeZone: 'UTC' });

function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  let t = pdfSafe(text);
  if (font.widthOfTextAtSize(t, size) <= maxWidth) return t;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}...`, size) > maxWidth) t = t.slice(0, -1);
  return `${t}...`;
}

/** A4 portrait verification certificate with a vector QR code. */
export async function renderCertificatePdf(d: CertificatePdfData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Verification Certificate ${d.certificateNumber}`);
  doc.setSubject('Legal metrology verification certificate');
  doc.setProducer('MetriVerify');
  doc.setCreator('MetriVerify');
  // Fixed dates keep the output deterministic for the same certificate.
  const fixed = new Date(`${d.issueDate}T00:00:00Z`);
  doc.setCreationDate(fixed);
  doc.setModificationDate(fixed);

  const page = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const mono = await doc.embedFont(StandardFonts.Courier);
  const { width, height } = page.getSize();
  const M = 56;

  const text = (p: PDFPage, s: string, x: number, y: number, size: number, font = regular, color = INK, maxW = width - x - M) =>
    p.drawText(fit(s, font, size, maxW), { x, y, size, font, color });

  // Frame and header band
  page.drawRectangle({ x: 24, y: 24, width: width - 48, height: height - 48, borderColor: ACCENT, borderWidth: 1.5 });
  page.drawRectangle({ x: 24, y: height - 120, width: width - 48, height: 96, color: ACCENT });
  text(page, 'MetriVerify', M, height - 66, 12, bold, rgb(1, 1, 1));
  text(page, 'Certificate of Verification', M, height - 96, 24, bold, rgb(1, 1, 1));
  text(page, 'Weights and measures - legal metrology', M, height - 112, 9, regular, rgb(0.85, 0.93, 0.94));

  let y = height - 160;
  text(page, 'Certificate number', M, y, 9, regular, MUTED);
  text(page, 'Valid from', 300, y, 9, regular, MUTED);
  text(page, 'Valid until', 430, y, 9, regular, MUTED);
  y -= 18;
  text(page, d.certificateNumber, M, y, 16, bold, INK, 230);
  text(page, longDate(d.issueDate), 300, y, 12, bold, INK, 120);
  text(page, longDate(d.expiryDate), 430, y, 12, bold, INK, 110);

  y -= 26;
  page.drawLine({ start: { x: M, y }, end: { x: width - M, y }, thickness: 0.75, color: RULE });

  const section = (title: string) => {
    y -= 28;
    text(page, title.toUpperCase(), M, y, 9, bold, ACCENT);
    y -= 6;
  };
  const row = (label: string, value: string) => {
    y -= 18;
    text(page, label, M, y, 10, regular, MUTED, 150);
    text(page, value || '-', M + 160, y, 10.5, regular, INK, width - M * 2 - 160);
  };

  section('Instrument');
  row('Type', TYPE_LABELS[d.instrumentType] ?? d.instrumentType);
  row('Manufacturer and model', `${d.manufacturer} ${d.model}`.trim());
  row('Serial number', d.serialNumber);
  row('Capacity', d.capacity);
  row('Accuracy class', d.accuracyClass);
  row('Location', d.location);

  section('Owner');
  row('Name', d.ownerName);
  row('Business', d.businessName);

  section('Verification');
  row('Jurisdiction', d.jurisdiction);
  row('On-site inspection', d.inspectionDate ? longDate(d.inspectionDate) : '-');
  row('Certificate issued by', d.issuedBy);

  y -= 24;
  const body =
    'The instrument described above was inspected and found to meet the applicable requirements on the ' +
    'inspection date. This certificate is valid only for this instrument at this location, until the date ' +
    'shown, unless revoked. Check its current status by scanning the QR code.';
  for (const line of wrap(body, regular, 9.5, width - M * 2)) {
    y -= 13;
    text(page, line, M, y, 9.5, regular, INK);
  }

  // QR code (vector) with quiet zone, bottom-left
  const matrix = qrMatrix(d.verifyUrl);
  const size = 132;
  const cell = size / (matrix.length + 8);
  const qx = M;
  const qy = 96;
  page.drawRectangle({ x: qx, y: qy, width: size, height: size, color: rgb(1, 1, 1), borderColor: RULE, borderWidth: 0.5 });
  matrix.forEach((cols, r) =>
    cols.forEach((dark, c) => {
      if (dark) {
        page.drawRectangle({ x: qx + (c + 4) * cell, y: qy + size - (r + 5) * cell, width: cell, height: cell, color: INK });
      }
    })
  );

  const tx = qx + size + 20;
  text(page, 'Verify this certificate', tx, qy + size - 14, 11, bold);
  text(page, 'Scan the QR code, or open the address below.', tx, qy + size - 30, 9, regular, MUTED);
  let vy = qy + size - 50;
  for (const line of chunk(pdfSafe(d.verifyUrl), 52)) {
    text(page, line, tx, vy, 8, mono, ACCENT);
    vy -= 11;
  }
  text(page, `Integrity seal (HMAC-SHA256, key ${d.keyId})`, tx, qy + 22, 8, regular, MUTED);
  text(page, d.signature, tx, qy + 10, 8, mono, INK);

  page.drawLine({ start: { x: M, y: 72 }, end: { x: width - M, y: 72 }, thickness: 0.5, color: RULE });
  text(page, 'Generated by MetriVerify. Altering this document does not change the record held by the issuing office.', M, 56, 7.5, regular, MUTED);

  return doc.save();
}

function wrap(textIn: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const words = pdfSafe(textIn).split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (font.widthOfTextAtSize(next, size) > maxWidth && line) {
      lines.push(line);
      line = w;
    } else {
      line = next;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const chunk = (s: string, n: number) => s.match(new RegExp(`.{1,${n}}`, 'g')) ?? [];
