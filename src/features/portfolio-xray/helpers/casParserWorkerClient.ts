import type { ParsedCasResult } from '@/types/portfolio';
import { parseCasTextLines } from './casLineParser';

export async function parseCasLinesOffMainThread(lines: string[]): Promise<ParsedCasResult> {
  if (typeof Worker === 'undefined') {
    return parseCasTextLines(lines);
  }

  return new Promise<ParsedCasResult>((resolve, reject) => {
    let settled = false;
    let worker: Worker | null = null;

    const fallback = () => {
      if (settled) return;
      settled = true;
      worker?.terminate();
      try {
        resolve(parseCasTextLines(lines));
      } catch (err) {
        reject(err);
      }
    };

    try {
      worker = new Worker(new URL('./casLineParser.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      fallback();
      return;
    }

    const timeout = setTimeout(fallback, 15_000);

    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: ParsedCasResult; error?: string }>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      worker?.terminate();
      if (e.data?.ok && e.data.result) {
        resolve(e.data.result);
      } else {
        resolve(parseCasTextLines(lines));
      }
    };

    worker.onerror = () => {
      clearTimeout(timeout);
      fallback();
    };

    worker.postMessage({ lines });
  });
}
