---
title: 分叉（Fork）
description: 复制 session 为新 UUID、递归重写 sessionId、附属目录复制、resume 语义
tags:
  - concept
  - operations
---

# 分叉（Fork）

**分叉 = 复制出新 UUID 的独立会话文件**，用 `claude --resume <新id>` 从同一历史分出新对话（已实测可用）。

## 唯一被允许的「改内容」操作

分叉是全项目**唯一**改写 jsonl 内容的操作——但改的是**复制出的新文件**，源文件不动（[[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]] 的精确边界）。

## sessionId 重写规则

`rewriteSessionId(obj, oldId, newId)` 递归遍历每行 JSON：

- **key 匹配 `/sessionid/i` 且 value === 旧 id** → 替换为新 id
- 嵌套对象全部深入（覆盖顶层 `sessionId` 与 snapshot 内的引用）
- 畸形行不解析，原样写出（保真优先）

## 附属目录

三组目录按新 id 复制（`cpSync recursive`）：

```
projects/<proj>/<oldId>/  → projects/<proj>/<newId>/
file-history/<oldId>/     → file-history/<newId>/
session-env/<oldId>/      → session-env/<newId>/
```

目录内部如有引用旧 id 的文件名，不改——关联以目录名为准。

## 收尾

- `refreshSession(proj, newId)` 让新会话立刻进索引
- 返回 `{ newId, resumeCommand }`，前端复制 resume 命令到剪贴板
- 备注**不跟随**分叉（`notes.js` 有 `copyNote` 但默认不调用）

## 与 resume 的契约

新文件是逐行重写 sessionId 的完整记录，Claude Code 把它当作正常会话。风险点：Claude Code 格式演进若引入新的 id 引用形态（key 不含 sessionid），重写会漏——届时只需扩展 `rewriteSessionId` 的匹配规则。
