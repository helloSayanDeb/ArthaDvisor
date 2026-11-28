// @vitest-environment jsdom
import { webcrypto } from 'node:crypto';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PortfolioXRayWorkspace } from '@/features/portfolio-xray/components/PortfolioXRayWorkspace';
import {
  decryptVaultData,
  hasActiveEphemeralKey,
  purgeVault,
  readVaultEnvelopeMeta,
  VAULT_TTL_MS,
} from '@/features/portfolio-xray/helpers/ephemeralVault';
import type { EncryptedVaultPayload } from '@/types/portfolio';
import {
  buildValidHoldingsXlsxBuffer,
  HOLDINGS_DOC_118989,
  HOLDINGS_DOC_122639,
  HOLDINGS_MANIFEST_56_AMCS,
} from '../e2e/fixtures/holdings';

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}

if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function renderWorkspace() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    React.createElement(
      QueryClientProvider,
      { client },
      React.createElement(PortfolioXRayWorkspace),
    ),
  );
}

function createUploadFile(bytes: Uint8Array, name: string, type: string): File {
  const file = new File([bytes.slice()], name, { type });
  if (typeof file.arrayBuffer !== 'function') {
    Object.defineProperty(file, 'arrayBuffer', {
      value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
    });
  }
  return file;
}

function createFetchMock(options?: { include122639InIndex?: boolean; custom122639Date?: string }) {
  const include122639 = options?.include122639InIndex ?? false;
  const manifest = {
    ...HOLDINGS_MANIFEST_56_AMCS,
    schemeIndex: {
      ...(include122639
        ? {
            '122639': {
              ...HOLDINGS_MANIFEST_56_AMCS.schemeIndex['122639'],
            },
          }
        : {}),
      '118989': {
        ...HOLDINGS_MANIFEST_56_AMCS.schemeIndex['118989'],
      },
    },
  };

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url.includes('/api/holdings/manifest')) {
      return new Response(JSON.stringify(manifest), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/api/holdings/122639') && include122639) {
      return new Response(
        JSON.stringify({
          ...HOLDINGS_DOC_122639,
          disclosureDate: options?.custom122639Date ?? HOLDINGS_DOC_122639.disclosureDate,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/api/holdings/118989')) {
      return new Response(JSON.stringify(HOLDINGS_DOC_118989), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ error: 'Not found' }), { status: 404 });
  });
}

async function importCsvHoldings(csvPayload: string) {
  const importTab = screen.getByRole('tab', { name: /3\. CSV \/ JSON Import/i });
  fireEvent.click(importTab);
  const textarea = screen.getByLabelText('Paste CSV or JSON portfolio rows');
  fireEvent.change(textarea, { target: { value: csvPayload } });
  const loadBtn = screen.getByRole('button', { name: /Load Imported Portfolio/i });
  fireEvent.click(loadBtn);
}

