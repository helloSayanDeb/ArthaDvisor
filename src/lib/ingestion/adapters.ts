export interface AmcDisclosureAdapter {
  amcId: string;
  amcName: string;
  sourceUrl: string;
  disclosureUrls: string[];
  notes: string;
}

export const AMC_DISCLOSURE_ADAPTERS: Record<string, AmcDisclosureAdapter> = {
  ppfas: {
    amcId: 'ppfas',
    amcName: 'PPFAS Mutual Fund',
    sourceUrl: 'https://amc.ppfas.com/downloads/portfolio-disclosure/',
    disclosureUrls: [
      'https://amc.ppfas.com/downloads/portfolio-disclosure/',
    ],
    notes: 'Direct SEBI statutory monthly disclosure portal (PPFAS).',
  },
  hdfc: {
    amcId: 'hdfc',
    amcName: 'HDFC Mutual Fund',
    sourceUrl: 'https://www.hdfcfund.com/statutory-disclosure/portfolio/monthly-portfolio',
    disclosureUrls: [
      'https://www.hdfcfund.com/api/portfolioDisclosure',
    ],
    notes: 'HDFC Mutual Fund statutory monthly portfolio disclosures.',
  },
  sbi: {
    amcId: 'sbi',
    amcName: 'SBI Mutual Fund',
    sourceUrl: 'https://www.sbimf.com/portfolios',
    disclosureUrls: [
      'https://www.sbimf.com/api/portfolio-disclosure',
    ],
    notes: 'SBI Mutual Fund statutory monthly portfolio disclosures.',
  },
  'icici-prudential': {
    amcId: 'icici-prudential',
    amcName: 'ICICI Prudential Mutual Fund',
    sourceUrl: 'https://www.icicipruamc.com/media-center/downloads?currentTabFilter=PortfolioDisclosures',
    disclosureUrls: [],
    notes: 'JS-gated portal; bundled baseline + manual XLSX upload supported.',
  },
  'nippon-india': {
    amcId: 'nippon-india',
    amcName: 'Nippon India Mutual Fund',
    sourceUrl: 'https://mf.nipponindiaim.com/investor-service/downloads/factsheet-and-other-disclosures',
    disclosureUrls: [],
    notes: 'Monthly disclosure archive; bundled baseline + manual XLSX upload supported.',
  },
  axis: {
    amcId: 'axis',
    amcName: 'Axis Mutual Fund',
    sourceUrl: 'https://www.axismf.com/statutory-disclosures',
    disclosureUrls: [],
    notes: 'Statutory disclosure downloads; bundled baseline + manual XLSX upload supported.',
  },
  'kotak-mahindra': {
    amcId: 'kotak-mahindra',
    amcName: 'Kotak Mahindra Mutual Fund',
    sourceUrl: 'https://www.kotakmf.com/Information/forms-and-downloads',
    disclosureUrls: [],
    notes: 'Monthly portfolio disclosure Excel pack; bundled baseline + manual XLSX upload supported.',
  },
  uti: {
    amcId: 'uti',
    amcName: 'UTI Mutual Fund',
    sourceUrl: 'https://www.utimf.com/statutory-disclosures/portfolio-disclosure',
    disclosureUrls: [],
    notes: 'UTI MF statutory disclosure portal; bundled baseline + manual XLSX upload supported.',
  },
  'mirae-asset': {
    amcId: 'mirae-asset',
    amcName: 'Mirae Asset Mutual Fund',
    sourceUrl: 'https://www.miraeassetmf.co.in/downloads/portfolio',
    disclosureUrls: [],
    notes: 'Mirae Asset monthly portfolio downloads; bundled baseline + manual XLSX upload supported.',
  },
  dsp: {
    amcId: 'dsp',
    amcName: 'DSP Mutual Fund',
    sourceUrl: 'https://www.dspim.com/mandatory-disclosures/portfolio-disclosures',
    disclosureUrls: [],
    notes: 'DSP MF monthly disclosures; bundled baseline + manual XLSX upload supported.',
  },
};
