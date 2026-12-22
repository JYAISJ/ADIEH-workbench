# ADIEH工作台 — 交接说明

## 项目概况

- 路径：`/Users/junyaoxu/Public/JYAI`
- 技术栈：Vite + React 19 + TypeScript + tldraw 5.7 + Tailwind CSS v4 + framer-motion。
- 它是浏览器 Web 应用，不是 macOS 原生应用；代码可在 macOS / Windows / Linux 的现代浏览器运行。
- 显示名称为 **ADIEH工作台**。项目目录仍叫 `JYAI`；当前 Mac 的 `ADIEH工作台.app` / `scripts/open-workbench.applescript` 保留当前项目绝对路径，其他启动/部署脚本按自身位置定位项目。
- macOS 双击启动器为 `ADIEH工作台.app`，Windows 为 `ADIEH工作台.cmd`；都会在 5173 未启动时启动 Vite 并打开 `http://localhost:5173/`。
- 新手/迁移说明见仓库根目录 `使用说明.md`。

## 运行与验证

- 本机沙箱用项目自带 Node：`.tooling/node`。
- 启动开发服务器：

  ```bash
  cd /Users/junyaoxu/Public/JYAI
  export PATH="$PWD/.tooling:$PATH"
  node_modules/.bin/vite --host --port 5173 --strictPort
  ```

- 构建 / 类型检查：

  ```bash
  PATH="$PWD/.tooling:$PATH" node_modules/.bin/tsc --noEmit
  PATH="$PWD/.tooling:$PATH" node_modules/.bin/vite build
  ```

- 自测脚本：

  ```bash
  export PATH="/Users/junyaoxu/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin:$PATH"
  node --experimental-strip-types scripts/test-api.mts
  node --experimental-strip-types scripts/test-libs.mts
  node scripts/test-proxy.mjs
  node scripts/verify-imgly.mjs
  ```

- pnpm 位于 `/Users/junyaoxu/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/pnpm/bin/pnpm.cjs`。
- `pnpm-workspace.yaml` 用 pnpm 11 的 `allowBuilds` 允许 `esbuild`/`protobufjs` 安装脚本；去掉它会让新电脑 `pnpm install` 以 `ERR_PNPM_IGNORED_BUILDS` 失败。

## 数据与存储（重要）

- **纯本地存储，没有账号/云端同步。** 云端备份方案已由用户暂时搁置。
- 当前画布：tldraw `persistenceKey="jyai-canvas-v1"`（浏览器 IndexedDB）。
- 项目库：IndexedDB `jyai-projects`，store `projects`。
- localStorage：背景色、API 设置、模型列表、当前项目 ID 等。
- API Key 存在本机 `localStorage` 的 `jyai.api.settings`，**不要打印、上传或同步出去**。
- 为保留用户旧数据，**不要随意修改** `jyai.*` 存储键、`jyai.canvas-v1`、`jyai-projects`；如果必须改，先提供迁移逻辑。

## 已实现的主要能力

- 抠图：`@imgly/background-removal`，自托管 `isnet_fp16` / onnxruntime WASM，模型约 95MB，位于 `public/imgly/`，不要删除。抠图结果通过 `insertCutoutShape` 作为新图片生成在原图右侧，原图保留（不要再改回覆盖原图）。
- 预制方案：`src/lib/promptPresets.ts` 保存 12 个提示词预设（来源用户上传的提示词文档，选项标题取每段前 4 个字），在创作面板底部选择后填入标题后的提示词正文。
- 调色：WebGL 优先，失败回退 Canvas 2D 256 级 LUT；PS 曲线（RGB + R/G/B）。
- AI 生成：全局任务管理器 `src/lib/aiJobs.ts`，后台存续、可取消、完成 toast；取消倒计时，改为持续“图片生成中”。
- AI 生成请求：Ark 强制 `stream:false`；客户端与 Vite 代理都会识别 SSE 流式响应并给出明确错误，避免长时间卡住。
- 生图速度优化：`src/lib/imageOptimize.ts` 在送模型前把超大参考图压到 1280px 长边（保留格式与透明）；Vite 代理改为流式转发；OpenAI 兼容参考图上传和生成结果解码并行化。
- Windows 适配：`Setup-Windows.cmd` + `scripts/setup-windows.ps1` 一键部署，`ADIEH工作台.cmd` + `scripts/open-workbench.ps1` 启动；安装/启动脚本都用 PowerShell，需 Node.js 20.19+ 或 22.12+。
- 下载：Blob → ObjectURL → `<a download>` → 延迟 revoke；跨域图片先 fetch/proxy/canvas。
- 模型过滤：默认只显示生图模型，可打开“显示全部模型”。
- 项目库：IndexedDB 快照/缩略图/名称/时间；新建、切换、重命名、删除。
- 上传/拖入图片后自动选中并展开顶部操作条。
- 顶部显示品牌：`ADIEH工作台`。

