#!/bin/bash
# ADIEH工作台 — macOS 一键部署/初始化脚本
# 用法：bash scripts/setup-macos.sh
set -u
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
DSH_PNPM=""
for candidate in "$HOME"/.dsh/dsh-runtimes/*/dependencies/pnpm/bin/pnpm.cjs; do
  if [ -f "$candidate" ]; then
    DSH_PNPM="$candidate"
    break
  fi
done

echo "项目目录：$APP_DIR"
cd "$APP_DIR" || { echo "无法进入项目目录：$APP_DIR"; exit 1; }

NODE_BIN="$APP_DIR/.tooling/node"
if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node 2>/dev/null || true)"
fi
# 在 DSH 环境中，DSH 自带的 Node 也可以直接复用
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  for candidate in "$HOME"/.dsh/dsh-runtimes/*/dependencies/node/bin/node; do
    if [ -x "$candidate" ]; then
      NODE_BIN="$candidate"
      break
    fi
  done
fi
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  if command -v brew >/dev/null 2>&1; then
    echo "未找到 Node.js，尝试通过 Homebrew 安装 Node.js LTS（可能需要几分钟）…"
    brew install node
    NODE_BIN="$(command -v node 2>/dev/null || true)"
  fi
fi
if [ -z "$NODE_BIN" ] || [ ! -x "$NODE_BIN" ]; then
  echo "找不到 Node.js。请先安装 Node.js 20.19 或更高版本（https://nodejs.org/），或使用 Homebrew：brew install node"
  exit 1
fi

NODE_VER="$("$NODE_BIN" -p "process.versions.node" 2>/dev/null || echo 0.0.0)"
MAJOR="${NODE_VER%%.*}"
REST="${NODE_VER#*.}"
MINOR="${REST%%.*}"
if { [ "$MAJOR" -eq 20 ] && [ "$MINOR" -ge 19 ]; } || { [ "$MAJOR" -eq 22 ] && [ "$MINOR" -ge 12 ]; } || [ "$MAJOR" -gt 22 ]; then
  :
else
  echo "当前 Node 版本为 ${NODE_VER}，Vite 7 需要 Node 20.19+ 或 22.12+，请升级 Node.js。"
  exit 1
fi
echo "Node：$NODE_BIN ($NODE_VER)"
mkdir -p "$APP_DIR/.runtime"
printf '%s\n' "$NODE_BIN" > "$APP_DIR/.runtime/node-path"

run_pnpm() {
  if command -v pnpm >/dev/null 2>&1; then
    pnpm "$@"
  elif [ -f "$DSH_PNPM" ]; then
    "$NODE_BIN" "$DSH_PNPM" "$@"
  elif command -v npx >/dev/null 2>&1; then
    npx --yes pnpm@11.28.5 "$@"
  else
    echo "找不到 pnpm，也找不到 npx。请安装 pnpm：npm install -g pnpm"
    return 1
  fi
}

echo "安装依赖（pnpm install）…"
run_pnpm install || { echo "依赖安装失败，请检查网络或 pnpm 配置。"; exit 1; }

if [ ! -f "$APP_DIR/node_modules/vite/bin/vite.js" ]; then
  echo "依赖安装后仍找不到 Vite，请确认在项目根目录执行 pnpm install。"
  exit 1
fi

if [ ! -f "$APP_DIR/public/imgly/resources.json" ]; then
  echo "未找到 public/imgly 自托管模型，开始下载（约 95MB）…"
  run_pnpm run download:imgly || { echo "抠图模型下载失败，可继续使用其他功能，稍后重试。"; }
fi

# 生成/刷新 macOS 双击启动器，让 .app 指向当前目录
if [ -d "$APP_DIR/scripts" ] && [ -f "$APP_DIR/scripts/open-workbench.sh" ]; then
  TMP_DIR="$(mktemp -d -t adieh-launcher)"
  SCRIPT_PATH="$APP_DIR/scripts/open-workbench.sh"
  ESCAPED_PATH="$(printf '%s' "$SCRIPT_PATH" | sed 's/\\/\\\\/g; s/"/\\"/g')"
  cat > "$TMP_DIR/launcher.applescript" <<EOF
set scriptPath to "$ESCAPED_PATH"
try
    do shell script "/bin/bash " & quoted form of scriptPath
on error errMsg
    display dialog "ADIEH工作台启动失败：" & errMsg buttons {"好"} default button 1 with icon stop
end try
EOF
  if command -v osacompile >/dev/null 2>&1; then
    rm -rf "$APP_DIR/ADIEH工作台.app"
    if osacompile -o "$APP_DIR/ADIEH工作台.app" "$TMP_DIR/launcher.applescript"; then
      echo "已生成启动器：$APP_DIR/ADIEH工作台.app"
      if [ -d "$HOME/Desktop" ]; then
        rm -rf "$HOME/Desktop/ADIEH工作台.app"
        cp -R "$APP_DIR/ADIEH工作台.app" "$HOME/Desktop/ADIEH工作台.app" 2>/dev/null \
          && echo "已刷新桌面启动器。" \
          || echo "（桌面复制失败，可以从项目根目录手动拖过去）"
      fi
    else
      echo "启动器编译失败，但 pnpm install 已完成；可直接运行 pnpm dev。"
    fi
  else
    echo "找不到 osacompile，跳过 macOS 启动器。"
  fi
  rm -rf "$TMP_DIR"
fi

cat <<EOF

部署完成。

Mac 启动：
  1. 双击 $APP_DIR/ADIEH工作台.app
  2. 或在该目录执行 pnpm dev，然后打开 http://localhost:5173/

注意：
  - 启动器使用当前绝对路径 ${APP_DIR}；移动整个项目后请重新运行本脚本。
  - .tooling 仅当前环境使用；其他 Mac 使用系统/Homebrew Node。
  - 首次抠图需加载约 95MB 模型；第一次会稍慢。
EOF
