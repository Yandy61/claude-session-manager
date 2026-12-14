---
title: Record 类型与解析容错
description: jsonl 各行记录类型（user/assistant/system/ai-title/sidechain）及解析器对畸形行的容错策略
tags:
  - concept
  - parser
---

# Record 类型

session jsonl 的每一行是一条 JSON 记录（record）。本工具关心的类型（`server/parser.js`）：

## user / assistant

对话主体。`rec.message.content` 两种形态：

- **string** — 纯文本
- **block 数组** — 每个块按 `type` 分派：

| block.type | 解析行为 |
|---|---|
| `text` | 正文 |
| `thinking` | 思考文本（UI 折叠） |
| `tool_use` | `{id, name, input}`；id 注册进 `toolUseIndex` 等结果挂回 |
| `tool_result` | 按 `tool_use_id` 挂回对应 tool_use 的 `.result`；挂不上则独立成块 |
| `image` | 占位 `[图片]` |
| 其他 | `{type: 'unknown', blockType}` 保留类型名 |

**真实用户消息判定** `isRealUserMessage()`：排除 `isMeta`、含 `tool_result` 的记录、以及 `isSystemText()` 命中的系统文本（`<local-command-caveat>` / `<command-name>` / `<system-reminder>` / `Caveat: ` 开头）。用于摘要取「首条用户消息」和导出过滤。

## system

`rec.content` 是字符串，截 5000 字符作为 system 消息块。

## ai-title

`rec.aiTitle` 作为会话标题的最高优先级来源（次选首条真实用户消息，兜底 `(无标题)`）。

## sidechain

任意记录可带 `isSidechain: true`——子代理消息在主文件里的投影。摘要不计数，完整解析时标记 `sidechain: true`，前端默认隐藏。

## 容错策略（唯一必须遵守的约定）

- 畸形行（JSON.parse 失败）：跳过 + `badLines` 计数，**永不崩溃**——Claude Code 写入中途的半行、未知 type 都可能出现
- 未知 type：直接跳过
- 空行：跳过
- 解析器是全项目**唯一**理解记录格式的地方，格式演进只改 `parser.js`
