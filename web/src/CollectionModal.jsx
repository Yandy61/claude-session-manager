// 合集选择弹窗：勾选已属合集（即时生效）+ 新建合集并加入
import { useEffect, useState } from 'react';
import { api } from './api';

export default function CollectionModal({ proj, id, onClose, onDone, toast }) {
  const [collections, setCollections] = useState([]);
  const [memberOf, setMemberOf] = useState([]);
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [cols, of] = await Promise.all([api.collections(), api.collectionsOf(proj, id)]);
      setCollections(cols);
      setMemberOf(of);
    } catch (e) {
      toast(`加载合集失败: ${e.message}`, true);
    }
  };
  useEffect(() => {
    load();
  }, [proj, id]);

  const toggle = async (name) => {
    setBusy(true);
    try {
      if (memberOf.includes(name)) {
        await api.removeFromCollection(name, proj, id);
        setMemberOf((prev) => prev.filter((n) => n !== name));
        toast(`已从「${name}」移除`);
      } else {
        await api.addToCollection(name, proj, id);
        setMemberOf((prev) => [...prev, name]);
        toast(`已加入「${name}」`);
      }
      onDone?.();
    } catch (e) {
      toast(`操作失败: ${e.message}`, true);
    } finally {
      setBusy(false);
    }
  };

  const createAndAdd = async () => {
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    try {
      await api.createCollection(name);
      await api.addToCollection(name, proj, id);
      setNewName('');
      await load();
      onDone?.();
      toast(`已创建「${name}」并加入`);
    } catch (e) {
      toast(`创建失败: ${e.message}`, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-mask" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-title">加入合集</div>
        <div className="modal-body">
          {collections.length === 0 && (
            <div className="modal-empty">还没有合集，在下方创建一个</div>
          )}
          {collections.map((c) => (
            <label key={c.name} className="modal-row">
              <input
                type="checkbox"
                checked={memberOf.includes(c.name)}
                disabled={busy}
                onChange={() => toggle(c.name)}
              />
              <span className="name">{c.name}</span>
              <span className="count">{c.count} 个会话</span>
            </label>
          ))}
        </div>
        <div className="modal-footer">
          <input
            type="text"
            placeholder="新合集名称…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && createAndAdd()}
          />
          <button className="primary" disabled={busy || !newName.trim()} onClick={createAndAdd}>
            创建并加入
          </button>
          <button onClick={onClose}>关闭</button>
        </div>
      </div>
    </div>
  );
}
