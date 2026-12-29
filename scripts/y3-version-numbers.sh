#!/bin/bash
# Prints the CHANGELOG.md numbers for a y3 Code version.
# Usage: bash scripts/y3-version-numbers.sh <T3 Code tag> <y3 commit or tag>
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
base=$1
version=$2
for name in "$base" "$version"; do
  git rev-parse --verify --quiet "$name^{commit}" >/dev/null || {
    echo "Unknown tag or commit: $name" >&2
    exit 1
  }
done
added=$(git diff "$base" "$version" -- '*.test.ts' '*.test.tsx' | grep -cE '^\+\s*it(\.each)?\(' || true)
removed=$(git diff "$base" "$version" -- '*.test.ts' '*.test.tsx' | grep -cE '^-\s*it(\.each)?\(' || true)
edited=$(git diff --diff-filter=MRD --name-only "$base" "$version" | grep -cv '\.md$' || true)
echo "Tests added: $((added - removed))"
echo "T3 Code files edited: $edited"
