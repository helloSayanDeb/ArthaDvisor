import { createHash } from 'node:crypto';

const PDF_PADDING = Buffer.from([
  0x28, 0xbf, 0x4e, 0x5e, 0x4e, 0x75, 0x8a, 0x41,
  0x64, 0x00, 0x4e, 0x56, 0xff, 0xfa, 0x01, 0x08,
  0x2e, 0x2e, 0x00, 0xb6, 0xd0, 0x68, 0x3e, 0x80,
  0x2f, 0x0c, 0xa9, 0xfe, 0x64, 0x53, 0x69, 0x7a,
]);

function md5(data: Buffer): Buffer {
  return createHash('md5').update(data).digest();
}

function padPassword(password: string): Buffer {
  const src = Buffer.from(password, 'latin1').subarray(0, 32);
  const out = Buffer.alloc(32);
  src.copy(out, 0);
  if (src.length < 32) {
    PDF_PADDING.copy(out, src.length, 0, 32 - src.length);
  }
  return out;
}

function rc4(key: Buffer, data: Buffer): Buffer {
  const s = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    s[i] = i;
  }
  let j = 0;
  for (let i = 0; i < 256; i++) {
    j = (j + s[i] + key[i % key.length]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
  }

  const out = Buffer.alloc(data.length);
  let i = 0;
  j = 0;
  for (let k = 0; k < data.length; k++) {
    i = (i + 1) & 0xff;
    j = (j + s[i]) & 0xff;
    const tmp = s[i];
    s[i] = s[j];
    s[j] = tmp;
    const rnd = s[(s[i] + s[j]) & 0xff];
    out[k] = data[k] ^ rnd;
  }
  return out;
}

function xorKey(key: Buffer, mask: number): Buffer {
  const out = Buffer.alloc(key.length);
  for (let i = 0; i < key.length; i++) {
    out[i] = key[i] ^ mask;
  }
  return out;
}

function computeOwnerEntry(userPassword: string, ownerPassword: string): Buffer {
  let key = md5(padPassword(ownerPassword));
  for (let round = 0; round < 50; round++) {
    key = md5(key);
  }
  let encrypted = rc4(key, padPassword(userPassword));
  for (let iter = 1; iter <= 19; iter++) {
    encrypted = rc4(xorKey(key, iter), encrypted);
  }
  return encrypted;
}

function computeFileKey(
  userPassword: string,
  ownerEntry: Buffer,
  permissionsInt: number,
  fileId: Buffer
): Buffer {
  const pBytes = Buffer.alloc(4);
  pBytes.writeInt32LE(permissionsInt, 0);

  let digest = md5(
    Buffer.concat([padPassword(userPassword), ownerEntry, pBytes, fileId])
  );
  for (let round = 0; round < 50; round++) {
    digest = md5(digest);
  }
  return digest;
}

function computeUserEntry(fileKey: Buffer, fileId: Buffer): Buffer {
  const digest = md5(Buffer.concat([PDF_PADDING, fileId]));
  let encrypted = rc4(fileKey, digest);
  for (let iter = 1; iter <= 19; iter++) {
    encrypted = rc4(xorKey(fileKey, iter), encrypted);
  }
  return Buffer.concat([encrypted, Buffer.alloc(16)]);
}

function encryptObjectBytes(
  fileKey: Buffer,
  objNum: number,
  genNum: number,
  plain: Buffer
): Buffer {
  const suffix = Buffer.from([
    objNum & 0xff,
    (objNum >> 8) & 0xff,
    (objNum >> 16) & 0xff,
    genNum & 0xff,
    (genNum >> 8) & 0xff,
  ]);
  const objKey = md5(Buffer.concat([fileKey, suffix]));
  return rc4(objKey, plain);
}

