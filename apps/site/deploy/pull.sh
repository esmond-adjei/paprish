#!/usr/bin/env bash
# Runs on the server: fetches the installers named in next/SHA256SUMS from GitHub and keeps only whole ones.
# usage: pull.sh          fetch what is missing, beside the installers now offered
#        pull.sh prune    drop the installers no longer offered
set -euo pipefail
cd "$(dirname "$0")/downloads"
if [ "${1:-}" = prune ]; then
  for f in Paprish-*; do grep -qF "  $f" SHA256SUMS || rm -- "$f"; done
  exit
fi
tag=$(cat ../next/TAG)
while read -r sum file; do
  if [ -f "$file" ] && echo "$sum  $file" | sha256sum --check --status; then echo "have $file"; continue; fi
  curl -fsSL --retry 3 -o "$file.part" "https://github.com/esmond-adjei/paprish/releases/download/$tag/$file"
  echo "$sum  $file.part" | sha256sum --check --quiet
  mv "$file.part" "$file"
  echo "got $file"
done <../next/SHA256SUMS
cp ../next/SHA256SUMS SHA256SUMS
