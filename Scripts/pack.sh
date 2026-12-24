#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
Scripts/prepare.sh
swift build -c release
bin=$(swift build -c release --show-bin-path)/Translate
id=youdao-translate
bundle="$PWD/.build/$id.tcext"
tmp=$(mktemp -d .build/pack.XXXXXX)
trap 'rm -rf "$tmp"' EXIT
dir="$tmp/$id.tcext/Contents"
mkdir -p "$dir/MacOS" "$dir/Resources/assets"
"$bin" --pack > "$dir/Resources/extension.json"
cp assets/translate.png "$dir/Resources/assets/"
install -m 755 "$bin" "$dir/MacOS/$id"
codesign --force --sign - "$dir/MacOS/$id"
if [[ -d "$bundle" ]]; then mv "$bundle" "$tmp/old"; fi
mv "$tmp/$id.tcext" "$bundle"
echo "$bundle"
