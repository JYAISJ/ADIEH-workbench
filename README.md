# ADIEH工作台

Lovart 极简风格的无限画布 AI 图像工作台，基于 **Vite + React + TypeScript + tldraw + Tailwind CSS**。

> 仓库公开：<https://github.com/JYAISJ/ADIEH-workbench>。任何人可直接访问、下载、克隆、部署 Mac / Windows 版本。

> **Mac / Windows 使用与迁移说明：[使用说明.md](使用说明.md)**。Windows 与 Mac 共用同一套代码，只是启动脚本不同。

已具备的完整能力：

- 全屏无限画布：滚轮缩放、空格拖拽平移、框选/多选、撤销重做（Ctrl/Cmd+Z，右下角也有撤销/重做按钮）
- 原生拖图：把 PNG / JPG / WebP 直接拖到画布任意位置松手即嵌入（底部工具条保留上传按钮；上传/拖入后自动选中并展开顶部操作条）
- 左上角可折叠 Figma 式图层面板（默认收起）：展开/折叠组、拖拽调层级、显隐、锁定、双击重命名、点击定位
- 单选/多选悬浮操作条：**无损调色（亮度/对比度/饱和度/色相 + PS 风格曲线；WebGL 优先 / Canvas 2D 256 级 LUT 自动回退）**、**本地免费抠图（@imgly，isnet_fp16 自托管模型，含进度轻提示；结果作为新图片生成在原图右侧、原图保留，可撤销新增；失败弹窗会显示原因并可重试或切换 API 抠图）**、**导出 PNG/JPG**、旋转 90°、翻转、层级上下移、删除
- AI 后台任务：生成任务进入全局任务管理器，切换选区、点空白、关闭面板都不会取消（只能主动点取消）；占位卡片持续显示明确的「图片生成中，请稍候…」状态（不再用倒计时/收尾文案），生成完成后即使没选中占位也会自动替换并提示
- 占位比例锁定：在创作浮层里选比例（或自定义宽高）时，画布上的 AI 占位卡片实时同步宽高比与尺寸；手动缩放时也锁定比例；生成结果按该尺寸落位
- 生成同款：AI 生成图片的顶部操作条新增「生成同款」，回填提示词与参考图缩略图，可继续上传/增删/替换参考图并一键再次生成
- 项目库：左上角图层开关旁新增项目库图标；支持保存当前画布快照（缩略图 + 名称 + 更新时间存 IndexedDB）、新建项目、切换加载、重命名、删除；localStorage 只保存当前项目 ID
- 下载修复：单图下载先拿 Blob，再创建临时 ObjectURL 触发下载并延迟释放；外链跨域依次尝试直连、本地代理与 Canvas，失败会明确提示
- 生图速度优化：参考图送模型前自动压到 1280px 长边（保留格式与透明），代理响应改为流式转发，OpenAI 兼容参考图上传与生成结果解码均改为并行；4K/超清模型自身推理仍会比 1K 慢
- Windows 支持：提供 `Setup-Windows.cmd` 一键部署、`ADIEH工作台.cmd` 启动器及桌面快捷方式；Mac 使用 `Setup-Mac.command` / `scripts/setup-macos.sh`
- 模型过滤：`/models` 默认只保留生图模型（Seedream / gpt-image / dall-e / flux / sd / sdxl / nano-banana / imagen / recraft / ideogram / wan / qwen-image 等），过滤对话、Embedding、TTS/ASR、Rerank、Moderation；可打开「显示全部模型」
- 矩阵自动排序编组：近似正方形排列 + 间距/列数微调 + 自动编组 + 取消编组
- 右上角直出式背景色盘：可拖动拾色 + Hex + 快捷色块，实时生效并持久化到 localStorage
- AI 预设图片：底部 AI 按钮先在画布中心生成 200×200 占位小方块，点击方块弹出 Lovart 风格创作浮层（参考图 + 提示词 + 比例/分辨率 + 模型 + 生成）→ **真正调用已配置的 API 生成**（OpenAI 兼容 `/images/generations`、`/images/edits`，火山方舟 Seedream `/images/generations` 的 JSON `image` 字段，以及 Google 原生 Gemini / Nano Banana `:generateContent`）；参考图支持**单击选中，再次点击 / 双击 / 点「标注」进入 80vw×80vh 标注弹窗**（画圈/画笔/文本/撤销/清空/保存合成），并支持**从画布选择已有图片**作为参考图；底部提供**预制方案**（12 个提示词预设，选项标题取每段前 4 个字，选中后填入标题后的提示词正文）
- 模型选择：API 设置里可拉取 `/models` 保存模型列表；创作浮层的模型下拉支持**搜索、刷新、手动输入并加入列表**，可选用你接口下所有模型（含 `ep-...` 接入点）
- 弹层管理：所有下拉/弹窗（API 设置、背景色盘、图形菜单、导出/抠图菜单、AI 浮层的比例/预制方案/模型下拉）均支持**点击空白或按 Esc 关闭**；打开一个会自动收起另一个，不会叠加
- API 设置：Base URL / API Key（小眼睛）/ 模型名，拉取 `/models` 模型列表、手动输入兜底；**输出质量/分辨率与画面比例只在创作浮层中控制**；提供「通过本地开发代理 `/api-proxy`」开关用于绕过 CORS
- 右下角控制条：撤销、重做、**导出整张画布（PNG）**、缩放百分比、适应屏幕（Shift+1）
- iOS 27 液态玻璃材质 + framer-motion layoutId 弹簧高亮滑动、图形工具折叠菜单

