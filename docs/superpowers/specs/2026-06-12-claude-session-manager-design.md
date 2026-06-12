# Claude Session Manager 设计文档

日期：2026-06-12
状态：已确认（Lynn 批准）

## 1. 背景与目标

Claude Code 的 session 历史以 jsonl 文件存储在 `~/.claude/projects/<项目目录名>/<sessionId>.jsonl`，
人工阅读和管理不便。CLI 内虽可切换 session，但无法删除、复制，操作繁琐。

本工具提供一个 Web UI，支持：

- 浏览所有项目的所有 session（摘要、排序）
- 以聊天窗口形式查看 session 历史对话
- 软删除 session（回收站，可恢复）
- 分叉复制 session（复制出新 sessionId，可用 `claude --resume` 从同一历史分出新对话）
- 跨 session 全文搜索
- 导出单个 session 为 Markdown

## 2. 运行环境与部署

- 服务器：CentOS 7（Linux 3.10 内核），Node.js v22.17.0 已就绪
- 监听：`0.0.0.0:13456`（需从其他机器访问；端口可通过环境变量 `PORT` 覆盖）
- 部署形态：随用随启，`node server/index.js` 单命令启动
- 无鉴权、无 HTTPS：内网使用，Lynn 已知悉风险

## 3. 总体架构

```
┌─────────────────────────────────────────────┐
│  浏览器（React SPA，Vite 构建产物）            │
└──────────────────┬──────────────────────────┘
                   │ REST API (JSON)
┌──────────────────┴──────────────────────────┐
│  Express 服务（Node.js）                      │
│  ├─ 静态托管 web/dist                         │
│  ├─ 内存索引（启动扫描 + chokidar 增量刷新）    │
│  ├─ jsonl 解析器（容错未知 type）              │
│  └─ session 操作：删除/恢复/分叉/导出           │
└──────────────────┬──────────────────────────┘
                   │ 文件系统
   ~/.claude/projects/**/*.jsonl （只读为主）
   ~/.claude/projects-trash/     （回收站）
```

- **无数据库**：当前体量（约 200 session / 118MB）内存索引完全够用
- 索引内容：每个 session 的摘要元数据（标题、时间、消息数、大小等），
  对话正文按需读取解析，不常驻内存

## 4. 数据模型

### 4.1 磁盘布局（Claude Code 既有结构）

每个 session 关联的数据分散在多处，删除/分叉时需一并处理：

| 路径 | 内容 |
|---|---|
| `~/.claude/projects/<proj>/<id>.jsonl` | 对话主记录 |
| `~/.claude/projects/<proj>/<id>/` | tool-results 等附属数据（可能不存在） |
| `~/.claude/file-history/<id>/` | 文件快照（可能不存在） |
| `~/.claude/session-env/<id>/` | 会话环境（可能不存在） |

### 4.2 jsonl 记录类型（实测观察）

- `user` / `assistant`：对话消息，`message.content` 为 Anthropic API 格式
  （string 或 content block 数组：text / tool_use / tool_result / thinking）
- `ai-title`：Claude Code 生成的会话标题（取最后一条作为显示标题）
- `attachment` / `system` / `mode` / `file-history-snapshot` / `last-prompt`：辅助记录
- 解析器必须对未知 type 容错（跳过），未知 content block 显示占位

### 4.3 内存索引结构

```js
{
  projects: [{
    dirName: "-data2-liuyao3-dev-tmp-bash",   // 目录名
    displayPath: "/data2/liuyao3/dev/tmp/bash", // 还原的真实路径（尽力推断）
    sessions: [{
      id, title,            // ai-title 末条 > 首条用户消息截断
      firstUserMessage,     // 列表预览
      messageCount,         // user+assistant 计数
      created, lastActive,  // 首/末记录时间戳
      sizeBytes,
    }]
  }]
}
```

## 5. REST API

