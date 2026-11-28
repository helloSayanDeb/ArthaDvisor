import fs from 'node:fs';
import path from 'node:path';

export interface BrowserPageLike {
  evaluate<T>(fnOrExpr: string | (() => T | Promise<T>)): Promise<T>;
  setMedia(type: 'print' | 'screen' | ''): Promise<void>;
  setReducedMotion(enabled: boolean): Promise<void>;
}

function isBrowserPageLike(target: unknown): target is BrowserPageLike {
  return (
    typeof target === 'object' &&
    target !== null &&
    typeof (target as BrowserPageLike).evaluate === 'function' &&
    typeof (target as BrowserPageLike).setMedia === 'function' &&
    typeof (target as BrowserPageLike).setReducedMotion === 'function'
  );
}

export async function assertNoHorizontalOverflow(page: BrowserPageLike): Promise<void> {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (dims.scrollWidth > dims.innerWidth) {
    throw new Error(
      `Horizontal overflow detected: scrollWidth=${dims.scrollWidth} > innerWidth=${dims.innerWidth}`
    );
  }
}

export async function assertTouchTargetsMin44px(
  page: BrowserPageLike,
  selector = 'button, a.artha-btn, a.artha-btn-outline, input.artha-input, select.artha-input, .artha-btn, .artha-btn-outline, .artha-chip, .artha-circ, [role="button"]'
): Promise<void> {
  const violations = await page.evaluate(
    `(() => {
      const nodes = Array.from(document.querySelectorAll(${JSON.stringify(selector)}));
      const bad = [];
      for (const el of nodes) {
        if (!(el instanceof HTMLElement)) continue;
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden') continue;
        const rect = el.getBoundingClientRect();
        if (rect.width <= 0 && rect.height <= 0) continue;
        if (rect.height < 44) {
          bad.push({
            tag: el.tagName.toLowerCase(),
            id: el.id || '',
            className: el.className || '',
            height: Math.round(rect.height * 100) / 100,
          });
        }
      }
      return bad;
    })()`
  );

  const list = Array.isArray(violations)
    ? (violations as Array<{ tag: string; id: string; className: string; height: number }>)
    : [];
  if (list.length > 0) {
    const summary = list
      .map((v) => `${v.tag}${v.id ? `#${v.id}` : ''}.${String(v.className)} (${v.height}px)`)
      .join(', ');
    throw new Error(`Touch targets below 44px minimum height: ${summary}`);
  }
}

const SKIP_DIRS = new Set(['node_modules', '.next', '.git', '.agents', 'coverage']);

function walkFiles(dir: string, out: string[]): void {
  if (!fs.existsSync(dir)) {
    return;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
}

export async function assertZeroBrandLeak(
  target: string | BrowserPageLike
): Promise<void> {
  if (isBrowserPageLike(target)) {
    const html = await target.evaluate(() => document.documentElement.outerHTML);
    if (/instalanding/i.test(html)) {
      throw new Error('Brand leak detected in rendered DOM: found "InstaLanding"');
    }
    return;
  }

  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    const rootsToScan = ['src', 'public', 'scripts'];
    const files: string[] = [];
    for (const sub of rootsToScan) {
      walkFiles(path.join(target, sub), files);
    }
    for (const single of ['package.json', 'README.md']) {
      const p = path.join(target, single);
      if (fs.existsSync(p)) {
        files.push(p);
      }
    }
    const matches: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(file, 'utf8');
      if (/instalanding/i.test(text)) {
        matches.push(path.relative(target, file));
      }
    }
    if (matches.length > 0) {
      throw new Error(`Brand leak "InstaLanding" found in files: ${matches.join(', ')}`);
    }
    return;
  }

  if (/instalanding/i.test(target)) {
    throw new Error('Brand leak detected in string payload: found "InstaLanding"');
  }
}

export async function assertNoLucideIcons(
  target: string | BrowserPageLike
): Promise<void> {
  if (isBrowserPageLike(target)) {
    const count = await target.evaluate(
      () => document.querySelectorAll('svg.lucide, [class*="lucide-"]').length
    );
    if (count > 0) {
      throw new Error(`Found ${count} Lucide SVG icon element(s) in DOM`);
    }
    return;
  }

  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    const pkgPath = path.join(target, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkgText = fs.readFileSync(pkgPath, 'utf8');
      if (/lucide-react/i.test(pkgText)) {
        throw new Error('lucide-react dependency still present in package.json');
      }
    }
    const files: string[] = [];
    walkFiles(path.join(target, 'src'), files);
    const bad: string[] = [];
    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]lucide-react['"]/.test(content) || /\blucide-/.test(content)) {
        bad.push(path.relative(target, file));
      }
    }
    if (bad.length > 0) {
      throw new Error(`Lucide icon references found in source files: ${bad.join(', ')}`);
    }
    return;
  }

  if (/lucide-react|class=["'][^"']*lucide/i.test(target)) {
    throw new Error('Lucide icon reference detected in string payload');
  }
}

