import { z } from 'zod/v4'
import {
  GitCredentialKind,
  GitSyncAdapter,
  GitSyncConflictStatus,
  GitSyncFileFormat,
  GitSyncFolderMode,
  NotificationAction,
  OCR_LANGUAGES,
  TeamRole,
} from '#shared/constants'
import { isLocaleCode, LOCALE_LABEL_MAX, LOCALE_LIST_MAX } from '#shared/utils/locale'
import { KEY_STYLE_VALUES } from '#shared/utils/key-convention'
import { IMPORT_MAX_KEYS } from '#shared/utils/i18n-import'
import {
  I18N_DIALECTS,
  RULE_SEVERITY_VALUES,
} from '#shared/utils/consistency/dialect'

/** Accepts T | null | undefined, including a missing object key (Zod v4). */
export function zNilable<T extends z.ZodType>(schema: T) {
  return schema.nullish()
}

/**
 * Profile fields that may be left empty. A form hands back '' once a field has
 * been typed in and cleared, which is "nothing", not a value to validate: it
 * becomes null (clear it) rather than failing the length or format check.
 * `undefined` stays undefined so an omitted field leaves the stored value alone.
 */
export const zOptionalNickname = z
  .union([z.literal(''), z.string().trim().min(3, 'Nickname needs at least 3 characters')])
  .nullish()
  .transform((value) => (value === '' ? null : value))

export const zOptionalEmail = z
  .union([z.literal(''), z.email('Please enter a valid email')])
  .nullish()
  .transform((value) => (value === '' ? null : value))

export const PASSWORD_REGEX = /^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z\d_]*$/
// Messages are user-facing: forms surface the first failing check, so the empty
// case gets its own prompt instead of falling through to the length message.
export const zPassword = z
  .string()
  .min(1, 'Please enter your password')
  .min(6, 'Password needs at least 6 characters')
  .max(16, 'Password can be at most 16 characters')
  .regex(
    PASSWORD_REGEX,
    'Password can use letters, numbers and underscore, and needs at least one letter and one number'
  )
export type ZPassword = z.infer<typeof zPassword>

export const zProject = z.object({
  name: z.string().min(3),
  description: zNilable(z.string()),
  teamId: z.number().int().positive().optional(),
  settings: z.object({
    ocrLanguage: z.string(),
    ocrEngine: z.number(),
    prompt: zNilable(z.string()),
    // Optional, not nilable: the columns are NOT NULL, and `null` for "no
    // prefix" would be ambiguous — the empty string is that.
    keyPrefix: z.string().optional(),
    keySeparator: z.string().min(1, 'separator cannot be empty').optional(),
    keyStyle: z.enum(KEY_STYLE_VALUES).optional(),
    keyMaxDepth: z.number().int().min(1).max(10).optional(),
    /** The language a key's original text lives in. Must be one of `locales`. */
    localeFallback: z.string().min(1).optional(),
    locales: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .refine(isLocaleCode, {
            message:
              'Use a lowercase code with underscores, such as zh_cn. zh-CN is not a code.',
          })
      )
      .min(1)
      .max(LOCALE_LIST_MAX)
      .optional(),
    localeLabels: z
      .record(z.string(), z.string().trim().max(LOCALE_LABEL_MAX))
      .optional(),
    acknowledgeLocaleRemoval: z.boolean().optional(),
    /** Consistency lint switches by ruleId; an absent entry means enabled. */
    lintRules: z.record(z.string(), z.boolean()).optional(),
    /** Which i18n runtime's syntax the Consistency checks read. */
    i18nDialect: z.enum(I18N_DIALECTS).optional(),
    /** Consistency severity overrides by ruleId; absent = rule default. */
    ruleSeverity: z.record(z.string(), z.enum(RULE_SEVERITY_VALUES)).optional(),
    aiTranslate: z.boolean().optional(),
    /** Null lifts the daily cap. */
    aiDailyLimit: z.number().int().min(1).nullable().optional(),
  }),
})
export type ZProject = z.infer<typeof zProject>

export const zPage = z.object({
  name: z.string().min(3),
  image: z.string(),
  settings: z.object({
    ocrLanguage: z.string(),
    ocrEngine: z.number(),
    prompt: zNilable(z.string()),
    // Checked against the project's convention on the server; the schema
    // cannot see it.
    keyPath: zNilable(z.string().trim()),
  }),
  /** Release labels to attach. Omitted leaves them untouched on update. */
  releaseIds: z.array(z.number().int().positive()).optional(),
})
export type ZPage = z.infer<typeof zPage>

