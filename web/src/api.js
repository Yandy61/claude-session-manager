// 后端 API 封装
async function req(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      msg = (await res.json()).error || msg;
    } catch { /* ignore */ }
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  projects: (sort) => req(`/api/projects?sort=${sort || 'lastActive'}`),
  session: (proj, id) => req(`/api/sessions/${proj}/${id}`),
  deleteSession: (proj, id) => req(`/api/sessions/${proj}/${id}`, { method: 'DELETE' }),
  fork: (proj, id) => req(`/api/sessions/${proj}/${id}/fork`, { method: 'POST' }),
  setNote: (proj, id, note) =>
    req(`/api/sessions/${proj}/${id}/note`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ note }),
    }),
  search: (q) => req(`/api/search?q=${encodeURIComponent(q)}`),
  trash: () => req('/api/trash'),
  restore: (proj, id) => req(`/api/trash/${proj}/${id}/restore`, { method: 'POST' }),
  purge: (proj, id) => req(`/api/trash/${proj}/${id}`, { method: 'DELETE' }),
  emptyTrash: () => req('/api/trash', { method: 'DELETE' }),
  exportUrl: (proj, id) => `/api/sessions/${proj}/${id}/export`,
  // ---- 归档 ----
  archive: (proj, id) => req(`/api/sessions/${proj}/${id}/archive`, { method: 'POST' }),
  archiveList: () => req('/api/archive'),
  archiveRestore: (proj, id) => req(`/api/archive/${proj}/${id}/restore`, { method: 'POST' }),
  archivePurge: (proj, id) => req(`/api/archive/${proj}/${id}`, { method: 'DELETE' }),
  // ---- 筛选视图 ----
  views: () => req('/api/views'),
  view: (viewId, sort) => req(`/api/views/${viewId}?sort=${sort || 'lastActive'}`),
  // ---- 合集 ----
  collections: () => req('/api/collections'),
  collection: (name) => req(`/api/collections/${encodeURIComponent(name)}`),
  createCollection: (name) =>
    req('/api/collections', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    }),
  renameCollection: (oldName, newName) =>
    req(`/api/collections/${encodeURIComponent(oldName)}/rename`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: newName }),
    }),
  deleteCollection: (name) =>
    req(`/api/collections/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  addToCollection: (name, proj, id) =>
    req(`/api/collections/${encodeURIComponent(name)}/members`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ proj, id }),
    }),
  removeFromCollection: (name, proj, id) =>
    req(`/api/collections/${encodeURIComponent(name)}/members/${proj}/${id}`, {
      method: 'DELETE',
    }),
  collectionsOf: (proj, id) => req(`/api/sessions/${proj}/${id}/collections`),
  collectionOrphans: (name) => req(`/api/collections/${encodeURIComponent(name)}/orphans`),
  collectionPurgeOrphans: (name) =>
    req(`/api/collections/${encodeURIComponent(name)}/purge-orphans`, { method: 'POST' }),
  // 多选导出：POST indices，返回 Blob 供前端触发下载
  exportSelected: async (proj, id, indices) => {
    const res = await fetch(`/api/sessions/${proj}/${id}/export-selected`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ indices }),
    });
    if (!res.ok) {
      let msg = `HTTP ${res.status}`;
      try {
        msg = (await res.json()).error || msg;
      } catch { /* ignore */ }
      throw new Error(msg);
    }
    return res.blob();
  },
};

export function fmtSize(bytes) {
  if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
  if (bytes >= 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return bytes + ' B';
}

export function fmtTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const pad = (n) => String(n).padStart(2, '0');
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (sameDay) return hm;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`;
}
