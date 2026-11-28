'use client';

import type { EncryptedVaultEnvelope } from '@/types/portfolio';

export const VAULT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const VAULT_KEY = 'ad_portfolio_vault';

/**
 * Non-extractable AES-GCM CryptoKey held strictly in tab memory (AbortController-scoped)
 * when no Session Lock PIN is supplied. Never exported or written to sessionStorage.
 */
let ephemeralMemorySlot: {
  key: CryptoKey;
  controller: AbortController;
} | null = null;

function clearEphemeralMemoryKey(): void {
  if (ephemeralMemorySlot) {
    ephemeralMemorySlot.controller.abort();
    ephemeralMemorySlot = null;
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToUint8(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64);
  const buffer = new ArrayBuffer(binary.length);
  const out = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deriveKeyFromPin(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 150_000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function createMemoryEphemeralKey(): Promise<CryptoKey> {
  clearEphemeralMemoryKey();
  // extractable = false ensures the key can never be serialized even by page scripts
  const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const controller = new AbortController();
  controller.signal.addEventListener(
    'abort',
    () => {
      if (ephemeralMemorySlot?.controller === controller) {
        ephemeralMemorySlot = null;
      }
    },
    { once: true },
  );
  ephemeralMemorySlot = { key, controller };
  return key;
}

export function hasActiveEphemeralKey(): boolean {
  return Boolean(ephemeralMemorySlot && !ephemeralMemorySlot.controller.signal.aborted);
}

export function purgeVault(): void {
  clearEphemeralMemoryKey();
  try {
    sessionStorage.removeItem(VAULT_KEY);
  } catch {
    // sessionStorage unavailable
  }
}

export function readVaultEnvelopeMeta(): {
  exists: boolean;
  pinProtected: boolean;
  lastActivityAt: number;
  expiresAt: number;
} | null {
  try {
    const raw = sessionStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    const env = JSON.parse(raw) as EncryptedVaultEnvelope;
    if (!env || typeof env.expiresAt !== 'number') return null;
    return {
      exists: true,
      pinProtected: Boolean(env.pinProtected),
      lastActivityAt: env.lastActivityAt ?? Date.now(),
      expiresAt: env.expiresAt,
    };
  } catch {
    return null;
  }
}

export function getVaultRemainingMs(lastActivityOverride?: number): number {
  const meta = readVaultEnvelopeMeta();
  if (!meta) return 0;
  const now = Date.now();
  const idleDeadline = (lastActivityOverride ?? meta.lastActivityAt) + VAULT_TTL_MS;
  const effectiveDeadline = Math.min(meta.expiresAt, idleDeadline);
  return Math.max(0, effectiveDeadline - now);
}

export function formatVaultCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function touchVaultActivity(): void {
  try {
    const raw = sessionStorage.getItem(VAULT_KEY);
    if (!raw) return;
    const env = JSON.parse(raw) as EncryptedVaultEnvelope;
    const now = Date.now();
    const updated: EncryptedVaultEnvelope = {
      ...env,
      lastActivityAt: now,
      expiresAt: now + VAULT_TTL_MS,
    };
    sessionStorage.setItem(VAULT_KEY, JSON.stringify(updated));
  } catch {
    // ignore
  }
}

export function startIdleTimer(
  onPurge: () => void,
  onTick?: (remainingMs: number) => void,
): () => void {
  const CHECK_INTERVAL_MS = 30 * 1000;
  const TICK_INTERVAL_MS = 1000;
  const TOUCH_THROTTLE_MS = 5000;
  let lastActivity = Date.now();
  let lastTouchWritten = lastActivity;
  let purged = false;

  const checkExpiry = () => {
    if (purged) return;
    const meta = readVaultEnvelopeMeta();
    if (!meta) return;
    const remaining = getVaultRemainingMs(lastActivity);
    if (remaining <= 0) {
      purged = true;
      purgeVault();
      onPurge();
    } else if (onTick) {
      onTick(remaining);
    }
  };

  const handleActivity = () => {
    const now = Date.now();
    lastActivity = now;
    if (now - lastTouchWritten >= TOUCH_THROTTLE_MS) {
      lastTouchWritten = now;
      touchVaultActivity();
    }
  };

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      checkExpiry();
    }
  };

  window.addEventListener('pointerdown', handleActivity, { passive: true });
  window.addEventListener('mousemove', handleActivity, { passive: true });
  window.addEventListener('keydown', handleActivity, { passive: true });
  window.addEventListener('scroll', handleActivity, { passive: true });
  window.addEventListener('click', handleActivity, { passive: true });
  document.addEventListener('visibilitychange', handleVisibilityChange);

  const checkTimer = setInterval(checkExpiry, CHECK_INTERVAL_MS);
  const tickTimer = onTick
    ? setInterval(() => {
        const meta = readVaultEnvelopeMeta();
        if (meta) {
          onTick(getVaultRemainingMs(lastActivity));
        }
      }, TICK_INTERVAL_MS)
    : null;

  return () => {
    clearInterval(checkTimer);
    if (tickTimer) clearInterval(tickTimer);
    window.removeEventListener('pointerdown', handleActivity);
    window.removeEventListener('mousemove', handleActivity);
    window.removeEventListener('keydown', handleActivity);
    window.removeEventListener('scroll', handleActivity);
    window.removeEventListener('click', handleActivity);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}

export async function encryptVaultData(data: unknown, pin?: string): Promise<void> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(data));
  const cleanPin = pin?.trim() ?? '';

  let key: CryptoKey;
  let saltBase64: string | undefined;
  let pinProtected = false;

  if (cleanPin.length > 0) {
    clearEphemeralMemoryKey();
    const salt = crypto.getRandomValues(new Uint8Array(16));
    key = await deriveKeyFromPin(cleanPin, salt);
    saltBase64 = uint8ToBase64(salt);
    pinProtected = true;
  } else {
    key = await createMemoryEphemeralKey();
  }

  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plaintext);
  const now = Date.now();

  const envelope: EncryptedVaultEnvelope = {
    version: 1,
    algorithm: 'AES-GCM',
    ivBase64: uint8ToBase64(iv),
    ciphertextBase64: uint8ToBase64(new Uint8Array(ciphertext)),
    pinProtected,
    ...(saltBase64 ? { saltBase64 } : {}),
    lastActivityAt: now,
    expiresAt: now + VAULT_TTL_MS,
  };

  sessionStorage.setItem(VAULT_KEY, JSON.stringify(envelope));
}

export async function decryptVaultData<T>(pin?: string): Promise<T | null> {
  try {
    const raw = sessionStorage.getItem(VAULT_KEY);
    if (!raw) return null;
    const envelope = JSON.parse(raw) as EncryptedVaultEnvelope;

    if (Date.now() > envelope.expiresAt) {
      purgeVault();
      return null;
    }

    let key: CryptoKey;
    if (envelope.pinProtected) {
      if (!pin?.trim() || !envelope.saltBase64) return null;
      const salt = base64ToUint8(envelope.saltBase64);
      key = await deriveKeyFromPin(pin.trim(), salt);
    } else {
      if (!ephemeralMemorySlot || ephemeralMemorySlot.controller.signal.aborted) {
        return null;
      }
      key = ephemeralMemorySlot.key;
    }

    const iv = base64ToUint8(envelope.ivBase64);
    const ciphertext = base64ToUint8(envelope.ciphertextBase64);
    const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, ciphertext);

    touchVaultActivity();
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    return null;
  }
}
