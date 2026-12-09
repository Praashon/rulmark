import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const scriptDir = dirname(fileURLToPath(import.meta.url));
const apiRoot = resolve(scriptDir, '..');
const outfile = resolve(apiRoot, 'dist/vercel.mjs');

mkdirSync(dirname(outfile), { recursive: true });

await build({
  entryPoints: [resolve(apiRoot, 'src/vercel.ts')],
  outfile,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['@libsql/client'],
  banner: {
    js: "import { createRequire as __rulmarkCreateRequire } from 'node:module'; const require = __rulmarkCreateRequire(import.meta.url);",
  },
});
