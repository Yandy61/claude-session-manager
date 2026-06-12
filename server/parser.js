// jsonl 会话文件解析器
// 对未知 type / 畸形行容错：跳过不崩溃

import fs from 'node:fs';
import readline from 'node:readline';

// 逐行解析 jsonl，返回原始记录数组（畸形行跳过并计数）
export async function readRecords(filePath) {
  const records = [];
  let badLines = 0;
  const rl = readline.createInterface({
    input: fs.createReadStream(filePath, 'utf8'),
    crlfDelay: Infinity,
  });
  for await (const line of rl) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      badLines++;
    }
  }
  return { records, badLines };
}

// 从 content（string 或 block 数组）提取纯文本
export function extractText(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n');
}

// 判断一条 user 记录是否是「真实用户输入」（而非 tool_result 回传 / meta 消息）
export function isRealUserMessage(rec) {
  if (rec.type !== 'user' || !rec.message) return false;
  if (rec.isMeta) return false;
  const c = rec.message.content;
  if (typeof c === 'string') return !isSystemText(c);
  if (Array.isArray(c)) {
    const hasToolResult = c.some((b) => b && b.type === 'tool_result');
    if (hasToolResult) return false;
    return c.some((b) => b && b.type === 'text' && b.text && !isSystemText(b.text));
  }
  return false;
}

// 命令调用、caveat 等系统性文本不算用户消息
export function isSystemText(text) {
  const t = text.trimStart();
  return (
    t.startsWith('<local-command-caveat>') ||
    t.startsWith('<command-name>') ||
    t.startsWith('<local-command-stdout>') ||
    t.startsWith('<system-reminder>') ||
    t.startsWith('Caveat: ')
  );
}

// 解析 session 摘要（供索引用）：标题、首条用户消息、消息数、起止时间
export async function parseSummary(filePath) {
  const { records } = await readRecords(filePath);
  let aiTitle = null;
  let firstUserMessage = null;
  let messageCount = 0;
  let created = null;
  let lastActive = null;

  for (const rec of records) {
    if (rec.timestamp) {
      if (!created) created = rec.timestamp;
      lastActive = rec.timestamp;
    }
    if (rec.type === 'ai-title' && rec.aiTitle) aiTitle = rec.aiTitle;
    if (rec.type === 'user' || rec.type === 'assistant') {
      if (rec.isSidechain) continue;
      messageCount++;
      if (!firstUserMessage && isRealUserMessage(rec)) {
        const text = extractText(rec.message.content).trim();
        if (text) firstUserMessage = text.slice(0, 200);
      }
    }
  }

  return {
    title: aiTitle || firstUserMessage || '(无标题)',
    firstUserMessage: firstUserMessage || '',
    messageCount,
    created,
    lastActive,
  };
}

// 解析完整对话（供聊天视图用）：结构化消息数组
// 每条消息: { role, timestamp, blocks: [{type, ...}], sidechain }
// block 类型: text | thinking | tool_use | tool_result | system | unknown
export async function parseConversation(filePath) {
  const { records, badLines } = await readRecords(filePath);
  const messages = [];
  // tool_use_id -> tool_use block 引用，便于把 tool_result 挂回去
  const toolUseIndex = new Map();
  let title = null;

  for (const rec of records) {
    if (rec.type === 'ai-title' && rec.aiTitle) title = rec.aiTitle;

    if (rec.type === 'system' && rec.content) {
      messages.push({
        role: 'system',
        timestamp: rec.timestamp || null,
        blocks: [{ type: 'system', text: String(rec.content).slice(0, 5000) }],
        sidechain: !!rec.isSidechain,
      });
      continue;
    }

    if ((rec.type !== 'user' && rec.type !== 'assistant') || !rec.message) continue;

    const content = rec.message.content;
    const blocks = [];

    if (typeof content === 'string') {
      blocks.push({ type: 'text', text: content });
    } else if (Array.isArray(content)) {
      for (const b of content) {
        if (!b || typeof b !== 'object') continue;
        switch (b.type) {
          case 'text':
            blocks.push({ type: 'text', text: b.text || '' });
            break;
          case 'thinking':
            blocks.push({ type: 'thinking', text: b.thinking || '' });
            break;
          case 'tool_use': {
            const block = {
              type: 'tool_use',
              id: b.id,
              name: b.name || '(unknown tool)',
              input: b.input ?? {},
              result: null,
              isError: false,
            };
            if (b.id) toolUseIndex.set(b.id, block);
            blocks.push(block);
            break;
          }
          case 'tool_result': {
            const text = toolResultText(b.content);
            const owner = b.tool_use_id && toolUseIndex.get(b.tool_use_id);
            if (owner) {
              owner.result = text;
              owner.isError = !!b.is_error;
            } else {
              blocks.push({ type: 'tool_result', text, isError: !!b.is_error });
            }
            break;
          }
          case 'image':
            blocks.push({ type: 'text', text: '[图片]' });
            break;
          default:
            blocks.push({ type: 'unknown', blockType: b.type || '?' });
        }
      }
    }

    if (blocks.length === 0) continue;

    // user 记录里只剩 tool_result（已挂回 tool_use）时整条丢弃
    const meaningful = blocks.some(
      (b) => b.type !== 'unknown' || rec.type === 'assistant'
    );
    if (!meaningful) continue;

    messages.push({
      role: rec.type,
      timestamp: rec.timestamp || null,
      blocks,
      sidechain: !!rec.isSidechain,
      meta: !!rec.isMeta,
      model: rec.message.model || null,
    });
  }

  return { title, messages, badLines };
}

function toolResultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => {
        if (typeof b === 'string') return b;
        if (b && b.type === 'text') return b.text || '';
        if (b && b.type === 'image') return '[图片]';
        return '';
      })
      .join('\n');
  }
  return '';
}
