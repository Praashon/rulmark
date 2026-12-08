<div align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/assets/rulmark-logo-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/assets/rulmark-logo-light.svg" />
    <img alt="Rulmark" src="./docs/assets/rulmark-logo-light.svg" width="360" />
  </picture>

  <p><strong>Local-first PDF reading studio, Z-key annotation engine, offline lexicon, and spatial study board with optional self-hosted sync.</strong></p>

  <p>
    <img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-171613?style=flat-square" />
    <img alt="TypeScript 5.8" src="https://img.shields.io/badge/TypeScript-5.8-2962d9?style=flat-square" />
    <img alt="Node.js 22+" src="https://img.shields.io/badge/Node.js-22%2B-3d8a5e?style=flat-square" />
    <img alt="pnpm Monorepo" src="https://img.shields.io/badge/Workspace-pnpm-d4941e?style=flat-square" />
    <img alt="Local-First" src="https://img.shields.io/badge/Storage-OPFS%20%2B%20IndexedDB-3b74a8?style=flat-square" />
  </p>
</div>

---

## Overview

Rulmark is a high-throughput PDF reading and synthesis workspace designed for students, researchers, and engineers. It keeps raw PDF bytes, highlights, margin notes, page ink, vocabulary entries, and spatial study boards locally in browser storage so every document opens offline without an account.

When cross-device synchronization is desired, Rulmark connects to an optional Hono HTTP API backed by Drizzle ORM, Better Auth, and either SQLite (LibSQL) for single-node self-hosting or Neon Serverless Postgres for cloud deployments.

---

## Core Capabilities

### Storage & Streaming Engine
- **Sub-16 ms Document Switching**: Virtualized viewport (`@tanstack/react-virtual`), L1 page bitmap snapshots, and bounded `ImageBitmapLRU` caches with explicit GPU resource cleanup.
- **OPFS Byte-Range Streaming**: Reads slices on demand through `PDFDataRangeTransport` from the Origin Private File System (`opfs`), File System Access handles (`fs_handle`), or IndexedDB fallback blobs (`idb_blob`).
- **SHA-256 Deduplication & URL Deep Linking**: Fingerprints ingested PDFs by head/tail byte slices and length to prevent duplicates, and synchronizes `?doc=<uuid>&p=<page>` into browser history for reliable reload restoration and deep links.

### Smooth Zoom & Editorial Highlighting
- **Zero-Jump Anchored PDF Zoom**: Deterministic scroll math (`readerZoomMath.ts`) preserves the active page and fractional viewport offset across zoom changes and split-pane resizes, combining 60fps CSS scaling with debounced HiDPI PDF.js rasterization.
- **Z-Key State Machine**: Hold or toggle `Z` to paint character-exact text highlights or sweep across existing marks to peel them off cleanly.
- **Six Curated Swatches**: Warm Amber (`#D4941E`), Sage (`#3D8A5E`), Terracotta Rose (`#C85A53`), Slate Blue (`#3B74A8`), Ochre Sand (`#A8794A`), and Seafoam Mint (`#368F82`), plus custom hex swatches, semantic labels, blend modes, area crops, and Markdown notes.
- **Paper & Ink Themes**: Paper, Sepia, Ink, and High Contrast themes with smart dark-mode canvas inversion that preserves exact highlight swatch colors.

### Page Ink & Spatial Study Board
- **Cursor-Anchored Board Zoom**: `Ctrl/Cmd + Wheel` over the Study Board smoothly zooms around the cursor coordinates without triggering browser zoom or shifting the adjacent PDF viewport.
- **Page-Anchored Vector Ink**: Freehand strokes, lines, arrows, rectangles, ellipses, and text annotations rendered in normalized coordinates via Rough.js.
- **Spatial Study Board**: Infinite pan-and-zoom split or full-screen canvas for arranging highlight excerpts, vocabulary cards, sticky notes, image crops, and vector connectors.
- **Single-Source Shortcut Ownership**: Reader, Page Ink, and Study Board tools read from one customizable shortcut map with conflict detection badges and one-click reset to defaults.
- **Read-Only Board Share Links & Collection Exports**: Share boards via offline snapshot URLs (`#share-snapshot=...`) or server-backed revocable links (`/app/?share=...`), and batch export collections as Markdown, JSON, or BibTeX citation packs.

