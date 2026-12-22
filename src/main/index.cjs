const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  globalShortcut,
  ipcMain,
  screen,
  desktopCapturer,
  clipboard,
  nativeImage,
  dialog,
  shell,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const DEV_URL = process.env.VITE_DEV_SERVER_URL || 'http://127.0.0.1:5173';
const userDataDir = app.getPath('userData');
const libraryRoot = path.join(userDataDir, 'library');
const settingsPath = path.join(userDataDir, 'settings.json');

const defaultSettings = {
  hotkey: 'Ctrl+Shift+A',
  saveDir: '',
  imageDir: '',
  color: '#FF4D4F',
  strokeWidth: 8,
  hideBadgesOnExport: false,
};

const ACTION_LABELS = {
  change: '修改',
  add: '新增',
  remove: '删除',
  replace: '替换',
  note: '说明',
};

// 资源管理器图片右键「主页面」：写入 HKCU（无需管理员权限），只在 Windows 下生效。
const SHELL_VERB = 'SnapNote.OpenMainPage';
const SHELL_MENU_KEY = `HKCU\\Software\\Classes\\SystemFileAssociations\\image\\shell\\${SHELL_VERB}`;
const OPEN_MAIN_PAGE_FLAG = '--open-main-page';

let settings = loadSettings();
let overlayWindow = null;
let editorWindow = null;
let tray = null;
let pendingCapture = null;
let escapeRegistered = false;
// 启动面板由 IPC 指定；默认不打开任何面板，主页面保持标注界面
let startupPanel = null;

function ensureDirs() {
  fs.mkdirSync(libraryRoot, { recursive: true });
}

function loadSettings() {
  try {
    if (fs.existsSync(settingsPath)) {
      return { ...defaultSettings, ...JSON.parse(fs.readFileSync(settingsPath, 'utf8')) };
    }
  } catch (error) {
    console.error('[SnapNote] loadSettings failed:', error);
  }
  return { ...defaultSettings };
}

function persistSettings() {
  try {
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');
  } catch (error) {
    console.error('[SnapNote] persistSettings failed:', error);
  }
}

function rendererUrl(hash) {
  if (app.isPackaged) {
    const html = path.join(__dirname, '..', '..', 'dist', 'index.html');
    return `${pathToFileURL(html).href}#${hash}`;
  }
  return `${DEV_URL}/#${hash}`;
}

function preloadPath() {
  return path.join(__dirname, '..', 'preload', 'index.cjs');
}

function appIconPath() {
  return path.join(__dirname, '..', 'assets', 'icon.ico');
}

function trayIcon() {
  return nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png'));
}

function registerEscape() {
  if (escapeRegistered) return;
  const ok = globalShortcut.register('Escape', () => closeOverlay());
  escapeRegistered = Boolean(ok);
}

function unregisterEscape() {
  if (!escapeRegistered) return;
  globalShortcut.unregister('Escape');
  escapeRegistered = false;
}

function registerMainShortcut() {
  try {
    globalShortcut.unregister(settings.hotkey);
    const ok = globalShortcut.register(settings.hotkey, () => startCapture());
    if (!ok) {
      console.warn(`[SnapNote] hotkey registration failed: ${settings.hotkey}`);
    }
  } catch (error) {
    console.error('[SnapNote] registerMainShortcut failed:', error);
  }
}

function startCapture() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.focus();
    return;
  }

  // 截图时先隐藏软件窗口，避免把自己拍进截图；确认/取消后由 closeOverlay 恢复
  if (editorWindow && !editorWindow.isDestroyed() && editorWindow.isVisible()) {
    editorWindow.hide();
  }

  const displays = screen.getAllDisplays();
  if (!displays.length) return;

  const minX = Math.min(...displays.map((d) => d.bounds.x));
  const minY = Math.min(...displays.map((d) => d.bounds.y));
  const maxX = Math.max(...displays.map((d) => d.bounds.x + d.bounds.width));
  const maxY = Math.max(...displays.map((d) => d.bounds.y + d.bounds.height));

  overlayWindow = new BrowserWindow({
    x: minX,
    y: minY,
    width: maxX - minX,
    height: maxY - minY,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: true,
    show: false,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.loadURL(rendererUrl('overlay'));
  overlayWindow.once('ready-to-show', () => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    overlayWindow.show();
    overlayWindow.focus();
    registerEscape();
  });
  overlayWindow.on('closed', () => {
    overlayWindow = null;
    unregisterEscape();
  });
}