export const zTagSetting = z.object(
  {
    locked: z.boolean(),
    style: z.any(),
    labelStyle: z.any(),
    prompt: zNilable(z.string()),
  },
  'Tag setting parameters validate failed'
)
export type ZTagSetting = z.infer<typeof zTagSetting>

export const zTag = z.object(
  {
    pageID: z.number().nonnegative(),
    tagID: z.string(),
    className: z.string(),
    width: z.number().nonnegative(),
    height: z.number().nonnegative(),
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    i18nKey: zNilable(z.string()),
    translationID: zNilable(z.number().nonnegative()),
    i18nKeyId: zNilable(z.number().nonnegative()),
    /** Labels for the key this tag is bound to. Omitted leaves them untouched. */
    releaseIds: z.array(z.number().int().positive()).optional(),
    settings: zTagSetting.optional(),
  },
  'Tag parameters validate failed'
)
export type ZTag = z.infer<typeof zTag>

export const zID = z.union(
  [z.int().gt(0), z.string().min(1)],
  'ID must be a positive integer or a string'
)
export type ZID = z.infer<typeof zID>

export const zOCR = z.object(
  {
    image: z.string().nonempty(),
    language: zNilable(
      z.string().refine((v) => OCR_LANGUAGES.some((l) => l.value === v), {
        message: `language must be one of ${OCR_LANGUAGES.map(
          (l) => l.value
        ).join(', ')}`,
      })
    ),
  },
  'OCR parameters validate failed'
)
export type ZOCR = z.infer<typeof zOCR>

export const zProjectSetting = z.object(
  {
    ocrLanguage: zNilable(
      z.string().refine((v) => OCR_LANGUAGES.some((l) => l.value === v), {
        message: `language must be one of ${OCR_LANGUAGES.map(
          (l) => l.value
        ).join(', ')}`,
      })
    ),
    ocrEngine: zNilable(
      z.number().refine((v) => v === 1 || v === 2, {
        message: 'ocrEngine must be 1 or 2',
      })
    ),
    prompt: zNilable(z.string()),
  },
  'Project setting parameters validate failed'
)
export type ZProjectSetting = z.infer<typeof zProjectSetting>

export const zPageSetting = z.object(
  {
    ocrLanguage: zNilable(
      z.string().refine((v) => OCR_LANGUAGES.some((l) => l.value === v), {
        message: `language must be one of ${OCR_LANGUAGES.map(
          (l) => l.value
        ).join(', ')}`,
      })
    ),
    ocrEngine: zNilable(
      z.number().refine((v) => v === 1 || v === 2, {
        message: 'ocrEngine must be 1 or 2',
      })
    ),
    prompt: zNilable(z.string()),
    keyPath: zNilable(z.string().trim()),
  },
  'Page setting parameters validate failed'
)
export type ZPageSetting = z.infer<typeof zPageSetting>

export const zTranslationContent = z.looseObject({
  en: zNilable(z.string()).optional(),
  zh_cn: zNilable(z.string()).optional(),
  zh_tw: zNilable(z.string()).optional(),
  ja: zNilable(z.string()).optional(),
  ko: zNilable(z.string()).optional(),
  ru: zNilable(z.string()).optional(),
  fr: zNilable(z.string()).optional(),
  de: zNilable(z.string()).optional(),
  es: zNilable(z.string()).optional(),
  pt: zNilable(z.string()).optional(),
})
export type ZTranslationContent = z.infer<typeof zTranslationContent>

export const zTranslation = z.looseObject({
  fingerprint: zNilable(z.string()).optional(),
  projectId: z.number().int().positive().optional(),
  key: zNilable(z.string()).optional(),
  force: z.boolean().optional(),
  vue: zNilable(zTranslationContent).optional(),
  react: zNilable(zTranslationContent).optional(),
  /** Release labels to attach. Omitted leaves them untouched on update. */
  releaseIds: z.array(z.number().int().positive()).optional(),
})
export type ZTranslation = z.infer<typeof zTranslation>

/**
 * Release labels. The name's *content* is judged by `releaseNameRejectReason`
 * in the server helper rather than by zod, so an empty name reports the rule's
 * message instead of a schema path error.
 */
