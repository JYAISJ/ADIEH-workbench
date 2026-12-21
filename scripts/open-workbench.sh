#!/bin/bash
# 桌面「ADIEH工作台」启动器使用的脚本：
# 1) 若 http://localhost:5173 未启动，则用项目内的本地 Node 启动 Vite dev server；
# 2) 等待服务可用；
# 3) 用默认浏览器打开工作台。
# 可直接在终端执行：bash scripts/open-workbench.sh
set -u

APP_DIR="/Users/junyaoxu/Public/JYAI"
URL="http://localhost:5173/"
LOG="/tmp/jyai-vite.log"

cd "$APP_DIR" || {
  echo "找不到项目目录：$APP_DIR"
  exit 1
}

if ! /usr/bin/curl -fsS --max-time 1 "$URL" >/dev/null 2>&1; then
  NODE_BIN="$APP_DIR/.tooling/node"
  if [ ! -x "$NODE_BIN" ]; then
    NODE_BIN="$(command -v node 2>/dev/null || true)"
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
