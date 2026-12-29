-- The source sentence a translation was written against, kept so the drawer can
-- show what changed when the source moves on. Aligned rows get the current
-- source text; rows already outdated stay empty, since their source text is no
-- longer stored anywhere and showing the current one as the old one would lie.
ALTER TABLE "LocaleValue" ADD COLUMN "source_snapshot" TEXT NOT NULL DEFAULT '';

UPDATE "LocaleValue"
SET "source_snapshot" = COALESCE(
  (
    SELECT src."draft_text"
    FROM "LocaleValue" src
    JOIN "I18nKey" k ON k."id" = src."i18n_key_id"
    JOIN "ProjectSettings" ps ON ps."project_id" = k."project_id"
    WHERE src."i18n_key_id" = "LocaleValue"."i18n_key_id"
      AND src."locale" = COALESCE(NULLIF(ps."locale_fallback", ''), 'en')
  ),
  ''
)
WHERE "source_fingerprint" != ''
  AND "source_fingerprint" = COALESCE(
    (
      SELECT k."fingerprint"
      FROM "I18nKey" k
      WHERE k."id" = "LocaleValue"."i18n_key_id"
    ),
    ''
  );
