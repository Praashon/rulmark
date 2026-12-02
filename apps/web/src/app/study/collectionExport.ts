import type {
  CollectionRecord,
  DocumentRecord,
  HighlightRecord,
  VocabEntryRecord,
} from '@rulmark/shared';
import {
  exportHighlightsJson,
  exportHighlightsMarkdown,
  type ExportHighlightsOptions,
} from '../highlighting/geometry.js';
import { db } from '../storage/db.js';

export type CollectionExportFormat = 'markdown' | 'json' | 'bibtex';

export interface CollectionDocumentBundle {
  document: DocumentRecord;
  highlights: HighlightRecord[];
  vocabEntries: VocabEntryRecord[];
}

function escapeBibtexValue(value: string): string {
  return value
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugToken(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .slice(0, 16);
}

export function buildBibtexKey(
  doc: DocumentRecord,
  usedKeys: Set<string>,
): string {
  const authorPart = doc.author
    ? slugToken(doc.author.split(/[\s,]+/)[0] ?? '')
    : 'rulmark';
  const yearMatch = doc.createdAt.match(/^(\d{4})/);
  const yearPart = yearMatch?.[1] ?? '2026';
  const titleWords = doc.title
    .split(/\s+/)
    .map((w) => slugToken(w))
    .filter((w) => w.length >= 3);
  const titlePart = titleWords[0] ?? slugToken(doc.title) ?? 'doc';

  const base = `${authorPart || 'doc'}${yearPart}${titlePart}`;
  if (!usedKeys.has(base)) {
    usedKeys.add(base);
    return base;
  }

  let suffixIdx = 2;
  while (usedKeys.has(`${base}${suffixIdx}`)) {
    suffixIdx += 1;
  }
  const uniqueKey = `${base}${suffixIdx}`;
  usedKeys.add(uniqueKey);
  return uniqueKey;
}

export function exportDocumentBibtex(
  doc: DocumentRecord,
  highlights: HighlightRecord[],
  usedKeys = new Set<string>(),
): string {
  const key = buildBibtexKey(doc, usedKeys);
  const yearMatch = doc.createdAt.match(/^(\d{4})/);
  const year = yearMatch?.[1] ?? '2026';

  const activeHighlights = highlights.filter((h) => h.deletedAt === null);
  const noteSnippets = activeHighlights
    .slice(0, 8)
    .map((h) => {
      const quote = h.textAnchor?.exactQuote?.trim();
      const note = h.noteMarkdown?.trim();
      const parts = [
        `p.${h.startPage}`,
        quote ? `"${quote.slice(0, 120)}"` : null,
        note ? `Note: ${note.slice(0, 120)}` : null,
      ].filter(Boolean);
      return parts.join(' ');
    })
    .filter(Boolean);

  const fields: Array<[string, string]> = [
    ['title', doc.title],
    ['author', doc.author ?? 'Unknown'],
    ['year', year],
    ['pages', `1-${doc.pageCount}`],
    ['howpublished', doc.originalFilename],
  ];

  if (doc.tags.length > 0) {
    fields.push(['keywords', doc.tags.join(', ')]);
  }
  if (noteSnippets.length > 0) {
    fields.push(['note', noteSnippets.join(' | ')]);
  }

  const body = fields
    .map(([field, val]) => `  ${field} = {${escapeBibtexValue(val)}}`)
    .join(',\n');

  return `@misc{${key},\n${body}\n}`;
}

export function exportCollectionBibtex(
  collectionName: string,
  items: CollectionDocumentBundle[],
): string {
  const usedKeys = new Set<string>();
  const header = `@comment{Rulmark Collection Export: ${escapeBibtexValue(collectionName)}}`;
  const entries = items.map((item) =>
    exportDocumentBibtex(item.document, item.highlights, usedKeys),
  );
  return [header, ...entries].join('\n\n') + '\n';
}

export function exportCollectionMarkdown(
  collectionName: string,
  items: CollectionDocumentBundle[],
  options: ExportHighlightsOptions = {},
): string {
  const lines: string[] = [
    `# ${collectionName}`,
    '',
    `Exported ${items.length} document${items.length === 1 ? '' : 's'} on ${new Date().toISOString()}`,
    '',
    '## Contents',
    '',
  ];

  for (const item of items) {
    const hlCount = item.highlights.filter((h) => h.deletedAt === null).length;
    const vocabCount = item.vocabEntries.filter((v) => v.deletedAt === null).length;
    lines.push(
      `- **${item.document.title}** (${item.document.pageCount} pages, ${hlCount} highlights, ${vocabCount} vocabulary terms)`,
    );
  }
  lines.push('');

  for (const item of items) {
    lines.push('---');
    lines.push('');
    lines.push(
      exportHighlightsMarkdown(
        item.document,
        item.highlights,
        item.vocabEntries,
        options,
      ),
    );
  }

  return lines.join('\n').replace(/\u2014/g, '-');
}

export function exportCollectionJson(
  collectionName: string,
  collection: CollectionRecord | null,
  items: CollectionDocumentBundle[],
  options: ExportHighlightsOptions = {},
): string {
  const parsedDocs = items.map((item) =>
    JSON.parse(
      exportHighlightsJson(
        item.document,
        item.highlights,
        item.vocabEntries,
        options,
      ),
    ),
  );

  return JSON.stringify(
    {
      schemaVersion: 1,
      packType: 'collection_export',
      exportedAt: new Date().toISOString(),
      collection: collection
        ? {
            id: collection.id,
            name: collection.name,
            description: collection.description,
            colorHex: collection.colorHex,
          }
        : {
            id: 'all',
            name: collectionName,
            description: null,
            colorHex: null,
          },
      documentCount: items.length,
      documents: parsedDocs,
    },
    null,
    2,
  );
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFilenameSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'rulmark-collection'
  );
}

