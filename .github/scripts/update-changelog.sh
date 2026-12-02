#!/bin/sh
# Insert release notes (stdin) into CHANGELOG.md under [Unreleased] as the entry
# for a tag. The notes' own "## vX" heading and "Full history" footer are dropped.
set -eu

raw="${1:-${GITHUB_REF_NAME:-}}"
if [ -z "$raw" ]; then
  echo "usage: update-changelog.sh <version> < notes.md" >&2
  exit 1
fi
version="${raw#v}"

if grep -q "^## \[${version}\]" CHANGELOG.md; then
  echo "CHANGELOG.md already has ${version}"
  exit 0
fi

body=$(mktemp)
grep -v -e '^## ' -e '^Full history:' > "$body"

VERSION="$version" BODY_FILE="$body" node -e '
const fs = require("fs");
const { VERSION, BODY_FILE } = process.env;
const body = fs.readFileSync(BODY_FILE, "utf8").trim();
const date = new Date().toISOString().slice(0, 10);
const marker = "## [Unreleased]";
const text = fs.readFileSync("CHANGELOG.md", "utf8");
if (!text.includes(marker)) throw new Error("CHANGELOG.md has no [Unreleased] section");
const entry = `${marker}\n\n## [${VERSION}] - ${date}\n\n${body}\n`;
const heading = /^## \[Unreleased\][ \t]*\r?\n/m;
fs.writeFileSync("CHANGELOG.md", text.replace(heading, () => entry));
'
echo "CHANGELOG.md updated for ${version}"
