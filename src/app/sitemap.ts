import type { MetadataRoute } from 'next';

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://arthadvisor.vercel.app';

const ROUTES = [
  '/',
  '/tools',
  '/calculators',
  '/calculators/sip',
  '/calculators/step-up-sip',
  '/calculators/lumpsum',
  '/calculators/swp',
  '/calculators/stp',
  '/calculators/goal',
  '/calculators/elss',
  '/calculators/xirr',
  '/calculators/cost-of-delay',
  '/quant-lab',
  '/quant-lab/backtest',
  '/quant-lab/rolling-returns',
  '/quant-lab/risk-metrics',
  '/quant-lab/categories',
  '/research/performance',
  '/research/benchmarks',
  '/research/nav',
  '/research/aum',
  '/research/dividends',
  '/research/debt',
  '/research/screener',
  '/research/factsheets',
  '/portfolio-xray',
  '/swp-simulator',
];

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();
  return ROUTES.map((route) => ({
    url: `${BASE_URL}${route}`,
    lastModified,
    changeFrequency: route === '/' || route.startsWith('/research/') ? 'daily' : 'weekly',
    priority: route === '/' ? 1.0 : route === '/tools' ? 0.9 : 0.8,
  }));
}
