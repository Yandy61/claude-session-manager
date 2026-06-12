// 主应用：顶栏(搜索) + 三栏布局(项目/列表/聊天) + 回收站页
import { useCallback, useEffect, useRef, useState } from 'react';
import ChatView from './ChatView';
import TrashPage from './TrashPage';
import { api, fmtSize, fmtTime } from './api';

const SORTS = [
  ['lastActive', '最近活动'],
  ['created', '创建时间'],
  ['size', '大小'],
  ['messages', '消息数'],
];

export default function App() {
  const [projects, setProjects] = useState([]);
  const [sort, setSort] = useState('lastActive');
  const [curProj, setCurProj] = useState(null);
  const [curSession, setCurSession] = useState(null);
  const [highlightIndex, setHighlightIndex] = useState(null);
  const [page, setPage] = useState('main'); // main | trash
  const [toastMsg, setToastMsg] = useState(null);
  const toastTimer = useRef(null);

  // 搜索
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const searchTimer = useRef(null);

  const toast = useCallback((msg, isErr = false, ms = 3500) => {
    clearTimeout(toastTimer.current);
    setToastMsg({ msg, isErr });
    toastTimer.current = setTimeout(() => setToastMsg(null), ms);
  }, []);

  const loadProjects = useCallback(() => {
    api
      .projects(sort)
      .then((d) => {
        setProjects(d);
        // 默认选中第一个项目
        setCurProj((cur) => (cur && d.some((p) => p.dirName === cur) ? cur : d[0]?.dirName));
      })
      .catch((e) => toast(`加载项目失败: ${e.message}`, true));
  }, [sort, toast]);

  useEffect(loadProjects, [loadProjects]);

  // 搜索防抖
  useEffect(() => {
    clearTimeout(searchTimer.current);
    if (query.trim().length < 2) {
      setResults(null);
      return;
    }
    searchTimer.current = setTimeout(() => {
      api
        .search(query.trim())
        .then(setResults)
        .catch((e) => toast(`搜索失败: ${e.message}`, true));
    }, 400);
  }, [query]);

  const project = projects.find((p) => p.dirName === curProj);
  const sessions = project?.sessions || [];

  const openSearchResult = (r) => {
    setPage('main');
    setCurProj(r.proj);
    setCurSession(r.sessionId);
    setHighlightIndex(r.matches[0]?.index ?? null);
    setQuery('');
    setResults(null);
  };

  const selectSession = (id) => {
    setCurSession(id);
    setHighlightIndex(null);
  };

  return (
    <div className="app">
      <div className="topbar">
        <h1>📋 Claude Session Manager</h1>
        <div className="search-box">
          <input
            type="text"
            placeholder="全文搜索所有 session…（至少 2 字符）"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
          {results && (
            <div className="search-results">
              {results.length === 0 && (
                <div style={{ padding: 14, color: 'var(--text-dim)' }}>无结果</div>
              )}
              {results.map((r) => (
                <div
                  key={`${r.proj}/${r.sessionId}`}
                  className="search-result"
                  onClick={() => openSearchResult(r)}
                >
                  <div className="title">{r.title}</div>
                  <div className="proj">{r.displayPath}</div>
                  {r.matches[0] && <div className="snippet">{r.matches[0].snippet}</div>}
                </div>
              ))}
            </div>
          )}
        </div>
        <button onClick={loadProjects}>⟳ 刷新</button>
        <button onClick={() => setPage(page === 'trash' ? 'main' : 'trash')}>
          {page === 'trash' ? '← 返回' : '🗑 回收站'}
        </button>
      </div>

      {page === 'trash' ? (
        <TrashPage toast={toast} onChanged={loadProjects} />
      ) : (
        <div className="layout">
          <div className="project-pane">
            {projects.map((p) => (
              <div
                key={p.dirName}
                className={`project-item ${p.dirName === curProj ? 'active' : ''}`}
                onClick={() => {
                  setCurProj(p.dirName);
                  setCurSession(null);
                }}
              >
                <div className="path">{p.displayPath}</div>
                <div className="meta">{p.sessions.length} 个 session</div>
              </div>
            ))}
            {projects.length === 0 && <div className="empty" style={{ padding: 30 }}>无项目</div>}
          </div>

          <div className="session-pane">
            <div className="sort-bar">
              排序:
              {SORTS.map(([k, label]) => (
                <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="list">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className={`session-item ${s.id === curSession ? 'active' : ''}`}
                  onClick={() => selectSession(s.id)}
                >
                  <div className="title">{s.title}</div>
                  {s.firstUserMessage && <div className="preview">{s.firstUserMessage}</div>}
                  <div className="meta">
                    <span className="badge">💬 {s.messageCount}</span>
                    <span className="badge">{fmtSize(s.sizeBytes)}</span>
                    <span>{fmtTime(s.lastActive)}</span>
                  </div>
                </div>
              ))}
              {sessions.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)' }}>
                  该项目暂无 session
                </div>
              )}
            </div>
          </div>

          <ChatView
            proj={curProj}
            sessionId={curSession}
            highlightIndex={highlightIndex}
            onDeleted={() => {
              setCurSession(null);
              loadProjects();
            }}
            onForked={loadProjects}
            toast={toast}
          />
        </div>
      )}

      {toastMsg && <div className={`toast ${toastMsg.isErr ? 'err' : ''}`}>{toastMsg.msg}</div>}
    </div>
  );
}
