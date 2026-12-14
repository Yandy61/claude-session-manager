// 归档 / 筛选视图 / 合集 单测（在临时目录 fixture 上）
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// 独立临时目录，避免与其他测试文件互相干扰
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'csm-feature-test-'));
process.env.CLAUDE_DIR = tmpRoot;

const { PROJECTS_DIR, scanAll } = await import('../store.js');
const {
  archiveSession,
  listArchive,
  restoreArchived,
  purgeArchived,
  sessionFileAny,
  ARCHIVE_DIR,
} = await import('../archive.js');
const { listView, listViews } = await import('../views.js');
const {
  createCollection,
  deleteCollection,
  renameCollection,
  addToCollection,
  removeFromCollection,
  getCollection,
  listCollections,
  collectionsOf,
  orphanMembers,
  purgeOrphans,
} = await import('../collections.js');
const { setNote } = await import('../notes.js');
const { parseConversation } = await import('../parser.js');

const PROJ_A = '-tmp-proj-alpha';
const PROJ_B = '-tmp-proj-beta';
const SID = '11111111-2222-3333-4444-555555555555';
const SID2 = 'aaaa1111-2222-3333-4444-555555555555';
const SID3 = 'bbbb1111-2222-3333-4444-555555555555';

function writeSession(proj, sid, firstMsg = '默认首条消息') {
  const dir = path.join(PROJECTS_DIR, proj);
  fs.mkdirSync(dir, { recursive: true });
  const lines = [
    { type: 'mode', mode: 'normal', sessionId: sid },
    {
      type: 'user',
      sessionId: sid,
      timestamp: '2026-06-01T10:00:00.000Z',
      message: { role: 'user', content: firstMsg },
    },
    {
      type: 'assistant',
      sessionId: sid,
      timestamp: '2026-06-01T10:00:05.000Z',
      message: { role: 'assistant', content: '好的' },
    },
  ];
  const file = path.join(dir, `${sid}.jsonl`);
  fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  // 附属目录
  fs.mkdirSync(path.join(dir, sid, 'tool-results'), { recursive: true });
  fs.writeFileSync(path.join(dir, sid, 'tool-results', 'r1.txt'), 'result');
  return file;
}

// ---- 归档 ----

test('归档：主路径消失 + 归档路径存在 + 附属目录一并移动', () => {
  writeSession(PROJ_A, SID);
  const result = archiveSession(PROJ_A, SID);
  assert.ok(result.moved.some((p) => p.endsWith(`${SID}.jsonl`)));
  assert.ok(!fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, `${SID}.jsonl`)), '主路径应消失');
  assert.ok(
    fs.existsSync(path.join(ARCHIVE_DIR, 'projects', PROJ_A, `${SID}.jsonl`)),
    '归档路径应存在'
  );
  assert.ok(
    fs.existsSync(path.join(ARCHIVE_DIR, 'projects', PROJ_A, SID, 'tool-results', 'r1.txt')),
    '附属目录应一并移动'
  );
  assert.ok(!fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, SID, 'tool-results')));
});

test('归档：claude --resume 视角不可见（projects/ 无此文件即不可 resume）', () => {
  // resume 按 projects/<proj>/ 扫描；归档后主路径无文件即语义达成
  assert.ok(!fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, `${SID}.jsonl`)));
});

test('归档列表：包含归档条目，archivedAt 存在 + 摘要字段', async () => {
  const list = await listArchive();
  const it = list.find((x) => x.proj === PROJ_A && x.id === SID);
  assert.ok(it, '归档列表应含刚归档的会话');
  assert.ok(typeof it.archivedAt === 'number');
  assert.ok(it.title, '摘要 title 应存在');
  assert.equal(typeof it.messageCount, 'number', '摘要 messageCount 应存在');
});

test('归档会话可打开查看：sessionFileAny fallback + parseConversation', async () => {
  const loc = sessionFileAny(PROJ_A, SID);
  assert.ok(loc, '应通过归档路径定位到');
  assert.equal(loc.archived, true);
  const conv = await parseConversation(loc.file);
  assert.equal(conv.messages.length, 2);
});

test('归档：活跃区不存在时 404；归档区同名冲突 409', () => {
  assert.throws(() => archiveSession(PROJ_A, '99999999-2222-3333-4444-555555555555'), /404|不存在/);
  // 已归档再归档（若活跃区有同名）→ 冲突
  writeSession(PROJ_A, SID); // 重新放回活跃区
  assert.throws(() => archiveSession(PROJ_A, SID), /归档区已存在/, '归档区已有同名应 409');
  // 清掉活跃区副本，保持归档区状态
  fs.rmSync(path.join(PROJECTS_DIR, PROJ_A, `${SID}.jsonl`), { force: true });
  fs.rmSync(path.join(PROJECTS_DIR, PROJ_A, SID), { recursive: true, force: true });
});

