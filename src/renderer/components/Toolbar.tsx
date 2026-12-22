import { STROKE_WIDTHS } from '../../shared/types';
import type { Tool } from '../store/markStore';
import { useEditorStore } from '../store/markStore';
import '../styles.css';

const TOOLS: Array<{ id: Tool; label: string }> = [
  { id: 'rect', label: '框' },
  { id: 'arrow', label: '箭头' },
  { id: 'pen', label: '画笔' },
  { id: 'write', label: '写字' },
];

const COLORS = ['#FF4D4F', '#1677FF', '#52C41A', '#FA8C16', '#FAAD14'];

export default function Toolbar() {
  const { tool, setTool, shape, setShape, color, setColor, strokeWidth, setStrokeWidth } =
    useEditorStore();

  return (
    <div className="toolbar">
      <div className="toolbar-group">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            className={`tool-button ${tool === item.id ? 'active' : ''}`}
            onClick={() => setTool(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tool === 'rect' && (
        <div className="toolbar-group">
          <button
            className={`tool-button small ${shape === 'rect' ? 'active' : ''}`}
            onClick={() => setShape('rect')}
          >
            方框
          </button>
          <button
            className={`tool-button small ${shape === 'ellipse' ? 'active' : ''}`}
            onClick={() => setShape('ellipse')}
          >
            圆框
          </button>
        </div>
      )}

      <div className="toolbar-group colors">
        {COLORS.map((item) => (
          <button
            key={item}
            className={`color-dot ${color === item ? 'active' : ''}`}
            style={{ background: item }}
            title={item}
            onClick={() => setColor(item)}
          />
        ))}
      </div>

      <div className="toolbar-group stroke-widths">
        <span className="width-label">宽度</span>
        {STROKE_WIDTHS.map((width) => (
          <button
            key={width}
            className={`tool-button small ${strokeWidth === width ? 'active' : ''}`}
            onClick={() => setStrokeWidth(width)}
            title={`线宽 ${width}px（框、箭头、编号同步）`}
          >
            {width}px
          </button>
        ))}
      </div>

      <span className="toolbar-tip">快捷键是可选的，点按钮也能完成全部操作</span>
    </div>
  );
}
