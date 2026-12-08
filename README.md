<div align="center">
  <img src="docs/assets/logo.png" alt="Localness logo" width="120" />
  <h1>Localness</h1>
  <p><strong>The step before your TMS: tag UI screenshots, own your i18n keys, hand off clean source text.</strong></p>
  <p>
    <img alt="Nuxt 4" src="https://img.shields.io/badge/Nuxt-4-00DC82?logo=nuxt&logoColor=white" />
    <img alt="Vue 3" src="https://img.shields.io/badge/Vue-3-4FC08D?logo=vuedotjs&logoColor=white" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white" />
    <img alt="Prisma" src="https://img.shields.io/badge/Prisma-SQLite-2D3748?logo=prisma&logoColor=white" />
    <img alt="Docker" src="https://img.shields.io/badge/Docker-self--hosted-2496ED?logo=docker&logoColor=white" />
    <img alt="License: Elastic 2.0" src="https://img.shields.io/badge/License-Elastic%202.0-005571" />
  </p>
  <p><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>
</div>

---

## What is Localness?

Localness is the step **before** a translation management system (TMS). Source text comes from
many places: UI design, product managers, copywriters, operations, developers, and third
parties. Localness collects it, manages it in one place, and hands it to your TMS. It is built
for the people who produce source text, not for translators.

Most localization pain starts before translation: source text arrives scattered across design
files, spreadsheets, chat threads, code and other systems; keys are named inconsistently, the
same sentence lives under three keys, and translators get text with no idea where it appears.
Localness fixes that end of the pipeline, then hands the source text to whichever TMS you
already use and brings the translations back for developers.

```mermaid
flowchart LR
    D["🎨 Designers<br/>Figma frames · UI screenshots"]
    PM["📝 Product · copy · ops<br/>Spreadsheets · inline edits"]
    DEVIN["💻 Developers<br/>Locale files"]
    X["🔌 Third parties<br/>Other systems"]
    subgraph L["Localness"]
        direction TB
        T["Tag regions<br/>on screenshots"]
        K["Collect, name, dedupe &<br/>check i18n keys"]
        P["Publish<br/>source text"]
        T --> K --> P
    end
    G[("Git repository")]
    TMS["🌐 Your TMS<br/>LILT · Crowdin · Lokalise · Phrase<br/><i>translators · review · TM</i>"]
    DEV["💻 Developers<br/>Export · Delivery API · MCP<br/>CLI · Agent Skills · VS Code"]

    D -->|Figma plugin · upload| T
    PM -->|import · edit| K
    DEVIN -->|CLI push| K
    X -->|write API| K
    P -->|push source| G
    G <-->|TMS Git connector| TMS
    G -->|pull translations| K
    L --> DEV

    classDef ext fill:#1f2937,stroke:#6b7280,color:#e5e7eb
    classDef core fill:#064e3b,stroke:#10b981,color:#ecfdf5
    class D,PM,DEVIN,X,TMS,DEV,G ext
    class T,K,P core
```

### What it does

At its core, Localness binds three facts together:

1. **What an i18n key is called** — a stable, namespaced identifier (e.g. `common.submit`).
2. **Where it appears** — a region drawn directly on a real UI screenshot.
3. **What it says** — the source text, plus the translations that come back from your TMS.

A **Page** is a UI screenshot uploaded to a project. On that screenshot you draw **Tags** —
rectangles around real UI elements. Each tag carries an **i18n key**, and the key holds one
text value per configured locale. Everything else serves that binding:

- **For designers** — capture a Figma frame as a page with the Figma plugin, or upload a
  screenshot and pick strings with OCR; every string keeps its visual context. Preview
  translations back in Figma to spot text that no longer fits.
- **For product, copy and operations** — import source text from spreadsheets, or write and
  edit it directly in the Translations table. It goes through the same key governance as
  everything else.
- **For third parties** — other systems write source text through the delivery API's write
  surface with a personal access token.
- **Key governance** — AI-assisted naming, naming rules, duplicate and consistency checks,
  release labels.
- **Hand-off** — Git sync pushes source text to the repository your TMS watches and pulls
  translations back, with preview, three-way merge, and conflict cards.
- **For developers** — push and pull locale files with the `localness` CLI, a VS Code
  extension, Agent Skills that teach coding agents the workflow, export to XLSX/JSON, a
  token-protected delivery API, and an MCP server for AI coding agents.

### What it is not

- **Not a TMS.** No translator workbench, task assignment, review workflow, translation
  memory, or per-word billing. Those belong to your TMS; Localness integrates with it instead
  of replacing it.
  **No TMS yet?** Point Git sync's one-file-per-locale layout straight at your app's locale
  directory and translate in the key table (with AI pre-translation). For a small team,
  Localness then works as a lightweight TMS on its own.