| Method | Path | 说明 |
|---|---|---|
| GET | `/api/projects` | 项目列表（含 session 摘要），支持 `?sort=` |
| GET | `/api/sessions/:proj/:id` | 解析后的完整对话（结构化消息数组） |
| DELETE | `/api/sessions/:proj/:id` | 软删除 → 移入回收站 |
| POST | `/api/sessions/:proj/:id/fork` | 分叉复制，返回新 sessionId |
| GET | `/api/sessions/:proj/:id/export` | 导出 Markdown（Content-Disposition 下载） |
| GET | `/api/search?q=` | 全文搜索，返回 [{proj, sessionId, title, matches: [{role, snippet, index}]}] |
| GET | `/api/trash` | 回收站列表 |
| POST | `/api/trash/:proj/:id/restore` | 恢复 |
| DELETE | `/api/trash/:proj/:id` | 彻底删除（二次确认后） |
| DELETE | `/api/trash` | 清空回收站 |

## 6. 关键操作语义

### 6.1 软删除

将 4.1 表中存在的所有路径移入 `~/.claude/projects-trash/`，保持相对结构：

```
~/.claude/projects-trash/
  projects/<proj>/<id>.jsonl
  projects/<proj>/<id>/
  file-history/<id>/
  session-env/<id>/
```

恢复 = 反向移动。跨设备 rename 失败时回退为 copy+rm。

### 6.2 分叉复制

1. 生成新 UUID v4
2. 逐行读原 jsonl，重写每条记录中的 `sessionId` 字段为新 id，写入 `<新id>.jsonl`
3. 复制附属目录（projects/<proj>/<id>/、file-history、session-env，存在才复制）
4. 在新 jsonl 末尾不追加任何记录（保持原对话原样）
5. 验证：`claude --resume <新id>` 应能看到并续接对话（实现后实测）

### 6.3 导出 Markdown

- 用户/助手文字消息按 `## User` / `## Assistant` 分节
- 工具调用渲染为折叠块（`<details>`）：工具名 + 参数 JSON + 结果截断
- thinking 渲染为引用块，可选包含

## 7. 前端设计

- **技术**：React 18 + Vite，react-markdown + highlight.js，无 UI 框架重依赖（自写轻量样式）
- **布局**：三栏 —— 项目树｜session 列表｜聊天视图
- **聊天视图**：
  - 用户右侧气泡 / 助手左侧气泡，Markdown 渲染
  - 工具调用：一行摘要（图标 + 工具名 + 关键参数截断），点击展开参数/结果
  - thinking：默认折叠的灰色块
  - mode / snapshot / attachment 等系统记录：默认隐藏，顶部开关「显示系统消息」
- **列表**：排序切换（最后活动/大小/消息数），显示标题、预览、时间、大小徽章
- **回收站页**：列表 + 恢复/彻底删除/清空
- **搜索**：顶栏全局搜索框，结果按 session 分组，点击跳入对应消息并高亮

## 8. 错误处理

- jsonl 解析：单行 JSON.parse 失败 → 跳过该行并计数；未知 type/block → 占位显示
- 文件操作：删除/分叉前检查存在性；操作失败返回 4xx/5xx + 中文错误消息
- 并发：Claude Code 正在写入的 session（活跃会话）读取无碍；删除活跃 session 由用户自行判断（UI 显示最后活动时间辅助）

## 9. 测试策略

- 后端单测：jsonl 解析器（含畸形行）、标题提取、fork 的 sessionId 重写
- 集成验证：对真实 `~/.claude/projects` 只读操作验证；写操作（删除/分叉）在临时目录 fixture 上测试
- 手动验收：浏览器访问，逐项核对功能清单；fork 后 `claude --resume` 实测

## 10. 不做的事（YAGNI）

- 鉴权 / HTTPS
- session 内容编辑、单条消息删除
- 实时跟踪进行中的对话（刷新即可）
- 数据库 / 持久化索引
