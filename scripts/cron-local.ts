#!/usr/bin/env tsx
// scripts/cron-local.ts — Self-hosted local cron (runs at 00:01 IST daily)
import cron from 'node-cron';
import { syncHoldings } from '@/lib/ingestion/holdingsSync';

console.log('[cron-local] Starting ArthaDvisor local cron — holdings sync at 00:01 IST');

// '1 0 * * *' in Asia/Kolkata = 00:01 IST
cron.schedule('1 0 * * *', async () => {
  console.log('[cron-local] Triggering holdings sync…');
  try {
    await syncHoldings();
    console.log('[cron-local] Holdings sync complete');
  } catch (err) {
    console.error('[cron-local] Holdings sync failed:', err);
  }
}, { timezone: 'Asia/Kolkata' });
