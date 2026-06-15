// 全文搜索：跨所有 session 线性扫描用户/助手文字消息

import { listProjects, sessionFile } from './store.js';
import { readRecords, extractText, isRealUserMessage } from './parser.js';
import { getNote } from './notes.js';

const MAX_RESULTS = 100;
const SNIPPET_LEN = 120;

export async function search(query) {
  const q = query.toLowerCase();
  const results = [];

  for (const proj of listProjects()) {
    for (const sess of proj.sessions) {
      const matches = await searchSession(proj.dirName, sess.id, q);
      // 备注命中：作为一条特殊 match 置顶
      const note = getNote(proj.dirName, sess.id);
      if (note && note.toLowerCase().includes(q)) {
        matches.unshift({ role: 'note', index: 0, snippet: `📝 ${note}` });
      }
      if (matches.length > 0) {
        results.push({
          proj: proj.dirName,
          displayPath: proj.displayPath,
          sessionId: sess.id,
          title: sess.title,
          note,
          lastActive: sess.lastActive,
          matches,
        });
        if (results.length >= MAX_RESULTS) return results;
      }
    }
  }
  return results;
}

async function searchSession(proj, id, q) {
  let records;
  try {
    ({ records } = await readRecords(sessionFile(proj, id)));
  } catch {
    return [];
  }
  const matches = [];
  let msgIndex = -1;

  for (const rec of records) {
    if (rec.type !== 'user' && rec.type !== 'assistant') continue;
    if (!rec.message) continue;
    msgIndex++;
    if (rec.isSidechain) continue;
    // user 消息只搜真实输入，避免 tool_result 噪音；assistant 搜文字部分
    if (rec.type === 'user' && !isRealUserMessage(rec)) continue;

    const text = extractText(rec.message.content);
    if (!text) continue;
    const pos = text.toLowerCase().indexOf(q);
    if (pos === -1) continue;

    const start = Math.max(0, pos - 40);
    matches.push({
      role: rec.type,
      index: msgIndex,
      snippet:
        (start > 0 ? '…' : '') +
        text.slice(start, start + SNIPPET_LEN) +
        (start + SNIPPET_LEN < text.length ? '…' : ''),
    });
    if (matches.length >= 5) break;
  }
  return matches;
}
