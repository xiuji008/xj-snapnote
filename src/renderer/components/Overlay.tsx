import { useEffect, useMemo, useState } from 'react';
import type { CaptureSource, DisplayInfo, Rect } from '../../shared/types';
import { captureToResult, matchScreenSource } from '../utils/capture';
import '../styles.css';

type DisplayInfoBundle = {
  displays: DisplayInfo[];
  origin: { x: number; y: number };
  virtualBounds: Rect;
};

type Point = { x: number; y: number };
type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

// idle：未框选；drawing：正在拖拽框选；resizing：拖拉手柄调整大小；ready：选区已确定，等待对号确认
type Interaction =
  | { kind: 'idle' }
  | { kind: 'drawing'; start: Point; current: Point }
  | { kind: 'resizing'; handle: Handle; base: Rect; origin: Point; current: Point }
  | { kind: 'ready'; rect: Rect };

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];
const MIN_SIZE = 6;

function rectFromPoints(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y),
  };
}

/** 按被拖动的手柄调整选区边缘；handle 中的 n/s/e/w 决定哪几条边移动 */
function resizeRect(base: Rect, handle: Handle, dx: number, dy: number): Rect {
  let left = base.x;
  let top = base.y;
  let right = base.x + base.width;
  let bottom = base.y + base.height;

  if (handle.includes('w')) left += dx;
  if (handle.includes('e')) right += dx;
  if (handle.includes('n')) top += dy;
  if (handle.includes('s')) bottom += dy;

  if (right - left < MIN_SIZE) {
    if (handle.includes('w')) left = right - MIN_SIZE;
    else right = left + MIN_SIZE;
  }
  if (bottom - top < MIN_SIZE) {
    if (handle.includes('n')) top = bottom - MIN_SIZE;
    else bottom = top + MIN_SIZE;
  }

  return { x: left, y: top, width: right - left, height: bottom - top };
}