export async function loadCollectionBundles(
  collectionId: string | 'all',
): Promise<{
  collectionName: string;
  collection: CollectionRecord | null;
  items: CollectionDocumentBundle[];
}> {
  const [allDocs, allCollections, allLinks, allHighlights, allVocab] =
    await Promise.all([
      db.documents.filter((d) => d.deletedAt === null).toArray(),
      db.collections.filter((c) => c.deletedAt === null).toArray(),
      db.document_collections.filter((l) => l.deletedAt === null).toArray(),
      db.highlights.filter((h) => h.deletedAt === null).toArray(),
      db.vocab_entries.filter((v) => v.deletedAt === null).toArray(),
    ]);

  const collection =
    collectionId === 'all'
      ? null
      : (allCollections.find((c) => c.id === collectionId) ?? null);
  const collectionName = collection ? collection.name : 'Full Library';

  const allowedDocIds =
    collectionId === 'all'
      ? null
      : new Set(
          allLinks
            .filter((l) => l.collectionId === collectionId)
            .map((l) => l.documentId),
        );

  const docs = allowedDocIds
    ? allDocs.filter((d) => allowedDocIds.has(d.id))
    : allDocs;
  docs.sort((a, b) => a.title.localeCompare(b.title));

  const highlightsByDoc = new Map<string, HighlightRecord[]>();
  for (const h of allHighlights) {
    const list = highlightsByDoc.get(h.documentId) ?? [];
    list.push(h);
    highlightsByDoc.set(h.documentId, list);
  }

  const vocabByDoc = new Map<string, VocabEntryRecord[]>();
  for (const v of allVocab) {
    const list = vocabByDoc.get(v.documentId) ?? [];
    list.push(v);
    vocabByDoc.set(v.documentId, list);
  }

  const items: CollectionDocumentBundle[] = docs.map((document) => ({
    document,
    highlights: highlightsByDoc.get(document.id) ?? [],
    vocabEntries: vocabByDoc.get(document.id) ?? [],
  }));

  return { collectionName, collection, items };
}

export async function downloadCollectionPack(
  collectionId: string | 'all',
  format: CollectionExportFormat,
  options: ExportHighlightsOptions = {},
): Promise<{ filename: string; documentCount: number }> {
  const { collectionName, collection, items } =
    await loadCollectionBundles(collectionId);
  const slug = safeFilenameSlug(collectionName);

  if (format === 'bibtex') {
    const filename = `${slug}.bib`;
    const content = exportCollectionBibtex(collectionName, items);
    triggerDownload(filename, content, 'application/x-bibtex');
    return { filename, documentCount: items.length };
  }

  if (format === 'json') {
    const filename = `${slug}.json`;
    const content = exportCollectionJson(
      collectionName,
      collection,
      items,
      options,
    );
    triggerDownload(filename, content, 'application/json');
    return { filename, documentCount: items.length };
  }

  const filename = `${slug}.md`;
  const content = exportCollectionMarkdown(collectionName, items, options);
  triggerDownload(filename, content, 'text/markdown');
  return { filename, documentCount: items.length };
}
