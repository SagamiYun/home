#!/usr/bin/env bash
# Upload transcoded ASMR MP3 clips to a Cloudflare R2 bucket via wrangler.
# Requires R2 to be enabled in the Cloudflare Dashboard and an active wrangler
# login (or CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID in environment).
#
# Usage:
#   ./scripts/upload_asmr_r2.sh <r2-bucket-name> [key-prefix] [--dry-run]
#
# After uploading and attaching a public domain, switch audio delivery in ONE line:
#   asmr/tracks.json -> "audio_base_url": "https://<your-r2-public-domain>/asmr/audio/"

set -euo pipefail

if [[ $# -lt 1 ]]; then
  echo "Usage: $0 <r2-bucket-name> [key-prefix=asmr/audio] [--dry-run]" >&2
  exit 2
fi

BUCKET="$1"
PREFIX="${2:-asmr/audio}"
DRY_RUN="${3:-}"
if [[ "${PREFIX}" == "--dry-run" ]]; then
  PREFIX="asmr/audio"
  DRY_RUN="--dry-run"
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
AUDIO_DIR="${SCRIPT_DIR}/../asmr/audio"

if ! command -v wrangler >/dev/null 2>&1; then
  echo "ERR: wrangler not found in PATH" >&2
  exit 1
fi

shopt -s nullglob
FILES=("${AUDIO_DIR}"/*.mp3)
if [[ ${#FILES[@]} -eq 0 ]]; then
  echo "ERR: no .mp3 files found in ${AUDIO_DIR}" >&2
  exit 1
fi

echo "Found ${#FILES[@]} MP3 files in ${AUDIO_DIR}"
for f in "${FILES[@]}"; do
  base="$(basename "$f")"
  key="${PREFIX%/}/${base}"
  if [[ "${DRY_RUN}" == "--dry-run" ]]; then
    echo "[DRY-RUN] wrangler r2 object put \"${BUCKET}/${key}\" --remote --file \"${f}\" --content-type \"audio/mpeg\" --cache-control \"public, max-age=31536000, immutable\""
  else
    wrangler r2 object put "${BUCKET}/${key}" \
      --remote \
      --file "${f}" \
      --content-type "audio/mpeg" \
      --cache-control "public, max-age=31536000, immutable"
  fi
done

echo ""
echo "Done. To switch /asmr/ audio delivery to R2 in one line, update:"
echo "  asmr/tracks.json -> \"audio_base_url\": \"https://<your-r2-public-domain>/${PREFIX%/}/\""
