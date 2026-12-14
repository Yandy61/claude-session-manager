# 术语表（Glossary）

项目内统一用语。新会话涉及以下概念时，按此处的定义使用，不要自造同义词。

## 核心概念

**Session（会话）**
一次 Claude Code 对话的完整记录，存储为 `~/.claude/projects/<项目目录>/<sessionId>.jsonl`，每行一条 JSON 记录（record）。sessionId 是 UUID，即文件名。

**Record / jsonl 行**
session 文件中的一行。常见 type：`user` / `assistant`（消息）、`summary`（会话标题摘要）、`system`（系统消息）。本项目的解析器必须容错未知 type。

**Sidechain（子代理消息）**
主对话中由 subagent 产生的消息，record 中带 `isSidechain: true`。在 UI 中默认隐藏，可用「子代理」开关显示。注意与 subagents 目录区分（见下）。

**Subagents 目录**
`~/.claude/projects/<proj>/<id>/subagents/agent-*.jsonl`，存放子代理的独立完整记录。它**不是** session，不进 session 列表；主对话里的 sidechain 消息才是 UI 开关控制的对象。

**项目目录（proj）**
`~/.claude/projects/` 下的一级目录名，由项目工作目录路径编码而来（`/` 替换为 `-`）。API 中作 `:proj` 参数。

**软删除 / 回收站**
删除 session = 把 jsonl 从 `~/.claude/projects/` 移动到 `~/.claude/projects-trash/`（保留原项目目录结构），可恢复。彻底删除（purge）才是真删。清空回收站需前端确认。

**分叉（Fork）**
复制一个 session 为新 UUID 的新文件，逐行重写 record 中的 `sessionId` 字段。新会话可用 `claude --resume <新id>` 从同一历史分出独立对话。

**备注（Note）**
用户给 session 加的自定义文字，存于 `~/.claude/session-notes.json`（键 `<proj>/<sessionId>`），独立于原始数据。纳入全文搜索，命中时置顶。

**摘要索引（内存索引）**
服务启动时扫描全部 jsonl 构建的 session 元数据表（标题、消息数、大小、时间等），常驻内存；chokidar 监听文件变动增量刷新。对话正文不进索引，按需解析。

**归档（Archive）**
把 session 的 jsonl 及附属数据从 `projects/` **移动**到 `~/.claude/projects-archive/`（保留项目目录结构）的第三态：主列表消失、`claude --resume` 不可见，但归档页可打开查看、可恢复回原位。与回收站互不隶属：归档 ≠ 删除。

**筛选视图（View）**
中栏顶部与「按项目」同级的 Tab。每个 View 是一种跨项目扁平列表（如「有备注」），条目仍是完整 session（含所属 proj），点开照常进入聊天视图。View 只做筛选展示，不存储数据。

**合集（Collection）**
用户自定义的跨项目会话分组，本质是**纯索引层标签**：成员会话的源文件不动、`claude --resume` 不受影响、主列表照常显示。存于 `~/.claude/session-collections.json`。同一会话可属多个合集。与归档的根本差异：归档移动文件，合集只改索引。

## API 约定

- 路径参数 `:proj` = 项目目录名，`:id` = sessionId
- 排序键：`lastActive` / `created` / `size` / `messages`
- 搜索 `q` 最少 2 字符
