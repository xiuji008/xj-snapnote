import Konva from 'konva';
import type { Action, AnnotationDoc, CaptureResult, Mark, MarkGeom } from '../../shared/types';

const ACTION_LABELS: Record<Action, string> = {
  change: '修改',
  add: '新增',
  remove: '删除',
  replace: '替换',
  note: '说明',
};

function pad(n: number) {
  return String(n).padStart(2, '0');
}

function formatCreatedAt(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知时间';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function buildDoc(
  capture: CaptureResult,
  marks: Mark[],
  overrides?: { id?: string; createdAt?: string; pageDescription?: string },
): AnnotationDoc {
  const now = new Date();
  const id =
    overrides?.id ||
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return {
    version: 1,
    id,
    createdAt: overrides?.createdAt || now.toISOString(),
    pageDescription: overrides?.pageDescription || '',
    source: {
      title: capture.sourceTitle,
      displayIndex: capture.displayIndex,
      scaleFactor: capture.scaleFactor,
      mode: capture.mode,
    },
    image: { file: 'shot.png', width: capture.width, height: capture.height },
    marks: (() => {
      let no = 0;
      return marks.map((mark) =>
        mark.geom.kind === 'write' ? { ...mark, no: 0 } : { ...mark, no: ++no },
      );
    })(),
  };
}

/** 把本地绝对路径转成 Markdown 图片链接：统一正斜杠，含空格/括号时用尖括号包裹 */
function toMarkdownImagePath(imagePath: string) {
  const normalized = imagePath.replace(/\\/g, '/');
  return /[\s()]/.test(normalized) ? `<${normalized}>` : normalized;
}

export function buildMarkdown(doc: AnnotationDoc, absoluteImagePath?: string) {
  const imageRef = absoluteImagePath ? toMarkdownImagePath(absoluteImagePath) : './shot.png';
  const lines = [`# 修改说明 · ${formatCreatedAt(doc.createdAt)}`, ''];
  if (doc.pageDescription?.trim()) {
    lines.push(`> 页面说明：${doc.pageDescription.trim()}`, '');
  }
  lines.push(
    `![界面截图](${imageRef})`,
    '',
    '请按编号修改：',
    '',
  );
  for (const mark of doc.marks) {
    if (mark.geom.kind === 'write') continue;
    lines.push(`${mark.no}. 【${ACTION_LABELS[mark.action] || '修改'}】${mark.detail || '（未填写说明）'}`);
  }
  return lines.join('\n');
}

export function badgePosition(geom: MarkGeom) {
  switch (geom.kind) {
    case 'rect':
      return { x: geom.x, y: geom.y };
    case 'arrow':
      return { x: geom.x1, y: geom.y1 };
    case 'pen':
      return geom.points[0] || { x: 0, y: 0 };
    case 'text':
      return { x: geom.x, y: geom.y };
    case 'write':
      return { x: geom.x, y: geom.y };
  }
}

/** 写字内容换行宽度（图片坐标），编辑视图与导出共用，保证所见即所得 */
export function writeTextWidth(fontSize: number) {
  return Math.max(220, Math.round(fontSize * 12));
}

/** 估算文字在给定宽度下占用的行数（中英文混排按平均字宽粗算） */
function estimateLineCount(text: string, fontSize: number, width: number) {
  const charWidth = Math.max(1, fontSize * 0.9);
  const perLine = Math.max(1, Math.floor(width / charWidth));
  return text.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
}

/** 返回标注在图片坐标下的外接矩形，用于把说明弹框放到图形下方而不遮盖图形 */
export function markBounds(geom: MarkGeom) {
  switch (geom.kind) {
    case 'rect': {
      const left = Math.min(geom.x, geom.x + geom.w);
      const top = Math.min(geom.y, geom.y + geom.h);
      return { left, top, right: left + Math.abs(geom.w), bottom: top + Math.abs(geom.h) };
    }
    case 'arrow':
      return {
        left: Math.min(geom.x1, geom.x2),
        top: Math.min(geom.y1, geom.y2),
        right: Math.max(geom.x1, geom.x2),
        bottom: Math.max(geom.y1, geom.y2),
      };
    case 'pen': {
      if (!geom.points.length) return { left: 0, top: 0, right: 0, bottom: 0 };
      const xs = geom.points.map((p) => p.x);
      const ys = geom.points.map((p) => p.y);
      return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
    }
    case 'text': {
      const fontSize = 22;
      const width = writeTextWidth(fontSize);
      const height = estimateLineCount(geom.text || '文字', fontSize, width) * fontSize * 1.3;
      return { left: geom.x, top: geom.y, right: geom.x + width, bottom: geom.y + height };
    }
    case 'write': {
      const width = writeTextWidth(geom.fontSize);
      const height = estimateLineCount(geom.text, geom.fontSize, width) * geom.fontSize * 1.3;
      return { left: geom.x, top: geom.y, right: geom.x + width, bottom: geom.y + height };
    }
  }
}

