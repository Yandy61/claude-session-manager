---
title: 备注（Note）
description: 独立 JSON 存储、键格式 <proj>/<id>、原子写、搜索联动与孤儿条目设计
tags:
  - concept
  - notes
---

# 备注（Note）

给 session 加的自定义文字标签，用于区分相似标题的会话。

## 存储

- 文件：`~/.claude/session-notes.json`，结构 `{ "<proj>/<sessionId>": "备注文本" }`
- **独立于原始数据**——绝不回写 jsonl（[[docs/adr/0002-readonly-jsonl-write-via-move|ADR-0002]]）
- 原子写：先写 `.tmp` 再 `renameSync`，避免半写状态
- 模块级 `cache` 单例，进程内一致

## 生命周期规则

- 空串 = 删除条目（`setNote` 内 `delete notes[k]`），保持文件干净
- **孤儿条目无害**：session 被彻底删除后备注条目保留。理由：分叉（新 id 可继承相似备注）与恢复（原键直接复活）场景下保留更有用，且每条仅几十字节
- 分叉**不**复制备注（`copyNote` 存在但调用方默认不用）

## 展示与搜索联动

- 列表项内直接编辑（回车保存 / Esc 取消），黄色标签显示在标题下
- **纳入全文搜索**：`search.js` 扫描备注文本，命中的会话在结果里置顶
- `GET /api/projects` 返回时按键注入 `note` 字段
