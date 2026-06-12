// 回收站页面
import { useEffect, useState } from 'react';
import { api, fmtSize } from './api';

export default function TrashPage({ toast, onChanged }) {
  const [items, setItems] = useState([]);

  const load = () => api.trash().then(setItems).catch((e) => toast(e.message, true));
  useEffect(() => {
    load();
  }, []);

  const restore = async (it) => {
    try {
      await api.restore(it.proj, it.id);
      toast('已恢复');
      load();
      onChanged();
    } catch (e) {
      toast(`恢复失败: ${e.message}`, true);
    }
  };

  const purge = async (it) => {
    if (!confirm('彻底删除后无法恢复，确认？')) return;
    try {
      await api.purge(it.proj, it.id);
      toast('已彻底删除');
      load();
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  const empty = async () => {
    if (!confirm('清空回收站？所有内容将无法恢复！')) return;
    try {
      await api.emptyTrash();
      toast('回收站已清空');
      load();
    } catch (e) {
      toast(`操作失败: ${e.message}`, true);
    }
  };

  return (
    <div className="trash-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
        <h2 style={{ margin: 0, fontSize: 16 }}>🗑 回收站（{items.length}）</h2>
        {items.length > 0 && (
          <button className="danger" onClick={empty}>
            清空回收站
          </button>
        )}
      </div>
      {items.length === 0 ? (
        <div style={{ color: 'var(--text-dim)', padding: 40, textAlign: 'center' }}>
          回收站是空的
        </div>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Session ID</th>
              <th>项目</th>
              <th>大小</th>
              <th>删除时间</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => (
              <tr key={`${it.proj}/${it.id}`}>
                <td className="mono">{it.id}</td>
                <td className="mono">{it.proj}</td>
                <td>{fmtSize(it.sizeBytes)}</td>
                <td>{new Date(it.deletedAt).toLocaleString('zh-CN')}</td>
                <td style={{ whiteSpace: 'nowrap' }}>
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
