# Claude Session Manager

Claude Code session 历史的 Web 管理工具：浏览 / 查看（聊天视图）/ 软删除 / 分叉复制 / 全文搜索 / 导出 Markdown。

## 启动

```bash
node server/index.js
# 默认监听 0.0.0.0:13456，浏览器访问 http://<服务器IP>:13456
```

环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `13456` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `CLAUDE_DIR` | `~/.claude` | Claude Code 数据目录 |

## 功能

- **三栏界面**：项目 → session 列表（标题/预览/消息数/大小/时间，4 种排序）→ 聊天视图
- **聊天视图**：Markdown 渲染 + 代码高亮；工具调用与 thinking 折叠展示，点击展开；系统消息/子代理消息可选显示
- **软删除**：移入 `~/.claude/projects-trash/`（含 file-history、session-env 等关联数据），回收站中可恢复或彻底删除
- **分叉**：复制 session 为新 UUID（逐行重写 sessionId），用 `claude --resume <新id>` 从同一历史分出新对话（已实测可用）
- **全文搜索**：跨所有 session 搜索用户/助手消息，点击结果跳转定位
- **导出**：单个 session 导出为 Markdown（工具调用渲染为 `<details>` 折叠块）

## 开发

```bash
npm install && (cd web && npm install)
npm test                  # 后端单测
cd web && npm run dev     # 前端开发模式（代理 /api 到 13456）
cd web && npm run build   # 构建前端（Express 托管 web/dist）
```

## 架构

无数据库。启动时扫描 `~/.claude/projects/**/*.jsonl` 建内存索引（约 200 session 不到 1 秒），chokidar 监听文件变动增量刷新。对话正文按需解析，不常驻内存。

设计文档见 `docs/superpowers/specs/2026-06-12-claude-session-manager-design.md`。
