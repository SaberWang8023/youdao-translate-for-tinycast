#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
Scripts/pack.sh
root="$HOME/Library/Application Support/com.abueammar.tinycast.dev"
name=youdao-translate.tcext
target="$root/DeveloperExtensions/$name"
mkdir -p "$root/DeveloperExtensions"
work=$(mktemp -d "$root/install.XXXXXX")
trap 'rm -rf "$work"' EXIT
ditto ".build/$name" "$work/$name"
codesign --verify --strict "$work/$name"
if [[ -e "$target" || -L "$target" ]]; then
    backup=$(mktemp -d "$root/youdao-backup.XXXXXX")
    mv "$target" "$backup/$name"
    echo "上一版保留在 $backup/$name"
fi
if ! mv "$work/$name" "$target"; then
    if [[ -n "${backup:-}" ]]; then mv "$backup/$name" "$target"; fi
    exit 1
fi
echo "已安装到 ${target}，请重新打开 Tinycast Dev 的扩展设置以刷新列表。"
