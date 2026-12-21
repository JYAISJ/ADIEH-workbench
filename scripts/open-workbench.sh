#!/bin/bash
# 桌面「ADIEH工作台」启动器使用的脚本：
# 1) 若 http://localhost:5173 未启动，则用项目内的本地 Node 启动 Vite dev server；
# 2) 等待服务可用；
# 3) 用默认浏览器打开工作台。
# 可直接在终端执行：bash scripts/open-workbench.sh
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
URL="http://localhost:5173/"
LOG="${TMPDIR:-/tmp}/jyai-vite.log"

cd "$APP_DIR" || {
  echo "找不到项目目录：$APP_DIR"
  exit 1
}

if ! /usr/bin/curl -fsS --max-time 1 "$URL" >/dev/null 2>&1; then
  NODE_BIN="$APP_DIR/.tooling/node"
  # setup-macos.sh 会把本机实际找到的 Node 路径记在这里，Finder 启动时也能用
  if [ ! -x "$NODE_BIN" ] && [ -f "$APP_DIR/.runtime/node-path" ]; then
    SAVED_NODE="$(cat "$APP_DIR/.runtime/node-path" 2>/dev/null || true)"
    if [ -n "$SAVED_NODE" ] && [ -x "$SAVED_NODE" ]; then
      NODE_BIN="$SAVED_NODE"
    fi
  fi
  if [ ! -x "$NODE_BIN" ]; then
    NODE_BIN="$(command -v node 2>/dev/null || true)"
  fi
  # 兜底：DSH / nvm / volta 安装的 Node
  if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
    for candidate in "$HOME"/.dsh/dsh-runtimes/*/dependencies/node/bin/node "$HOME"/.nvm/versions/node/*/bin/node "$HOME"/.volta/bin/node; do
      if [ -x "$candidate" ]; then
        NODE_BIN="$candidate"
        break
      fi
    done
  fi
  if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
    echo "找不到可用的 Node（需要 $APP_DIR/.tooling/node 或系统 node）"
    exit 1
  fi
  if [ ! -f "$APP_DIR/node_modules/vite/bin/vite.js" ]; then
    echo "找不到 Vite：$APP_DIR/node_modules/vite/bin/vite.js，请先在项目中执行 pnpm install"
    exit 1
  fi

  /usr/bin/nohup "$NODE_BIN" "$APP_DIR/node_modules/vite/bin/vite.js" \
    --host --port 5173 --strictPort >"$LOG" 2>&1 </dev/null &

  i=0
  while [ "$i" -lt 60 ]; do
    if /usr/bin/curl -fsS --max-time 1 "$URL" >/dev/null 2>&1; then
      break
    fi
    /bin/sleep 0.5
    i=$((i + 1))
  done
fi

if ! /usr/bin/curl -fsS --max-time 1 "$URL" >/dev/null 2>&1; then
  echo "本地服务启动失败，日志在 $LOG"
  exit 1
fi

# 测试启动器时可设置 JYAI_NO_OPEN=1，避免弹浏览器。
if [ "${JYAI_NO_OPEN:-0}" != "1" ]; then
  /usr/bin/open "$URL"
fi
