// 合集（Collection）：纯索引层标签，成员会话源文件不动（ADR-0003）
// 存储于 ~/.claude/session-collections.json: { "<name>": [{proj, id}, ...] }

import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_DIR } from './store.js';

const COLLECTIONS_FILE = path.join(CLAUDE_DIR, 'session-collections.json');

let cache = null;
let cacheMtime = 0;
let cacheSize = 0;

function load() {
  // 外部修改感知：文件被其他进程/手工改动时重新加载（服务常驻场景下的一致性兜底）
  try {
    const st = fs.statSync(COLLECTIONS_FILE);
    const mtime = st.mtimeMs;
    const size = st.size;
    if (cache && (mtime !== cacheMtime || size !== cacheSize)) cache = null; // 失效缓存
    cacheMtime = mtime;
    cacheSize = size;
  } catch {
    if (cache) {
      cache = null;
      cacheMtime = 0;
    }
  }
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(COLLECTIONS_FILE, 'utf8'));
    if (!cache || typeof cache !== 'object' || Array.isArray(cache)) cache = {};
  } catch {
    cache = {};
  }
  return cache;
}

function persist() {
  const tmp = COLLECTIONS_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmp, COLLECTIONS_FILE);
  const st = fs.statSync(COLLECTIONS_FILE);
  cacheMtime = st.mtimeMs;
  cacheSize = st.size;
}

const memberKey = (m) => `${m.proj}/${m.id}`;

// 合集名合法性：禁止路径分隔符与纯空白
function validName(name) {
  const t = (name || '').trim();
  if (!t || t.length > 100) return null;
  if (/[/\\]/.test(t)) return null;
  return t;
}

export function listCollections() {
  const cols = load();
  return Object.keys(cols)
    .map((name) => ({ name, count: cols[name].length }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getCollection(name) {
  const cols = load();
  return (cols[name] || []).map((m) => ({ ...m }));
}

// 创建合集；已存在则幂等返回
export function createCollection(name) {
  const t = validName(name);
  if (!t) throw Object.assign(new Error('合集名非法（空白/过长/含路径分隔符）'), { status: 400 });
  const cols = load();
  if (!cols[t]) {
    cols[t] = [];
    cache = cols;
    persist();
  }
  return { name: t };
}

export function renameCollection(oldName, newName) {
  const cols = load();
  if (!cols[oldName]) throw Object.assign(new Error('合集不存在'), { status: 404 });
  const t = validName(newName);
  if (!t) throw Object.assign(new Error('合集名非法（空白/过长/含路径分隔符）'), { status: 400 });
  if (t !== oldName && cols[t]) {
    throw Object.assign(new Error('目标合集名已存在'), { status: 409 });
  }
  // 同名重命名（trim 变化）允许；改名则整体搬迁成员
  const members = cols[oldName];
  delete cols[oldName];
  cols[t] = members;
  cache = cols;
  persist();
  return { name: t };
}

// 删除合集：仅删索引，成员文件不动
export function deleteCollection(name) {
  const cols = load();
  if (!cols[name]) throw Object.assign(new Error('合集不存在'), { status: 404 });
  delete cols[name];
  cache = cols;
  persist();
  return { ok: true };
}

// 添加成员（幂等）；会话必须真实存在于活跃区
export function addToCollection(name, proj, id, sessionFileExists) {
  const cols = load();
  if (!cols[name]) throw Object.assign(new Error('合集不存在'), { status: 404 });
  if (typeof sessionFileExists === 'function' && !sessionFileExists(proj, id)) {
    throw Object.assign(new Error('session 不存在于活跃区'), { status: 404 });
  }
  const members = cols[name];
  if (!members.some((m) => m.proj === proj && m.id === id)) {
    members.push({ proj, id });
    cache = cols;
    persist();
  }
  return { name, count: members.length };
}

// 移除成员（幂等：不存在也不报错）
export function removeFromCollection(name, proj, id) {
  const cols = load();
  if (!cols[name]) throw Object.assign(new Error('合集不存在'), { status: 404 });
  cols[name] = cols[name].filter((m) => !(m.proj === proj && m.id === id));
  cache = cols;
  persist();
  return { name, count: cols[name].length };
}

// 会话属于哪些合集（供 UI 在添加弹窗里勾选已属状态）
export function collectionsOf(proj, id) {
  const cols = load();
  const out = [];
  for (const [name, members] of Object.entries(cols)) {
    if (members.some((m) => m.proj === proj && m.id === id)) out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b));
}

// 孤儿成员检测：sessionFileExists 返回 false 的成员
export function orphanMembers(name, sessionFileExists) {
  const cols = load();
  const members = cols[name];
  if (!members) throw Object.assign(new Error('合集不存在'), { status: 404 });
  if (typeof sessionFileExists !== 'function') return [];
  return members.filter((m) => !sessionFileExists(m.proj, m.id)).map(memberKey);
}

// 清除孤儿成员
export function purgeOrphans(name, sessionFileExists) {
  const cols = load();
  const members = cols[name];
  if (!members) throw Object.assign(new Error('合集不存在'), { status: 404 });
  if (typeof sessionFileExists !== 'function') return { removed: [] };
  const removed = [];
  cols[name] = members.filter((m) => {
    const alive = sessionFileExists(m.proj, m.id);
    if (!alive) removed.push(memberKey(m));
    return alive;
  });
  cache = cols;
  persist();
  return { removed };
}
