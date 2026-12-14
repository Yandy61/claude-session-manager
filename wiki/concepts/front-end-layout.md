---
title: 前端三栏布局
description: 项目/会话/聊天三栏结构、折叠交互、搜索、多选导出与页面切换
tags:
  - concept
  - frontend
---

# 前端三栏布局

`web/src/App.jsx`（256 行）是全部顶层状态的家。

## 布局结构

```
topbar：标题 + 全局搜索框（防抖 400ms，≥2 字符）+ 刷新 + 回收站入口
layout：
  project-pane   左栏：项目列表（displayPath + session 数）
  session-pane   中栏：排序条 + 会话列表（SessionItem）
  ChatView       右栏：聊天视图（气泡/工具折叠/多选/导出/分叉）
```

两栏均可折叠：折叠后留下 `collapsed-restore` 竖条（▶ 项目 / ▶ 会话）点击恢复。

## 核心状态

| 状态 | 用途 |
|---|---|
| `projects` | 整棵列表树（`GET /api/projects` 的结果） |
| `curProj` / `curSession` | 当前选中项 |
| `highlightIndex` | 搜索定位的消息下标 |
| `page` | `'main' | 'trash'` 页面切换 |

**本地状态更新**模式：删除/备注只 `setProjects` 做 map/filter，不整页刷新（避免闪烁）；分叉/恢复后才 `loadProjects()` 全量拉。

## SessionItem（web/src/SessionItem.jsx）

单条会话卡片：标题 / 备注标签 / 预览 / 消息数 / 大小 / 时间。悬停出现 📝（编辑备注）与 🗑（直接进回收站）。

## ChatView（web/src/ChatView.jsx）

- 气泡式渲染用户/助手消息，Markdown + 代码高亮
- thinking / tool_use 折叠成一行摘要，点击展开
- 顶部工具条：🔄 刷新（重拉当前会话保持滚动）、🔀 分叉、⬇ 导出 MD、☑ 多选
- 「子代理」开关：会话无 sidechain 记录时禁用并标注
- 多选模式：勾选消息 → 「⬇ 导出选中」POST indices 下载 Blob；✕ 退出

## 搜索定位

`openSearchResult(r)`：切回 main 页 → `setCurProj(r.proj)` → `setCurSession(r.sessionId)` → `highlightIndex = matches[0].index` → 清空搜索框。ChatView 接到 highlightIndex 滚动定位。
