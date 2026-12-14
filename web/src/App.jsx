// 主应用：顶栏(搜索) + 三栏布局(项目/列表/聊天) + 回收站/归档页
// 中栏 Tab：📁 项目（按项目分组）| 筛选视图（如 ⭐ 有备注，跨项目扁平）
// 左栏：项目列表 + 合集分组（ADR-0003/0004）
import { useCallback, useEffect, useRef, useState } from 'react';
import ChatView from './ChatView';
import TrashPage from './TrashPage';
import ArchivePage from './ArchivePage';
import CollectionModal from './CollectionModal';
import SessionItem from './SessionItem';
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
  const [page, setPage] = useState('main'); // main | trash | archive
  const [projectPaneOpen, setProjectPaneOpen] = useState(true);
  const [sessionPaneOpen, setSessionPaneOpen] = useState(true);
  const [toastMsg, setToastMsg] = useState(null);
  const toastTimer = useRef(null);

  // 中栏 Tab：'projects' = 按项目；'archived' = 已归档；其余为视图 id（如 'starred'）
  const [tab, setTab] = useState('projects');
  const [views, setViews] = useState([]);
  const [viewItems, setViewItems] = useState([]);
  const [viewLoaded, setViewLoaded] = useState(false);
  // 已归档 tab 数据
  const [archivedItems, setArchivedItems] = useState([]);
  const [archivedLoaded, setArchivedLoaded] = useState(false);

  // 合集
  const [collections, setCollections] = useState([]);
  const [curCollection, setCurCollection] = useState(null);
  const [collectionItems, setCollectionItems] = useState([]);
  const [collectionModal, setCollectionModal] = useState(null); // {proj, id} | null
  // 左栏 mini-tab：'projects' | 'collections'（合集入口提顶，不用拉到底）
  const [leftTab, setLeftTab] = useState('projects');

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

  const loadCollections = useCallback(() => {
    api
      .collections()
      .then(setCollections)
      .catch((e) => toast(`加载合集失败: ${e.message}`, true));
  }, [toast]);

  const loadViewItems = useCallback(() => {
    if (tab === 'projects') return;
    if (tab === 'archived') {
      // 已归档 tab：直接拉归档列表（后端含摘要）
      api
        .archiveList()
        .then((d) => {
          setArchivedItems(d);
          setArchivedLoaded(true);
        })
        .catch((e) => toast(`加载归档失败: ${e.message}`, true));
      return;
    }
    api
      .view(tab, sort)
      .then((d) => {
        setViewItems(d);
        setViewLoaded(true);
      })
      .catch((e) => toast(`加载视图失败: ${e.message}`, true));
  }, [tab, sort, toast]);

  const loadCollectionItems = useCallback(() => {
    if (!curCollection) {
      setCollectionItems([]);
      return;
    }
    // 成员列表（无摘要）→ 合并 projects 摘要信息；孤儿成员过滤显示
    Promise.all([api.collection(curCollection), api.projects(sort)])
      .then(([members, projs]) => {
        const map = new Map();
        for (const p of projs) {
          for (const s of p.sessions) {
            map.set(`${p.dirName}/${s.id}`, { ...s, proj: p.dirName, displayPath: p.displayPath });
          }
        }
        setCollectionItems(
          members
            .map((m) => ({ ...map.get(`${m.proj}/${m.id}`), proj: m.proj, id: m.id }))
            .map((it) => ({ ...it, orphan: !it.title }))
        );
      })
      .catch((e) => toast(`加载合集失败: ${e.message}`, true));
  }, [curCollection, sort, toast]);

  useEffect(loadProjects, [loadProjects]);
  useEffect(loadCollections, [loadCollections]);

  // 视图注册表（Tab 配置）
  useEffect(() => {
    api
      .views()
      .then(setViews)
      .catch(() => setViews([]));
  }, []);

  // Tab / 排序变化时刷新视图数据
  useEffect(() => {
    if (tab !== 'projects') loadViewItems();
  }, [tab, sort]);
  useEffect(() => {
    if (tab !== 'projects') loadViewItems();
  }, [loadViewItems, projects]);

  // 合集成员数据
  useEffect(loadCollectionItems, [loadCollectionItems]);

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
    setTab('projects');
    setCurCollection(null);
    setCurProj(r.proj);
    setCurSession(r.sessionId);
    setHighlightIndex(r.matches[0]?.index ?? null);
    setQuery('');
    setResults(null);
  };

  // 扁平列表（视图/合集）打开会话：中栏切到所属上下文
  const openFlatSession = (it) => {
    if (it.orphan) {
      toast('该会话已不在活跃区（可能已删除或归档）', true);
      return;
    }
    setCurProj(it.proj);
    setCurSession(it.id);
    setHighlightIndex(null);
  };

  // 打开归档会话查看（后端 sessionFileAny fallback 支持归档路径）
  const openArchivedSession = (it) => {
    setCurProj(it.proj);
    setCurSession(it.id);
    setHighlightIndex(null);
  };

  // 归档条目彻底删除（已归档 tab 内）
  const purgeArchivedConfirm = async (it) => {
    if (!confirm('彻底删除后无法恢复，确认？')) return;
    try {
      await api.archivePurge(it.proj, it.id);
      toast('已彻底删除');
      setArchivedItems((prev) => prev.filter((s) => !(s.id === it.id && s.proj === it.proj)));
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  // 归档条目恢复到主列表（已归档 tab 内）
  const restoreArchivedLocal = async (id, proj) => {
    try {
      await api.archiveRestore(proj, id);
      toast('已恢复到主列表');
      setArchivedItems((prev) => prev.filter((s) => !(s.id === id && s.proj === proj)));
      loadProjects();
    } catch (e) {
      toast(`恢复失败: ${e.message}`, true);
    }
  };

  const selectSession = (id) => {
    setCurSession(id);
    setHighlightIndex(null);
  };

  // 列表内删除：直接进回收站，不弹确认（projOverride：扁平视图按条目所属项目定位）
  const deleteSession = async (id, projOverride) => {
    const proj = projOverride || curProj;
    try {
      await api.deleteSession(proj, id);
      toast('已移入回收站');
      if (curSession === id) setCurSession(null);
      // 本地移除，避免整页刷新闪烁
      setProjects((prev) =>
        prev
          .map((p) =>
            p.dirName === proj
              ? { ...p, sessions: p.sessions.filter((s) => s.id !== id) }
              : p
          )
          .filter((p) => p.sessions.length > 0)
      );
      // 扁平视图（有备注/合集成员）同步移除
      if (tab !== 'projects') {
        setViewItems((prev) => prev.filter((s) => !(s.id === id && s.proj === proj)));
        setCollectionItems((prev) => prev.filter((s) => !(s.id === id && s.proj === proj)));
      }
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  // 列表内归档：移动到归档区，主列表消失（projOverride 同上）
  const archiveSessionLocal = async (id, projOverride) => {
    const proj = projOverride || curProj;
    try {
      await api.archive(proj, id);
      toast('已归档（可在归档页恢复）');
      if (curSession === id) setCurSession(null);
      // 本地移除
      setProjects((prev) =>
        prev
          .map((p) =>
            p.dirName === proj
              ? { ...p, sessions: p.sessions.filter((s) => s.id !== id) }
              : p
          )
          .filter((p) => p.sessions.length > 0)
      );
      if (tab !== 'projects') {
        setViewItems((prev) => prev.filter((s) => !(s.id === id && s.proj === proj)));
        setCollectionItems((prev) => prev.filter((s) => !(s.id === id && s.proj === proj)));
      }
    } catch (e) {
      toast(`归档失败: ${e.message}`, true);
    }
  };

  // 备注保存后本地更新
  const updateNote = (id, note) => {
    if (tab === 'projects') {
      setProjects((prev) =>
        prev.map((p) =>
          p.dirName === curProj
            ? { ...p, sessions: p.sessions.map((s) => (s.id === id ? { ...s, note } : s)) }
            : p
        )
      );
    } else {
      // 扁平视图：更新条目备注；清空时从「有备注」视图移除
      setViewItems((prev) =>
        prev
          .map((s) => (s.id === id ? { ...s, note } : s))
          .filter((s) => tab !== 'starred' || s.note)
      );
    }
  };

  // 合集弹窗保存后刷新归属状态显示
  const onCollectionSaved = () => {
    loadCollections();
    if (curCollection) loadCollectionItems();
  };

  // 中栏当前列表的渲染来源

  // 合集管理操作
  const renameCollection = async (oldName) => {
    const newName = prompt('新合集名称：', oldName);
    if (!newName || newName.trim() === oldName) return;
    try {
      await api.renameCollection(oldName, newName.trim());
      if (curCollection === oldName) setCurCollection(newName.trim());
      loadCollections();
      toast('已重命名');
    } catch (e) {
      toast(`重命名失败: ${e.message}`, true);
    }
  };

  const removeCollection = async (name) => {
    if (!confirm(`删除合集「${name}」？（仅移除分组，会话文件不受影响）`)) return;
    try {
      await api.deleteCollection(name);
      if (curCollection === name) setCurCollection(null);
      loadCollections();
      toast('合集已删除');
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  const purgeCollectionOrphans = async (name) => {
    try {
      const { removed } = await api.collectionPurgeOrphans(name);
      toast(removed.length ? `已清除 ${removed.length} 个失效成员` : '无失效成员');
      loadCollectionItems();
    } catch (e) {
      toast(`清除失败: ${e.message}`, true);
    }
  };

  // 扁平条目通用回调（视图/合集共用）
  const flatItemProps = (it) => ({
    proj: it.proj,
    session: it,
    active: it.id === curSession && it.proj === curProj,
    onSelect: () => openFlatSession(it),
    onDelete: () => deleteSession(it.id, it.proj),
    onArchive: () => archiveSessionLocal(it.id, it.proj),
    onNoteSaved: updateNote,
    onAddToCollection: () => setCollectionModal({ proj: it.proj, id: it.id }),
    toast,
    showProj: true,
  });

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
        <button onClick={() => { loadProjects(); loadCollections(); }}>⟳ 刷新</button>
        <button onClick={() => setPage(page === 'archive' ? 'main' : 'archive')}>
          {page === 'archive' ? '← 返回' : '📦 归档'}
        </button>
        <button onClick={() => setPage(page === 'trash' ? 'main' : 'trash')}>
          {page === 'trash' ? '← 返回' : '🗑 回收站'}
        </button>
      </div>

      {page === 'trash' ? (
        <TrashPage toast={toast} onChanged={() => { loadProjects(); loadCollections(); }} />
      ) : page === 'archive' ? (
        <ArchivePage
          toast={toast}
          onChanged={() => { loadProjects(); loadCollections(); }}
          onOpen={(proj, id) => {
            setPage('main');
            setTab('projects');
            setCurCollection(null);
            setCurProj(proj);
            setCurSession(id);
            setHighlightIndex(null);
          }}
        />
      ) : (
        <div className="layout">
          <div className={`project-pane${projectPaneOpen ? '' : ' collapsed'}`}>
            <div className="pane-header">
              {/* 左栏 mini-tab：项目 | 合集 */}
              <div className="mini-tabs">
                <button
                  className={`mini-tab ${leftTab === 'projects' ? 'on' : ''}`}
                  onClick={() => setLeftTab('projects')}
                >
                  项目
                </button>
                <button
                  className={`mini-tab ${leftTab === 'collections' ? 'on' : ''}`}
                  onClick={() => setLeftTab('collections')}
                >
                  合集（{collections.length}）
                </button>
              </div>
              <button
                className="toggle-btn"
                title="收起项目栏"
                onClick={() => setProjectPaneOpen(false)}
              >
                ◀
              </button>
            </div>
            <div className="pane-content">
              {leftTab === 'projects' && projects.map((p) => (
              <div
                key={p.dirName}
                className={`project-item ${tab === 'projects' && p.dirName === curProj && !curCollection ? 'active' : ''}`}
                onClick={() => {
                  setTab('projects');
                  setCurCollection(null);
                  setCurProj(p.dirName);
                  setCurSession(null);
                }}
              >
                <div className="path">{p.displayPath}</div>
                <div className="meta">{p.sessions.length} 个 session</div>
              </div>
            ))}
            {leftTab === 'projects' && projects.length === 0 && (
              <div className="empty" style={{ padding: 30 }}>无项目</div>
            )}

              {/* 合集列表（左栏合集 tab） */}
              {leftTab === 'collections' && collections.map((c) => (
                  <div
                    key={c.name}
                    className={`project-item collection-item ${curCollection === c.name ? 'active' : ''}`}
                    onClick={() => {
                      setCurCollection(c.name);
                      setCurSession(null);
                    }}
                  >
                    <div className="path">📁 {c.name}</div>
                    <div className="meta">{c.count} 个会话</div>
                    <div className="item-actions">
                      <button
                        className="icon-btn"
                        title="重命名合集"
                        onClick={(e) => {
                          e.stopPropagation();
                          renameCollection(c.name);
                        }}
                      >
                        ✏
                      </button>
                      {curCollection === c.name && (
                        <button
                          className="icon-btn"
                          title="清除失效成员"
                          onClick={(e) => {
                            e.stopPropagation();
                            purgeCollectionOrphans(c.name);
                          }}
                        >
                          🧹
                        </button>
                      )}
                      <button
                        className="icon-btn danger"
                        title="删除合集（不动会话文件）"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCollection(c.name);
                        }}
                      >
                        🗑
                      </button>
                    </div>
                  </div>
                ))}
              {leftTab === 'collections' && collections.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)', fontSize: 12 }}>
                  还没有合集
                  <div style={{ marginTop: 8, fontSize: 12 }}>
                    在会话列表项上点 ➕ 创建
                  </div>
                </div>
              )}
            </div>
          </div>

          {!projectPaneOpen && (
            <div className="collapsed-restore" title="展开项目栏" onClick={() => setProjectPaneOpen(true)}>
              ▶ 项目
            </div>
          )}

          <div className={`session-pane${sessionPaneOpen ? '' : ' collapsed'}`}>
            <div className="pane-header">
              <span>会话</span>
              <button
                className="toggle-btn"
                title="收起会话栏"
                onClick={() => setSessionPaneOpen(false)}
              >
                ◀
              </button>
            </div>
            <div className="pane-content">
              {/* Tab 行：项目 | 筛选视图 | 合集（选中合集时出现动态 tab） */}
              <div className="tab-bar">
                <button
                  className={`tab ${tab === 'projects' && !curCollection ? 'on' : ''}`}
                  onClick={() => {
                    setTab('projects');
                    setCurCollection(null);
                  }}
                >
                  📁 项目
                </button>
                {views.map((v) => (
                  <button
                    key={v.id}
                    className={`tab ${tab === v.id ? 'on' : ''}`}
                    onClick={() => setTab(v.id)}
                  >
                    {v.id === 'starred' ? '⭐' : '☑'} {v.label}
                  </button>
                ))}
                <button
                  className={`tab ${tab === 'archived' ? 'on' : ''}`}
                  onClick={() => setTab('archived')}
                >
                  📦 已归档
                </button>
                {curCollection && (
                  <button
                    className={`tab ${tab === 'projects' && curCollection ? 'on' : ''}`}
                    onClick={() => setTab('projects')}
                  >
                    📁 {curCollection}
                  </button>
                )}
              </div>
              <div className="sort-bar">
              排序:
              {SORTS.map(([k, label]) => (
                <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="list">
              {tab === 'projects' && !curCollection &&
                sessions.map((s) => (
                  <SessionItem
                    key={s.id}
                    proj={curProj}
                    session={s}
                    active={s.id === curSession}
                    onSelect={selectSession}
                    onDelete={deleteSession}
                    onArchive={archiveSessionLocal}
                    onNoteSaved={updateNote}
                    onAddToCollection={(id) => setCollectionModal({ proj: curProj, id })}
                    toast={toast}
                  />
                ))}

              {tab === 'projects' && curCollection &&
                collectionItems.map((it) => (
                  <SessionItem key={`${it.proj}/${it.id}`} {...flatItemProps(it)} orphan={it.orphan} />
                ))}
              {tab === 'projects' && curCollection && collectionItems.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)' }}>
                  该合集暂无会话（在会话列表项上点 ➕ 加入）
                </div>
              )}

              {tab !== 'projects' && tab !== 'archived' &&
                viewItems.map((it) => (
                  <SessionItem key={`${it.proj}/${it.id}`} {...flatItemProps(it)} />
                ))}
              {tab !== 'projects' && tab !== 'archived' && viewLoaded && viewItems.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)' }}>
                  暂无符合条件的会话
                </div>
              )}

              {/* 已归档 tab：条目可打开查看/恢复/彻底删除 */}
              {tab === 'archived' &&
                archivedItems.map((it) => (
                  <SessionItem
                    key={`archived-${it.proj}/${it.id}`}
                    proj={it.proj}
                    session={it}
                    active={it.id === curSession && it.proj === curProj}
                    onSelect={() => openArchivedSession(it)}
                    onDelete={() => purgeArchivedConfirm(it)}
                    onRestore={restoreArchivedLocal}
                    toast={toast}
                    showProj
                    archived
                  />
                ))}
              {tab === 'archived' && archivedLoaded && archivedItems.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)' }}>
                  归档区是空的（会话列表项上的 📦 按钮可归档）
                </div>
              )}

              {tab === 'projects' && !curCollection && sessions.length === 0 && (
                <div style={{ padding: 30, textAlign: 'center', color: 'var(--text-dim)' }}>
                  该项目暂无 session
                </div>
              )}
            </div>
            </div>
          </div>

          {!sessionPaneOpen && (
            <div className="collapsed-restore" title="展开会话栏" onClick={() => setSessionPaneOpen(true)}>
              ▶ 会话
            </div>
          )}

          <ChatView
            proj={curProj}
            sessionId={curSession}
            highlightIndex={highlightIndex}
            onDeleted={() => {
              setCurSession(null);
              loadProjects();
            }}
            onArchived={() => {
              setCurSession(null);
              loadProjects();
            }}
            onForked={loadProjects}
            toast={toast}
          />
        </div>
      )}

      {collectionModal && (
        <CollectionModal
          proj={collectionModal.proj}
          id={collectionModal.id}
          onClose={() => setCollectionModal(null)}
          onDone={onCollectionSaved}
          toast={toast}
        />
      )}

      {toastMsg && <div className={`toast ${toastMsg.isErr ? 'err' : ''}`}>{toastMsg.msg}</div>}
    </div>
  );
}
