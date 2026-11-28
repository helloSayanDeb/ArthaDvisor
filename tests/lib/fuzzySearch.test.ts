import { describe, expect, it } from 'vitest';
import { ALL_WORKBENCH_ROUTES } from '@/components/CommandSwitcher';
import { fuzzyFilterSort } from '@/lib/fuzzySearch';

describe('fuzzyFilterSort', () => {
  const getFields = (item: (typeof ALL_WORKBENCH_ROUTES)[number]) => [
    item.label,
    item.category,
    item.keywords,
  ];

  it('matches multi-token partial queries like "roll ret" to Rolling Returns', () => {
    const res = fuzzyFilterSort(ALL_WORKBENCH_ROUTES, 'roll ret', getFields);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].href).toBe('/quant-lab/rolling-returns');
  });

  it('matches compact queries like "xray" to Portfolio X-Ray', () => {
    const res = fuzzyFilterSort(ALL_WORKBENCH_ROUTES, 'xray', getFields);
    expect(res.length).toBeGreaterThan(0);
    expect(res[0].href).toBe('/portfolio-xray');
  });

  it('matches abbreviated keyword queries like "shrp" to Risk & Drawdown Ratios', () => {
    const res = fuzzyFilterSort(ALL_WORKBENCH_ROUTES, 'shrp', getFields);
    expect(res.some((r) => r.href === '/quant-lab/risk-metrics')).toBe(true);
  });

  it('returns all routes on blank query and empty array on nonsense query', () => {
    expect(fuzzyFilterSort(ALL_WORKBENCH_ROUTES, '   ', getFields).length).toBe(
      ALL_WORKBENCH_ROUTES.length,
    );
    expect(fuzzyFilterSort(ALL_WORKBENCH_ROUTES, 'qzxxjv', getFields)).toEqual([]);
  });
});