test('归档恢复：回原位 + 附属目录回来 + 恢复后归档列表不含', async () => {
  restoreArchived(PROJ_A, SID);
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, `${SID}.jsonl`)));
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, SID, 'tool-results', 'r1.txt')));
  assert.ok(!(await listArchive()).some((x) => x.proj === PROJ_A && x.id === SID));
  // 恢复后该会话在归档区应无残留（proj 目录可能因其他测试数据仍存在，检查该会话文件）
  assert.ok(
    !fs.existsSync(path.join(ARCHIVE_DIR, 'projects', PROJ_A, `${SID}.jsonl`)),
    '归档区该会话 jsonl 应无残留'
  );
});

test('归档恢复：原位同名冲突 409；归档区不存在 404', () => {
  writeSession(PROJ_A, SID2);
  archiveSession(PROJ_A, SID2);
  writeSession(PROJ_A, SID2); // 活跃区放回同名
  assert.throws(() => restoreArchived(PROJ_A, SID2), /409|已存在/);
  assert.throws(
    () => restoreArchived(PROJ_A, '99999999-2222-3333-4444-555555555555'),
    /404|不存在/
  );
  // 清理：把活跃区副本挪走，再从归档区彻底删除
  fs.rmSync(path.join(PROJECTS_DIR, PROJ_A, `${SID2}.jsonl`), { force: true });
  fs.rmSync(path.join(PROJECTS_DIR, PROJ_A, SID2), { recursive: true, force: true });
  purgeArchived(PROJ_A, SID2);
  assert.ok(!fs.existsSync(path.join(ARCHIVE_DIR, 'projects', PROJ_A, `${SID2}.jsonl`)));
});

test('归档彻底删除：归档区文件移除', () => {
  writeSession(PROJ_A, SID3);
  archiveSession(PROJ_A, SID3);
  purgeArchived(PROJ_A, SID3);
  assert.ok(!fs.existsSync(path.join(ARCHIVE_DIR, 'projects', PROJ_A, `${SID3}.jsonl`)));
  assert.throws(() => purgeArchived(PROJ_A, SID3), /404|不存在/);
});

// ---- 筛选视图 ----

test('视图注册表：starred 存在且框架可枚举', () => {
  const views = listViews();
  assert.ok(views.some((v) => v.id === 'starred' && v.label === '有备注'));
});

test('有备注视图：只含 note 非空条目 + 跨项目聚合 + displayPath', async () => {
  // PROJ_A/SID 无备注；给 PROJ_A/SID2 与 PROJ_B/SID3 加备注
  writeSession(PROJ_A, SID2, 'alpha 备注 会话');
  writeSession(PROJ_B, SID3, 'beta 备注 会话');
  await scanAll(); // 视图基于内存索引，需先扫描
  setNote(PROJ_A, SID2, '重要1');
  setNote(PROJ_B, SID3, '重要2');

  const items = listView('starred');
  assert.equal(items.length, 2);
  const projSet = new Set(items.map((i) => i.proj));
  assert.ok(projSet.has(PROJ_A) && projSet.has(PROJ_B), '应跨项目聚合');
  for (const it of items) {
    assert.ok(it.note, '每条都有备注');
    assert.ok(it.displayPath, '每条带所属项目显示路径');
    assert.ok(it.id && it.title, '条目字段完整');
  }
});

test('有备注视图：备注清空后条目消失', () => {
  setNote(PROJ_A, SID2, '');
  const items = listView('starred');
  assert.equal(items.length, 1);
  assert.equal(items[0].proj, PROJ_B);
  // 还原备注供合集测试使用
  setNote(PROJ_A, SID2, '重要1');
});

test('视图：不存在的 viewId 404', () => {
  assert.throws(() => listView('nope'), /404|不存在/);
});

// ---- 合集 ----

test('合集：创建/幂等/非法名', () => {
  createCollection('kernel 相关');
  createCollection('kernel 相关'); // 幂等
  assert.equal(listCollections().filter((c) => c.name === 'kernel 相关').length, 1);
  assert.throws(() => createCollection(''), /400|非法/);
  assert.throws(() => createCollection('a/b'), /400|非法/);
  assert.throws(() => createCollection('  '), /400|非法/);
});