export async function assertPrintHidesNoPrint(page: BrowserPageLike): Promise<void> {
  await page.setMedia('print');
  try {
    const check = await page.evaluate(() => {
      const bodyBg = getComputedStyle(document.body).backgroundColor;
      const noPrintNodes = Array.from(document.querySelectorAll('.artha-no-print'));
      const visibleNoPrint = noPrintNodes.filter(
        (el) => getComputedStyle(el).display !== 'none'
      ).length;
      return {
        bodyBg,
        noPrintCount: noPrintNodes.length,
        visibleNoPrint,
      };
    });

    if (check.noPrintCount === 0) {
      throw new Error('Expected at least one .artha-no-print element on page');
    }
    if (check.visibleNoPrint > 0) {
      throw new Error(
        `Found ${check.visibleNoPrint} .artha-no-print element(s) still visible under @media print`
      );
    }
    if (check.bodyBg !== 'rgb(255, 255, 255)') {
      throw new Error(
        `Expected white body background rgb(255, 255, 255) under @media print, got "${check.bodyBg}"`
      );
    }
  } finally {
    await page.setMedia('');
  }
}

function parseCssDurationMs(raw: string): number {
  const first = raw.split(',')[0]?.trim() ?? '0s';
  if (first.endsWith('ms')) {
    return Number.parseFloat(first.slice(0, -2)) || 0;
  }
  if (first.endsWith('s')) {
    return (Number.parseFloat(first.slice(0, -1)) || 0) * 1000;
  }
  return Number.parseFloat(first) || 0;
}

export async function assertReducedMotionApplied(
  page: BrowserPageLike
): Promise<void> {
  await page.setReducedMotion(true);
  try {
    const res = await page.evaluate(() => {
      const matches = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const strokes = Array.from(document.querySelectorAll('.artha-st')).map((el) => {
        const st = getComputedStyle(el);
        return {
          animationName: st.animationName,
          strokeDashoffset: st.strokeDashoffset,
          animationDuration: st.animationDuration,
        };
      });
      const sampleEl = document.querySelector('.artha-btn') ?? document.body;
      const transitionDuration = getComputedStyle(sampleEl).transitionDuration;
      return { matches, strokes, transitionDuration };
    });

    if (!res.matches) {
      throw new Error('matchMedia("(prefers-reduced-motion: reduce)").matches is false');
    }
    for (const stroke of res.strokes) {
      if (stroke.animationName !== 'none') {
        throw new Error(
          `Expected .artha-st animationName="none" under reduced motion, got "${stroke.animationName}"`
        );
      }
      if (stroke.strokeDashoffset !== '0px' && stroke.strokeDashoffset !== '0') {
        throw new Error(
          `Expected .artha-st strokeDashoffset="0px" under reduced motion, got "${stroke.strokeDashoffset}"`
        );
      }
    }
    const transMs = parseCssDurationMs(res.transitionDuration);
    if (transMs > 0.05) {
      throw new Error(
        `Expected collapsed transitionDuration (<= 0.05ms) under reduced motion, got "${res.transitionDuration}"`
      );
    }
  } finally {
    await page.setReducedMotion(false);
  }
}

export function assertValidCsv(
  csvText: string,
  expectedHeaders?: string[]
): string[][] {
  const normalized = csvText.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (currentField.length !== 0) {
        throw new Error('Malformed RFC-4180 CSV: unexpected quote inside unquoted field');
      }
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (normalized[i + 1] === '\n') {
        i++;
      }
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new Error('Malformed RFC-4180 CSV: unclosed quoted field');
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  const nonEmptyRows = rows.filter((r) => !(r.length === 1 && r[0] === ''));
  if (nonEmptyRows.length < 2) {
    throw new Error(`Expected CSV with header + at least 1 data row, got ${nonEmptyRows.length} row(s)`);
  }

  const expectedCols = nonEmptyRows[0].length;
  for (let idx = 1; idx < nonEmptyRows.length; idx++) {
    if (nonEmptyRows[idx].length !== expectedCols) {
      throw new Error(
        `CSV row ${idx + 1} has ${nonEmptyRows[idx].length} column(s), expected ${expectedCols}`
      );
    }
  }

  if (expectedHeaders) {
    if (expectedHeaders.length !== expectedCols) {
      throw new Error(
        `CSV header count ${expectedCols} does not match expected ${expectedHeaders.length}`
      );
    }
    for (let c = 0; c < expectedHeaders.length; c++) {
      if (nonEmptyRows[0][c] !== expectedHeaders[c]) {
        throw new Error(
          `CSV header column ${c} is "${nonEmptyRows[0][c]}", expected "${expectedHeaders[c]}"`
        );
      }
    }
  }

  return nonEmptyRows;
}