## 运行

### 一键部署（推荐）

- **Mac**：双击 `Setup-Mac.command`，或在项目根目录执行 `bash scripts/setup-macos.sh`。脚本会检查 Node.js、安装依赖、补齐抠图模型，并生成当前路径可用的 `ADIEH工作台.app`（可用时复制一份到桌面）。
- **Windows**：双击 `Setup-Windows.cmd`。脚本会检查/尝试安装 Node.js、安装依赖、补齐模型，并创建桌面快捷方式「ADIEH工作台」。

### 手动启动

```bash
pnpm install
pnpm run dev      # http://localhost:5173
pnpm run build    # 生产构建
pnpm run typecheck
pnpm run test:api      # API 层本地 mock 自测（不联网）
pnpm run test:libs     # 曲线 LUT / 比例 / 模型过滤 / 图片读取自测
pnpm run test:proxy    # 动态代理自测（需 dev 已启动）
pnpm run verify:imgly  # 校验 public/imgly 自托管资源（需 dev 已启动）
pnpm run download:imgly # 重新下载抠图模型资源（已内置在 public/imgly）
```

> 需要 Node.js 20.19+ 或 22.12+；依赖使用 pnpm（也可用 npx pnpm）。Mac 启动器：`ADIEH工作台.app`；Windows 启动器：`ADIEH工作台.cmd`。启动器都会在 5173 未启动时自动启动 Vite 并打开浏览器。
>
> 注意：仓库里的 `ADIEH工作台.app` 是当前 Mac 路径下的启动器。换一台 Mac 后请运行 `bash scripts/setup-macos.sh` 重新生成，不要直接把旧 `.app` 拷走使用。


## 技术栈版本

| 依赖 | 版本 |
| --- | --- |
| tldraw | 5.7.0 |
| react / react-dom | 19.3.1 |
| lucide-react | 1.94.0 |
| tailwindcss | 4.3.5 |
| vite | 7.3.8 |
| typescript | 5.9.3 |
| framer-motion | 15.0.3 |
| @imgly/background-removal | 1.7.0 |
| onnxruntime-web | 1.21.0 |

## 说明

