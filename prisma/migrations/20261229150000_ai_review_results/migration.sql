-- Cached AI review verdicts per key/locale. A row is reused only while its
-- input fingerprint (source + previous source + translation + model) matches.
CREATE TABLE "AiReviewResult" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" DATETIME NOT NULL,
    "i18n_key_id" INTEGER NOT NULL,
    "locale" TEXT NOT NULL,
    "input_fingerprint" TEXT NOT NULL,
    "verdict" TEXT NOT NULL,
    "reason" TEXT,
    "suggestion" TEXT,
    "model" TEXT NOT NULL,
    CONSTRAINT "AiReviewResult_i18n_key_id_fkey" FOREIGN KEY ("i18n_key_id") REFERENCES "I18nKey" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "AiReviewResult_i18n_key_id_locale_key" ON "AiReviewResult"("i18n_key_id", "locale");
