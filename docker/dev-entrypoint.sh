#!/usr/bin/env sh
set -eu

cd /app

# 若命名卷中的 node_modules 为空或依赖变更，自动同步 Linux 原生依赖
if [ ! -d "/app/node_modules/.pnpm" ]; then
  echo "[kboard-dev] initializing Linux node_modules in container volume..."
  pnpm install --frozen-lockfile
fi

exec "$@"
