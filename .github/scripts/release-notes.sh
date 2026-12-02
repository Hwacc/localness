#!/bin/sh
# Print markdown notes for $GITHUB_REF_NAME vs the previous v*.*.* tag.
set -eu

tag="${GITHUB_REF_NAME:-}"
if [ -z "$tag" ]; then
  echo "GITHUB_REF_NAME is empty" >&2
  exit 1
fi

case "$tag" in
  *-*) only_stable='' ;;
  *) only_stable=1 ;;
esac

# versionsort.suffix makes v1.0.0 sort above v1.0.0-rc.N. The base is the tag just
# below the current one; a stable release skips pre-releases so it covers the whole cycle.
prev=$(
  git -c versionsort.suffix=- tag --list 'v*.*.*' --sort=-version:refname \
    | awk -v cur="$tag" -v stable="$only_stable" '
        stable && index($0, "-") { next }
        found { print; exit }
        $0 == cur { found = 1 }'
)

echo "## ${tag}"
echo
if [ -n "$prev" ]; then
  echo "Changes since ${prev}:"
  echo
  git log --no-merges \
    --invert-grep --grep='^chore: set package.json version' \
    --pretty=format:'- %s (%h)' "${prev}..${tag}"
  echo
else
  echo "First tagged release."
  echo
  git log --no-merges \
    --invert-grep --grep='^chore: set package.json version' \
    --pretty=format:'- %s (%h)' "$tag"
  echo
fi
echo
echo "Full history: https://github.com/${GITHUB_REPOSITORY}/releases/tag/${tag}"
