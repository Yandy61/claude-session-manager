---
title: 筛选视图（View）
description: 跨项目扁平列表的通用框架——视图注册表、Tab 切换、首实例「有备注」
tags:
  - concept
  - views
---

# 筛选视图（View）

**视图 = 一种跨项目扁平列表**，与「📁 项目」在中栏顶部 Tab 同级切换（[[docs/adr/0004-views-generic-filter-framework|ADR-0004]]）。视图只做筛选展示：不存储数据、不改变会话归属、文件零动作。

## 通用框架

后端 `server/views.js` 的注册表是唯一扩展点：

```js
const VIEWS = {
  starred: { label: '有备注', filter: (sess, note) => !!note },
};
```

新增视图 = 注册一个过滤函数 + 前端 Tab 配置追加，无 schema 变更。`listView(viewId, sort)` 基于[[wiki/concepts/in-memory-index|内存索引]] + `getAllNotes()` 实时计算，条目结构：

```
{ proj, displayPath, id, title, firstUserMessage, messageCount,
  sizeBytes, created, lastActive, note }
```

## API

- `GET /api/views` — 注册表 `[{id, label}]`
- `GET /api/views/:viewId?sort=` — 扁平列表（404 兜底未知 viewId）
- 排序键沿用统一的 4 种（lastActive/created/size/messages）

## 首实例：starred（有备注）

跨所有项目列出 `note` 非空的会话。前端行为：

- 切 Tab 拉取 `/api/views/starred`
- 条目显示所属项目路径（`displayPath`，mono 小字）作副信息
- 列表内编辑备注保存后本地更新；**清空备注时条目即时消失**（本地 filter，不打断浏览）
- 点开条目照常进入聊天视图——读取接口本来就是按 `proj/id` 定位，扁平条目多带一个 `proj` 字段即可

## 与合集的边界

视图是**系统定义的筛选**（代码里的规则），[[wiki/concepts/collection|合集]]是**用户定义的分组**（数据里的成员关系）。前者零存储、随数据自动变化；后者显式存储、用户手工维护成员。
