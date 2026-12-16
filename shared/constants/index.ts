export enum UserRole {
  /** Platform operator. Not an implicit Project Owner. */
  ADMIN = 'ADMIN',
  USER = 'USER',
}

export enum TeamRole {
  OWNER = 'OWNER',
  MEMBER = 'MEMBER',
}

export enum NotificationType {
  TEAM_INVITE = 'TEAM_INVITE',
  // Only PENDING-action types are acted on: REQUEST goes to each OWNER and its
  // accept/decline decides the request; APPROVED/REJECTED are informational
  // rows for the applicant (action NONE).
  TEAM_JOIN_REQUEST = 'TEAM_JOIN_REQUEST',
  TEAM_JOIN_APPROVED = 'TEAM_JOIN_APPROVED',
  TEAM_JOIN_REJECTED = 'TEAM_JOIN_REJECTED',
  // Informational (action NONE): auto pull found remote changes to review.
  GIT_PULL_READY = 'GIT_PULL_READY',
}

export enum JoinRequestStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

export enum NotificationAction {
  PENDING = 'pending',
  ACCEPTED = 'accepted',
  DECLINED = 'declined',
  NONE = 'none',
}

/** Status filter on the translations table, matching the key badge. Not stored — a query option only. */
export enum I18nKeyStatusFilter {
  ALL = 'all',
  /** Never published. */
  DRAFT = 'draft',
  /** Published, with unpublished edits. */
  EDITED = 'edited',
  PUBLISHED = 'published',
  OUTDATED = 'outdated',
}

export const DEFAULT_LOCALES = [
  'en',
  'zh_cn',
  'zh_tw',
  'ja',
  'ko',
  'ru',
  'fr',
  'de',
  'es',
  'pt',
] as const

export const DEFAULT_LOCALE_FALLBACK = 'en'

/** Prefix on every generated token, so one is recognisable in a log or a diff. */
export const API_TOKEN_PREFIX = 'lns_'

/** Bytes of entropy behind a token. Well past guessing; the hash is sha256. */
export const API_TOKEN_BYTES = 32

/** How many leading characters the UI keeps to tell two tokens apart. */
export const API_TOKEN_DISPLAY_PREFIX = 12

/**
 * How stale `lastUsedAt` may get before a delivery read refreshes it. Writing on
 * every request would put each read behind SQLite's single writer to maintain a
 * field whose only reader is a human deciding whether a token is still in use.
 */
export const API_TOKEN_TOUCH_INTERVAL_MS = 60 * 1000

/**
 * What a delivery token is allowed to do. `WRITE` implies `READ` — a caller that
 * may create a Page must also be able to read the dictionary it binds against.
 * Tokens minted before this existed are `READ`, which is exactly what they were.
 */
export enum ApiTokenScope {
  READ = 'read',
  WRITE = 'write',
}

/**
 * Days after `expiresAt` during which Plus keeps working while the UI warns.
 * Not signed into the payload — per-customer adjustability is not worth a field.
 */
export const LICENSE_GRACE_DAYS = 30

/**
 * How a Git remote lays out its locale files. `lilt-swbu`: append-only batch
 * files under `<product>/source|translated/`. `locale-files`: one file per
 * locale, rewritten in place (the shape Crowdin / Lokalise / Phrase use).
 */
export enum GitSyncAdapter {
  LILT_SWBU = 'lilt-swbu',
  LOCALE_FILES = 'locale-files',
}

/**
 * Whether a Git binding has its folder to itself. `shared` is LILT only: LILT
 * does not create a folder per project, so several projects push into one and
 * tell their batches apart by the tag in the batch id.
 */
export enum GitSyncFolderMode {
  EXCLUSIVE = 'exclusive',
  SHARED = 'shared',
}

/** Key layout inside a `locale-files` JSON file. Reading accepts both. */
export {
  LocaleFileFormat as GitSyncFileFormat,
  LOCALE_PLACEHOLDER as GIT_SYNC_LOCALE_PLACEHOLDER,
  DEFAULT_LOCALE_FILE_PATTERN as GIT_SYNC_DEFAULT_PATTERN,
} from '../contract/locale-file'

export enum GitCredentialKind {
  REPO_ACCESS_TOKEN = 'repo_access_token',
  API_TOKEN = 'api_token',
}

export enum GitSyncConflictStatus {
  OPEN = 'open',
  OURS = 'ours',
  THEIRS = 'theirs',
  MERGED = 'merged',
  RENAMED = 'renamed',
  /** Closed by a later preview: Git and the platform no longer disagree. */
  OBSOLETE = 'obsolete',
}

export enum GitSyncPreviewKind {
  PULL = 'pull',
  PUSH = 'push',
}

export enum GitSyncPreviewStatus {
  PENDING = 'pending',
  /**
   * Push only: the commit may already be on the remote but its bookkeeping has
   * not committed. The next push preview settles it by the commit trailer.
   */
  PUSHING = 'pushing',
  APPLIED = 'applied',
  CANCELLED = 'cancelled',
}

