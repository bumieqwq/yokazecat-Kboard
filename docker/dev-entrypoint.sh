#!/usr/bin/env sh
set -eu

cd /app

LOCK_HASH_FILE="/app/node_modules/.kboard-lock.sha256"
CURRENT_HASH="$(sha256sum /app/pnpm-lock.yaml | awk '{print $1}')"
STORED_HASH=""
if [ -f "$LOCK_HASH_FILE" ]; then
  STORED_HASH="$(cat "$LOCK_HASH_FILE")"
fi

# 若命名卷中的 node_modules 为空或 pnpm-lock.yaml 发生变更，自动同步 Linux 原生依赖
if [ ! -d "/app/node_modules/.pnpm" ] || [ "$CURRENT_HASH" != "$STORED_HASH" ]; then
  echo "[kboard-dev] syncing Linux node_modules with pnpm-lock.yaml..."
  pnpm install --frozen-lockfile
  printf "%s" "$CURRENT_HASH" > "$LOCK_HASH_FILE"
fi

exec "$@"
