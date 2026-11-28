import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { describe, it } from 'vitest';

export type E2eMode = 'contract' | 'live';

export function getE2eMode(): E2eMode {
  const raw = process.env.E2E_MODE?.trim().toLowerCase();
  if (!raw || raw === 'contract') {
    return 'contract';
  }
  if (raw === 'live') {
    return 'live';
  }
  throw new Error(
    `Invalid E2E_MODE="${process.env.E2E_MODE ?? ''}". Expected "contract" or "live".`
  );
}

export function isLiveMode(): boolean {
  return getE2eMode() === 'live';
}

export function resolveTargetBaseUrl(contractServerUrl: string): string {
  if (isLiveMode()) {
    const configured = process.env.E2E_BASE_URL?.trim() || 'http://127.0.0.1:3000';
    return configured.replace(/\/+$/, '');
  }
  return contractServerUrl.replace(/\/+$/, '');
}

export function liveIt(
  name: string,
  fn: () => Promise<void> | void,
  timeoutMs?: number
): void {
  if (isLiveMode()) {
    it(name, fn, timeoutMs);
    return;
  }
  it.skip(`[CONTRACT-ONLY — LIVE APP SKIPPED] ${name}`, fn, timeoutMs);
}

export function liveDescribe(name: string, fn: () => void): void {
  if (isLiveMode()) {
    describe(name, fn);
    return;
  }
  describe.skip(`[CONTRACT-ONLY — LIVE APP SKIPPED] ${name}`, fn);
}

export interface LiveServerHandle {
  baseUrl: string;
  managed: boolean;
  stop: () => Promise<void>;
}

async function allocateFreePort(): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('Failed to allocate ephemeral TCP port')));
        return;
      }
      const port = addr.port;
      server.close((err) => {
        if (err) {
          reject(err);
          return;
        }
        resolve(port);
      });
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = 'No response';
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: 'manual' });
      if (response.status < 500) {
        return;
      }
      lastError = `HTTP ${response.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url} (${lastError})`);
}

async function stopChildProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && child.pid !== undefined) {
        spawnSync('taskkill', ['/T', '/F', '/PID', String(child.pid)], {
          stdio: 'ignore',
        });
      } else {
        child.kill('SIGKILL');
      }
      resolve();
    }, 2_000);

    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });

    child.kill('SIGTERM');
  });
}

export async function startNextServer(options?: {
  port?: number;
  cwd?: string;
  timeoutMs?: number;
}): Promise<LiveServerHandle> {
  if (!isLiveMode()) {
    throw new Error('startNextServer called outside live mode (E2E_MODE=live)');
  }

  const configuredBaseUrl = process.env.E2E_BASE_URL?.trim();
  const autoStart = process.env.E2E_AUTO_START === '1';

  if (configuredBaseUrl && !autoStart) {
    const baseUrl = configuredBaseUrl.replace(/\/+$/, '');
    await waitForHttpReady(`${baseUrl}/`, options?.timeoutMs ?? 15_000);
    return {
      baseUrl,
      managed: false,
      stop: async () => undefined,
    };
  }

  const cwd = options?.cwd ?? process.cwd();
  const port = options?.port ?? (await allocateFreePort());
  const nextBin = path.resolve(cwd, 'node_modules/next/dist/bin/next');
  const baseUrl = `http://127.0.0.1:${port}`;

  const logs: string[] = [];
  const child = spawn(process.execPath, [nextBin, 'start', '-H', '127.0.0.1', '-p', String(port)], {
    cwd,
    env: {
      ...process.env,
      PORT: String(port),
      HOSTNAME: '127.0.0.1',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout?.on('data', (chunk: Buffer) => {
    logs.push(chunk.toString('utf8'));
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    logs.push(chunk.toString('utf8'));
  });

  try {
    await waitForHttpReady(`${baseUrl}/`, options?.timeoutMs ?? 45_000);
  } catch (err) {
    await stopChildProcess(child);
    const detail = logs.slice(-20).join('');
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`Failed to start Next.js server at ${baseUrl}: ${msg}\n${detail}`);
  }

  return {
    baseUrl,
    managed: true,
    stop: async () => stopChildProcess(child),
  };
}