test('合集：添加成员 + 重复添加幂等 + 会话必须存在于活跃区', () => {
  // SID2 (PROJ_A) 与 SID3 (PROJ_B) 都在活跃区
  addToCollection('kernel 相关', PROJ_A, SID2, (p, id) => fs.existsSync(sessionFileAny(p, id)?.file || ''));
  addToCollection('kernel 相关', PROJ_A, SID2, (p, id) => fs.existsSync(sessionFileAny(p, id)?.file || '')); // 重复
  addToCollection('kernel 相关', PROJ_B, SID3, (p, id) => fs.existsSync(sessionFileAny(p, id)?.file || ''));
  const members = getCollection('kernel 相关');
  assert.equal(members.length, 2, '重复添加应幂等');
  assert.ok(members.some((m) => m.proj === PROJ_A && m.id === SID2));

  // 跨项目：成员 proj 应包含两个不同项目
  const projSet = new Set(members.map((m) => m.proj));
  assert.equal(projSet.size, 2);

  // 不存在的会话 → 404
  assert.throws(
    () =>
      addToCollection('kernel 相关', PROJ_A, '99999999-2222-3333-4444-555555555555', () => false),
    /404|不存在/
  );
  // 不存在的合集 → 404
  assert.throws(() => addToCollection('没有的合集', PROJ_A, SID2, () => true), /404|不存在/);
});

test('合集：collectionsOf 查会话归属', () => {
  assert.deepEqual(collectionsOf(PROJ_A, SID2), ['kernel 相关']);
  assert.deepEqual(collectionsOf(PROJ_B, SID), []);
});

test('合集：重命名（成员保留）+ 目标名冲突 409', () => {
  createCollection('目标合集');
  addToCollection('目标合集', PROJ_B, SID3, () => true);
  assert.throws(() => renameCollection('kernel 相关', '目标合集'), /409|已存在/);
  renameCollection('kernel 相关', 'k8 相关');
  assert.ok(!listCollections().some((c) => c.name === 'kernel 相关'));
  const members = getCollection('k8 相关');
  assert.equal(members.length, 2, '重命名后成员保留');
  // 改回去
  renameCollection('k8 相关', 'kernel 相关');
  deleteCollection('目标合集');
});

test('合集：移除成员 + 删除合集不动源文件', () => {
  removeFromCollection('kernel 相关', PROJ_B, SID3);
  assert.equal(getCollection('kernel 相关').length, 1);
  // 移除不存在的成员幂等
  removeFromCollection('kernel 相关', PROJ_B, SID3);
  assert.equal(getCollection('kernel 相关').length, 1);

  // 删除合集：源文件仍在
  createCollection('临时合集');
  addToCollection('临时合集', PROJ_A, SID2, () => true);
  deleteCollection('临时合集');
  assert.ok(!listCollections().some((c) => c.name === '临时合集'));
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, `${SID2}.jsonl`)), '源文件不动');
  assert.throws(() => deleteCollection('临时合集'), /404|不存在/);
});

test('合集：孤儿成员检测与清除', async () => {
  // SID2 在活跃区存在；直接改磁盘文件，模块的外部修改感知（mtime）会自动重载
  const colsFile = path.join(tmpRoot, 'session-collections.json');
  const cols = JSON.parse(fs.readFileSync(colsFile, 'utf8'));
  cols['kernel 相关'].push({ proj: PROJ_B, id: 'dead1111-2222-3333-4444-555555555555' });
  fs.writeFileSync(colsFile, JSON.stringify(cols));
  const exists = (p, id) => fs.existsSync(sessionFileAny(p, id)?.file || '');

  const orphans = orphanMembers('kernel 相关', exists);
  assert.equal(orphans.length, 1);
  assert.ok(orphans[0].includes('dead1111'));

  const { removed } = purgeOrphans('kernel 相关', exists);
  assert.equal(removed.length, 1);
  assert.equal(orphanMembers('kernel 相关', exists).length, 0);
  assert.equal(getCollection('kernel 相关').length, 1, '真实成员保留');
});

test('回归：回收站流程与归档互不干扰', async () => {
  const { trashSession, listTrash, restoreSession } = await import('../operations.js');
  // 归档 SID2 (PROJ_A) → 回收站列表不应含它
  archiveSession(PROJ_A, SID2);
  assert.ok(!listTrash().some((t) => t.id === SID2 && t.proj === PROJ_A), '归档的不进回收站');
  // 回收站流程对归档路径无感知：trash SID3 (PROJ_B) 正常
  trashSession(PROJ_B, SID3);
  assert.ok(listTrash().some((t) => t.id === SID3 && t.proj === PROJ_B));
  restoreSession(PROJ_B, SID3);
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ_B, `${SID3}.jsonl`)));
  // 恢复 SID2 回活跃区，收尾
  restoreArchived(PROJ_A, SID2);
  assert.ok(fs.existsSync(path.join(PROJECTS_DIR, PROJ_A, `${SID2}.jsonl`)));
});
