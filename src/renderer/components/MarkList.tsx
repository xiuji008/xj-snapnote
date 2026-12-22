import type { Action } from '../../shared/types';
import { useEditorStore } from '../store/markStore';
import '../styles.css';

const ACTIONS: Array<{ id: Action; label: string }> = [
  { id: 'change', label: '修改' },
  { id: 'add', label: '新增' },
  { id: 'remove', label: '删除' },
  { id: 'replace', label: '替换' },
  { id: 'note', label: '说明' },
];

export default function MarkList() {
  const {
    pageDescription,
    setPageDescription,
    marks,
    selectedId,
    selectMark,
    openNoteEditor,
    updateMark,
    removeMark,
  } = useEditorStore();

  return (
    <aside className="mark-list">
      <div className="panel-heading">
        <span>说明清单</span>
        <span className="count-badge">{marks.length}</span>
      </div>

      <div className="page-desc">
        <label className="page-desc-label" htmlFor="page-description">页面说明</label>
        <textarea
          id="page-description"
          className="page-desc-input"
          rows={2}
          placeholder="这是什么页面？例如：订单详情页"
          value={pageDescription}
          onChange={(e) => setPageDescription(e.target.value)}
        />
        <div className="page-desc-hint">会写入 Markdown / JSON，告诉 AI 这张图是哪个页面</div>
      </div>

      {marks.length === 0 && (
        <div className="empty-hint">
          还没有标注。
          <br />
          拖一个框，写一句话。
        </div>
      )}

      <div className="mark-list-scroll">
        {marks.map((mark) => (
          <div
            key={mark.id}
            className={`mark-card ${selectedId === mark.id ? 'selected' : ''}`}
            onClick={() => selectMark(mark.id)}
          >
            <div className="mark-card-head">
              <span
                className={`mark-no ${mark.geom.kind === 'write' ? 'mark-no-write' : ''}`}
                style={{ background: mark.style.color }}
              >
                {mark.geom.kind === 'write' ? '字' : mark.no}
              </span>
              <select
                className="action-select"
                value={mark.action}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => updateMark(mark.id, { action: e.target.value as Action }, true)}
              >
                {ACTIONS.map((action) => (
                  <option key={action.id} value={action.id}>
                    {action.label}
                  </option>
                ))}
              </select>
              <button
                className="icon-button"
                title="删除"
                onClick={(e) => {
                  e.stopPropagation();
                  removeMark(mark.id);
                }}
              >
                删除
              </button>
            </div>
            <textarea
              className="mark-detail"
              rows={2}
              placeholder="写一句要怎么改…"
              value={mark.detail}
              onClick={(e) => e.stopPropagation()}
              onFocus={() => openNoteEditor(mark.id)}
              onChange={(e) => updateMark(mark.id, { detail: e.target.value })}
            />
          </div>
        ))}
      </div>
    </aside>
  );
}
