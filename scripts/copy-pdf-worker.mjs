import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';

const sourceCandidates = [
  path.resolve('node_modules/pdfjs-dist/build/pdf.worker.min.mjs'),
  path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs'),
];

const targetDir = path.resolve('public');
const targetFile = path.join(targetDir, 'pdf.worker.min.mjs');

const found = sourceCandidates.find((candidate) => existsSync(candidate));
if (found) {
  if (!existsSync(targetDir)) {
    mkdirSync(targetDir, { recursive: true });
  }
  copyFileSync(found, targetFile);
  console.log(`[copy-pdf-worker] Copied ${path.basename(found)} to public/`);
} else {
  console.log('[copy-pdf-worker] pdfjs-dist not yet installed; skipping worker copy.');
}
