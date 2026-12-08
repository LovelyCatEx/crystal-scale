#!/usr/bin/env bash
# 启动同目录下按 "appname-version-platform" 命名的二进制
# 例：crystal-scale-0.1.0-linux-x64
#     appname=crystal-scale  version=0.1.0  platform=linux-x64
#
# 用法：
#   ./run.sh -l            仅打印解析结果
#   ./run.sh [args...]     解析后直接启动二进制，args 原样透传
#
# 需要 root：创建 WireGuard 网卡、写入 iptables 规则、开启内核转发均为特权操作。
set -euo pipefail

BIN_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
SELF="$(basename -- "${BASH_SOURCE[0]}")"
ENV_FILE="$BIN_DIR/.env"

APPNAME=""
VERSION=""
PLATFORM=""

# 解析文件名：版本段 = 纯 x.y.z，其前为 appname，其后为 platform
# （platform 可能自带 "-"，如 linux-x64，所以必须从版本段切两刀）
parse_name() {
    local name="$1"
    local -a parts
    local i idx=-1

    IFS='-' read -r -a parts <<< "$name"
    for i in "${!parts[@]}"; do
        if [[ "${parts[$i]}" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
            idx=$i
            break
        fi
    done

    (( idx > 0 && idx < ${#parts[@]} - 1 )) || return 1

    APPNAME="$(IFS='-'; echo "${parts[*]:0:idx}")"
    VERSION="${parts[$idx]}"
    PLATFORM="$(IFS='-'; echo "${parts[*]:idx+1}")"
}

# 自动发现候选：非脚本、非 .sh、名字含至少两个 "-"
find_binary() {
    local -a candidates=()
    local f base

    while IFS= read -r -d '' f; do
        base="$(basename -- "$f")"
        [[ "$base" == "$SELF" || "$base" == *.sh ]] && continue
        [[ "$base" == *-*-* ]] || continue
        candidates+=("$f")
    done < <(find "$BIN_DIR" -maxdepth 1 -type f -print0)

    case ${#candidates[@]} in
        0) echo "error: no appname-version-platform file found in $BIN_DIR" >&2; return 1 ;;
        1) echo "${candidates[0]}" ;;
        *) echo "error: multiple candidates found; keep only one:" >&2
           printf '  %s\n' "${candidates[@]##*/}" >&2
           return 1 ;;
    esac
}

show_info() {
    printf 'appname : %s\nversion : %s\nplatform: %s\npath    : %s\n' \
        "$APPNAME" "$VERSION" "$PLATFORM" "$BINARY"
}

# 运行期配置：接口面板、数据目录、签名密钥
prepare_env() {
    mkdir -p "$BIN_DIR/data"

    if [[ ! -f "$ENV_FILE" ]]; then
        printf 'PORT=6010\n' > "$ENV_FILE"
    fi

    set -a
    # shellcheck disable=SC1090
    . "$ENV_FILE"
    set +a

    # JWT_SECRET 未配置时使用内置默认值，该值公开可查，可据此伪造令牌
    if [[ -z "${JWT_SECRET:-}" ]]; then
        JWT_SECRET="$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')"
        printf 'JWT_SECRET=%s\n' "$JWT_SECRET" >> "$ENV_FILE"
        chmod 600 "$ENV_FILE"
        echo "generated JWT_SECRET into $ENV_FILE" >&2
    fi

    export PORT="${PORT:-6010}"
    export JWT_SECRET
    export CRYSTAL_SCALE_HOME="${CRYSTAL_SCALE_HOME:-$BIN_DIR/data}"
}

main() {
    local list_only=0
    if [[ "${1:-}" == "-l" || "${1:-}" == "--list" ]]; then
        list_only=1
        shift
    fi

    BINARY="$(find_binary)" || exit 1

    if ! parse_name "$(basename -- "$BINARY")"; then
        echo "error: cannot parse '$(basename -- "$BINARY")'; expected appname-version-platform" >&2
        exit 1
    fi

    if (( list_only )); then
        show_info
        return 0
    fi

    if [[ "$(id -u)" -ne 0 ]]; then
        echo "error: root required: sudo $0" >&2
        exit 1
    fi

    if [[ ! -x "$BINARY" ]]; then
        chmod +x -- "$BINARY" || { echo "error: cannot chmod +x $BINARY" >&2; exit 1; }
    fi

    prepare_env

    echo "starting $APPNAME $VERSION ($PLATFORM)" >&2
    echo "  port: $PORT" >&2
    echo "  data: $CRYSTAL_SCALE_HOME" >&2
    exec "$BINARY" "$@"
}

main "$@"
