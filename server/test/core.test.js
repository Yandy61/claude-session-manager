// 后端核心逻辑单测：解析器 / fork / 软删除（在临时目录 fixture 上）
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// 用临时目录隔离，避免动真实 ~/.claude
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-test-'));
process.env.CLAUDE_DIR = tmpRoot;

const { parseSummary, parseConversation, readRecords } = await import('../parser.js');
const { forkSession, trashSession, restoreSession, listTrash, exportSelectedMarkdown } =
  await import('../operations.js');
const { PROJECTS_DIR } = await import('../store.js');

const PROJ = '-tmp-testproj';
const SID = '11111111-2222-3333-4444-555555555555';

function writeFixture() {
  const dir = path.join(PROJECTS_DIR, PROJ);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    { type: 'mode', mode: 'normal', sessionId: SID },
    {
      type: 'user',
      sessionId: SID,
      timestamp: '2026-06-01T10:00:00.000Z',
      message: { role: 'user', content: '帮我写个脚本' },
    },
    {
      type: 'assistant',
      sessionId: SID,
      timestamp: '2026-06-01T10:00:05.000Z',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: '用户想要脚本' },
          { type: 'text', text: '好的，这是脚本' },
          { type: 'tool_use', id: 'tu_1', name: 'Bash', input: { command: 'ls' } },
        ],
      },
    },
    {
      type: 'user',
      sessionId: SID,
      timestamp: '2026-06-01T10:00:08.000Z',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'tu_1', content: 'a.txt b.txt' }],
      },
    },
    { type: 'ai-title', aiTitle: '写脚本会话', sessionId: SID },
  ];
  const file = path.join(dir, `${SID}.jsonl`);
  fs.writeFileSync(
    file,
    lines.map((l) => JSON.stringify(l)).join('\n') + '\nNOT_JSON_LINE\n'
  );
  // 附属目录
  fs.mkdirSync(path.join(dir, SID, 'tool-results'), { recursive: true });
  fs.writeFileSync(path.join(dir, SID, 'tool-results', 'r1.txt'), 'result');
  return file;
}

test('readRecords 容错畸形行', async () => {
  const file = writeFixture();
  const { records, badLines } = await readRecords(file);
  assert.equal(records.length, 5);
  assert.equal(badLines, 1);
});

test('parseSummary 提取标题与消息数', async () => {
  const file = writeFixture();
  const s = await parseSummary(file);
  assert.equal(s.title, '写脚本会话');
  assert.equal(s.firstUserMessage, '帮我写个脚本');
  assert.equal(s.messageCount, 3); // user + assistant + tool_result user
  assert.equal(s.created, '2026-06-01T10:00:00.000Z');
});

test('parseConversation: tool_result 挂回 tool_use，thinking 独立成块', async () => {
  const file = writeFixture();
  const { title, messages } = await parseConversation(file);
  assert.equal(title, '写脚本会话');
  // tool_result-only 的 user 记录应被吸收，不单独成消息
  const roles = messages.map((m) => m.role);
  assert.deepEqual(roles, ['user', 'assistant']);
  const blocks = messages[1].blocks;
  assert.equal(blocks[0].type, 'thinking');
  assert.equal(blocks[1].type, 'text');
  assert.equal(blocks[2].type, 'tool_use');
  assert.equal(blocks[2].result, 'a.txt b.txt');
});

test('forkSession 重写 sessionId 并复制附属目录', async () => {
  writeFixture();
  const { newId } = await forkSession(PROJ, SID);
  assert.notEqual(newId, SID);
  const newFile = path.join(PROJECTS_DIR, PROJ, `${newId}.jsonl`);
  assert.ok(fs.existsSync(newFile));
  const content = fs.readFileSync(newFile, 'utf8');
  assert.ok(!content.includes(SID), '新文件不应再包含旧 sessionId');
  assert.ok(content.includes(newId));
  assert.ok(content.includes('NOT_JSON_LINE'), '畸形行原样保留');
  assert.ok(
    fs.existsSync(path.join(PROJECTS_DIR, PROJ, newId, 'tool-results', 'r1.txt')),
    '附属目录被复制'
  );
});

test('软删除进回收站并可恢复', async () => {
  writeFixture();
  trashSession(PROJ, SID);
  assert.ok(!fs.existsSync(path.join(PROJECTS_DIR, PROJ, `${SID}.jsonl`)));
  const trash = listTrash();
  assert.ok(trash.some((t) => t.id === SID && t.proj === PROJ));
  restoreSession(PROJ, SID);
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ, `${SID}.jsonl`)));
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ, SID, 'tool-results', 'r1.txt')));
});

test('备注：设置/读取/清空', async () => {
  const { setNote, getNote, getAllNotes } = await import('../notes.js');
  assert.equal(getNote(PROJ, SID), '');
  setNote(PROJ, SID, '  这是重要会话  ');
  assert.equal(getNote(PROJ, SID), '这是重要会话'); // 自动 trim
  assert.ok(getAllNotes()[`${PROJ}/${SID}`]);
  setNote(PROJ, SID, '   '); // 空白视为清空
  assert.equal(getNote(PROJ, SID), '');
  assert.equal(getAllNotes()[`${PROJ}/${SID}`], undefined);
});

test('exportSelectedMarkdown 按原始索引导出，越界跳过', async () => {
  writeFixture();
  // fixture 解析后 messages: [0]=user「帮我写个脚本」, [1]=assistant(thinking+text+tool_use)
  const r = await exportSelectedMarkdown(PROJ, SID, [0, 1]);
  assert.ok(r.markdown.includes('已选 2 条'));
  assert.ok(r.markdown.includes('🧑 User'));
  assert.ok(r.markdown.includes('🤖 Assistant'));
  assert.ok(r.markdown.includes('帮我写个脚本'));

  // 只选 assistant
  const r2 = await exportSelectedMarkdown(PROJ, SID, [1]);
  assert.ok(r2.markdown.includes('已选 1 条'));
  assert.ok(r2.markdown.includes('🤖 Assistant'));
  assert.ok(!r2.markdown.includes('帮我写个脚本'));

  // 越界索引自动跳过
  const r3 = await exportSelectedMarkdown(PROJ, SID, [0, 999]);
  assert.ok(r3.markdown.includes('已选 1 条'));

  // 空选择不报错
  const r4 = await exportSelectedMarkdown(PROJ, SID, []);
  assert.ok(r4.markdown.includes('已选 0 条'));

  // 乱序索引仍按对话顺序输出（user 在 assistant 之前）
  const r5 = await exportSelectedMarkdown(PROJ, SID, [1, 0]);
  const userPos = r5.markdown.indexOf('🧑 User');
  const assistantPos = r5.markdown.indexOf('🤖 Assistant');
  assert.ok(userPos > -1 && assistantPos > -1 && userPos < assistantPos, '应按对话顺序输出');
});
