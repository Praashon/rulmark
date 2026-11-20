import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(__dirname, '../public/samples');
mkdirSync(outDir, { recursive: true });

const FIXED_DATE = new Date('2026-01-15T12:00:00.000Z');

const INK = rgb(0.11, 0.14, 0.17);
const MUTED = rgb(0.36, 0.4, 0.45);
const RULE = rgb(0.8, 0.78, 0.73);
const ACCENT = rgb(0.72, 0.45, 0.12);
const SLATE = rgb(0.23, 0.45, 0.66);
const PAPER_BOX = rgb(0.97, 0.96, 0.93);

function wrapText(text, font, fontSize, maxWidth) {
  const words = text.split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawHeaderFooter(page, fonts, title, pageNum, totalPages) {
  const { width, height } = page.getSize();
  page.drawText(title, {
    x: 56,
    y: height - 38,
    size: 8.5,
    font: fonts.sans,
    color: MUTED,
  });
  page.drawLine({
    start: { x: 56, y: height - 46 },
    end: { x: width - 56, y: height - 46 },
    thickness: 0.6,
    color: RULE,
  });
  page.drawLine({
    start: { x: 56, y: 46 },
    end: { x: width - 56, y: 46 },
    thickness: 0.6,
    color: RULE,
  });
  page.drawText(`Page ${pageNum} of ${totalPages}`, {
    x: width - 110,
    y: 32,
    size: 8.5,
    font: fonts.sans,
    color: MUTED,
  });
  page.drawText('Rulmark Study Corpus', {
    x: 56,
    y: 32,
    size: 8.5,
    font: fonts.sans,
    color: MUTED,
  });
}

function drawParagraph(page, text, x, y, width, font, size, lineHeight, color = INK) {
  const lines = wrapText(text, font, size, width);
  let cursorY = y;
  for (const line of lines) {
    page.drawText(line, { x, y: cursorY, size, font, color });
    cursorY -= lineHeight;
  }
  return cursorY;
}

function drawArrow(page, x1, y1, x2, y2, color = SLATE) {
  page.drawLine({
    start: { x: x1, y: y1 },
    end: { x: x2, y: y2 },
    thickness: 1.2,
    color,
  });
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const head = 6;
  page.drawLine({
    start: { x: x2, y: y2 },
    end: {
      x: x2 - head * Math.cos(angle - Math.PI / 6),
      y: y2 - head * Math.sin(angle - Math.PI / 6),
    },
    thickness: 1.2,
    color,
  });
  page.drawLine({
    start: { x: x2, y: y2 },
    end: {
      x: x2 - head * Math.cos(angle + Math.PI / 6),
      y: y2 - head * Math.sin(angle + Math.PI / 6),
    },
    thickness: 1.2,
    color,
  });
}

async function createBaseDoc(title, author) {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  pdfDoc.setAuthor(author);
  pdfDoc.setSubject('Rulmark bundled sample study document');
  pdfDoc.setCreator('Rulmark Sample Generator');
  pdfDoc.setProducer('pdf-lib');
  pdfDoc.setCreationDate(FIXED_DATE);
  pdfDoc.setModificationDate(FIXED_DATE);

  const serif = await pdfDoc.embedFont(StandardFonts.TimesRoman);
  const serifBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold);
  const sans = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const sansBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdfDoc.embedFont(StandardFonts.Courier);

  return {
    pdfDoc,
    fonts: { serif, serifBold, sans, sansBold, mono },
  };
}