export const zReleaseCreate = z.object({ name: z.string() })
export type ZReleaseCreate = z.infer<typeof zReleaseCreate>

export const zReleaseRename = z.object({ name: z.string() })
export type ZReleaseRename = z.infer<typeof zReleaseRename>

/** One call covers one kind, so a rejected id is unambiguous to report. */
export const zReleaseMembership = z.object({
  releaseId: z.number().int().positive(),
  kind: z.enum(['page', 'key']),
  ids: z.array(z.number().int().positive()),
  mode: z.enum(['add', 'remove']),
})
export type ZReleaseMembership = z.infer<typeof zReleaseMembership>

/**
 * Export takes an explicit selection, not filters: the user picks keys in the
 * step 2 table, so search / status / date filtering happens there and never
 * reaches this endpoint. What you saw in the table is what gets exported.
 */
export const zExportSelection = z.object({
  /** Pages whose screenshots are exported, and the scope for tag rows. */
  pages: z.array(z.string()),
  /** Keys chosen in the picker table. */
  keyIds: z.array(z.number().int().positive()),
  /** Locale columns, in the order they should appear. */
  locales: z.array(z.string().min(1)),
  /** Keep the project's fallback locale column even if it was not picked. */
  includeFallbackLocale: z.boolean().default(true),
})
export type ZExportSelection = z.infer<typeof zExportSelection>

export const zExport = zExportSelection.extend({
  fileFormat: z.array(
    z.string().refine((v) => v === 'xlsx' || v === 'json', {
      message: 'fileFormat must be xlsx or json',
    })
  ),
})
export type ZExport = z.infer<typeof zExport>

export const zPublish = z.object({
  keyIds: z.array(z.number().int().positive()).optional(),
  /**
   * Restrict the change to these locales. Omitted means every locale on the
   * selected keys — callers that only touched one locale (a single cell) must
   * pass it, or they publish someone else's unrelated draft.
   */
  locales: z.array(z.string().min(1)).optional(),
  /**
   * Exact `key + locale` pairs, addressed by key name. For callers holding a
   * heterogeneous set (git pull results): `keyIds × locales` would be a cross
   * product and would publish pairs the caller never touched.
   */
  rows: z
    .array(
      z.object({
        key: z.string().min(1),
        locale: z.string().min(1),
      })
    )
    .optional(),
})
export type ZPublish = z.infer<typeof zPublish>

export const zI18nKeyPatch = z.object({
  key: z.string().min(1).optional(),
  description: zNilable(z.string()).optional(),
})
export type ZI18nKeyPatch = z.infer<typeof zI18nKeyPatch>

export const zI18nGitSyncToggle = z.object({
  enabled: z.boolean(),
})
export type ZI18nGitSyncToggle = z.infer<typeof zI18nGitSyncToggle>

/** `.max` is headroom, not a limit the UI can reach: selection is page-scoped. */
export const zI18nGitSyncBulk = z.object({
  enabled: z.boolean(),
  keyIds: z.array(z.number().int().positive()).min(1).max(500),
})
export type ZI18nGitSyncBulk = z.infer<typeof zI18nGitSyncBulk>

/** Whitelist toggle on the Consistency page: groupId is opaque, rule-computed. */
export const zConsistencyIgnore = z.object({
  ruleId: z.string().min(1),
  groupId: z.string().min(1),
  ignored: z.boolean(),
})
export type ZConsistencyIgnore = z.infer<typeof zConsistencyIgnore>

/** Resolve drawer: the members of one finding, by id. */
export const zConsistencyKeysQuery = z.object({
  keyIds: z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => Number(part))
        .filter((n) => Number.isInteger(n) && n > 0)
    )
    .pipe(z.array(z.number()).min(1).max(50)),
})

const zCsv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .optional()
    .transform((value) =>
      (value ?? '')
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
    )
    .pipe(z.array(item).max(100))

const zReportSeverity = z.enum(['error', 'warning', 'info'])
const zReportCategory = z.enum(['duplicate', 'mismatch', 'lint', 'orphan'])

/** The Consistency report filter as query params; empty = no restriction. */
const zConsistencyFilterQuery = z.object({
  severities: zCsv(zReportSeverity),
  locales: zCsv(z.string().max(64)),
  ruleIds: zCsv(z.string().max(64)),
  q: z.string().max(200).optional().default(''),
})

/**
 * The report summary. `limits` (`duplicate:40,lint:20`) asks for more than the
 * first page of a category — a reload keeps the rows already shown.
 */
