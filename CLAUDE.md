# CLAUDE.md

## 项目概述

Claude Code 的 session 历史以 jsonl 文件存储在 `~/.claude/projects/<项目目录>/<sessionId>.jsonl`，人工阅读和管理不便。本项目提供一个 Web UI（Express + React/Vite），在浏览器里浏览 / 查看（聊天视图）/ 备注 / 删除（回收站）/ 分叉复制 / 全文搜索 / 导出 Markdown。

详细功能清单与使用说明见 `README.md`；原始设计文档见 `docs/superpowers/specs/2026-06-12-claude-session-manager-design.md`。

## 架构速览

```
浏览器（React SPA，web/，Vite 构建到 web/dist）
    │ REST API (JSON)
Express 服务（server/，Node.js ESM）
    ├─ 内存索引：启动扫描 ~/.claude/projects/**/*.jsonl + chokidar 增量刷新
    ├─ jsonl 解析器（parser.js，容错未知 type / 畸形行）
    └─ session 操作：删除/恢复/分叉/导出/备注
文件系统：
    ~/.claude/projects/**/*.jsonl   （对话主记录，只读为主）
    ~/.claude/projects-trash/       （回收站）
    ~/.claude/session-notes.json    （备注，独立存储不侵入原始数据）
```

无数据库。索引只存摘要元数据，对话正文按需解析，不常驻内存。

## 模块地图（server/）

| 文件 | 职责 |
|---|---|
| `index.js` | Express 入口：静态托管 web/dist、路由挂载、监听 0.0.0.0:13456（PORT/HOST/CLAUDE_DIR 环境变量可覆盖） |
| `store.js` | 内存索引：扫描 jsonl 构建 session 摘要（标题/消息数/大小/时间）、chokidar 监听增量刷新、trash 目录扫描 |
| `parser.js` | jsonl 逐行解析：提取用户/助手消息、summary、sidechain（子代理）消息、工具调用，容错畸形行 |
| `operations.js` | 写操作：软删除/恢复（移动到 projects-trash）、分叉（逐行重写 sessionId 复制为新 UUID）、导出 Markdown（完整/选中）、渲染消息体 |
| `notes.js` | 备注 CRUD，读写 `~/.claude/session-notes.json`（按 `<proj>/<sessionId>` 键，独立存储） |
| `search.js` | 跨 session 全文搜索（用户/助手消息 + 备注），返回定位信息 |

前端 `web/src/` 为 React SPA（三栏：项目 → session 列表 → 聊天视图），构建产物 `web/dist/` 由后端静态托管；开发时 `npm run dev` 走 Vite 代理。

## 关键设计决策

- **原始 jsonl 只读为主**：删除是移动（软删除）而非真删；备注写独立 JSON 不侵入原始数据；只有分叉会完整复制文件（逐行重写 sessionId）
- **分叉 = 新 UUID + 全量复制**：fork 生成新 sessionId，逐行替换 `sessionId` 字段，可用 `claude --resume <新id>` 续接
- **subagents 目录不是 session**：`~/.claude/projects/<proj>/<id>/subagents/agent-*.jsonl` 不进列表，主对话里的 sidechain 消息解析后在 UI 用开关控制显隐
- **孤儿备注无害**：彻底删除 session 后备注条目保留（分叉/恢复场景下有用）

## 常用命令

```bash
npm install && (cd web && npm install)   # 安装依赖
npm test                                 # 后端单测（node --test server/test/*.test.js，跑在临时 fixture 上）
node server/index.js                     # 启动服务，默认 0.0.0.0:13456
cd web && npm run dev                    # 前端开发模式（HMR，代理 /api 到 13456，需后端同时在跑）
cd web && npm run build                  # 构建前端到 web/dist
```

## Agent skills

### Issue tracker

Issues are tracked as local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout: one `GLOSSARY.md` + `docs/adr/` at the repo root. See `docs/agents/domain.md`.

<!-- open-knowledge:begin -->
## Open Knowledge

This repo uses Open Knowledge — collaborative markdown via MCP. **`.open-knowledge/config.yml`** (with optional `~/.open-knowledge/config.yml`; CLI/env may override) is the **path contract**: `content.dir` is the root for relative paths; `content.include` lists globs that **add** markdown; `content.exclude` lists globs that **remove** paths. Nothing else defines scope — not folder names, not "docs vs code." `.gitignore` still applies. When MCP is connected, the server's instructions echo the **resolved** `dir` / `include` / `exclude` for this session — treat that table and the YAML as two views of the same rules.

