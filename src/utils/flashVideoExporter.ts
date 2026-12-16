import type { PresentationAlbum } from '../types/album';
import { renderSlideToCanvas } from './albumExporter';

export interface FlashVideoResult {
  blob: Blob;
  objectUrl: string;
  filename: string;
  mimeType: string;
  durationSeconds: number;
}

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'apresentacao'
  );
}

function pickSupportedVideoMimeType(): { mimeType: string; ext: 'webm' | 'mp4' } | null {
  if (typeof MediaRecorder === 'undefined') return null;

  const candidates: Array<{ mimeType: string; ext: 'webm' | 'mp4' }> = [
    { mimeType: 'video/webm;codecs=vp9', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
    { mimeType: 'video/mp4;codecs=avc1.42E01E', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
  ];

  for (const item of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(item.mimeType)) {
        return item;
      }
    } catch {
      // Ignore unsupported mime check
    }
  }
  return null;
}

export function triggerVideoBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function generateFlashPresentationVideo(
  album: PresentationAlbum,
  options: { secondsPerSlide?: number } = {},
  onProgress?: (stageText: string) => void
): Promise<FlashVideoResult> {
  const format = pickSupportedVideoMimeType();
  if (!format) {
    throw new Error(
      'Seu navegador não suporta gravação direta de vídeo. Use Chrome, Edge ou Firefox atualizado.'
    );
  }

  const videoW = 1280;
  const videoH = 720;
  const secondsPerSlide = Math.min(6, Math.max(1.5, options.secondsPerSlide ?? 2.6));
  const slideDurationMs = Math.round(secondsPerSlide * 1000);
  const transitionMs = 340;
  const totalSlides = album.slides.length;
  const totalDurationMs = totalSlides * slideDurationMs;

  // Step 1: Pre-render all slides into offscreen 1280x720 canvases so playback & recording are silky smooth
  const renderedSlides: HTMLCanvasElement[] = [];
  for (let i = 0; i < totalSlides; i++) {
    onProgress?.(`Preparando cenas do vídeo (${i + 1}/${totalSlides})...`);
    const fullCanvas = await renderSlideToCanvas(album, album.slides[i], totalSlides);
    const hdCanvas = document.createElement('canvas');
    hdCanvas.width = videoW;
    hdCanvas.height = videoH;
    const hCtx = hdCanvas.getContext('2d');
    if (hCtx) {
      hCtx.drawImage(fullCanvas, 0, 0, videoW, videoH);
    }
    renderedSlides.push(hdCanvas);
  }

  // Step 2: Set up recording stage canvas + MediaRecorder
  const stageCanvas = document.createElement('canvas');
  stageCanvas.width = videoW;
  stageCanvas.height = videoH;
  const ctx = stageCanvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D indisponível para gerar o vídeo.');
  }

  if (typeof stageCanvas.captureStream !== 'function') {
    throw new Error('Captura de stream de vídeo não suportada neste navegador.');
  }

  const stream = stageCanvas.captureStream(30);
  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, {
    mimeType: format.mimeType,
    videoBitsPerSecond: 3_500_000,
  });

  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const accent = album.accentColor || '#2563EB';

  const drawFrame = (elapsedMs: number) => {
    const clampedElapsed = Math.min(totalDurationMs - 1, Math.max(0, elapsedMs));
    const idx = Math.min(totalSlides - 1, Math.floor(clampedElapsed / slideDurationMs));
    const inSlideMs = clampedElapsed - idx * slideDurationMs;
    const progressInSlide = Math.min(1, inSlideMs / slideDurationMs);
    const overallProgress = Math.min(1, clampedElapsed / totalDurationMs);

    ctx.clearRect(0, 0, videoW, videoH);
    ctx.fillStyle = '#141413';
    ctx.fillRect(0, 0, videoW, videoH);

    // Subtle Ken Burns gentle zoom (1.0 -> 1.02) on active slide
    const zoom = 1 + 0.018 * progressInSlide;
    const zW = videoW * zoom;
    const zH = videoH * zoom;
    const zX = (videoW - zW) / 2;
    const zY = (videoH - zH) / 2;

    if (idx > 0 && inSlideMs < transitionMs) {
      const t = inSlideMs / transitionMs;
      const eased = 1 - Math.pow(1 - t, 3);
      // Outgoing slide fades slightly
      ctx.save();
      ctx.globalAlpha = 1 - eased * 0.65;
      ctx.drawImage(renderedSlides[idx - 1], 0, 0, videoW, videoH);
      ctx.restore();

      // Incoming slide slides smoothly from right + fades in
      ctx.save();
      ctx.globalAlpha = eased;
      const offsetX = (1 - eased) * 42;
      ctx.drawImage(renderedSlides[idx], zX + offsetX, zY, zW, zH);
      ctx.restore();
    } else {
      ctx.drawImage(renderedSlides[idx], zX, zY, zW, zH);
    }

    // Crisp bottom progress bar track + active sweep across the entire flash video
    ctx.fillStyle = 'rgba(20, 20, 19, 0.25)';
    ctx.fillRect(0, videoH - 6, videoW, 6);
    ctx.fillStyle = accent;
    ctx.fillRect(0, videoH - 6, Math.round(videoW * overallProgress), 6);
  };

  drawFrame(0);

  return new Promise<FlashVideoResult>((resolve, reject) => {
    let rafId = 0;
    let fallbackTimer = 0;
    let finished = false;

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (fallbackTimer) window.clearInterval(fallbackTimer);
      stream.getTracks().forEach((t) => t.stop());
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('Falha ao codificar o vídeo flash de apresentação.'));
    };

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      cleanup();
      const blob = new Blob(chunks, { type: format.mimeType });
      if (blob.size === 0) {
        reject(new Error('O arquivo de vídeo gerado ficou vazio. Tente novamente.'));
        return;
      }
      const filename = `${slugify(album.siteName)}-video-flash-apresentacao.${format.ext}`;
      const objectUrl = URL.createObjectURL(blob);
      triggerVideoBlobDownload(blob, filename);
      resolve({
        blob,
        objectUrl,
        filename,
        mimeType: format.mimeType,
        durationSeconds: Math.round(totalDurationMs / 1000),
      });
    };

    recorder.start(250);
    const startTime = performance.now();
    let lastReportedSlide = -1;

    const tick = () => {
      if (finished) return;
      const elapsed = performance.now() - startTime;
      const currSlide = Math.min(totalSlides - 1, Math.floor(elapsed / slideDurationMs));
      if (currSlide !== lastReportedSlide) {
        lastReportedSlide = currSlide;
        onProgress?.(`Gravando vídeo flash (cena ${currSlide + 1}/${totalSlides})...`);
      }

      if (elapsed >= totalDurationMs) {
        drawFrame(totalDurationMs - 1);
        window.setTimeout(() => {
          if (recorder.state !== 'inactive') {
            recorder.stop();
          }
        }, 180);
        return;
      }

      drawFrame(elapsed);
      rafId = requestAnimationFrame(tick);
    };

    // Keep frames advancing even if tab throttles rAF slightly
    fallbackTimer = window.setInterval(() => {
      if (finished) return;
      const elapsed = performance.now() - startTime;
      if (elapsed >= totalDurationMs) {
        drawFrame(totalDurationMs - 1);
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      }
    }, 120);

    rafId = requestAnimationFrame(tick);
  });
}
