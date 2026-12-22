import { create } from 'zustand';
import type { AnnotationDoc, CaptureResult, LibraryItem, Mark, Settings } from '../../shared/types';

export type Tool = 'rect' | 'arrow' | 'pen' | 'write';

type ToastAction = { label: string; onClick: () => void };
type Toast = { message: string; actions?: ToastAction[] } | null;

type EditorState = {
  capture: CaptureResult | null;
  imageDataUrl: string | null;
  docMeta: { id: string; createdAt: string } | null;
  /** 文档级页面说明：这张截图是哪个页面，用于给 AI 标注 */
  pageDescription: string;
  marks: Mark[];
  selectedId: string | null;
  noteEditorId: string | null;
  tool: Tool;
  shape: 'rect' | 'ellipse';
  color: string;
  strokeWidth: number;
  settings: Settings;
  library: LibraryItem[];
  historyOpen: boolean;
  settingsOpen: boolean;
  toast: Toast;
  past: Mark[][];
  future: Mark[][];

  setCapture: (capture: CaptureResult) => void;
  setPageDescription: (value: string) => void;
  loadDoc: (doc: AnnotationDoc) => void;
  reset: () => void;
  setTool: (tool: Tool) => void;
  setShape: (shape: 'rect' | 'ellipse') => void;
  setColor: (color: string) => void;
  setStrokeWidth: (width: number) => void;
  setSettings: (settings: Settings) => void;
  setLibrary: (items: LibraryItem[]) => void;
  setHistoryOpen: (open: boolean) => void;
  setSettingsOpen: (open: boolean) => void;
  setToast: (toast: Toast) => void;
  selectMark: (id: string | null) => void;
  openNoteEditor: (id: string | null) => void;
  addMark: (mark: Mark) => void;
  updateMark: (id: string, patch: Partial<Mark>, recordHistory?: boolean) => void;
  removeMark: (id: string) => void;
  undo: () => void;
  redo: () => void;
};

function renumber(marks: Mark[]): Mark[] {
  let no = 0;
  return marks.map((mark) =>
    mark.geom.kind === 'write' ? { ...mark, no: 0 } : { ...mark, no: ++no },
  );
}

export const useEditorStore = create<EditorState>((set) => ({
  capture: null,
  imageDataUrl: null,
  docMeta: null,
  pageDescription: '',
  marks: [],
  selectedId: null,
  noteEditorId: null,
  tool: 'rect',
  shape: 'rect',
  color: '#FF4D4F',
  strokeWidth: 8,
  settings: {
    hotkey: 'Ctrl+Shift+A',
    saveDir: '',
    imageDir: '',
    color: '#FF4D4F',
    strokeWidth: 8,
    hideBadgesOnExport: false,
  },
  library: [],
  historyOpen: false,
  settingsOpen: false,
  toast: null,
  past: [],
  future: [],

  setCapture: (capture) =>
    set({
      capture,
      imageDataUrl: capture.dataUrl,
      docMeta: null,
      pageDescription: '',
      marks: [],
      selectedId: null,
      noteEditorId: null,
      past: [],
      future: [],
    }),

  setPageDescription: (pageDescription) => set({ pageDescription }),

  loadDoc: (doc) => {
    const capture: CaptureResult = {
      dataUrl: doc.image.dataUrl || '',
      width: doc.image.width,
      height: doc.image.height,
      mode: doc.source.mode || 'region',
      sourceTitle: doc.source.title,
      displayIndex: doc.source.displayIndex ?? 0,
      scaleFactor: doc.source.scaleFactor ?? 1,
      capturedAt: doc.createdAt,
    };
    set({
      capture,
      imageDataUrl: capture.dataUrl,
      docMeta: { id: doc.id, createdAt: doc.createdAt },
      pageDescription: doc.pageDescription || '',
      marks: renumber(doc.marks || []),
      selectedId: null,
      noteEditorId: null,
      past: [],
      future: [],
    });
  },

  reset: () =>
    set({
      capture: null,
      imageDataUrl: null,
      docMeta: null,
      pageDescription: '',
      marks: [],
      selectedId: null,
      noteEditorId: null,
      past: [],
      future: [],
    }),

  setTool: (tool) => set({ tool }),
  setShape: (shape) => set({ shape }),
  setColor: (color) => set({ color }),
  setStrokeWidth: (strokeWidth) => set({ strokeWidth }),
  setSettings: (settings) =>
    set({
      settings,
      color: settings.color || '#FF4D4F',
      strokeWidth: settings.strokeWidth || 8,
    }),
  setLibrary: (library) => set({ library }),
  setHistoryOpen: (historyOpen) => set({ historyOpen }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setToast: (toast) => set({ toast }),
  selectMark: (selectedId) => set({ selectedId }),
  openNoteEditor: (noteEditorId) => set({ noteEditorId, selectedId: noteEditorId ?? null }),

  addMark: (mark) =>
    set((state) => ({
      past: [...state.past.slice(-49), state.marks],
      marks: renumber([...state.marks, mark]),
      future: [],
      selectedId: mark.id,
    })),

  updateMark: (id, patch, recordHistory = false) =>
    set((state) => {
      const marks = state.marks.map((mark) => (mark.id === id ? { ...mark, ...patch } : mark));
      if (!recordHistory) return { marks };
      return {
        past: [...state.past.slice(-49), state.marks],
        marks: renumber(marks),
        future: [],
      };
    }),

  removeMark: (id) =>
    set((state) => {
      // 删除按钮与快捷键可能都触发，重复删除不应污染撤销历史
      if (!state.marks.some((mark) => mark.id === id)) return state;
      return {
        past: [...state.past.slice(-49), state.marks],
        marks: renumber(state.marks.filter((mark) => mark.id !== id)),
        future: [],
        selectedId: state.selectedId === id ? null : state.selectedId,
        noteEditorId: state.noteEditorId === id ? null : state.noteEditorId,
      };
    }),

  undo: () =>
    set((state) => {
      if (!state.past.length) return state;
      const previous = state.past[state.past.length - 1];
      return {
        past: state.past.slice(0, -1),
        marks: previous,
        future: [renumber(state.marks), ...state.future].slice(0, 50),
        selectedId: null,
        noteEditorId: null,
      };
    }),

  redo: () =>
    set((state) => {
      if (!state.future.length) return state;
      const next = state.future[0];
      return {
        past: [...state.past.slice(-49), state.marks],
        marks: next,
        future: state.future.slice(1),
        selectedId: null,
        noteEditorId: null,
      };
    }),
}));
