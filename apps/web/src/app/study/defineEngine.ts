import type { DefineDepth } from '@rulmark/shared';
import { db, type DictionaryCacheEntry } from '../storage/db.js';
import { lemmatize, normalizeLookupTerm } from './lemmatizer.js';

export interface CoreDictEntry {
  w: string;
  p: string;
  c: string;
  f: string;
  s: string[];
  e: string;
}

export interface DefineResult {
  term: string;
  lemma: string;
  oneWord: string;
  concise: string;
  comprehensive: string;
  partOfSpeech: string | null;
  phonetic: string | null;
  synonyms: string[];
  example: string | null;
  source: 'core' | 'dictionaryapi' | 'wikipedia';
  latencyMs: number;
}

export interface DefineLookupOptions {
  onlineFallback?: boolean;
  coreDictUrl?: string;
  fetchImpl?: typeof fetch;
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

export function formatMeaningForDepth(
  result: DefineResult,
  depth: DefineDepth,
): string {
  switch (depth) {
    case 'one_word':
      return result.oneWord;
    case 'comprehensive':
      return result.comprehensive;
    case 'concise':
    default:
      return result.concise;
  }
}

function fromCoreEntry(
  displayTerm: string,
  lemma: string,
  entry: CoreDictEntry,
  startedAt: number,
): DefineResult {
  return {
    term: displayTerm,
    lemma,
    oneWord: entry.w,
    concise: entry.c,
    comprehensive: entry.f,
    partOfSpeech: entry.p || null,
    phonetic: null,
    synonyms: Array.isArray(entry.s) ? entry.s : [],
    example: entry.e || null,
    source: 'core',
    latencyMs: Math.max(0, nowMs() - startedAt),
  };
}

const ONE_WORD_STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'one',
  'who',
  'whom',
  'whose',
  'which',
  'that',
  'this',
  'these',
  'those',
  'of',
  'in',
  'on',
  'at',
  'to',
  'for',
  'with',
  'by',
  'from',
  'as',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'have',
  'has',
  'had',
  'or',
  'and',
  'but',
  'not',
  'into',
  'over',
  'under',
  'about',
  'someone',
  'something',
  'person',
  'people',
  'thing',
  'things',
  'anything',
  'act',
  'state',
  'way',
  'manner',
  'form',
  'type',
  'kind',
  'used',
  'especially',
  'usually',
  'often',
  'very',
  'more',
  'most',
  'some',
  'any',
  'other',
  'others',
  'such',
  'their',
  'his',
  'her',
  'its',
  'our',
  'your',
  'given',
  'provided',
  'made',
  'having',
  'within',
  'through',
  'between',
  'during',
  'without',
]);

const STALE_BAD_ONE_WORDS = new Set([
  'the',
  'one',
  'who',
  'person',
  'someone',
  'something',
  'act',
  'state',
  'term',
]);

const DEFINITION_LEAD_INS = [
  'a person who ',
  'one who ',
  'someone who ',
  'something that ',
  'the act of ',
  'the process of ',
  'the state of ',
  'the quality of ',
  'the condition of ',
  'a type of ',
  'a kind of ',
  'a group of ',
  'characterized by ',
  'of or relating to ',
  'relating to ',
  'to make ',
  'to cause ',
  'to become ',
];

const AGENT_VERB_TO_NOUN: Record<string, string> = {
  robs: 'robber',
  steals: 'thief',
  writes: 'writer',
  teaches: 'teacher',
  leads: 'leader',
  reads: 'reader',
  builds: 'builder',
  helps: 'helper',
  plays: 'player',
  works: 'worker',
  fights: 'fighter',
  runs: 'runner',
  hunts: 'hunter',
  kills: 'killer',
  rules: 'ruler',
  owns: 'owner',
  buys: 'buyer',
  sells: 'seller',
  creates: 'creator',
  governs: 'governor',
  protects: 'protector',
  invents: 'inventor',
  deceives: 'deceiver',
  betrays: 'traitor',
  travels: 'traveler',
  studies: 'scholar',
  speaks: 'speaker',
  sings: 'singer',
  paints: 'painter',
  drives: 'driver',
};

