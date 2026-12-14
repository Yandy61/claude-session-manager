---
title: Session（会话）
description: 一次 Claude Code 对话的完整记录——jsonl 文件、sessionId、目录结构与附属数据
tags:
  - concept
---
# Session

**Session** 是一次 Claude Code 对话的完整记录。

## 物理形态

- 存储为 `~/.claude/projects/<项目目录>/<sessionId>.jsonl`
- `sessionId` 是 UUID，即文件名（去扩展名）
- 每行一条 JSON 记录（见 [[wiki/concepts/record-types|Record 类型]]），追加写——活跃会话文件持续增长
- 项目目录名 `<proj>` 是工作目录路径编码：`/` `.` `_` 全部替换为 `-`，如 `/data2/liuyao3/dev/claude-session-manager` → `-data2-liuyao3-dev-claude-session-manager`

## 附属数据

同一 id 的关联数据可能出现在：

- `projects/<proj>/<id>/` — 主要是 `subagents/agent-*.jsonl`（子代理的独立完整记录）。**subagents 目录不是 session**，不进会话列表
- `file-history/<id>/` — 文件编辑历史
- `session-env/<id>/` — 会话环境

删除/分叉时这些附属一并处理（[[wiki/flows/trash-fork-export|写流程]]）。

## 与主对话的关系

主对话 jsonl 里可出现 `isSidechain: true` 的记录（子代理在主文件里的投影消息），与 subagents 目录是两回事：后者是独立文件，前者随主文件解析，UI 用「子代理」开关控制显隐。

## 本工具对 session 的操作

全部操作列表与文件语义见 [[wiki/architecture/storage-model|存储模型]]。所有操作不破坏 `claude --resume` 依赖的记录完整性（[[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]]）。