### Offline Instant Define & Vocabulary Bank
- **Three-Depth Lexicon**: Switch definitions between `one_word`, `concise`, and `comprehensive` depths from a bundled offline core dictionary (`core-dict.json`) with morphological lemmatization and optional online fallback.
- **Spaced Repetition Review**: SM-2 flashcard scheduler built directly from vocabulary entries and annotated highlights, syncing review state across devices.
- **Personal Mastery Tracking**: Save terms with phonetics, parts of speech, synonyms, examples, user notes, and mastery states (`new`, `learning`, `mastered`).
- **Client-Side Search**: Full-text search and `Cmd/Ctrl + K` command palette powered by MiniSearch across documents, highlights, notes, and vocabulary.

### Delta Sync & Encrypted Blob Storage
- **Cursor-Based Delta Feed**: Monotonic per-user `syncVersion` cursor pagination across all 11 synced entity types (`document`, `collection`, `document_collection`, `bookmark`, `reading_session`, `highlight`, `vocab_entry`, `page_drawing`, `study_board`, `flashcard_review`, `settings`).
- **Encrypted Remote PDF Blobs**: Client-side PBKDF2-SHA256 + AES-256-GCM PDF encryption before uploading via S3/R2 SigV4 presigned URLs or signed local blob endpoints.
- **Last-Write-Wins & Tombstones**: Deterministic conflict reporting (`clientUpdatedAt >= existing.updatedAt`) and soft-delete tombstone resurrection for undo workflows.

---

## System Architecture

```mermaid
flowchart LR
  subgraph Client["Browser Workspace (@rulmark/web)"]
    Landing["Kinetic Showcase (/)"]
    App["Reader & Study Studio (/app/)"]
    PDFJS["PDF.js + ImageBitmapLRU"]
    Rough["Rough.js Ink & Study Board"]
    IDB["Dexie IndexedDB + OPFS + MiniSearch"]
    SyncEngine["Delta Sync Queue (LWW + Tombstones)"]
  end

  subgraph Shared["@rulmark/shared"]
    Contracts["Zod Schemas, Palette & Defaults"]
  end

  subgraph Server["Optional Sync API (@rulmark/api)"]
    Hono["Hono HTTP Server (/api/*)"]
    Auth["Better Auth (Email/Password + GitHub OAuth)"]
    SyncAPI["/api/sync, /api/blobs & /api/shares"]
    Drizzle["Drizzle ORM Dual-Driver Layer"]
  end

  subgraph DB["Persistence"]
    SQLite["SQLite / LibSQL (Local & Docker)"]
    Neon["Neon Serverless Postgres (Cloud)"]
  end

  App --> PDFJS
  App --> Rough
  App --> IDB
  App --> SyncEngine
  Client -.-> Contracts
  Server -.-> Contracts
  SyncEngine -- "HTTPS + Session Cookie" --> Hono
  Hono --> Auth
  Hono --> SyncAPI
  Auth --> Drizzle
  SyncAPI --> Drizzle
  Drizzle -- "DATABASE_DRIVER=sqlite" --> SQLite
  Drizzle -- "DATABASE_DRIVER=postgres" --> Neon
```

### Client Storage Tiers

| Tier | Backing Store | Responsibility |
| --- | --- | --- |
| **L1 Volatile Cache** | In-memory `ImageBitmapLRU` | Bounded page bitmaps and quick-switch page snapshots |
| **L2 Structured Index** | IndexedDB (`Dexie`) | Document metadata, highlights, notes, vocabulary, boards, sync outbox, and blob fallback |
| **L3 Raw Binary Storage** | OPFS / File System Handles | Raw PDF byte streams, page snapshots, thumbnails, and area highlight crops |

---

## Repository Structure

```text
.
├── .github/workflows/ci.yml      # Workspace typecheck, test, and build pipeline
├── apps/
│   ├── api/                      # Hono + Drizzle + Better Auth optional sync backend
│   │   ├── src/
│   │   │   ├── db/               # SQLite & Postgres schemas, dual-driver client, sync store
│   │   │   ├── routes/           # /api/sync, /api/blobs, and /api/shares endpoints
│   │   │   ├── storage/          # Local signed blob storage and S3/R2 SigV4 helper
│   │   │   ├── app.ts            # Hono router, CORS, health, and Better Auth mount
│   │   │   ├── auth.ts           # Better Auth configuration
│   │   │   └── index.ts          # Node server entrypoint
│   │   ├── Dockerfile
│   │   └── drizzle.config.ts
│   └── web/                      # Vite MPA frontend (landing page + /app/ studio)
│       ├── app/index.html        # Reader workspace entry HTML
│       ├── index.html            # Kinetic scroll showcase entry HTML
│       ├── public/               # Sample PDFs, core-dict.json, favicon, stack SVG icons
│       ├── scripts/              # PDF.js worker copier, dictionary & sample PDF generators
│       └── src/
│           ├── app/              # React workspace (board, components, engine, highlighting, storage, store, study, workers)
│           ├── landing/          # Vanilla TS scroll stage, cursor field, and live desk controller
│           └── styles/           # Shared design tokens
├── docs/assets/                  # Adaptive light/dark SVG brand logos
├── packages/
│   └── shared/                   # Shared Zod contracts, blob schemas, palette presets, and default settings
├── docker-compose.yml            # Production Caddy + Hono + SQLite stack
├── package.json                  # Root workspace scripts and verification gate
├── pnpm-workspace.yaml
└── tsconfig.base.json            # Strict TypeScript compiler configuration
```

