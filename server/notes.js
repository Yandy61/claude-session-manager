// session 备注：独立文件存储，不侵入 Claude Code 原始数据
// 存储于 ~/.claude/session-notes.json: { "<proj>/<id>": "备注文本" }

import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_DIR } from './store.js';

const NOTES_FILE = path.join(CLAUDE_DIR, 'session-notes.json');

let cache = null;
let cacheStat = null; // {mtimeMs, size} 外部修改感知

function load() {
  // 外部修改感知：文件被手工/其他进程改动时重新加载
  try {
    const st = fs.statSync(NOTES_FILE);
    if (cache && (st.mtimeMs !== cacheStat?.mtimeMs || st.size !== cacheStat?.size)) cache = null;
    cacheStat = { mtimeMs: st.mtimeMs, size: st.size };
  } catch {
    if (cache) {
      cache = null;
      cacheStat = null;
    }
  }
  if (cache) return cache;
  try {
    cache = JSON.parse(fs.readFileSync(NOTES_FILE, 'utf8'));
    if (!cache || typeof cache !== 'object') cache = {};
  } catch {
    cache = {};
  }
  return cache;
}

function persist() {
  const tmp = NOTES_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cache, null, 2), 'utf8');
  fs.renameSync(tmp, NOTES_FILE);
  const st = fs.statSync(NOTES_FILE);
  cacheStat = { mtimeMs: st.mtimeMs, size: st.size };
}

const key = (proj, id) => `${proj}/${id}`;

export function getNote(proj, id) {
  return load()[key(proj, id)] || '';
}

export function getAllNotes() {
  return { ...load() };
}

// 备注为空串时删除该条，保持文件干净
export function setNote(proj, id, note) {
  const notes = load();
  const k = key(proj, id);
  const trimmed = (note || '').trim();
  if (trimmed) notes[k] = trimmed;
  else delete notes[k];
  cache = notes;
  persist();
  return trimmed;
}

// 分叉时可选复制备注（默认不跟随，由调用方决定）
export function copyNote(proj, fromId, toId) {
  const note = getNote(proj, fromId);
  if (note) setNote(proj, toId, note);
}
