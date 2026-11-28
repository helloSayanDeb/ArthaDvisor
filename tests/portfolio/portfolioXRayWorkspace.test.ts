// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioXRayWorkspace } from '@/features/portfolio-xray/components/PortfolioXRayWorkspace';
import { purgeVault } from '@/features/portfolio-xray/helpers/ephemeralVault';
import type { FundHoldingsDocument } from '@/types/holdings';
import { HOLDINGS_MANIFEST_56_AMCS } from '../e2e/fixtures/holdings';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const EQUITY_ONLY_DOC: FundHoldingsDocument = {
  schemeCode: 120716,
  isinGrowth: 'INF789F01XA0',
  schemeName: 'UTI Nifty 50 Index Fund - Direct Plan - Growth',
  amcId: 'uti',
  amcName: 'UTI Mutual Fund',
  category: 'Other Scheme - Index Funds',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (UTI)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 99,
    totalEquityPct: 100,
    totalWeightPct: 100,
    validIsinRatio: 1,
    warnings: [],
  },
  holdings: [
    {
      isin: 'INE040A01034',
      instrumentName: 'HDFC Bank Ltd.',
      sector: 'Financial Services',
      marketCap: 'Large Cap',
      weightPct: 60,
    },
    {
      isin: 'INE009A01021',
      instrumentName: 'Infosys Ltd.',
      sector: 'Information Technology',
      marketCap: 'Large Cap',
      weightPct: 40,
    },
  ],
};

const DEBT_LIQUID_DOC: FundHoldingsDocument = {
  schemeCode: 119062,
  isinGrowth: 'INF179KB1HK0',
  schemeName: 'HDFC Corporate Bond Fund - Direct Plan - Growth',
  amcId: 'hdfc',
  amcName: 'HDFC Mutual Fund',
  category: 'Debt Scheme - Corporate Bond Fund',
  disclosureDate: '2026-10-31',
  sourceLabel: 'SEBI Monthly Portfolio Disclosure (HDFC)',
  lastCheckedAt: '2026-11-27T18:35:00.000Z',
  verification: {
    passed: true,
    score: 99,
    totalEquityPct: 0,
    totalWeightPct: 100,
    validIsinRatio: 1,
    warnings: [],
  },
  holdings: [
    {
      isin: 'IN0020260025',
      instrumentName: '7.18% GOI 2033 Sovereign Bond',
      sector: 'Sovereign',
      marketCap: 'Debt / Sovereign',
      weightPct: 25,
    },
    {
      isin: 'INE020B07011',
      instrumentName: '7.85% REC Limited NCD',
      sector: 'CRISIL AAA',
      marketCap: 'Debt / Sovereign',
      weightPct: 30,
    },
    {
      isin: 'INE111A07022',
      instrumentName: '8.40% Tata Motors Finance NCD',
      sector: 'CRISIL AA+',
      marketCap: 'Debt / Sovereign',
      weightPct: 15,
    },
    {
      isin: 'INE800X14523',
      instrumentName: 'Bajaj Finance Limited CP',
      sector: 'CRISIL A1+',
      marketCap: 'Debt / Sovereign',
      weightPct: 12,
    },
    {
      isin: 'INE237AD6158',
      instrumentName: 'Kotak Mahindra Bank Limited CD',
      sector: 'CRISIL A1+',
      marketCap: 'Debt / Sovereign',
      weightPct: 10,
    },
    {
      isin: 'TREPS0000001',
      instrumentName: 'TREPS / Reverse Repo',
      sector: 'Cash & Equivalents',
      marketCap: 'Cash / TREPS',
      weightPct: 8,
    },
  ],
};

function renderWorkspace() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(PortfolioXRayWorkspace),
    ),
  );
}

function mockHoldingsApi() {
  const manifest = {
    ...HOLDINGS_MANIFEST_56_AMCS,
    schemeIndex: {
      '120716': {
        schemeCode: 120716,
        schemeName: EQUITY_ONLY_DOC.schemeName,
        amcId: 'uti',
        amcName: 'UTI Mutual Fund',
        isinGrowth: EQUITY_ONLY_DOC.isinGrowth,
        disclosureDate: '2026-10-31',
        equityPct: 100,
        holdingCount: 2,
        verified: true,
      },
      '119062': {
        schemeCode: 119062,
        schemeName: DEBT_LIQUID_DOC.schemeName,
        amcId: 'hdfc',
        amcName: 'HDFC Mutual Fund',
        isinGrowth: DEBT_LIQUID_DOC.isinGrowth,
        disclosureDate: '2026-10-31',
        equityPct: 0,
        holdingCount: 6,
        verified: true,
      },
    },
  };

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/holdings/manifest')) {
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/holdings/120716')) {
      return new Response(JSON.stringify(EQUITY_ONLY_DOC), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/holdings/119062')) {
      return new Response(JSON.stringify(DEBT_LIQUID_DOC), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  });
}

