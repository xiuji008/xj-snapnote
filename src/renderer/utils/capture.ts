import type { CaptureResult, CaptureSource, DisplayInfo, Rect } from '../../shared/types';

function waitForVideo(video: HTMLVideoElement): Promise<void> {
  return new Promise((resolve, reject) => {
    if (video.readyState >= 2) {
      resolve();
      return;
    }
    video.onloadeddata = () => resolve();
    video.onerror = () => reject(new Error('视频帧加载失败'));
  });
}

async function grabSource(sourceId: string) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      mandatory: {
        chromeMediaSource: 'desktop',
        chromeMediaSourceId: sourceId,
        maxWidth: 7680,
        maxHeight: 4320,
      },
    } as MediaTrackConstraints,
  });

  try {
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    await waitForVideo(video);

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 1;
    canvas.height = video.videoHeight || 1;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('无法创建画布上下文');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export function pointInDisplay(point: { x: number; y: number }, displays: DisplayInfo[]) {
  return (
    displays.find(
      (d) =>
        point.x >= d.bounds.x &&
        point.x <= d.bounds.x + d.bounds.width &&
        point.y >= d.bounds.y &&
        point.y <= d.bounds.y + d.bounds.height,
    ) || displays[0]
  );
}

export function matchScreenSource(sources: CaptureSource[], display: DisplayInfo, index: number) {
  return (
    sources.find((s) => s.displayId && String(s.displayId) === String(display.id)) ||
    sources[index] ||
    sources[0]
  );
}

export async function captureToResult(options: {
  sourceId: string;
  crop?: Rect;
  frameBounds?: Rect;
  mode: CaptureResult['mode'];
  sourceTitle?: string;
  displayIndex: number;
  scaleFactor: number;
}): Promise<CaptureResult> {
  await window.snapnote.setOverlayVisible(false);
  try {
    const full = await grabSource(options.sourceId);
    let output = full;

    if (options.crop && options.frameBounds) {
      const scaleX = full.width / options.frameBounds.width;
      const scaleY = full.height / options.frameBounds.height;
      const sx = Math.max(0, Math.round((options.crop.x - options.frameBounds.x) * scaleX));
      const sy = Math.max(0, Math.round((options.crop.y - options.frameBounds.y) * scaleY));
      const sw = Math.min(full.width - sx, Math.max(1, Math.round(options.crop.width * scaleX)));
      const sh = Math.min(full.height - sy, Math.max(1, Math.round(options.crop.height * scaleY)));

      const cropped = document.createElement('canvas');
      cropped.width = sw;
      cropped.height = sh;
      const ctx = cropped.getContext('2d');
      if (!ctx) throw new Error('无法创建裁剪画布');
      ctx.drawImage(full, sx, sy, sw, sh, 0, 0, sw, sh);
      output = cropped;
    }

    return {
      dataUrl: output.toDataURL('image/png'),
      width: output.width,
      height: output.height,
      mode: options.mode,
      sourceTitle: options.sourceTitle,
      displayIndex: options.displayIndex,
      scaleFactor: options.scaleFactor,
      capturedAt: new Date().toISOString(),
    };
  } catch (error) {
    await window.snapnote.setOverlayVisible(true);
    throw error;
  }
}
