// 聊天视图：气泡式对话 + 可折叠工具调用/thinking
import { useCallback, useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import { api, fmtTime } from './api';

function Md({ text }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm]} rehypePlugins={[rehypeHighlight]}>
      {text}
    </ReactMarkdown>
  );
}

// 工具调用参数的一行摘要
function toolSummary(input) {
  if (!input || typeof input !== 'object') return '';
  const candidates = ['command', 'description', 'file_path', 'pattern', 'query', 'url', 'prompt'];
  for (const k of candidates) {
    if (typeof input[k] === 'string' && input[k].trim()) {
      return input[k].replace(/\s+/g, ' ').slice(0, 120);
    }
  }
  const s = JSON.stringify(input);
  return s === '{}' ? '' : s.slice(0, 120);
}

function ToolBlock({ block }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="collapsible">
      <div className="head" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'}</span>
        <span>🔧</span>
        <span className="name">{block.name}</span>
        <span className="summary">{toolSummary(block.input)}</span>
        {block.isError && <span className="err">出错</span>}
      </div>
      {open && (
        <div className="body">
          <div className="label">参数</div>
          <pre>{JSON.stringify(block.input, null, 2)}</pre>
          <div className="label">结果</div>
          <pre>{block.result != null ? truncate(block.result, 20000) : '(无记录)'}</pre>
        </div>
      )}
    </div>
  );
}

function ThinkingBlock({ block }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="collapsible thinking-block">
      <div className="head" onClick={() => setOpen(!open)}>
        <span>{open ? '▾' : '▸'}</span>
        <span>💭</span>
        <span className="name">Thinking</span>
        <span className="summary">{block.text.replace(/\s+/g, ' ').slice(0, 100)}</span>
      </div>
      {open && (
        <div className="body">
          <pre>{truncate(block.text, 20000)}</pre>
        </div>
      )}
    </div>
  );
}

function truncate(text, max) {
  if (text.length <= max) return text;
  return text.slice(0, max) + `\n... (截断，共 ${text.length} 字符)`;
}

function Message({ msg }) {
  if (msg.role === 'system') {
    return <div className="sys-msg">⚙ {msg.blocks[0]?.text?.slice(0, 200)}</div>;
  }
  const isUser = msg.role === 'user';
  return (
    <div className={`msg ${msg.role}`}>
      <div style={isUser ? { maxWidth: '78%' } : { maxWidth: '88%', minWidth: 0, flex: 1 }}>
        <div className="bubble">
          {msg.blocks.map((b, i) => {
            if (b.type === 'text') {
              return isUser ? <span key={i}>{b.text}</span> : <Md key={i} text={b.text} />;
            }
            if (b.type === 'thinking') return <ThinkingBlock key={i} block={b} />;
            if (b.type === 'tool_use') return <ToolBlock key={i} block={b} />;
            if (b.type === 'tool_result') {
              return (
                <div key={i} className="collapsible">
                  <div className="body"><pre>{truncate(b.text || '', 5000)}</pre></div>
                </div>
              );
            }
            return (
              <div key={i} className="sys-msg">
                [未知内容块: {b.blockType}]
              </div>
            );
          })}
        </div>
        {msg.timestamp && <div className="ts">{fmtTime(msg.timestamp)}</div>}
      </div>
    </div>
  );
}

