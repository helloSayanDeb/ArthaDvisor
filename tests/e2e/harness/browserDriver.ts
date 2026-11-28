import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface LaunchOptions {
  executablePath?: string;
  headless?: boolean;
  timeoutMs?: number;
}

export interface KeyModifiers {
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  shift?: boolean;
}

export interface BrowserPage {
  goto(url: string, timeoutMs?: number): Promise<void>;
  setViewport(width: number, height: number, isMobile?: boolean): Promise<void>;
  setReducedMotion(enabled: boolean): Promise<void>;
  setMedia(type: 'print' | 'screen' | ''): Promise<void>;
  evaluate<T>(fnOrExpr: string | (() => T | Promise<T>)): Promise<T>;
  evaluate<T, A extends unknown[]>(
    fn: (...args: A) => T | Promise<T>,
    ...args: A
  ): Promise<T>;
  pressKey(key: string, modifiers?: KeyModifiers): Promise<void>;
  clickSelector(selector: string, timeoutMs?: number): Promise<void>;
  typeSelector(selector: string, text: string, timeoutMs?: number): Promise<void>;
  printToPdf(): Promise<Buffer>;
  getConsoleErrors(): string[];
  getPageErrors(): string[];
  clearErrors(): void;
  close(): Promise<void>;
}

export interface BrowserDriver {
  executablePath: string;
  newPage(): Promise<BrowserPage>;
  close(): Promise<void>;
}

interface CdpResponseMessage {
  id?: number;
  sessionId?: string;
  result?: Record<string, unknown>;
  error?: { code?: number; message?: string };
  method?: string;
  params?: Record<string, unknown>;
}

interface PendingCommand {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

type EventListenerFn = (params: Record<string, unknown>) => void;

function discoverBrowserBinary(explicitPath?: string): string {
  const candidates: string[] = [];

  if (explicitPath?.trim()) {
    candidates.push(explicitPath.trim());
  }
  if (process.env.E2E_CHROME_PATH?.trim()) {
    candidates.push(process.env.E2E_CHROME_PATH.trim());
  }

  const localAppData = process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'AppData', 'Local');
  const playwrightRoot = path.join(localAppData, 'ms-playwright');

  if (fs.existsSync(playwrightRoot)) {
    const entries = fs.readdirSync(playwrightRoot, { withFileTypes: true });
    const chromiumDirs = entries
      .filter((e) => e.isDirectory() && e.name.startsWith('chromium-'))
      .map((e) => e.name)
      .sort()
      .reverse();
    for (const dir of chromiumDirs) {
      candidates.push(path.join(playwrightRoot, dir, 'chrome-win64', 'chrome.exe'));
      candidates.push(path.join(playwrightRoot, dir, 'chrome-linux', 'chrome'));
    }

    const shellDirs = entries
      .filter((e) => e.isDirectory() && e.name.startsWith('chromium_headless_shell-'))
      .map((e) => e.name)
      .sort()
      .reverse();
    for (const dir of shellDirs) {
      candidates.push(
        path.join(playwrightRoot, dir, 'chrome-headless-shell-win64', 'chrome-headless-shell.exe')
      );
      candidates.push(
        path.join(playwrightRoot, dir, 'chrome-win64', 'chrome-headless-shell.exe')
      );
    }
  }

  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser'
    );
  } else {
    candidates.push(
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser',
      '/usr/bin/google-chrome'
    );
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }

  throw new Error(
    `No Chromium/Chrome executable found. Checked E2E_CHROME_PATH, ms-playwright cache, Chrome, Edge, and Brave.`
  );
}

