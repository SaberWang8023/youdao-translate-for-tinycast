#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
rev=9c27be6a310f152c0755c6a8c05a96df4e575739
src=Tinycast/Features/Extensions/Model/Protocol
repo="${TINYCAST_REPO:-$PWD/../../OpenSourceCode/tinycast}"
dst=Vendor/TinycastProtocol
mkdir -p Vendor
tmp=$(mktemp -d Vendor/build.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
if ! git -C "$repo" cat-file -e "$rev^{commit}" 2>/dev/null; then
    repo="$tmp/upstream"
    git init --quiet "$repo"
    git -C "$repo" fetch --quiet --depth=1 https://github.com/abue-ammar/tinycast.git "$rev"
fi
git -C "$repo" archive "$rev" "$src" Sources/ProcessIO/PipeFraming.swift LICENSE | tar -x -C "$tmp"
mv "$tmp/Sources/ProcessIO/PipeFraming.swift" "$tmp/$src/"
mv "$tmp/LICENSE" Vendor/LICENSE
if ! diff -qr "$tmp/$src" "$dst" >/dev/null 2>&1; then
    if [[ -d "$dst" ]]; then mv "$dst" "$tmp/old"; fi
    mv "$tmp/$src" "$dst"
fi
