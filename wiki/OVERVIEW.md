---
title: Claude Session Manager Wiki 总览
description: 项目知识库枢纽页——是什么、架构大图、全部章节导航与新鲜度锚点
tags:
  - hub
source_commit: f94e701
profile: internal/standard
---
# Claude Session Manager

一个浏览和管理 Claude Code 会话历史的本地 Web 工具。Claude Code 把每次对话存为 `~/.claude/projects/<项目目录>/<sessionId>.jsonl`，人工阅读不便且 CLI 内无法删除/复制——本工具提供浏览器里的三栏界面解决这件事。

## 30 秒理解架构

```
浏览器（React SPA，web/src/，Vite 构建到 web/dist）
    │ REST API (JSON, /api/*)
Express 服务（server/，Node.js ESM，单进程）
    ├─ 内存索引：启动扫描 ~/.claude/projects/**/*.jsonl → session 摘要表
    ├─ chokidar 监听文件变动 → 防抖 2s 增量刷新
    └─ 操作层：删除/恢复/分叉/导出/备注/搜索
数据真源（~/.claude/，只读为主）：
    projects/<proj>/<id>.jsonl     对话主记录
    projects-trash/                回收站（软删除落点）
    session-notes.json             备注（本工具私有存储）
```

核心取舍（详见 [[wiki/architecture/storage-model]]）：**无数据库，文件即数据**。所有写操作都是文件移动或复制，绝不回写 jsonl 内容（分叉的 sessionId 重写发生在复制出的新文件上）。

## 章节导航

| 章节                                      | 内容                                                  |
| --------------------------------------- | --------------------------------------------------- |
| [[wiki/architecture/storage-model]]     | 数据布局、软删除/分叉的文件语义、孤儿备注设计                             |
| [[wiki/architecture/service-structure]] | server/ 六模块职责、请求路径、监听与安全边界                          |
| [[wiki/flows/browse-and-read]]          | 浏览/查看会话的完整数据流（索引→列表→按需解析）                           |
| [[wiki/flows/trash-fork-export]]        | 三个写流程：软删除回收站、分叉复制、Markdown 导出                       |
| [[wiki/concepts/session]]               | Session：jsonl 记录、sessionId、所在目录结构                   |
| [[wiki/concepts/record-types]]          | Record 类型：user/assistant/summary/sidechain/ai-title |
| [[wiki/concepts/in-memory-index]]       | 内存索引：扫描、chokidar 增量、防抖                              |
| [[wiki/concepts/soft-delete]]           | 软删除与回收站、relatedPaths 关联数据                           |
| [[wiki/concepts/fork]]                  | 分叉：UUID 重写与 resume 语义                               |
| [[wiki/concepts/note]]                  | 备注：独立 JSON、键格式、搜索联动                                 |
| [[wiki/flows/archive-collection-view]]  | 归档/合集/视图三功能的端到端流程                                   |
| [[wiki/concepts/archive]]               | 归档：第三态文件语义与恢复                                       |
| [[wiki/concepts/collection]]            | 合集：纯索引标签、孤儿成员                                       |
| [[wiki/concepts/view]]                  | 筛选视图：通用框架与 Tab                                      |
| [[wiki/concepts/front-end-layout]]      | 前端三栏布局、Tab、合集分组、归档页                                 |

## 关键决策（ADR）

- [[docs/adr/0001-no-db-in-memory-index|ADR-0001 无数据库]] — 体量阈值与 SQLite 备选的取舍
- [[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002 jsonl 只读]] — 写操作走移动/复制/独立存储

## 术语

见根目录 [[GLOSSARY]]。本 wiki 的用词与该术语表保持一致。

## Freshness

- `source_commit: 8bc8f1f` — 生成基准
- 刷新方式：`git diff 8bc8f1f..HEAD -- server/ web/src/` 圈定受影响页面，只更新受影响页，然后重打锚点
