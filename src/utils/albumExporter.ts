import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import type { AlbumSlide, PresentationAlbum } from '../types/album';

const SLIDE_W = 1920;
const SLIDE_H = 1080;

function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'album'
  );
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

async function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 6000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, radius);
  ctx.clip();

  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const boxRatio = w / Math.max(1, h);
  let drawW = w;
  let drawH = h;
  let drawX = x;
  let drawY = y;

  if (imgRatio > boxRatio) {
    drawH = h;
    drawW = h * imgRatio;
    drawX = x - (drawW - w) / 2;
  } else {
    drawW = w;
    drawH = w / imgRatio;
    drawY = y - (drawH - h) * 0.18;
  }

  ctx.drawImage(img, drawX, drawY, drawW, drawH);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 6
): string[] {
  if (!text) return [];
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    if (ctx.measureText(testLine).width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) {
        lines.push(currentLine);
        if (lines.length >= maxLines) {
          lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[.,;:\s]+$/, '')}...`;
          return lines;
        }
      }
      currentLine = word;
    }
  }
  if (currentLine && lines.length < maxLines) {
    lines.push(currentLine);
  }
  return lines;
}

function drawLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  lineHeight: number
): number {
  let cursorY = y;
  for (const line of lines) {
    ctx.fillText(line, x, cursorY);
    cursorY += lineHeight;
  }
  return cursorY;
}

function drawAbstractVisualPlaceholder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: string,
  label: string
) {
  ctx.save();
  drawRoundedRect(ctx, x, y, w, h, 24);
  ctx.clip();

  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, '#F1F1EE');
  grad.addColorStop(1, '#E5E5E0');
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(20,20,19,0.08)';
  ctx.lineWidth = 2;
  for (let gx = x + 60; gx < x + w; gx += 80) {
    ctx.beginPath();
    ctx.moveTo(gx, y);
    ctx.lineTo(gx, y + h);
    ctx.stroke();
  }
  for (let gy = y + 60; gy < y + h; gy += 80) {
    ctx.beginPath();
    ctx.moveTo(x, gy);
    ctx.lineTo(x + w, gy);
    ctx.stroke();
  }

  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.14;
  ctx.beginPath();
  ctx.arc(x + w * 0.65, y + h * 0.45, Math.min(w, h) * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.fillStyle = '#52525B';
  ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(label, x + 48, y + h - 48);
  ctx.restore();
}

export async function renderSlideToCanvas(
  album: PresentationAlbum,
  slide: AlbumSlide,
  totalSlides: number
): Promise<HTMLCanvasElement> {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const canvas = document.createElement('canvas');
  canvas.width = SLIDE_W;
  canvas.height = SLIDE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D indisponível');

  const accent = album.accentColor || '#2563EB';
  const isDarkSlide = slide.layout === 'cover' || slide.layout === 'cta';

  // Background
  ctx.fillStyle = isDarkSlide ? '#141413' : '#FAF9F6';
  ctx.fillRect(0, 0, SLIDE_W, SLIDE_H);

  // Subtle top bar accent
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, SLIDE_W, 8);

  // Header metadata row
  const padX = 110;
  const headerY = 76;
  ctx.fillStyle = isDarkSlide ? 'rgba(255,255,255,0.62)' : '#52525B';
  ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${album.siteName}  ·  ${album.domain}`, padX, headerY);

  const pageLabel = `${String(slide.pageNumber).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;
  ctx.font = '500 22px "JetBrains Mono", monospace';
  const pageMetrics = ctx.measureText(pageLabel);
  ctx.fillText(pageLabel, SLIDE_W - padX - pageMetrics.width, headerY);

  // Hairline header divider
  ctx.strokeStyle = isDarkSlide ? 'rgba(255,255,255,0.12)' : '#E4E4E7';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(padX, 102);
  ctx.lineTo(SLIDE_W - padX, 102);
  ctx.stroke();

  const loadedImg = slide.imageUrl ? await loadImageElement(slide.imageUrl) : null;

  if (slide.layout === 'cover' || slide.layout === 'cta') {
    const isCta = slide.layout === 'cta';
    const textX = isCta ? 900 : padX;
    const leftW = isCta ? SLIDE_W - padX - 900 : 860;
    const imgX = isCta ? padX : 1040;
    const imgY = 165;
    const imgW = isCta ? 730 : SLIDE_W - padX - 1040;
    const imgH = 735;

    if (loadedImg) {
      drawCoverImage(ctx, loadedImg, imgX, imgY, imgW, imgH, 24);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.domain);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, slide.imageCaption, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 36, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, textX, 210);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 68px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, leftW, 3);
    let nextY = drawLines(ctx, titleLines, textX, 290, 80);

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '400 28px "Plus Jakarta Sans", sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitle, leftW, 3);
    nextY = drawLines(ctx, subLines, textX, nextY + 24, 42);

    ctx.fillStyle = 'rgba(255,255,255,0.65)';
    ctx.font = '400 24px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body, leftW, 4);
    drawLines(ctx, bodyLines, textX, nextY + 24, 36);

    if (isCta) {
      const boxY = 800;
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      drawRoundedRect(ctx, textX, boxY, leftW, 88, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '500 24px "JetBrains Mono", monospace';
      const urlText = wrapTextLines(ctx, album.sourceUrl, leftW - 64, 1)[0] || album.sourceUrl;
      ctx.fillText(urlText, textX + 32, boxY + 54);
    } else {
      let bulletY = 850;
      ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
      for (const bullet of slide.bullets.slice(0, 3)) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(textX + 8, bulletY - 7, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        const bLines = wrapTextLines(ctx, bullet, leftW - 36, 1);
        ctx.fillText(bLines[0] || bullet, textX + 28, bulletY);
        bulletY += 42;
      }
    }
  } else if (slide.layout === 'overview' || slide.layout === 'gallery') {
    const isGallery = slide.layout === 'gallery';
    const textX = isGallery ? 1050 : padX;
    const textW = 760;
    const imgX = isGallery ? padX : 960;
    const imgW = isGallery ? 860 : SLIDE_W - padX - 960;
    const imgY = 165;
    const imgH = 740;

    if (loadedImg) {
      drawCoverImage(ctx, loadedImg, imgX, imgY, imgW, imgH, 22);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, slide.imageCaption, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 36, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, textX, 200);

    ctx.fillStyle = '#141413';
    ctx.font = '600 54px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, textW, 3);
    let cursorY = drawLines(ctx, titleLines, textX, 272, 66);

    ctx.fillStyle = '#3F3F46';
    ctx.font = '500 27px "Plus Jakarta Sans", sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitle, textW, 2);
    cursorY = drawLines(ctx, subLines, textX, cursorY + 18, 38);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 24px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body, textW, 5);
    cursorY = drawLines(ctx, bodyLines, textX, cursorY + 24, 38);

    let bY = Math.max(cursorY + 34, 680);
    for (const bullet of slide.bullets.slice(0, 3)) {
      ctx.fillStyle = accent;
      ctx.fillRect(textX, bY - 12, 16, 3);
      ctx.fillStyle = '#18181B';
      ctx.font = '500 23px "Plus Jakarta Sans", sans-serif';
      const lines = wrapTextLines(ctx, bullet, textW - 32, 2);
      bY = drawLines(ctx, lines, textX + 30, bY, 32) + 18;
    }
  } else if (slide.layout === 'highlights') {
    const imgX = padX;
    const imgY = 165;
    const imgW = 700;
    const imgH = 735;
    const rightX = 870;
    const rightW = SLIDE_W - padX - rightX;

    if (loadedImg) {
      drawCoverImage(ctx, loadedImg, imgX, imgY, imgW, imgH, 22);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, slide.imageCaption, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 36, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, rightX, 185);

    ctx.fillStyle = '#141413';
    ctx.font = '600 48px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, rightW, 2);
    const nextY = drawLines(ctx, titleLines, rightX, 248, 58);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 23px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body || slide.subtitle, rightW, 2);
    drawLines(ctx, bodyLines, rightX, nextY + 12, 34);

    const items =
      slide.highlights && slide.highlights.length > 0
        ? slide.highlights.slice(0, 3)
        : slide.bullets.slice(0, 3).map((b, i) => ({
            title: `Diferencial ${i + 1}`,
            description: b,
          }));

    const cardH = 148;
    const gap = 22;
    const startY = 445;

    items.forEach((item, idx) => {
      const cy = startY + idx * (cardH + gap);

      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, rightX, cy, rightW, cardH, 18);
      ctx.fill();
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.font = '500 22px "JetBrains Mono", monospace';
      ctx.fillText(String(idx + 1).padStart(2, '0'), rightX + 34, cy + 52);

      ctx.fillStyle = '#141413';
      ctx.font = '600 27px "Plus Jakarta Sans", sans-serif';
      const hTitle = wrapTextLines(ctx, item.title, rightW - 120, 1)[0] || item.title;
      ctx.fillText(hTitle, rightX + 94, cy + 52);

      ctx.fillStyle = '#52525B';
      ctx.font = '400 21px "Plus Jakarta Sans", sans-serif';
      const descLines = wrapTextLines(ctx, item.description, rightW - 120, 2);
      drawLines(ctx, descLines, rightX + 94, cy + 92, 30);
    });
  } else {
    // metrics layout: text + 3 metric cards on left, photo + caption on right
    const leftW = 940;
    const imgX = 1110;
    const imgY = 165;
    const imgW = SLIDE_W - padX - imgX;
    const imgH = 735;

    if (loadedImg) {
      drawCoverImage(ctx, loadedImg, imgX, imgY, imgW, imgH, 22);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, slide.imageCaption, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 36, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, padX, 185);

    ctx.fillStyle = '#141413';
    ctx.font = '600 50px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, leftW, 2);
    const nextY = drawLines(ctx, titleLines, padX, 250, 60);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 24px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body || slide.subtitle, leftW, 3);
    drawLines(ctx, bodyLines, padX, nextY + 14, 36);

    const metrics =
      slide.metrics && slide.metrics.length > 0
        ? slide.metrics.slice(0, 3)
        : slide.bullets.slice(0, 3).map((b, i) => ({
            value: `0${i + 1}`,
            label: 'Destaque',
            detail: b,
          }));

    const count = metrics.length;
    const gap = 24;
    const cardW = (leftW - gap * (count - 1)) / count;
    const cardY = 500;
    const cardH = 380;

    metrics.forEach((m, idx) => {
      const cx = padX + idx * (cardW + gap);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, cx, cardY, cardW, cardH, 18);
      ctx.fill();
      ctx.strokeStyle = '#E4E4E7';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = accent;
      ctx.font = '600 46px "Fraunces", Georgia, serif';
      const valLine = wrapTextLines(ctx, m.value, cardW - 52, 1)[0] || m.value;
      ctx.fillText(valLine, cx + 26, cardY + 86);

      ctx.fillStyle = '#141413';
      ctx.font = '600 23px "Plus Jakarta Sans", sans-serif';
      const lblLines = wrapTextLines(ctx, m.label, cardW - 52, 2);
      const afterLabel = drawLines(ctx, lblLines, cx + 26, cardY + 150, 32);

      ctx.fillStyle = '#52525B';
      ctx.font = '400 19px "Plus Jakarta Sans", sans-serif';
      const detLines = wrapTextLines(ctx, m.detail, cardW - 52, 4);
      drawLines(ctx, detLines, cx + 26, afterLabel + 18, 28);
    });
  }

  // Footer
  ctx.fillStyle = isDarkSlide ? 'rgba(255,255,255,0.45)' : '#71717A';
  ctx.font = '400 19px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(album.sourceUrl, padX, SLIDE_H - 46);

  return canvas;
}

export async function downloadSingleSlidePng(
  album: PresentationAlbum,
  slideIndex: number
): Promise<void> {
  const slide = album.slides[slideIndex];
  if (!slide) return;
  const canvas = await renderSlideToCanvas(album, slide, album.slides.length);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('Falha ao gerar PNG');
  const slug = slugify(album.siteName);
  triggerBlobDownload(blob, `${slug}-pagina-${String(slide.pageNumber).padStart(2, '0')}.png`);
}

export async function downloadAlbumAsPdf(
  album: PresentationAlbum,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'px',
    format: [SLIDE_W, SLIDE_H],
    hotfixes: ['px_scaling'],
  });

  const total = album.slides.length;
  for (let i = 0; i < total; i++) {
    onProgress?.(i + 1, total);
    const canvas = await renderSlideToCanvas(album, album.slides[i], total);
    const imgData = canvas.toDataURL('image/jpeg', 0.94);
    if (i > 0) {
      pdf.addPage([SLIDE_W, SLIDE_H], 'landscape');
    }
    pdf.addImage(imgData, 'JPEG', 0, 0, SLIDE_W, SLIDE_H);
  }

  const slug = slugify(album.siteName);
  pdf.save(`${slug}-album-apresentacao.pdf`);
}

export async function downloadAlbumAsImagesZip(
  album: PresentationAlbum,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const zip = new JSZip();
  const folder = zip.folder(slugify(album.siteName)) || zip;
  const total = album.slides.length;

  for (let i = 0; i < total; i++) {
    onProgress?.(i + 1, total);
    const slide = album.slides[i];
    const canvas = await renderSlideToCanvas(album, slide, total);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (blob) {
      const name = `${String(slide.pageNumber).padStart(2, '0')}-${slugify(slide.kicker)}.png`;
      folder.file(name, blob);
    }
  }

  const content = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(content, `${slugify(album.siteName)}-imagens-png.zip`);
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function downloadAlbumAsHtml(
  album: PresentationAlbum,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const total = album.slides.length;
  const renderedDataUrls: string[] = [];

  for (let i = 0; i < total; i++) {
    onProgress?.(i + 1, total);
    const canvas = await renderSlideToCanvas(album, album.slides[i], total);
    renderedDataUrls.push(canvas.toDataURL('image/jpeg', 0.92));
  }

  const safeTitle = escapeHtml(album.siteName);
  const safeUrl = escapeHtml(album.sourceUrl);
  const slidesJson = JSON.stringify(
    album.slides.map((s, idx) => ({
      pageNumber: s.pageNumber,
      kicker: s.kicker,
      title: s.title,
      image: renderedDataUrls[idx],
    }))
  );

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — Álbum de Apresentação</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #141413; color: #fafafa; min-height: 100vh; display: flex; flex-direction: column; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 16px 28px; border-bottom: 1px solid rgba(255,255,255,0.12); gap: 16px; }
    .brand { font-weight: 600; font-size: 16px; }
    .meta { font-size: 13px; color: #a1a1aa; }
    main { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; }
    .stage { width: 100%; max-width: 1200px; aspect-ratio: 16 / 9; background: #000; border-radius: 12px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.45); }
    .stage img { width: 100%; height: 100%; object-fit: contain; display: block; }
    footer { display: flex; justify-content: center; align-items: center; gap: 16px; padding: 16px 24px; border-top: 1px solid rgba(255,255,255,0.12); }
    button { background: #27272a; color: #fff; border: 1px solid rgba(255,255,255,0.14); padding: 10px 18px; border-radius: 8px; cursor: pointer; font-size: 14px; font-weight: 500; }
    button:hover { background: #3f3f46; }
    button:disabled { opacity: 0.4; cursor: not-allowed; }
    .counter { font-variant-numeric: tabular-nums; font-size: 14px; color: #d4d4d8; min-width: 72px; text-align: center; }
  </style>
</head>
<body>
  <header>
    <div>
      <span class="brand">${safeTitle}</span>
      <span class="meta"> · ${safeUrl}</span>
    </div>
    <a href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#93c5fd;font-size:13px;text-decoration:none;">Abrir site original</a>
  </header>
  <main>
    <div class="stage">
      <img id="slide-img" alt="Página do álbum" />
    </div>
  </main>
  <footer>
    <button id="prev-btn">Anterior</button>
    <span class="counter" id="counter">01 / ${String(total).padStart(2, '0')}</span>
    <button id="next-btn">Próxima</button>
  </footer>
  <script>
    const slides = ${slidesJson};
    let index = 0;
    const imgEl = document.getElementById('slide-img');
    const counterEl = document.getElementById('counter');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    function render() {
      const s = slides[index];
      imgEl.src = s.image;
      imgEl.alt = s.title;
      counterEl.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
      prevBtn.disabled = index === 0;
      nextBtn.disabled = index === slides.length - 1;
    }
    prevBtn.onclick = () => { if (index > 0) { index--; render(); } };
    nextBtn.onclick = () => { if (index < slides.length - 1) { index++; render(); } };
    window.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === ' ') { if (index < slides.length - 1) { index++; render(); } }
      if (e.key === 'ArrowLeft') { if (index > 0) { index--; render(); } }
    });
    render();
  </script>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  triggerBlobDownload(blob, `${slugify(album.siteName)}-album-interativo.html`);
}