export default function ChatView({ proj, sessionId, highlightIndex, onDeleted, onArchived, onForked, toast }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showSystem, setShowSystem] = useState(false);
  const [showSidechain, setShowSidechain] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const bodyRef = useRef(null);

  // 刷新当前 session：不清空旧数据（避免闪烁），刷新后保持滚动位置
  const refresh = useCallback(() => {
    if (!proj || !sessionId) return;
    const body = bodyRef.current;
    const prevDist = body ? body.scrollHeight - body.scrollTop : null;
    setLoading(true);
    api
      .session(proj, sessionId)
      .then((d) => {
        setData(d);
        if (prevDist != null) {
          requestAnimationFrame(() => {
            if (!bodyRef.current) return;
            // 消息追加时让视口相对底部保持不动
            bodyRef.current.scrollTop = bodyRef.current.scrollHeight - prevDist;
          });
        }
      })
      .catch((e) => toast(`加载失败: ${e.message}`, true))
      .finally(() => setLoading(false));
  }, [proj, sessionId, toast]);

  useEffect(() => {
    if (!proj || !sessionId) return;
    setLoading(true);
    setData(null);
    setSelected(new Set());
    api
      .session(proj, sessionId)
      .then(setData)
      .catch((e) => toast(`加载失败: ${e.message}`, true))
      .finally(() => setLoading(false));
  }, [proj, sessionId]);

  // 搜索跳转：滚动到指定消息
  useEffect(() => {
    if (data && highlightIndex != null && bodyRef.current) {
      const el = bodyRef.current.querySelector(`[data-mi="${highlightIndex}"]`);
      if (el) {
        el.scrollIntoView({ block: 'center' });
        el.style.outline = '2px solid #f59e0b';
        setTimeout(() => (el.style.outline = ''), 2500);
      }
    }
  }, [data, highlightIndex]);

  if (!sessionId) {
    return (
      <div className="chat-pane">
        <div className="empty">
          <div style={{ fontSize: 40 }}>💬</div>
          <div>选择一个 session 查看对话</div>
        </div>
      </div>
    );
  }

  const isArchived = !!data?.archived;

  const handleDelete = async () => {
    if (isArchived) {
      toast('该会话在归档区，请在会话列表「📦 已归档」中彻底删除', true);
      return;
    }
    if (!confirm('确认删除该 session？（会移入回收站，可恢复）')) return;
    try {
      await api.deleteSession(proj, sessionId);
      toast('已移入回收站');
      onDeleted();
    } catch (e) {
      toast(`删除失败: ${e.message}`, true);
    }
  };

  const handleArchive = async () => {
    if (isArchived) {
      toast('该会话已在归档区', true);
      return;
    }
    try {
      await api.archive(proj, sessionId);
      toast('已归档（主列表与 resume 均不可见，可在归档页恢复）');
      onArchived?.();
    } catch (e) {
      toast(`归档失败: ${e.message}`, true);
    }
  };

  const handleFork = async () => {
    try {
      const { newId, resumeCommand } = await api.fork(proj, sessionId);
      toast(
        <span>
          分叉成功，新 session: <code>{newId.slice(0, 8)}…</code>，续接命令已复制:{' '}
          <code>{resumeCommand}</code>
        </span>,
        false,
        8000
      );
      try {
        await navigator.clipboard.writeText(resumeCommand);
      } catch { /* 非 https 下可能失败，忽略 */ }
      onForked();
    } catch (e) {
      toast(`分叉失败: ${e.message}`, true);
    }
  };

  const toggleSelect = (idx) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const handleExportSelected = async () => {
    if (selected.size === 0) return;
    try {
      const blob = await api.exportSelected(proj, sessionId, [...selected]);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(data?.title || sessionId).slice(0, 40)}-selected.md`;
      a.click();
      URL.revokeObjectURL(url);
      toast(`已导出 ${selected.size} 条消息`);
    } catch (e) {
      toast(`导出失败: ${e.message}`, true);
    }
  };

  // 原始消息 index（含被过滤的）需要保留给搜索定位用：
  // 后端 search 的 index 是按 user/assistant 记录序号算的，但 parseConversation
  // 吸收了 tool_result-only 消息。这里用渲染序号近似，偏差可接受（高亮邻近消息）。
  // 命令调用 / caveat / system-reminder 等系统性用户消息
  const isNoiseUserMsg = (m) =>
    m.role === 'user' &&
    m.blocks.length > 0 &&
    m.blocks.every(
      (b) =>
        b.type !== 'text' ||
        /^\s*(<local-command-caveat>|<command-name>|<local-command-stdout>|<system-reminder>|Caveat: )/.test(
          b.text
        )
    );

  // visible 保留原始 messages 数组下标 idx，供多选导出与后端对齐
  const visible = (data?.messages || [])
    .map((m, idx) => ({ m, idx }))
    .filter(({ m }) => {
      if (m.role === 'system' && !showSystem) return false;
      if (m.sidechain && !showSidechain) return false;
      if (m.meta && !showSystem) return false;
      if (isNoiseUserMsg(m) && !showSystem) return false;
      return true;
    });

  const hasSidechain = (data?.messages || []).some((m) => m.sidechain);

  // 跳转上一条用户输入：从当前视口顶部的可见消息向前找最近的真实用户消息
  // isNoiseUserMsg 的消息（命令调用/caveat）不算用户输入
  const userMsgIdx = visible.filter(({ m }) => m.role === 'user' && !isNoiseUserMsg(m)).map(({ idx }) => idx);
  const jumpPrevUserMsg = () => {
    const body = bodyRef.current;
    if (!body || userMsgIdx.length === 0) return;
    // 当前视口顶部对应的原始消息下标
    const rows = body.querySelectorAll('[data-mi]');
    let curPos = -1;
    for (const row of rows) {
      if (row.getBoundingClientRect().top >= body.getBoundingClientRect().top - 10) {
        curPos = Number(row.dataset.mi);
        break;
      }
      curPos = Number(row.dataset.mi); // 视口上方最后一行兜底
    }
    // 严格小于当前顶部位置的最大用户消息下标；若已在第一条，跳回第一条
    const prev = [...userMsgIdx].reverse().find((i) => i < curPos);
    const target = prev ?? userMsgIdx[0];
    const el = body.querySelector(`[data-mi="${target}"]`);
    if (el) {
      el.scrollIntoView({ block: 'start' });
      el.style.outline = '2px solid var(--accent)';
      setTimeout(() => (el.style.outline = ''), 1500);
    }
  };

  return (
    <div className="chat-pane">
      <div className="chat-header">
        <span className="title">
          {data?.title || sessionId}
          {isArchived && (
            <span
              style={{
                marginLeft: 8,
                fontSize: 10,
                color: '#92400e',
                background: '#fef3c7',
                borderRadius: 4,
                padding: '1px 6px',
              }}
            >
              已归档（resume 不可见）
            </span>
          )}
        </span>
        <span className="sid">{sessionId.slice(0, 8)}…</span>
        <button onClick={refresh} title="用最新文件刷新渲染">🔄 刷新</button>
        <button onClick={jumpPrevUserMsg} title="跳转到上一条用户输入消息" disabled={userMsgIdx.length === 0}>
          ⤴ 用户输入
        </button>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={showSystem}
            onChange={(e) => setShowSystem(e.target.checked)}
          />
          系统消息
        </label>
        <label className="checkbox-label" title={hasSidechain ? '' : '该会话无 sidechain 记录'}>
          <input
            type="checkbox"
            checked={showSidechain}
            disabled={!hasSidechain}
            onChange={(e) => setShowSidechain(e.target.checked)}
          />
          子代理{!hasSidechain && '（无）'}
        </label>
        <button
          className={selectMode ? 'on' : ''}
          onClick={() => {
            setSelectMode(!selectMode);
            if (selectMode) setSelected(new Set());
          }}
        >
          ☑ 多选
        </button>
        <button onClick={handleFork}>🔀 分叉</button>
        <a href={api.exportUrl(proj, sessionId)} download>
          <button>⬇ 导出 MD</button>
        </a>
        <button onClick={handleArchive} title="移出主列表，归档页可恢复">
          📦 归档
        </button>
        <button className="danger" onClick={handleDelete}>
          🗑 删除
        </button>
      </div>
      <div className="chat-body" ref={bodyRef}>
        {loading && <div className="empty">加载中…</div>}
        {data && visible.length === 0 && <div className="empty">没有可显示的消息</div>}
        {visible.map(({ m, idx }) => (
          <div
            key={idx}
            data-mi={idx}
            className={`msg-row ${selectMode ? 'selectable' : ''} ${selected.has(idx) ? 'selected' : ''}`}
            onClick={selectMode ? () => toggleSelect(idx) : undefined}
          >
            {selectMode && (
              <input
                type="checkbox"
                className="msg-checkbox"
                checked={selected.has(idx)}
                onChange={() => toggleSelect(idx)}
                onClick={(e) => e.stopPropagation()}
              />
            )}
            <Message msg={m} />
          </div>
        ))}
        {data?.badLines > 0 && (
          <div className="sys-msg">（{data.badLines} 行无法解析，已跳过）</div>
        )}
      </div>
      {selectMode && (
        <div className="select-bar">
          <span className="count">已选 {selected.size} 条</span>
          <button onClick={() => setSelected(new Set(visible.map(({ idx }) => idx)))}>
            全选可见
          </button>
          <button onClick={() => setSelected(new Set())}>清空</button>
          <button onClick={handleExportSelected} disabled={selected.size === 0}>
            ⬇ 导出选中
          </button>
          <button
            onClick={() => {
              setSelectMode(false);
              setSelected(new Set());
            }}
          >
            ✕ 退出
          </button>
        </div>
      )}
    </div>
  );
}