function getKeyDescriptor(key: string): {
  key: string;
  code: string;
  keyCode: number;
  text?: string;
} {
  switch (key) {
    case 'Escape':
      return { key: 'Escape', code: 'Escape', keyCode: 27 };
    case 'Enter':
      return { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };
    case 'Tab':
      return { key: 'Tab', code: 'Tab', keyCode: 9 };
    case 'ArrowDown':
      return { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 };
    case 'ArrowUp':
      return { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 };
    case 'Backspace':
      return { key: 'Backspace', code: 'Backspace', keyCode: 8 };
    default: {
      if (key.length === 1) {
        const upper = key.toUpperCase();
        const codeNum = upper.charCodeAt(0);
        if (codeNum >= 65 && codeNum <= 90) {
          return { key, code: `Key${upper}`, keyCode: codeNum, text: key };
        }
        if (codeNum >= 48 && codeNum <= 57) {
          return { key, code: `Digit${upper}`, keyCode: codeNum, text: key };
        }
        return { key, code: key, keyCode: codeNum, text: key };
      }
      return { key, code: key, keyCode: 0 };
    }
  }
}

class CdpConnection {
  private readonly ws: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCommand>();
  private readonly listeners = new Map<string, Set<EventListenerFn>>();
  private closed = false;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    this.ws.addEventListener('message', (event: MessageEvent) => {
      const raw = typeof event.data === 'string' ? event.data : String(event.data);
      const msg = JSON.parse(raw) as CdpResponseMessage;
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (!entry) {
          return;
        }
        this.pending.delete(msg.id);
        clearTimeout(entry.timer);
        if (msg.error) {
          entry.reject(new Error(`CDP error ${msg.error.code ?? ''}: ${msg.error.message ?? 'Unknown'}`));
        } else {
          entry.resolve(msg.result ?? {});
        }
        return;
      }

      if (msg.method) {
        const channel = `${msg.sessionId ?? ''}:${msg.method}`;
        const set = this.listeners.get(channel);
        if (set) {
          const params = msg.params ?? {};
          for (const listener of set) {
            listener(params);
          }
        }
      }
    });

    this.ws.addEventListener('close', () => {
      this.closed = true;
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP WebSocket closed before command completed'));
        this.pending.delete(id);
      }
    });
  }

  static async connect(wsUrl: string, timeoutMs = 15_000): Promise<CdpConnection> {
    return new Promise<CdpConnection>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => {
        ws.close();
        reject(new Error(`Timed out connecting to CDP WebSocket: ${wsUrl}`));
      }, timeoutMs);

      ws.addEventListener('open', () => {
        clearTimeout(timer);
        resolve(new CdpConnection(ws));
      });
      ws.addEventListener('error', () => {
        clearTimeout(timer);
        reject(new Error(`WebSocket connection failed for ${wsUrl}`));
      });
    });
  }

  send(
    method: string,
    params: Record<string, unknown> = {},
    sessionId?: string,
    timeoutMs = 20_000
  ): Promise<Record<string, unknown>> {
    if (this.closed) {
      return Promise.reject(new Error(`Cannot send CDP command "${method}": socket is closed`));
    }
    const id = this.nextId++;
    const payload: Record<string, unknown> = { id, method, params };
    if (sessionId) {
      payload.sessionId = sessionId;
    }

    return new Promise<Record<string, unknown>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP command "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, { resolve, reject, timer });
      this.ws.send(JSON.stringify(payload));
    });
  }

  on(sessionId: string | undefined, method: string, listener: EventListenerFn): () => void {
    const channel = `${sessionId ?? ''}:${method}`;
    let set = this.listeners.get(channel);
    if (!set) {
      set = new Set<EventListenerFn>();
      this.listeners.set(channel, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
    };
  }

  close(): void {
    if (!this.closed) {
      this.closed = true;
      this.ws.close();
    }
  }
}

