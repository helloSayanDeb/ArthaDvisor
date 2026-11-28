#!/usr/bin/env tsx
// scripts/sync-holdings.ts
// Run: npm run sync:holdings [-- --dry-run] [-- --browser] [-- --amc=hdfc,sbi] [-- --concurrency=4]
import { syncHoldings } from '@/lib/ingestion/holdingsSync';
import { createPlaywrightHtmlFetcher } from './playwrightFetcher';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const force = args.includes('--force');
const useBrowser = args.includes('--browser') || process.env.ENABLE_PLAYWRIGHT_CRAWL === '1';

const amcArg = args.find((a) => a.startsWith('--amc='));
const amcFilter = amcArg
  ? amcArg
      .replace('--amc=', '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  : undefined;

const concArg = args.find((a) => a.startsWith('--concurrency='));
const parsedConc = concArg ? Number.parseInt(concArg.replace('--concurrency=', ''), 10) : NaN;
const concurrency = Number.isFinite(parsedConc) && parsedConc > 0 ? parsedConc : undefined;

const browserFetcher = useBrowser ? createPlaywrightHtmlFetcher() : undefined;

console.log(
  `[sync-holdings] Starting sync (dryRun=${dryRun}, browser=${useBrowser}, amcFilter=${amcFilter?.join(',') ?? 'all'})`,
);

syncHoldings({
  dryRun,
  force,
  useBrowser,
  browserFetcher,
  amcFilter,
  concurrency,
  onProgress: (msg) => console.log(msg),
})
  .then((summary) => {
    console.log(JSON.stringify(summary, null, 2));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