export const zConsistencyReportQuery = zConsistencyFilterQuery.extend({
  limits: zCsv(
    z
      .string()
      .regex(/^(duplicate|mismatch|lint|orphan):\d{1,4}$/)
      .transform((part) => {
        const [category, count] = part.split(':')
        return [zReportCategory.parse(category), Number(count)] as const
      })
  ),
})
export type ZConsistencyReportQuery = z.infer<typeof zConsistencyReportQuery>

const zPageQuery = {
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(200).default(20),
}

/** One more page of one category, under the same filter. */
export const zConsistencyFindingsQuery = zConsistencyFilterQuery.extend({
  category: zReportCategory,
  ...zPageQuery,
})

/** One page of the whitelisted findings. */
export const zConsistencyIgnoredQuery = z.object(zPageQuery)

/**
 * Merge duplicates into one key. `picks` maps a locale to the key whose draft
 * the keeper takes; omitted locales use the plan's default.
 */
export const zConsistencyMerge = z.object({
  keeperId: z.number().int().positive(),
  mergeKeyIds: z.array(z.number().int().positive()).min(1).max(50),
  picks: z.record(z.string().min(1), z.number().int().positive()).default({}),
})
export type ZConsistencyMerge = z.infer<typeof zConsistencyMerge>

/** Fix one locale of one key and publish it in the same write. */
export const zConsistencyFix = z.object({
  keyId: z.number().int().positive(),
  locale: z.string().min(1),
  text: z.string().refine((value) => value.trim() !== '', 'Text is required'),
})
export type ZConsistencyFix = z.infer<typeof zConsistencyFix>

/** Keys the drawer just wrote; their single-key findings are redone at once. */
export const zConsistencyRecheckKeys = z.object({
  keyIds: z.array(z.number().int().positive()).min(1).max(200),
})
export type ZConsistencyRecheckKeys = z.infer<typeof zConsistencyRecheckKeys>

/** `.max` is a guard for hand-rolled callers: the UI can never select this many. */
export const zI18nTransfer = z.object({
  mode: z.enum(['copy', 'move']),
  targetProjectId: z.number().int().positive(),
  keyIds: z.array(z.number().int().positive()).min(1).max(200),
})
export type ZI18nTransfer = z.infer<typeof zI18nTransfer>

export const zGenI18nKey = z.object({
  projectPrompt: zNilable(z.string()),
  pagePrompt: zNilable(z.string()),
  pageImage: zNilable(z.string()),
  tagID: z.number().nonnegative(),
  tagSourceText: z.string(),
  tagI18nKey: zNilable(z.string()),
  tagPrompt: zNilable(z.string()),
})
export type ZGenI18nKey = z.infer<typeof zGenI18nKey>

/**
 * Naming a key for an entry rather than a tag. No tag id, and no page-level
 * guidance: an entry's tags can sit on several pages, so the project's own
 * prompt is the only instruction that is certain to apply.
 */
export const zGenI18nKeyForProject = z.object({
  sourceText: z.string().min(1),
})
export type ZGenI18nKeyForProject = z.infer<typeof zGenI18nKeyForProject>

/**
 * An import, already parsed and mapped by the client: `locale → key → text`.
 * Text is re-normalised on the server, so a hand-rolled caller gets the same
 * rules as the UI.
 */
export const zI18nImportPreview = z.object({
  locales: z
    .record(z.string().min(1), z.record(z.string(), z.string()))
    .refine(
      (locales) => {
        const keys = new Set<string>()
        for (const entries of Object.values(locales)) {
          for (const key of Object.keys(entries)) keys.add(key)
        }
        return keys.size <= IMPORT_MAX_KEYS
      },
      { message: `An import can carry at most ${IMPORT_MAX_KEYS} keys` }
    ),
})
export type ZI18nImportPreview = z.infer<typeof zI18nImportPreview>

export const zI18nImportApply = zI18nImportPreview.extend({
  /** `changed` keys the user ticked. Everything else that differs is left alone. */
  overwriteKeys: z.array(z.string()).max(IMPORT_MAX_KEYS),
  releaseId: z.number().int().positive().optional(),
})
export type ZI18nImportApply = z.infer<typeof zI18nImportApply>

export function isHttpsRemoteUrl(value: string): boolean {
  return normalizeGitHttpsRemote(value) != null
}

