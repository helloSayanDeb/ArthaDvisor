// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { readRecentTools, recordRecentTool } from '@/lib/recentTools';

describe('recentTools localStorage history', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('records up to 5 deduplicated tools, ignoring root "/"', () => {
    recordRecentTool({ href: '/', label: 'Hub', category: 'Hub' });
    expect(readRecentTools()).toEqual([]);

    recordRecentTool({ href: '/calculators/sip?monthly=1000', label: 'SIP', category: 'Planning' });
    recordRecentTool({ href: '/quant-lab/backtest', label: 'Backtest', category: 'Research' });
    recordRecentTool({ href: '/portfolio-xray', label: 'X-Ray', category: 'Portfolio' });
    recordRecentTool({ href: '/swp-simulator', label: 'SWP Sim', category: 'Portfolio' });
    recordRecentTool({ href: '/research/nav', label: 'NAV Desk', category: 'Look Up' });
    recordRecentTool({ href: '/calculators/sip', label: 'SIP', category: 'Planning' });
    recordRecentTool({ href: '/research/aum', label: 'AUM', category: 'AUM' });

    const list = readRecentTools();
    expect(list.length).toBe(5);
    expect(list[0].href).toBe('/research/aum');
    expect(list[1].href).toBe('/calculators/sip');
    expect(list.some((x) => x.href === '/quant-lab/backtest')).toBe(false);
  });
});
