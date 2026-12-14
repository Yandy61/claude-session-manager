// 归档页面：归档会话列表 + 恢复 / 彻底删除 / 打开查看
import { useEffect, useState } from 'react';
import { api, fmtSize } from './api';

export default function ArchivePage({ toast, onChanged, onOpen }) {
  const [items, setItems] = useState([]);

  const load = () => api.archiveList().then(setItems).catch((e) => toast(e.message, true));
  useEffect(() => {
    load();
  }, []);

  const restore = async (it) => {
    try {
      await api.archiveRestore(it.proj, it.id);
      toast('已恢复到主列表');
      load();
      onChanged();
    } catch (e) {
      toast(`恢复失败: ${e.message}`, true);
    }
  };

  const purge = async (it) => {
    if (!confirm('彻底删除后无法恢复，确认？')) return;
    try {
      await api.archivePurge(it.proj, it.id);
      toast('已彻底删除');
      load();
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  return (
    <div className="trash-page">
      <div style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>📦 归档（{items.length}）</h2>
        <div style={{ fontSize: 12, color: 'var(--text-dim)', marginTop: 4 }}>
          归档的会话已从主列表移出，终端 resume 不可见；可在此打开查看、恢复或彻底删除。
        </div>
      </div>
      {items.length === 0 ? (
        <div style={{ color: 'var(--text-dim)', padding: 40, textAlign: 'center' }}>
          归档区是空的
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Session ID</th>
              <th>项目</th>
              <th>大小</th>
              <th>归档时间</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={`${it.proj}/${it.id}`}>
                <td className="mono">{it.id}</td>
                <td className="mono">{it.proj}</td>
                <td>{fmtSize(it.sizeBytes)}</td>
                <td>{new Date(it.archivedAt).toLocaleString('zh-CN')}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
                  <button onClick={() => onOpen(it.proj, it.id)}>打开查看</button>{' '}
                  <button onClick={() => restore(it)}>恢复</button>{' '}
                  <button className="danger" onClick={() => purge(it)}>
                    彻底删除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