/** Bitbucket/GitHub browse pages are not clone URLs; turn them into https Git remotes. */
export function normalizeGitHttpsRemote(value: string): {
  remoteUrl: string
  branch?: string
} | null {
  let url: URL
  try {
    url = new URL(value.trim())
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || !url.hostname) return null
  const host = url.hostname.toLowerCase()
  const pathname = url.pathname.replace(/\/+$/, '')
  const origin = `${url.protocol}//${url.host}`

  const bitbucket = pathname.match(
    /^\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/(?:src|branch)\/([^/]+))?(?:\/.*)?$/i
  )
  if (
    bitbucket &&
    (host === 'bitbucket.org' || host.endsWith('.bitbucket.org'))
  ) {
    const workspace = bitbucket[1]!
    const repo = bitbucket[2]!.replace(/\.git$/i, '')
    if (!workspace || !repo) return null
    const branch = bitbucket[3]
      ? decodeURIComponent(bitbucket[3])
      : undefined
    return {
      remoteUrl: `${origin}/${workspace}/${repo}.git`,
      branch,
    }
  }

  const github = pathname.match(
    /^\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/(?:tree|blob)\/([^/]+))?(?:\/.*)?$/i
  )
  if (github && (host === 'github.com' || host === 'www.github.com')) {
    const owner = github[1]!
    const repo = github[2]!.replace(/\.git$/i, '')
    if (!owner || !repo) return null
    const branch = github[3] ? decodeURIComponent(github[3]) : undefined
    return {
      remoteUrl: `${origin}/${owner}/${repo}.git`,
      branch,
    }
  }

  if (pathname.toLowerCase().endsWith('.git')) {
    return { remoteUrl: `${origin}${pathname}` }
  }

  const segments = pathname.split('/').filter(Boolean)
  if (segments.length === 2) {
    return {
      remoteUrl: `${origin}/${segments[0]}/${segments[1]}.git`,
    }
  }
  return null
}

export const zGitSyncBindingPut = z.object({
  enabled: z.boolean().optional(),
  adapter: z.enum(GitSyncAdapter).optional(),
  remoteUrl: z
    .string()
    .trim()
    .min(1)
    .refine(isHttpsRemoteUrl, 'Remote URL must be an https Git remote'),
  branch: z.string().min(1).optional(),
  product: z.string().trim().min(1),
  /** `shared` is accepted for `lilt-swbu` only. Absent keeps the saved mode. */
  folderMode: z.enum(GitSyncFolderMode).optional(),
  /** `locale-files` only; ignored by `lilt-swbu`. */
  options: z
    .object({
      pattern: z.string().trim().min(1).max(200).optional(),
      format: z.enum(GitSyncFileFormat).optional(),
    })
    .optional(),
  credentialKind: z.enum([
    GitCredentialKind.REPO_ACCESS_TOKEN,
    GitCredentialKind.API_TOKEN,
  ]),
  token: z.string().optional(),
  autoPull: z.boolean().optional(),
})
export type ZGitSyncBindingPut = z.infer<typeof zGitSyncBindingPut>

export const zGitSyncDiscoverProducts = z.object({
  adapter: z.enum(GitSyncAdapter).optional(),
  remoteUrl: z
    .string()
    .trim()
    .min(1)
    .refine(isHttpsRemoteUrl, 'Remote URL must be an https Git remote'),
  branch: z.string().min(1).optional(),
  credentialKind: z.enum([
    GitCredentialKind.REPO_ACCESS_TOKEN,
    GitCredentialKind.API_TOKEN,
  ]),
  token: z.string().optional(),
})
export type ZGitSyncDiscoverProducts = z.infer<typeof zGitSyncDiscoverProducts>

export const zGitSyncConflictResolve = z.object({
  action: z.enum([
    GitSyncConflictStatus.OURS,
    GitSyncConflictStatus.THEIRS,
    GitSyncConflictStatus.MERGED,
    GitSyncConflictStatus.RENAMED,
  ]),
  text: z.string().optional(),
  /** Only for `renamed`: the name the platform's key moves to. */
  newKey: z.string().trim().min(1).optional(),
})
export type ZGitSyncConflictResolve = z.infer<typeof zGitSyncConflictResolve>

export const zTeamInviteCodeCreate = z.object({
  role: z.enum([TeamRole.OWNER, TeamRole.MEMBER]).optional(),
  maxUses: z.number().int().positive().nullable().optional(),
  expiresAt: z.string().min(1).nullable().optional(),
})
export type ZTeamInviteCodeCreate = z.infer<typeof zTeamInviteCodeCreate>