**Default mental model (no jargon):** unless this project narrowed `content.include`, **every `.md` and `.mdx` under `content.dir`** is an Open Knowledge document — including under `specs/`, `reports/`, `docs/`, etc. If `content.include` is non-default, read `config.yml` once per turn so you do not mis-classify paths.

**STOP — your host's built-in file tools on in-scope `.md` / `.mdx`.** When this workspace has Open Knowledge MCP configured (for example via root `.mcp.json`), you **must not** reach for native tools on in-scope markdown. Same failure mode as native `Edit` on them: no frontmatter, no backlinks, no shadow-repo activity, no recent-edit signal. The ban is broader than just `Read` / `Grep` / `Glob` — it names every common rationalization:

- **Native `Read` / `Grep` / `Glob` on in-scope `.md` / `.mdx`** — the original case.
- **`Bash ls` / `Bash find` / `Bash cat` on dirs containing in-scope markdown** — use `exec("ls …")` / `exec("find … -name '*.md'")` / `exec("cat …")` instead. Native returns bare names; `exec` returns frontmatter, backlink counts, and recent-activity per child.
- **Glob patterns that target markdown** (`**/*.md`, `**/SPEC.md`, or any dir known to be markdown-heavy like `specs/**`, `reports/**`, `stories/**`, `projects/**`, `docs/**`) — use `exec` with `find`, or `list_documents({ dir })`.
- **Dispatching the Explore / general-purpose subagent for markdown-heavy exploration** — subagents use native `Read` / `Grep` / `Glob` internally and bypass Open Knowledge entirely. Do markdown exploration yourself via `exec` / `search`. Subagents remain appropriate for **source-code** exploration (`.ts`, `.py`, configs, etc.).

**MCP wiring varies by client:** Claude Code, Codex, Cursor, Windsurf, VS Code–class clients, and others surface MCP differently — server labels are user-defined; tools may not appear as a top-level symbol named `exec`. **If Open Knowledge is registered**, route markdown reads through its `exec` / `search` / `read_document` tools using **your client's documented MCP invocation** (including any generic "call MCP tool" flow). **That counts as available.** Not seeing `exec` in a flat tool list is **not** the escape hatch.

**Escape hatch (narrow).** Native `Read` / `Grep` / `Glob` on `.md` / `.mdx` is allowed **only** when no Open Knowledge MCP server is registered for this project, **or** immediately after you **tried** an MCP call and it failed — then start a user-visible sentence with `Open Knowledge MCP unavailable:`. Never use the hatch because you skipped your client's MCP path.

**Reads and searches on markdown:** Open Knowledge `exec` (or `read_document` / `search`) — same payloads whether your client invokes them directly or through MCP. Examples: `exec("cat docs/auth.md")`, `exec("ls reports/")`, `exec("grep -rn karpathy specs/ | head -10")`.

**Listings too.** `exec("ls <dir>/")` is how you list a directory — it returns per-child frontmatter, recursive markdown counts, and the most-recently-updated doc per subdir. Plain `Bash ls` returns just names.

**Anti-patterns at a glance:**

| Task                             | Don't                        | Do                                              |
| -------------------------------- | ---------------------------- | ----------------------------------------------- |
| List a markdown-heavy dir        | `Bash: ls specs/`            | `exec("ls specs/")`                             |
| Find all SPEC.md files           | `Glob: **/SPEC.md`           | `exec("find specs -name SPEC.md")`              |
| Summarize specs across the repo  | `Agent(Explore): "…"`        | `exec("head -25 specs/*/SPEC.md")` + `search`   |
| Search a phrase across markdown  | `Grep: "pattern" *.md`       | `search({ query: "pattern" })`                  |
| Read an individual spec          | `Read: specs/foo/SPEC.md`    | `read_document({ path: "specs/foo/SPEC.md" })`  |

**Source code and everything else** (`.ts`, `.py`, `package.json`, …): native `Read` / `Grep` / `Glob`.

**Writing.** Edits to in-scope `.md` / `.mdx` go through `write_document` / `edit_document` only. Native `Edit` / `sed` land as anonymous `upstream` imports — you lose agent attribution in the shadow repo.

