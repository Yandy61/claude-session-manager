---
title: 流程：回收站、分叉与导出
description: 三个写流程的端到端时序——软删除/恢复、分叉复制与 resume、两种 Markdown 导出
tags:
  - flow
  - write-path
---

# 回收站、分叉与导出（写路径）

## 软删除 → 恢复

```
DELETE /api/sessions/:proj/:id
  → trashSession(proj, id)
      → relatedPaths()           收集 jsonl + 附属目录（file-history/session-env 等）
      → 逐个 move() 到 projects-trash/<相同相对路径>
      → 404 兜底：jsonl 不存在则抛错
  → removeFromIndex(proj, id)    索引同步移除
前端 → 本地 setProjects 过滤 + toast，不整页刷新
```

`move()` 跨设备安全：`renameSync` 失败且 `EXDEV` 时降级 `cpSync + rmSync`。

**恢复** `POST /api/trash/:proj/:id/restore`：`relatedTrashPaths()` 收集 trash 侧同样布局的文件 → 移回原位。原位已有同名 session 时返回 **409**（不覆盖）。恢复后 `refreshSession` 重建摘要。

**清空** `DELETE /api/trash`：整个 `projects-trash/` 递归删。前端弹确认（唯一有确认的破坏性操作）。

## 分叉

```
POST /api/sessions/:proj/:id/fork
  → forkSession(proj, id)
      → newId = crypto.randomUUID()
      → 逐行读源 jsonl：
          JSON.parse 成功 → rewriteSessionId(rec, oldId, newId) → 写出
          畸形行 → 原样写出（保真）
      → 附属目录三组 cpSync：
          projects/<proj>/<oldId>/  → projects/<proj>/<newId>/
          file-history/<oldId>/     → file-history/<newId>/
          session-env/<oldId>/      → session-env/<newId>/
  → refreshSession(proj, newId)   新会话立刻进索引
  → 返回 { newId, resumeCommand: 'claude --resume <newId>' }
```

`rewriteSessionId` 递归所有对象层级，匹配规则：**值 === 旧 id 且 key 匹配 /sessionid/i**（覆盖顶层 `sessionId` 与嵌套如 snapshot 内的引用）。

语义：新文件是完整独立的会话记录，`claude --resume <newId>` 从同一历史分出新对话（已实测可用）。源文件不动，符合 [[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]]。

前端：分叉成功把 resume 命令写入剪贴板，`onForked` 触发 `loadProjects()`。

## 导出 Markdown

两种导出共用 `renderMessageBody()`：

- text/system → 原文
- thinking → `<details>` 折叠 💭
- tool_use → `<details>` 折叠 🔧 工具名 + JSON 输入（截 2000 字符）+ 结果（截 3000 字符），❌ 标记 is_error

**全量导出** `GET .../export`：过滤 system / sidechain / meta 消息，且跳过「全部 block 都是系统文本」的 user 消息（命令调用、caveat 噪音）。头部带 `> Session: <id>`。

**多选导出** `POST .../export-selected`（body: `{indices: number[]}`）：indices 是 `parseConversation` 返回的 messages 数组下标，**排序后按对话顺序输出**（与前端勾选顺序无关），越界跳过；不二次过滤——用户勾了 sidechain/meta 就导出。

文件名：标题清洗 `[^\w一-鿿-]` → `_`，截 60 字符，`Content-Disposition` 用 RFC 5987 编码支持中文。