/** A sync run that actually touched something. Previews are not logged. */
export enum GitSyncLogAction {
  PULL_APPLY = 'pull-apply',
  PUSH_APPLY = 'push-apply',
  CONFLICT_RESOLVE = 'conflict-resolve',
}

export enum GitSyncLogStatus {
  SUCCESS = 'success',
  /** Landed, but some rows were skipped. */
  PARTIAL = 'partial',
  /** Blocked on open conflicts — nothing landed. */
  REFUSED = 'refused',
  FAILED = 'failed',
}

/** Page size of the `/git` history dialog. */
export const GIT_SYNC_LOG_PAGE_SIZE = 20

/** Why a candidate is proposed, or why it was filtered out. */
export enum GitSyncPullReason {
  NEW_FILE = 'new-file',
  CHANGED_FILE = 'changed-file',
  SEEN_FILE = 'seen-file',
}

export enum GitSyncPushReason {
  NEW_KEY = 'new-key',
  CHANGED = 'changed',
  UNCHANGED = 'unchanged',
  NOT_PUBLISHED = 'not-published',
  DRAFT_KEY = 'draft-key',
  /** Remote source moved; platform published still matches the last landing. */
  REMOTE_CHANGED = 'remote-changed',
  /** Platform and remote source both moved, and they disagree. */
  CONFLICT = 'conflict',
  /**
   * The file's layout cannot hold this key — in nested JSON, `a` and `a.b`
   * cannot both be strings.
   */
  UNWRITABLE = 'unwritable',
  IGNORED = 'ignored',
}

/** A preview snapshot is only trusted for this long. */
export const GIT_SYNC_PREVIEW_TTL_MS = 15 * 60 * 1000

/** `createdBy` of previews made by the auto-pull poller. */
export const GIT_SYNC_AUTO_ACTOR = 'auto'
export const GIT_AUTO_PULL_DEFAULT_MINUTES = 120
/** Failed remote checks back off up to this long, or one interval if longer. */
export const GIT_AUTO_PULL_MAX_BACKOFF_MS = 30 * 60 * 1000

/**
 * How long a project's sync lease holds without a heartbeat before anyone may
 * take it over. The holder renews every `GIT_SYNC_LEASE_HEARTBEAT_MS`, so it
 * only expires when the holder died or stalled.
 */
export const GIT_SYNC_LEASE_TTL_MS = 2 * 60 * 1000
export const GIT_SYNC_LEASE_HEARTBEAT_MS = 30 * 1000
/** Heartbeats stop this long after the lease was taken, so a hung holder still lapses. */
export const GIT_SYNC_LEASE_MAX_HOLD_MS = 30 * 60 * 1000

/** `error.data.code` on a refused sync request, so the UI reacts without parsing text. */
export enum GitSyncErrorCode {
  /** Another apply or settings change holds the project's lease. */
  SYNC_BUSY = 'sync_busy',
  /** The binding now points at different files than the preview read. */
  BINDING_CHANGED = 'binding_changed',
  /** The platform text moved since the conflict card was written. */
  CONFLICT_STALE = 'conflict_stale',
  /** Someone else resolved the card first. */
  CONFLICT_RESOLVED = 'conflict_resolved',
  /** Open conflict cards stand in the way; resolve them first. */
  CONFLICT_OPEN = 'conflict_open',
  PREVIEW_APPLIED = 'preview_applied',
  /** A newer preview of the same kind cancelled this one. */
  PREVIEW_REPLACED = 'preview_replaced',
  /** Expired, or cancelled for another reason. */
  PREVIEW_INVALID = 'preview_invalid',
  /** The remote moved in a way the preview cannot survive. */
  REMOTE_MOVED = 'remote_moved',
}

/**
 * History depth fetched when pushing. Deep enough to find a batch this project
 * pushed but failed to record, shallow enough to stay a cheap clone.
 */
export const GIT_SYNC_PUSH_CLONE_DEPTH = 50

export const GIT_HTTPS_SENTINEL: Record<GitCredentialKind, string> = {
  [GitCredentialKind.REPO_ACCESS_TOKEN]: 'x-token-auth',
  [GitCredentialKind.API_TOKEN]: 'x-bitbucket-api-token-auth',
}

/** Localness locale -> Bitbucket BCP-47 filename suffix */
export const LILT_DEFAULT_LOCALE_MAP: Record<string, string> = {
  en: 'en-US',
  zh_cn: 'zh-CN',
  zh_tw: 'zh-TW',
  ja: 'ja-JP',
  ko: 'ko-KR',
  ru: 'ru-RU',
  es: 'es-ES',
  fr: 'fr-FR',
  de: 'de-DE',
  pt: 'pt-BR',
}

export enum OSSEngine {
  LOCAL = 'LOCAL',
  CLOUDFLARE = 'CLOUDFLARE',
  QINIU = 'QINIU',
}

