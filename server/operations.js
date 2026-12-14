// session 文件操作：软删除 / 恢复 / 分叉 / 导出
// 每个 session 的关联数据分散在多处（见设计文档 4.1），统一处理

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { CLAUDE_DIR, PROJECTS_DIR, TRASH_DIR, sessionFile } from './store.js';
import { parseConversation, isSystemText } from './parser.js';

// session 关联的所有磁盘路径（相对 ~/.claude），存在才返回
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

// 跨设备安全移动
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

// ---- 软删除 ----
export function trashSession(proj, id) {
  const paths = relatedPaths(proj, id);
  if (!paths.some((p) => p.rel.endsWith('.jsonl'))) {
    throw Object.assign(new Error('session 文件不存在'), { status: 404 });
  }
  for (const p of paths) {
    move(p.abs, path.join(TRASH_DIR, p.rel));
  }
  return { moved: paths.map((p) => p.rel) };
}

// ---- 回收站 ----
export function listTrash() {
  const projDir = path.join(TRASH_DIR, 'projects');
  if (!fs.existsSync(projDir)) return [];
  const out = [];
  for (const proj of fs.readdirSync(projDir)) {
    const p = path.join(projDir, proj);
    if (!fs.statSync(p).isDirectory()) continue;
    for (const f of fs.readdirSync(p)) {
      if (!f.endsWith('.jsonl')) continue;
      const stat = fs.statSync(path.join(p, f));
      out.push({
        proj,
        id: f.slice(0, -6),
        sizeBytes: stat.size,
        deletedAt: stat.mtimeMs,
      });
    }
  }
  out.sort((a, b) => b.deletedAt - a.deletedAt);
  return out;
}

export function restoreSession(proj, id) {
  const trashed = relatedTrashPaths(proj, id);
  if (trashed.length === 0) {
    throw Object.assign(new Error('回收站中不存在该 session'), { status: 404 });
  }
  if (fs.existsSync(sessionFile(proj, id))) {
    throw Object.assign(new Error('原位置已存在同名 session，无法恢复'), { status: 409 });
  }
  for (const p of trashed) {
    move(p.abs, path.join(CLAUDE_DIR, p.rel));
  }
  return { restored: trashed.map((p) => p.rel) };
}

function relatedTrashPaths(proj, id) {
  const candidates = [
    ['projects', proj, `${id}.jsonl`],
    ['projects', proj, id],
    ['file-history', id],
    ['session-env', id],
  ];
  return candidates
    .map((parts) => ({
      rel: path.join(...parts),
      abs: path.join(TRASH_DIR, ...parts),
    }))
    .filter((p) => fs.existsSync(p.abs));
}

export function purgeSession(proj, id) {
  const trashed = relatedTrashPaths(proj, id);
  if (trashed.length === 0) {
    throw Object.assign(new Error('回收站中不存在该 session'), { status: 404 });
  }
  for (const p of trashed) {
    fs.rmSync(p.abs, { recursive: true, force: true });
  }
  return { purged: trashed.map((p) => p.rel) };
}

export function emptyTrash() {
  if (fs.existsSync(TRASH_DIR)) {
    fs.rmSync(TRASH_DIR, { recursive: true, force: true });
  }
  return { ok: true };
}

// ---- 分叉 ----
// 逐行重写 sessionId 为新 UUID，复制附属目录
export async function forkSession(proj, id) {
  const src = sessionFile(proj, id);
  if (!fs.existsSync(src)) {
    throw Object.assign(new Error('session 文件不存在'), { status: 404 });
  }
  const newId = crypto.randomUUID();
  const dst = sessionFile(proj, newId);

  const out = fs.createWriteStream(dst, 'utf8');
  const rl = readline.createInterface({
    input: fs.createReadStream(src, 'utf8'),
    crlfDelay: Infinity,
  });
  try {
    for await (const line of rl) {
      if (!line.trim()) continue;
      let rewritten = line;
      try {
        const rec = JSON.parse(line);
        rewriteSessionId(rec, id, newId);
        rewritten = JSON.stringify(rec);
      } catch {
        // 畸形行原样保留
      }
      out.write(rewritten + '\n');
    }
  } finally {
    await new Promise((resolve) => out.end(resolve));
  }

  // 附属目录直接复制（内部如有引用旧 id 的文件名，保持目录名为新 id 即可被关联）
  const dirPairs = [
    [path.join(PROJECTS_DIR, proj, id), path.join(PROJECTS_DIR, proj, newId)],
    [path.join(CLAUDE_DIR, 'file-history', id), path.join(CLAUDE_DIR, 'file-history', newId)],
    [path.join(CLAUDE_DIR, 'session-env', id), path.join(CLAUDE_DIR, 'session-env', newId)],
  ];
  for (const [s, d] of dirPairs) {
    if (fs.existsSync(s)) fs.cpSync(s, d, { recursive: true });
  }

  return { newId };
}