class CdpPageImpl implements BrowserPage {
  private mediaState: 'print' | 'screen' | '' = '';
  private reducedMotionState = false;
  private readonly consoleErrors: string[] = [];
  private readonly pageErrors: string[] = [];
  private closed = false;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly cdp: CdpConnection,
    private readonly targetId: string,
    private readonly sessionId: string,
    private readonly onClosed: () => void
  ) {
    this.unsubscribers.push(
      this.cdp.on(this.sessionId, 'Runtime.consoleAPICalled', (params) => {
        if (params.type === 'error') {
          const args = Array.isArray(params.args) ? params.args : [];
          const text = args
            .map((a) => {
              if (typeof a === 'object' && a !== null) {
                const obj = a as Record<string, unknown>;
                if (typeof obj.value === 'string' || typeof obj.value === 'number') {
                  return String(obj.value);
                }
                if (typeof obj.description === 'string') {
                  return obj.description;
                }
              }
              return String(a);
            })
            .join(' ');
          this.consoleErrors.push(text || 'console.error');
        }
      })
    );

    this.unsubscribers.push(
      this.cdp.on(this.sessionId, 'Runtime.exceptionThrown', (params) => {
        const details =
          typeof params.exceptionDetails === 'object' && params.exceptionDetails !== null
            ? (params.exceptionDetails as Record<string, unknown>)
            : {};
        const ex =
          typeof details.exception === 'object' && details.exception !== null
            ? (details.exception as Record<string, unknown>)
            : {};
        const message =
          (typeof ex.description === 'string' && ex.description) ||
          (typeof details.text === 'string' && details.text) ||
          'Uncaught page exception';
        this.pageErrors.push(message);
      })
    );
  }

  async init(): Promise<void> {
    await this.cdp.send('Page.enable', {}, this.sessionId);
    await this.cdp.send('Runtime.enable', {}, this.sessionId);
    await this.cdp.send('DOM.enable', {}, this.sessionId);
    await this.setViewport(1280, 800, false);
  }

  private async syncEmulatedMedia(): Promise<void> {
    await this.cdp.send(
      'Emulation.setEmulatedMedia',
      {
        media: this.mediaState,
        features: [
          {
            name: 'prefers-reduced-motion',
            value: this.reducedMotionState ? 'reduce' : 'no-preference',
          },
        ],
      },
      this.sessionId
    );
  }

  async goto(url: string, timeoutMs = 15_000): Promise<void> {
    let loaded = false;
    const offLoad = this.cdp.on(this.sessionId, 'Page.loadEventFired', () => {
      loaded = true;
    });

    try {
      const navResult = await this.cdp.send('Page.navigate', { url }, this.sessionId, timeoutMs);
      if (typeof navResult.errorText === 'string' && navResult.errorText.length > 0) {
        throw new Error(`Navigation to ${url} failed: ${navResult.errorText}`);
      }

      const deadline = Date.now() + timeoutMs;
      while (!loaded && Date.now() < deadline) {
        const readyState = await this.evaluate(() => document.readyState);
        if (readyState === 'complete') {
          loaded = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 40));
      }

      if (!loaded) {
        throw new Error(`Timed out after ${timeoutMs}ms waiting for ${url} to load`);
      }

      await new Promise((r) => setTimeout(r, 50));
    } finally {
      offLoad();
    }
  }

  async setViewport(
    width: number,
    height: number,
    isMobile = width < 768
  ): Promise<void> {
    await this.cdp.send(
      'Emulation.setDeviceMetricsOverride',
      {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: isMobile,
      },
      this.sessionId
    );
  }

  async setReducedMotion(enabled: boolean): Promise<void> {
    this.reducedMotionState = enabled;
    await this.syncEmulatedMedia();
  }

  async setMedia(type: 'print' | 'screen' | ''): Promise<void> {
    this.mediaState = type;
    await this.syncEmulatedMedia();
  }

  async evaluate<T>(fnOrExpr: string | (() => T | Promise<T>)): Promise<T>;
  async evaluate<T, A extends unknown[]>(
    fn: (...args: A) => T | Promise<T>,
    ...args: A
  ): Promise<T>;
  async evaluate<T, A extends unknown[]>(
    fnOrExpr: string | ((...args: A) => T | Promise<T>),
    ...args: A
  ): Promise<T> {
    const expression =
      typeof fnOrExpr === 'string'
        ? fnOrExpr
        : `(${fnOrExpr.toString()})(...${JSON.stringify(args)})`;

    const response = await this.cdp.send(
      'Runtime.evaluate',
      {
        expression,
        awaitPromise: true,
        returnByValue: true,
      },
      this.sessionId
    );

    if (response.exceptionDetails && typeof response.exceptionDetails === 'object') {
      const details = response.exceptionDetails as Record<string, unknown>;
      const ex =
        typeof details.exception === 'object' && details.exception !== null
          ? (details.exception as Record<string, unknown>)
          : {};
      const errMsg =
        (typeof ex.description === 'string' && ex.description) ||
        (typeof details.text === 'string' && details.text) ||
        'Page evaluation failed';
      throw new Error(errMsg);
    }

    const resultObj =
      typeof response.result === 'object' && response.result !== null
        ? (response.result as Record<string, unknown>)
        : {};
    return resultObj.value as T;
  }

  async pressKey(key: string, modifiers: KeyModifiers = {}): Promise<void> {
    const desc = getKeyDescriptor(key);
    const modMask =
      (modifiers.alt ? 1 : 0) |
      (modifiers.ctrl ? 2 : 0) |
      (modifiers.meta ? 4 : 0) |
      (modifiers.shift ? 8 : 0);

    const hasCommandModifier = Boolean(modifiers.ctrl || modifiers.meta || modifiers.alt);
    await this.cdp.send(
      'Input.dispatchKeyEvent',
      {
        type: 'keyDown',
        key: desc.key,
        code: desc.code,
        windowsVirtualKeyCode: desc.keyCode,
        nativeVirtualKeyCode: desc.keyCode,
        modifiers: modMask,
        ...(desc.text && !hasCommandModifier ? { text: desc.text, unmodifiedText: desc.text } : {}),
      },
      this.sessionId
    );

    await this.cdp.send(
      'Input.dispatchKeyEvent',
      {
        type: 'keyUp',
        key: desc.key,
        code: desc.code,
        windowsVirtualKeyCode: desc.keyCode,
        nativeVirtualKeyCode: desc.keyCode,
        modifiers: modMask,
      },
      this.sessionId
    );
  }

  private async waitForVisibleBox(
    selector: string,
    timeoutMs: number
  ): Promise<{ x: number; y: number }> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const box = await this.evaluate((sel: string) => {
        const el = document.querySelector(sel);
        if (!(el instanceof HTMLElement || el instanceof SVGElement)) {
          return null;
        }
        el.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return null;
        }
        return {
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        };
      }, selector);
      if (box) {
        return box;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error(`Timed out after ${timeoutMs}ms waiting for visible selector: ${selector}`);
  }

  async clickSelector(selector: string, timeoutMs = 5_000): Promise<void> {
    const { x, y } = await this.waitForVisibleBox(selector, timeoutMs);
    await this.cdp.send(
      'Input.dispatchMouseEvent',
      { type: 'mouseMoved', x, y, button: 'none' },
      this.sessionId
    );
    await this.cdp.send(
      'Input.dispatchMouseEvent',
      { type: 'mousePressed', x, y, button: 'left', clickCount: 1 },
      this.sessionId
    );
    await this.cdp.send(
      'Input.dispatchMouseEvent',
      { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 },
      this.sessionId
    );
  }

  async typeSelector(
    selector: string,
    text: string,
    timeoutMs = 5_000
  ): Promise<void> {
    await this.waitForVisibleBox(selector, timeoutMs);
    const updated = await this.evaluate(
      (sel: string, nextValue: string) => {
        const el = document.querySelector(sel);
        if (
          !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
        ) {
          return false;
        }
        el.focus();
        const proto =
          el instanceof HTMLTextAreaElement
            ? HTMLTextAreaElement.prototype
            : HTMLInputElement.prototype;
        const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
        if (descriptor?.set) {
          descriptor.set.call(el, nextValue);
        } else {
          el.value = nextValue;
        }
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      },
      selector,
      text
    );
    if (!updated) {
      throw new Error(`Element "${selector}" is not an input or textarea`);
    }
  }

  async printToPdf(): Promise<Buffer> {
    const result = await this.cdp.send(
      'Page.printToPDF',
      {
        printBackground: true,
        preferCSSPageSize: true,
      },
      this.sessionId,
      30_000
    );
    const base64 = typeof result.data === 'string' ? result.data : '';
    if (!base64) {
      throw new Error('Page.printToPDF returned empty data');
    }
    return Buffer.from(base64, 'base64');
  }

  getConsoleErrors(): string[] {
    return [...this.consoleErrors];
  }

  getPageErrors(): string[] {
    return [...this.pageErrors];
  }

  clearErrors(): void {
    this.consoleErrors.length = 0;
    this.pageErrors.length = 0;
  }

  async close(): Promise<void> {
    if (this.closed) {
      return;
    }
    this.closed = true;
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.onClosed();
    try {
      await this.cdp.send('Target.closeTarget', { targetId: this.targetId });
    } catch {
      // Target may already be closed during browser teardown
    }
  }
}

