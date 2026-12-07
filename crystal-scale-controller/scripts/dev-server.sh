#!/usr/bin/env bash
#
# 以 root 运行控制平面的开发服务器。
#
# 需要 root 的原因:创建 WireGuard 接口(Linux 的 `ip link`、macOS 的 utun)都是特权操作。
# 需要这个包装的原因:sudo 会重置 PATH 与 HOME,而服务端依赖的 `wg`、`wireguard-go`、`ifconfig`、
# 以及包脚本内部调用的 `bun` 都不在 root 的默认 PATH 里;`os.homedir()` 在 root 下返回 /var/root,
# 数据库会落到错误的位置。
#
# 用法:
#   sudo ./crystal-scale-controller/scripts/dev-server.sh
#
# 前端仍以你自己的身份另开一个终端跑:
#   bun run --cwd crystal-scale-controller dev:web

set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "需要 root:sudo $0" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -n "${SUDO_USER:-}" ]; then
  USER_HOME="$(eval echo "~$SUDO_USER")"
else
  USER_HOME="$HOME"
fi

BUN=""
for candidate in "$USER_HOME/.bun/bin/bun" /opt/homebrew/bin/bun /usr/local/bin/bun /usr/bin/bun; do
  if [ -x "$candidate" ]; then
    BUN="$candidate"
    break
  fi
done

if [ -z "$BUN" ]; then
  echo "找不到 bun;请先在普通用户下安装" >&2
  exit 1
fi

export PATH="$USER_HOME/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/sbin"
export CRYSTAL_SCALE_HOME="${CRYSTAL_SCALE_HOME:-$USER_HOME/.crystalscale}"

echo "crystal-scale dev server"
echo "  data: $CRYSTAL_SCALE_HOME"
echo "  web:  bun run --cwd crystal-scale-controller dev:web  →  http://localhost:6011"
echo

exec "$BUN" run --cwd "$ROOT/server" dev
