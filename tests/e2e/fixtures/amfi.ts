export const AMFI_56_AMCS: readonly string[] = [
  '360 ONE Mutual Fund',
  'Abakkus Mutual Fund',
  'Aditya Birla Sun Life Mutual Fund',
  'Altiva Mutual Fund',
  'Angel One Mutual Fund',
  'Axis Mutual Fund',
  'Bajaj Finserv Mutual Fund',
  'Bandhan Mutual Fund',
  'Bank of India Mutual Fund',
  'Baroda BNP Paribas Mutual Fund',
  'Canara Robeco Mutual Fund',
  'Capitalmind Mutual Fund',
  'Choice Mutual Fund',
  'DSP Mutual Fund',
  'Edelweiss Mutual Fund',
  'Franklin Templeton Mutual Fund',
  'Groww Mutual Fund',
  'HDFC Mutual Fund',
  'Helios Mutual Fund',
  'HSBC Mutual Fund',
  'ICICI Prudential Mutual Fund',
  'IL&FS Mutual Fund (IDF)',
  'Invesco Mutual Fund',
  'ITI Mutual Fund',
  'Jio BlackRock Mutual Fund',
  'JM Financial Mutual Fund',
  'Kotak Mahindra Mutual Fund',
  'LIC Mutual Fund',
  'Mahindra Manulife Mutual Fund',
  'Mirae Asset Mutual Fund',
  'Motilal Oswal Mutual Fund',
  'Navi Mutual Fund',
  'Nippon India Mutual Fund',
  'NJ Mutual Fund',
  'Old Bridge Mutual Fund',
  'PGIM India Mutual Fund',
  'PPFAS Mutual Fund',
  'Quant Mutual Fund',
  'Quantum Mutual Fund',
  'Samco Mutual Fund',
  'SBI Mutual Fund',
  'Shriram Mutual Fund',
  'Sundaram Mutual Fund',
  'Tata Mutual Fund',
  'Taurus Mutual Fund',
  'The Wealth Company Mutual Fund',
  'Trust Mutual Fund',
  'Unifi Mutual Fund',
  'Union Mutual Fund',
  'UTI Mutual Fund',
  'WhiteOak Capital Mutual Fund',
  'Zerodha Mutual Fund',
  'Sahara Mutual Fund',
  'IIFCL Mutual Fund (IDF)',
  'Principal Mutual Fund',
  'IDBI Mutual Fund',
] as const;

export function amcNameToId(amcName: string): string {
  return amcName
    .toLowerCase()
    .replace(/mutual fund/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const SAMPLE_CATEGORIES = [
  'Open Ended Schemes(Equity Scheme - Flexi Cap Fund)',
  'Open Ended Schemes(Equity Scheme - Large Cap Fund)',
  'Open Ended Schemes(Equity Scheme - Mid Cap Fund)',
  'Open Ended Schemes(Equity Scheme - ELSS)',
  'Open Ended Schemes(Debt Scheme - Liquid Fund)',
  'Open Ended Schemes(Hybrid Scheme - Aggressive Hybrid Fund)',
] as const;

export function buildAmfiNavAll8ColFixture(): string {
  const lines: string[] = [
    'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Repurchase Price;Sale Price;Date',
    '',
  ];

  AMFI_56_AMCS.forEach((amc, idx) => {
    const category = SAMPLE_CATEGORIES[idx % SAMPLE_CATEGORIES.length];
    const baseCode = 120000 + idx * 10;
    const isinSuffix = String(10000 + idx).padStart(5, '0');
    const isinDirect = `INF${String(100 + idx).padStart(3, '0')}K${isinSuffix}`;
    const isinRegular = `INF${String(200 + idx).padStart(3, '0')}K${isinSuffix}`;
    const navDirect = (42.5 + idx * 1.37).toFixed(4);
    const navRegular = (38.2 + idx * 1.21).toFixed(4);
    const navIdcw = (21.15 + idx * 0.43).toFixed(4);
    const shortName = amc.replace(' Mutual Fund', '');

    lines.push(category);
    lines.push('');
    lines.push(amc);
    lines.push(
      `${baseCode};${isinDirect};-;${shortName} Core Fund - Direct Plan - Growth;${navDirect};${navDirect};${navDirect};27-Nov-2026`
    );
    lines.push(
      `${baseCode + 1};${isinRegular};-;${shortName} Core Fund - Regular Plan - Growth;${navRegular};${navRegular};${navRegular};27-Nov-2026`
    );
    lines.push(
      `${baseCode + 2};-;INF${String(300 + idx).padStart(3, '0')}K${isinSuffix};${shortName} Core Fund - Direct Plan - IDCW;${navIdcw};${navIdcw};${navIdcw};27-Nov-2026`
    );
  });

  // Edge row with N.A. NAV to verify graceful filtering/handling
  lines.push('Open Ended Schemes(Equity Scheme - ELSS)');
  lines.push('PPFAS Mutual Fund');
  lines.push(
    '199999;INF879O01999;-;Suspended Test Scheme - Direct Plan - Growth;N.A.;N.A.;N.A.;27-Nov-2026'
  );

  return lines.join('\n');
}

export function buildAmfiNavAll6ColFixture(): string {
  const lines: string[] = [
    'Scheme Code;ISIN Div Payout/ ISIN Growth;ISIN Div Reinvestment;Scheme Name;Net Asset Value;Date',
    '',
  ];

  AMFI_56_AMCS.slice(0, 12).forEach((amc, idx) => {
    const category = SAMPLE_CATEGORIES[idx % SAMPLE_CATEGORIES.length];
    const baseCode = 140000 + idx * 5;
    const isin = `INF${String(400 + idx).padStart(3, '0')}L${String(20000 + idx).padStart(5, '0')}`;
    const shortName = amc.replace(' Mutual Fund', '');

    lines.push(category);
    lines.push(amc);
    lines.push(
      `${baseCode};${isin};-;${shortName} Legacy 6-Col Fund - Direct Plan - Growth;${(25.4 + idx * 0.85).toFixed(4)};27-Nov-2026`
    );
    lines.push(
      `${baseCode + 1};-;${isin};${shortName} Legacy 6-Col Fund - Regular Plan - IDCW;${(16.1 + idx * 0.35).toFixed(4)};27-Nov-2026`
    );
  });

  return lines.join('\n');
}
