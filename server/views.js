// 筛选视图（View）：跨项目扁平列表的通用框架（ADR-0004）
// 每个 view = { id, label, filter(session, note) }；只做筛选展示，不存储数据

import { listProjects } from './store.js';
import { getAllNotes } from './notes.js';

// 视图注册表：新增视图 = 在此注册过滤函数 + 前端 VIEWS 配置加一个 Tab
const VIEWS = {
  // 首实例：有备注
  starred: {
    label: '有备注',
    filter: (sess, note) => !!note,
  },
};

export function listViews() {
  return Object.entries(VIEWS).map(([id, v]) => ({ id, label: v.label }));
}

// 返回某视图的扁平会话列表（跨项目）
// 条目: { proj, displayPath, id, title, firstUserMessage, messageCount, sizeBytes, created, lastActive, note }
export function listView(viewId, sort = 'lastActive') {
  const view = VIEWS[viewId];
  if (!view) throw Object.assign(new Error('视图不存在'), { status: 404 });

  const notes = getAllNotes();
  const out = [];
  for (const proj of listProjects()) {
    for (const sess of proj.sessions) {
      const note = notes[`${proj.dirName}/${sess.id}`] || '';
      if (!view.filter(sess, note)) continue;
      out.push({
        proj: proj.dirName,
        displayPath: proj.displayPath,
        id: sess.id,
        title: sess.title,
        firstUserMessage: sess.firstUserMessage,
        messageCount: sess.messageCount,
        sizeBytes: sess.sizeBytes,
        created: sess.created,
        lastActive: sess.lastActive,
        note,
      });
    }
  }

  out.sort((a, b) => {
    if (sort === 'size') return b.sizeBytes - a.sizeBytes;
    if (sort === 'messages') return b.messageCount - a.messageCount;
    if (sort === 'created') return (b.created || '').localeCompare(a.created || '');
    // 有备注视图默认按备注命中场景优化：备注排在最后活动时间之前不必要，直接统一按 lastActive
    return (b.lastActive || '').localeCompare(a.lastActive || '');
  });
  return out;
}
