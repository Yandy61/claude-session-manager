# Claude Session Manager

Claude Code 的 session 历史以 jsonl 文件存储在 `~/.claude/projects/<项目目录>/<sessionId>.jsonl`，
人工阅读和管理不便，CLI 内也无法删除、复制。本工具提供一个 Web UI，让你在浏览器里便捷地：

浏览 / 查看（聊天视图）/ 备注 / 删除（回收站）/ 分叉复制 / 全文搜索 / 导出 Markdown。

---

## 功能

- **三栏界面**：项目 → session 列表（标题 / 备注 / 预览 / 消息数 / 大小 / 时间，4 种排序）→ 聊天视图
- **聊天视图**：用户/助手气泡式布局，Markdown 渲染 + 代码高亮；工具调用与 thinking 折叠成一行摘要，点击展开看参数与结果；系统消息、子代理（sidechain）消息默认隐藏，可用顶部开关显示（会话无 sidechain 记录时开关自动禁用并标注「子代理（无）」）
- **备注**：给每个 session 加自定义备注以便区分。在列表项内直接编辑（回车保存 / Esc 取消），黄色标签显示在标题下方。备注也纳入全文搜索（命中时置顶）
- **删除（软删除）**：列表项悬停即出现 🗑 按钮，点击直接移入回收站，**不弹确认**；也可在聊天视图顶部删除。回收站页面可恢复或彻底删除，**清空回收站需确认**
- **分叉**：复制 session 为新 UUID（逐行重写 sessionId），用 `claude --resume <新id>` 从同一历史分出新对话（已实测可用）。分叉成功后续接命令自动复制到剪贴板
- **全文搜索**：顶栏搜索框，跨所有 session 搜索用户/助手消息及备注，点击结果跳转并定位到对应消息
- **刷新**：聊天视图顶部「🔄 刷新」按钮，用最新文件重新渲染当前会话（保持滚动位置，适合会话被 Claude Code 持续追加写入后查看新内容）
- **导出**：两种方式——① 顶部「⬇ 导出 MD」导出完整会话；②「☑ 多选」进入选择模式，勾选任意消息后「⬇ 导出选中」只导出选中部分。工具调用渲染为 `<details>` 折叠块，多选导出不二次过滤（系统/子代理消息勾选即导出）

---

## 架构设计

**无数据库，内存索引。** 启动时扫描 `~/.claude/projects/**/*.jsonl` 构建内存索引
（约 200 session 不到 1 秒），用 chokidar 监听文件变动增量刷新。对话正文按需解析，不常驻内存。

```
┌─────────────────────────────────────────────┐
│  浏览器（React SPA，Vite 构建产物）            │
└──────────────────┬──────────────────────────┘
                   │ REST API (JSON)
┌──────────────────┴──────────────────────────┐
│  Express 服务（Node.js）                      │
│  ├─ 静态托管 web/dist                         │
│  ├─ 内存索引（启动扫描 + chokidar 增量刷新）    │
│  ├─ jsonl 解析器（容错未知 type / 畸形行）      │
│  └─ session 操作：删除/恢复/分叉/导出/备注      │
└──────────────────┬──────────────────────────┘
                   │ 文件系统
   ~/.claude/projects/**/*.jsonl  （对话主记录，只读为主）
   ~/.claude/projects-trash/      （回收站）
   ~/.claude/session-notes.json   （备注，独立存储不侵入原始数据）
```

### 数据布局

每个 session 关联的数据分散在多处，删除/分叉时一并处理：

| 路径 | 内容 |
|---|---|
| `~/.claude/projects/<proj>/<id>.jsonl` | 对话主记录 |
| `~/.claude/projects/<proj>/<id>/` | tool-results 等附属数据（可能不存在） |
| `~/.claude/file-history/<id>/` | 文件快照（可能不存在） |
| `~/.claude/session-env/<id>/` | 会话环境（可能不存在） |

- **软删除**：上述存在的路径整体移入 `~/.claude/projects-trash/`，保持相对结构；恢复为反向移动（跨设备失败时回退为 copy+rm）
- **分叉**：逐行重写记录中的 `sessionId` 为新 UUID，并复制附属目录
- **备注**：独立存储于 `~/.claude/session-notes.json`（`<proj>/<id>` → 备注文本），不修改任何 Claude Code 原始文件

### 目录结构

```
claude-session-manager/
├── server/                 后端（Express + 内存索引，无构建步骤）
│   ├── index.js            服务入口、REST 路由、静态托管
│   ├── store.js            内存索引、目录扫描、chokidar 监听、路径还原
│   ├── parser.js           jsonl 解析（摘要 / 完整对话，容错）
│   ├── operations.js       软删除 / 恢复 / 分叉 / 导出 Markdown
│   ├── notes.js            备注读写（独立文件）
│   ├── search.js           全文搜索
│   └── test/core.test.js   后端单测
├── web/                    前端（React + Vite）
│   ├── src/App.jsx         主应用：顶栏 + 三栏布局 + 回收站页
│   ├── src/SessionItem.jsx 列表项：备注编辑 + 删除按钮
│   ├── src/ChatView.jsx    聊天视图
│   ├── src/TrashPage.jsx   回收站页
│   ├── src/api.js          后端 API 封装
│   └── dist/               构建产物（Express 托管，已 gitignore）
└── docs/superpowers/specs/ 设计文档
```