/** Skill packages are small instruction trees, not installers. */
export const SKILL_MAX_BYTES = 5 * 1024 * 1024
export const SKILL_KEY_PREFIX = 'skills/'
export const SKILL_EXTENSIONS = ['zip', 'md', 'skill'] as const

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024
/** No `svg`: it can carry script, and these files are served from our origin. */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const

export const UPLOAD_CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  zip: 'application/zip',
  md: 'text/plain; charset=utf-8',
  skill: 'application/zip',
}

export const SCALE_OPTIONS = [
  {
    label: '100%',
    value: 1,
  },
  {
    label: '50%',
    value: 0.5,
  },
  {
    label: '125%',
    value: 1.25,
  },
]

export const DEFAULT_CORNER_RADIUS = 4
export const DEFAULT_LINE_WIDTH = 2
export const DEFAULT_LINE_COLOR = '#FEB027'
export const DEFAULT_LABEL_FONT_SIZE = 14
export const DEFAULT_LABEL_FONT_WEIGHT = 'bold'
export const DEFAULT_LABEL_FILL = '#FF0000'
export const DEFAULT_LABEL_WRAP = 'none'
export const DEFAULT_LABEL_ALIGN = 'top-right'

export const WELCOME_TEXTS = [
  'Hello World',
  '你好世界',
  'Hallo Welt',
  'Hola Mundo',
  'Bonjour le monde',
  'Olá mundo',
  'こんにちは世界',
  '안녕하세요 세계',
  'Привет, мир',
]

export const OCR_ENGINES = [
  {
    label: 'Engine1',
    value: 1,
  },
  {
    label: 'Engine2',
    value: 2,
  },
]

export const OCR_LANGUAGES = [
  {
    label: 'Auto',
    value: 'auto',
  },
  {
    label: 'Arabic',
    value: 'ara',
  },
  {
    label: 'Bulgarian',
    value: 'bul',
  },
  {
    label: 'Chinese(Simplified)',
    value: 'chs',
  },
  {
    label: 'Chinese(Traditional)',
    value: 'cht',
  },
  {
    label: 'Croatian',
    value: 'hrv',
  },
  {
    label: 'Czech',
    value: 'cze',
  },
  {
    label: 'Danish',
    value: 'dan',
  },
  {
    label: 'Dutch',
    value: 'dut',
  },
  {
    label: 'English',
    value: 'eng',
  },
  {
    label: 'Finnish',
    value: 'fin',
  },
  {
    label: 'French',
    value: 'fre',
  },
  {
    label: 'German',
    value: 'ger',
  },
  {
    label: 'Greek',
    value: 'gre',
  },
  {
    label: 'Hungarian',
    value: 'hun',
  },
  {
    label: 'Italian',
    value: 'ita',
  },
  {
    label: 'Japanese',
    value: 'jpn',
  },
  {
    label: 'Polish',
    value: 'pol',
  },
  {
    label: 'Portuguese',
    value: 'por',
  },
  {
    label: 'Russian',
    value: 'rus',
  },
  {
    label: 'Slovenian',
    value: 'slv',
  },
  {
    label: 'Spanish',
    value: 'spa',
  },
  {
    label: 'Swedish',
    value: 'swe',
  },
  {
    label: 'Thai',
    value: 'tha',
  },
  {
    label: 'Turkish',
    value: 'tur',
  },
  {
    label: 'Ukrainian',
    value: 'ukr',
  },
  {
    label: 'Vietnamese',
    value: 'vnm',
  },
]

export const TRANSLATION_LANGUAGES = [
  {
    short: 'Eng',
    label: 'English',
    value: 'en',
    icon: 'i-circle-flags:gb',
  },
  {
    short: 'Chi',
    label: 'Chinese(Simplified)',
    value: 'zh_cn',
    icon: 'i-circle-flags:cn',
  },
  {
    short: 'Cht',
    label: 'Chinese(Traditional)',
    value: 'zh_tw',
    icon: 'i-circle-flags:cn',
  },
  {
    short: 'Jpn',
    label: 'Japanese',
    value: 'ja',
    icon: 'i-circle-flags:jp',
  },
  {
    short: 'Kor',
    label: 'Korean',
    value: 'ko',
    icon: 'i-circle-flags:kr',
  },
  {
    short: 'Rus',
    label: 'Russian',
    value: 'ru',
    icon: 'i-circle-flags:ru',
  },
  {
    short: 'Esp',
    label: 'Spanish',
    value: 'es',
    icon: 'i-circle-flags:es',
  },
  {
    short: 'Fra',
    label: 'French',
    value: 'fr',
    icon: 'i-circle-flags:fr',
  },
  {
    short: 'Deu',
    label: 'German',
    value: 'de',
    icon: 'i-circle-flags:de',
  },
  {
    short: 'Por',
    label: 'Portuguese',
    value: 'pt',
    icon: 'i-circle-flags:pt',
  },
]
