import type { ParsedCasResult } from '@/types/portfolio';
import { parseCasTextLines } from './casLineParser';
import { parseCasLinesOffMainThread } from './casParserWorkerClient';

export { parseCasTextLines };

/**
 * Progress event emitted during local browser CAS PDF parsing.
 */
export interface CasParseProgress {
  stage: 'opening' | 'extracting' | 'analyzing' | 'done';
  currentPage: number;
  totalPages: number;
  pct: number;
  message: string;
}

/**
 * 100% browser-local CAS PDF parser using pdfjs-dist + off-thread line parser.
 * Never transmits bytes or passwords over the network.
 */
export async function parseCasPdf(
  pdfBytes: Uint8Array,
  password: string,
  onProgress?: (progress: CasParseProgress) => void,
): Promise<ParsedCasResult> {
  onProgress?.({
    stage: 'opening',
    currentPage: 0,
    totalPages: 0,
    pct: 5,
    message: 'Decrypting CAS PDF locally…',
  });

  const pdfjsLib = await import('pdfjs-dist');
  pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';

  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(pdfBytes),
    password: password || undefined,
  });

  let pdfDoc: Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>;
  try {
    pdfDoc = await loadingTask.promise;
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    const msg = err instanceof Error ? err.message : String(err);
    if (code === 1 || msg.toLowerCase().includes('no password')) {
      throw new Error('This CAS PDF is password-protected. Enter your CAS password (usually PAN + DOB).');
    }
    if (code === 2 || msg.toLowerCase().includes('password')) {
      throw new Error('Incorrect CAS PDF password. Please verify and try again.');
    }
    throw new Error(`Failed to open CAS PDF: ${msg}`);
  }

  try {
    const allLines: string[] = [];
    const totalPages = pdfDoc.numPages;

    for (let p = 1; p <= totalPages; p++) {
      onProgress?.({
        stage: 'extracting',
        currentPage: p,
        totalPages,
        pct: Math.min(85, Math.round(10 + (p / Math.max(1, totalPages)) * 75)),
        message: `Parsing page ${p} of ${totalPages}…`,
      });

      const page = await pdfDoc.getPage(p);
      const content = await page.getTextContent();

      const byY = new Map<number, Array<{ x: number; text: string }>>();
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const str = item.str.trim();
        if (!str) continue;
        const transform = item.transform as number[];
        const y = Math.round(transform[5] / 2) * 2;
        const x = transform[4];
        if (!byY.has(y)) byY.set(y, []);
        byY.get(y)!.push({ x, text: str });
      }

      const sortedYs = Array.from(byY.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const items = byY.get(y)!.sort((a, b) => a.x - b.x);
        allLines.push(items.map((i) => i.text).join(' '));
      }

      // Yield a paint turn so the progress bar updates smoothly on large statements
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    onProgress?.({
      stage: 'analyzing',
      currentPage: totalPages,
      totalPages,
      pct: 92,
      message: 'Computing FIFO cost basis & scheme XIRR in Web Worker…',
    });

    const parsed = await parseCasLinesOffMainThread(allLines);

    onProgress?.({
      stage: 'done',
      currentPage: totalPages,
      totalPages,
      pct: 100,
      message: `Parsed ${parsed.holdings.length} active holding(s).`,
    });

    return parsed;
  } finally {
    await pdfDoc.destroy();
  }
}
