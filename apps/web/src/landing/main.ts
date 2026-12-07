import { initCursorField } from './cursorField.js';
import { initScrollStage } from './scrollStage.js';

type SwatchId = 'amber' | 'sage' | 'rose' | 'slate' | 'sand' | 'mint';
type DefineDepth = 'one_word' | 'concise' | 'comprehensive';

interface DictEntry {
  word: string;
  oneWord: string;
  partOfSpeech: string;
  concise: string;
  comprehensive: string;
  synonyms: string[];
  example: string;
}

interface HighlightSpan {
  id: string;
  text: string;
  swatch: SwatchId;
}

interface SampleDoc {
  id: string;
  title: string;
  author: string;
  filename: string;
  pages: number;
  tag: string;
  paragraphs: string[];
  initialHighlights: HighlightSpan[];
}

const SWATCH_LABELS: Record<SwatchId, string> = {
  amber: 'Warm Amber',
  sage: 'Sage',
  rose: 'Terracotta Rose',
  slate: 'Slate Blue',
  sand: 'Ochre Sand',
  mint: 'Seafoam Mint',
};

const SWATCH_KEYS: readonly SwatchId[] = [
  'amber',
  'sage',
  'rose',
  'slate',
  'sand',
  'mint',
];

const DICTIONARY: Record<string, DictEntry> = {
  ephemeral: {
    word: 'ephemeral',
    oneWord: 'brief',
    partOfSpeech: 'adjective',
    concise: 'Lasting for only a very short time.',
    comprehensive:
      'Transient and short-lived rather than permanent, often fading rapidly from immediate memory.',
    synonyms: ['transient', 'fleeting', 'short-lived'],
    example:
      'Working memory traces are ephemeral unless consolidated through active recall.',
  },
  heuristic: {
    word: 'heuristic',
    oneWord: 'shortcut',
    partOfSpeech: 'noun',
    concise: 'A practical rule or mental shortcut for solving problems.',
    comprehensive:
      'An experience-based problem-solving rule or estimation strategy that trades formal guarantees for speed.',
    synonyms: ['rule of thumb', 'shortcut', 'guideline'],
    example:
      'Readers often mistake a familiarity heuristic for true conceptual mastery.',
  },
  metacognition: {
    word: 'metacognition',
    oneWord: 'self-awareness',
    partOfSpeech: 'noun',
    concise: "Awareness and regulation of one's own thinking.",
    comprehensive:
      'Higher-order cognitive monitoring used to plan study strategies, evaluate comprehension, and detect gaps.',
    synonyms: ['self-monitoring', 'reflection', 'self-awareness'],
    example:
      'Metacognition improves when learners test themselves before checking solutions.',
  },
  idempotency: {
    word: 'idempotency',
    oneWord: 'repeat-safety',
    partOfSpeech: 'noun',
    concise:
      'Property where repeating an operation yields the same result as running it once.',
    comprehensive:
      'Algebraic and systems guarantee ensuring duplicate retries do not cause extra side effects.',
    synonyms: ['repeat safety', 'retry safety'],
    example:
      'Sync endpoints rely on idempotency keys so replayed batches never duplicate highlights.',
  },
  consolidation: {
    word: 'consolidation',
    oneWord: 'stabilization',
    partOfSpeech: 'noun',
    concise: 'The process by which fragile memories become durable.',
    comprehensive:
      'Neurobiological and cognitive stabilization that transfers newly encoded traces into long-term cortical networks.',
    synonyms: ['stabilization', 'integration', 'reinforcement'],
    example:
      'Sleep plays an essential role in memory consolidation after study sessions.',
  },
};

