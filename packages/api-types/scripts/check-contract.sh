#!/usr/bin/env bash
# Feature 027 (FR-025 to FR-027): fail when a change to packages/api-types is breaking by the rules of docs/reference/compatibility.md,
# unless the change is marked as intended.
#
#   scripts/check-contract.sh [base-ref]        base-ref defaults to origin/main (the revision to compare against)
#
# Two checks run, side by side with the existing drift check (`npm run generate`, contract_schema.rs):
#   1. oasdiff over the three OpenAPI files (it follows the external $ref files and reads OpenAPI 3.1 without flags);
#      severities from openapi/oasdiff-severity.txt. Uses a local `oasdiff` if there is one, else the pinned container image.
#   2. scripts/contract-surface.mjs over the JSON Schema files, for what oasdiff cannot see (see docs/ci.md).
# An intended break is marked by the text `contract-break: <reason>` in a commit message since the base, or in the pull request
# description (environment variable PR_BODY). The marker turns the failure into a visible notice; it does not skip the checks.
set -uo pipefail

HERE="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
BASE_REF="${1:-origin/main}"
OASDIFF_IMAGE="${OASDIFF_IMAGE:-tufin/oasdiff@sha256:5c8c74b169cae3af1de9f2293baed9158cec0a8440b4de87782ed2f4131db623}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/base" "$WORK/rev"
git -C "$REPO" rev-parse --verify --quiet "$BASE_REF^{commit}" >/dev/null || { echo "check-contract: unknown base revision '$BASE_REF'" >&2; exit 2; }
git -C "$REPO" archive "$BASE_REF" -- packages/api-types/openapi packages/api-types/schemas | tar -x -C "$WORK/base"
cp -R "$HERE/openapi" "$HERE/schemas" "$WORK/rev/"
mkdir -p "$WORK/rev-root/packages/api-types" "$WORK/base-root"
BASE_DIR="$WORK/base/packages/api-types"
REV_DIR="$WORK/rev"
# oasdiff reads no comments: the file keeps its explanation in # lines for people, the copy it is given does not
grep -v -e '^#' -e '^$' "$HERE/openapi/oasdiff-severity.txt" > "$WORK/severity.txt"

status=0
run_oasdiff() { # run_oasdiff <file>
  local f="$1"
  if command -v oasdiff >/dev/null 2>&1; then
    oasdiff breaking "$BASE_DIR/openapi/$f" "$REV_DIR/openapi/$f" --severity-levels "$WORK/severity.txt" --fail-on ERR
  else
    docker run --rm -v "$WORK:/w" -w /w "$OASDIFF_IMAGE" breaking "base/packages/api-types/openapi/$f" "rev/openapi/$f" --severity-levels severity.txt --fail-on ERR
  fi
}

echo "== oasdiff against $BASE_REF"
for f in openapi.yaml quote-api.yaml asset-api.yaml; do
  [ -f "$BASE_DIR/openapi/$f" ] || { echo "(new file $f: nothing to compare)"; continue; }
  echo "-- $f"
  run_oasdiff "$f" || status=1
done

echo "== JSON Schema surface against $BASE_REF"
node "$HERE/scripts/contract-surface.mjs" "$BASE_DIR/schemas" "$REV_DIR/schemas" || status=1

if [ "$status" -ne 0 ]; then
  marker="$(git -C "$REPO" log "$BASE_REF..HEAD" --format=%B 2>/dev/null | grep -i '^contract-break:' || true)"
  marker="$marker${PR_BODY:+$(printf '%s\n' "$PR_BODY" | grep -i '^contract-break:' || true)}"
  if [ -n "$marker" ]; then
    echo
    echo "NOTICE: breaking change marked as intended:"
    echo "$marker"
    exit 0
  fi
  echo
  echo "FAIL: the public contract changed in a breaking way. If this is intended, put a line 'contract-break: <reason>' in a commit message or the pull request description." >&2
  exit 1
fi
echo "contract: no breaking change"