async function buildCognitiveStudyPdf() {
  const title = 'Cognitive Study Methods: Active Encoding and Retention';
  const { pdfDoc, fonts } = await createBaseDoc(
    title,
    'Rulmark Academic Press',
  );
  const pages = [
    pdfDoc.addPage([612, 792]),
    pdfDoc.addPage([612, 792]),
    pdfDoc.addPage([612, 792]),
    pdfDoc.addPage([612, 792]),
  ];

  {
    const p = pages[0];
    drawHeaderFooter(p, fonts, title, 1, 4);
    let y = 716;
    p.drawText('COGNITIVE SCIENCE PRIMER', {
      x: 56,
      y,
      size: 9,
      font: fonts.sansBold,
      color: ACCENT,
    });
    y -= 24;
    p.drawText('Cognitive Study Methods:', {
      x: 56,
      y,
      size: 22,
      font: fonts.serifBold,
      color: INK,
    });
    y -= 26;
    p.drawText('Active Encoding, Metacognition, and Retention', {
      x: 56,
      y,
      size: 16,
      font: fonts.serif,
      color: MUTED,
    });
    y -= 32;

    p.drawText('1. Why Passive Rereading Fails', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Most students begin exam preparation by rereading highlighted textbooks. Although familiarity rises quickly during a second pass, raw exposure creates an ephemeral sense of fluency rather than durable recall. Without deliberate retrieval, surface impressions attenuate within forty-eight hours.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 12;

    y = drawParagraph(
      p,
      'Effective study relies on metacognition: monitoring what you genuinely understand versus what merely looks familiar on the page. When readers pause to summarize a claim in their own words, they replace a shallow recognition heuristic with active structural verification.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 18;

    p.drawText('2. Salience, Attention, and Mental Schemas', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Attention acts as a selective gate. High salience cues such as contrast, personal questions, and explicit contradictions signal the hippocampus to prioritize an idea. Each new concept becomes durable when integrated into an existing schema rather than stored as an isolated fact.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 12;

    y = drawParagraph(
      p,
      'Digital distraction has become ubiquitous in modern reading environments. Checking notifications fragments working memory, forces repeated context switching, and prevents deep elaboration of complex arguments.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[1];
    drawHeaderFooter(p, fonts, title, 2, 4);
    let y = 716;
    p.drawText('3. Memory Consolidation and Retrieval Loops', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Memory consolidation stabilizes fragile synaptic traces into cortical networks over hours and sleep cycles. Active recall accelerates consolidation by forcing the brain to reconstruct pathways from sparse cues.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 18;

    p.drawRectangle({
      x: 56,
      y: 430,
      width: 500,
      height: 175,
      color: PAPER_BOX,
      borderColor: RULE,
      borderWidth: 1,
    });
    p.drawText('Figure 1.1: Active Consolidation Pipeline', {
      x: 72,
      y: 584,
      size: 10,
      font: fonts.sansBold,
      color: MUTED,
    });

    const boxes = [
      { x: 74, label: '1. Encoding', sub: 'Focused reading' },
      { x: 200, label: '2. Elaboration', sub: 'Own-word notes' },
      { x: 326, label: '3. Retrieval', sub: 'Spaced recall' },
      { x: 452, label: '4. Schema', sub: 'Long-term map' },
    ];
    for (const box of boxes) {
      p.drawRectangle({
        x: box.x,
        y: 486,
        width: 96,
        height: 54,
        color: rgb(1, 1, 1),
        borderColor: SLATE,
        borderWidth: 1.2,
      });
      p.drawText(box.label, {
        x: box.x + 10,
        y: 518,
        size: 9.5,
        font: fonts.sansBold,
        color: INK,
      });
      p.drawText(box.sub, {
        x: box.x + 10,
        y: 502,
        size: 8.5,
        font: fonts.sans,
        color: MUTED,
      });
    }
    drawArrow(p, 170, 513, 200, 513);
    drawArrow(p, 296, 513, 326, 513);
    drawArrow(p, 422, 513, 452, 513);
    p.drawLine({
      start: { x: 500, y: 486 },
      end: { x: 500, y: 456 },
      thickness: 1,
      color: ACCENT,
    });
    p.drawLine({
      start: { x: 500, y: 456 },
      end: { x: 122, y: 456 },
      thickness: 1,
      color: ACCENT,
    });
    drawArrow(p, 122, 456, 122, 486, ACCENT);
    p.drawText('Feedback updates prior knowledge cues', {
      x: 218,
      y: 444,
      size: 8.5,
      font: fonts.sans,
      color: ACCENT,
    });

    y = 398;
    p.drawText('4. Elaboration and Mnemonic Anchors', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Elaboration connects new terminology to concrete examples, causal mechanisms, and visual diagrams. When factual lists resist narrative structure, a concise mnemonic provides a reliable retrieval scaffold until conceptual fluency develops.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 12;

    y = drawParagraph(
      p,
      'Do not highlight whole paragraphs. Mark only key claims, definitions, and open questions so each color retains clear semantic meaning when reviewing weeks later.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[2];
    drawHeaderFooter(p, fonts, title, 3, 4);
    let y = 716;
    p.drawText('5. Interleaving, Calibration, and Transfer', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Blocked practice feels smooth because every problem uses the same template, yet it degrades discrimination between problem types. Interleaving mixes related methods within a single session, forcing the learner to select an appropriate strategy before computing.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 14;

    y = drawParagraph(
      p,
      'Calibration improves when students predict their quiz score before checking solutions. Over time, explicit prediction reduces overconfidence, exposes subtle interference between similar concepts, and strengthens transfer to unfamiliar exam problems.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 20;

    p.drawText('6. Marginal Annotation Discipline', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Treat margin notes as compact synthesis prompts. Record why an assumption matters, which counterexample challenges a theorem, or which vocabulary term needs deeper lookup. High-signal annotation turns every PDF into an interrogable study artifact.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[3];
    drawHeaderFooter(p, fonts, title, 4, 4);
    let y = 716;
    p.drawText('7. Weekly Spaced Review Cadence', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;

    y = drawParagraph(
      p,
      'Establish a predictable weekly cadence: review session notes within twenty-four hours, test recall from blank paper at day three, and synthesize cross-chapter concept maps at day seven.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 18;

    const checklist = [
      'Day 0: Read with active questions; mark definitions and claims sparingly.',
      'Day 1: Review vocabulary entries and write one-sentence summaries.',
      'Day 3: Reconstruct the argument structure without looking at the source.',
      'Day 7: Link highlights onto a spatial study board to test conceptual synthesis.',
    ];
    for (const item of checklist) {
      p.drawRectangle({
        x: 62,
        y: y - 2,
        width: 8,
        height: 8,
        borderColor: ACCENT,
        borderWidth: 1,
      });
      y = drawParagraph(p, item, 80, y, 470, fonts.sans, 10.5, 16);
      y -= 8;
    }
  }

  const bytes = await pdfDoc.save();
  const path = resolve(outDir, '01-cognitive-study-methods.pdf');
  writeFileSync(path, bytes);
  return { name: '01-cognitive-study-methods.pdf', bytes: bytes.length };
}

async function buildDistributedSystemsPdf() {
  const title = 'Distributed Systems Notes: Consensus and Flow Control';
  const { pdfDoc, fonts } = await createBaseDoc(
    title,
    'Rulmark Systems Group',
  );
  const pages = Array.from({ length: 5 }, () => pdfDoc.addPage([612, 792]));

  {
    const p = pages[0];
    drawHeaderFooter(p, fonts, title, 1, 5);
    let y = 716;
    p.drawText('SYSTEMS ARCHITECTURE NOTES', {
      x: 56,
      y,
      size: 9,
      font: fonts.sansBold,
      color: SLATE,
    });
    y -= 24;
    p.drawText('Distributed Systems Notes', {
      x: 56,
      y,
      size: 22,
      font: fonts.serifBold,
      color: INK,
    });
    y -= 24;
    p.drawText('Failure Models, Consensus, and Backpressure', {
      x: 56,
      y,
      size: 15,
      font: fonts.serif,
      color: MUTED,
    });
    y -= 32;

    p.drawText('1. Partial Failure and Network Partitions', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;
    y = drawParagraph(
      p,
      'Unlike single-machine programs, distributed systems experience partial failure. A network partition can isolate a healthy node while leaving its peers reachable. Because asynchronous links offer no upper bound on packet latency, a silent peer may be crashed, overloaded, or merely delayed.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 14;
    y = drawParagraph(
      p,
      'State machines remain deterministic when every replica executes the exact same ordered log of commands. Replicating state across independent failure domains prevents a single disk or power loss from halting service.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[1];
    drawHeaderFooter(p, fonts, title, 2, 5);
    let y = 716;
    p.drawText('2. Quorums and Majority Replication', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;
    y = drawParagraph(
      p,
      'A quorum requires at least floor(N / 2) + 1 replicas to acknowledge an operation before it is considered durable. Because any two majority quorums intersect in at least one replica, later readers are guaranteed to observe the most recent committed state during replication.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 16;

    p.drawRectangle({
      x: 56,
      y: 440,
      width: 500,
      height: 155,
      color: PAPER_BOX,
      borderColor: RULE,
      borderWidth: 1,
    });
    p.drawText('Figure 2.1: Majority Quorum Write (N = 3, Q = 2)', {
      x: 72,
      y: 575,
      size: 10,
      font: fonts.sansBold,
      color: MUTED,
    });
    p.drawRectangle({
      x: 82,
      y: 492,
      width: 90,
      height: 44,
      color: rgb(1, 1, 1),
      borderColor: SLATE,
      borderWidth: 1.2,
    });
    p.drawText('Leader', {
      x: 106,
      y: 511,
      size: 10,
      font: fonts.sansBold,
      color: INK,
    });
    const peers = [
      { y: 536, label: 'Replica A (ACK)' },
      { y: 486, label: 'Replica B (ACK)' },
      { y: 446, label: 'Replica C (slow)' },
    ];
    for (const peer of peers) {
      p.drawRectangle({
        x: 340,
        y: peer.y,
        width: 140,
        height: 28,
        color: rgb(1, 1, 1),
        borderColor: RULE,
        borderWidth: 1,
      });
      p.drawText(peer.label, {
        x: 352,
        y: peer.y + 10,
        size: 9,
        font: fonts.sans,
        color: INK,
      });
      drawArrow(p, 172, 514, 340, peer.y + 14);
    }
  }

  {
    const p = pages[2];
    drawHeaderFooter(p, fonts, title, 3, 5);
    let y = 716;
    p.drawText('3. Idempotency and Serialization Guarantees', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;
    y = drawParagraph(
      p,
      'Retries are essential when packets drop, yet retrying a non-idempotent request can duplicate side effects such as double-charging an account. Idempotency ensures that repeating the same request with an identical key produces the exact same observable state as applying it once.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 14;
    y = drawParagraph(
      p,
      'Strict serialization orders concurrent transactions as if they executed sequentially in real time. Combined with monotonic epoch tokens, serialization prevents stale leaders from corrupting shared logs.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[3];
    drawHeaderFooter(p, fonts, title, 4, 5);
    let y = 716;
    p.drawText('4. Backpressure and Bounded Queues', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;
    y = drawParagraph(
      p,
      'When upstream producers emit events faster than downstream workers can drain them, unbounded buffers hide overload until memory exhausts. Backpressure propagates slowdowns upstream so senders throttle traffic or shed excess load gracefully.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 14;
    y = drawParagraph(
      p,
      'Adding randomized jitter to retry delays prevents synchronized thundering herds from overwhelming recovering replicas. Bounded queues preserve predictable tail latency under bursty workloads.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
  }

  {
    const p = pages[4];
    drawHeaderFooter(p, fonts, title, 5, 5);
    let y = 716;
    p.drawText('5. Verification and Resilience Checklist', {
      x: 56,
      y,
      size: 13,
      font: fonts.sansBold,
      color: INK,
    });
    y -= 20;
    y = drawParagraph(
      p,
      'Production distributed services validate invariants continuously using fault injection, deterministic simulation, and correlation identifiers across every RPC boundary.',
      56,
      y,
      500,
      fonts.serif,
      11.5,
      16.5,
    );
    y -= 16;
    const bullets = [
      'Enforce idempotency keys on all state-mutating endpoints.',
      'Bound every internal queue and expose explicit backpressure signals.',
      'Measure p95 and p99 latency separately from mean response time.',
      'Test asymmetric partitions and clock drift before production rollout.',
    ];
    for (const b of bullets) {
      y = drawParagraph(p, `- ${b}`, 66, y, 480, fonts.sans, 10.5, 16);
      y -= 6;
    }
  }

  const bytes = await pdfDoc.save();
  const path = resolve(outDir, '02-distributed-systems-notes.pdf');
  writeFileSync(path, bytes);
  return { name: '02-distributed-systems-notes.pdf', bytes: bytes.length };
}

async function buildTypographicGridPdf() {
  const title = 'Typographic Grid Guide: Proportion and Hierarchy';
  const { pdfDoc, fonts } = await createBaseDoc(
    title,
    'Rulmark Editorial Studio',
  );
  const pages = [
    pdfDoc.addPage([612, 792]),
    pdfDoc.addPage([612, 792]),
    pdfDoc.addPage([612, 792]),
  ];

  const col1X = 56;
  const col2X = 318;
  const colW = 238;

  {
    const p = pages[0];
    drawHeaderFooter(p, fonts, title, 1, 3);
    p.drawText('EDITORIAL LAYOUT HANDBOOK', {
      x: 56,
      y: 716,
      size: 9,
      font: fonts.sansBold,
      color: ACCENT,
    });
    p.drawText('Typographic Grid Guide', {
      x: 56,
      y: 690,
      size: 22,
      font: fonts.serifBold,
      color: INK,
    });
    p.drawLine({
      start: { x: 56, y: 676 },
      end: { x: 556, y: 676 },
      thickness: 1.2,
      color: INK,
    });

    let y1 = 648;
    p.drawText('1. Classical Proportion and Measure', {
      x: col1X,
      y: y1,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y1 -= 18;
    y1 = drawParagraph(
      p,
      'Editorial grids establish spatial proportion before a single paragraph is set. By dividing the page into harmonious modules separated by deliberate gutters, the reader perceives order effortlessly.',
      col1X,
      y1,
      colW,
      fonts.serif,
      10.5,
      15,
    );
    y1 -= 10;
    drawParagraph(
      p,
      'Line length, known as measure, directly controls reading fatigue. Columns spanning forty-five to seventy-two characters keep saccadic eye jumps crisp and reduce accidental line skipping.',
      col1X,
      y1,
      colW,
      fonts.serif,
      10.5,
      15,
    );

    let y2 = 648;
    p.drawText('2. Baseline Grids and Cadence', {
      x: col2X,
      y: y2,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y2 -= 18;
    y2 = drawParagraph(
      p,
      'A baseline grid locks lines across neighboring columns onto shared horizontal coordinates. Consistent baseline spacing produces an unmistakable visual cadence that makes dense academic prose feel calm.',
      col2X,
      y2,
      colW,
      fonts.serif,
      10.5,
      15,
    );
    y2 -= 10;
    drawParagraph(
      p,
      'Even when captions or callouts use a smaller type size, aligning their baselines to half-step increments preserves quiet equilibrium across the entire spread.',
      col2X,
      y2,
      colW,
      fonts.serif,
      10.5,
      15,
    );
  }

  {
    const p = pages[1];
    drawHeaderFooter(p, fonts, title, 2, 3);
    let y1 = 710;
    p.drawText('3. Visual Hierarchy and Contrast', {
      x: col1X,
      y: y1,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y1 -= 18;
    y1 = drawParagraph(
      p,
      'Hierarchy guides the eye from primary headings to supporting arguments without shouting. Effective contrast combines subtle shifts in weight, scale, and tracking rather than relying on heavy borders or saturated boxes.',
      col1X,
      y1,
      colW,
      fonts.serif,
      10.5,
      15,
    );

    let y2 = 710;
    p.drawText('4. Leading, Kerning, and Legibility', {
      x: col2X,
      y: y2,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y2 -= 18;
    drawParagraph(
      p,
      'Generous leading lets ascenders and descenders breathe cleanly across adjacent lines. Careful kerning in display headlines removes awkward gaps, maximizing legibility at both print and high-DPI display resolutions.',
      col2X,
      y2,
      colW,
      fonts.serif,
      10.5,
      15,
    );

    p.drawRectangle({
      x: 56,
      y: 360,
      width: 500,
      height: 195,
      color: PAPER_BOX,
      borderColor: RULE,
      borderWidth: 1,
    });
    p.drawText('Figure 3.1: Two-Column Grid Anatomy', {
      x: 72,
      y: 534,
      size: 10,
      font: fonts.sansBold,
      color: MUTED,
    });
    p.drawRectangle({
      x: 84,
      y: 388,
      width: 204,
      height: 126,
      color: rgb(1, 1, 1),
      borderColor: SLATE,
      borderWidth: 1,
    });
    p.drawRectangle({
      x: 324,
      y: 388,
      width: 204,
      height: 126,
      color: rgb(1, 1, 1),
      borderColor: SLATE,
      borderWidth: 1,
    });
    p.drawText('Column 1 (Measure)', {
      x: 132,
      y: 446,
      size: 9.5,
      font: fonts.sansBold,
      color: INK,
    });
    p.drawText('Gutter', {
      x: 292,
      y: 446,
      size: 8.5,
      font: fonts.sans,
      color: ACCENT,
    });
    p.drawText('Column 2 (Measure)', {
      x: 372,
      y: 446,
      size: 9.5,
      font: fonts.sansBold,
      color: INK,
    });
  }

  {
    const p = pages[2];
    drawHeaderFooter(p, fonts, title, 3, 3);
    let y1 = 710;
    p.drawText('5. Margins as Active Workspace', {
      x: col1X,
      y: y1,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y1 -= 18;
    drawParagraph(
      p,
      'Generous margins are never wasted space. In scholarly books, outer margins frame the text block, protect thumbs from obscuring words, and invite handwritten annotation directly beside the argument.',
      col1X,
      y1,
      colW,
      fonts.serif,
      10.5,
      15,
    );

    let y2 = 710;
    p.drawText('6. Paper Tone and Reader Comfort', {
      x: col2X,
      y: y2,
      size: 11.5,
      font: fonts.sansBold,
      color: INK,
    });
    y2 -= 18;
    drawParagraph(
      p,
      'Warm archival paper surfaces paired with deep charcoal ink reduce glare during extended study sessions. Clear alignment and quiet whitespace keep focus anchored on the author words.',
      col2X,
      y2,
      colW,
      fonts.serif,
      10.5,
      15,
    );
  }

  const bytes = await pdfDoc.save();
  const path = resolve(outDir, '03-typographic-grid-guide.pdf');
  writeFileSync(path, bytes);
  return { name: '03-typographic-grid-guide.pdf', bytes: bytes.length };
}

async function main() {
  const results = [
    await buildCognitiveStudyPdf(),
    await buildDistributedSystemsPdf(),
    await buildTypographicGridPdf(),
  ];
  const totalBytes = results.reduce((sum, item) => sum + item.bytes, 0);
  console.log('Generated sample PDFs:', results, `totalBytes=${totalBytes}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