/** 编号徽标尺寸随线宽增大，让更宽的线宽在编号上也能体现出来 */
export function badgeMetrics(strokeWidth: number) {
  const radius = Math.round(10 + strokeWidth * 1.2);
  const fontSize = Math.max(12, Math.round(radius * 0.9));
  return { radius, fontSize };
}

/** 箭头头部尺寸随线宽增大，保持与更宽的线协调 */
export function arrowPointer(strokeWidth: number) {
  return {
    pointerLength: 10 + strokeWidth * 1.5,
    pointerWidth: 8 + strokeWidth,
  };
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('截图加载失败'));
    image.src = dataUrl;
  });
}

function addMarkToLayer(layer: Konva.Layer, mark: Mark, showBadges: boolean) {
  const color = mark.style.color;
  const strokeWidth = mark.style.strokeWidth;
  const common = { stroke: color, strokeWidth, lineJoin: 'round' as const, lineCap: 'round' as const };

  if (mark.geom.kind === 'rect') {
    const g = mark.geom;
    if (g.shape === 'ellipse') {
      layer.add(
        new Konva.Ellipse({
          x: g.x + g.w / 2,
          y: g.y + g.h / 2,
          radiusX: Math.abs(g.w / 2),
          radiusY: Math.abs(g.h / 2),
          fill: color + '22',
          ...common,
          listening: false,
        }),
      );
    } else {
      layer.add(
        new Konva.Rect({
          x: g.x,
          y: g.y,
          width: g.w,
          height: g.h,
          fill: color + '22',
          ...common,
          listening: false,
        }),
      );
    }
  } else if (mark.geom.kind === 'arrow') {
    const g = mark.geom;
    layer.add(
      new Konva.Arrow({
        points: [g.x1, g.y1, g.x2, g.y2],
        fill: color,
        ...arrowPointer(strokeWidth),
        ...common,
        listening: false,
      }),
    );
  } else if (mark.geom.kind === 'pen') {
    layer.add(
      new Konva.Line({
        points: mark.geom.points.flatMap((p) => [p.x, p.y]),
        tension: 0.35,
        ...common,
        listening: false,
      }),
    );
  } else if (mark.geom.kind === 'text') {
    layer.add(
      new Konva.Text({
        x: mark.geom.x,
        y: mark.geom.y,
        text: mark.geom.text,
        fill: color,
        fontSize: 18,
        fontStyle: 'bold',
        listening: false,
      }),
    );
  } else {
    const g = mark.geom;
    layer.add(
      new Konva.Text({
        x: g.x,
        y: g.y,
        width: writeTextWidth(g.fontSize),
        text: g.text,
        fill: color,
        fontSize: g.fontSize,
        fontStyle: 'bold',
        lineHeight: 1.3,
        wrap: 'word',
        padding: 2,
        shadowColor: 'rgba(255,255,255,0.9)',
        shadowBlur: 4,
        shadowOpacity: 1,
        listening: false,
      }),
    );
  }

  if (!showBadges || mark.geom.kind === 'write') return;
  const pos = badgePosition(mark.geom);
  const { radius, fontSize } = badgeMetrics(strokeWidth);
  const badge = new Konva.Group({ x: pos.x, y: pos.y, listening: false });
  badge.add(new Konva.Circle({ x: -radius, y: -radius, radius, fill: color, stroke: '#fff', strokeWidth: 2 }));
  badge.add(
    new Konva.Text({
      x: -radius,
      y: -radius,
      width: radius * 2,
      height: radius * 2,
      text: String(mark.no),
      fontSize,
      fontStyle: 'bold',
      fill: '#fff',
      align: 'center',
      verticalAlign: 'middle',
    }),
  );
  layer.add(badge);
}

export async function renderAnnotatedPng(
  imageDataUrl: string,
  marks: Mark[],
  width: number,
  height: number,
  showBadges: boolean,
): Promise<string> {
  const image = await loadImage(imageDataUrl);
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-99999px';
  container.style.top = '-99999px';
  document.body.appendChild(container);

  const stage = new Konva.Stage({ container, width, height });
  const layer = new Konva.Layer();
  stage.add(layer);
  layer.add(new Konva.Image({ image, width, height, listening: false }));
  marks.forEach((mark) => addMarkToLayer(layer, mark, showBadges));
  layer.draw();

  const dataUrl = stage.toDataURL({ pixelRatio: 1 });
  stage.destroy();
  container.remove();
  return dataUrl;
}