async function importCsvHoldings(csvPayload: string) {
  fireEvent.click(screen.getByRole('tab', { name: /3\. CSV \/ JSON Import/i }));
  fireEvent.change(screen.getByLabelText('Paste CSV or JSON portfolio rows'), {
    target: { value: csvPayload },
  });
  fireEvent.click(screen.getByRole('button', { name: /Load Imported Portfolio/i }));
}

describe('PortfolioXRayWorkspace Debt & Credit-Quality X-Ray UI', () => {
  beforeEach(() => {
    sessionStorage.clear();
    purgeVault();
  });

  afterEach(() => {
    cleanup();
    purgeVault();
    sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it('renders Debt & Credit Quality tab with Sovereign, AAA, AA+, CP/CD/TREPS metrics, zero <select>, and zero lucide- icons', async () => {
    mockHoldingsApi();
    const { container } = renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'UTI Nifty 50 Index Fund - Direct Plan - Growth,120716,100000,90000,Direct',
        'HDFC Corporate Bond Fund - Direct Plan - Growth,119062,200000,185000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
    });

    // Check Market-Cap & Sectors tab shows compact fixed-income summary strip
    fireEvent.click(screen.getByRole('tab', { name: /Market-Cap & Sectors/i }));
    await waitFor(() => {
      expect(screen.getByText(/FIXED-INCOME & MONEY-MARKET SLEEVE/i)).toBeTruthy();
    });

    // Navigate via Debt & Credit Quality tab
    const debtTab = screen.getByRole('tab', { name: /Debt & Credit Quality/i });
    fireEvent.click(debtTab);

    await waitFor(() => {
      expect(screen.getByText(/DEBT & CASH SLEEVE/i)).toBeTruthy();
      expect(screen.getByText(/SOVEREIGN \+ AAA \+ A1\+ \+ CASH/i)).toBeTruthy();
      expect(screen.getByText(/CP \/ CD \/ TREPS CONCENTRATION/i)).toBeTruthy();
      expect(screen.getByText(/Credit Quality Tiers \(% of Debt Sleeve\)/i)).toBeTruthy();
      expect(screen.getByText(/Debt Instrument Concentration \(% of Debt Sleeve\)/i)).toBeTruthy();
    });

    // Verify key credit quality & instrument rows appear in the table
    expect(screen.getByText(/7\.18% GOI 2033 Sovereign Bond/i)).toBeTruthy();
    expect(screen.getByText(/7\.85% REC Limited NCD/i)).toBeTruthy();
    expect(screen.getByText(/8\.40% Tata Motors Finance NCD/i)).toBeTruthy();
    expect(screen.getByText(/Bajaj Finance Limited CP/i)).toBeTruthy();
    expect(screen.getByText(/Kotak Mahindra Bank Limited CD/i)).toBeTruthy();
    expect(screen.getAllByText(/TREPS \/ Reverse Repo/i).length).toBeGreaterThan(0);

    expect(screen.getByText(/15\.0% AA\+/i)).toBeTruthy();
    expect(screen.getByText(/CP 12\.0% · CD 10\.0%/i)).toBeTruthy();
    expect(screen.getByText(/TREPS \/ Repo \/ Cash: 8\.0%/i)).toBeTruthy();
    expect(screen.getByText(/85\.0%/i)).toBeTruthy(); // 25 + 30 + 12 + 10 + 8 = 85% high grade

    // Enforce repo UI constraints: zero native <select> and zero lucide- icons
    expect(container.querySelectorAll('select').length).toBe(0);
    const lucideElements = container.querySelectorAll('[class*="lucide-"]');
    expect(lucideElements.length).toBe(0);
  });

  it('renders clean empty/equity-only guard on Debt & Credit Quality tab when portfolio has zero debt holdings', async () => {
    mockHoldingsApi();
    renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'UTI Nifty 50 Index Fund - Direct Plan - Growth,120716,100000,90000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('tab', { name: /Debt & Credit Quality/i }));
    await waitFor(() => {
      expect(
        screen.getByText(/No fixed-income, sovereign, or money-market holdings are mapped/i),
      ).toBeTruthy();
    });
  });
});
