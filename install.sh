#!/bin/bash
# plugin/をOpenDeckのプラグインフォルダへコピーし、起動中のOpenDeckに読み込み直させる。
set -euo pipefail

id=local.audiocontrol.sdPlugin
dest="${XDG_CONFIG_HOME:-$HOME/.config}/opendeck/plugins/$id"

src="$(dirname "$0")/plugin"

# OpenDeckの再読み込みは、開いているウィンドウのアクション一覧を更新しない。
manifest_changed=false
cmp -s "$src/manifest.json" "$dest/manifest.json" || manifest_changed=true

mkdir -p "$dest"
rsync -a --delete "$src/" "$dest/"
echo "コピーした: $dest"

if pgrep -x opendeck >/dev/null; then
	opendeck --reload-plugin "$id"
	echo "OpenDeckに再読み込みを依頼した"
	if $manifest_changed; then
		echo "manifest.jsonが変わった。アクション一覧に反映するにはOpenDeckを再起動する"
	fi
else
	echo "OpenDeckは起動していない。次回の起動時に読み込まれる"
fi
