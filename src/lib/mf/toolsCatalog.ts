export interface ToolDirectoryEntry {
  title: string;
  href: string;
  section:
    | 'Performance Comparison'
    | 'Benchmark Returns'
    | 'SIP Return'
    | 'STP & SWP Return'
    | 'Lumpsum Return'
    | 'Rolling Returns'
    | 'Debt Fund Research'
    | 'Quartile Ranking Research'
    | 'Advance Tools'
    | 'Look Up'
    | 'Dividends'
    | 'NAVs'
    | 'AUM'
    | 'Downloads';
  keywords: string;
  supportsScheme?: boolean;
}

export const RESEARCH_TOOLS_DIRECTORY: ToolDirectoryEntry[] = [
  // Performance Comparison
  {
    title: 'Mutual Fund Trailing Returns',
    href: '/research/performance?view=trailing',
    section: 'Performance Comparison',
    keywords: 'trailing returns 1m 3m 6m 1y 3y 5y 10y',
    supportsScheme: true,
  },
  {
    title: 'SIF Trailing Returns',
    href: '/research/performance?view=trailing&segment=SIF',
    section: 'Performance Comparison',
    keywords: 'sif specialized investment fund trailing returns altiva apex magnum',
  },
  {
    title: 'Mutual Fund Annual Returns',
    href: '/research/performance?view=annual',
    section: 'Performance Comparison',
    keywords: 'annual calendar year returns mf',
    supportsScheme: true,
  },
  {
    title: 'SIF Annual Returns',
    href: '/research/performance?view=annual&segment=SIF',
    section: 'Performance Comparison',
    keywords: 'sif annual calendar year returns',
  },
  {
    title: 'Mutual Fund Mly/Qly Returns',
    href: '/research/performance?view=periodic',
    section: 'Performance Comparison',
    keywords: 'monthly quarterly returns heatmap matrix',
    supportsScheme: true,
  },
  {
    title: 'SIF Mly/Qly Returns',
    href: '/research/performance?view=periodic&segment=SIF',
    section: 'Performance Comparison',
    keywords: 'sif monthly quarterly returns',
  },
  {
    title: 'Trailing Return with Market Cap breakup',
    href: '/research/performance?view=trailing',
    section: 'Performance Comparison',
    keywords: 'market cap large mid small cap trailing returns',
    supportsScheme: true,
  },
  {
    title: 'Mutual Funds Performance Comparison',
    href: '/research/performance?view=trailing',
    section: 'Performance Comparison',
    keywords: 'compare mutual funds side by side performance',
  },
  {
    title: 'Point to Point Returns - Multiple Schemes & Periods',
    href: '/research/performance?view=p2p',
    section: 'Performance Comparison',
    keywords: 'point to point p2p custom date periods comparison',
  },
  {
    title: 'Performance - All Funds in a category / AMC',
    href: '/research/performance?view=amc-monitor',
    section: 'Performance Comparison',
    keywords: 'best performing funds amc wise all funds category monitor',
  },
  {
    title: 'Consistent Performing Mutual Funds',
    href: '/research/performance?view=amc-monitor&sort=consistency',
    section: 'Performance Comparison',
    keywords: 'consistent performing funds score rolling positive',
  },
  {
    title: 'Mutual Fund Category Monitor',
    href: '/research/performance?view=amc-monitor',
    section: 'Performance Comparison',
    keywords: 'category monitor peer performance',
  },

  // Benchmark Returns
  {
    title: 'Mutual Fund Benchmark Monitor',
    href: '/research/benchmarks?view=monitor',
    section: 'Benchmark Returns',
    keywords: 'benchmark monitor nifty sensex midcap alpha beta',
  },
  {
    title: 'Benchmark Lump Sum and SIP Returns',
    href: '/research/benchmarks?view=sip-lumpsum',
    section: 'Benchmark Returns',
    keywords: 'benchmark sip lumpsum returns nifty sensex',
  },
  {
    title: 'Benchmark Rolling Return',
    href: '/research/benchmarks?view=rolling',
    section: 'Benchmark Returns',
    keywords: 'benchmark rolling returns nifty 50',
  },
  {
    title: 'Benchmark Rolling Return - Multiple Benchmark',
    href: '/research/benchmarks?view=rolling',
    section: 'Benchmark Returns',
    keywords: 'multiple benchmark rolling return comparison',
  },
  {
    title: 'Benchmark SWP calculator',
    href: '/research/benchmarks?view=swp-stp',
    section: 'Benchmark Returns',
    keywords: 'benchmark swp calculator historical withdrawal',
  },
  {
    title: 'Benchmark STP calculator',
    href: '/research/benchmarks?view=swp-stp',
    section: 'Benchmark Returns',
    keywords: 'benchmark stp systematic transfer',
  },

  // SIP Return
  {
    title: 'Mutual Fund SIP Returns',
    href: '/quant-lab/backtest?tab=sip',
    section: 'SIP Return',
    keywords: 'historical sip return nav xirr backtest',
    supportsScheme: true,
  },
  {
    title: 'ELSS Fund SIP Returns',
    href: '/calculators/elss',
    section: 'SIP Return',
    keywords: 'elss 80c sip returns lockin tax saver',
  },
  {
    title: 'SIP Return Calculator',
    href: '/calculators/sip',
    section: 'SIP Return',
    keywords: 'forward sip return calculator compounding',
  },
  {
    title: 'SIP Return Calculator - AMC Wise',
    href: '/research/performance?view=amc-sip',
    section: 'SIP Return',
    keywords: 'sip return amc wise batch historical',
  },
  {
    title: 'SIP with Annual Increase',
    href: '/calculators/step-up-sip',
    section: 'SIP Return',
    keywords: 'step up sip annual increase topup',
  },

  // STP & SWP Return
  {
    title: 'STP Return Calculator',
    href: '/quant-lab/backtest?tab=stp',
    section: 'STP & SWP Return',
    keywords: 'stp systematic transfer historical backtest',
    supportsScheme: true,
  },
  {
    title: 'STP Calculator Profit Transfer',
    href: '/calculators/stp',
    section: 'STP & SWP Return',
    keywords: 'profit transfer stp liquid to equity',
  },
  {
    title: 'STP with Annual Increase',
    href: '/research/performance?view=stepup-stp',
    section: 'STP & SWP Return',
    keywords: 'step up stp annual increase historical',
  },
  {
    title: 'Top SWP Funds',
    href: '/research/performance?view=amc-swp',
    section: 'STP & SWP Return',
    keywords: 'top swp funds historical sustainability',
  },
  {
    title: 'SWP Return Calculator',
    href: '/calculators/swp',
    section: 'STP & SWP Return',
    keywords: 'swp systematic withdrawal return calculator',
  },
  {
    title: 'SWP with Annual Increase',
    href: '/swp-simulator',
    section: 'STP & SWP Return',
    keywords: 'swp annual increase step up tax fifo rebalancing',
  },
  {
    title: 'SWP with Multiple Schemes',
    href: '/research/performance?view=multi-swp',
    section: 'STP & SWP Return',
    keywords: 'multi scheme swp historical withdrawal portfolio',
  },

  // Lumpsum Return
  {
    title: 'Mutual Fund Lump sum Returns',
    href: '/quant-lab/backtest?tab=lumpsum',
    section: 'Lumpsum Return',
    keywords: 'historical lumpsum returns nav cagr',
    supportsScheme: true,
  },
  {
    title: 'Lumpsum Return Calculator',
    href: '/calculators/lumpsum',
    section: 'Lumpsum Return',
    keywords: 'lumpsum forward return calculator',
  },
  {
    title: 'Lumpsum Return Calculator - AMC Wise',
    href: '/research/performance?view=amc-lumpsum',
    section: 'Lumpsum Return',
    keywords: 'lumpsum amc wise historical comparison',
  },

  // Rolling Returns
  {
    title: 'Rolling Return vs Category',
    href: '/quant-lab/rolling-returns',
    section: 'Rolling Returns',
    keywords: 'rolling returns vs category histogram 1y 3y 5y',
    supportsScheme: true,
  },
  {
    title: 'Rolling Return vs Benchmark',
    href: '/research/benchmarks?view=rolling',
    section: 'Rolling Returns',
    keywords: 'rolling return vs benchmark nifty sensex',
  },
  {
    title: 'Rolling Return vs Other Benchmark',
    href: '/quant-lab/rolling-returns',
    section: 'Rolling Returns',
    keywords: 'rolling return compare two schemes peer benchmark',
    supportsScheme: true,
  },
  {
    title: 'Rolling Return vs Sensex & Gold',
    href: '/research/benchmarks?view=assets',
    section: 'Rolling Returns',
    keywords: 'rolling return sensex gold etf asset class',
  },

  // Debt Fund Research
  {
    title: 'Debt Fund Maturity and YTM',
    href: '/research/debt?view=ytm',
    section: 'Debt Fund Research',
    keywords: 'debt fund ytm yield maturity modified duration disclosure',
  },
  {
    title: 'Debt Fund Credit Quality',
    href: '/research/debt?view=credit',
    section: 'Debt Fund Research',
    keywords: 'debt fund credit quality aaa aa sovereign',
  },

  // Quartile Ranking Research
  {
    title: 'Mutual Fund Quartile Ranking',
    href: '/quant-lab/categories',
    section: 'Quartile Ranking Research',
    keywords: 'quartile ranking q1 q2 q3 q4 category peers',
  },
  {
    title: 'Mutual Fund Volatility Ranking',
    href: '/research/screener?view=volatility',
    section: 'Quartile Ranking Research',
    keywords: 'volatility ranking std dev annualized risk',
  },
  {
    title: 'Downside Volatility Ranking',
    href: '/research/screener?view=downside',
    section: 'Quartile Ranking Research',
    keywords: 'downside volatility deviation ranking',
  },
  {
    title: 'Top and bottom quartiles performance by category',
    href: '/quant-lab/categories',
    section: 'Quartile Ranking Research',
    keywords: 'top bottom quartile category',
  },
  {
    title: 'Mutual Fund risk adjusted returns ranking',
    href: '/research/screener?view=sharpe',
    section: 'Quartile Ranking Research',
    keywords: 'sharpe sortino risk adjusted returns ranking',
  },

  // Advance Tools
  {
    title: 'Mutual Fund Category Returns',
    href: '/quant-lab/categories',
    section: 'Advance Tools',
    keywords: 'category returns summary all sebi categories',
  },
  {
    title: 'Market Capture Ratio',
    href: '/quant-lab/risk-metrics',
    section: 'Advance Tools',
    keywords: 'up down capture ratio alpha beta r2',
    supportsScheme: true,
  },
  {
    title: 'MF Comparison with Asset Classes',
    href: '/research/benchmarks?view=assets',
    section: 'Advance Tools',
    keywords: 'mf vs gold nifty sensex gilt asset class comparison',
  },
  {
    title: 'PPF vs ELSS',
    href: '/research/benchmarks?view=ppf-elss',
    section: 'Advance Tools',
    keywords: 'ppf vs elss tax saving 80c 15 year comparison',
  },
  {
    title: 'Liquid Funds vs Savings Bank',
    href: '/research/benchmarks?view=liquid-savings',
    section: 'Advance Tools',
    keywords: 'liquid mutual fund vs savings bank account 80tta',
  },

  // Look Up
  {
    title: 'Mutual Fund Information',
    href: '/research/screener?view=info',
    section: 'Look Up',
    keywords: 'fund info isin launch date min amount ter amc',
  },
  {
    title: 'Fund Screener',
    href: '/research/screener',
    section: 'Look Up',
    keywords: 'fund screener all 1870 funds filter amc category direct regular sif',
  },
  {
    title: 'Mutual Fund Selector',
    href: '/research/screener?plan=Direct&option=Growth',
    section: 'Look Up',
    keywords: 'mutual fund selector top direct growth funds',
  },
  {
    title: 'Mutual Fund Portfolio',
    href: '/portfolio-xray',
    section: 'Look Up',
    keywords: 'portfolio holdings cas pdf aes-gcm xray',
  },
  {
    title: 'Mutual Fund Portfolio Overlap',
    href: '/portfolio-xray',
    section: 'Look Up',
    keywords: 'portfolio stock overlap percentage matrix',
  },
  {
    title: 'Common Stocks Across MF Schemes',
    href: '/portfolio-xray',
    section: 'Look Up',
    keywords: 'common stocks across mutual funds',
  },

  // Dividends
  {
    title: 'Highest Dividend Paying Funds',
    href: '/research/dividends?view=explorer',
    section: 'Dividends',
    keywords: 'highest dividend idcw payout funds',
  },
  {
    title: 'Consistent Dividend Paying Funds',
    href: '/research/dividends?view=history',
    section: 'Dividends',
    keywords: 'consistent dividend paying idcw history',
  },
  {
    title: 'Categorywise Dividends',
    href: '/research/dividends?view=explorer',
    section: 'Dividends',
    keywords: 'categorywise dividends idcw',
  },
  {
    title: 'Dividend comparison of schemes',
    href: '/research/dividends?view=compare',
    section: 'Dividends',
    keywords: 'dividend payout comparison schemes',
  },
  {
    title: 'Historical Dividends',
    href: '/research/dividends?view=history',
    section: 'Dividends',
    keywords: 'historical dividend payout date nav',
  },
  {
    title: 'Latest Dividends',
    href: '/research/dividends?view=explorer',
    section: 'Dividends',
    keywords: 'latest idcw dividend declared amfi',
  },
  {
    title: 'AMC Wise Dividends',
    href: '/research/dividends?view=history',
    section: 'Dividends',
    keywords: 'amc wise dividends mutual fund',
  },

  // NAVs
  {
    title: 'Mutual Fund Latest NAV',
    href: '/research/nav?view=latest&segment=MF',
    section: 'NAVs',
    keywords: 'latest nav mutual fund daily amfi',
  },
  {
    title: 'SIF Latest NAV',
    href: '/research/nav?view=latest&segment=SIF',
    section: 'NAVs',
    keywords: 'sif latest nav specialized investment fund altiva apex',
  },
  {
    title: 'Historical NAV',
    href: '/research/nav?view=changes',
    section: 'NAVs',
    keywords: 'historical nav daily chart date',
  },
  {
    title: 'Mutual Fund NAV By AMC & Date',
    href: '/research/nav?view=by-date',
    section: 'NAVs',
    keywords: 'nav by amc historical date amfi',
  },
  {
    title: 'Latest NAV vs 52 Week NAV',
    href: '/research/nav?view=changes',
    section: 'NAVs',
    keywords: '52 week high low nav mutual fund',
  },
  {
    title: 'SIF Latest NAV vs 52 Week NAV',
    href: '/research/nav?view=latest&segment=SIF',
    section: 'NAVs',
    keywords: 'sif 52 week nav range',
  },
  {
    title: 'NAV Change',
    href: '/research/nav?view=changes',
    section: 'NAVs',
    keywords: 'nav change 1d 1w 1m 1y percentage',
  },
  {
    title: 'SIF NAV Change',
    href: '/research/nav?view=latest&segment=SIF',
    section: 'NAVs',
    keywords: 'sif nav change',
  },

  // AUM
  {
    title: 'Mutual Fund AUM By AMC',
    href: '/research/aum?view=amc',
    section: 'AUM',
    keywords: 'aum assets under management by amc quarterly aaum',
  },
  {
    title: 'Mutual Fund AUM By Fund',
    href: '/research/aum?view=fund',
    section: 'AUM',
    keywords: 'aum by fund schemewise aaum amfi',
  },

  // Downloads
  {
    title: 'Fact Sheet',
    href: '/research/factsheets',
    section: 'Downloads',
    keywords: 'fact sheet downloads disclosures all amc sif',
  },
];

export const TOOL_SECTIONS_ORDER: ToolDirectoryEntry['section'][] = [
  'Performance Comparison',
  'Benchmark Returns',
  'SIP Return',
  'STP & SWP Return',
  'Lumpsum Return',
  'Rolling Returns',
  'Debt Fund Research',
  'Quartile Ranking Research',
  'Advance Tools',
  'Look Up',
  'Dividends',
  'NAVs',
  'AUM',
  'Downloads',
];
