# Localness

The step before a TMS: it collects source text from everyone who writes it (UI/design, product managers, copywriters, operations, developers, third parties), manages it in one place (screenshot tagging, i18n key store), and hands it off to the TMS through Git. Built for the people who produce source text, not translators. **Not** a TMS and **not** a headless CMS.

Before adding a feature, ask: does it help someone get source text in and keep it well managed, or does it help a translator translate? Translator work (workbench, review flow, TM, glossary, QA for translators) belongs to the TMS.

Teams without a TMS can point Git sync's `locale-files` layout at their app's locale directory and use Localness as a lightweight TMS. That setup is supported, but it is not a reason to build translator features.

Product memory: Obsidian vault `项目/Localness.md` and `项目/Localness/`. Read those before non-trivial work; write decisions back there. **Do not duplicate narrative in this file.** No secrets, `.env` values, or internal URLs in the repo or vault.

## Commands

**pnpm**.

```bash
pnpm install
pnpm dev                 # http://localhost:3000
pnpm typecheck           # verification (not `pnpm build`); TS 7 for server/shared/node + vue-tsc for app
pnpm typecheck:full      # `nuxt typecheck` (runs prepare first, slow); see Verify
pnpm lint:fast           # oxlint (~1s); config in .oxlintrc.json
pnpm lint                # eslint (Vue templates, formatting); rules oxlint already covers are turned off via eslint-plugin-oxlint
pnpm test                # unit tests
pnpm exec prisma generate
pnpm exec prisma migrate deploy   # apply locally — see below
```

No public register. Users: `pnpm register` / `docker compose exec localness tsx scripts/register.ts`.

Deploy is Docker only. The image runs `prisma migrate deploy` on boot. `pnpm dev` does not — a nitro plugin warns; apply locally with `migrate deploy`.

**Do not use `migrate dev` here.** It refuses with "`20260915020000_backfill_empty_project_owners` was modified after it was applied" and offers to reset the database. That migration landed as CRLF and a later comment edit changed the working-tree bytes, so Prisma's byte comparison fails even though content and data agree. `migrate deploy` skips that comparison, which is why the Docker image and local dev both use it.

To author a new migration: generate the SQL with `pnpm exec prisma migrate diff --from-migrations ./prisma/migrations --to-schema prisma/schema.prisma --script`, write it into a timestamped folder, apply with `migrate deploy`, then confirm with the same command plus `--exit-code` (0 = no remaining diff). Prefer `ALTER TABLE ... ADD COLUMN` over a generated table redefine, and hand-quote any `Json` column default.

## Verify

### Local test

```bash
pnpm test   # vitest run
```

`pnpm typecheck` + `pnpm test`. Do not run `pnpm test:api` or `pnpm build` to check work. Do not drive the browser. After UI changes, list short manual test points (route, click, expected).

`pnpm typecheck` reads the generated `.nuxt/tsconfig.*.json` and does not run `nuxt prepare`. After changing `nuxt.config`, modules, auto-imports, or the Prisma schema, run `pnpm typecheck:full` (or `pnpm exec nuxt prepare`) first so `.nuxt` types are refreshed. CI uses `typecheck:full`. `typecheck:fast` (server/shared/node only, TS 7 via the `typescript-7` alias) is a partial check; never treat it as a full pass. Keep `typescript` on 5.x — vue-tsc needs its JS API.

## Layout

Nuxt 4 · Vue 3 · Prisma (client → `prisma/client`) · SQLite · `@nuxt/ui` · Pinia · nuxt-auth-utils · Leafer.

- `app/` client, `server/` API, `shared/` constants and utils.
- `#server` → `server/`; `#shared/*` is shared.
- `modals/` and `slideovers/`: **no pathPrefix**.
- New dialect SQL only in `server/libs/`. Do not add `pg` / `mysql2` until a cutover sprint. UI default dark; copy is English.

## Invariants agents miss

- I18n keys unique per Project. One `LocaleValue` per locale (`draftText` + `publishedText`). Do not add a second copy table (Vue/React, Release, Git, …).
- Draft key display: **always** `import { formatI18nKeyDisplay } from '#shared/utils'`.
- Locale display: **always** `<LocaleBadge :locale="code" />` (flag + code). Never hand-write a locale `UBadge` or plain text. Locale codes are project codes (`zh_cn`, `zh_tw`), not BCP-47 (`zh-CN`); map remote names with `localeToBcp47` / `bcp47ToLocale` (`shared/utils/locale.ts`, backed by `DEFAULT_LOCALE_BCP47`).
- Export row rules live in `server/helper/export-rows.ts` — keep them there and tested.
- A Team may have several OWNERs but never zero. Promote / demote / remove / leave / delete-team all consult `server/helper/team-membership.ts` — add rules there, not in the handlers.
- `/editor` and `/git` are `ssr: false`. Switching project must not change the route.
- Editor lock is `settings.locked` / `tagLocked`, not Leafer `Box.locked`. Draw mode: `select: 'tap'` + `rectThrough` so a locked large tag still accepts new boxes.
- Git GET never returns the token. Do not reuse `I18nMigrateConflict`. Full `/git` spec is in the vault.
- Imports at top of file. Exhaustive `switch` with `default: never`. Do not commit or push unless asked.
- Do not add a function whose body only returns another call. Call that function directly.
