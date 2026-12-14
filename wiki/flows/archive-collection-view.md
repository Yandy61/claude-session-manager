---
title: 流程：归档、合集与筛选视图
description: 三大新功能的端到端时序——归档移动语义、合集索引标签、筛选视图扁平列表
tags:
  - flow
  - write-path
source_commit: 8bc8f1f
---

# 归档、合集与筛选视图

三个概念的正交关系（[[docs/adr/0003-archive-moves-collection-tags|ADR-0003]]、[[docs/adr/0004-views-generic-filter-framework|ADR-0004]]）：

| | 归档 Archive | 合集 Collection | 筛选视图 View |
|---|---|---|---|
| 文件 | **移动** | 不动 | 不动 |
| resume | 不可见 | 不受影响 | 不受影响 |
| 主列表 | 消失 | 照常 | 照常 |
| 存储 | `projects-archive/` | `session-collections.json` | 无（纯筛选） |

## 归档流程

```
POST /api/sessions/:proj/:id/archive
  → archiveSession(proj, id)
      → relatedPaths() 收集 jsonl + 附属（与软删除同候选集）
      → 409 兜底：归档区已有同名主文件
      → 逐个 move() 到 projects-archive/<相同相对布局>
  → removeFromIndex(proj, id)     主列表消失、resume 不可见

归档页（顶栏「📦 归档」，与回收站页同构）：
  GET  /api/archive                列表（mtime 作 archivedAt）
  POST /api/archive/:proj/:id/restore   移回原位（原位同名 409）
  DELETE /api/archive/:proj/:id    彻底删除

归档会话可打开查看：
  GET /api/sessions/:proj/:id     sessionFileAny() 主路径优先、归档路径兜底
      → 响应带 archived: true 标记
  导出（全量/多选）同样走 fallback（exportMarkdown 的 file 参数）
```

与回收站的隔离：归档的会话不在回收站出现（`listTrash` 只扫 `projects-trash/`），反之亦然——两态互不隶属。

## 合集流程

```
存储: ~/.claude/session-collections.json  { "<name>": [{proj, id}, ...] }
      原子写（tmp+rename）+ mtime/size 外部修改感知（手工改盘自动重载）

POST   /api/collections                     创建（幂等，名称校验：空白/超长/路径分隔符拒绝）
POST   /api/collections/:name/rename        重命名（成员保留，目标名冲突 409）
DELETE /api/collections/:name               删除（仅删索引，成员文件不动）
POST   /api/collections/:name/members       加成员（幂等；会话必须存在于活跃区，404 兜底）
DELETE /api/collections/:name/members/:proj/:id   移除成员（幂等）
GET    /api/sessions/:proj/:id/collections  会话归属（弹窗勾选态）
GET    /api/collections/:name/orphans       孤儿检测（成员文件已不在活跃区）
POST   /api/collections/:name/purge-orphans 清除孤儿
```

UI：列表项「➕」按钮弹 [[wiki/concepts/collection|合集选择弹窗]]（勾选即时生效 + 新建并加入）；左栏项目列表下方「合集」分组，点击合集名中栏列出成员（扁平、带所属项目副信息）；成员项带 ⚠️ 孤儿标记，合集条目悬停出现 ✏ 重命名 / 🧹 清孤儿 / 🗑 删除。

彻底删除会话后其合集成员成为孤儿——列出时标记，不自动清理（与备注孤儿同理）。

## 筛选视图流程

```
GET /api/views                    视图注册表（[{id, label}]）
GET /api/views/:viewId?sort=      扁平列表（跨项目，条目含 proj/displayPath/note）
```

后端 `views.js` 的 `VIEWS` 注册表：每个视图 = `{label, filter(sess, note)}`。首实例 `starred`（有备注）。视图基于内存索引（`listProjects()`）+ 备注（`getAllNotes()`）实时计算，无存储。

UI：中栏顶部 Tab 行「📁 项目 | ⭐ 有备注」；切 Tab 拉取对应列表；备注编辑保存后本地更新，清空备注时条目从「有备注」视图即时消失。
