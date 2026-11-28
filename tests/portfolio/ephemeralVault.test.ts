// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  decryptVaultData,
  encryptVaultData,
  formatVaultCountdown,
  getVaultRemainingMs,
  hasActiveEphemeralKey,
  purgeVault,
  readVaultEnvelopeMeta,
  startIdleTimer,
  VAULT_TTL_MS,
} from '@/features/portfolio-xray/helpers/ephemeralVault';
import type { EncryptedVaultPayload } from '@/types/portfolio';
import { HOLDINGS_DOC_122639 } from '../e2e/fixtures/holdings';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

describe('ephemeralVault (AES-GCM + 6h idle auto-purge)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T10:00:00.000Z'));
    sessionStorage.clear();
  });

  afterEach(() => {
    purgeVault();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('encrypts and decrypts portfolio payload in memory-key mode without storing JWK in sessionStorage', async () => {
    const payload = {
      holdings: [{ id: '1', schemeName: 'Parag Parikh Flexi Cap Fund', marketValue: 125000 }],
    };

    await encryptVaultData(payload);
    const meta = readVaultEnvelopeMeta();
    expect(meta?.exists).toBe(true);
    expect(meta?.pinProtected).toBe(false);

    const rawStored = sessionStorage.getItem('ad_portfolio_vault') ?? '';
    expect(rawStored).not.toContain('Parag Parikh');
    expect(rawStored).not.toContain('ephemeralJwk');
    const parsedEnv = JSON.parse(rawStored);
    expect(parsedEnv.ephemeralJwk).toBeUndefined();

    const restored = await decryptVaultData<typeof payload>();
    expect(restored).toEqual(payload);
  });

  it('derives PBKDF2 AES-GCM key when Session Lock PIN is set and rejects wrong PIN', async () => {
    const payload = { secretPortfolioValue: 987654 };
    await encryptVaultData(payload, '4829');

    const rawStored = sessionStorage.getItem('ad_portfolio_vault') ?? '';
    const env = JSON.parse(rawStored);
    expect(env.pinProtected).toBe(true);
    expect(env.ephemeralJwk).toBeUndefined();

    expect(await decryptVaultData(undefined)).toBeNull();
    expect(await decryptVaultData('0000')).toBeNull();
    expect(await decryptVaultData<typeof payload>('4829')).toEqual(payload);
  });

  it('auto-purges sessionStorage after 6 hours of inactivity and updates countdown', async () => {
    await encryptVaultData({ count: 2 });
    const onPurge = vi.fn();
    const stop = startIdleTimer(onPurge);

    expect(formatVaultCountdown(getVaultRemainingMs())).toBe('06:00:00');

    vi.advanceTimersByTime(VAULT_TTL_MS - 60_000);
    expect(onPurge).not.toHaveBeenCalled();
    expect(readVaultEnvelopeMeta()).not.toBeNull();

    vi.advanceTimersByTime(90_000);
    expect(onPurge).toHaveBeenCalledTimes(1);
    expect(readVaultEnvelopeMeta()).toBeNull();
    expect(await decryptVaultData()).toBeNull();

    stop();
  });

  it('resets 6-hour window on user activity and wipes immediately on manual purgeVault()', async () => {
    await encryptVaultData({ count: 5 });
    const onPurge = vi.fn();
    const stop = startIdleTimer(onPurge);

    vi.advanceTimersByTime(4 * 60 * 60 * 1000);
    window.dispatchEvent(new Event('pointerdown'));

    vi.advanceTimersByTime(3 * 60 * 60 * 1000);
    expect(onPurge).not.toHaveBeenCalled();
    expect(readVaultEnvelopeMeta()).not.toBeNull();

    purgeVault();
    expect(readVaultEnvelopeMeta()).toBeNull();
    expect(hasActiveEphemeralKey()).toBe(false);
    stop();
  });

  it('destroys in-memory ephemeral key on purge so captured ciphertext cannot be decrypted', async () => {
    await encryptVaultData({ secret: 'Aarav Mehta' });
    expect(hasActiveEphemeralKey()).toBe(true);
    const capturedEnvelope = sessionStorage.getItem('ad_portfolio_vault')!;

    purgeVault();
    expect(hasActiveEphemeralKey()).toBe(false);

    // Even if an attacker replays the captured sessionStorage ciphertext, key is gone
    sessionStorage.setItem('ad_portfolio_vault', capturedEnvelope);
    expect(await decryptVaultData()).toBeNull();
  });

  it('round-trips EncryptedVaultPayload with disclosureDocs in both memory-key and PIN modes', async () => {
    const manualDoc = {
      ...HOLDINGS_DOC_122639,
      sourceLabel: 'Manual Client Disclosure (ppfas.csv)',
      disclosureDate: '2026-11-15',
    };
    const payload: EncryptedVaultPayload = {
      holdings: [
        {
          id: 'h-1',
          folioNumber: '12345',
          schemeCode: 122639,
          isin: 'INF879O01027',
          schemeName: 'Parag Parikh Flexi Cap Fund - Direct Plan - Growth',
          amcName: 'PPFAS Mutual Fund',
          planType: 'Direct',
          category: 'Equity Scheme - Flexi Cap Fund',
          units: 100,
          nav: 89,
          navDate: '2026-10-31',
          costValue: 7000,
          marketValue: 8900,
          xirrPct: null,
          transactions: [],
        },
      ],
      investorName: 'Aarav Mehta',
      statementPeriod: '2026-11',
      disclosureDocs: [manualDoc],
    };

    await encryptVaultData(payload);
    const restoredMemory = await decryptVaultData<EncryptedVaultPayload>();
    expect(restoredMemory).toEqual(payload);
    expect(restoredMemory?.disclosureDocs?.[0].sourceLabel).toBe(
      'Manual Client Disclosure (ppfas.csv)',
    );

    await encryptVaultData(payload, '4829');
    const restoredPin = await decryptVaultData<EncryptedVaultPayload>('4829');
    expect(restoredPin).toEqual(payload);
  });

  it('remains backward-compatible when decrypting legacy payloads lacking disclosureDocs', async () => {
    const legacyPayload = {
      holdings: [
        {
          id: 'legacy-1',
          folioNumber: '111',
          schemeCode: 118989,
          isin: 'INF179K01BB8',
          schemeName: 'HDFC Flexi Cap Fund',
          amcName: 'HDFC Mutual Fund',
          planType: 'Direct' as const,
          category: 'Equity',
          units: 50,
          nav: 1800,
          navDate: '2026-10-31',
          costValue: 80000,
          marketValue: 90000,
          xirrPct: null,
          transactions: [],
        },
      ],
      investorName: 'Legacy User',
      statementPeriod: null,
    };

    await encryptVaultData(legacyPayload, '4829');
    const restored = await decryptVaultData<EncryptedVaultPayload>('4829');
    expect(restored?.holdings).toHaveLength(1);
    expect(restored?.investorName).toBe('Legacy User');
    expect(restored?.disclosureDocs).toBeUndefined();
  });

  it('propagates QuotaExceededError from sessionStorage.setItem so callers can downgrade payload', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Session storage quota exceeded', 'QuotaExceededError');
    });

    await expect(encryptVaultData({ holdings: [{ id: '1' }] })).rejects.toThrow(
      /quota exceeded/i,
    );
  });
});
