-- AlterTable
ALTER TABLE "Project" ADD COLUMN "local_only_adopted_at" DATETIME;

-- CreateTable
CREATE TABLE "LocalOnlyKey" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "created_at" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "project_id" INTEGER NOT NULL,
    "key" TEXT NOT NULL,
    "created_by_id" INTEGER,
    CONSTRAINT "LocalOnlyKey_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "Project" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalOnlyKey_project_id_key_key" ON "LocalOnlyKey"("project_id", "key");
