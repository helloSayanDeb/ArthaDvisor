import { calculateXirr } from '@/lib/finance/calculators';
import { classifySchemeName } from '@/lib/mf/amfiParser';
import type { XirrCashflow } from '@/types/finance';
import type {
  CasTransaction,
  ParsedCasResult,
  PortfolioHoldingItem,
} from '@/types/portfolio';

const MONTHS: Record<string, string> = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function parseCasDate(raw: string): string | null {
  const m = raw.trim().match(/^(\d{2})[-/]([A-Za-z]{3}|\d{2})[-/](\d{4})$/);
  if (!m) return null;
  const dd = m[1];
  const mmRaw = m[2].toLowerCase();
  const mm = MONTHS[mmRaw] ?? (/^\d{2}$/.test(mmRaw) ? mmRaw : null);
  const yyyy = m[3];
  if (!mm) return null;
  return `${yyyy}-${mm}-${dd}`;
}

function parseNum(raw: string): number {
  const clean = raw.replace(/[(),₹\s]/g, '').trim();
  const val = Number.parseFloat(clean);
  return Number.isFinite(val) ? val : 0;
}

function classifyTxType(desc: string, amount: number): CasTransaction['type'] {
  const l = desc.toLowerCase();
  if (l.includes('sip')) return 'SIP';
  if (l.includes('switch in') || l.includes('switch-in') || l.includes('stp in')) return 'SWITCH_IN';
  if (l.includes('switch out') || l.includes('switch-out') || l.includes('stp out')) return 'SWITCH_OUT';
  if (l.includes('redemption') || l.includes('redeem') || l.includes('sell') || amount < 0) return 'REDEMPTION';
  if (l.includes('dividend') || l.includes('idcw')) return 'DIVIDEND';
  if (l.includes('purchase') || l.includes('buy') || l.includes('allotment')) return 'PURCHASE';
  return 'OTHER';
}

function inferCategoryFromName(name: string): string {
  const l = name.toLowerCase();
  if (l.includes('flexi cap') || l.includes('flexicap')) return 'Equity Scheme - Flexi Cap Fund';
  if (l.includes('large cap') || l.includes('bluechip')) return 'Equity Scheme - Large Cap Fund';
  if (l.includes('mid cap') || l.includes('midcap')) return 'Equity Scheme - Mid Cap Fund';
  if (l.includes('small cap') || l.includes('smallcap')) return 'Equity Scheme - Small Cap Fund';
  if (l.includes('elss') || l.includes('tax saver')) return 'Equity Scheme - ELSS';
  if (l.includes('nifty') || l.includes('index') || l.includes('sensex')) return 'Other Scheme - Index Funds';
  if (l.includes('liquid') || l.includes('overnight') || l.includes('debt')) return 'Debt Scheme - Liquid Fund';
  if (l.includes('hybrid') || l.includes('balanced') || l.includes('arbitrage')) return 'Hybrid Scheme';
  if (l.includes('gold') || l.includes('silver')) return 'Other Scheme - Gold ETF/FOF';
  return 'Mutual Fund Scheme';
}