## UI 层级与踩坑（修改 UI 前必读）

- tldraw 内部层：`.tl-shapes` 约 z-index 300，`.tl-canvas-overlays` 约 500。
- 自定义浮层必须在 600 以上，当前约定：
  - 普通工具栏/顶部按钮：600
  - 调色/创作/生成同款面板：700
  - 项目库：950；标注弹窗：1000；进度/错误：1100；toast：1200
- **不要把自定义 UI 降回 40–130**，否则会被图片盖住，表现为菜单点不到、面板关不掉。
- `FloatingToolbar` 外层不要再用 `clipPath` 裁切动画，会把下拉菜单一起裁掉。
- `ColorDrawer` 必须有 outside-click/Esc 关闭监听（`useDismiss`）。
- `src/lib/canvas.ts` 的 `addImageFiles` 上传后自动选中新图片。

## 启动器

- `scripts/open-workbench.sh`：路径改为相对脚本自身位置；如果 5173 没有服务则优先用 `.tooling/node`、否则用系统/DSH Node 启动 Vite，等待就绪后 `open http://localhost:5173/`。
- `scripts/open-workbench.ps1` + 根目录 `ADIEH工作台.cmd`：Windows 对应实现。
- `scripts/open-workbench.applescript`：AppleScript 外壳，当前 `ADIEH工作台.app` 由它编译并指向当前项目路径。
- `Setup-Mac.command` / `scripts/setup-macos.sh`：Mac 一键部署，安装依赖、补齐模型、用当前路径重新编译 app，并刷新桌面启动器。
- `Setup-Windows.cmd` / `scripts/setup-windows.ps1`：Windows 一键部署，安装依赖、补齐模型、创建桌面快捷方式。
- `ADIEH工作台.app` 和 `scripts/open-workbench.applescript` 里的路径是当前 Mac 路径；换 Mac 或移动目录后重新运行 `bash scripts/setup-macos.sh`，不要直接搬旧 app。

## 交接时仍需注意的开放问题

- 真实 Ark / 其他生图 API 的端到端生成尚未由我这边使用用户 Key 验证；mock 验证了成功、500 失败、SSE 失败和关闭面板后继续生成。如仍卡住，先看页面红色错误、Base URL、模型名、分辨率。
- 手机端（iPhone/iPad）仅能浏览器访问，UI 未做移动端适配。
- 云端账号/同步尚未实现。
- `ADIEH工作台.app` 由 setup 脚本用 osacompile 生成；若桌面写入被系统拒绝，可从项目根目录手动拖。Windows 的桌面快捷方式由 setup 脚本创建。
- 需要 Node.js 20.19+ 或 22.12+；setup 脚本在 Mac 会尝试 Homebrew/DSH Node，在 Windows 会尝试 winget，但无网络/无包管理器时需手动安装。
- Windows 的 `.cmd` / `.ps1` 脚本已在 macOS 上完成静态检查，但尚未在真实 Windows 上执行验证；首次使用如遇路径/权限问题，优先看 PowerShell 报错。

## Git / GitHub

- 仓库：`origin` = `https://github.com/JYAISJ/ADIEH-workbench.git`（已公开，默认分支 `main`）。
- 首次上传包含源码和 `public/imgly` 95MB 自托管模型；`node_modules`、`.tooling`、`.pnpm-store`、`dist`、`.tmp` 已忽略。
- 不要提交 API Key、`.env` 或本地 localStorage 导出。**不要把 token 写进代码或 remote URL。**
- 上传时使用过 GitHub 设备码登录；后续推送如无凭据，重新用 `gh auth login` 或 GitHub 设备授权，不要复用/打印旧 token。