---

## Keyboard Shortcuts

All defaults live in `packages/shared/src/settings.ts` (`DEFAULT_KEYBINDINGS`) with zero duplicate bindings and full live customization with conflict badges in Settings:

| Action | Default Key | Scope |
| --- | --- | --- |
| Highlight selection (or toggle/erase by Z-key mode) | `Z` | Reader |
| Erase highlight | `E` | Reader |
| Instant define selected term | `D` | Reader |
| Add or edit highlight note | `N` | Reader |
| Area highlight selection | `A` | Reader |
| Peek highlight color swatches | `O` | Reader |
| Toggle Page Ink mode | `I` | Reader |
| Toggle Table of Contents | `T` | Reader |
| Toggle Zen mode | `F` | Reader |
| Open Study Board | `W` | Reader |
| Next / Previous page | `Right Arrow` / `Left Arrow` | Reader |
| Zoom in / Zoom out / Fit width | `=` / `-` / `0` | Reader |
| Ink tools: Pen / Arrow / Line / Rect / Ellipse / Text / Eraser | `P` / `A` / `L` / `R` / `O` / `T` / `E` | Page Ink |
| Board tools: Select / Pan / Pen / Rect / Ellipse / Arrow / Line / Text / Sticky / Eraser | `V` / `H` / `P` / `R` / `O` / `A` / `L` / `T` / `S` / `E` | Study Board |
| Search document and annotations | `Cmd/Ctrl + F` | Global |
| Command palette | `Cmd/Ctrl + K` | Global |

---

## Quick Start

### Prerequisites

- **Node.js** 22+
- **pnpm** 9+ (or 10+)

### Local Development

```bash
cp .env.example .env
pnpm install
pnpm dev
```

This starts both workspace dev servers in parallel:
- **Web App (`@rulmark/web`)**: `http://localhost:5173` (workspace at `http://localhost:5173/app/`)
- **Sync API (`@rulmark/api`)**: `http://localhost:8787` (auto-bootstraps SQLite at `apps/api/data/rulmark.db`)

### Verification Gate

Run the full typecheck, unit/DOM/API test suites, and production build:

```bash
pnpm verify:gate
```

Individual commands:

```bash
pnpm typecheck
pnpm test
pnpm build
```

---

## Configuration

Environment variables for `@rulmark/api` (see `.env.example`):

| Variable | Default | Description |
| --- | --- | --- |
| `DATABASE_DRIVER` | `sqlite` | Persistence driver (`sqlite` or `postgres`) |
| `DATABASE_URL` | `file:./data/rulmark.db` | LibSQL file/remote URL or Postgres connection string |
| `BETTER_AUTH_SECRET` | `change-me-in-production-min-32-chars` | Secret used by Better Auth to sign session tokens (32+ chars in production) |
| `BETTER_AUTH_URL` | `http://localhost:8787` | Public base URL of the authentication & sync API |
| `WEB_ORIGIN` | `http://localhost:5173` | Comma-separated list of allowed CORS origins |
| `GITHUB_CLIENT_ID` | `""` | Optional GitHub OAuth client ID |
| `GITHUB_CLIENT_SECRET` | `""` | Optional GitHub OAuth client secret |
| `PORT` | `8787` | HTTP server port for `@rulmark/api` |
| `BLOB_STORAGE_DIR` | `./data/blobs` | Directory for encrypted local blob storage when S3/R2 is not configured |
| `S3_ENDPOINT` | `""` | Optional S3-compatible or Cloudflare R2 endpoint URL for presigned PDF blob uploads |
| `S3_BUCKET` | `""` | Optional S3/R2 bucket name |
| `S3_REGION` | `auto` | S3/R2 signing region |
| `S3_ACCESS_KEY_ID` | `""` | Optional S3/R2 access key ID |
| `S3_SECRET_ACCESS_KEY` | `""` | Optional S3/R2 secret access key |

