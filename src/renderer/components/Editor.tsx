import Konva from 'konva';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Arrow,
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
} from 'react-konva';
import { STROKE_WIDTHS, type Action, type AnnotationDoc, type Mark, type MarkGeom } from '../../shared/types';
import { useEditorStore, type Tool } from '../store/markStore';
import { arrowPointer, badgeMetrics, badgePosition, buildDoc, buildMarkdown, markBounds, renderAnnotatedPng, writeTextWidth } from '../utils/render';
import MarkList from './MarkList';
import Toolbar from './Toolbar';
import '../styles.css';

type Draft = {
  tool: Exclude<Tool, 'write'>;
  start: { x: number; y: number };
  current: { x: number; y: number };
  points?: Array<{ x: number; y: number }>;
};

const ACTIONS: Array<{ id: Action; label: string }> = [
  { id: 'change', label: '修改' },
  { id: 'add', label: '新增' },
  { id: 'remove', label: '删除' },
  { id: 'replace', label: '替换' },
  { id: 'note', label: '说明' },
];

const COLORS = ['#FF4D4F', '#1677FF', '#52C41A', '#FA8C16', '#FAAD14'];

function makeId() {
  return `m_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function withAlpha(hex: string, alpha: number) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function shiftGeom(geom: MarkGeom, dx: number, dy: number): MarkGeom {
  switch (geom.kind) {
    case 'rect':
      return { ...geom, x: geom.x + dx, y: geom.y + dy };
    case 'arrow':
      return {
        ...geom,
        x1: geom.x1 + dx,
        y1: geom.y1 + dy,
        x2: geom.x2 + dx,
        y2: geom.y2 + dy,
      };
    case 'pen':
      return { ...geom, points: geom.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
    case 'text':
      return { ...geom, x: geom.x + dx, y: geom.y + dy };
    case 'write':
      return { ...geom, x: geom.x + dx, y: geom.y + dy };
  }
}

function Badge({ mark }: { mark: Mark }) {
  const p = badgePosition(mark.geom);
  const { radius, fontSize } = badgeMetrics(mark.style.strokeWidth);
  return (
    <Group x={p.x} y={p.y}>
      <Circle radius={radius} fill={mark.style.color} stroke="#fff" strokeWidth={2} />
      <Text
        x={-radius}
        y={-radius}
        width={radius * 2}
        height={radius * 2}
        text={String(mark.no)}
        fontSize={fontSize}
        fontStyle="bold"
        fill="#fff"
        align="center"
        verticalAlign="middle"
      />
    </Group>
  );
}

type MarkNodeProps = {
  mark: Mark;
  selected: boolean;
  onSelect: (id: string) => void;
  onDragEnd: (id: string, dx: number, dy: number) => void;
  onEditText: (id: string) => void;
};

function MarkNode({ mark, selected, onSelect, onDragEnd, onEditText }: MarkNodeProps) {
  const { color, strokeWidth } = mark.style;
  const common = {
    stroke: color,
    strokeWidth: selected ? strokeWidth + 2 : strokeWidth,
    hitStrokeWidth: 12,
  };

  let shape;
  switch (mark.geom.kind) {
    case 'rect': {
      const g = mark.geom;
      shape =
        g.shape === 'ellipse' ? (
          <Ellipse
            x={g.x + g.w / 2}
            y={g.y + g.h / 2}
            radiusX={Math.abs(g.w / 2)}
            radiusY={Math.abs(g.h / 2)}
            fill={withAlpha(color, 0.12)}
            {...common}
          />
        ) : (
          <Rect x={g.x} y={g.y} width={g.w} height={g.h} fill={withAlpha(color, 0.12)} {...common} />
        );
      break;
    }
    case 'arrow': {
      const g = mark.geom;
      shape = (
        <Arrow
          points={[g.x1, g.y1, g.x2, g.y2]}
          fill={color}
          {...arrowPointer(strokeWidth)}
          {...common}
        />
      );
      break;
    }
    case 'pen': {
      const g = mark.geom;
      shape = (
        <Line
          points={g.points.flatMap((p) => [p.x, p.y])}
          tension={0.4}
          lineCap="round"
          lineJoin="round"
          {...common}
        />
      );
      break;
    }
    case 'text': {
      const g = mark.geom;
      shape = (
        <Text x={g.x} y={g.y} text={g.text || '文字'} fill={color} fontSize={22} fontStyle="bold" />
      );
      break;
    }
    case 'write': {
      const g = mark.geom;
      shape = (
        <Text
          x={g.x}
          y={g.y}
          width={writeTextWidth(g.fontSize)}
          text={g.text}
          fill={color}
          fontSize={g.fontSize}
          fontStyle="bold"
          lineHeight={1.3}
          wrap="word"
          padding={2}
          shadowColor="rgba(255,255,255,0.9)"
          shadowBlur={4}
          shadowOpacity={1}
        />
      );
      break;
    }
  }

  const isWrite = mark.geom.kind === 'write';
  return (
    <Group
      draggable
      onClick={() => {
        if (isWrite) return onEditText(mark.id);
        onSelect(mark.id);
      }}
      onTap={() => {
        if (isWrite) return onEditText(mark.id);
        onSelect(mark.id);
      }}
      onDragEnd={(event: Konva.KonvaEventObject<DragEvent>) => {
        const node = event.target;
        const dx = node.x();
        const dy = node.y();
        node.position({ x: 0, y: 0 });
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) onDragEnd(mark.id, dx, dy);
      }}
    >
      {shape}
      {!isWrite && <Badge mark={mark} />}
    </Group>
  );
}

function DraftShape({ draft, shape, color, strokeWidth }: { draft: Draft; shape: 'rect' | 'ellipse'; color: string; strokeWidth: number }) {
  const { tool, start, current, points } = draft;
  const common = { stroke: color, strokeWidth, dash: [6, 4], fill: withAlpha(color, 0.08) };

  if (tool === 'rect') {
    const x = Math.min(start.x, current.x);
    const y = Math.min(start.y, current.y);
    const w = Math.abs(current.x - start.x);
    const h = Math.abs(current.y - start.y);
    return shape === 'ellipse' ? (
      <Ellipse x={x + w / 2} y={y + h / 2} radiusX={w / 2} radiusY={h / 2} {...common} />
    ) : (
      <Rect x={x} y={y} width={w} height={h} {...common} />
    );
  }
  if (tool === 'arrow') {
    return (
      <Arrow
        points={[start.x, start.y, current.x, current.y]}
        fill={color}
        {...arrowPointer(strokeWidth)}
        stroke={color}
        strokeWidth={strokeWidth}
        dash={[6, 4]}
      />
    );
  }
  if (points && points.length > 1) {
    return (
      <Line
        points={points.flatMap((p) => [p.x, p.y])}
        stroke={color}
        strokeWidth={strokeWidth}
        tension={0.4}
        lineCap="round"
        dash={[6, 4]}
      />
    );
  }
  return null;
}

export default function Editor() {
  const store = useEditorStore();
  const {
    capture,
    imageDataUrl,
    docMeta,
    pageDescription,
    marks,
    selectedId,
    noteEditorId,
    tool,
    shape,
    color,
    strokeWidth,
    settings,
    library,
    historyOpen,
    settingsOpen,
    toast,
    past,
    future,
    setSettings,
    setCapture,
    setHistoryOpen,
    setSettingsOpen,
    setLibrary,
    setToast,
  } = store;

  const canvasHostRef = useRef<HTMLDivElement>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [hostSize, setHostSize] = useState({ width: 900, height: 600 });
  const [lastDoc, setLastDoc] = useState<AnnotationDoc | null>(null);
  const [settingsDraft, setSettingsDraft] = useState(settings);

  useEffect(() => {
    Promise.all([
      window.snapnote.getPendingCapture(),
      window.snapnote.getSettings(),
      window.snapnote.getStartupPanel(),
    ])
      .then(([pending, loadedSettings, panel]) => {
        setSettings(loadedSettings);
        if (pending) {
          setCapture(pending);
          void window.snapnote.clearPendingCapture();
        } else if (panel === 'history') {
          setHistoryOpen(true);
        } else if (panel === 'settings') {
          // 仅当托盘/菜单明确要求时才展开设置页；双击启动保持标注主界面
          setSettingsOpen(true);
        }
      })
      .catch(() => undefined);
  }, []);

  useEffect(() =>
    window.snapnote.onOpenPanel((panel) => {
      if (panel === 'settings') {
        setHistoryOpen(false);
        setSettingsOpen(true);
      } else {
        setSettingsOpen(false);
        setHistoryOpen(true);
      }
    }),
  []);

  useEffect(
    () =>
      window.snapnote.onNewCapture((capture) => {
        setCapture(capture);
        setLastDoc(null);
        setToast(null);
        // 新截图到来时回到标注主界面，别让设置/历史抽屉挡住画布
        setSettingsOpen(false);
        setHistoryOpen(false);
      }),
    [],
  );

  useEffect(() => {
    if (!imageDataUrl) {
      setImage(null);
      return;
    }
    const img = new window.Image();
    img.onload = () => setImage(img);
    img.src = imageDataUrl;
  }, [imageDataUrl]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;
    const update = () => setHostSize({ width: host.clientWidth, height: host.clientHeight });
    update();
    const observer = new ResizeObserver(update);
    observer.observe(host);
    return () => observer.disconnect();
  }, [capture]);

  useEffect(() => {
    if (historyOpen) {
      window.snapnote.listLibrary().then(setLibrary).catch(() => undefined);
    }
  }, [historyOpen]);

  useEffect(() => {
    setSettingsDraft(settings);
  }, [settingsOpen, settings]);

  // 切换工具时丢弃未完成的草稿，避免残留的 DraftShape 盖在标注上吞掉点击
  useEffect(() => {
    setDraft(null);
  }, [tool]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 7000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const scale = useMemo(() => {
    if (!capture) return 1;
    const availableWidth = Math.max(200, hostSize.width - 32);
    const availableHeight = Math.max(200, hostSize.height - 32);
    return Math.min(availableWidth / capture.width, availableHeight / capture.height, 1);
  }, [capture, hostSize]);

  const noteMark = useMemo(
    () => marks.find((mark) => mark.id === noteEditorId) || null,
    [marks, noteEditorId],
  );
  const unfilledCount = marks.filter(
    (mark) => mark.geom.kind !== 'write' && !mark.detail.trim(),
  ).length;

  function pointerToImage(stage: Konva.Stage | null) {
    const p = stage?.getPointerPosition();
    if (!p) return null;
    return { x: Math.round(p.x / scale), y: Math.round(p.y / scale) };
  }

  function startMark(type: Mark['type'], geom: MarkGeom, detail = '') {
    const mark: Mark = {
      id: makeId(),
      no: marks.length + 1,
      type,
      action: 'change',
      detail,
      geom,
      style: { color, strokeWidth },
    };
    store.addMark(mark);
    store.openNoteEditor(mark.id);
  }

  function handleStageDown(event: Konva.KonvaEventObject<MouseEvent>) {
    if (event.target !== event.target.getStage()) return;
    const pos = pointerToImage(event.target.getStage());
    if (!pos) return;

    if (tool === 'write') {
      const mark: Mark = {
        id: makeId(),
        no: 0,
        type: 'write',
        action: 'note',
        detail: '',
        geom: { kind: 'write', x: pos.x, y: pos.y, text: '文字', fontSize: 24 },
        style: { color, strokeWidth },
      };
      store.addMark(mark);
      store.openNoteEditor(mark.id);
      return;
    }
    setDraft({ tool, start: pos, current: pos, points: tool === 'pen' ? [pos] : undefined });
  }

  function handleStageMove(event: Konva.KonvaEventObject<MouseEvent>) {
    if (!draft) return;
    const pos = pointerToImage(event.target.getStage());
    if (!pos) return;
    if (draft.tool === 'pen') {
      const points = draft.points || [];
      const last = points[points.length - 1];
      if (last && Math.hypot(pos.x - last.x, pos.y - last.y) < 4) return;
      setDraft({ ...draft, current: pos, points: [...points, pos] });
    } else {
      setDraft({ ...draft, current: pos });
    }
  }

  function handleStageUp() {
    if (!draft) return;
    const { start: s, current: c } = draft;
    if (draft.tool === 'rect') {
      const w = Math.abs(c.x - s.x);
      const h = Math.abs(c.y - s.y);
      if (w >= 4 && h >= 4) {
        startMark('rect', {
          kind: 'rect',
          x: Math.min(s.x, c.x),
          y: Math.min(s.y, c.y),
          w,
          h,
          shape,
        });
      }
    } else if (draft.tool === 'arrow') {
      if (Math.hypot(c.x - s.x, c.y - s.y) >= 4) {
        startMark('arrow', { kind: 'arrow', x1: s.x, y1: s.y, x2: c.x, y2: c.y });
      }
    } else if (draft.points && draft.points.length > 1) {
      startMark('pen', { kind: 'pen', points: draft.points });
    }
    setDraft(null);
  }

  async function finish() {
    if (!capture || !imageDataUrl) return;
    try {
      const doc = buildDoc(capture, marks, { ...(docMeta || {}), pageDescription });
      const annotated = await renderAnnotatedPng(
        imageDataUrl,
        doc.marks,
        capture.width,
        capture.height,
        !settings.hideBadgesOnExport,
      );
      const imagePath = await window.snapnote.saveHistory({
        doc,
        annotatedPngDataUrl: annotated,
        originalPngDataUrl: imageDataUrl,
      });
      await window.snapnote.writeClipboardText(buildMarkdown(doc, imagePath));
      setLastDoc(doc);
      setToast({
        message: '已复制说明，并保存到历史',
        actions: [
          {
            label: '复制图片',
            onClick: () => {
              void window.snapnote.writeClipboardImage(annotated);
              setToast({ message: '已复制带标注图片' });
            },
          },
          {
            label: '保存文件夹',
            onClick: async () => {
              const dir = await window.snapnote.saveExport({
                dir: '',
                doc,
                annotatedPngDataUrl: annotated,
                originalPngDataUrl: imageDataUrl,
              });
              setToast({ message: dir ? `已保存到 ${dir}` : '已取消保存' });
            },
          },
        ],
      });
    } catch (error) {
      setToast({ message: `完成失败：${error instanceof Error ? error.message : String(error)}` });
    }
  }

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key === 'Enter') {
        event.preventDefault();
        void finish();
        return;
      }
      const tag = (event.target as HTMLElement)?.tagName;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        if (event.shiftKey) store.redo();
        else store.undo();
      }
      if (event.key === 'Delete' && selectedId) store.removeMark(selectedId);
      if (event.key === 'Escape') store.openNoteEditor(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  async function openHistoryItem(id: string) {
    const doc = await window.snapnote.openMark(id);
    if (!doc) {
      setToast({ message: '打开失败：找不到历史文件' });
      return;
    }
    store.loadDoc(doc);
    setLastDoc(doc);
    store.setHistoryOpen(false);
  }

  const noteStyle = useMemo(() => {
    if (!noteMark || !capture) return undefined;

    // Stage 在 canvas-host 中居中，图片坐标需加上居中偏移才是弹框的绝对坐标
    const stageWidth = capture.width * scale;
    const stageHeight = capture.height * scale;
    const offsetX = Math.max(0, (hostSize.width - stageWidth) / 2);
    const offsetY = Math.max(0, (hostSize.height - stageHeight) / 2);

    const bounds = markBounds(noteMark.geom);
    const shapeLeft = offsetX + bounds.left * scale;
    const shapeRight = offsetX + bounds.right * scale;
    const shapeTop = offsetY + bounds.top * scale;
    const shapeBottom = offsetY + bounds.bottom * scale;

    const popWidth = 300;
    const popHeight = noteMark.geom.kind === 'write' ? 190 : 220;
    const margin = 12;
    const gap = 12;

    // 水平方向居中对齐图形，并夹在可视区域内
    let left = (shapeLeft + shapeRight) / 2 - popWidth / 2;
    left = Math.max(margin, Math.min(hostSize.width - popWidth - margin, left));

    // 垂直方向优先放在图形底部；下方空间不够则翻到上方，始终不遮盖箭头/框
    let top = shapeBottom + gap;
    if (top + popHeight > hostSize.height - margin) {
      const above = shapeTop - gap - popHeight;
      if (above >= margin) top = above;
    }
    top = Math.max(margin, Math.min(hostSize.height - popHeight - margin, top));

    return { left, top };
  }, [noteMark, capture, scale, hostSize]);

  return (
    <div className="editor-shell">
      <header className="editor-header">
        <div className="brand">
          <img className="brand-mark" src="./logo.svg" alt="SnapNote" />
          <span>SnapNote</span>
        </div>
        <div className="header-actions">
          <button onClick={() => window.snapnote.startCapture()}>重新截取</button>
          <button
            disabled={!capture}
            onClick={() => {
              store.reset();
              setLastDoc(null);
              setToast(null);
            }}
          >
            取消本次截图
          </button>
          <button onClick={() => store.setHistoryOpen(!historyOpen)}>历史</button>
          <button onClick={() => store.setSettingsOpen(!settingsOpen)}>设置</button>
        </div>
      </header>

      <div className="editor-body">
        <main className="canvas-area">
          <Toolbar />
          <div className="canvas-host" ref={canvasHostRef}>
            {!capture || !image ? (
              <div className="canvas-empty">
                <div className="empty-illustration">📷</div>
                <div>还没有截图</div>
                <button className="primary" onClick={() => window.snapnote.startCapture()}>
                  开始截取
                </button>
              </div>
            ) : (
              <>
                <Stage
                  width={capture.width * scale}
                  height={capture.height * scale}
                  onMouseDown={handleStageDown}
                  onMouseMove={handleStageMove}
                  onMouseUp={handleStageUp}
                  onTouchStart={handleStageDown as never}
                  onTouchMove={handleStageMove as never}
                  onTouchEnd={handleStageUp as never}
                >
                  <Layer scaleX={scale} scaleY={scale}>
                    {/* 背景图铺满画布，必须关闭命中检测，否则它会吞掉所有鼠标事件，
                        导致 Stage 的 onMouseDown 收不到「空白处」点击，无法框选/添加文字 */}
                    <KonvaImage
                      image={image}
                      width={capture.width}
                      height={capture.height}
                      listening={false}
                    />
                    {marks.map((mark) => (
                      <MarkNode
                        key={mark.id}
                        mark={mark}
                        selected={selectedId === mark.id}
                        onSelect={store.selectMark}
                        onEditText={store.openNoteEditor}
                        onDragEnd={(id, dx, dy) =>
                          store.updateMark(id, { geom: shiftGeom(marks.find((m) => m.id === id)!.geom, dx, dy) }, true)
                        }
                      />
                    ))}
                    {draft && (
                      <DraftShape draft={draft} shape={shape} color={color} strokeWidth={strokeWidth} />
                    )}
                  </Layer>
                </Stage>

                {noteMark && noteStyle && (
                  <div className="note-popover" style={noteStyle}>
                    {noteMark.geom.kind === 'write' ? (
                      <>
                        <div className="note-head">
                          <strong>在图片上写字</strong>
                          <button onClick={() => store.openNoteEditor(null)}>关闭</button>
                        </div>
                        <textarea
                          autoFocus
                          rows={2}
                          className="write-text-input"
                          placeholder="输入要写在图片上的文字，可换行"
                          value={noteMark.geom.text}
                          onChange={(e) =>
                            store.updateMark(noteMark.id, {
                              geom: { ...noteMark.geom, text: e.target.value } as typeof noteMark.geom,
                            })
                          }
                        />
                        <div className="write-size-row">
                          <span>字号</span>
                          {[16, 20, 24, 32, 48].map((size) => (
                            <button
                              key={size}
                              className={`write-size ${noteMark.geom.kind === 'write' && noteMark.geom.fontSize === size ? 'active' : ''}`}
                              onClick={() =>
                                store.updateMark(noteMark.id, {
                                  geom: { ...noteMark.geom, fontSize: size } as typeof noteMark.geom,
                                })
                              }
                            >
                              {size}
                            </button>
                          ))}
                        </div>
                        <div className="note-foot">
                          <span>文字画在图片上，可换行、可拖动</span>
                          <button
                            className="primary small"
                            onClick={() => store.openNoteEditor(null)}
                          >
                            完成
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="note-head">
                          <span className="mark-no" style={{ background: noteMark.style.color }}>
                            {noteMark.no}
                          </span>
                          <strong>写一句修改说明</strong>
                          <button onClick={() => store.openNoteEditor(null)}>关闭</button>
                        </div>
                        <div className="action-chips">
                          {ACTIONS.map((action) => (
                            <button
                              key={action.id}
                              className={noteMark.action === action.id ? 'active' : ''}
                              onClick={() => store.updateMark(noteMark.id, { action: action.id }, true)}
                            >
                              {action.label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          autoFocus
                          rows={3}
                          placeholder="例如：改成圆角 8px、主色蓝"
                          value={noteMark.detail}
                          onChange={(e) => store.updateMark(noteMark.id, { detail: e.target.value })}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              const next = marks.find((m) => m.id !== noteMark.id && !m.detail.trim());
                              store.openNoteEditor(next?.id || null);
                            }
                          }}
                        />
                        <div className="note-foot">
                          <span>Enter 确认 · Shift+Enter 换行</span>
                          <button
                            className="primary small"
                            onClick={() => {
                              const next = marks.find((m) => m.id !== noteMark.id && !m.detail.trim());
                              store.openNoteEditor(next?.id || null);
                            }}
                          >
                            下一条
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </main>

        <MarkList />

        {historyOpen && (
          <div className="drawer-backdrop" onClick={() => store.setHistoryOpen(false)}>
            <aside className="drawer" onClick={(e) => e.stopPropagation()}>
              <div className="drawer-head">
                <h2>历史</h2>
                <button onClick={() => store.setHistoryOpen(false)}>关闭</button>
              </div>
              <div className="drawer-body">
                {library.length === 0 && <div className="empty-hint">还没有历史记录。</div>}
                {library.map((item) => (
                  <div key={item.id} className="history-card">
                    {item.thumbnailDataUrl ? (
                      <img src={item.thumbnailDataUrl} alt="" />
                    ) : (
                      <div className="history-thumb-placeholder" />
                    )}
                    <div className="history-info">
                      <strong>{new Date(item.createdAt).toLocaleString('zh-CN', { hour12: false })}</strong>
                      <span>{item.markCount} 条标注 · {item.firstDetail || '未写说明'}</span>
                      <div className="history-actions">
                        <button onClick={() => void openHistoryItem(item.id)}>打开</button>
                        <button onClick={() => window.snapnote.showItemInFolder(item.dir)}>显示</button>
                        <button
                          onClick={() => {
                            void window.snapnote.deleteMark(item.id).then(() =>
                              window.snapnote.listLibrary().then(setLibrary),
                            );
                          }}
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </aside>
          </div>
        )}

        {settingsOpen && (
          <div className="drawer-backdrop" onClick={() => store.setSettingsOpen(false)}>
            <aside className="drawer" onClick={(e) => e.stopPropagation()}>
              <div className="drawer-head">
                <h2>设置</h2>
                <button onClick={() => store.setSettingsOpen(false)}>关闭</button>
              </div>
              <div className="drawer-body settings-body">
                <label>
                  全局热键
                  <input
                    value={settingsDraft.hotkey}
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, hotkey: e.target.value })}
                  />
                </label>
                <label>
                  默认保存目录
                  <input
                    value={settingsDraft.saveDir}
                    placeholder="留空则保存时选择"
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, saveDir: e.target.value })}
                  />
                </label>
                <label>
                  图片默认保存地址
                  <input
                    value={settingsDraft.imageDir}
                    placeholder="留空则用默认历史目录"
                    onChange={(e) => setSettingsDraft({ ...settingsDraft, imageDir: e.target.value })}
                  />
                </label>
                <div>
                  <div className="field-label">默认颜色</div>
                  <div className="action-chips">
                    {COLORS.map((c) => (
                      <button
                        key={c}
                        className={`color-dot ${settingsDraft.color === c ? 'active' : ''}`}
                        style={{ background: c }}
                        onClick={() => setSettingsDraft({ ...settingsDraft, color: c })}
                      />
                    ))}
                  </div>
                </div>
                <label>
                  默认线宽
                  <select
                    value={settingsDraft.strokeWidth}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, strokeWidth: Number(e.target.value) })
                    }
                  >
                    {STROKE_WIDTHS.map((w) => (
                      <option key={w} value={w}>{w}px</option>
                    ))}
                  </select>
                </label>
                <label className="checkbox-row">
                  <input
                    type="checkbox"
                    checked={settingsDraft.hideBadgesOnExport}
                    onChange={(e) =>
                      setSettingsDraft({ ...settingsDraft, hideBadgesOnExport: e.target.checked })
                    }
                  />
                  导出 PNG 时隐藏编号
                </label>
                <button
                  className="primary"
                  onClick={() => {
                    store.setSettings(settingsDraft);
                    void window.snapnote.setSettings(settingsDraft);
                    store.setSettingsOpen(false);
                  }}
                >
                  保存设置
                </button>
              </div>
            </aside>
          </div>
        )}
      </div>

      <footer className="editor-footer">
        <span className={unfilledCount ? 'footer-warn' : ''}>
          {unfilledCount ? `${unfilledCount} 条未写说明` : '说明已填完'}
        </span>
        <div className="footer-actions">
          <button disabled={!past.length} onClick={store.undo}>撤销</button>
          <button disabled={!future.length} onClick={store.redo}>重做</button>
          <button className="primary" onClick={() => void finish()}>完成并复制</button>
        </div>
      </footer>

      {toast && (
        <div className="toast">
          <span>{toast.message}</span>
          {toast.actions?.map((action) => (
            <button key={action.label} onClick={action.onClick}>{action.label}</button>
          ))}
          <button onClick={() => setToast(null)}>关闭</button>
        </div>
      )}

      {lastDoc && <span className="sr-only">最后保存：{lastDoc.id}</span>}
    </div>
  );
}
