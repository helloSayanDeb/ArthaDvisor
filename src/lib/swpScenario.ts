import { z } from 'zod';
import { isValidIsoCalendarDate } from '@/lib/validation';
import type { DiversificationSimInput } from '@/types/finance';

const BucketSchema = z.object({
  id: z.string().min(1).max(64),
  label: z.string().min(1).max(120),
  assetClass: z.enum(['equity', 'hybrid_equity', 'hybrid_debt', 'debt', 'gold']),
  allocationPct: z.number().finite().min(0).max(100),
  expectedReturnPct: z.number().finite().min(-50).max(60),
  purchasedBeforeApr2023: z.boolean().optional(),
});

const SwpScenarioSchema = z.object({
  startDate: z.string().refine(isValidIsoCalendarDate, 'Invalid startDate'),
  swpStartDate: z.string().refine(isValidIsoCalendarDate, 'Invalid swpStartDate'),
  initialAmount: z.number().finite().min(1000).max(10_000_000_000),
  simulationYears: z.number().int().min(1).max(50),
  buckets: z.array(BucketSchema).min(1).max(20),
  enableSwp: z.boolean(),
  initialMonthlySwp: z.number().finite().min(0),
  annualSwpIncreasePct: z.number().finite().min(0).max(50),
  swpSourceOrder: z.enum(['debt_first', 'rebalance_equity_to_debt', 'proportional']),
  annualRebalance: z.boolean(),
  investorSlabRatePct: z.number().finite().min(0).max(50),
  includeCess: z.boolean(),
  equityLtcgExemptionInr: z.number().finite().min(0),
  taxPaymentMode: z.enum(['from_portfolio', 'external_cash']).optional(),
});

export function serializeSwpScenario(input: DiversificationSimInput): string {
  return JSON.stringify(
    {
      schema: 'arthadvisor-swp-scenario/v1',
      exportedAt: new Date().toISOString(),
      scenario: input,
    },
    null,
    2,
  );
}

export function parseSwpScenarioJson(rawText: string): DiversificationSimInput {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Invalid JSON file. Could not parse SWP scenario.');
  }

  const candidate =
    parsed && typeof parsed === 'object' && 'scenario' in parsed
      ? (parsed as { scenario: unknown }).scenario
      : parsed;

  const result = SwpScenarioSchema.safeParse(candidate);
  if (!result.success) {
    const firstIssue = result.error.issues[0];
    const path = firstIssue?.path?.join('.') || 'scenario';
    throw new Error(`Invalid SWP scenario (${path}): ${firstIssue?.message ?? 'schema mismatch'}`);
  }
  return result.data;
}
