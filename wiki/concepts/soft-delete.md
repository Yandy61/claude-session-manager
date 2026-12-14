---
title: 软删除与回收站
description: 删除=移动的文件语义、relatedPaths 关联数据收集、409 冲突与唯一确认操作
tags:
  - concept
  - operations
---
# 软删除与回收站

## 核心语义

**删除 = 移动，不是真删**（[[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]]）。落点 `~/.claude/projects-trash/`，内部保持与 `~/.claude/` 相同的相对布局，恢复即原路移回。

## relatedPaths：关联数据一并处理

`operations.js` 的 `relatedPaths(proj, id)` 收集四处候选，**存在才返回**：

```
projects/<proj>/<id>.jsonl    主记录（必有；缺失则整个操作 404）
projects/<proj>/<id>/         subagents 等附属目录
file-history/<id>/            文件历史
session-env/<id>/             会话环境
```

trash 侧有对应的 `relatedTrashPaths()` 做镜像收集（恢复/彻底删除用）。

## 前端交互约定

- 列表项悬停出现 🗑，点击**直接进回收站，不弹确认**——可恢复所以不设防
- 回收站页：恢复 / 彻底删除 / **清空（唯一弹确认的操作）**
- 后端兜底：恢复时原位已有同名 session → **409**（绝不覆盖）

## deletedAt 的取法

trash 列表按文件 mtime 排序充当删除时间——不做额外记录文件，简单够用。

## 与其他操作的组合

- 删除后索引同步 `removeFromIndex`（chokidar unlink 是兜底）
- 备注**不随删除清理**：`session-notes.json` 里的条目保留成为孤儿记录（[[wiki/concepts/note|设计理由]]）
