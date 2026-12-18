import { z } from 'zod/v4'
import { projectReleaseSchema } from './release'
import { keyNamespaceSchema } from './namespace'
import { KEY_STYLE_VALUES } from './key-convention'

/**
 * Response shapes of the public `/api/v1` delivery API. Callers outside the
 * Localness repo (the design-tool plugin, build tooling) validate against
 * these, so changing a field is a breaking change for them: a removed or
 * retyped field is a major version, a new optional field is a minor one.
 */

/** Published copy only: `{ locale: { key: text } }`, the map the JSON export uses. */
export const deliveryBundleSchema = z.record(
  z.string(),
  z.record(z.string(), z.string())
)
export type DeliveryBundle = z.infer<typeof deliveryBundleSchema>

/** `GET /api/v1/locales/:locale` — `{ key: text }` for one locale. */
export const deliveryLocaleSchema = z.record(z.string(), z.string())
export type DeliveryLocale = z.infer<typeof deliveryLocaleSchema>

/** `GET /api/v1/outdated` — locales whose published translation lags the source sentence. */
export const deliveryOutdatedSchema = z.object({
  /** locale → keys */
  outdated: z.record(z.string(), z.array(z.string())),
})
export type DeliveryOutdated = z.infer<typeof deliveryOutdatedSchema>

/**
 * The project's key naming rules, for clients that name keys themselves and
 * group them by namespace (`checkI18nKey` and `namespaceOf` in `/rules`).
 * `prefix` is without its trailing separator; `''` means no prefix.
 */
export const deliveryKeyConventionSchema = z.object({
  prefix: z.string(),
  separator: z.string(),
  style: z.enum(KEY_STYLE_VALUES),
  maxDepth: z.number(),
  /** The project's naming guidance, or null when unset. */
  guidance: z.string().nullable(),
})
export type DeliveryKeyConvention = z.infer<typeof deliveryKeyConventionSchema>

/** `GET /api/v1/meta` — what a caller holding only a token learns first. */
export const deliveryMetaSchema = z.object({
  project: z.object({ id: z.number(), name: z.string() }),
  locales: z.array(z.string()),
  /** The project's source locale. Optional: servers before it omit it. */
  sourceLocale: z.string().optional(),
  localeFallback: z.string(),
  /** The release the response is scoped to, or null for all keys. */
  release: z.number().nullable(),
  /** The names `?release=` accepts, which a caller cannot otherwise discover. */
  releases: z.array(projectReleaseSchema),
  /**
   * The namespace the response is scoped to — its name, or `__ungrouped__` —
   * or null for all keys. Optional: servers before namespaces omit it.
   */
  namespace: z.string().nullable().optional(),
  /** The names `?namespace=` accepts, in display order. */
  namespaces: z.array(keyNamespaceSchema).optional(),
  /** Optional: servers before it omit it. */
  keyConvention: deliveryKeyConventionSchema.optional(),
  coverage: z.object({
    keys: z.number(),
    projectKeys: z.number(),
    publishedPerLocale: z.record(z.string(), z.number()),
  }),
  /**
   * Whether this token's owner may define release labels on the project.
   * Attaching a label to a page or a key is separate, and does not need this.
   */
  canManageReleases: z.boolean(),
  /**
   * Instance-level facts. Seed of capability negotiation: `plus` gates
   * features, `version` lets a caller adapt. Never carries the customer or the
   * expiry date.
   */
  instance: z.object({ version: z.string(), plus: z.boolean() }).optional(),
  /** ISO 8601. */
  generatedAt: z.string(),
})
export type DeliveryMeta = z.infer<typeof deliveryMetaSchema>

/** One project a token may address. */
export const deliveryProjectRefSchema = z.object({
  id: z.number(),
  name: z.string(),
})
export type DeliveryProjectRef = z.infer<typeof deliveryProjectRefSchema>

