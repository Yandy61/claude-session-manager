// session 列表项：标题 + 备注（可编辑）+ 元信息 + 备注删除/归档/合集按钮
import { useEffect, useRef, useState } from 'react';
import { api, fmtSize, fmtTime } from './api';

export default function SessionItem({
  proj,
  session: s,
  active,
  onSelect,
  onDelete,
  onArchive,
  onNoteSaved,
  onAddToCollection,
  onRestore,
  toast,
  showProj = false,
  orphan = false,
  archived = false,
}) {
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
        <div className="title">
          {orphan && <span title="会话文件已不在活跃区" style={{ marginRight: 4 }}>⚠️</span>}
          {archived && (
            <span
              title="已归档：resume 不可见"
              style={{
                marginRight: 6,
                fontSize: 10,
                color: '#92400e',
                background: '#fef3c7',
                borderRadius: 4,
                padding: '1px 5px',
                verticalAlign: 'middle',
              }}
            >
              归档
            </span>
          )}
          {s.title}
        </div>

        {showProj && s.displayPath && <div className="proj-path">{s.displayPath}</div>}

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

        {!orphan && s.firstUserMessage && <div className="preview">{s.firstUserMessage}</div>}
        <div className="meta">
          <span className="badge">💬 {s.messageCount ?? '—'}</span>
          <span className="badge">{fmtSize(s.sizeBytes ?? 0)}</span>
          <span>{fmtTime(s.lastActive)}</span>
        </div>
      </div>

      {!orphan && (
        <div className="si-actions">
          {!archived && (
            <>
              <button
                className="icon-btn"
                title={s.note ? '编辑备注' : '添加备注'}
                onClick={startEdit}
              >
                📝
              </button>
              <button
                className="icon-btn"
                title="加入/管理合集"
                onClick={(e) => {
                  e.stopPropagation();
                  onAddToCollection?.(s.id);
                }}
              >
                ➕
              </button>
              <button
                className="icon-btn"
                title="归档（移出主列表，可恢复）"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive?.(s.id, proj);
                }}
              >
                📦
              </button>
            </>
          )}
          {archived && onRestore && (
            <button
              className="icon-btn"
              title="恢复到主列表"
              onClick={(e) => {
                e.stopPropagation();
                onRestore(s.id, proj);
              }}
            >
              ♻️
            </button>
          )}
          <button
            className="icon-btn danger"
            title={archived ? '彻底删除（不可恢复）' : '删除（移入回收站）'}
            onClick={(e) => {
              e.stopPropagation();
              onDelete(s.id, proj);
            }}
          >
            🗑
          </button>
        </div>
      )}
    </div>
  );
}
