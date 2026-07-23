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
    const file = sessionFile(proj, id);
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'session 不存在' });
    const conv = await parseConversation(file);
    res.json({ ...conv, summary: getSummary(proj, id), note: getNote(proj, id) });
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
    const { title, markdown } = await exportMarkdown(req.params.proj, req.params.id);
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
    const { title, markdown } = await exportSelectedMarkdown(
      req.params.proj,
      req.params.id,
      indices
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