export function extractBestOneWord(
  term: string,
  definition: string,
  synonyms: string[] = [],
): string {
  const termLower = term.trim().toLowerCase();
  const normalizedTerm = normalizeLookupTerm(term);

  for (const syn of synonyms) {
    const candidate = syn.trim().toLowerCase();
    if (
      candidate.length >= 3 &&
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate) &&
      candidate !== termLower &&
      candidate !== normalizedTerm &&
      !ONE_WORD_STOPWORDS.has(candidate)
    ) {
      return candidate;
    }
  }

  const trimmedDef = definition.trim();
  const agentMatch = trimmedDef.match(
    /^(?:a\s+person|someone|one)\s+who\s+([a-z]{3,})\b/i,
  );
  if (agentMatch?.[1]) {
    const mapped = AGENT_VERB_TO_NOUN[agentMatch[1].toLowerCase()];
    if (
      mapped &&
      mapped !== termLower &&
      mapped !== normalizedTerm &&
      !ONE_WORD_STOPWORDS.has(mapped)
    ) {
      return mapped;
    }
  }

  let body = trimmedDef.toLowerCase();
  let stripped = true;
  while (stripped) {
    stripped = false;
    for (const prefix of DEFINITION_LEAD_INS) {
      if (body.startsWith(prefix)) {
        body = body.slice(prefix.length).trimStart();
        stripped = true;
        break;
      }
    }
  }

  const tokens = body
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3);

  for (const word of tokens) {
    if (
      word !== termLower &&
      word !== normalizedTerm &&
      !ONE_WORD_STOPWORDS.has(word)
    ) {
      return word;
    }
  }

  return 'concept';
}

function fromCacheEntry(
  displayTerm: string,
  entry: DictionaryCacheEntry,
  startedAt: number,
): DefineResult {
  const rawOneWord = (entry.oneWord ?? '').trim().toLowerCase();
  const needsRepair =
    !rawOneWord ||
    STALE_BAD_ONE_WORDS.has(rawOneWord) ||
    ONE_WORD_STOPWORDS.has(rawOneWord);
  const oneWord = needsRepair
    ? extractBestOneWord(displayTerm, entry.concise, entry.synonyms)
    : entry.oneWord;

  return {
    term: displayTerm,
    lemma: entry.lemma,
    oneWord,
    concise: entry.concise,
    comprehensive: entry.comprehensive,
    partOfSpeech: entry.partOfSpeech,
    phonetic: entry.phonetic,
    synonyms: entry.synonyms,
    example: entry.example,
    source: entry.source,
    latencyMs: Math.max(0, nowMs() - startedAt),
  };
}

interface FreeDictionaryMeaning {
  partOfSpeech?: string;
  synonyms?: string[];
  definitions?: Array<{
    definition?: string;
    example?: string;
    synonyms?: string[];
  }>;
}

interface FreeDictionaryEntry {
  word?: string;
  phonetic?: string;
  phonetics?: Array<{ text?: string }>;
  meanings?: FreeDictionaryMeaning[];
}

interface WikipediaSummaryResponse {
  title?: string;
  description?: string;
  extract?: string;
}

export class DefineEngine {
  private readonly tier0Cache = new Map<string, DefineResult>();
  private readonly coreDict = new Map<string, CoreDictEntry>();
  private coreLoaded = false;
  private coreLoadPromise: Promise<void> | null = null;

  get coreDictionarySize(): number {
    return this.coreDict.size;
  }

  seedCoreDictionary(entries: Record<string, CoreDictEntry>): void {
    this.coreDict.clear();
    for (const [key, value] of Object.entries(entries)) {
      this.coreDict.set(key.trim().toLowerCase(), value);
    }
    this.coreLoaded = true;
  }

  async ensureCoreLoaded(
    coreDictUrl = '/data/core-dict.json',
    fetchImpl?: typeof fetch,
  ): Promise<void> {
    if (this.coreLoaded) {
      return;
    }
    if (this.coreLoadPromise) {
      return this.coreLoadPromise;
    }

    const doFetch = fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) {
      return;
    }