function escapePdfLiteral(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildEncryptedPdf(
  lines: string[],
  userPassword: string,
  ownerPassword = `${userPassword}-OWNER`
): Uint8Array {
  const permissions = -4;
  const fileId = md5(Buffer.from(`ArthaDvisor-E2E-${userPassword}-${lines[0] ?? ''}`, 'utf8'));
  const ownerEntry = computeOwnerEntry(userPassword, ownerPassword);
  const fileKey = computeFileKey(userPassword, ownerEntry, permissions, fileId);
  const userEntry = computeUserEntry(fileKey, fileId);

  const textOps = lines
    .map((line, index) => {
      const prefix = index === 0 ? '' : 'T* ';
      return `${prefix}(${escapePdfLiteral(line)}) Tj`;
    })
    .join('\n');

  const contentStreamPlain = Buffer.from(
    `BT\n/F1 10 Tf\n40 790 Td\n13 TL\n${textOps}\nET\n`,
    'latin1'
  );
  const contentStreamEncrypted = encryptObjectBytes(fileKey, 4, 0, contentStreamPlain);

  const chunks: Buffer[] = [];
  const offsets: number[] = [0];
  let bytePos = 0;

  const pushBuf = (buf: Buffer): void => {
    chunks.push(buf);
    bytePos += buf.length;
  };
  const pushStr = (str: string): void => {
    pushBuf(Buffer.from(str, 'latin1'));
  };

  pushStr('%PDF-1.4\n');

  // 1: Catalog
  offsets.push(bytePos);
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  offsets.push(bytePos);
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  // 3: Page
  offsets.push(bytePos);
  pushStr(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj\n'
  );

  // 4: Encrypted content stream
  offsets.push(bytePos);
  pushStr(`4 0 obj\n<< /Length ${contentStreamEncrypted.length} >>\nstream\n`);
  pushBuf(contentStreamEncrypted);
  pushStr('\nendstream\nendobj\n');

  // 5: Helvetica font
  offsets.push(bytePos);
  pushStr(
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  );

  // 6: Standard RC4-128 Encrypt dictionary
  offsets.push(bytePos);
  pushStr(
    `6 0 obj\n<< /Filter /Standard /V 2 /R 3 /Length 128 /P ${permissions} /O <${ownerEntry.toString('hex')}> /U <${userEntry.toString('hex')}> >>\nendobj\n`
  );

  const xrefOffset = bytePos;
  pushStr(`xref\n0 ${offsets.length}\n`);
  pushStr('0000000000 65535 f \n');
  for (let i = 1; i < offsets.length; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  const fileIdHex = fileId.toString('hex');
  pushStr(
    `trailer\n<< /Size ${offsets.length} /Root 1 0 R /Encrypt 6 0 R /ID [<${fileIdHex}> <${fileIdHex}>] >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  return new Uint8Array(Buffer.concat(chunks));
}

export interface EncryptedCasFixture {
  bytes: Uint8Array;
  password: string;
  sourceFormat: 'CAMS_KFINTECH_DETAILED' | 'CAMS_KFINTECH_SUMMARY';
  expectedSnippets: string[];
  expectedIsins: string[];
  expectedFolios: string[];
}

const CAMS_DETAILED_LINES = [
  'Consolidated Account Statement',
  'Statement Period: 01-Apr-2024 To 31-Oct-2026',
  'Investor Name: Aarav Mehta',
  'PPFAS Mutual Fund',
  'Folio No: 12345678 / 90',
  '122639-Parag Parikh Flexi Cap Fund - Direct Plan - Growth - ISIN: INF879O01027',
  'Opening Unit Balance: 0.000',
  '05-Jan-2025 SIP Purchase 25,000.00 312.500 80.0000 312.500',
  '*** Stamp Duty *** 1.25',
  '05-Feb-2025 Purchase 50,000.00 609.756 82.0000 922.256',
  '05-Mar-2025 Switch In 15,000.00 180.723 83.0000 1,102.979',
  '15-Apr-2025 Redemption -10,000.00 -119.048 84.0000 983.931',
  '*** STT Paid *** 0.10',
  'Closing Unit Balance: 983.931 Valuation on 31-Oct-2026: INR 87,569.86 NAV: 89.0000',
  'HDFC Mutual Fund',
  'Folio No: 99887766 / 12',
  'HDFC Flexi Cap Fund - Direct Plan - Growth - ISIN: INF179K01BB8',
  'Opening Unit Balance: 100.000',
  '10-Jun-2025 SIP Purchase 30,000.00 16.667 1,800.0000 116.667',
  'Closing Unit Balance: 116.667 Valuation on 31-Oct-2026: INR 2,18,750.63 NAV: 1,875.0000',
  'Nippon India Mutual Fund',
  'Folio No: 44556677 / 01',
  'Nippon India Large Cap Fund - Regular Plan - Growth - ISIN: INF204K01UN9',
  'Opening Unit Balance: 250.000',
  '12-Jul-2025 Purchase 20,000.00 222.222 90.0000 472.222',
  'Closing Unit Balance: 472.222 Valuation on 31-Oct-2026: INR 44,861.09 NAV: 95.0000',
  'Axis Mutual Fund',
  'Folio No: 77001122 / 99',
  'Axis ELSS Tax Saver Fund - Direct Plan - Growth - ISIN: INF846K01DP8',
  'Opening Unit Balance: 50.000',
  '20-Aug-2025 Redemption -5,200.00 -50.000 104.0000 0.000',
  'Closing Unit Balance: 0.000 Valuation on 31-Oct-2026: INR 0.00 NAV: 104.0000',
];

export const CAMS_DETAILED_CAS: EncryptedCasFixture = {
  bytes: buildEncryptedPdf(CAMS_DETAILED_LINES, 'ABCDE1234F'),
  password: 'ABCDE1234F',
  sourceFormat: 'CAMS_KFINTECH_DETAILED',
  expectedSnippets: [
    'Consolidated Account Statement',
    'Folio No: 12345678 / 90',
    'INF879O01027',
    'INF179K01BB8',
    'INF204K01UN9',
    'Closing Unit Balance: 0.000',
  ],
  expectedIsins: ['INF879O01027', 'INF179K01BB8', 'INF204K01UN9'],
  expectedFolios: ['12345678 / 90', '99887766 / 12', '44556677 / 01'],
};

const KFINTECH_SUMMARY_LINES = [
  'KFINTECH CONSOLIDATED ACCOUNT STATEMENT - SUMMARY',
  'Statement Date: 31-Oct-2026',
  'Investor Name: Priya Nair',
  'Folio 55667788/04 PPFAS Mutual Fund',
  'Parag Parikh Flexi Cap Fund - Direct Plan - Growth ISIN: INF879O01027',
  'Units: 1250.500 NAV: 89.0000 Cost Value: 92500.00 Market Value: 111294.50',
  'Folio 33445566/18 Nippon India Mutual Fund',
  'Nippon India Small Cap Fund - Direct Plan - Growth ISIN: INF204K01K15',
  'Units: 410.250 NAV: 182.4000 Cost Value: 60000.00 Market Value: 74829.60',
];

export const KFINTECH_SUMMARY_CAS: EncryptedCasFixture = {
  bytes: buildEncryptedPdf(KFINTECH_SUMMARY_LINES, 'KFIN9876'),
  password: 'KFIN9876',
  sourceFormat: 'CAMS_KFINTECH_SUMMARY',
  expectedSnippets: [
    'KFINTECH CONSOLIDATED ACCOUNT STATEMENT - SUMMARY',
    'INF879O01027',
    'INF204K01K15',
  ],
  expectedIsins: ['INF879O01027', 'INF204K01K15'],
  expectedFolios: ['55667788/04', '33445566/18'],
};

export const CORRUPT_NON_PDF_BYTES: Uint8Array = new Uint8Array(
  Buffer.from('NOT-A-PDF-CORRUPT-CAS-PAYLOAD-0000', 'utf8')
);
