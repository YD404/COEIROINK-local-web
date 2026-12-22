#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS_DIR="${ROOT_DIR}/.tools"
TMP_DIR="${ROOT_DIR}/.cache/tmp"
mkdir -p "${TOOLS_DIR}" "${TMP_DIR}"

ARCH="$(uname -m)"
case "${ARCH}" in
  aarch64|arm64) GO_ARCH="arm64" ;;
  x86_64|amd64) GO_ARCH="amd64" ;;
  *) echo "未対応のアーキテクチャです: ${ARCH}" >&2; exit 1 ;;
esac

GO_VER="$(curl -fsSL "https://go.dev/VERSION?m=text" | head -n 1 | tr -d '\r\n')"
TARBALL="${TMP_DIR}/${GO_VER}.linux-${GO_ARCH}.tar.gz"
URL="https://go.dev/dl/${GO_VER}.linux-${GO_ARCH}.tar.gz"

echo "Go ${GO_VER} (linux-${GO_ARCH}) を ${TOOLS_DIR}/go へ導入します..."
curl -fSL "${URL}" -o "${TARBALL}"
rm -rf "${TOOLS_DIR}/go"
tar -C "${TOOLS_DIR}" -xzf "${TARBALL}"
rm -f "${TARBALL}"

"${TOOLS_DIR}/go/bin/go" version