    this.coreLoadPromise = (async () => {
      try {
        const res = await doFetch(coreDictUrl);
        if (!res.ok) {
          return;
        }
        const json = (await res.json()) as Record<string, CoreDictEntry>;
        for (const [key, entry] of Object.entries(json)) {
          this.coreDict.set(key.trim().toLowerCase(), entry);
        }
        this.coreLoaded = true;
      } catch {
      }
    })();

    try {
      await this.coreLoadPromise;
    } finally {
      this.coreLoadPromise = null;
    }
  }

  private async readDexieCache(key: string): Promise<DictionaryCacheEntry | null> {
    try {
      return (await db.dictionary_cache.get(key)) ?? null;
    } catch {
      return null;
    }
  }

  private async writeDexieCache(key: string, result: DefineResult): Promise<void> {
    try {
      await db.dictionary_cache.put({
        term: key,
        lemma: result.lemma,
        oneWord: result.oneWord,
        concise: result.concise,
        comprehensive: result.comprehensive,
        partOfSpeech: result.partOfSpeech,
        phonetic: result.phonetic,
        synonyms: result.synonyms,
        example: result.example,
        source: result.source,
        updatedAt: new Date().toISOString(),
      });
    } catch {
    }
  }

  private lookupTier0Memory(rawTerm: string, candidates: string[]): DefineResult | null {
    const direct = this.tier0Cache.get(rawTerm);
    if (direct) {
      return direct;
    }
    for (const candidate of candidates) {
      const hit = this.tier0Cache.get(candidate);
      if (hit) {
        return hit;
      }
    }
    return null;
  }

  private lookupTier1Core(
    displayTerm: string,
    rawTerm: string,
    candidates: string[],
    startedAt: number,
  ): DefineResult | null {
    const direct = this.coreDict.get(rawTerm);
    if (direct) {
      return fromCoreEntry(displayTerm, rawTerm, direct, startedAt);
    }
    for (const candidate of candidates) {
      const hit = this.coreDict.get(candidate);
      if (hit) {
        return fromCoreEntry(displayTerm, candidate, hit, startedAt);
      }
    }
    return null;
  }

  async lookup(
    rawInput: string,
    options: DefineLookupOptions = {},
  ): Promise<DefineResult | null> {
    const startedAt = nowMs();
    const displayTerm = rawInput.trim();
    if (!displayTerm) {
      return null;
    }

    const normalizedRaw = normalizeLookupTerm(displayTerm);
    const isMultiWord = /\s+/.test(displayTerm);
    const candidates = isMultiWord
      ? [displayTerm.toLowerCase()]
      : lemmatize(displayTerm);

    const primaryKey = isMultiWord ? displayTerm.toLowerCase() : (normalizedRaw || displayTerm.toLowerCase());

    const memHit = this.lookupTier0Memory(primaryKey, candidates);
    if (memHit) {
      return {
        ...memHit,
        term: displayTerm,
        latencyMs: Math.max(0, nowMs() - startedAt),
      };
    }

    const dbKeys = Array.from(new Set([primaryKey, ...candidates]));
    for (const key of dbKeys) {
      const cachedRow = await this.readDexieCache(key);
      if (cachedRow) {
        const result = fromCacheEntry(displayTerm, cachedRow, startedAt);
        this.tier0Cache.set(key, result);
        return result;
      }
    }

    await this.ensureCoreLoaded(options.coreDictUrl, options.fetchImpl);
    const coreHit = this.lookupTier1Core(displayTerm, primaryKey, candidates, startedAt);
    if (coreHit) {
      this.tier0Cache.set(coreHit.lemma, coreHit);
      this.tier0Cache.set(primaryKey, coreHit);
      return coreHit;
    }

    if (!options.onlineFallback) {
      return null;
    }

    const doFetch =
      options.fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!doFetch) {
      return null;
    }

    let onlineResult = isMultiWord
      ? await this.fetchWikipediaSummary(displayTerm, doFetch, startedAt)
      : await this.fetchFreeDictionary(displayTerm, candidates, doFetch, startedAt);

    if (!onlineResult && !isMultiWord) {
      onlineResult = await this.fetchWikipediaSummary(displayTerm, doFetch, startedAt);
    }

    if (!onlineResult) {
      return null;
    }

    this.tier0Cache.set(primaryKey, onlineResult);
    this.tier0Cache.set(onlineResult.lemma, onlineResult);
    await this.writeDexieCache(onlineResult.lemma, onlineResult);
    return onlineResult;
  }

  private async fetchFreeDictionary(
    displayTerm: string,
    candidates: string[],
    doFetch: typeof fetch,
    startedAt: number,
  ): Promise<DefineResult | null> {
    for (const candidate of candidates) {
      try {
        const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(candidate)}`;
        const response = await doFetch(url);
        if (!response.ok) {
          continue;
        }
        const payload = (await response.json()) as FreeDictionaryEntry[];
        const first = payload[0];
        if (!first || !first.meanings || first.meanings.length === 0) {
          continue;
        }

        const primaryMeaning = first.meanings[0]!;
        const defs = primaryMeaning.definitions ?? [];
        const firstDef = defs[0]?.definition ?? '';
        const secondDef = defs[1]?.definition ?? first.meanings[1]?.definitions?.[0]?.definition ?? '';
        if (!firstDef) {
          continue;
        }

        const synonyms = new Set<string>();
        for (const meaning of first.meanings) {
          for (const syn of meaning.synonyms ?? []) {
            if (syn) synonyms.add(syn);
          }
          for (const d of meaning.definitions ?? []) {
            for (const syn of d.synonyms ?? []) {
              if (syn) synonyms.add(syn);
            }
          }
        }

        const phonetic =
          first.phonetic ??
          first.phonetics?.find((p) => Boolean(p.text))?.text ??
          null;

        const comprehensive = secondDef
          ? `${firstDef} Also: ${secondDef}`
          : firstDef;

        const synonymList = Array.from(synonyms);

        return {
          term: displayTerm,
          lemma: (first.word ?? candidate).toLowerCase(),
          oneWord: extractBestOneWord(displayTerm, firstDef, synonymList),
          concise: firstDef,
          comprehensive,
          partOfSpeech: primaryMeaning.partOfSpeech ?? null,
          phonetic,
          synonyms: synonymList.slice(0, 6),
          example: defs.find((d) => Boolean(d.example))?.example ?? null,
          source: 'dictionaryapi',
          latencyMs: Math.max(0, nowMs() - startedAt),
        };
      } catch {
      }
    }
    return null;
  }

  private async fetchWikipediaSummary(
    displayTerm: string,
    doFetch: typeof fetch,
    startedAt: number,
  ): Promise<DefineResult | null> {
    try {
      const slug = encodeURIComponent(displayTerm.trim().replace(/\s+/g, '_'));
      const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${slug}`;
      const response = await doFetch(url);
      if (!response.ok) {
        return null;
      }
      const data = (await response.json()) as WikipediaSummaryResponse;
      const extract = data.extract?.trim() ?? '';
      const description = data.description?.trim() ?? '';
      if (!extract && !description) {
        return null;
      }

      const firstSentence =
        extract.split(/(?<=[.!?])\s+/)[0] ?? description ?? extract;

      return {
        term: displayTerm,
        lemma: (data.title ?? displayTerm).toLowerCase(),
        oneWord: extractBestOneWord(displayTerm, description || firstSentence, []),
        concise: description ? `${description}. ${firstSentence}`.trim() : firstSentence,
        comprehensive: extract || description,
        partOfSpeech: 'concept',
        phonetic: null,
        synonyms: [],
        example: null,
        source: 'wikipedia',
        latencyMs: Math.max(0, nowMs() - startedAt),
      };
    } catch {
      return null;
    }
  }
}

export const defineEngine = new DefineEngine();