const SAMPLE_DOCS: SampleDoc[] = [
  {
    id: 'doc-1',
    title: 'Cognitive Study Methods',
    author: 'Rulmark Press',
    filename: '01-cognitive-study-methods.pdf',
    pages: 24,
    tag: 'Cognition',
    paragraphs: [
      'Effective study relies on metacognition rather than passive re-reading. When a student pauses to test recall from memory, retrieval effort signals which concepts remain fragile and which are stable.',
      'Initial working memory traces are ephemeral unless followed by spaced consolidation over subsequent days, while idempotency in exports keeps repeated review passes clean.',
    ],
    initialHighlights: [
      {
        id: 'hl-init-1',
        text: 'retrieval effort signals which concepts remain fragile',
        swatch: 'amber',
      },
      {
        id: 'hl-init-2',
        text: 'spaced consolidation over subsequent days',
        swatch: 'sage',
      },
    ],
  },
  {
    id: 'doc-2',
    title: 'Distributed Systems Notes',
    author: 'M. Kleppmann Notes',
    filename: '02-distributed-systems-notes.pdf',
    pages: 42,
    tag: 'Systems',
    paragraphs: [
      'Network partitions force client applications to retry state mutations across unreliable links. Designing write paths around idempotency ensures that replayed requests converge on one deterministic record.',
      'When local replicas diverge offline, last-write-wins timestamps paired with tombstone preservation let clients resolve edits without blocking interactive reading sessions.',
    ],
    initialHighlights: [
      {
        id: 'hl-init-3',
        text: 'last-write-wins timestamps paired with tombstone preservation',
        swatch: 'slate',
      },
    ],
  },
  {
    id: 'doc-3',
    title: 'Typographic Grid Guide',
    author: 'J. Muller-Brockmann',
    filename: '03-typographic-grid-guide.pdf',
    pages: 18,
    tag: 'Typography',
    paragraphs: [
      'Proportional margins anchor dense academic text so the eye returns to the same column start on every page turn. A balanced heuristic for line measure keeps paragraphs between fifty and sixty-five characters.',
      'Editorial color marks work best when tinted at low opacity over warm paper tones, keeping the underlying letterforms crisp.',
    ],
    initialHighlights: [
      {
        id: 'hl-init-4',
        text: 'between fifty and sixty-five characters',
        swatch: 'sand',
      },
    ],
  },
  {
    id: 'doc-4',
    title: 'Working Memory Consolidation',
    author: 'S. Dehaene Lab',
    filename: '04-working-memory-consolidation.pdf',
    pages: 31,
    tag: 'Neuroscience',
    paragraphs: [
      'During deep reading, cortical replay converts ephemeral synaptic changes into durable networks through memory consolidation.',
      'Brief active recall checkpoints strengthen retention more reliably than uninterrupted highlighting.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-5',
    title: 'Browser Storage Internals',
    author: 'W3C Storage Group',
    filename: '05-browser-storage-opfs.pdf',
    pages: 27,
    tag: 'Storage',
    paragraphs: [
      'The Origin Private File System provides synchronous worker access handles and random byte-range reads for multi-megabyte PDFs without copying whole buffers into JavaScript heap memory.',
      'Pairing OPFS byte streams with IndexedDB metadata keeps switching latency predictable across 1,000+ local documents.',
    ],
    initialHighlights: [
      {
        id: 'hl-init-5',
        text: 'random byte-range reads for multi-megabyte PDFs',
        swatch: 'mint',
      },
    ],
  },
  {
    id: 'doc-6',
    title: 'Retrieval Practice Effects',
    author: 'H. Roediger',
    filename: '06-retrieval-practice-effects.pdf',
    pages: 19,
    tag: 'Psychology',
    paragraphs: [
      'Repeated testing produces superior long-term recall compared with repeated reading because metacognition calibrates study allocation toward weaker items.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-7',
    title: 'Consensus Protocols Survey',
    author: 'D. Ongaro',
    filename: '07-consensus-protocols.pdf',
    pages: 36,
    tag: 'Systems',
    paragraphs: [
      'Leader election and log replication separate safety invariants from liveness timers, preserving linearizable reads and idempotency across client retries.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-8',
    title: 'Organic Reaction Kinetics',
    author: 'K. Patel',
    filename: '08-reaction-kinetics.pdf',
    pages: 22,
    tag: 'Chemistry',
    paragraphs: [
      'Rate-determining intermediates remain ephemeral in solution, requiring rapid spectroscopic sampling to isolate transition-state barriers.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-9',
    title: 'Linear Algebra Foundations',
    author: 'G. Strang',
    filename: '09-linear-algebra-notes.pdf',
    pages: 54,
    tag: 'Mathematics',
    paragraphs: [
      'Singular value decomposition factors any rectangular matrix into orthogonal bases, providing a reliable heuristic for low-rank approximation.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-10',
    title: 'Macroeconomic Policy Models',
    author: 'E. Lindqvist',
    filename: '10-macro-policy-models.pdf',
    pages: 29,
    tag: 'Economics',
    paragraphs: [
      'Fiscal multipliers vary across credit cycles as household expectations shift between temporary shocks and long-run balance sheet consolidation.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-11',
    title: 'Statistical Inference Primer',
    author: 'B. Efron',
    filename: '11-statistical-inference.pdf',
    pages: 33,
    tag: 'Statistics',
    paragraphs: [
      'Bootstrap resampling estimates sampling variability directly from empirical distributions without relying on a rigid parametric heuristic.',
    ],
    initialHighlights: [],
  },
  {
    id: 'doc-12',
    title: 'Compiler Optimization Passes',
    author: 'A. Aho',
    filename: '12-compiler-passes.pdf',
    pages: 41,
    tag: 'Compilers',
    paragraphs: [
      'Static single assignment form makes dead-code elimination and pass idempotency straightforward across intermediate representations.',
    ],
    initialHighlights: [],
  },
];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function initShowcase(): void {
  const root = document.getElementById('rm-showcase-app');
  if (!root) return;

  const searchInput = root.querySelector<HTMLInputElement>('#rm-lib-search');
  const railCount = root.querySelector<HTMLElement>('#rm-rail-count');
  const listEl = root.querySelector<HTMLUListElement>('#rm-lib-list');
  const docPane = root.querySelector<HTMLElement>('#rm-doc-pane');
  const paperEl = root.querySelector<HTMLElement>('#rm-paper');
  const defineCardEl = root.querySelector<HTMLElement>('#rm-define-card');
  const statusEl = root.querySelector<HTMLElement>('#rm-status-msg');
  const swatchButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[data-swatch-btn]'),
  );
  const zToggleBtn = root.querySelector<HTMLButtonElement>('#rm-z-toggle');
  const defineToggleBtn = root.querySelector<HTMLButtonElement>('#rm-define-toggle');
  const depthButtons = Array.from(
    root.querySelectorAll<HTMLButtonElement>('[data-depth-btn]'),
  );
  const dropInput = root.querySelector<HTMLInputElement>('#rm-drop-input');
  const dropOverlay = root.querySelector<HTMLElement>('#rm-drop-overlay');

  if (!listEl || !paperEl || !docPane) return;

  let activeDocId = SAMPLE_DOCS[0]!.id;
  let searchQuery = '';
  let activeSwatch: SwatchId = 'amber';
  let zKeyHeld = false;
  let shiftHeld = false;
  let zToggled = false;
  let defineActive = true;
  let activeDepth: DefineDepth = 'concise';
  let activeDictWord = 'metacognition';
  let draggingFromHighlight = false;
  let pendingPeelId: string | null = null;
  let nextHighlightSeq = 100;

  const docHighlights = new Map<string, HighlightSpan[]>();
  for (const doc of SAMPLE_DOCS) {
    docHighlights.set(doc.id, [...doc.initialHighlights]);
  }

  function isHighlightMode(): boolean {
    return zKeyHeld || zToggled;
  }

  function setStatus(message: string): void {
    if (statusEl) {
      statusEl.textContent = message;
    }
  }

  function updateCursorMode(): void {
    if (!paperEl) return;
    paperEl.classList.toggle('is-z-mode', isHighlightMode() && !shiftHeld);
    paperEl.classList.toggle('is-peel-mode', shiftHeld);
    if (zToggleBtn) {
      zToggleBtn.setAttribute('aria-pressed', String(zToggled));
    }
    if (defineToggleBtn) {
      defineToggleBtn.setAttribute('aria-pressed', String(defineActive));
    }
  }

  function renderDefineCard(): void {
    if (!defineCardEl) return;
    if (!defineActive) {
      defineCardEl.hidden = true;
      return;
    }
    const entry = DICTIONARY[activeDictWord] ?? DICTIONARY['metacognition']!;
    defineCardEl.hidden = false;

    const meaningText =
      activeDepth === 'one_word'
        ? entry.oneWord
        : activeDepth === 'concise'
          ? entry.concise
          : entry.comprehensive;

    const depthLabel =
      activeDepth === 'one_word'
        ? 'One-Word'
        : activeDepth === 'concise'
          ? 'Concise'
          : 'Comprehensive';

    const termButtonsHtml = Object.keys(DICTIONARY)
      .map(
        (term) =>
          `<button type="button" class="rm-define-term-btn" data-def-chip="${escapeHtml(term)}" aria-pressed="${term === entry.word}">${escapeHtml(term)}</button>`,
      )
      .join('');

    defineCardEl.innerHTML = `
      <div class="rm-define-card__head">
        <span class="rm-define-card__word">${escapeHtml(entry.word)}</span>
        <span class="rm-define-card__pos">${escapeHtml(entry.partOfSpeech)} · ${escapeHtml(depthLabel)}</span>
      </div>
      <p class="rm-define-card__body">${escapeHtml(meaningText)}</p>
      <p class="rm-define-card__ex">Example: ${escapeHtml(entry.example)}</p>
      <div class="rm-define-card__terms" role="group" aria-label="Sample dictionary words">${termButtonsHtml}</div>
    `;

    defineCardEl
      .querySelectorAll<HTMLButtonElement>('[data-def-chip]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const word = btn.dataset['defChip'];
          if (!word || !DICTIONARY[word]) return;
          activeDictWord = word;
          renderPaper();
          renderDefineCard();
          setStatus(`Instant Define: ${word}`);
        });
      });
  }

  function decorateParagraph(rawText: string, highlights: HighlightSpan[]): string {
    let html = escapeHtml(rawText);

    for (const term of Object.keys(DICTIONARY)) {
      const re = new RegExp(`\\b(${term})\\b`, 'gi');
      html = html.replace(re, (match) => {
        const lower = match.toLowerCase();
        const activeCls =
          defineActive && activeDictWord === lower ? ' is-active' : '';
        return `<span class="rm-def-term${activeCls}" data-def-word="${lower}">${match}</span>`;
      });
    }

    for (const hl of highlights) {
      const escapedTarget = escapeHtml(hl.text);
      if (html.includes(escapedTarget)) {
        html = html.replace(
          escapedTarget,
          `<mark class="rm-hl" data-hl-id="${escapeHtml(hl.id)}" data-swatch="${escapeHtml(hl.swatch)}" title="Hold Z or Shift+Z and click/drag to peel">${escapedTarget}</mark>`,
        );
      }
    }

    return html;
  }

  function renderPaper(): void {
    if (!paperEl) return;
    const doc = SAMPLE_DOCS.find((d) => d.id === activeDocId) ?? SAMPLE_DOCS[0]!;
    const highlights = docHighlights.get(doc.id) ?? [];

    const bodyHtml = doc.paragraphs
      .map((p) => `<p class="rm-paper__p">${decorateParagraph(p, highlights)}</p>`)
      .join('');

    paperEl.innerHTML = `
      <p class="rm-paper__kicker">${escapeHtml(doc.filename)} · ${doc.pages} pages · ${escapeHtml(doc.tag)}</p>
      <h3 class="rm-paper__title">${escapeHtml(doc.title)}</h3>
      ${bodyHtml}
    `;

    const termNodes = paperEl.querySelectorAll<HTMLElement>('[data-def-word]');
    termNodes.forEach((node) => {
      const activate = () => {
        const word = node.dataset['defWord'];
        if (!word || !DICTIONARY[word]) return;
        activeDictWord = word;
        if (!defineActive) {
          defineActive = true;
          updateCursorMode();
        }
        renderPaper();
        renderDefineCard();
        setStatus(`Instant Define: ${word}`);
      };
      node.addEventListener('click', (e) => {
        if (isHighlightMode() || shiftHeld) return;
        e.stopPropagation();
        activate();
      });
      node.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });
    });

    const hlNodes = paperEl.querySelectorAll<HTMLElement>('[data-hl-id]');
    hlNodes.forEach((node) => {
      node.addEventListener('pointerdown', () => {
        if (isHighlightMode() || shiftHeld) {
          draggingFromHighlight = true;
          pendingPeelId = node.dataset['hlId'] ?? null;
          node.classList.add('is-peeling');
        }
      });
      node.addEventListener('pointerenter', () => {
        if (draggingFromHighlight || shiftHeld) {
          node.classList.add('is-peeling');
        }
      });
    });
  }

  function renderList(): void {
    if (!listEl) return;
    const q = searchQuery.trim().toLowerCase();
    const filtered = q
      ? SAMPLE_DOCS.filter(
          (doc) =>
            doc.title.toLowerCase().includes(q) ||
            doc.author.toLowerCase().includes(q) ||
            doc.tag.toLowerCase().includes(q),
        )
      : SAMPLE_DOCS;

    if (railCount) {
      railCount.textContent =
        filtered.length === SAMPLE_DOCS.length
          ? `${SAMPLE_DOCS.length} PDFs ready`
          : `${filtered.length} of ${SAMPLE_DOCS.length}`;
    }

    const visibleDocs = filtered.slice(0, 5);
    listEl.classList.toggle('is-filtering', q.length > 0);

    listEl.innerHTML = visibleDocs
      .map(
        (doc) => `
        <li>
          <button
            type="button"
            class="rm-lib-btn${doc.id === activeDocId ? ' is-active' : ''}"
            data-doc-id="${escapeHtml(doc.id)}"
            aria-current="${doc.id === activeDocId ? 'true' : 'false'}"
          >
            <span class="rm-lib-btn__title">${escapeHtml(doc.title)}</span>
            <span class="rm-lib-btn__meta">${escapeHtml(doc.author)} · ${escapeHtml(doc.tag)}</span>
            <span class="rm-lib-btn__pages">${doc.pages}p</span>
          </button>
        </li>`,
      )
      .join('');

    listEl.querySelectorAll<HTMLButtonElement>('[data-doc-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset['docId'];
        if (!id) return;
        const t0 = performance.now();
        activeDocId = id;
        const doc = SAMPLE_DOCS.find((d) => d.id === id);
        renderList();
        renderPaper();
        if (doc) {
          const joined = doc.paragraphs.join(' ').toLowerCase();
          const matchedWord = Object.keys(DICTIONARY).find((w) =>
            joined.includes(w),
          );
          if (matchedWord) {
            activeDictWord = matchedWord;
            renderDefineCard();
          }
        }
        const elapsed = Math.max(0.4, performance.now() - t0).toFixed(1);
        setStatus(`Switched to ${doc?.title ?? 'document'} in ${elapsed} ms`);
      });
    });
  }

  function setActiveSwatch(swatch: SwatchId): void {
    activeSwatch = swatch;
    swatchButtons.forEach((btn) => {
      const isOn = btn.dataset['swatchBtn'] === swatch;
      btn.classList.toggle('is-on', isOn);
      btn.setAttribute('aria-pressed', String(isOn));
    });
    setStatus(`Active swatch: ${SWATCH_LABELS[swatch]}`);
  }

  function commitSelectionHighlight(): void {
    if (!paperEl) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;

    const selectedText = sel.toString().replace(/\s+/g, ' ').trim();
    if (selectedText.length < 3) return;
    if (!paperEl.contains(sel.anchorNode) || !paperEl.contains(sel.focusNode)) {
      return;
    }

    const list = docHighlights.get(activeDocId) ?? [];
    const peeled = list.filter((hl) => !selectedText.includes(hl.text));
    if (shiftHeld) {
      docHighlights.set(activeDocId, peeled);
      sel.removeAllRanges();
      renderPaper();
      setStatus('Peeled highlight from passage');
      return;
    }

    const doc = SAMPLE_DOCS.find((d) => d.id === activeDocId);
    const fitsParagraph = doc?.paragraphs.some((p) => p.includes(selectedText));
    if (!fitsParagraph) {
      sel.removeAllRanges();
      setStatus('Drag within a paragraph line to paint highlight');
      return;
    }

    const nextList = list.filter(
      (hl) => !selectedText.includes(hl.text) && !hl.text.includes(selectedText),
    );
    nextList.push({
      id: `hl-${++nextHighlightSeq}`,
      text: selectedText,
      swatch: activeSwatch,
    });
    docHighlights.set(activeDocId, nextList);
    sel.removeAllRanges();
    renderPaper();
    setStatus(`Highlighted in ${SWATCH_LABELS[activeSwatch]}`);
  }

  paperEl.addEventListener('pointerup', () => {
    if (draggingFromHighlight && pendingPeelId) {
      const current = docHighlights.get(activeDocId) ?? [];
      docHighlights.set(
        activeDocId,
        current.filter((hl) => hl.id !== pendingPeelId),
      );
      draggingFromHighlight = false;
      pendingPeelId = null;
      window.getSelection()?.removeAllRanges();
      renderPaper();
      setStatus('Peeled highlight');
      return;
    }
    draggingFromHighlight = false;
    pendingPeelId = null;

    if (isHighlightMode() || shiftHeld) {
      commitSelectionHighlight();
    }
  });

  window.addEventListener('keydown', (e) => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (e.key === 'Shift') {
      shiftHeld = true;
      updateCursorMode();
    }

    if ((e.key === 'z' || e.key === 'Z') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      zKeyHeld = true;
      updateCursorMode();
      const sel = window.getSelection();
      if (sel && !sel.isCollapsed && paperEl.contains(sel.anchorNode)) {
        commitSelectionHighlight();
      }
    }

    if (e.key >= '1' && e.key <= '6' && (isHighlightMode() || root.contains(document.activeElement))) {
      const idx = Number(e.key) - 1;
      const swatch = SWATCH_KEYS[idx];
      if (swatch) setActiveSwatch(swatch);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') {
      shiftHeld = false;
      updateCursorMode();
    }
    if (e.key === 'z' || e.key === 'Z') {
      zKeyHeld = false;
      updateCursorMode();
    }
  });

  searchInput?.addEventListener('input', () => {
    searchQuery = searchInput.value;
    renderList();
  });

  swatchButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const swatch = btn.dataset['swatchBtn'] as SwatchId | undefined;
      if (swatch) setActiveSwatch(swatch);
    });
  });

  zToggleBtn?.addEventListener('click', () => {
    zToggled = !zToggled;
    updateCursorMode();
    setStatus(
      zToggled
        ? 'Highlight mode locked: drag text to mark, or click a mark to peel'
        : 'Normal reading mode (hold Z anytime to highlight)',
    );
  });

  defineToggleBtn?.addEventListener('click', () => {
    defineActive = !defineActive;
    updateCursorMode();
    renderPaper();
    renderDefineCard();
    setStatus(defineActive ? 'Instant Define enabled' : 'Instant Define hidden');
  });

  depthButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const depth = btn.dataset['depthBtn'] as DefineDepth | undefined;
      if (!depth) return;
      activeDepth = depth;
      depthButtons.forEach((b) =>
        b.setAttribute('aria-pressed', String(b === btn)),
      );
      if (!defineActive) {
        defineActive = true;
        updateCursorMode();
        renderPaper();
      }
      renderDefineCard();
    });
  });

  async function handlePendingPdfDrop(file: File): Promise<void> {
    if (
      file.type !== 'application/pdf' &&
      !file.name.toLowerCase().endsWith('.pdf')
    ) {
      setStatus('Please drop a PDF file (.pdf)');
      return;
    }

    try {
      const storage = navigator.storage;
      if (!storage || typeof storage.getDirectory !== 'function') {
        setStatus('OPFS unavailable in this browser context; opening workspace');
        window.location.assign('/app/');
        return;
      }
      const dir = await storage.getDirectory();
      const handle = await dir.getFileHandle('pending-drop.pdf', {
        create: true,
      });
      const writable = await handle.createWritable();
      await writable.write(file);
      await writable.close();
      window.location.assign('/app/?open=pending');
    } catch {
      setStatus('Could not stage file in OPFS; opening workspace');
      window.location.assign('/app/');
    }
  }

  docPane.addEventListener('dragenter', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      if (dropOverlay) dropOverlay.hidden = false;
    }
  });

  docPane.addEventListener('dragover', (e) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
      if (dropOverlay) dropOverlay.hidden = false;
    }
  });

  docPane.addEventListener('dragleave', (e) => {
    const related = e.relatedTarget as Node | null;
    if (!related || !docPane.contains(related)) {
      if (dropOverlay) dropOverlay.hidden = true;
    }
  });

  docPane.addEventListener('drop', (e) => {
    e.preventDefault();
    if (dropOverlay) dropOverlay.hidden = true;
    const file = e.dataTransfer?.files[0];
    if (file) {
      void handlePendingPdfDrop(file);
    }
  });

  dropInput?.addEventListener('change', () => {
    const file = dropInput.files?.[0];
    if (file) {
      void handlePendingPdfDrop(file);
    }
  });

  setActiveSwatch('amber');
  updateCursorMode();
  renderList();
  renderPaper();
  renderDefineCard();
}