export function parseCasTextLines(lines: string[]): ParsedCasResult {
  const warnings: string[] = [];
  let investorName: string | null = null;
  let statementPeriod: string | null = null;
  let sourceFormat: ParsedCasResult['sourceFormat'] = 'CAMS_KFINTECH_SUMMARY';

  let currentAmc = '';
  let currentFolio = '';
  let currentScheme: {
    schemeCode: number | null;
    isin: string | null;
    schemeName: string;
    amcName: string;
    folioNumber: string;
    transactions: CasTransaction[];
  } | null = null;

  const holdings: PortfolioHoldingItem[] = [];
  let closedFoliosSkipped = 0;

  const investorRe = /(?:Investor\s*Name|Name)\s*:\s*(.+)$/i;
  const periodRe = /(?:Statement\s*(?:Period|Date)|Period)\s*:\s*(.+)$/i;
  const amcLineRe = /^([A-Z][A-Za-z0-9 &().-]{2,60}Mutual Fund)\b/i;
  const folioDetailedRe =
    /^Folio\s*(?:No\.?)?\s*:\s*([A-Z0-9/\- ]+?)(?=\s+(?:PAN|KYC|CKYC|Email|Mobile|PANKYC)\b|$)/i;
  const folioSummaryRe = /^Folio\s+([0-9A-Z/\-]+)\s+(.+Mutual Fund)/i;
  const isinRe = /\(?ISIN\s*:\s*(IN[A-Z0-9]{10})\)?/i;
  const schemeCodePrefixRe = /^([A-Z0-9]{2,10})\s*-\s*(.+)$/i;
  const txRowRe =
    /^(\d{2}[-/][A-Za-z]{3}[-/]\d{4})\s+(.+?)\s+(-?[\d,]+\.\d+)\s+(-?[\d,]+\.\d+)\s+([\d,]+\.\d+)\s+([\d,]+\.\d+)$/;
  const summaryUnitsLineRe =
    /Units\s*:\s*([\d,]+\.\d+)\s+NAV\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)(?:.*?Cost\s*Value\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+))?.*?(?:Market\s*Value|Value)\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)/i;

  function parseDetailedClosingLine(text: string): {
    units: number;
    navDate: string;
    marketValue: number;
    nav: number;
    explicitCostValue?: number;
  } | null {
    const unitsM = /Closing Unit Balance\s*:\s*([\d,]+\.\d+)/i.exec(text);
    const valM = /(?:Valuation|Market Value)\s+on\s+(\d{2}[-/][A-Za-z]{3}[-/]\d{4})\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)/i.exec(text);
    const navM = /NAV(?:\s+on\s+\d{2}[-/][A-Za-z]{3}[-/]\d{4})?\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)/i.exec(text);
    if (!unitsM || !valM || !navM) return null;
    const costM = /(?:Total\s+)?Cost\s+Value\s*:\s*(?:INR|Rs\.?)?\s*([\d,]+\.\d+)/i.exec(text);
    return {
      units: parseNum(unitsM[1]),
      navDate: parseCasDate(valM[1]) ?? new Date().toISOString().slice(0, 10),
      marketValue: parseNum(valM[2]),
      nav: parseNum(navM[1]),
      explicitCostValue: costM ? parseNum(costM[1]) : undefined,
    };
  }

  function computeFifoCostBasis(transactions: CasTransaction[]): number {
    const lots: Array<{ units: number; costPerUnit: number }> = [];
    for (const tx of transactions) {
      if (tx.type === 'REDEMPTION' || tx.type === 'SWITCH_OUT' || tx.units < 0 || tx.amount < 0) {
        let toRedeem = Math.abs(tx.units) > 0 ? Math.abs(tx.units) : tx.nav > 0 ? Math.abs(tx.amount) / tx.nav : 0;
        while (toRedeem > 1e-6 && lots.length > 0) {
          const lot = lots[0];
          const consumed = Math.min(lot.units, toRedeem);
          lot.units -= consumed;
          toRedeem -= consumed;
          if (lot.units <= 1e-6) lots.shift();
        }
      } else if (tx.amount > 0 && tx.units > 0) {
        lots.push({ units: tx.units, costPerUnit: tx.amount / tx.units });
      }
    }
    return lots.reduce((s, lot) => s + lot.units * lot.costPerUnit, 0);
  }

  const pushSchemeHolding = (
    scheme: NonNullable<typeof currentScheme>,
    units: number,
    nav: number,
    navDate: string,
    marketValue: number,
    explicitCostValue?: number,
  ) => {
    if (units <= 0.0001) {
      closedFoliosSkipped++;
      return;
    }

    const { planType } = classifySchemeName(scheme.schemeName);
    let costValue = explicitCostValue ?? 0;

    if (explicitCostValue === undefined && scheme.transactions.length > 0) {
      costValue = computeFifoCostBasis(scheme.transactions);
    }

    let xirrPct: number | null = null;
    if (scheme.transactions.length > 0 && marketValue > 0) {
      const cashflows: XirrCashflow[] = scheme.transactions
        .filter((t) => t.type !== 'OTHER' && t.amount !== 0)
        .map((t) => ({
          date: t.date,
          amount: t.type === 'REDEMPTION' || t.type === 'SWITCH_OUT' ? Math.abs(t.amount) : -Math.abs(t.amount),
        }));
      cashflows.push({ date: navDate, amount: marketValue });
      const xirrRes = calculateXirr(cashflows);
      if (xirrRes.converged && xirrRes.xirrPct !== null) {
        xirrPct = Number(xirrRes.xirrPct.toFixed(2));
      }
    }

    holdings.push({
      id: `cas-${holdings.length + 1}-${scheme.isin ?? scheme.folioNumber}`,
      folioNumber: scheme.folioNumber,
      schemeCode: scheme.schemeCode,
      isin: scheme.isin,
      schemeName: scheme.schemeName,
      amcName: scheme.amcName,
      planType,
      category: inferCategoryFromName(scheme.schemeName),
      units: Number(units.toFixed(4)),
      nav: Number(nav.toFixed(4)),
      navDate,
      costValue: Number(costValue.toFixed(2)),
      marketValue: Number(marketValue.toFixed(2)),
      xirrPct,
      transactions: scheme.transactions,
    });
  };

  let pendingClosingBuffer = '';

  for (const rawLine of lines) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (!line || /^\*\*\*/.test(line)) continue;

    if (line.toLowerCase().includes('opening unit balance') || line.toLowerCase().includes('closing unit balance')) {
      sourceFormat = 'CAMS_KFINTECH_DETAILED';
    }

    if (!investorName) {
      const m = investorRe.exec(line);
      if (m) {
        investorName = m[1].trim();
        continue;
      }
    }

    if (!statementPeriod) {
      const m = periodRe.exec(line);
      if (m) {
        statementPeriod = m[1].trim();
        continue;
      }
    }

    const folioSummaryMatch = folioSummaryRe.exec(line);
    if (folioSummaryMatch) {
      currentFolio = folioSummaryMatch[1].trim();
      currentAmc = folioSummaryMatch[2].trim();
      pendingClosingBuffer = '';
      continue;
    }

    const amcMatch = amcLineRe.exec(line);
    if (amcMatch && !isinRe.test(line)) {
      currentAmc = amcMatch[1].trim();
      pendingClosingBuffer = '';
      continue;
    }

    const folioMatch = folioDetailedRe.exec(line);
    if (folioMatch) {
      currentFolio = folioMatch[1].trim();
      pendingClosingBuffer = '';
      continue;
    }

    const isinMatch = isinRe.exec(line);
    if (isinMatch) {
      pendingClosingBuffer = '';
      const isin = isinMatch[1].toUpperCase();
      let rawSchemePart = line
        .slice(0, isinMatch.index)
        .replace(/[-–(\s]+$/, '')
        .trim();

      let schemeCode: number | null = null;
      const codeMatch = schemeCodePrefixRe.exec(rawSchemePart);
      if (codeMatch) {
        if (/^\d{5,7}$/.test(codeMatch[1])) {
          schemeCode = Number.parseInt(codeMatch[1], 10);
        }
        rawSchemePart = codeMatch[2].trim();
      }

      currentScheme = {
        schemeCode,
        isin,
        schemeName: rawSchemePart || `Scheme ${isin}`,
        amcName: currentAmc || 'Unknown AMC',
        folioNumber: currentFolio || 'N/A',
        transactions: [],
      };
      continue;
    }

    if (currentScheme) {
      const txMatch = txRowRe.exec(line);
      if (txMatch) {
        pendingClosingBuffer = '';
        const txDate = parseCasDate(txMatch[1]);
        if (txDate) {
          const desc = txMatch[2].trim();
          const amount = parseNum(txMatch[3]);
          const units = parseNum(txMatch[4]);
          const nav = parseNum(txMatch[5]);
          const balanceUnits = parseNum(txMatch[6]);
          currentScheme.transactions.push({
            date: txDate,
            description: desc,
            type: classifyTxType(desc, amount),
            amount,
            units,
            nav,
            balanceUnits,
          });
          sourceFormat = 'CAMS_KFINTECH_DETAILED';
        }
        continue;
      }

      const candidateClosing = pendingClosingBuffer ? `${pendingClosingBuffer} ${line}` : line;
      const closingParsed = parseDetailedClosingLine(candidateClosing);
      if (closingParsed) {
        pendingClosingBuffer = '';
        pushSchemeHolding(
          currentScheme,
          closingParsed.units,
          closingParsed.nav,
          closingParsed.navDate,
          closingParsed.marketValue,
          closingParsed.explicitCostValue,
        );
        currentScheme = null;
        continue;
      }

      if (/Closing Unit Balance\s*:/i.test(line)) {
        pendingClosingBuffer = line;
        continue;
      }
      if (pendingClosingBuffer) {
        pendingClosingBuffer = '';
      }

      const summaryMatch = summaryUnitsLineRe.exec(line);
      if (summaryMatch) {
        const units = parseNum(summaryMatch[1]);
        const nav = parseNum(summaryMatch[2]);
        const costValue = summaryMatch[3] ? parseNum(summaryMatch[3]) : undefined;
        const marketValue = parseNum(summaryMatch[4]);
        const stmtIso = statementPeriod ? parseCasDate(statementPeriod) : null;
        pushSchemeHolding(
          currentScheme,
          units,
          nav,
          stmtIso ?? new Date().toISOString().slice(0, 10),
          marketValue > 0 ? marketValue : units * nav,
          costValue,
        );
        currentScheme = null;
        continue;
      }
    }
  }

  if (closedFoliosSkipped > 0) {
    warnings.push(`Skipped ${closedFoliosSkipped} zero-balance closed folio(s).`);
  }

  if (holdings.length === 0) {
    warnings.push(
      'No active mutual fund holdings could be parsed from this PDF. Verify it is an official CAMS/KFintech CAS or import via CSV/JSON or manual builder.',
    );
  }

  return {
    investorName,
    statementPeriod,
    sourceFormat,
    holdings,
    warnings,
    parsedAt: new Date().toISOString(),
  };
}

