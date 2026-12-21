# ADIEH工作台 — 交接说明

## 项目概况

- 路径：`/Users/junyaoxu/Public/JYAI`
- 技术栈：Vite + React 19 + TypeScript + tldraw 5.7 + Tailwind CSS v4 + framer-motion。
- 它是浏览器 Web 应用，不是 macOS 原生应用；代码可在 macOS / Windows / Linux 的现代浏览器运行。
- 显示名称为 **ADIEH工作台**。项目目录仍叫 `JYAI`，启动器和脚本内使用这个绝对路径。
- 桌面/项目根目录的 `ADIEH工作台.app` 是 macOS 双击启动器：自动启动本地 Vite 服务并打开 `http://localhost:5173/`。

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

- `scripts/open-workbench.sh`：如果 5173 没有服务则用 `.tooling/node` 启动 Vite，等待就绪后 `open http://localhost:5173/`。
- `scripts/open-workbench.applescript`：AppleScript 外壳，编译成 `ADIEH工作台.app`。
- 启动器使用绝对路径 `/Users/junyaoxu/Public/JYAI`；如果移动项目目录，必须同时改脚本和重新编译 app。

## 交接时仍需注意的开放问题

- 真实 Ark / 其他生图 API 的端到端生成尚未由我这边使用用户 Key 验证；mock 验证了成功、500 失败、SSE 失败和关闭面板后继续生成。如仍卡住，先看页面红色错误、Base URL、模型名、分辨率。
- 手机端（iPhone/iPad）仅能浏览器访问，UI 未做移动端适配。
- 云端账号/同步尚未实现。
- 当前 `ADIEH工作台.app` 无法由自动化直接写到桌面（系统权限）；用户可将它拖到桌面，或直接在项目根目录双击。

## Git / GitHub

- 仓库：`origin` = `https://github.com/JYAISJ/ADIEH-workbench.git`（私有，默认分支 `main`）。
- 首次上传包含源码和 `public/imgly` 95MB 自托管模型；`node_modules`、`.tooling`、`.pnpm-store`、`dist`、`.tmp` 已忽略。
- 不要提交 API Key、`.env` 或本地 localStorage 导出。**不要把 token 写进代码或 remote URL。**
- 上传时使用过 GitHub 设备码登录；后续推送如无凭据，重新用 `gh auth login` 或 GitHub 设备授权，不要复用/打印旧 token。