export default function Overlay() {
  const [info, setInfo] = useState<DisplayInfoBundle | null>(null);
  const [screens, setScreens] = useState<CaptureSource[]>([]);
  const [interaction, setInteraction] = useState<Interaction>({ kind: 'idle' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    Promise.all([
      window.snapnote.getDisplays(),
      window.snapnote.getCaptureSources({ types: ['screen'], thumbnailSize: { width: 16, height: 16 } }),
    ])
      .then(([displayInfo, screenSources]) => {
        setInfo(displayInfo);
        setScreens(screenSources);
      })
      .catch((e) => setError(String(e?.message || e)));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        window.snapnote.closeOverlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 框选 / 拉伸期间用窗口级监听，鼠标移出某个元素也不会丢失 move/up
  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      setInteraction((prev) => {
        if (prev.kind === 'drawing') {
          return { ...prev, current: { x: event.clientX, y: event.clientY } };
        }
        if (prev.kind === 'resizing') {
          return { ...prev, current: { x: event.clientX, y: event.clientY } };
        }
        return prev;
      });
    };
    const onUp = (event: MouseEvent) => {
      setInteraction((prev) => {
        if (prev.kind === 'drawing') {
          const rect = rectFromPoints(prev.start, { x: event.clientX, y: event.clientY });
          if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return { kind: 'idle' };
          return { kind: 'ready', rect };
        }
        if (prev.kind === 'resizing') {
          return {
            kind: 'ready',
            rect: resizeRect(
              prev.base,
              prev.handle,
              event.clientX - prev.origin.x,
              event.clientY - prev.origin.y,
            ),
          };
        }
        return prev;
      });
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, []);

  // 当前显示的选区：绘制中实时计算，拉伸中按手柄计算，确定后固定
  const displayRect = useMemo(() => {
    if (interaction.kind === 'drawing') {
      return rectFromPoints(interaction.start, interaction.current);
    }
    if (interaction.kind === 'resizing') {
      return resizeRect(
        interaction.base,
        interaction.handle,
        interaction.current.x - interaction.origin.x,
        interaction.current.y - interaction.origin.y,
      );
    }
    if (interaction.kind === 'ready') return interaction.rect;
    return null;
  }, [interaction]);

  const readyRect = interaction.kind === 'ready' ? interaction.rect : null;
  const showHandles = interaction.kind === 'ready' || interaction.kind === 'resizing';

  // 选区所在屏幕的缩放比例，用来在信息条里显示真实像素尺寸
  const selectionScale = useMemo(() => {
    if (!displayRect || !info) return 1;
    const vx = displayRect.x + info.origin.x + displayRect.width / 2;
    const vy = displayRect.y + info.origin.y + displayRect.height / 2;
    const display = info.displays.find(
      (d) =>
        vx >= d.bounds.x &&
        vx <= d.bounds.x + d.bounds.width &&
        vy >= d.bounds.y &&
        vy <= d.bounds.y + d.bounds.height,
    );
    return display?.scaleFactor ?? 1;
  }, [displayRect, info]);

  const toolbarBelow =
    displayRect != null && displayRect.y + displayRect.height + 64 < window.innerHeight;

  async function submit(
    sourceId: string,
    options: {
      crop?: Rect;
      frameBounds?: Rect;
      mode: 'region' | 'fullscreen';
      title?: string;
      displayIndex?: number;
      scaleFactor?: number;
    },
  ) {
    setBusy(true);
    setError('');
    try {
      const result = await captureToResult({
        sourceId,
        crop: options.crop,
        frameBounds: options.frameBounds,
        mode: options.mode,
        sourceTitle: options.title,
        displayIndex: options.displayIndex ?? 0,
        scaleFactor: options.scaleFactor ?? 1,
      });
      await window.snapnote.submitCapture(result);
    } catch (e) {
      setError(`截取失败：${e instanceof Error ? e.message : String(e)}`);
      setBusy(false);
    }
  }

  /** 点击对号：把选区换算成虚拟屏幕坐标后抓帧并交给编辑器标注 */
  function confirmRegion(rect: Rect) {
    if (!info || busy) return;
    const virtualRect: Rect = {
      x: rect.x + info.origin.x,
      y: rect.y + info.origin.y,
      width: rect.width,
      height: rect.height,
    };
    const center = {
      x: virtualRect.x + virtualRect.width / 2,
      y: virtualRect.y + virtualRect.height / 2,
    };
    const displayIndex = Math.max(
      0,
      info.displays.findIndex(
        (d) =>
          center.x >= d.bounds.x &&
          center.x <= d.bounds.x + d.bounds.width &&
          center.y >= d.bounds.y &&
          center.y <= d.bounds.y + d.bounds.height,
      ),
    );
    const display = info.displays[displayIndex];
    const source = matchScreenSource(screens, display, displayIndex);
    if (!source) {
      setError('未找到可用的屏幕截图源');
      return;
    }
    void submit(source.id, {
      crop: virtualRect,
      frameBounds: display.bounds,
      mode: 'region',
      title: display.label,
      displayIndex,
      scaleFactor: display.scaleFactor,
    });
  }

  function onRootMouseDown(event: React.MouseEvent) {
    if (busy || !info || event.button !== 0) return;
    setError('');
    const point = { x: event.clientX, y: event.clientY };
    setInteraction({ kind: 'drawing', start: point, current: point });
  }

  function beginResize(handle: Handle, event: React.MouseEvent) {
    if (busy || interaction.kind !== 'ready') return;
    event.stopPropagation();
    event.preventDefault();
    setError('');
    const point = { x: event.clientX, y: event.clientY };
    setInteraction({ kind: 'resizing', handle, base: interaction.rect, origin: point, current: point });
  }

  function captureFullscreen() {
    if (!info) return;
    const index = Math.max(
      0,
      info.displays.findIndex((d) => d.primary),
    );
    const display = info.displays[index];
    const source = matchScreenSource(screens, display, index);
    if (!source) {
      setError('未找到可用的屏幕截图源');
      return;
    }
    void submit(source.id, {
      crop: { ...display.bounds },
      frameBounds: display.bounds,
      mode: 'fullscreen',
      title: display.label,
      displayIndex: index,
      scaleFactor: display.scaleFactor,
    });
  }

  return (
    <div className="overlay-root" onMouseDown={onRootMouseDown}>
      {!displayRect && <div className="overlay-dim" />}

      {displayRect && (
        <div
          className="overlay-selection"
          style={{
            left: displayRect.x,
            top: displayRect.y,
            width: displayRect.width,
            height: displayRect.height,
          }}
        >
          {/* 透明选区：内部透出真实屏幕内容，外部用大范围阴影压暗（微信截图风格） */}
          <span className="overlay-selection-size">
            <strong>
              {Math.round(displayRect.width)} × {Math.round(displayRect.height)}
            </strong>
            {selectionScale !== 1 && (
              <small>
                实际 {Math.round(displayRect.width * selectionScale)} ×{' '}
                {Math.round(displayRect.height * selectionScale)} px
              </small>
            )}
          </span>

          {showHandles &&
            HANDLES.map((handle) => (
              <span
                key={handle}
                className={`resize-handle handle-${handle}`}
                onMouseDown={(event) => beginResize(handle, event)}
              />
            ))}

          {readyRect && (
            <div
              className="selection-toolbar"
              style={
                toolbarBelow
                  ? { top: 'calc(100% + 10px)' }
                  : { bottom: 'calc(100% + 10px)' }
              }
              onMouseDown={(event) => event.stopPropagation()}
            >
              <button
                className="sel-reset"
                disabled={busy}
                onClick={() => {
                  setError('');
                  setInteraction({ kind: 'idle' });
                }}
              >
                重选
              </button>
              <button
                className="sel-confirm"
                disabled={busy}
                onClick={() => confirmRegion(readyRect)}
                title="确认截取并进入标注"
              >
                ✓ 确定
              </button>
            </div>
          )}
        </div>
      )}

      <div className="overlay-hint" onMouseDown={(e) => e.stopPropagation()}>
        <span>拖拽框选后点 ✓ · 可拖拉调整 · 全屏截图 · Esc 取消</span>
        <button onClick={captureFullscreen} disabled={busy}>
          全屏
        </button>
        <button onClick={() => window.snapnote.closeOverlay()} disabled={busy}>
          取消
        </button>
      </div>

      {busy && <div className="overlay-busy">正在截取…</div>}
      {error && <div className="overlay-error">{error}</div>}
    </div>
  );
}