// 递归重写对象中所有值为旧 id 的 sessionId 字段；
// 同时处理顶层 sessionId 以及嵌套结构（如 snapshot 内）
function rewriteSessionId(obj, oldId, newId) {
  if (!obj || typeof obj !== 'object') return;
  for (const key of Object.keys(obj)) {
    const v = obj[key];
    if (typeof v === 'string' && v === oldId && /sessionid/i.test(key)) {
      obj[key] = newId;
    } else if (v && typeof v === 'object') {
      rewriteSessionId(v, oldId, newId);
    }
  }
}

// ---- 导出 Markdown ----

// 把单条消息的 blocks 渲染成 markdown 片段（全量/多选导出共用）
function renderMessageBody(msg) {
  let body = '';
  for (const b of msg.blocks) {
    if (b.type === 'text' || b.type === 'system') {
      body += b.text + '\n\n';
    } else if (b.type === 'thinking') {
      body += `<details><summary>💭 Thinking</summary>\n\n${quote(b.text)}\n\n</details>\n\n`;
    } else if (b.type === 'tool_use') {
      const input = JSON.stringify(b.input, null, 2);
      const result = b.result ? truncate(b.result, 3000) : '(无结果)';
      body += `<details><summary>🔧 ${b.name}${b.isError ? ' ❌' : ''}</summary>\n\n`;
      body += '```json\n' + truncate(input, 2000) + '\n```\n\n';
      body += '结果：\n\n```\n' + result + '\n```\n\n</details>\n\n';
    }
  }
  return body;
}

// 全量导出：过滤系统噪音 / sidechain / meta
// file 可选：归档会话导出时由调用方传入归档路径（sessionFileAny fallback）
export async function exportMarkdown(proj, id, file) {
  file = file || sessionFile(proj, id);
  if (!fs.existsSync(file)) {
    throw Object.assign(new Error('session 文件不存在'), { status: 404 });
  }
  const { title, messages } = await parseConversation(file);
  const lines = [`# ${title || id}`, '', `> Session: \`${id}\``, ''];

  for (const msg of messages) {
    if (msg.role === 'system' || msg.sidechain || msg.meta) continue;
    // 跳过命令调用 / caveat 等系统性用户消息
    if (msg.role === 'user' && msg.blocks.every((b) => b.type !== 'text' || isSystemText(b.text))) {
      continue;
    }
    const heading = msg.role === 'user' ? '## 🧑 User' : '## 🤖 Assistant';
    const ts = msg.timestamp ? ` · ${msg.timestamp}` : '';
    const body = renderMessageBody(msg);
    if (!body.trim()) continue;
    lines.push(`${heading}${ts}`, '', body.trimEnd(), '', '---', '');
  }
  return { title: title || id, markdown: lines.join('\n') };
}

// 多选导出：只导出指定原始索引的消息，不二次过滤（尊重用户勾选）
// indices 为 parseConversation 返回的 messages 数组下标，越界自动跳过
// file 可选：归档会话导出时由调用方传入归档路径
export async function exportSelectedMarkdown(proj, id, indices, file) {
  file = file || sessionFile(proj, id);
  if (!fs.existsSync(file)) {
    throw Object.assign(new Error('session 文件不存在'), { status: 404 });
  }
  const { title, messages } = await parseConversation(file);
  // 按对话顺序输出，与前端勾选顺序无关；越界索引跳过
  const valid = indices
    .filter((i) => Number.isInteger(i) && i >= 0 && i < messages.length)
    .sort((a, b) => a - b);
  const lines = [`# ${title || id}`, '', `> Session: \`${id}\` · 已选 ${valid.length} 条`, ''];

  for (const i of valid) {
    const msg = messages[i];
    const label = msg.role === 'user' ? '🧑 User' : msg.role === 'assistant' ? '🤖 Assistant' : msg.role;
    let heading = `## ${label}`;
    if (msg.sidechain) heading += ' (子代理)';
    const ts = msg.timestamp ? ` · ${msg.timestamp}` : '';
    const body = renderMessageBody(msg);
    if (!body.trim()) continue;
    lines.push(`${heading}${ts}`, '', body.trimEnd(), '', '---', '');
  }
  return { title: title || id, markdown: lines.join('\n') };
}

function quote(text) {
  return text
    .split('\n')
    .map((l) => '> ' + l)
    .join('\n');
}

function truncate(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, max) + `\n... (截断，共 ${text.length} 字符)`;
}