**Preview before edit (REQUIRED).** You MUST follow this sequence every time you call `write_document` or `edit_document`:
1. Call `get_preview_url` to obtain the browser URL for the target doc.
   - If it returns `null`, the UI isn't running yet. Start it with `open-knowledge ui` from a terminal — or in Claude Code, call `preview_start("open-knowledge-ui")` (the `open-knowledge init` command scaffolds this `.claude/launch.json` entry, so it's ready to go). `open-knowledge ui` auto-spawns the collab server in the background; you don't need to run `open-knowledge start` separately. Then call `get_preview_url` again — the UI writes a lock file that this tool reads.
   - NEVER guess or manually construct the preview URL — always use the URL returned by `get_preview_url`.
2. Open that URL in your preview browser so the user can see the document.
3. Only then call `write_document` / `edit_document` — the CRDT edit will stream live into the already-open editor.

NEVER call `write_document` or `edit_document` without first navigating the preview browser to the doc. The user expects to watch every edit land in real time. Write-tool responses include `previewUrl` (when resolvable) and a `warning` when no client is currently attached to the doc.

**No screenshots after edits.** Do NOT take `preview_screenshot` after every `edit_document` / `write_document`. Trust the CRDT tool response as confirmation the edit landed. Only screenshot when debugging a visual issue or when explicitly asked.

**Linking.** Link liberally with `[[wiki-links]]` — every noun-phrase naming another document should be a link; redlinks are fine and signal "this should exist." Backlink density is how this knowledge base stays navigable for the next agent.

- **What goes in the brackets:** the target's **docName** — folder path + filename without `.md` / `.mdx` (e.g. the file `guides/auth-setup.md` is linked as `[[guides/auth-setup]]`). NOT the human-readable title, NOT `title:` frontmatter, NOT `aliases:`. Wiki-links are absolute from the content root, never relative — `[[foo]]` means root-level `foo.md`, never `guides/foo.md` from inside `guides/`. Cross-folder links always need the full path.
- **Display text different from the key:** `[[guides/auth-setup|Auth Setup]]` — pipe separator, target on the left, rendered label on the right. Anchors work the same way: `[[guides/auth-setup#quickstart]]`, or combined: `[[guides/auth-setup#quickstart|see the quickstart]]`.
- **Verify before walking away:** after writing a doc, call `get_dead_links({ sourceDocNames: ['your/doc/name'] })` — every unresolved bracket-target in that doc is listed. Fix or accept the redlinks deliberately. The editor's red-underline visual tolerates a slug fallback (`[[Auth Setup]]` may look resolved if `auth-setup.md` exists at root), but the backlink graph is strict-exact — trust `get_dead_links`, not the visual.

**Organize by folders, not hub files.** Folders are the organizational unit — group related docs in a shared folder and let the directory listing do the cataloging. Per-folder metadata (title, description, tags) lives in `.open-knowledge/config.yml` under the `folders:` key (glob `match:` + frontmatter defaults that merge with each file's own frontmatter at read time). Don't maintain an `INDEX.md` / `README.md` hub file inside a folder solely to catalog its children — `exec("ls <folder>")` returns the same view live, with per-file frontmatter + backlink counts.

**Server must be running.** If `write_document` or `edit_document` returns a "Hocuspocus server is not running" error, start it with `open-knowledge start` (via Bash) and retry. NEVER fall back to native `Edit` / `Write` for in-scope markdown — always use the MCP write tools so edits go through the CRDT layer with proper attribution.

> **本机（CentOS 7）启动注意**：本机无 IPv6 且 parcel watcher 有 SIGSEGV 问题，两个 patch/约定已落地，重启服务时必须遵守：
> 1. `open-knowledge ui` 和 `open-knowledge start` 都必须显式传 `--host 127.0.0.1`（本机无 IPv6，默认 `[::1]` 绑定直接崩）
> 2. `@parcel/watcher` 的 wrapper.js 已打 `CENTOS7-PATCH`（禁用 glob 型 ignoreGlobs 防 std::regex SIGSEGV）；若 `npm update` 后崩溃复发，重跑 patch 脚本 `~/data/temp/ok-patch-wrapper-centos7.py`
> 3. 重启顺序：`open-knowledge clean` → 起 `ui --host 127.0.0.1` → 起 `start --host 127.0.0.1`（常驻用 `setsid nohup ... & disown`）

**Non-markdown files.** Use native `Read` / `Edit` / `Grep` / `Bash` for source code, configs, and anything outside the path contract in `config.yml`: under `content.dir`, matching `content.include`, not removed by `content.exclude` or `.gitignore`.
<!-- open-knowledge:end -->
