---
title: 流程：浏览与查看会话
description: 从启动扫描到聊天视图渲染的完整读路径，含增量刷新与全文搜索
tags:
  - flow
  - read-path
---

# 浏览与查看会话（读路径）

## 1. 启动：建索引

`index.js` 启动时 `await scanAll()`：

```
projects/ 目录枚举
  → 每个 <proj>/ 子目录内过滤 <uuid>.jsonl
  → indexSession(proj, id)
      → parseSummary(file)        摘要：标题/首条用户消息/消息数/起止时间
      → stat → sizeBytes / mtime
  → 写入内存 index: Map<proj, Map<id, summary>>
```

`parseSummary` 见 [[wiki/concepts/record-types]]——只看 `user`/`assistant` 非侧边记录，标题取 `ai-title` > 首条真实用户消息 > `(无标题)`。

## 2. 列表：三栏左侧两栏

- **左栏（项目）**：`GET /api/projects` → `listProjects(sort)` 内存直出。`guessRealPath` 把目录名还原成显示路径（结果缓存在 `realPathCache`）。项目按最近活动排序
- **中栏（会话列表）**：选中项目后取 `p.sessions`，前端 4 种排序（最近活动/创建时间/大小/消息数）实际是传 `sort` 参数由后端排

每条 session 摘要附 `note`（`getAllNotes()` 按 `<proj>/<id>` 键注入）。

## 3. 查看：按需解析

点开某个 session → `GET /api/sessions/:proj/:id` → `parseConversation(file)`：

```
readRecords(file)                 逐行 JSON.parse，畸形行计数不崩
  → 遍历 records
      system 类型 → 单独消息
      user/assistant → content 拆 blocks（text/thinking/tool_use/tool_result/image）
      tool_result → 通过 toolUseIndex 挂回对应 tool_use 的 .result
      isSidechain → 消息标记 sidechain: true（前端默认隐藏）
  → 返回 { title, messages, badLines } + summary + note
```

关键细节：`tool_result` 是独立记录，靠 `tool_use_id` 在内存 Map 里挂回原 `tool_use` block——**顺序无关**，result 先到也不怕。仅剩 tool_result 的 user 记录挂完后变空，整条丢弃。

## 4. 活跃会话的增量刷新

Claude Code 会持续追加写当前会话文件。两层机制保证列表新鲜：

1. **chokidar**：`watch()` 监听 `projects/`（depth 1），add/change → `scheduleRefresh(proj, id)` 防抖 2s → `indexSession` 更新摘要
2. **前端手动**：聊天视图「🔄 刷新」按钮重新拉 `/api/sessions/...` 重渲染，保持滚动位置

unlink 事件 → `removeFromIndex` 同步移除（配合删除接口的主动移除，双保险）。

## 5. 全文搜索

`GET /api/search?q=` → `search.js`：流式扫所有 jsonl 的用户/助手消息 + 全部备注，命中返回 `{ proj, sessionId, title, displayPath, matches: [{index, snippet}] }`。前端点击结果 → 切到该项目 → 打开会话 → 定位到 `matches[0].index` 高亮。

搜索是**全量流式扫描**，无倒排索引——体量决策见 [[docs/adr/0001-no-db-in-memory-index|ADR-0001]]。

## 前端状态流

`App.jsx` 的核心状态：`projects`（整棵列表树）+ `curProj` + `curSession` + `page`（main/trash）。删除/备注走**本地状态更新**（`setProjects` map/filter）避免整页刷新闪烁；分叉后主动 `loadProjects()`。
