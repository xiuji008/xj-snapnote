import { createRoot } from 'react-dom/client';
import Editor from './components/Editor';
import Overlay from './components/Overlay';
import './styles.css';

const hash = window.location.hash.replace('#', '');
const isOverlay = hash === 'overlay';
const root = document.getElementById('root');

// 截图层是透明置顶窗口：给文档打标记，让 html/body 背景透明，
// 才能透出真实屏幕内容，在现有页面上直接框选，而不是看到一片空白。
if (isOverlay) {
  document.documentElement.classList.add('overlay-mode');
  document.body.classList.add('overlay-mode');
}

if (root) {
  createRoot(root).render(isOverlay ? <Overlay /> : <Editor />);
}
