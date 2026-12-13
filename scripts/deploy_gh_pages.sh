#!/usr/bin/env bash
set -euo pipefail

# Build the static bundle for GitHub Pages and publish dist/ cleanly to the gh-pages branch.
# Keeps main free of hashed build artifacts and requires zero GitHub Actions workflows.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${ROOT_DIR}"

BASE_PATH="${VITE_BASE_PATH:-/europe-data-center-map/}"
REMOTE_NAME="${GIT_REMOTE:-origin}"
REMOTE_URL="$(git remote get-url "${REMOTE_NAME}")"

echo "Building production bundle with VITE_BASE_PATH=${BASE_PATH}..."
VITE_BASE_PATH="${BASE_PATH}" bun run build

if [[ ! -f "dist/index.html" ]]; then
  echo "Error: dist/index.html not found after build." >&2
  exit 1
fi

touch dist/.nojekyll

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

cp -R dist/. "${TMP_DIR}/"

(
  cd "${TMP_DIR}"
  git init -q -b gh-pages
  git config user.name "$(git -C "${ROOT_DIR}" config user.name || echo 'GitHub Pages Deploy')"
  git config user.email "$(git -C "${ROOT_DIR}" config user.email || echo 'deploy@users.noreply.github.com')"
  git add -A
  git commit -q -m "Deploy GitHub Pages ($(date -u '+%Y-%m-%d %H:%M UTC'))"
  git push -f "${REMOTE_URL}" gh-pages:gh-pages
)

echo "Deployed dist/ to ${REMOTE_NAME} (branch gh-pages)."