export const zTeamInviteJoin = z.object({
  code: z.string().trim().min(1),
})
export type ZTeamInviteJoin = z.infer<typeof zTeamInviteJoin>

/**
 * Inviting a member is by id, not username: the picker resolves a search hit to
 * a user, and nickname/email are neither unique nor stable enough to key on.
 */
export const zTeamInviteMember = z.object({
  userId: z.number().int().positive(),
  role: z.enum([TeamRole.OWNER, TeamRole.MEMBER]).optional(),
})
export type ZTeamInviteMember = z.infer<typeof zTeamInviteMember>

export const zNotificationAct = z.object({
  action: z.enum([
    NotificationAction.ACCEPTED,
    NotificationAction.DECLINED,
  ]),
})
export type ZNotificationAct = z.infer<typeof zNotificationAct>

/** Which Inbox rows an action applies to. Omitted ids means all of them. */
export const zNotificationIds = z.object({
  ids: z.array(z.number().int().positive()).optional(),
})
export type ZNotificationIds = z.infer<typeof zNotificationIds>

/**
 * Bound on one import. A frame's text layers fit comfortably; the cap is there
 * so one request cannot hold SQLite's single writer for an unbounded time.
 */
export const API_V1_MAX_TAGS = 500

/**
 * A rectangle an importer draws for one node. Deliberately narrower than `zTag`:
 * no `className` (the server writes the same constant the editor does), no
 * `settings`, no `releaseIds` — none of those are an importer's business, and
 * `zPage`'s mandatory settings blob is a form artifact rather than a contract.
 * `i18nKey` binds a key that already exists; an unknown name stays unbound.
 * `keyName` is a new key to create; `sourceText` lands as its source language,
 * draft and published (Capture publishes the wording from the design).
 */
export const zApiV1Tag = z.object({
  figmaNodeId: z.string().min(1),
  x: z.number().nonnegative(),
  y: z.number().nonnegative(),
  width: z.number().nonnegative(),
  height: z.number().nonnegative(),
  i18nKey: zNilable(z.string()),
  /** Present only when this layer should create a new key. */
  keyName: z.string().trim().max(200).optional(),
  /** The layer's wording. Written as the bound key's source text, draft and published. */
  sourceText: z.string().optional(),
  /**
   * Append `releaseId` from the page request onto this key. Absent means the
   * key's labels stay as they are — a checked layer is not itself a label.
   */
  labelRelease: z.boolean().optional(),
})
export type ZApiV1Tag = z.infer<typeof zApiV1Tag>

export const zApiV1PageCreate = z.object({
  name: z.string().trim().min(1).max(200),
  image: z.string().min(1),
  tags: z.array(zApiV1Tag).max(API_V1_MAX_TAGS).default([]),
  /**
   * When set, the new page is labelled with it. A key is labelled only when its
   * tag sets `labelRelease`. Omitted means no label. Never removes a label.
   */
  releaseId: z.number().int().positive().optional(),
})
export type ZApiV1PageCreate = z.infer<typeof zApiV1PageCreate>

/** Every field optional: an absent one is left alone, an absent `tags` is a no-op. */
export const zApiV1PageUpdate = z.object({
  name: z.string().trim().min(1).max(200).optional(),
  image: z.string().min(1).optional(),
  tags: z.array(zApiV1Tag).max(API_V1_MAX_TAGS).optional(),
  /**
   * Appends this label to the page. Keys are labelled only when their tag sets
   * `labelRelease`. Labels already on a key are not removed.
   */
  releaseId: z.number().int().positive().optional(),
})
export type ZApiV1PageUpdate = z.infer<typeof zApiV1PageUpdate>

/** Tags an importer decided are gone from the design. Only ever explicit ids. */
export const zApiV1TagDelete = z.object({
  tagIds: z.array(z.number().int().positive()).min(1).max(API_V1_MAX_TAGS),
})
export type ZApiV1TagDelete = z.infer<typeof zApiV1TagDelete>

/** `POST /api/v1/match`. The texts are layer wordings, not key names. */
export const zApiV1Match = z.object({
  texts: z.array(z.string()).max(API_V1_MAX_TAGS),
})
export type ZApiV1Match = z.infer<typeof zApiV1Match>
