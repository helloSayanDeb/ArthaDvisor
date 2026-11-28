import { describe, expect, it } from 'vitest';
import { buildCsvString } from '@/lib/exportCsv';
import { assertValidCsv } from '../e2e/harness/assertions';

describe('buildCsvString (RFC-4180)', () => {
  it('properly quotes commas, double quotes, and newlines per RFC-4180', () => {
    const csv = buildCsvString([
      {
        schemeName: 'Parag Parikh "Flexi" Cap, Direct',
        units: 120.5,
        note: 'Line 1\nLine 2',
      },
      {
        schemeName: 'UTI Nifty 50 Index Fund',
        units: 300,
        note: 'Clean',
      },
    ]);

    const parsed = assertValidCsv(csv, ['schemeName', 'units', 'note']);
    expect(parsed).toHaveLength(3);
    expect(parsed[1][0]).toBe('Parag Parikh "Flexi" Cap, Direct');
    expect(parsed[1][2]).toBe('Line 1\nLine 2');
  });

  it('returns empty string for empty input', () => {
    expect(buildCsvString([])).toBe('');
  });
});
