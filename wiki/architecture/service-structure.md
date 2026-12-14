---
title: 服务结构：server/ 模块与请求路径
description: server/ 六模块职责表、REST API 全表、监听配置与安全边界
tags:
  - architecture
  - backend
---

# 服务结构

## 模块地图

| 模块 | 职责 | 关键导出 |
|---|---|---|
| `server/index.js` | Express 入口：路由挂载、静态托管 web/dist、监听 | — |
| `server/store.js` | 内存索引与文件系统感知：扫描、chokidar 增量、项目列表、路径还原 | `scanAll` `watch` `listProjects` `sessionFile` `guessRealPath` |
| `server/parser.js` | jsonl 解析（唯一理解 Claude Code 记录格式的地方），容错畸形行 | `parseSummary` `parseConversation` `readRecords` |
| `server/operations.js` | 全部写操作：软删除/恢复/彻底删除/清空回收站/分叉/导出 | `trashSession` `restoreSession` `forkSession` `exportMarkdown` … |
| `server/notes.js` | 备注 CRUD，独立 JSON 原子写 | `getNote` `setNote` `getAllNotes` |
| `server/search.js` | 跨 session 全文搜索（消息正文 + 备注） | `search` |

模块依赖方向：`index.js` → 其余五个；`operations.js`/`store.js` 共享 `CLAUDE_DIR`/`PROJECTS_DIR`/`TRASH_DIR` 常量；`notes.js` 只依赖 `CLAUDE_DIR`。无循环依赖。

## REST API

| Method | Path | 说明 | 数据流 |
|---|---|---|---|
| GET | `/api/projects?sort=` | 项目列表（含 session 摘要 + 备注） | `listProjects()` 内存直出 |
| GET | `/api/sessions/:proj/:id` | 完整对话（含 summary/note） | 按需 `parseConversation()` |
| PUT | `/api/sessions/:proj/:id/note` | 设备注（空串清除） | `notes.js` |
| DELETE | `/api/sessions/:proj/:id` | 软删除 → trash | `trashSession()` + 索引移除 |
| POST | `/api/sessions/:proj/:id/fork` | 分叉，返回新 id + resume 命令 | `forkSession()` |
| GET | `/api/sessions/:proj/:id/export` | 导出完整 MD | `exportMarkdown()` |
| POST | `/api/sessions/:proj/:id/export-selected` | 导出选中消息 | `exportSelectedMarkdown()` |
| GET | `/api/search?q=` | 全文搜索（≥2 字符） | `search.js` |
| GET | `/api/trash` | 回收站列表 | `listTrash()` |
| POST | `/api/trash/:proj/:id/restore` | 恢复 | `restoreSession()` |
| DELETE | `/api/trash/:proj/:id` | 彻底删除 | `purgeSession()` |
| DELETE | `/api/trash` | 清空回收站 | `emptyTrash()` |

## 启动与监听

```
await scanAll()   → 先建索引再监听端口（避免首页空数据）
watch()           → chokidar 常驻
app.listen(PORT, HOST)   默认 0.0.0.0:13456
```

HOST 兜底（`index.js:35`）：仅当环境变量 HOST 是合法 IP 时才采用——防止 conda 等环境把 `HOST` 设成 hostname 导致 `getaddrinfo` 失败。

## 安全边界

- 路径参数校验（`validate` 中间件）：`proj` 只允许 `[A-Za-z0-9._-]`，`id` 必须是 UUID 形态，防目录穿越
- **无鉴权**：`0.0.0.0` 监听 + 无 auth，所有对话历史对内网可见，删除/分叉接口任何能访问端口的人都可调用——设计文档已明确「仅可信内网使用」
- `express.json()` 全局 body 解析（export-selected 用）

## 交接给前端

静态资源从 `web/dist/` 托管；SPA fallback 把非 `/api/` 路径全部回落到 `index.html`。前端未构建时返回 503 提示构建命令。
