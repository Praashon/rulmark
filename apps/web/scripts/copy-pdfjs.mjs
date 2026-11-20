import { copyFileSync, cpSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webRoot = resolve(__dirname, '..');
const targetDir = resolve(webRoot, 'public/pdfjs');
mkdirSync(targetDir, { recursive: true });

const candidateRoots = [
  resolve(webRoot, 'node_modules/pdfjs-dist'),
  resolve(webRoot, '../../node_modules/pdfjs-dist'),
];

const pdfjsRoot = candidateRoots.find((candidate) => existsSync(candidate));
if (pdfjsRoot) {
  const sourceWorker = resolve(pdfjsRoot, 'build/pdf.worker.min.mjs');
  if (existsSync(sourceWorker)) {
    copyFileSync(sourceWorker, resolve(targetDir, 'pdf.worker.min.mjs'));
  }

  const cmapsSrc = resolve(pdfjsRoot, 'cmaps');
  if (existsSync(cmapsSrc)) {
    cpSync(cmapsSrc, resolve(targetDir, 'cmaps'), { recursive: true, force: true });
  }

  const fontsSrc = resolve(pdfjsRoot, 'standard_fonts');
  if (existsSync(fontsSrc)) {
    cpSync(fontsSrc, resolve(targetDir, 'standard_fonts'), { recursive: true, force: true });
  }
}