function closeOverlay() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  } else {
    unregisterEscape();
  }
  // 截图层关闭后恢复之前隐藏的软件窗口
  if (editorWindow && !editorWindow.isDestroyed() && !editorWindow.isVisible()) {
    editorWindow.show();
  }
}

// 托盘入口：让已打开的编辑器打开对应面板；未打开则由 startup:panel 在挂载时读取
function openEditorPanel(panel) {
  const existed = editorWindow && !editorWindow.isDestroyed();
  startupPanel = panel;
  const win = createEditorWindow();
  if (existed && win && !win.isDestroyed() && !win.webContents.isLoadingMainFrame()) {
    win.webContents.send('editor:open-panel', panel);
  }
}

function createEditorWindow() {
  if (editorWindow && !editorWindow.isDestroyed()) {
    editorWindow.focus();
    return editorWindow;
  }

  editorWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 920,
    minHeight: 620,
    title: 'SnapNote',
    icon: appIconPath(),
    backgroundColor: '#f6f7f9',
    show: false,
    webPreferences: {
      preload: preloadPath(),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  editorWindow.setMenuBarVisibility(false);
  editorWindow.loadURL(rendererUrl('editor'));
  editorWindow.once('ready-to-show', () => {
    if (!editorWindow || editorWindow.isDestroyed()) return;
    editorWindow.show();
    editorWindow.focus();
  });
  editorWindow.on('closed', () => {
    editorWindow = null;
    pendingCapture = null;
  });
  return editorWindow;
}

// ---------- 资源管理器右键「主页面」 ----------

/** 把一张本地图片读成编辑器可直接加载的 CaptureResult（作为主页面画布） */
function imageFileToCapture(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return null;
    const image = nativeImage.createFromPath(filePath);
    if (image.isEmpty()) return null;
    const size = image.getSize();
    return {
      dataUrl: image.toDataURL(),
      width: size.width || 1,
      height: size.height || 1,
      mode: 'region',
      sourceTitle: path.basename(filePath),
      displayIndex: 0,
      scaleFactor: 1,
      capturedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('[SnapNote] imageFileToCapture failed:', error);
    return null;
  }
}

/** 从 argv 中提取右键菜单传来的图片路径，兼容 packaged 与开发两种启动形态 */
function extractOpenMainPageFile(argv) {
  const args = Array.isArray(argv) ? argv : [];
  const index = args.indexOf(OPEN_MAIN_PAGE_FLAG);
  if (index < 0) return null;
  const filePath = args[index + 1];
  if (!filePath || filePath.startsWith('--')) return null;
  try {
    return path.resolve(filePath);
  } catch {
    return null;
  }
}

/** 把 pendingCapture 送进编辑器：已打开则直接推送，未打开则由挂载时读取 */
function flushPendingCapture() {
  if (!pendingCapture) return;
  if (editorWindow && !editorWindow.isDestroyed()) {
    // 窗口还没加载完就发送会丢消息，保留 pendingCapture 让编辑器挂载时自行读取
    if (editorWindow.webContents.isLoadingMainFrame()) return;
    editorWindow.webContents.send('editor:new-capture', pendingCapture);
    pendingCapture = null;
    editorWindow.show();
    editorWindow.focus();
  } else {
    createEditorWindow();
  }
}

/** 右键「主页面」：把图片作为主画布打开，并清掉可能残留的面板/历史状态 */
function openMainPageFile(filePath) {
  const capture = imageFileToCapture(filePath);
  if (!capture) {
    console.warn('[SnapNote] cannot open image as main page:', filePath);
    return;
  }
  startupPanel = null;
  pendingCapture = capture;
  flushPendingCapture();
}

function regAdd(key, valueName, data) {
  const args = ['add', key];
  if (valueName) args.push('/v', valueName);
  else args.push('/ve');
  args.push('/t', 'REG_SZ', '/d', data, '/f');
  try {
    execFileSync('reg', args, { stdio: 'ignore', windowsHide: true });
  } catch (error) {
    console.error('[SnapNote] register explorer menu failed:', key, valueName, error);
  }
}

/** 在资源管理器图片文件上注册「主页面」右键菜单（HKCU，无需管理员） */
function registerExplorerMenu() {
  if (process.platform !== 'win32') return;
  const exePath = app.getPath('exe');
  const iconRef = `"${exePath}",0`;
  const command = app.isPackaged
    ? `"${exePath}" ${OPEN_MAIN_PAGE_FLAG} "%1"`
    : `"${exePath}" "${path.join(__dirname, 'index.cjs')}" ${OPEN_MAIN_PAGE_FLAG} "%1"`;

  regAdd(SHELL_MENU_KEY, null, '主页面');
  regAdd(SHELL_MENU_KEY, 'Icon', iconRef);
  regAdd(`${SHELL_MENU_KEY}\\command`, null, command);
}

function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('SnapNote');
  const menu = Menu.buildFromTemplate([
    { label: '开始截取', accelerator: settings.hotkey, click: () => startCapture() },
    { label: '历史', click: () => openEditorPanel('history') },
    { type: 'separator' },
    { label: '设置', click: () => openEditorPanel('settings') },
    { label: '退出', click: () => app.quit() },
  ]);
  tray.setContextMenu(menu);
}

