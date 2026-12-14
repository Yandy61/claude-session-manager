// Claude Session Manager 服务入口
// 用法: node server/index.js  (PORT/HOST 环境变量可覆盖，默认 0.0.0.0:13456)

import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import { isIP } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  scanAll,
  watch,
  listProjects,
  getSummary,
  refreshSession,
  removeFromIndex,
  sessionFile,
} from './store.js';
import { parseConversation } from './parser.js';
import {
  trashSession,
  listTrash,
  restoreSession,
  purgeSession,
  emptyTrash,
  forkSession,
  exportMarkdown,
  exportSelectedMarkdown,
} from './operations.js';
import { search } from './search.js';
import { getNote, getAllNotes, setNote } from './notes.js';
import {
  archiveSession,
  listArchive,
  restoreArchived,
  purgeArchived,
  sessionFileAny,
} from './archive.js';
import {
  listCollections,
  getCollection,
  createCollection,
  renameCollection,
  deleteCollection,
  addToCollection,
  removeFromCollection,
  collectionsOf,
  orphanMembers,
  purgeOrphans,
} from './collections.js';
import { listViews, listView } from './views.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 13456;
// HOST 兜底：仅接受合法 IP，避免 conda 等环境把 HOST 设成 hostname 导致 getaddrinfo 失败
const HOST = process.env.HOST && isIP(process.env.HOST) ? process.env.HOST : '0.0.0.0';

const app = express();
app.use(express.json());

const ID_RE = /^[0-9a-f-]{36}$/i;
const PROJ_RE = /^[A-Za-z0-9._-]+$/;

// 路径参数校验，防目录穿越
function validate(req, res, next) {
  const { proj, id } = req.params;
  if (proj && !PROJ_RE.test(proj)) return res.status(400).json({ error: '非法项目名' });
  if (id && !ID_RE.test(id)) return res.status(400).json({ error: '非法 session id' });
  next();
}

const wrap = (fn) => (req, res) =>
  Promise.resolve(fn(req, res)).catch((err) => {
    console.error(err);
    res.status(err.status || 500).json({ error: err.message });
  });

app.get('/api/projects', (req, res) => {
  const projects = listProjects(req.query.sort);
  const notes = getAllNotes();
  for (const p of projects) {
    for (const s of p.sessions) {
      s.note = notes[`${p.dirName}/${s.id}`] || '';
    }
  }
  res.json(projects);
});

app.put(
  '/api/sessions/:proj/:id/note',
  validate,
  wrap(async (req, res) => {
    const note = setNote(req.params.proj, req.params.id, req.body?.note);
    res.json({ note });
  })
);

app.get(
  '/api/sessions/:proj/:id',
  validate,
  wrap(async (req, res) => {
    const { proj, id } = req.params;
    // 主路径优先，归档路径兜底（归档会话可打开查看，ADR-0003）
    const loc = sessionFileAny(proj, id);
    if (!loc) return res.status(404).json({ error: 'session 不存在' });
    const conv = await parseConversation(loc.file);
    res.json({
      ...conv,
      summary: getSummary(proj, id),
      note: getNote(proj, id),
      archived: loc.archived,
    });
  })
);

app.delete(
  '/api/sessions/:proj/:id',
  validate,
  wrap(async (req, res) => {
    const result = trashSession(req.params.proj, req.params.id);
    removeFromIndex(req.params.proj, req.params.id);
    res.json(result);
  })
);

app.post(
  '/api/sessions/:proj/:id/fork',
  validate,
  wrap(async (req, res) => {
    const { newId } = await forkSession(req.params.proj, req.params.id);
    await refreshSession(req.params.proj, newId);
    res.json({ newId, resumeCommand: `claude --resume ${newId}` });
  })
);

app.get(
  '/api/sessions/:proj/:id/export',
  validate,
  wrap(async (req, res) => {
    // 导出支持归档会话（fallback 同读取）
    const loc = sessionFileAny(req.params.proj, req.params.id);
    if (!loc) return res.status(404).json({ error: 'session 不存在' });
    const { title, markdown } = await exportMarkdown(req.params.proj, req.params.id, loc.file);
    const safe = title.replace(/[^\w一-鿿-]+/g, '_').slice(0, 60);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(safe)}.md`
    );
    res.send(markdown);
  })
);

// 多选导出：body { indices: number[] }，只导出勾选的原始消息
app.post(
  '/api/sessions/:proj/:id/export-selected',
  validate,
  wrap(async (req, res) => {
    const indices = Array.isArray(req.body?.indices) ? req.body.indices : [];
    const loc = sessionFileAny(req.params.proj, req.params.id);
    if (!loc) return res.status(404).json({ error: 'session 不存在' });
    const { title, markdown } = await exportSelectedMarkdown(
      req.params.proj,
      req.params.id,
      indices,
      loc.file
    );
    const safe = (title + '-selected').replace(/[^\w一-鿿-]+/g, '_').slice(0, 60);
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename*=UTF-8''${encodeURIComponent(safe)}.md`
    );
    res.send(markdown);
  })
);