describe('PortfolioXRayWorkspace encrypted vault persistence for disclosureDocs', () => {
  beforeEach(() => {
    sessionStorage.clear();
    purgeVault();
  });

  afterEach(() => {
    cleanup();
    purgeVault();
    sessionStorage.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('persists manual disclosureDocs in active memory-key vault and restores coverage on remount', async () => {
    createFetchMock({ include122639InIndex: false });
    const view = renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
        'Unmapped Boutique Flexi Cap Fund - Direct Plan - Growth,,150000,120000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy();
    });

    // Trigger manual upload for unmapped boutique fund
    const uploadToggle = screen.getByRole('button', { name: /Upload AMC File/i });
    fireEvent.click(uploadToggle);

    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    const xlsxBytes = new Uint8Array(buildValidHoldingsXlsxBuffer());
    const file = createUploadFile(
      xlsxBytes,
      'boutique-2026-11-18.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.getByText(/Verified & loaded/i)).toBeTruthy();
    }, { timeout: 3000 });

    const vaulted = await decryptVaultData<EncryptedVaultPayload>();
    expect(vaulted?.holdings).toHaveLength(2);
    expect(
      vaulted?.disclosureDocs?.some((d) =>
        d.sourceLabel.startsWith('Manual Client Disclosure (boutique-2026-11-18.xlsx)'),
      ),
    ).toBe(true);

    // Remount within active tab session (memory key still active)
    view.unmount();
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.queryByText(/Upload AMC File/i)).toBeNull();
    });
  });

  it('persists manual disclosureDocs across PIN protection, simulated reload, and PIN unlock, then clears on Lock & Purge', async () => {
    createFetchMock({ include122639InIndex: false });
    const view = renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
        'Custom Boutique Debt Fund - Direct Plan - Growth,,100000,90000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    const file = createUploadFile(
      new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'manual-pin-test-2026-11-15.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.getByText(/Verified & loaded/i)).toBeTruthy();
    }, { timeout: 3000 });

    // Apply Session PIN
    const pinInput = screen.getByPlaceholderText(/Protect manual\/sample session/i);
    fireEvent.change(pinInput, { target: { value: '4829' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));

    await waitFor(() => {
      expect(readVaultEnvelopeMeta()?.pinProtected).toBe(true);
      expect(hasActiveEphemeralKey()).toBe(false);
    }, { timeout: 4000 });

    // Simulated reload (unmount + remount) -> shows PIN locked prompt
    view.unmount();
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
    }, { timeout: 3000 });

    // Unlock with PIN -> restores both holdings and manual disclosureDocs
    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.queryByText(/Upload AMC File/i)).toBeNull();
    }, { timeout: 4000 });

    // Lock Vault Now clears in-memory holdings and disclosureDocs
    fireEvent.click(screen.getByRole('button', { name: /Lock Vault/i }));
    await waitFor(() => {
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
      expect(screen.getByText(/NO ACTIVE PORTFOLIO LOADED/i)).toBeTruthy();
    }, { timeout: 3000 });

    // Unlock again to verify vault still has manual docs, then Purge Session Now
    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
    }, { timeout: 4000 });

    fireEvent.click(screen.getByRole('button', { name: /Purge Session Now/i }));
    await waitFor(() => {
      expect(sessionStorage.getItem('ad_portfolio_vault')).toBeNull();
      expect(hasActiveEphemeralKey()).toBe(false);
      expect(screen.getByText(/NO ACTIVE PORTFOLIO LOADED/i)).toBeTruthy();
    });
  });

  it('wipes disclosureDocs and manualUploadHoldingId when the 6h idle timer fires onPurge', async () => {
    const startMs = new Date('2026-11-28T10:00:00.000Z').getTime();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(startMs);
    createFetchMock({ include122639InIndex: false });

    renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'Boutique Unmapped Fund - Direct Plan - Growth,,120000,100000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Upload AMC File/i })).toBeTruthy();
    });

    // Open manualUploadHoldingId input row
    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    expect(screen.getByText(/Select \.xlsx \/ \.xls/i)).toBeTruthy();

    // Jump wall clock past 6-hour idle TTL and advance 31s inside act() so checkExpiry + tick intervals settle cleanly
    vi.setSystemTime(startMs + VAULT_TTL_MS + 1000);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });

    await waitFor(() => {
      expect(sessionStorage.getItem('ad_portfolio_vault')).toBeNull();
      expect(screen.getByText(/NO ACTIVE PORTFOLIO LOADED/i)).toBeTruthy();
      expect(screen.getByText(/automatically purged after 6 hours/i)).toBeTruthy();
    });
  });

  it('protects Manual Client Disclosure from being overwritten by auto-fetch when schemeCode is in manifest.schemeIndex', async () => {
    // Phase 1: Manifest does NOT index 122639 -> user uploads Manual Client Disclosure for schemeCode 122639
    const phase1Fetch = createFetchMock({ include122639InIndex: false });
    const view1 = renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'Parag Parikh Flexi Cap Fund - Direct Plan - Growth,122639,250000,200000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Upload AMC File/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    const manualFile = createUploadFile(
      new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'ppfas-manual-2026-11-22.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [manualFile] } });

    await waitFor(() => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
      expect(screen.getByText(/Verified & loaded/i)).toBeTruthy();
    }, { timeout: 3000 });

    // Apply PIN and unmount
    fireEvent.change(screen.getByPlaceholderText(/Protect manual\/sample session/i), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));
    await waitFor(() => {
      expect(readVaultEnvelopeMeta()?.pinProtected).toBe(true);
    }, { timeout: 4000 });
    view1.unmount();
    phase1Fetch.mockRestore();

    // Phase 2: On reload, manifest NOW indexes 122639 with older 2026-09-30 server data
    const phase2Fetch = createFetchMock({
      include122639InIndex: true,
      custom122639Date: '2026-09-30',
    });
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));

    await waitFor(() => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
    });

    // Give any auto-fetch promises a tick to settle inside act()
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });

    // Manual Client Disclosure must NOT have been overwritten or refetched
    const fetchedUrls = phase2Fetch.mock.calls.map((c) => String(c[0]));
    expect(fetchedUrls.some((u) => u.includes('/api/holdings/122639'))).toBe(false);
    expect(screen.getByTestId('disclosure-stamp').textContent).toContain('22 NOV 2026');

    // Switch off CAS tab so Session Lock PIN input is visible and re-apply PIN to inspect vault
    fireEvent.click(screen.getByRole('tab', { name: /3\. CSV \/ JSON Import/i }));
    fireEvent.change(screen.getByPlaceholderText(/Protect manual\/sample session/i), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));
    await waitFor(
      async () => {
        const restored = await decryptVaultData<EncryptedVaultPayload>('4829');
        expect(restored?.disclosureDocs?.[0]?.sourceLabel).toBe(
          'Manual Client Disclosure (ppfas-manual-2026-11-22.xlsx)',
        );
        expect(restored?.disclosureDocs?.[0]?.disclosureDate).toBe('2026-11-22');
      },
      { timeout: 3000 },
    );
  });

  it('gracefully falls back to manual-only docs (Tier 2) and holdings-only (Tier 3) on QuotaExceededError', async () => {
    createFetchMock({ include122639InIndex: false });
    renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
        'Boutique Fund - Direct Plan - Growth,,150000,120000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    const file = createUploadFile(
      new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'quota-manual-2026-11-20.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.getByText(/Verified & loaded/i)).toBeTruthy();
    }, { timeout: 3000 });

    // Spy on Storage.prototype.setItem simulating a dynamic byte-size quota cap:
    // Reject the Tier 1 full payload length (and anything >= it), allowing the smaller Tier 2 manual-only payload.
    const origSetItem = Storage.prototype.setItem;
    let tier1Len = 0;
    let tier2Len = 0;
    let tier2WriteDone = false;
    const setItemSpy = vi
      .spyOn(Storage.prototype, 'setItem')
      .mockImplementation(function (this: Storage, key: string, value: string) {
        if (key === 'ad_portfolio_vault') {
          const env = JSON.parse(value) as { ciphertextBase64?: string };
          const cipherLen = env.ciphertextBase64?.length ?? 0;
          if (tier1Len === 0) {
            tier1Len = cipherLen;
            throw new DOMException('QuotaExceededError', 'QuotaExceededError');
          }
          if (cipherLen >= tier1Len) {
            throw new DOMException('QuotaExceededError', 'QuotaExceededError');
          }
          tier2Len = cipherLen;
          tier2WriteDone = true;
        }
        return origSetItem.call(this, key, value);
      });

    fireEvent.change(screen.getByPlaceholderText(/Protect manual\/sample session/i), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));

    await waitFor(() => {
      expect(tier2WriteDone).toBe(true);
    }, { timeout: 3000 });

    const tier2Restored = await decryptVaultData<EncryptedVaultPayload>('4829');
    expect(tier2Restored?.holdings).toHaveLength(2);
    // Tier 2 keeps manual-only doc and drops server-fetched 118989
    expect(tier2Restored?.disclosureDocs).toHaveLength(1);
    expect(tier2Restored?.disclosureDocs?.[0]?.sourceLabel).toBe(
      'Manual Client Disclosure (quota-manual-2026-11-20.xlsx)',
    );

    // Now tighten the simulated quota cap below tier2Len so both Tier 1 (full)
    // and Tier 2 (manual-only) throw QuotaExceededError, and Tier 3 (holdings-only) succeeds!
    let tier3WriteDone = false;
    setItemSpy.mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === 'ad_portfolio_vault') {
        const env = JSON.parse(value) as { ciphertextBase64?: string };
        const cipherLen = env.ciphertextBase64?.length ?? 0;
        if (cipherLen >= tier2Len) {
          throw new DOMException('QuotaExceededError', 'QuotaExceededError');
        }
        tier3WriteDone = true;
      }
      return origSetItem.call(this, key, value);
    });

    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));

    await waitFor(() => {
      expect(tier3WriteDone).toBe(true);
    }, { timeout: 3000 });

    const tier3Restored = await decryptVaultData<EncryptedVaultPayload>('4829');
    expect(tier3Restored?.holdings).toHaveLength(2);
    expect(tier3Restored?.disclosureDocs).toBeUndefined();
  });

  it('prunes orphaned manual disclosureDocs from encrypted vault when a holding is removed', async () => {
    createFetchMock({ include122639InIndex: false });
    renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
        'Unmapped Boutique Fund - Direct Plan - Growth,,150000,120000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    const file = createUploadFile(
      new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'prune-test-2026-11-19.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
    }, { timeout: 3000 });

    // Remove the unmapped boutique holding -> its manual disclosure must be pruned from vault
    fireEvent.click(
      screen.getByRole('button', {
        name: /Remove Unmapped Boutique Fund - Direct Plan - Growth/i,
      }),
    );

    await waitFor(async () => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
      const restored = await decryptVaultData<EncryptedVaultPayload>();
      expect(restored?.holdings).toHaveLength(1);
      expect(
        restored?.disclosureDocs?.some((d) =>
          d.sourceLabel.startsWith('Manual Client Disclosure (prune-test-2026-11-19.xlsx)'),
        ),
      ).toBe(false);
    });
  });

  it('does not show Lock Vault or encrypt with an unapplied draft PIN until Apply Session PIN is clicked (Challenge 1)', async () => {
    createFetchMock({ include122639InIndex: false });
    renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
        'Boutique Fund - Direct Plan - Growth,,150000,120000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 2')).toBeTruthy();
    });

    // Type draft PIN without clicking Apply Session PIN
    const pinInput = screen.getByPlaceholderText(/Protect manual\/sample session/i);
    fireEvent.change(pinInput, { target: { value: '4829' } });

    expect(screen.queryByRole('button', { name: /Lock Vault/i })).toBeNull();
    expect(readVaultEnvelopeMeta()?.pinProtected).toBe(false);
    expect(hasActiveEphemeralKey()).toBe(true);

    // Triggering another vault persist (manual disclosure upload) must NOT use unapplied draft PIN
    fireEvent.click(screen.getByRole('button', { name: /Upload AMC File/i }));
    const fileInput = document.querySelector(
      'input[type="file"][accept*=".xlsx"]',
    ) as HTMLInputElement;
    const file = createUploadFile(
      new Uint8Array(buildValidHoldingsXlsxBuffer()),
      'unapplied-pin-2026-11-20.xlsx',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
    }, { timeout: 3000 });

    expect(readVaultEnvelopeMeta()?.pinProtected).toBe(false);
    expect(screen.queryByRole('button', { name: /Lock Vault/i })).toBeNull();

    // Once Apply Session PIN IS clicked, vault is PBKDF2-encrypted, Lock Vault appears, and wrong PIN fails
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));
    await waitFor(() => {
      expect(readVaultEnvelopeMeta()?.pinProtected).toBe(true);
      expect(screen.getByRole('button', { name: /Lock Vault/i })).toBeTruthy();
    }, { timeout: 4000 });

    fireEvent.click(screen.getByRole('button', { name: /Lock Vault/i }));
    await waitFor(() => {
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '0000' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));
    await waitFor(() => {
      expect(screen.getByText(/Incorrect Session Lock PIN/i)).toBeTruthy();
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
    }, { timeout: 3000 });

    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));
    await waitFor(() => {
      expect(screen.getByText('2 / 2')).toBeTruthy();
      expect(screen.queryByText(/Encrypted Session Vault Locked/i)).toBeNull();
    }, { timeout: 4000 });
  });

  it('dismisses locked vault prompt and shows expiry error when unlocking an expired PIN vault (Challenge 5)', async () => {
    createFetchMock({ include122639InIndex: false });
    const view = renderWorkspace();

    await importCsvHoldings(
      [
        'schemeName,schemeCode,marketValue,costValue,planType',
        'HDFC Flexi Cap Fund - Direct Plan - Growth,118989,200000,180000,Direct',
      ].join('\n'),
    );

    await waitFor(() => {
      expect(screen.getByText('1 / 1')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText(/Protect manual\/sample session/i), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Apply Session PIN/i }));

    await waitFor(() => {
      expect(readVaultEnvelopeMeta()?.pinProtected).toBe(true);
    }, { timeout: 4000 });

    // Backdate expiresAt in sessionStorage before reload
    const raw = sessionStorage.getItem('ad_portfolio_vault')!;
    const env = JSON.parse(raw) as { expiresAt: number };
    env.expiresAt = Date.now() - 60_000;
    sessionStorage.setItem('ad_portfolio_vault', JSON.stringify(env));

    view.unmount();
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(/Encrypted Session Vault Locked/i)).toBeTruthy();
    });

    fireEvent.change(screen.getByLabelText('Unlock Session PIN'), {
      target: { value: '4829' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^Unlock$/i }));

    await waitFor(() => {
      expect(sessionStorage.getItem('ad_portfolio_vault')).toBeNull();
      expect(screen.queryByText(/Encrypted Session Vault Locked/i)).toBeNull();
      expect(screen.getByText(/Vault session expired after 6 hours and was purged/i)).toBeTruthy();
    }, { timeout: 3000 });
  });
});
