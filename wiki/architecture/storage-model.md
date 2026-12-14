---
title: 存储模型：文件即数据
description: ~/.claude 数据布局、软删除/分叉/备注的文件语义、写操作不回写 jsonl 的设计
tags:
  - architecture
  - storage
---
# 存储模型

## 数据布局

每个 session 关联的数据分散在 `~/.claude/` 多处（`server/operations.js` 的 `relatedPaths()` 统一收集）：

| 路径                           | 内容              | 存在性 |
| ---------------------------- | --------------- | --- |
| `projects/<proj>/<id>.jsonl` | 对话主记录           | 必有  |
| `projects/<proj>/<id>/`      | subagents 目录等附属 | 可选  |
| `file-history/<id>/`         | 文件编辑历史          | 可选  |
| `session-env/<id>/`          | 会话环境            | 可选  |

`<proj>` 目录名是工作目录路径编码（`/` `.` `_` → `-`），不可精确逆推；`store.js guessRealPath()` 用「逐段贪心试探文件系统是否存在」的方式还原显示路径，失败则原样显示目录名。

## 写操作的文件语义

| 操作      | 磁盘动作                                                               | jsonl 内容  |
| ------- | ------------------------------------------------------------------ | --------- |
| 删除（软删除） | `relatedPaths()` 命中的所有文件/目录 **移动** 到 `projects-trash/`（保留相对结构）     | 不动        |
| 恢复      | 从 trash 移回原位；原位已存在同名则 409                                          | 不动        |
| 彻底删除    | trash 中递归 `rm`                                                     | —         |
| 分叉      | 逐行读源 jsonl → 重写 `sessionId` 字段 → 写**新 UUID 文件**；三个附属目录 `cpSync` 复制 | 源不动，新文件被改 |
| 备注      | 独立文件 `session-notes.json` 原子写（tmp + rename）                        | 不动        |

关键点：**没有任何操作在原文件上修改 jsonl 内容**。分叉的 sessionId 重写只发生在复制出的新文件上，这是 [[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]] 的核心约束——`claude --resume` 依赖原始记录的完整性。

## 回收站目录结构

```
~/.claude/projects-trash/
  projects/<proj>/<id>.jsonl
  projects/<proj>/<id>/
  file-history/<id>/
  session-env/<id>/
```

`listTrash()` 只扫 `projects/` 下的一层（depth 1），按文件 mtime 作为 `deletedAt` 排序。

## 孤儿备注（有意保留）

彻底删除 session 后，`session-notes.json` 里的备注条目**不清理**。理由见 [[wiki/concepts/note]]：分叉/恢复场景下保留备注更有用，且每条仅几十字节。

## 内存与磁盘的边界

对话正文不常驻内存——索引只存 [[wiki/concepts/in-memory-index|摘要元数据]]，完整解析发生在 `GET /api/sessions/:proj/:id` 按需进行（[[wiki/flows/browse-and-read|浏览流程]]）。