async function waitForDevToolsWsUrl(
  proc: ChildProcess,
  timeoutMs: number
): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    let stderrBuf = '';
    const timer = setTimeout(() => {
      reject(
        new Error(
          `Timed out after ${timeoutMs}ms waiting for Chromium DevTools URL. Output:\n${stderrBuf}`
        )
      );
    }, timeoutMs);

    const onData = (chunk: Buffer): void => {
      stderrBuf += chunk.toString('utf8');
      const match = /DevTools listening on (ws:\/\/[^\s]+)/.exec(stderrBuf);
      if (match) {
        clearTimeout(timer);
        proc.stderr?.off('data', onData);
        resolve(match[1]);
      }
    };

    proc.stderr?.on('data', onData);
    proc.once('exit', (code) => {
      clearTimeout(timer);
      reject(
        new Error(
          `Chromium exited prematurely with code ${String(code)}. Output:\n${stderrBuf}`
        )
      );
    });
  });
}

async function stopBrowserProcess(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.signalCode !== null) {
    return;
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      if (process.platform === 'win32' && proc.pid !== undefined) {
        spawnSync('taskkill', ['/T', '/F', '/PID', String(proc.pid)], {
          stdio: 'ignore',
        });
      } else {
        proc.kill('SIGKILL');
      }
      resolve();
    }, 3_000);

    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export async function launchBrowser(
  options: LaunchOptions = {}
): Promise<BrowserDriver> {
  const executablePath = discoverBrowserBinary(options.executablePath);
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'arthadvisor-e2e-cdp-'));
  const headless = options.headless ?? true;
  const args = [
    ...(headless ? ['--headless=new'] : []),
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--remote-debugging-port=0',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];

  const proc = spawn(executablePath, args, {
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  let cdp: CdpConnection;
  try {
    const wsUrl = await waitForDevToolsWsUrl(proc, options.timeoutMs ?? 20_000);
    cdp = await CdpConnection.connect(wsUrl, options.timeoutMs ?? 15_000);
  } catch (err) {
    if (process.platform === 'win32' && proc.pid !== undefined) {
      spawnSync('taskkill', ['/T', '/F', '/PID', String(proc.pid)], {
        stdio: 'ignore',
      });
    } else {
      proc.kill('SIGKILL');
    }
    fs.rmSync(userDataDir, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 100,
    });
    throw err;
  }

  const openPages = new Set<BrowserPage>();
  let driverClosed = false;

  return {
    executablePath,
    async newPage(): Promise<BrowserPage> {
      const targetRes = await cdp.send('Target.createTarget', {
        url: 'about:blank',
      });
      const targetId =
        typeof targetRes.targetId === 'string' ? targetRes.targetId : '';
      if (!targetId) {
        throw new Error('Target.createTarget did not return a targetId');
      }
      const attachRes = await cdp.send('Target.attachToTarget', {
        targetId,
        flatten: true,
      });
      const sessionId =
        typeof attachRes.sessionId === 'string' ? attachRes.sessionId : '';
      if (!sessionId) {
        throw new Error('Target.attachToTarget did not return a sessionId');
      }

      const page = new CdpPageImpl(cdp, targetId, sessionId, () => {
        openPages.delete(page);
      });
      openPages.add(page);
      await page.init();
      return page;
    },

    async close(): Promise<void> {
      if (driverClosed) {
        return;
      }
      driverClosed = true;
      for (const page of [...openPages]) {
        await page.close();
      }
      try {
        await cdp.send('Browser.close', {}, undefined, 3_000);
      } catch {
        // Ignore if browser already closing
      }
      cdp.close();
      await stopBrowserProcess(proc);
      fs.rmSync(userDataDir, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 100,
      });
    },
  };
}