- 画布数据使用 `persistenceKey` 持久化到浏览器 IndexedDB，刷新后内容仍在。
- 画布背景色存入 `localStorage`（`jyai.canvas.background`）。
- 隐藏图层通过 `meta.hidden` + `getShapeVisibility` 实现，隐藏后不参与命中测试。
- 抠图在浏览器本地推理（onnxruntime-web WASM），无需 API Key、不跳转外部网站；模型与 WASM 已自托管在 `public/imgly/`（`isnet_fp16` 完整模型，约 84MB，合计约 95MB），运行时不再访问 CDN。`vite.config.ts` 已配置 `optimizeDeps.exclude` 以兼容其动态加载。若需要重新下载资源，运行 `pnpm run download:imgly`；`public/imgly/` 缺失时抠图会明确报错。
- 标注弹窗的 SVG 覆盖层与图片同尺寸（并按实际可用区域自适应缩放），整张图任意位置都能打字/画圈/画笔。
- 无损调色：原图资源保留，调整结果写入 `meta.colorAdj` 对应的调色副本资源；「重置为原图」可一键还原。渲染管线优先 WebGL/WebGL2 片段着色器，不支持或上下文丢失时自动回退 Canvas 2D 逐像素 256 级 LUT；曲线支持 RGB 主通道 + R/G/B 单通道、拖拽/新增/删除锚点、线性/S 曲线/提亮/压暗预设与当前通道重置。拖动滑块或曲线时节流出帧，统一进入撤销栈。
- 抠图的图片读取先转 Blob：本地 data/blob URL 直接读取，外链跨域依次尝试直连、本地 `/api-proxy` 与 Canvas 兜底，避免把带 taint 的跨域图片交给 WASM。抠图前会校验 `public/imgly/resources.json` 中的模型与 WASM 项；失败时顶部弹窗显示原因，并提供「重试」与「切换 API 抠图」；成功后新的抠图作为独立图片出现在原图右侧，原图保留，可在占位/图片上用 Ctrl/Cmd+Z 撤销新增。
- AI 生图：右上角「API 设置」配置 Base URL / API Key / 模型后可在创作浮层里生成。OpenAI 兼容服务走 `/images/generations`（无参考图）或 `/images/edits`（带参考图）；`generativelanguage.googleapis.com` 走原生 Gemini `:generateContent`。输出比例/分辨率/模型在创作浮层里选择，生成结果替换占位卡片成为正式图片，可撤销。任务生命周期在 `src/lib/aiJobs.ts` 的单例管理器中，已完成/失败的图片 meta 中保存 `aiGenerate` 提示词与参考图，供「生成同款」回填。
- 项目库：快照、缩略图、名称、更新时间都存 IndexedDB（数据库 `jyai-projects`），`localStorage` 只保存 `jyai.currentProjectId`；切换或新建项目前会自动保存当前画布为一个项目，避免丢失。
- UI 层级：tldraw 的 `.tl-shapes` 是 z-index 300、选区层 `.tl-canvas-overlays` 是 500，所以自定义浮层统一放在 600 以上（普通工具 600、面板 700、项目库 950、标注 1000、进度 1100、toast 1200）。不要把工具栏/面板降回 40–130，否则会被图片覆盖，表现为菜单点不到、调色面板关不掉。
- 图片生成请求显式传 `stream:false`；Vite 代理遇到上游 SSE 流式响应会立刻取消并返回 502 的明确 JSON 错误，而不是让浏览器一直等流结束。
- 火山方舟 / Doubao Seedream：Base URL 填 `https://ark.cn-beijing.volces.com/api/v3`（**不要填 `ep-...` 接入点**，那是模型），模型填 `doubao-seedream-4-0-20260415` 或你的 `ep-...`。Ark 禁止浏览器直连，程序会自动通过本地代理转发；图生图走 `/images/generations` 的 JSON `image` 字段，尺寸按 Seedream 4.0 官方表（1K/2K/4K × 比例）。API Key 必须是方舟控制台「API Key 管理」里的 key（UUID 或 `ark-<uuid>-<suffix>` 格式）。
- 如遇浏览器 CORS：在 API 设置里勾选「通过本地开发代理」即可，**不需要再改 `vite.config.ts`**——代理会动态转发到当前 Base URL；火山方舟会自动启用。仅 dev / preview 生效，生产部署请自备后端代理。

> 本仓库在受限沙箱中构建时，DSH 内置 Node 开启了 hardened runtime（未开 `disable-library-validation`），
> 会拒绝加载 Rollup 等原生 `.node` 插件。仓库内提供了重签名的本地 Node 副本（`.tooling/node`，已被 gitignore）
> 用于在此类环境中运行 dev/build；在普通本机（Homebrew / nvm 的 Node）上无需此副本，直接 `pnpm run dev` 即可。

## 第三方许可提示

本仓库公开是为了方便访问、下载和在本地部署。项目包含的第三方组件保留各自许可证：

- **tldraw**：遵循 tldraw license；如需商业使用或去除水印，请先核对其许可证。
- **@imgly/background-removal** 及 `public/imgly/` 中的本地抠图模型/WASM：遵循 @imgly 的许可证（包含 AGPL-3.0 相关条款），再分发或提供在线服务前请核对。
- **onnxruntime-web、React、Vite** 等：遵循各自许可证。

本仓库的公开不替代上述第三方许可证；商用、二次分发或在线服务前请自行确认合规。