function refreshTrayMenu() {
  if (!tray) return;
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '开始截取', accelerator: settings.hotkey, click: () => startCapture() },
      { label: '历史', click: () => openEditorPanel('history') },
      { type: 'separator' },
      { label: '设置', click: () => openEditorPanel('settings') },
      { label: '退出', click: () => app.quit() },
    ]),
  );
}

function formatCreatedAt(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未知时间';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function renderMarkdown(doc) {
  const lines = [`# 修改说明 · ${formatCreatedAt(doc.createdAt)}`, ''];
  if (doc.pageDescription && doc.pageDescription.trim()) {
    lines.push(`> 页面说明：${doc.pageDescription.trim()}`, '');
  }
  lines.push(
    '![界面截图](./shot.png)',
    '',
    '请按编号修改：',
    '',
  );
  for (const mark of doc.marks || []) {
    if (mark.geom && mark.geom.kind === 'write') continue;
    const label = ACTION_LABELS[mark.action] || '修改';
    lines.push(`${mark.no}. 【${label}】${mark.detail || '（未填写说明）'}`);
  }
  return lines.join('\n');
}

function rounded(value) {
  return Math.round(value * 10000) / 10000;
}

function markWithNorm(mark, width, height) {
  const w = width || 1;
  const h = height || 1;
  const g = mark.geom;
  let norm;

  if (g.kind === 'rect') {
    norm = { x: rounded(g.x / w), y: rounded(g.y / h), w: rounded(g.w / w), h: rounded(g.h / h) };
  } else if (g.kind === 'arrow') {
    norm = {
      x1: rounded(g.x1 / w),
      y1: rounded(g.y1 / h),
      x2: rounded(g.x2 / w),
      y2: rounded(g.y2 / h),
    };
  } else if (g.kind === 'pen') {
    norm = { points: g.points.map((p) => ({ x: rounded(p.x / w), y: rounded(p.y / h) })) };
  } else if (g.kind === 'write') {
    norm = { x: rounded(g.x / w), y: rounded(g.y / h) };
  } else {
    norm = { x: rounded(g.x / w), y: rounded(g.y / h) };
  }

  return { ...mark, norm };
}

function publicDoc(doc) {
  return {
    ...doc,
    image: {
      file: doc.image.file,
      width: doc.image.width,
      height: doc.image.height,
    },
    marks: (doc.marks || []).map((mark) => markWithNorm(mark, doc.image.width, doc.image.height)),
  };
}

function writeDocToDir(dir, doc, annotatedPngDataUrl, originalPngDataUrl) {
  fs.mkdirSync(dir, { recursive: true });
  const pngBuffer = nativeImage.createFromDataURL(annotatedPngDataUrl).toPNG();
  fs.writeFileSync(path.join(dir, 'shot.png'), pngBuffer);
  if (originalPngDataUrl) {
    fs.writeFileSync(
      path.join(dir, 'shot.original.png'),
      nativeImage.createFromDataURL(originalPngDataUrl).toPNG(),
    );
  }
  fs.writeFileSync(path.join(dir, 'shot.md'), renderMarkdown(doc), 'utf8');
  fs.writeFileSync(path.join(dir, 'shot.json'), JSON.stringify(publicDoc(doc), null, 2), 'utf8');
}

