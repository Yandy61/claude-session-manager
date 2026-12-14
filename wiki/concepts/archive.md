---
title: 归档（Archive）
description: 第三态文件语义——移动到 projects-archive、resume 不可见、归档页可看可恢复
tags:
  - concept
  - operations
---

# 归档（Archive）

**归档 = 把会话从活跃区移动到 `~/.claude/projects-archive/`** 的第三态（[[docs/adr/0003-archive-moves-collection-tags|ADR-0003]]）：主列表消失、`claude --resume` 查不到，但数据完整保留——归档页可打开查看、可恢复。

判定规则一句话：**要「resume 查不到」用归档；要「换种方式看」用 [[wiki/concepts/collection|合集]]**。

## 文件语义

与[[wiki/concepts/soft-delete|软删除]]同一套 `relatedPaths()` 候选集（jsonl + subagents 目录 + file-history + session-env），一并移动，保留相对布局：

```
~/.claude/projects-archive/
  projects/<proj>/<id>.jsonl
  projects/<proj>/<id>/
  file-history/<id>/
  session-env/<id>/
```

幂等保护：归档区已有同名主文件时 409（不覆盖）。

## 可查看性（与回收站的关键差异）

`sessionFileAny(proj, id)` 供只读操作使用：主路径优先，归档路径兜底，命中归档时返回 `archived: true`。因此：

- 归档会话**可以**打开查看对话内容、可以导出 Markdown（全量/多选）
- 但它不进内存索引主列表（`removeFromIndex`），不出现在搜索结果（search 只扫活跃区）
- 恢复前不能分叉（fork 只认活跃区文件）

## 恢复

`restoreArchived` 镜像移回原位；原位已有同名 session 时 409（绝不覆盖）。恢复后 `refreshSession` 重建索引条目。

## 与其他态的关系

```
projects/（活跃）→ 归档（archiveSession）→ 恢复回活跃 / 彻底删除
活跃 → 回收站（软删除）→ 恢复 / 彻底删除
```

两态互不感知：归档的会话不在回收站列表，回收站的会话不在归档页。归档操作不弹确认（可恢复）；彻底删除沿用确认模式。
