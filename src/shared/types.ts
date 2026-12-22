export const STROKE_WIDTHS = [1, 2, 4, 8, 12];

export type Rect = { x: number; y: number; width: number; height: number };

export type DisplayInfo = {
  id: number;
  label: string;
  bounds: Rect;
  workArea: Rect;
  scaleFactor: number;
  primary: boolean;
};

export type CaptureSource = {
  id: string;
  name: string;
  displayId?: string;
  isScreen: boolean;
  thumbnailDataUrl?: string;
};

export type CaptureMode = 'region' | 'window' | 'fullscreen';

export type CaptureResult = {
  dataUrl: string;
  width: number;
  height: number;
  mode: CaptureMode;
  sourceTitle?: string;
  displayIndex: number;
  scaleFactor: number;
  capturedAt: string;
};

export type Action = 'change' | 'add' | 'remove' | 'replace' | 'note';

export type MarkGeom =
  | { kind: 'rect'; x: number; y: number; w: number; h: number; shape?: 'rect' | 'ellipse' }
  | { kind: 'arrow'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'pen'; points: Array<{ x: number; y: number }> }
  | { kind: 'text'; x: number; y: number; text: string }
  | { kind: 'write'; x: number; y: number; text: string; fontSize: number };

export type Mark = {
  id: string;
  no: number;
  type: 'rect' | 'arrow' | 'pen' | 'text' | 'write';
  action: Action;
  detail: string;
  geom: MarkGeom;
  style: { color: string; strokeWidth: number };
};

export type AnnotationDoc = {
  version: 1;
  id: string;
  createdAt: string;
  /** 文档级页面说明：告诉 AI 这张截图是哪个页面，会写入 Markdown / JSON */
  pageDescription?: string;
  source: { title?: string; displayIndex: number; scaleFactor: number; mode: CaptureMode };
  image: { file: 'shot.png'; width: number; height: number; dataUrl?: string };
  marks: Mark[];
};

export type Settings = {
  hotkey: string;
  saveDir: string;
  imageDir: string;
  color: string;
  strokeWidth: number;
  hideBadgesOnExport: boolean;
};

export type LibraryItem = {
  id: string;
  createdAt: string;
  dir: string;
  markCount: number;
  firstDetail: string;
  thumbnailDataUrl?: string;
};

export type CaptureRequestOptions = {
  types?: Array<'screen' | 'window'>;
  thumbnailSize?: { width: number; height: number };
};

export interface SnapNoteAPI {
  getDisplays(): Promise<{
    displays: DisplayInfo[];
    origin: { x: number; y: number };
    virtualBounds: Rect;
  }>;
  getCaptureSources(options?: CaptureRequestOptions): Promise<CaptureSource[]>;
  submitCapture(result: CaptureResult): Promise<void>;
  getPendingCapture(): Promise<CaptureResult | null>;
  clearPendingCapture(): Promise<void>;
  closeOverlay(): Promise<void>;
  setOverlayVisible(visible: boolean): Promise<void>;
  startCapture(): Promise<void>;
  onNewCapture(callback: (capture: CaptureResult) => void): () => void;
  writeClipboardText(text: string): Promise<void>;
  writeClipboardImage(dataUrl: string): Promise<void>;
  saveExport(payload: {
    dir: string;
    doc: AnnotationDoc;
    annotatedPngDataUrl: string;
    originalPngDataUrl: string;
  }): Promise<string>;
  saveHistory(payload: {
    doc: AnnotationDoc;
    annotatedPngDataUrl: string;
    originalPngDataUrl: string;
  }): Promise<string>;
  listLibrary(): Promise<LibraryItem[]>;
  openMark(id: string): Promise<AnnotationDoc | null>;
  deleteMark(id: string): Promise<void>;
  getSettings(): Promise<Settings>;
  setSettings(patch: Partial<Settings>): Promise<Settings>;
  getStartupPanel(): Promise<'settings' | 'history' | null>;
  onOpenPanel(callback: (panel: 'settings' | 'history') => void): () => void;
  openFolder(path: string): Promise<void>;
  showItemInFolder(path: string): Promise<void>;
}

declare global {
  interface Window {
    snapnote: SnapNoteAPI;
  }
}
