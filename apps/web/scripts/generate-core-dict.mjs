import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dictDir = resolve(__dirname, 'dict');
const outDir = resolve(__dirname, '../public/data');
const outPath = resolve(outDir, 'core-dict.json');

const EM_DASH_REGEX = /\u2014/;
const EMOJI_REGEX = /\p{Extended_Pictographic}/u;

function assertCleanText(value, context) {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`Empty or invalid string at ${context}`);
  }
  if (EM_DASH_REGEX.test(value)) {
    throw new Error(`Em-dash found at ${context}: ${value}`);
  }
  if (EMOJI_REGEX.test(value)) {
    throw new Error(`Emoji found at ${context}: ${value}`);
  }
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const files = readdirSync(dictDir)
    .filter((name) => name.endsWith('.mjs'))
    .sort();

  const dict = new Map();
  let duplicates = 0;

  for (const file of files) {
    const mod = await import(pathToFileURL(resolve(dictDir, file)).href);
    for (const row of mod.ENTRIES) {
      const [rawTerm, oneWord, partOfSpeech, concise, comprehensive, synonyms, example] = row;
      const key = rawTerm.trim().toLowerCase();

      assertCleanText(key, `${file}:term`);
      assertCleanText(oneWord, `${file}:${key}:w`);
      assertCleanText(partOfSpeech, `${file}:${key}:p`);
      assertCleanText(concise, `${file}:${key}:c`);
      assertCleanText(comprehensive, `${file}:${key}:f`);
      assertCleanText(example, `${file}:${key}:e`);

      if (!Array.isArray(synonyms) || synonyms.length === 0) {
        throw new Error(`Missing synonyms at ${file}:${key}`);
      }
      for (const syn of synonyms) {
        assertCleanText(syn, `${file}:${key}:s`);
      }

      if (dict.has(key)) {
        duplicates += 1;
        continue;
      }

      dict.set(key, {
        w: oneWord.trim(),
        p: partOfSpeech.trim(),
        c: concise.trim(),
        f: comprehensive.trim(),
        s: synonyms.map((s) => s.trim()),
        e: example.trim(),
      });
    }
  }

  const sorted = Object.fromEntries(
    Array.from(dict.entries()).sort(([a], [b]) => a.localeCompare(b)),
  );

  writeFileSync(outPath, JSON.stringify(sorted) + '\n', 'utf8');
  console.log(
    `Generated core-dict.json with ${dict.size} entries (${duplicates} duplicates skipped)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
