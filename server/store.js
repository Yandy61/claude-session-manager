// 内存索引：启动时扫描 ~/.claude/projects，chokidar 监听增量刷新

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import chokidar from 'chokidar';
import { parseSummary } from './parser.js';

export const CLAUDE_DIR = process.env.CLAUDE_DIR || path.join(os.homedir(), '.claude');
export const PROJECTS_DIR = path.join(CLAUDE_DIR, 'projects');
export const TRASH_DIR = path.join(CLAUDE_DIR, 'projects-trash');

// projectDirName -> Map<sessionId, summary>
const index = new Map();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function sessionFile(proj, id) {
  return path.join(PROJECTS_DIR, proj, `${id}.jsonl`);
}

// 项目目录名还原为真实路径（尽力推断）：
// Claude Code 将路径中的 / . _ 都替换为 -，无法精确逆推，
// 用「逐段尝试文件系统是否存在」的方式还原，失败则原样返回目录名
export function guessRealPath(dirName) {
  if (!dirName.startsWith('-')) return dirName;
  const segs = dirName.slice(1).split('-');
  let p = '';
  let i = 0;
  while (i < segs.length) {
    // 贪心：从长到短尝试拼接段（处理目录名里本身含 - . _ 的情况）
    let matched = false;
    for (let j = segs.length; j > i; j--) {
      for (const joiner of ['-', '.', '_']) {
        const candidate = p + '/' + segs.slice(i, j).join(joiner);
        if (fs.existsSync(candidate)) {
          p = candidate;
          i = j;
          matched = true;
          break;
        }
      }
      if (matched) break;
    }
    if (!matched) {
      // 还原失败，退回简单替换
      return '/' + segs.join('/');
    }
  }
  return p;
}

async function indexSession(proj, id) {
  const file = sessionFile(proj, id);
  try {
    const stat = fs.statSync(file);
    const summary = await parseSummary(file);
    if (!index.has(proj)) index.set(proj, new Map());
    index.get(proj).set(id, {
      id,
      ...summary,
      sizeBytes: stat.size,
      mtime: stat.mtimeMs,
    });
  } catch (err) {
    // 文件可能在扫描间隙被删除
    if (err.code !== 'ENOENT') console.error(`索引失败 ${proj}/${id}:`, err.message);
  }
}

export function removeFromIndex(proj, id) {
  const m = index.get(proj);
  if (m) {
    m.delete(id);
    if (m.size === 0) index.delete(proj);
  }
}

export async function scanAll() {
  const start = Date.now();
  index.clear();
  let count = 0;
  if (!fs.existsSync(PROJECTS_DIR)) return;
  for (const proj of fs.readdirSync(PROJECTS_DIR)) {
    const projPath = path.join(PROJECTS_DIR, proj);
    if (!fs.statSync(projPath).isDirectory()) continue;
    for (const f of fs.readdirSync(projPath)) {
      if (!f.endsWith('.jsonl')) continue;
      const id = f.slice(0, -6);
      if (!UUID_RE.test(id)) continue;
      await indexSession(proj, id);
      count++;
    }
  }
  console.log(`索引完成：${count} 个 session，耗时 ${Date.now() - start}ms`);
}

// 防抖刷新单个 session（Claude Code 活跃会话会频繁追加写）
const pendingRefresh = new Map();
function scheduleRefresh(proj, id) {
  const key = `${proj}/${id}`;
  clearTimeout(pendingRefresh.get(key));
  pendingRefresh.set(
    key,
    setTimeout(() => {
      pendingRefresh.delete(key);
      indexSession(proj, id);
    }, 2000)
  );
}

export function watch() {
  const watcher = chokidar.watch(PROJECTS_DIR, {
    ignoreInitial: true,
    depth: 1,
    awaitWriteFinish: { stabilityThreshold: 1500, pollInterval: 300 },
  });
  const onChange = (filePath) => {
    if (!filePath.endsWith('.jsonl')) return;
    const rel = path.relative(PROJECTS_DIR, filePath);
    const parts = rel.split(path.sep);
    if (parts.length !== 2) return;
    const [proj, fname] = parts;
    const id = fname.slice(0, -6);
    if (!UUID_RE.test(id)) return;
    scheduleRefresh(proj, id);
  };
  watcher.on('add', onChange);
  watcher.on('change', onChange);
  watcher.on('unlink', (filePath) => {
    if (!filePath.endsWith('.jsonl')) return;
    const rel = path.relative(PROJECTS_DIR, filePath);
    const parts = rel.split(path.sep);
    if (parts.length !== 2) return;
    removeFromIndex(parts[0], parts[1].slice(0, -6));
  });
  return watcher;
}

// 列表输出：[{dirName, displayPath, sessions: [...]}]
const realPathCache = new Map();
export function listProjects(sort = 'lastActive') {
  const out = [];
  for (const [proj, sessions] of index) {
    if (!realPathCache.has(proj)) realPathCache.set(proj, guessRealPath(proj));
    const list = [...sessions.values()];
    list.sort((a, b) => {
      if (sort === 'size') return b.sizeBytes - a.sizeBytes;
      if (sort === 'messages') return b.messageCount - a.messageCount;
      if (sort === 'created') return (b.created || '').localeCompare(a.created || '');
      return (b.lastActive || '').localeCompare(a.lastActive || '');
    });
    out.push({ dirName: proj, displayPath: realPathCache.get(proj), sessions: list });
  }
  // 项目按最近活动排序
  out.sort((a, b) =>
    (b.sessions[0]?.lastActive || '').localeCompare(a.sessions[0]?.lastActive || '')
  );
  return out;
}

export function getSummary(proj, id) {
  return index.get(proj)?.get(id) || null;
}

export async function refreshSession(proj, id) {
  await indexSession(proj, id);
}
