import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../storage/db.js';
import { DefineEngine, extractBestOneWord, formatMeaningForDepth } from './defineEngine.js';
import { lemmatize } from './lemmatizer.js';

describe('lemmatizer', () => {
  it('resolves inflected plurals, gerunds, past tense, and irregular nouns', () => {
    expect(lemmatize('heuristics')).toContain('heuristic');
    expect(lemmatize('studies')).toContain('study');
    expect(lemmatize('Consolidating')).toContain('consolidate');
    expect(lemmatize('stopped')).toContain('stop');
    expect(lemmatize('matrices')).toContain('matrix');
    expect(lemmatize('criteria')).toContain('criterion');
  });
});

describe('DefineEngine', () => {
  let engine: DefineEngine;

  beforeEach(() => {
    engine = new DefineEngine();
    engine.seedCoreDictionary({
      ephemeral: {
        w: 'brief',
        p: 'adjective',
        c: 'Lasting for only a short time.',
        f: 'Transitory or fleeting, fading rapidly without reinforcement.',
        s: ['fleeting', 'transient', 'temporary'],
        e: 'Ephemeral notes should be consolidated into long-term memory.',
      },
      heuristic: {
        w: 'shortcut',
        p: 'noun',
        c: 'A practical problem-solving rule that works well in practice.',
        f: 'An experience-based strategy for fast judgment when exhaustive search is costly.',
        s: ['rule of thumb', 'shortcut'],
        e: 'Students use retrieval heuristics to gauge exam readiness.',
      },
      consolidate: {
        w: 'solidify',
        p: 'verb',
        c: 'To combine or strengthen separate elements into a durable whole.',
        f: 'In cognitive science, stabilizing short-term traces into long-term memory.',
        s: ['strengthen', 'unify'],
        e: 'Sleep helps consolidate newly learned concepts.',
      },
    });
  });

  it('resolves exact and inflected terms via Tier 1 and caches in Tier 0', async () => {
    const direct = await engine.lookup('ephemeral');
    expect(direct).not.toBeNull();
    expect(direct?.source).toBe('core');
    expect(direct?.oneWord).toBe('brief');
    expect(formatMeaningForDepth(direct!, 'one_word')).toBe('brief');
    expect(formatMeaningForDepth(direct!, 'concise')).toBe('Lasting for only a short time.');
    expect(formatMeaningForDepth(direct!, 'comprehensive')).toContain('Transitory');

    const inflected = await engine.lookup('Consolidating...');
    expect(inflected).not.toBeNull();
    expect(inflected?.lemma).toBe('consolidate');
    expect(inflected?.source).toBe('core');

    const cached = await engine.lookup('heuristics');
    expect(cached?.lemma).toBe('heuristic');
    const cachedAgain = await engine.lookup('heuristics');
    expect(cachedAgain?.latencyMs).toBeLessThan(5);
  });

  it('lazy-loads core-dict.json via fetch when not pre-seeded', async () => {
    const freshEngine = new DefineEngine();
    const mockFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          quorum: {
            w: 'majority',
            p: 'noun',
            c: 'Minimum number of nodes needed to agree on a decision.',
            f: 'A threshold of replicas required to preserve consistency in distributed consensus.',
            s: ['majority', 'threshold'],
            e: 'Write operations wait for a quorum acknowledgment.',
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    ) as unknown as typeof fetch;

    const hit = await freshEngine.lookup('quorums', {
      fetchImpl: mockFetch,
      coreDictUrl: '/data/core-dict.json',
    });

    expect(hit).not.toBeNull();
    expect(hit?.lemma).toBe('quorum');
    expect(hit?.oneWord).toBe('majority');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('falls back to Free Dictionary API and Wikipedia only when onlineFallback is enabled', async () => {
    const offlineMiss = await engine.lookup('idempotency', { onlineFallback: false });
    expect(offlineMiss).toBeNull();

    const onlineFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('dictionaryapi.dev')) {
        return new Response(
          JSON.stringify([
            {
              word: 'idempotency',
              phonetic: '/aɪdɛmˈpoʊtənsi/',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    {
                      definition: 'Property where repeating an operation yields the same result.',
                      example: 'Retry loops rely on idempotency keys.',
                      synonyms: ['invariance'],
                    },
                  ],
                },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('wikipedia.org')) {
        return new Response(
          JSON.stringify({
            title: 'Spaced repetition',
            description: 'Evidence-based learning technique',
            extract:
              'Spaced repetition incorporates increasing intervals of time between subsequent reviews.',
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const dictHit = await engine.lookup('idempotency', {
      onlineFallback: true,
      fetchImpl: onlineFetch,
    });
    expect(dictHit?.source).toBe('dictionaryapi');
    expect(dictHit?.phonetic).toBe('/aɪdɛmˈpoʊtənsi/');
    expect(dictHit?.synonyms).toContain('invariance');

    const wikiHit = await engine.lookup('Spaced repetition', {
      onlineFallback: true,
      fetchImpl: onlineFetch,
    });
    expect(wikiHit?.source).toBe('wikipedia');
    expect(wikiHit?.partOfSpeech).toBe('concept');
    expect(wikiHit?.comprehensive).toContain('increasing intervals');
  });

  it('extracts meaningful one-word meanings for bandit and information instead of stopwords', async () => {
    expect(
      extractBestOneWord('bandit', 'One who robs others in a lawless area', []),
    ).toBe('robber');
    expect(
      extractBestOneWord('bandit', 'One who robs others in a lawless area', ['outlaw', 'brigand']),
    ).toBe('outlaw');
    expect(
      extractBestOneWord(
        'information',
        'The facts provided or learned about something or someone',
        [],
      ),
    ).toBe('facts');
    expect(
      extractBestOneWord(
        'information',
        'The facts provided or learned about something or someone',
        ['data', 'knowledge'],
      ),
    ).toBe('data');

    const dictFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('/bandit')) {
        return new Response(
          JSON.stringify([
            {
              word: 'bandit',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: 'One who robs others in a lawless area.' },
                  ],
                },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      if (url.includes('/information')) {
        return new Response(
          JSON.stringify([
            {
              word: 'information',
              meanings: [
                {
                  partOfSpeech: 'noun',
                  definitions: [
                    { definition: 'The facts provided or learned about something or someone.' },
                  ],
                },
              ],
            },
          ]),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const banditHit = await engine.lookup('bandit', {
      onlineFallback: true,
      fetchImpl: dictFetch,
    });
    expect(banditHit?.oneWord).not.toBe('one');
    expect(banditHit?.oneWord).toBe('robber');

    const infoHit = await engine.lookup('information', {
      onlineFallback: true,
      fetchImpl: dictFetch,
    });
    expect(infoHit?.oneWord).not.toBe('the');
    expect(infoHit?.oneWord).toBe('facts');
  });

  it('falls back to Wikipedia when Free Dictionary returns 404 for a single word', async () => {
    const fallbackFetch = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('dictionaryapi.dev')) {
        return new Response('Not found', { status: 404 });
      }
      if (url.includes('wikipedia.org') && url.includes('PageRank')) {
        return new Response(
          JSON.stringify({
            title: 'PageRank',
            description: 'Link analysis algorithm',
            extract: 'PageRank is an algorithm used by Google Search to rank web pages.',
          }),
          { status: 200 },
        );
      }
      return new Response('Not found', { status: 404 });
    }) as unknown as typeof fetch;

    const hit = await engine.lookup('PageRank', {
      onlineFallback: true,
      fetchImpl: fallbackFetch,
    });
    expect(hit).not.toBeNull();
    expect(hit?.source).toBe('wikipedia');
    expect(hit?.oneWord).toBe('link');
    expect(hit?.concise).toContain('Link analysis algorithm');
  });

  it('repairs stale cached entries that stored a stopword as oneWord', async () => {
    const getSpy = vi.spyOn(db.dictionary_cache, 'get').mockImplementation(
      (async (key: unknown) => {
      if (key === 'bandit') {
        return {
          term: 'bandit',
          lemma: 'bandit',
          oneWord: 'one',
          concise: 'One who robs others in a lawless area.',
          comprehensive: 'One who robs others in a lawless area.',
          partOfSpeech: 'noun',
          phonetic: null,
          synonyms: ['outlaw'],
          example: null,
          source: 'dictionaryapi',
          updatedAt: new Date().toISOString(),
        };
      }
      if (key === 'information') {
        return {
          term: 'information',
          lemma: 'information',
          oneWord: 'the',
          concise: 'The facts provided or learned about something or someone.',
          comprehensive: 'The facts provided or learned about something or someone.',
          partOfSpeech: 'noun',
          phonetic: null,
          synonyms: [],
          example: null,
          source: 'dictionaryapi',
          updatedAt: new Date().toISOString(),
        };
      }
      return undefined;
      }) as unknown as typeof db.dictionary_cache.get,
    );

    try {
      const cachedBandit = await engine.lookup('bandit');
      expect(cachedBandit?.oneWord).toBe('outlaw');

      const cachedInfo = await engine.lookup('information');
      expect(cachedInfo?.oneWord).toBe('facts');
    } finally {
      getSpy.mockRestore();
    }
  });
});