- **Not a headless CMS.** It models pages, tags, keys, locales, and releases — nothing else.
- **Not a screenshot gallery.** A screenshot without tags and keys is only a starting point.

### Draft vs. Published

Every text value has two layers. Editing writes to a **draft**; an explicit publish action
snapshots the draft into the **published** layer, which is what exports, the delivery API,
and MCP tools read. As long as you don't unpublish, you can keep editing drafts without changing what consumers already see.

**Unpublish takes the text offline; it is not a draft edit.** It clears the published layer instead of restoring an
earlier version, so the key disappears from exports, the delivery API, and MCP until you
publish it again.

## Features

- 📸 **Screenshot-first workflow** — upload UI screenshots as Pages and annotate them in a
  canvas editor built on [Leafer UI](https://www.leaferjs.com/): draw, resize, move, lock,
  and reorder tags with undo/redo support.
- 🖌️ **Figma plugin** (`localness-plugin`) — **Capture** turns a top-level Figma
  frame into a page: its screenshot, one tag per text layer, and the source text, matched to
  existing keys (new or unnamed keys get a placeholder you can rename later). Re-capturing
  updates the page and publishes changed source text. **Preview** lays out published
  translations next to your frames, one row per language, and flags layers that may overflow.
  A project and release bar scopes everything to one project and release label. Connects
  through the delivery API with a personal access token (Read & write for Capture); the
  instance must be served over HTTPS and answer CORS on `/api/v1/**`. Use a plugin version
  whose major version matches your instance.
- 🛠️ **Developer tooling** (`localness-tools`) — a typed SDK (`@localness/sdk`), the
  `localness` CLI (`@localness/cli`) and a VS Code extension, all driven by a shared
  `localness.config.json`. See [Developer tooling](#developer-tooling).
- 🔤 **OCR assist** — recognize text inside a tag region ([OCR.Space](https://ocr.space/) API)
  and prefill the source text.
- 🤖 **AI-assisted key naming** — suggest i18n key names from the tag's context via any
  OpenAI-compatible endpoint, with per-feature configuration overrides.
- 🌐 **Key table** — a key list read by name and source text, with per-locale coverage dots,
  and an inspector beside it: screenshot context, source, every translation (autosaved),
  releases and Git sync. Bulk publish, import, and AI naming for placeholder keys.
- 🧹 **Consistency checks** (Plus) — scan a project for duplicate source text under different
  keys, translations whose placeholders, numbers, or tags no longer match the source, style
  issues, and orphan keys; fix them from a review drawer.
- 🏷️ **Releases** — version-like labels (e.g. `v1.3`, `sprint-12`) assigned to keys for
  filtering across the translations table, export, and the delivery API.
- 📦 **Export** — download XLSX (including a painted preview sheet of tags on the source
  screenshots) or JSON (flat, or structured for your i18n framework).
- 🔁 **Git Sync (TMS hand-off)** — push source text to the Git repository your TMS reads,
  and pull translations back, with preview, three-way merge, and UI-based conflict
  resolution. Ships with a LILT batch layout and a generic "one JSON per locale" layout, which
  can also point straight at your app's locale directory when there is no TMS; more layouts
  can be added as adapters (see
  [`server/libs/git-sync/README.md`](server/libs/git-sync/README.md)).
- 👥 **Teams & permissions** — teams with invite codes, owner/editor/viewer roles, and
  per-project owners.
- 🔌 **Delivery API & MCP** — a `v1` API (`projects` / `meta` / `locales/:locale` / `bundle`,
  plus a write surface a design tool imports frames through) protected by personal access
  tokens, plus an MCP server so AI coding agents can query keys directly.
- 🧩 **Skills** — attach project knowledge packages that AI agents consume through the API/MCP.
- 🔔 **Notifications** — in-app notifications for team invitations and collaboration events.
- 🔐 **Authentication** — local username/password accounts (scrypt-hashed), with optional
  Atlassian OAuth restricted by an email-domain allowlist.
- 🗄️ **Pluggable image storage** — keep uploaded screenshots on a local volume, or use
  Qiniu Cloud OSS.
- 🌙 **Dark-first UI** — built with Nuxt UI and Tailwind CSS 4.

## Tech Stack

| Layer      | Technology                                                             |
| ---------- | ---------------------------------------------------------------------- |
| Framework  | Nuxt 4 (Vue 3, TypeScript) + Nitro server                              |
| UI         | Nuxt UI, Tailwind CSS 4, motion-v, Leafer UI canvas                    |
| State      | Pinia                                                                  |
| Database   | SQLite via Prisma 7 + better-sqlite3                                   |
| Auth       | nuxt-auth-utils (session + scrypt), optional Atlassian OAuth 2.0 (3LO) |
| Validation | zod (shared schemas between client and server)                         |
| Tests      | Vitest (unit + API)                                                    |
| Packaging  | pnpm workspaces, Docker (single container + one volume)                |

## Project Structure

```text
app/                  Nuxt application (pages, components, composables, stores, editor core)
server/               Nitro backend
  api/                REST endpoints (pages, tags, translations, teams, projects, v1 delivery)
  routes/             Auth routes, file upload, MCP endpoint
  helper/             Access control, tokens, i18n, releases, git-sync helpers
  libs/               Prisma client, OCR, AI agents, git-sync engine, storage drivers
shared/               Types, constants, zod schemas and utils shared by app and server
prisma/               SQLite schema and migrations
test/                 Vitest unit tests and API tests
docker/               Docker entrypoint and deployment guide
docs/run-book/        Full product manual (Chinese)
runtime/              Data directory: SQLite database and local uploads
```

## Getting Started (local development)

**Prerequisites:** Node.js ≥ 22 (see `package.json` `engines`) and pnpm 10
(`corepack enable && corepack install`).

```bash
# Install dependencies
pnpm install

# Prepare the database (SQLite file under runtime/db)
pnpm exec prisma generate
pnpm exec prisma migrate deploy

# Start the dev server on http://localhost:3000
pnpm dev
```

There is **no public signup** — the first user and every later user are created from the CLI:

```bash
pnpm register
```

## Scripts

| Command            | Description                                         |
| ------------------ | --------------------------------------------------- |
| `pnpm dev`       | Start the Nuxt dev server                           |
| `pnpm build`     | Production build                                    |
| `pnpm preview`   | Preview the production build locally                |
| `pnpm lint:fast` | oxlint (about a second)                             |
| `pnpm lint`      | ESLint (Vue templates, formatting)                  |
| `pnpm typecheck` | TypeScript 7 for server/shared/node + vue-tsc for app, from the generated `.nuxt` tsconfigs |
| `pnpm typecheck:full` | `nuxt typecheck` (runs `nuxt prepare` first; use after changing `nuxt.config`, modules or the Prisma schema) |
| `pnpm test`      | Unit tests (Vitest)                                 |
| `pnpm test:api`  | API tests (boots a full Nuxt instance on `:4000`) |
| `pnpm register`  | Create a user account from the CLI                  |

CI (GitHub Actions) gates on `pnpm test` and `pnpm typecheck:full`.

`pnpm dev` does not apply migrations; run `pnpm exec prisma migrate deploy` first. Use
`migrate deploy`, not `migrate dev`, which asks to reset the database.

## Deployment (Docker)

Docker is the only supported deployment path: a single container plus one volume
(`/app/runtime`), which holds the SQLite database and — with the `LOCAL` storage engine —
the uploaded screenshots. **Losing the volume loses the data.**

```bash
# Next to docker-compose.yml:
cp .env.docker.example .env.docker
# edit .env.docker — NUXT_SESSION_PASSWORD (32+ chars) is mandatory

docker compose pull
docker compose up -d
docker compose logs -f localness     # migrations run before the server starts

# Create the first account
docker compose exec localness tsx scripts/register.ts
```

- The entrypoint runs `prisma migrate deploy` on every boot (idempotent).
- Health check: `curl localhost:13000/api/health` → `{"ok":true,"db":true,...}`.
- Pin a release instead of `latest`:
  `LOCALNESS_IMAGE=huacc/localness:0.5.2 docker compose up -d`
- Images are published to Docker Hub (`huacc/localness`) by pushing a semver git tag.

The full deployment guide — upgrades via `update.sh`, backup/restore, AI prompt mounts,
Atlassian OAuth setup — lives in [`docker/README.md`](docker/README.md).

## Configuration

All configuration is environment-based; in Docker it comes from `.env.docker`
(never baked into the image). Highlights (full list in
[`.env.docker.example`](.env.docker.example)):

| Variable                                           | Purpose                                                           |
| -------------------------------------------------- | ----------------------------------------------------------------- |
| `NUXT_SESSION_PASSWORD`                          | **Required.** Session sealing secret, 32+ chars             |
| `NUXT_SALT_SIZE`                                 | scrypt salt size — also a build arg; do not change after go-live |
| `DATABASE_URL`                                   | SQLite file URL (default `file:/app/runtime/db/localness.db`)   |
| `PORT`                                           | Listen port (default `13000`)                                   |
| `NUXT_PUBLIC_OSS_ENGINE`                         | `LOCAL` or `QINIU` screenshot storage                         |
| `NUXT_PUBLIC_OSS_BASE_URL`                       | Public base URL for images (`/upload/` for LOCAL)               |
| `NUXT_QINIU_*`                                   | Qiniu OSS credentials, bucket and domain                          |
| `NUXT_OPENAI_API_KEY` / `BASE_URL` / `MODEL` | Shared OpenAI-compatible endpoint for AI features                 |
| `NUXT_OPENAI_I18N_KEY_*`                         | Per-feature overrides for the key-naming AI                       |
| `NUXT_OCR_API_KEY` / `NUXT_OCR_API_URL`        | OCR.Space configuration                                           |
| `NUXT_PUBLIC_OCR_PROVIDER`                       | `ocrspace` (default) or `paddlex`                                 |
| `NUXT_OCR_PADDLEX_URL` / `NUXT_OCR_PADDLEX_KEY`  | Self-hosted PaddleX OCR (`POST /ocr`), used when provider is `paddlex` |
| `NUXT_OAUTH_ATLASSIAN_*`                         | Optional Atlassian OAuth client                                   |
| `NUXT_ATLASSIAN_ALLOWED_EMAIL_DOMAINS`           | Email-domain allowlist — empty means deny everyone               |

## API & MCP for Consumers

Published translations are delivered read-only, protected by personal access tokens. A token
names the projects it may reach, and its reach is re-checked against the owner's team
memberships on every request, so it stops working when they leave the team:

- `GET /api/v1/projects` — which projects this token can address
- `GET /api/v1/meta` — project metadata, locales, releases
- `GET /api/v1/locales/:locale` — all published keys for one locale
- `GET /api/v1/bundle` — the full published bundle

When a token reaches exactly one project, its requests name none — which is every token minted
before tokens became personal, so nothing about those callers changed.

An MCP endpoint (`/mcp?project=<id-or-name>`) exposes the same data to AI coding agents. See
[`docs/run-book/12-api-mcp.md`](docs/run-book/12-api-mcp.md) (Chinese) for details.

## Developer tooling

Client tools live in their own repositories and talk to your instance through the delivery API
with a personal access token:

- **[`localness-tools`](https://github.com/Hwacc/localness-tools)** — pnpm workspace:
  - `@localness/sdk` — typed `/api/v1` client with a pluggable cache, change detection and
    locale-file sync logic.
  - `@localness/cli` — the `localness` command: `init`, `diff`, `pull`, `push` / `apply`,
    `sync`, `match`, `suggest-name`, `review` (a page to decide keys for extracted text or
    approve a push plan) and `skill install` to teach coding agents the workflow. Every
    command has `--json` output and stable exit codes. Token comes from `LOCALNESS_TOKEN`.
  - VS Code extension — hover and inline hints, diagnostics, keys and local-files views,
    translation editing (saved as drafts), extracting hardcoded text into keys, release
    labels. Published on the VS Code Marketplace and Open VSX.
  - Locale files and sync settings are described by a shared `localness.config.json`.
- **`localness-plugin`** — the Figma plugin described above. Its repository is private; the
  plugin is handed out as a zip and loaded through Figma's *Import plugin from manifest*.
  Contact the maintainer for access.

## Documentation

- [`docker/README.md`](docker/README.md) — deployment, upgrades, backup, OAuth, AI prompts (English)
- [`localness-tools`](https://github.com/Hwacc/localness-tools) — SDK, CLI and VS Code extension docs
- Figma plugin (`localness-plugin`) — install, connect, project/release, Capture, Preview; private repository; its README ships with the plugin zip
- [`docs/run-book/`](docs/run-book/00-menu.md) — full product manual: teams, projects,
  releases, editor, translations, export, Git sync, API/MCP, skills, permissions (Chinese)

## License

**[Elastic License 2.0](LICENSE)** — source-available. Not an OSI-approved open-source
license.

Copyright (c) 2026 CHUANCHENG HUA ([@Hwacc](https://github.com/Hwacc)).

You **may**, free of charge:

- run Localness yourself, personally or inside your company, in production included;
- read, modify, and build the source;
- redistribute it, so long as whoever receives it also receives the license terms.

You **may not**:

- provide Localness to third parties as a hosted or managed service — i.e. resell it
  as a SaaS;
- move, change, disable, or circumvent license-key functionality, or remove anything
  a license key protects;
- strip or obscure the licensing and copyright notices.

If you modify the source, your copies must say so prominently. The summary above is
not a substitute for [`LICENSE`](LICENSE), which is the binding text.

A commercial license lifting these limitations is available. For that, or for any
other licensing question, contact **mshcccch@gmail.com** or open an issue.