---

## 编译与部署

### 依赖

- Node.js（开发使用 v22，CentOS 7 等较老内核可正常运行）
- 无需数据库

### 首次构建

```bash
# 1. 安装后端依赖
npm install

# 2. 安装前端依赖并构建（产物输出到 web/dist，由后端托管）
cd web && npm install && npm run build && cd ..
```

### 启动

```bash
node server/index.js
# 默认监听 0.0.0.0:13456
# 本机访问 http://127.0.0.1:13456
# 其他机器访问 http://<服务器IP>:13456
```

后台常驻运行：

```bash
nohup node server/index.js > /tmp/csm-server.log 2>&1 < /dev/null &
```

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `13456` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址（`0.0.0.0` 允许外部机器访问） |
| `CLAUDE_DIR` | `~/.claude` | Claude Code 数据目录 |

> **安全提示**：监听 `0.0.0.0` 且无鉴权，所有对话历史对内网可见，删除/分叉接口任何能访问端口的人都可调用。仅在可信内网使用。

---

## 使用说明

1. 浏览器打开 `http://<服务器IP>:13456`
2. **左栏**选项目，**中栏**选 session，**右栏**查看对话
3. **加备注**：把鼠标移到列表项上，点 📝 按钮（或点已有备注文字）即可编辑，回车保存
4. **删除**：把鼠标移到列表项上，点 🗑 按钮直接进回收站（不弹确认）。误删可在回收站恢复
5. **分叉**：进入某个会话，点顶部「🔀 分叉」，续接命令会自动复制到剪贴板，终端粘贴即可 `claude --resume`
6. **搜索**：顶栏输入关键词（至少 2 字符），点结果跳转定位
7. **导出完整会话**：进入某个会话，点顶部「⬇ 导出 MD」
8. **导出选中消息**：进入会话，点顶部「☑ 多选」进入选择模式，勾选要导出的消息，点底部「⬇ 导出选中」只导出勾选部分；点「✕ 退出」退出选择模式
9. **刷新**：会话被 Claude Code 持续写入后，点顶部「🔄 刷新」用最新文件重新渲染（保持滚动位置）
10. **回收站**：顶栏「🗑 回收站」进入，可恢复 / 彻底删除 / 清空（清空需确认）

---

## REST API

| Method | Path | 说明 |
|---|---|---|
| GET | `/api/projects?sort=` | 项目列表（含 session 摘要与备注）；sort: lastActive / created / size / messages |
| GET | `/api/sessions/:proj/:id` | 解析后的完整对话 |
| DELETE | `/api/sessions/:proj/:id` | 软删除 → 移入回收站 |
| PUT | `/api/sessions/:proj/:id/note` | 设置备注（body: `{note}`，空串清除） |
| POST | `/api/sessions/:proj/:id/fork` | 分叉复制，返回新 sessionId 与 resume 命令 |
| GET | `/api/sessions/:proj/:id/export` | 导出完整 Markdown |
| POST | `/api/sessions/:proj/:id/export-selected` | 导出选中消息 Markdown（body: `{indices: number[]}`，原始消息下标，越界跳过） |
| GET | `/api/search?q=` | 全文搜索（含备注） |
| GET | `/api/trash` | 回收站列表 |
| POST | `/api/trash/:proj/:id/restore` | 恢复 |
| DELETE | `/api/trash/:proj/:id` | 彻底删除 |
| DELETE | `/api/trash` | 清空回收站 |

---

## 开发

```bash
npm install && (cd web && npm install)

npm test                  # 后端单测（在临时目录 fixture 上测试，不动真实数据）

cd web && npm run dev     # 前端开发模式（HMR，代理 /api 到 13456，需后端同时运行）
cd web && npm run build   # 构建前端到 web/dist
```

开发时同时开两个终端：一个跑 `node server/index.js`（后端 API），一个跑 `cd web && npm run dev`（前端热更新）。

---

## 已知行为

- **备注与彻底删除**：备注独立存储，彻底删除一个 session 后其备注条目不会自动清理，会成为无害的孤儿记录（仅几十字节）。这是有意为之 —— 分叉/恢复场景下保留备注更有用。
- **子代理记录**：`~/.claude/projects/<proj>/<id>/subagents/agent-*.jsonl` 不是独立 session，不出现在列表中；主对话里的 sidechain 消息可通过聊天视图「子代理」开关查看。

设计文档见 [`docs/superpowers/specs/2026-06-12-claude-session-manager-design.md`](docs/superpowers/specs/2026-06-12-claude-session-manager-design.md)。
