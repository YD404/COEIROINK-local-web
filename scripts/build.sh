#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TARGET="${1:-all}"
export PATH="${ROOT_DIR}/.tools/go/bin:${HOME}/.local/node/bin:${PATH}"

# SDカード保護のためキャッシュと一時ファイルはすべてプロジェクト配下（NAS）へ出力する
export npm_config_cache="${ROOT_DIR}/.cache/npm"
export GOPATH="${ROOT_DIR}/.cache/go"
export GOCACHE="${ROOT_DIR}/.cache/go-build"
export GOMODCACHE="${ROOT_DIR}/.cache/go/pkg/mod"
export GOTMPDIR="${ROOT_DIR}/.cache/tmp"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=768}"

mkdir -p "${npm_config_cache}" "${GOPATH}" "${GOCACHE}" "${GOMODCACHE}" "${GOTMPDIR}" "${ROOT_DIR}/build/web"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.jsが見つかりません。" >&2
  exit 1
fi
if ! command -v go >/dev/null 2>&1; then
  echo "Goが見つかりません。${ROOT_DIR}/.tools/go またはPATHへ配置してください。" >&2
  exit 1
fi

echo "=== [1/3] フロントエンドの依存関係確認とビルド ==="
cd "${ROOT_DIR}/web"
if [ ! -d node_modules ] || [ ! -f node_modules/@mui/icons-material/package.json ]; then
  npm ci --no-audit --no-fund
fi
node ./node_modules/typescript/bin/tsc --noEmit
npm run build

echo "=== [2/3] 静的ファイルを build/web へ配置 ==="
rm -rf "${ROOT_DIR}/build/web"
mv "${ROOT_DIR}/web/out" "${ROOT_DIR}/build/web"

echo "=== [3/3] バイナリのビルドとREADME同梱ZIPの生成 ==="
cd "${ROOT_DIR}/server"
go run ./cmd/pack -root "${ROOT_DIR}" -target "${TARGET}"

echo "完了: ${ROOT_DIR}/build/release/"
ls -lh "${ROOT_DIR}/build/release/"