---

## Deployment

### Docker Self-Hosting

Run the full production stack (Caddy serving the built Vite MPA and reverse-proxying `/api/*` to the Hono API with persistent SQLite storage):

```bash
BETTER_AUTH_SECRET="$(openssl rand -hex 32)" docker compose up --build -d
```

Open `http://localhost:8080`. SQLite data is persisted in the `rulmark_data` volume mounted at `/app/apps/api/data`.

To enable GitHub OAuth, provide `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` in `.env` and set your GitHub OAuth callback URL to `<BETTER_AUTH_URL>/api/auth/callback/github`.

### Cloud Deployment (Cloudflare Pages + Neon Postgres)

1. **Provision Neon Postgres**:
   Create a database project at Neon, copy the pooled `DATABASE_URL` (`postgresql://...?sslmode=require`), and push the PostgreSQL schema:
   ```bash
   DATABASE_DRIVER=postgres DATABASE_URL="postgresql://..." pnpm --filter @rulmark/api exec drizzle-kit push
   ```
2. **Deploy `@rulmark/api`**:
   Deploy `apps/api/Dockerfile` to your container host with `DATABASE_DRIVER=postgres`, `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, and `WEB_ORIGIN` configured.
3. **Deploy `@rulmark/web` to Cloudflare Pages**:
   - **Build command**: `pnpm install --frozen-lockfile && pnpm --filter @rulmark/web build`
   - **Build output directory**: `apps/web/dist`
   - Configure the API base URL in the workspace Sync settings, or route `/api/*` through a reverse proxy to your API origin.

---

## HTTP API Reference

| Method & Path | Description |
| --- | --- |
| `GET /api/health` | Returns service health, active `driver` (`sqlite` or `postgres`), and API version |
| `ALL /api/auth/*` | Better Auth endpoints (email/password sign-up, sign-in, sessions, and optional GitHub OAuth) |
| `POST /api/sync/push` | Authenticated batch mutation endpoint validated via `@rulmark/shared` Zod schemas; returns accepted versions, LWW conflicts, and updated cursor |
| `GET /api/sync/pull` | Authenticated delta feed (`?sinceVersion=0&limit=500`) across all 11 synced entity types |
| `POST /api/blobs/presign-upload` | Authenticated presigned PUT generator for encrypted PDF blobs (S3/R2 SigV4 or signed local URL) |
| `GET /api/blobs/:documentId/presign-download` | Authenticated presigned GET generator returning ciphertext URL, IV, and PBKDF2 salt |
| `DELETE /api/blobs/:documentId` | Authenticated encrypted PDF blob metadata and object removal |
| `POST /api/shares` | Authenticated creation of a revocable read-only study board share link |
| `GET /api/shares/:shareId` | Public read-only study board snapshot endpoint (returns `410` when revoked or expired) |
| `DELETE /api/shares/:shareId` | Authenticated revocation of a study board share link |

---

## Engineering Standards

- **Strict TypeScript**: `strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `noFallthroughCasesInSwitch`, and `forceConsistentCasingInFileNames` enforced in `tsconfig.base.json`.
- **Shared Runtime Validation**: Every API payload and local persistence record shares typed Zod schemas in `@rulmark/shared`.
- **Isolated Vendor Chunking**: Vite production builds separate `pdfjs-dist`, React, state/storage libraries, and vector/icon libraries into cacheable vendor chunks.
- **Automated CI**: `.github/workflows/ci.yml` executes `pnpm typecheck`, `pnpm test`, and `pnpm build` on every push and pull request targeting `main`.

---

## Roadmap

### v1.0 (Completed)
- Local-first PDF library with OPFS byte-range streaming, URL `?doc=<uuid>&p=<page>` state, and IndexedDB metadata.
- Z-key semantic highlighting, area crops, margin notes, and Rough.js page ink.
- Smooth anchored PDF zoom and cursor-anchored Study Board zoom with customizable conflict-checked shortcuts.
- Offline three-depth Instant Define lexicon, vocabulary bank, and spatial study board.
- Optional self-hosted or Neon Postgres sync API with Better Auth and tombstone resurrection.

### v1.5 (Completed)
- Encrypted remote PDF blob sync (client-side AES-256-GCM with S3/R2 SigV4 presigned uploads and signed local fallback).
- Spaced repetition SM-2 flashcard review mode built directly from vocabulary entries and highlights.
- Collection-level BibTeX, Markdown, and JSON batch export packs.
- Read-only study board share links (server-hosted revocable snapshots and offline URL snapshots).

---

## License

[MIT](./LICENSE)
