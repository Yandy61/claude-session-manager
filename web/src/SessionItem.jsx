// session 列表项：标题 + 备注（可编辑）+ 元信息 + 删除按钮
import { useEffect, useRef, useState } from 'react';
import { api, fmtSize, fmtTime } from './api';

export default function SessionItem({ proj, session: s, active, onSelect, onDelete, onNoteSaved, toast }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.note || '');
  const inputRef = useRef(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  // 列表刷新后同步外部 note（非编辑态）
  useEffect(() => {
    if (!editing) setDraft(s.note || '');
  }, [s.note, editing]);

  const startEdit = (e) => {
    e.stopPropagation();
    setDraft(s.note || '');
    setEditing(true);
  };

  const save = async () => {
    setEditing(false);
    if ((draft || '').trim() === (s.note || '').trim()) return;
    try {
      const { note } = await api.setNote(proj, s.id, draft);
      onNoteSaved(s.id, note);
    } catch (err) {
      toast(`备注保存失败: ${err.message}`, true);
    }
  };

  return (
    <div className={`session-item ${active ? 'active' : ''}`} onClick={() => onSelect(s.id)}>
      <div className="si-main">
        <div className="title">{s.title}</div>

        {editing ? (
          <input
            ref={inputRef}
            type="text"
            className="note-input"
            value={draft}
            placeholder="输入备注…"
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === 'Enter') save();
              if (e.key === 'Escape') {
                setDraft(s.note || '');
                setEditing(false);
              }
            }}
          />
        ) : s.note ? (
          <div className="note" onClick={startEdit} title="点击编辑备注">
            📝 {s.note}
          </div>
        ) : null}

        {s.firstUserMessage && <div className="preview">{s.firstUserMessage}</div>}
        <div className="meta">
          <span className="badge">💬 {s.messageCount}</span>
          <span className="badge">{fmtSize(s.sizeBytes)}</span>
          <span>{fmtTime(s.lastActive)}</span>
        </div>
      </div>

      <div className="si-actions">
        <button
          className="icon-btn"
          title={s.note ? '编辑备注' : '添加备注'}
          onClick={startEdit}
        >
          📝
        </button>
        <button
          className="icon-btn danger"
          title="删除（移入回收站）"
          onClick={(e) => {
            e.stopPropagation();
            onDelete(s.id);
          }}
        >
          🗑
        </button>
      </div>
    </div>
  );
}