function listLibrary() {
  const items = [];
  if (!fs.existsSync(libraryRoot)) return items;

  for (const entry of fs.readdirSync(libraryRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = path.join(libraryRoot, entry.name);
    const jsonPath = path.join(dir, 'shot.json');
    const pngPath = path.join(dir, 'shot.png');
    if (!fs.existsSync(jsonPath)) continue;

    try {
      const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
      let thumbnailDataUrl;
      if (fs.existsSync(pngPath)) {
        thumbnailDataUrl = nativeImage
          .createFromPath(pngPath)
          .resize({ width: 240 })
          .toDataURL();
      }
      items.push({
        id: doc.id || entry.name,
        createdAt: doc.createdAt || '',
        dir,
        markCount: (doc.marks || []).length,
        firstDetail: (doc.marks || [])[0]?.detail || '',
        thumbnailDataUrl,
      });
    } catch (error) {
      console.error(`[SnapNote] skip invalid library item ${entry.name}:`, error);
    }
  }
  return items.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function openMark(id) {
  if (!id) return null;
  const dir = path.join(libraryRoot, path.basename(id));
  const jsonPath = path.join(dir, 'shot.json');
  const originalPath = path.join(dir, 'shot.original.png');
  const pngPath = path.join(dir, 'shot.png');
  if (!fs.existsSync(jsonPath)) return null;
  try {
    const doc = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    const sourcePath = fs.existsSync(originalPath) ? originalPath : pngPath;
    if (fs.existsSync(sourcePath)) {
      doc.image = {
        ...doc.image,
        dataUrl: nativeImage.createFromPath(sourcePath).toDataURL(),
      };
    }
    return doc;
  } catch (error) {
    console.error('[SnapNote] openMark failed:', error);
    return null;
  }
}

function registerIpc() {
  ipcMain.handle('displays:get', () => {
    const displays = screen.getAllDisplays().map((d, index) => ({
      id: d.id,
      label: `显示器 ${index + 1}`,
      bounds: { ...d.bounds },
      workArea: { ...d.workArea },
      scaleFactor: d.scaleFactor,
      primary: d.primary,
    }));
    const origin = {
      x: Math.min(...displays.map((d) => d.bounds.x)),
      y: Math.min(...displays.map((d) => d.bounds.y)),
    };
    const virtualBounds = {
      x: origin.x,
      y: origin.y,
      width: Math.max(...displays.map((d) => d.bounds.x + d.bounds.width)) - origin.x,
      height: Math.max(...displays.map((d) => d.bounds.y + d.bounds.height)) - origin.y,
    };
    return { displays, origin, virtualBounds };
  });

  ipcMain.handle('sources:get', async (_event, options = {}) => {
    const types = options.types || ['screen'];
    const thumbnailSize = options.thumbnailSize || { width: 320, height: 200 };
    const sources = await desktopCapturer.getSources({ types, thumbnailSize });
    return sources
      .filter((s) => !/snapnote|vite/i.test(s.name))
      .map((s) => ({
        id: s.id,
        name: s.name || (s.display_id ? `显示器 ${s.display_id}` : '窗口'),
        displayId: s.display_id || undefined,
        isScreen: types.includes('screen') && Boolean(s.display_id),
        thumbnailDataUrl: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : undefined,
      }));
  });

  ipcMain.handle('capture:submit', (_event, result) => {
    if (!result || !result.dataUrl) return;
    startupPanel = null;
    closeOverlay();
    if (editorWindow && !editorWindow.isDestroyed()) {
      editorWindow.webContents.send('editor:new-capture', result);
      editorWindow.focus();
      pendingCapture = null;
      return;
    }
    pendingCapture = result;
    createEditorWindow();
  });

  ipcMain.handle('capture:start', () => startCapture());
  ipcMain.handle('capture:pending', () => pendingCapture);
  ipcMain.handle('capture:clear', () => {
    pendingCapture = null;
  });
  ipcMain.handle('overlay:close', () => closeOverlay());
  ipcMain.handle('overlay:visible', (_event, visible) => {
    if (!overlayWindow || overlayWindow.isDestroyed()) return;
    if (visible) {
      overlayWindow.show();
      overlayWindow.focus();
    } else {
      overlayWindow.hide();
    }
  });

  ipcMain.handle('clipboard:text', (_event, text) => {
    clipboard.writeText(String(text || ''));
  });

  ipcMain.handle('clipboard:image', (_event, dataUrl) => {
    const image = nativeImage.createFromDataURL(dataUrl);
    if (!image.isEmpty()) clipboard.writeImage(image);
  });

  ipcMain.handle('export:save', async (_event, payload) => {
    let dir = payload?.dir || settings.saveDir;
    if (!dir) {
      const result = await dialog.showOpenDialog({
        title: '选择保存文件夹',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (result.canceled || !result.filePaths[0]) return '';
      dir = result.filePaths[0];
      settings.saveDir = dir;
      persistSettings();
    }

    writeDocToDir(dir, payload.doc, payload.annotatedPngDataUrl, payload.originalPngDataUrl);
    const libraryDir = path.join(libraryRoot, path.basename(payload.doc.id));
    if (path.resolve(libraryDir) !== path.resolve(dir)) {
      writeDocToDir(libraryDir, payload.doc, payload.annotatedPngDataUrl, payload.originalPngDataUrl);
    }
    return dir;
  });

  ipcMain.handle('library:save', (_event, payload) => {
    const dir = path.join(libraryRoot, path.basename(payload.doc.id));
    writeDocToDir(dir, payload.doc, payload.annotatedPngDataUrl, payload.originalPngDataUrl);

    // 图片默认保存地址：设置了就另存一份到该目录，Markdown 复制时引用其绝对路径；
    // 未设置（或写入失败）时回退到历史目录中的 shot.png，保证链接始终指向真实文件。
    let imagePath = path.join(dir, 'shot.png');
    const pngBuffer = nativeImage.createFromDataURL(payload.annotatedPngDataUrl).toPNG();
    if (settings.imageDir) {
      try {
        const imageDir = path.resolve(settings.imageDir);
        fs.mkdirSync(imageDir, { recursive: true });
        const target = path.join(imageDir, `${path.basename(payload.doc.id)}.png`);
        fs.writeFileSync(target, pngBuffer);
        imagePath = target;
      } catch (error) {
        console.error('[SnapNote] save image to imageDir failed:', error);
      }
    }
    return imagePath;
  });

  ipcMain.handle('library:list', () => listLibrary());
  ipcMain.handle('library:open', (_event, id) => openMark(id));
  ipcMain.handle('library:delete', async (_event, id) => {
    const target = path.join(libraryRoot, path.basename(id));
    if (fs.existsSync(target)) await shell.trashItem(target);
  });

  ipcMain.handle('startup:panel', () => {
    const panel = startupPanel;
    startupPanel = null;
    return panel;
  });

  ipcMain.handle('settings:get', () => ({ ...settings }));
  ipcMain.handle('settings:set', (_event, patch) => {
    const previousHotkey = settings.hotkey;
    settings = { ...settings, ...(patch || {}) };
    persistSettings();
    if (settings.hotkey !== previousHotkey) {
      registerMainShortcut();
      refreshTrayMenu();
    }
    return { ...settings };
  });

  ipcMain.handle('shell:openFolder', (_event, target) => {
    if (target) shell.openPath(target);
  });
  ipcMain.handle('shell:showItem', (_event, target) => {
    if (target) shell.showItemInFolder(target);
  });
}

// 单实例：同一时间只允许一个进程运行，避免重复启动产生多个托盘图标 / 任务栏图标。
// 未拿到锁的实例立即退出；拿到锁的实例在有人再次启动时把主窗口恢复到前台。
const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, argv) => {
    // 单实例下，右键「主页面」的新进程会把 argv 转交给已运行实例
    const openFile = extractOpenMainPageFile(argv);
    if (openFile) {
      openMainPageFile(openFile);
      return;
    }
    if (editorWindow && !editorWindow.isDestroyed()) {
      if (editorWindow.isMinimized()) editorWindow.restore();
      editorWindow.show();
      editorWindow.focus();
    } else {
      createEditorWindow();
    }
  });

  app.whenReady().then(() => {
    ensureDirs();
    registerIpc();
    registerMainShortcut();
    registerExplorerMenu();
    createTray();
    // 右键「主页面」启动时先把图片准备好，编辑器挂载时直接铺到主画布
    const openFile = extractOpenMainPageFile(process.argv);
    if (openFile) pendingCapture = imageFileToCapture(openFile);
    // 双击启动时直接展示标注主界面，不默认展开设置页
    createEditorWindow();
  });
}

app.on('window-all-closed', (event) => {
  event.preventDefault();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
