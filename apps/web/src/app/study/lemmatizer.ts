const IRREGULAR_LEMMAS: Record<string, string> = {
  am: 'be',
  are: 'be',
  is: 'be',
  was: 'be',
  were: 'be',
  been: 'be',
  being: 'be',
  has: 'have',
  had: 'have',
  having: 'have',
  does: 'do',
  did: 'do',
  done: 'do',
  doing: 'do',
  went: 'go',
  gone: 'go',
  going: 'go',
  ran: 'run',
  running: 'run',
  began: 'begin',
  begun: 'begin',
  wrote: 'write',
  written: 'write',
  writing: 'write',
  spoke: 'speak',
  spoken: 'speak',
  took: 'take',
  taken: 'take',
  gave: 'give',
  given: 'give',
  saw: 'see',
  seen: 'see',
  knew: 'know',
  known: 'know',
  thought: 'think',
  brought: 'bring',
  caught: 'catch',
  taught: 'teach',
  found: 'find',
  built: 'build',
  sent: 'send',
  spent: 'spend',
  held: 'hold',
  kept: 'keep',
  led: 'lead',
  made: 'make',
  meant: 'mean',
  said: 'say',
  told: 'tell',
  understood: 'understand',
  better: 'good',
  best: 'good',
  worse: 'bad',
  worst: 'bad',
  children: 'child',
  people: 'person',
  men: 'man',
  women: 'woman',
  mice: 'mouse',
  geese: 'goose',
  teeth: 'tooth',
  feet: 'foot',
  indices: 'index',
  matrices: 'matrix',
  vertices: 'vertex',
  apices: 'apex',
  analyses: 'analysis',
  axes: 'axis',
  bases: 'basis',
  crises: 'crisis',
  diagnoses: 'diagnosis',
  hypotheses: 'hypothesis',
  parentheses: 'parenthesis',
  syntheses: 'synthesis',
  theses: 'thesis',
  criteria: 'criterion',
  phenomena: 'phenomenon',
  data: 'datum',
  media: 'medium',
  stimuli: 'stimulus',
  foci: 'focus',
  radii: 'radius',
  nuclei: 'nucleus',
  syllabi: 'syllabus',
  cacti: 'cactus',
  alumni: 'alumnus',
};

function hasDoubleConsonant(stem: string): boolean {
  if (stem.length < 2) {
    return false;
  }
  const last = stem[stem.length - 1] ?? '';
  const prev = stem[stem.length - 2] ?? '';
  return last === prev && /[bcdfgklmnprstvz]/.test(last);
}

export function normalizeLookupTerm(raw: string): string {
  return raw
    .trim()
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .toLowerCase();
}

export function lemmatize(word: string): string[] {
  const clean = normalizeLookupTerm(word);
  if (!clean) {
    return [];
  }

  const candidates = new Set<string>();
  const add = (value: string) => {
    const trimmed = value.trim();
    if (trimmed.length >= 2) {
      candidates.add(trimmed);
    }
  };

  candidates.add(clean);

  const irregular = IRREGULAR_LEMMAS[clean];
  if (irregular) {
    add(irregular);
  }

  if (clean.endsWith('ies') && clean.length > 4) {
    add(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('ves') && clean.length > 4) {
    add(`${clean.slice(0, -3)}f`);
    add(`${clean.slice(0, -3)}fe`);
  }
  if (clean.endsWith('es') && clean.length > 3) {
    add(clean.slice(0, -2));
    add(clean.slice(0, -1));
  }
  if (clean.endsWith('s') && !clean.endsWith('ss') && clean.length > 3) {
    add(clean.slice(0, -1));
  }

  if (clean.endsWith('ied') && clean.length > 4) {
    add(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('ed') && clean.length > 4) {
    const stem = clean.slice(0, -2);
    add(stem);
    add(`${stem}e`);
    if (hasDoubleConsonant(stem)) {
      add(stem.slice(0, -1));
    }
  }

  if (clean.endsWith('ing') && clean.length > 5) {
    const stem = clean.slice(0, -3);
    add(stem);
    add(`${stem}e`);
    if (hasDoubleConsonant(stem)) {
      add(stem.slice(0, -1));
    }
  }

  if (clean.endsWith('ier') && clean.length > 4) {
    add(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('iest') && clean.length > 5) {
    add(`${clean.slice(0, -4)}y`);
  }
  if (clean.endsWith('er') && clean.length > 4) {
    const stem = clean.slice(0, -2);
    add(stem);
    add(`${stem}e`);
    if (hasDoubleConsonant(stem)) {
      add(stem.slice(0, -1));
    }
  }
  if (clean.endsWith('est') && clean.length > 5) {
    const stem = clean.slice(0, -3);
    add(stem);
    add(`${stem}e`);
    if (hasDoubleConsonant(stem)) {
      add(stem.slice(0, -1));
    }
  }

  if (clean.endsWith('ily') && clean.length > 4) {
    add(`${clean.slice(0, -3)}y`);
  }
  if (clean.endsWith('ly') && clean.length > 4) {
    add(clean.slice(0, -2));
    add(`${clean.slice(0, -2)}le`);
  }

  return Array.from(candidates);
}