function initFeatureCards(): void {
  const defineCard = document.getElementById('rm-frag-define');
  if (defineCard) {
    const bodyEl = defineCard.querySelector<HTMLElement>('#rm-frag-define-body');
    const quoteEl = defineCard.querySelector<HTMLElement>('#rm-frag-define-quote p');
    const synEl = defineCard.querySelector<HTMLElement>('#rm-frag-define-syn');
    const tabs = Array.from(
      defineCard.querySelectorAll<HTMLButtonElement>('[data-frag-depth]'),
    );
    const entry = DICTIONARY['consolidation']!;

    const applyDepth = (depth: DefineDepth) => {
      tabs.forEach((btn) => {
        const active = btn.dataset['fragDepth'] === depth;
        btn.classList.toggle('is-on', active);
        btn.setAttribute('aria-pressed', String(active));
      });
      if (bodyEl) {
        bodyEl.textContent =
          depth === 'one_word'
            ? entry.oneWord
            : depth === 'concise'
              ? entry.concise
              : entry.comprehensive;
      }
      if (quoteEl) {
        quoteEl.textContent = entry.example;
      }
      if (synEl) {
        const syns =
          depth === 'one_word'
            ? entry.synonyms.slice(0, 2)
            : [...entry.synonyms, 'retention'];
        synEl.innerHTML = syns.map((s) => `<span>${escapeHtml(s)}</span>`).join('');
      }
    };

    tabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        const depth = btn.dataset['fragDepth'] as DefineDepth | undefined;
        if (depth) applyDepth(depth);
      });
    });
  }

  const togglesCard = document.getElementById('rm-frag-toggles');
  if (togglesCard) {
    const countEl = togglesCard.querySelector<HTMLElement>('[data-tg-count]');
    const rows = Array.from(togglesCard.querySelectorAll<HTMLElement>('.ui-tg'));
    const switches = rows
      .map((row) => ({
        row,
        btn: row.querySelector<HTMLButtonElement>('.ui-switch'),
      }))
      .filter((item): item is { row: HTMLElement; btn: HTMLButtonElement } => Boolean(item.btn));

    const updateCount = () => {
      const onCount = switches.filter((item) => item.btn.classList.contains('is-on')).length;
      if (countEl) {
        countEl.textContent = `${onCount} of ${switches.length} on`;
      }
    };

    switches.forEach(({ row, btn }) => {
      btn.addEventListener('click', () => {
        const nextOn = !btn.classList.contains('is-on');
        btn.classList.toggle('is-on', nextOn);
        btn.setAttribute('aria-checked', String(nextOn));
        rows.forEach((r) => r.classList.remove('is-active'));
        row.classList.add('is-active');
        updateCount();
      });
    });
  }
}

function bootLanding(): void {
  initCursorField();
  initScrollStage();
  initShowcase();
  initFeatureCards();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootLanding);
} else {
  bootLanding();
}
