const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('snapnote', {
  getDisplays: () => ipcRenderer.invoke('displays:get'),
  getCaptureSources: (options) => ipcRenderer.invoke('sources:get', options),
  submitCapture: (result) => ipcRenderer.invoke('capture:submit', result),
  getPendingCapture: () => ipcRenderer.invoke('capture:pending'),
  clearPendingCapture: () => ipcRenderer.invoke('capture:clear'),
  closeOverlay: () => ipcRenderer.invoke('overlay:close'),
  setOverlayVisible: (visible) => ipcRenderer.invoke('overlay:visible', visible),
  startCapture: () => ipcRenderer.invoke('capture:start'),
  onNewCapture: (callback) => {
    const listener = (_event, capture) => callback(capture);
    ipcRenderer.on('editor:new-capture', listener);
    return () => ipcRenderer.removeListener('editor:new-capture', listener);
  },
  writeClipboardText: (text) => ipcRenderer.invoke('clipboard:text', text),
  writeClipboardImage: (dataUrl) => ipcRenderer.invoke('clipboard:image', dataUrl),
  saveExport: (payload) => ipcRenderer.invoke('export:save', payload),
  saveHistory: (payload) => ipcRenderer.invoke('library:save', payload),
  listLibrary: () => ipcRenderer.invoke('library:list'),
  openMark: (id) => ipcRenderer.invoke('library:open', id),
  deleteMark: (id) => ipcRenderer.invoke('library:delete', id),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  getStartupPanel: () => ipcRenderer.invoke('startup:panel'),
  onOpenPanel: (callback) => {
    const listener = (_event, panel) => callback(panel);
    ipcRenderer.on('editor:open-panel', listener);
    return () => ipcRenderer.removeListener('editor:open-panel', listener);
  },
  openFolder: (path) => ipcRenderer.invoke('shell:openFolder', path),
  showItemInFolder: (path) => ipcRenderer.invoke('shell:showItem', path),
});
