// session 归档：移动到 ~/.claude/projects-archive/（保留相对结构），可恢复
// 归档 = 第三态（ADR-0003）：主列表消失、claude --resume 不可见，但归档页可查看可恢复
// 与回收站互不隶属：归档 ≠ 删除

import fs from 'node:fs';
import path from 'node:path';
import { CLAUDE_DIR, PROJECTS_DIR, sessionFile } from './store.js';

export const ARCHIVE_DIR = path.join(CLAUDE_DIR, 'projects-archive');

// session 关联的所有磁盘路径（相对 ~/.claude）——与 operations.js 的 relatedPaths 相同候选集
function relatedPaths(proj, id) {
  const candidates = [
    ['projects', proj, `${id}.jsonl`],
    ['projects', proj, id],
    ['file-history', id],
    ['session-env', id],
  ];
  return candidates
    .map((parts) => ({
      rel: path.join(...parts),
      abs: path.join(CLAUDE_DIR, ...parts),
    }))
    .filter((p) => fs.existsSync(p.abs));
}

// 归档侧的对应路径（相对 ARCHIVE_DIR 布局与 ~/.claude 一致）
function relatedArchivePaths(proj, id) {
  const candidates = [
    ['projects', proj, `${id}.jsonl`],
    ['projects', proj, id],
    ['file-history', id],
    ['session-env', id],
  ];
  return candidates
    .map((parts) => ({
      rel: path.join(...parts),
      abs: path.join(ARCHIVE_DIR, ...parts),
    }))
    .filter((p) => fs.existsSync(p.abs));
}

// 跨设备安全移动（与 operations.js move 相同语义）
function move(src, dst) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  try {
    fs.renameSync(src, dst);
  } catch (err) {
    if (err.code === 'EXDEV') {
      fs.cpSync(src, dst, { recursive: true });
      fs.rmSync(src, { recursive: true, force: true });
    } else {
      throw err;
    }
  }
}

// ---- 归档 ----
export function archiveSession(proj, id) {
  const paths = relatedPaths(proj, id);
  if (!paths.some((p) => p.rel.endsWith('.jsonl'))) {
    throw Object.assign(new Error('session 文件不存在'), { status: 404 });
  }
  // 幂等保护：归档区已有同名主文件时拒绝（不覆盖）
  if (fs.existsSync(path.join(ARCHIVE_DIR, 'projects', proj, `${id}.jsonl`))) {
    throw Object.assign(new Error('归档区已存在同名 session'), { status: 409 });
  }
  for (const p of paths) {
    move(p.abs, path.join(ARCHIVE_DIR, p.rel));
  }
  return { moved: paths.map((p) => p.rel) };
}

// ---- 归档列表 ----
// 附带摘要（标题/首条用户消息/消息数/时间）——归档区体量小，直接全量解析
export async function listArchive() {
  const projDir = path.join(ARCHIVE_DIR, 'projects');
  if (!fs.existsSync(projDir)) return [];
  const { parseSummary } = await import('./parser.js');
  const out = [];
  for (const proj of fs.readdirSync(projDir)) {
    const p = path.join(projDir, proj);
    if (!fs.statSync(p).isDirectory()) continue;
    for (const f of fs.readdirSync(p)) {
      if (!f.endsWith('.jsonl')) continue;
      const file = path.join(p, f);
      const stat = fs.statSync(file);
      let summary = {};
      try {
        summary = await parseSummary(file);
      } catch {
        // 解析失败不阻塞列表
      }
      out.push({
        proj,
        id: f.slice(0, -6),
        sizeBytes: stat.size,
        archivedAt: stat.mtimeMs,
        title: summary.title || '(无标题)',
        firstUserMessage: summary.firstUserMessage || '',
        messageCount: summary.messageCount ?? 0,
        created: summary.created || null,
        lastActive: summary.lastActive || null,
      });
    }
  }
  out.sort((a, b) => b.archivedAt - a.archivedAt);
  return out;
}

// ---- 恢复 ----
export function restoreArchived(proj, id) {
  const archived = relatedArchivePaths(proj, id);
  if (archived.length === 0) {
    throw Object.assign(new Error('归档区中不存在该 session'), { status: 404 });
  }
  if (fs.existsSync(sessionFile(proj, id))) {
    throw Object.assign(new Error('原位置已存在同名 session，无法恢复'), { status: 409 });
  }
  for (const p of archived) {
    move(p.abs, path.join(CLAUDE_DIR, p.rel));
  }
  return { restored: archived.map((p) => p.rel) };
}

// ---- 彻底删除 ----
export function purgeArchived(proj, id) {
  const archived = relatedArchivePaths(proj, id);
  if (archived.length === 0) {
    throw Object.assign(new Error('归档区中不存在该 session'), { status: 404 });
  }
  for (const p of archived) {
    fs.rmSync(p.abs, { recursive: true, force: true });
  }
  return { purged: archived.map((p) => p.rel) };
}

// ---- 会话文件定位（含归档 fallback）----
// 读取/导出等只读操作用：主路径优先，归档路径兜底
export function sessionFileAny(proj, id) {
  const main = sessionFile(proj, id);
  if (fs.existsSync(main)) return { file: main, archived: false };
  const archivedFile = path.join(ARCHIVE_DIR, 'projects', proj, `${id}.jsonl`);
  if (fs.existsSync(archivedFile)) return { file: archivedFile, archived: true };
  return null;
}

// PROJECTS_DIR 仅供测试断言使用（归档写入 ARCHIVE_DIR）
export { PROJECTS_DIR };
