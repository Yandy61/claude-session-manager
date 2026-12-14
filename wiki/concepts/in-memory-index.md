---
title: 内存索引
description: Map<proj, Map<id, summary>> 的双层结构、chokidar 增量刷新、防抖与 unlink 清理
tags:
  - concept
  - store
---

# 内存索引

`server/store.js` 维护的双层 Map 是全应用的列表数据源：

```
index: Map<projDirName, Map<sessionId, summary>>
summary = { id, title, firstUserMessage, messageCount, created, lastActive, sizeBytes, mtime }
```

## 生命周期

1. **启动** `scanAll()`：清空重建，遍历 `projects/` 一层目录 + 一层文件（只认 `<uuid>.jsonl`），逐个 `indexSession`
2. **增量** `watch()`：chokidar 监听 `projects/`（`ignoreInitial: true, depth: 1`）
   - add / change → `scheduleRefresh` **防抖 2 秒**（活跃会话频繁追加写，不能每次都解析）
   - unlink → `removeFromIndex` 立即移除
3. **操作联动**：删除接口主动调 `removeFromIndex`；fork/restore 后调 `refreshSession` 补索引

## 为什么摘要够用

列表只需要：标题、时间、消息数、大小。正文解析（`parseConversation`，含 tool_use 挂回等重活）只在打开单个会话时做——启动扫描约 200 session 不到 1 秒的关键就是**不解析正文**（[[docs/adr/0001-no-db-in-memory-index|ADR-0001]]）。

## 项目列表视图

`listProjects(sort)` 把 Map 转数组：每个项目带 `displayPath`（`guessRealPath` 贪心还原真实路径，结果缓存）+ 排序后的 sessions 数组；项目间按最近活动排序。

## 边界情况

- 扫描间隙文件被删：`indexSession` 捕获 ENOENT 静默跳过
- 防抖窗口内文件又变：key（`proj/id`）复用同一个 timer，只解析最终态
- trash 目录不在监听范围：回收站列表每次 `listTrash()` 现扫磁盘
