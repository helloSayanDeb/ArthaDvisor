import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  detectPayloadKind,
  extractDisclosuresFromAnyPayload,
} from '@/lib/ingestion/disclosureFileExtractor';
import {
  buildDecimalScaledHoldingsXlsxBuffer,
  buildValidHoldingsXlsxBuffer,
  HOLDINGS_CLOUDFLARE_HTML_BUFFER,
  HOLDINGS_PDF_BUFFER,
} from '../e2e/fixtures/holdings';

function buildMinimalTabularPdfBuffer(): Uint8Array {
  const contentStream = [
    'BT',
    '/F1 10 Tf',
    '40 760 Td (Parag Parikh Flexi Cap Fund Monthly Portfolio Statement) Tj',
    '0 -20 Td (As on 31-Oct-2026) Tj',
    '0 -24 Td (HDFC Bank Ltd. INE040A01034 40.00%) Tj',
    '0 -16 Td (ICICI Bank Ltd. INE090A01021 35.00%) Tj',
    '0 -16 Td (Infosys Ltd. INE009A01021 20.00%) Tj',
    '0 -16 Td (TREPS / Reverse Repo 5.00%) Tj',
    'ET',
  ].join('\n');

  const objs = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${Buffer.byteLength(contentStream, 'utf8')} >> stream\n${contentStream}\nendstream endobj`,
  ];

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objs) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj + '\n';
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objs.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, 'utf8'));
}

describe('disclosureFileExtractor', () => {
  it('auto-detects xlsx, csv, zip, pdf, and html purely from magic bytes & structure', () => {
    const xlsxBuf = new Uint8Array(buildValidHoldingsXlsxBuffer());
    expect(detectPayloadKind(xlsxBuf)).toBe('xlsx');

    const zipBuf = zipSync({
      'scheme-a.xlsx': xlsxBuf,
      'scheme-b.csv': new TextEncoder().encode(
        'ISIN,Instrument Name,% to NAV\nINE040A01034,HDFC Bank Ltd.,100\n',
      ),
    });
    expect(detectPayloadKind(zipBuf)).toBe('zip');

    expect(detectPayloadKind(new Uint8Array(HOLDINGS_PDF_BUFFER))).toBe('pdf');
    expect(detectPayloadKind(new Uint8Array(HOLDINGS_CLOUDFLARE_HTML_BUFFER))).toBe('html');

    const csvBuf = new TextEncoder().encode(
      'ISIN,Instrument Name,% to Net Assets\nINE040A01034,HDFC Bank Ltd.,100\n',
    );
    expect(detectPayloadKind(csvBuf)).toBe('csv');
  });

  it('extracts multi-file ZIP archives containing XLSX and CSV disclosures and enforces zip-bomb caps', async () => {
    const zipBuf = zipSync({
      '__MACOSX/._hidden.xlsx': new Uint8Array([1, 2, 3, 4]),
      'equity/HDFC_Flexi_Cap_31_Oct_2026.xlsx': new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'equity/HDFC_Decimal.xlsx': new Uint8Array(buildDecimalScaledHoldingsXlsxBuffer()),
      'csv/PPFAS_31_Oct_2026.csv': new TextEncoder().encode(
        [
          'Parag Parikh Conservative Fund',
          'As on 31-Oct-2026',
          'ISIN,Name of the Instrument,% to NAV',
          'INE040A01034,HDFC Bank Ltd.,60',
          'INE009A01021,Infosys Ltd.,40',
        ].join('\n'),
      ),
    });

    const candidates = await extractDisclosuresFromAnyPayload(zipBuf, {
      filename: 'ICICI_Oct_2026.zip',
    });
    expect(candidates.length).toBe(3);
    expect(candidates.every((c) => c.parsed.verification.passed)).toBe(true);
    expect(candidates.some((c) => c.sourceFile?.includes('HDFC_Decimal.xlsx'))).toBe(true);

    // Bounded maxZipEntries stops early without throwing
    const capped = await extractDisclosuresFromAnyPayload(zipBuf, {
      filename: 'ICICI_Oct_2026.zip',
      maxZipEntries: 1,
    });
    expect(capped.length).toBeLessThanOrEqual(1);
  });

  it('extracts tabular ISIN and weight rows from valid SEBI disclosure PDFs', async () => {
    const pdfBytes = buildMinimalTabularPdfBuffer();
    const candidates = await extractDisclosuresFromAnyPayload(pdfBytes, {
      filename: 'Mahindra_Portfolio_Oct_2026.pdf',
    });

    expect(candidates.length).toBe(1);
    const first = candidates[0];
    expect(first.parsed.verification.passed).toBe(true);
    expect(first.parsed.verification.totalWeightPct).toBeCloseTo(100, 1);
    expect(first.parsed.holdings.find((h) => h.isin === 'INE040A01034')?.weightPct).toBeCloseTo(40, 1);
    expect(first.detectedDisclosureDate).toBe('2026-10-31');
  });

  it('extracts multiple sheets from consolidated Excel workbooks without failing on Summary/Notes tabs', async () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['INDEX'],
        ['F1', 'Alpha Equity Fund'],
        ['F2', 'Beta Midcap Fund'],
      ]),
      'Index',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Monthly Statement 31-Oct-2026'],
        ['ISIN', 'Instrument Name', 'Industry', '% to NAV'],
        ['INE040A01034', 'HDFC Bank Ltd.', 'Banks', 55],
        ['INE090A01021', 'ICICI Bank Ltd.', 'Banks', 45],
      ]),
      'F1',
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Monthly Statement 31-Oct-2026'],
        ['ISIN', 'Instrument Name', 'Industry', '% to NAV'],
        ['INE009A01021', 'Infosys Ltd.', 'IT', 70],
        ['', 'TREPS', 'Cash', 30],
      ]),
      'F2',
    );
    const buf = new Uint8Array(XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer);

    const extracted = await extractDisclosuresFromAnyPayload(buf, { filename: 'Consolidated.xlsx' });
    expect(extracted).toHaveLength(2);
    expect(extracted.find((s) => s.sheetName === 'F1')?.extractedSchemeTitle).toBe('Alpha Equity Fund');
    expect(extracted.find((s) => s.sheetName === 'F2')?.extractedSchemeTitle).toBe('Beta Midcap Fund');
  });
});
