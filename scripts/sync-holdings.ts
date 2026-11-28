#!/usr/bin/env tsx
// scripts/sync-holdings.ts
// Run: npm run sync:holdings [-- --dry-run]
import { syncHoldings } from '@/lib/ingestion/holdingsSync';

const dryRun = process.argv.includes('--dry-run');
syncHoldings({ dryRun })
  .then((summary) => {
    console.log(JSON.stringify(summary, null, 2));
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