app.get(
  '/api/search',
  wrap(async (req, res) => {
    const q = (req.query.q || '').trim();
    if (q.length < 2) return res.status(400).json({ error: '搜索词至少 2 个字符' });
    res.json(await search(q));
  })
);

app.get('/api/trash', (req, res) => res.json(listTrash()));

app.post(
  '/api/trash/:proj/:id/restore',
  validate,
  wrap(async (req, res) => {
    const result = restoreSession(req.params.proj, req.params.id);
    await refreshSession(req.params.proj, req.params.id);
    res.json(result);
  })
);

app.delete('/api/trash/:proj/:id', validate, wrap(async (req, res) => {
  res.json(purgeSession(req.params.proj, req.params.id));
}));

app.delete('/api/trash', (req, res) => res.json(emptyTrash()));

// ---- 归档 ----
app.post(
  '/api/sessions/:proj/:id/archive',
  validate,
  wrap(async (req, res) => {
    const result = archiveSession(req.params.proj, req.params.id);
    removeFromIndex(req.params.proj, req.params.id);
    res.json(result);
  })
);

app.get('/api/archive', (req, res) => Promise.resolve(listArchive()).then((d) => res.json(d)));

app.post(
  '/api/archive/:proj/:id/restore',
  validate,
  wrap(async (req, res) => {
    const result = restoreArchived(req.params.proj, req.params.id);
    await refreshSession(req.params.proj, req.params.id);
    res.json(result);
  })
);

app.delete('/api/archive/:proj/:id', validate, wrap(async (req, res) => {
  res.json(purgeArchived(req.params.proj, req.params.id));
}));

// ---- 筛选视图 ----
app.get('/api/views', (req, res) => res.json(listViews()));

app.get(
  '/api/views/:viewId',
  wrap(async (req, res) => {
    res.json(listView(req.params.viewId, req.query.sort));
  })
);

// ---- 合集 ----
app.get('/api/collections', (req, res) => res.json(listCollections()));

app.post(
  '/api/collections',
  wrap(async (req, res) => {
    res.json(createCollection(req.body?.name));
  })
);

app.get(
  '/api/collections/:name',
  wrap(async (req, res) => {
    res.json(getCollection(req.params.name));
  })
);

app.post(
  '/api/collections/:name/rename',
  wrap(async (req, res) => {
    res.json(renameCollection(req.params.name, req.body?.name));
  })
);

app.delete('/api/collections/:name', wrap(async (req, res) => {
  res.json(deleteCollection(req.params.name));
}));

app.post(
  '/api/collections/:name/members',
  wrap(async (req, res) => {
    const { proj, id } = req.body || {};
    if (!proj || !id) return res.status(400).json({ error: '缺少 proj/id' });
    if (!PROJ_RE.test(proj) || !ID_RE.test(id)) {
      return res.status(400).json({ error: '非法 proj/id' });
    }
    res.json(
      addToCollection(req.params.name, proj, id, (p, sid) => fs.existsSync(sessionFile(p, sid)))
    );
  })
);

app.delete(
  '/api/collections/:name/members/:proj/:id',
  validate,
  wrap(async (req, res) => {
    res.json(removeFromCollection(req.params.name, req.params.proj, req.params.id));
  })
);

app.get(
  '/api/sessions/:proj/:id/collections',
  validate,
  wrap(async (req, res) => {
    res.json(collectionsOf(req.params.proj, req.params.id));
  })
);

app.get(
  '/api/collections/:name/orphans',
  wrap(async (req, res) => {
    res.json(
      orphanMembers(req.params.name, (p, sid) => fs.existsSync(sessionFile(p, sid)))
    );
  })
);

app.post(
  '/api/collections/:name/purge-orphans',
  wrap(async (req, res) => {
    res.json(
      purgeOrphans(req.params.name, (p, sid) => fs.existsSync(sessionFile(p, sid)))
    );
  })
);

// 前端静态文件
const dist = path.join(__dirname, '..', 'web', 'dist');
app.use(express.static(dist));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'not found' });
  const indexHtml = path.join(dist, 'index.html');
  if (fs.existsSync(indexHtml)) return res.sendFile(indexHtml);
  res.status(503).send('前端未构建，请先执行: cd web && npm run build');
});

await scanAll();
watch();
app.listen(PORT, HOST, () => {
  console.log(`Claude Session Manager 已启动: http://${HOST}:${PORT}`);
});