/**
 * 100% browser-local CAS PDF parser using pdfjs-dist.
 * Never transmits bytes or passwords over the network.
 */
export async function parseCasPdf(
  pdfBytes: Uint8Array,
  password: string,
): Promise<ParsedCasResult> {
  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes),
    password: password || undefined,
  });

  let pdfDoc: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 1 || msg.toLowerCase().includes('no password')) {
      throw new Error('This CAS PDF is password-protected. Enter your CAS password (usually PAN + DOB).');
    }
    if (code === 2 || msg.toLowerCase().includes('password')) {
      throw new Error('Incorrect CAS PDF password. Please verify and try again.');
    }
    throw new Error(`Failed to open CAS PDF: ${msg}`);
  }

  try {
    const allLines: string[] = [];

    for (let p = 1; p <= pdfDoc.numPages; p++) {
      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();

      const byY = new Map<number, Array<{ x: number; text: string }>>();
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const str = item.str.trim();
        if (!str) continue;
        const transform = item.transform as number[];
        const y = Math.round(transform[5] / 2) * 2;
        const x = transform[4];
        if (!byY.has(y)) byY.set(y, []);
        byY.get(y)!.push({ x, text: str });
      }

      const sortedYs = Array.from(byY.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const items = byY.get(y)!.sort((a, b) => a.x - b.x);
        allLines.push(items.map((i) => i.text).join(' '));
      }
    }

    return parseCasTextLines(allLines);
  } finally {
    await pdfDoc.destroy();
  }
}
