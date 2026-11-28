import { parseCasTextLines } from './casLineParser';

self.onmessage = (event: MessageEvent<{ lines: string[] }>) => {
  try {
    const lines = Array.isArray(event.data?.lines) ? event.data.lines : [];
    const result = parseCasTextLines(lines);
    self.postMessage({ ok: true, result });
  } catch (err) {
    self.postMessage({
      ok: false,
      error: err instanceof Error ? err.message : 'Worker failed to parse CAS lines',
    });
  }
};