/**
 * `GET /api/v1/projects` — which projects this credential can address *now*.
 *
 * A token belongs to a person and may name several projects, so this is the
 * discovery step when the credential itself cannot answer "which one": it is
 * also the list `?project=` accepts. Projects whose team the owner has left are
 * absent, so an empty list means the credential is spent.
 */
export const deliveryProjectsSchema = z.object({
  projects: z.array(deliveryProjectRefSchema),
  /** ISO 8601. */
  generatedAt: z.string(),
})
export type DeliveryProjects = z.infer<typeof deliveryProjectsSchema>

/**
 * `GET /api/v1/keys` — names only; text is `/bundle`'s job. Load-bearing as a
 * superset of that bundle's keys: omitting one there breaks a tie silently.
 */
export const deliveryKeysSchema = z.object({
  keys: z.array(z.string()),
  /** ISO 8601. */
  generatedAt: z.string(),
})
export type DeliveryKeys = z.infer<typeof deliveryKeysSchema>

export const deliveryLocaleStateNameSchema = z.enum([
  'draft',
  'published',
  'outdated',
  'unpublished',
])
export type DeliveryLocaleStateName = z.infer<
  typeof deliveryLocaleStateNameSchema
>

/** One key as `/keys/states` lists it; the key write routes answer with it too. */
export const deliveryKeyStateSchema = z.object({
  id: z.number(),
  key: z.string(),
  releaseIds: z.array(z.number()),
  /** True while the key still has unpublished edits or was never published. */
  draft: z.boolean(),
  locales: z.record(
    z.string(),
    z.object({
      draftText: z.string().nullable(),
      publishedText: z.string().nullable(),
      state: deliveryLocaleStateNameSchema,
    })
  ),
})
export type DeliveryKeyState = z.infer<typeof deliveryKeyStateSchema>

/**
 * `GET /api/v1/keys/states` — per-key, per-locale state, drafts included.
 * Unlike every other delivery shape this carries draft text: a read token sees
 * what the editor sees.
 */
export const deliveryKeyStatesSchema = z.object({
  sourceLocale: z.string(),
  keys: z.array(deliveryKeyStateSchema),
  /** Keys in scope, before paging. */
  total: z.number(),
  offset: z.number(),
  limit: z.number(),
  /** ISO 8601. */
  generatedAt: z.string(),
})
export type DeliveryKeyStates = z.infer<typeof deliveryKeyStatesSchema>

/**
 * `GET /api/v1/local-only` — key names that live only in a code repository's
 * locale files, which clients skip when pushing. `adoptedAt` is when a client
 * first froze its legacy keys (ISO 8601), null if none has. `keys` is sorted.
 */
export const localOnlyStateSchema = z.object({
  adoptedAt: z.string().nullable(),
  keys: z.array(z.string()),
})
export type LocalOnlyState = z.infer<typeof localOnlyStateSchema>

/**
 * `GET /api/projects/:id/local-only` for the settings panel. The CLI keeps
 * reading `localOnlyStateSchema` (`keys: string[]`).
 */
export const localOnlyEntriesSchema = z.object({
  adoptedAt: z.string().nullable(),
  entries: z.array(
    z.object({
      key: z.string(),
      /** ISO 8601. */
      createdAt: z.string(),
      addedBy: z.string().nullable(),
    }),
  ),
})
export type LocalOnlyEntries = z.infer<typeof localOnlyEntriesSchema>

/**
 * `POST /api/v1/local-only`. `add` refuses names that are already platform
 * keys; `remove` ignores unknown names. `adopt` records the first adoption and
 * is allowed with no keys.
 */
export const localOnlyWriteInputSchema = z.object({
  mode: z.enum(['add', 'remove']),
  keys: z.array(z.string().trim().min(1).max(200)).max(5000),
  adopt: z.boolean().optional(),
})
export type LocalOnlyWriteInput = z.infer<typeof localOnlyWriteInputSchema>

export const localOnlyWriteResultSchema = z.object({
  adoptedAt: z.string().nullable(),
  added: z.number(),
  removed: z.number(),
})
export type LocalOnlyWriteResult = z.infer<typeof localOnlyWriteResultSchema>
