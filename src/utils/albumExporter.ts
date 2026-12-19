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
      .replace(/^-+|-+$/g, '') || 'ebook'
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

function getCanvasCaptureLabel(captureType?: AlbumSlide['captureType']): string {
  switch (captureType) {
    case 'projeto-interno':
      return 'Projeto Interno';
    case 'aba':
      return 'Aba Interativa';
    case 'diretorio':
      return 'Menu / Diretório';
    case 'scroll':
      return 'Seção Interna';
    case 'home':
      return 'Tela Principal';
    case 'custom':
      return 'Capítulo Próprio';
    default:
      return 'Captura Real';
  }
}

/**
 * Draws a crisp studio browser window around a real screenshot, preserving the
 * full 16:9 width without cropping off sidebars, navigation menus, or panels.
 */
function drawFramedScreenshot(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  addressLabel: string,
  isDark: boolean
): { bottomY: number } {
  const barH = 44;
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const contentMaxH = Math.max(120, boxH - barH);

  let frameW = boxW;
  let contentH = frameW / Math.max(0.5, imgRatio);
  if (contentH > contentMaxH) {
    contentH = contentMaxH;
    frameW = contentH * imgRatio;
  }
  const frameH = barH + contentH;
  const fx = boxX + (boxW - frameW) / 2;
  const fy = boxY + (boxH - frameH) / 2;
  const radius = 18;

  ctx.save();
  ctx.shadowColor = isDark ? 'rgba(0,0,0,0.48)' : 'rgba(20,20,19,0.12)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = isDark ? '#1B1B19' : '#FFFFFF';
  drawRoundedRect(ctx, fx, fy, frameW, frameH, radius);
  ctx.fill();
  ctx.restore();

  // Outer clip & border
  ctx.save();
  drawRoundedRect(ctx, fx, fy, frameW, frameH, radius);
  ctx.clip();

  // Top browser chrome bar
  ctx.fillStyle = isDark ? '#232320' : '#FAF9F6';
  ctx.fillRect(fx, fy, frameW, barH);

  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : '#E4E4E7';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(fx, fy + barH);
  ctx.lineTo(fx + frameW, fy + barH);
  ctx.stroke();

  // Quiet monochrome chrome dots
  const dotY = fy + barH / 2;
  const dotColors = isDark
    ? ['rgba(255,255,255,0.28)', 'rgba(255,255,255,0.2)', 'rgba(255,255,255,0.14)']
    : ['#D4D4D8', '#E4E4E7', '#E4E4E7'];
  dotColors.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.arc(fx + 24 + i * 16, dotY, 5, 0, Math.PI * 2);
    ctx.fill();
  });

  // Route address text
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.68)' : '#52525B';
  ctx.font = '500 17px "JetBrains Mono", monospace';
  const maxAddrW = Math.max(80, frameW - 120);
  const addrClipped = addressLabel.length > 52 ? `${addressLabel.slice(0, 50)}…` : addressLabel;
  ctx.save();
  ctx.beginPath();
  ctx.rect(fx + 82, fy, maxAddrW, barH);
  ctx.clip();
  ctx.fillText(addrClipped, fx + 82, dotY + 6);
  ctx.restore();

  // Screenshot image area (exact uncropped fit)
  ctx.fillStyle = isDark ? '#121210' : '#F4F4F1';
  ctx.fillRect(fx, fy + barH, frameW, contentH);
  ctx.drawImage(img, fx, fy + barH, frameW, contentH);

  ctx.restore();

  // Crisp hairline frame outline
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.16)' : '#E4E4E7';
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, fx, fy, frameW, frameH, radius);
  ctx.stroke();
  ctx.restore();

  return { bottomY: fy + frameH };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 6
): string[] {
  if (!text) return [];
  const paragraphs = text.trim().split(/\n+/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/);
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
    if (currentLine) {
      lines.push(currentLine);
      if (lines.length >= maxLines) {
        return lines;
      }
    }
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
  const headerLeft = slide.routePath
    ? `${album.siteName}  ·  ${album.domain}  ·  ${slide.routePath}`
    : `${album.siteName}  ·  ${album.domain}`;
  ctx.fillText(headerLeft.slice(0, 96), padX, headerY);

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

    const frameAddr = slide.routePath
      ? `${album.domain}${slide.routePath.startsWith('/') ? slide.routePath : ` · ${slide.routePath}`}`
      : album.domain;
    const captureTag = getCanvasCaptureLabel(slide.captureType);

    if (loadedImg) {
      drawFramedScreenshot(ctx, loadedImg, imgX, imgY, imgW, imgH, frameAddr, true);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.domain);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, `${captureTag} · ${slide.imageCaption}`, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 34, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    const kickerText = isCta
      ? slide.kicker
      : `${slide.kicker}  ·  ${totalSlides} páginas detalhadas`;
    ctx.fillText(kickerText, textX, 195);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 62px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, leftW, 3);
    let nextY = drawLines(ctx, titleLines, textX, 272, 74);

    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    ctx.font = '400 26px "Plus Jakarta Sans", sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitle, leftW, 2);
    nextY = drawLines(ctx, subLines, textX, nextY + 20, 38);

    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = '400 23px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body, leftW, 4);
    drawLines(ctx, bodyLines, textX, nextY + 20, 34);

    if (!isCta) {
      let bulletY = 740;
      ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
      for (const bullet of slide.bullets.slice(0, 3)) {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(textX + 8, bulletY - 7, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,0.84)';
        const bLines = wrapTextLines(ctx, bullet, leftW - 36, 1);
        ctx.fillText(bLines[0] || bullet, textX + 28, bulletY);
        bulletY += 38;
      }
    }

    const linkBoxY = isCta ? 810 : 885;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    drawRoundedRect(ctx, textX, linkBoxY, leftW, 76, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.18)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '500 23px "JetBrains Mono", monospace';
    const targetHref = slide.customLink || album.sourceUrl;
    const urlText = wrapTextLines(ctx, targetHref, leftW - 64, 1)[0] || targetHref;
    ctx.fillText(urlText, textX + 32, linkBoxY + 46);
  } else if (slide.layout === 'toc') {
    const leftW = 680;
    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, padX, 185);

    ctx.fillStyle = '#141413';
    ctx.font = '600 48px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, leftW, 2);
    const nextY = drawLines(ctx, titleLines, padX, 248, 58);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body || slide.subtitle, leftW, 4);
    drawLines(ctx, bodyLines, padX, nextY + 14, 34);

    const thumbY = 500;
    const thumbH = 400;
    if (loadedImg) {
      drawFramedScreenshot(ctx, loadedImg, padX, thumbY, leftW, thumbH, album.domain, false);
    } else {
      drawAbstractVisualPlaceholder(ctx, padX, thumbY, leftW, thumbH, accent, album.domain);
    }

    // Right column TOC Card
    const boxX = 840;
    const boxW = SLIDE_W - padX - boxX;
    const boxY = 165;
    const boxH = 775;

    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, 20);
    ctx.fill();
    ctx.strokeStyle = '#E4E4E7';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#141413';
    ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('Índice de Capítulos e Menus Capturados', boxX + 40, boxY + 56);

    ctx.strokeStyle = '#F4F4F5';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(boxX + 40, boxY + 82);
    ctx.lineTo(boxX + boxW - 40, boxY + 82);
    ctx.stroke();

    const entries =
      slide.tocEntries && slide.tocEntries.length > 0
        ? slide.tocEntries
        : album.slides
            .filter((s) => s.pageNumber !== slide.pageNumber)
            .map((s) => ({
              pageNumber: s.pageNumber,
              label: s.title,
              routePath: s.routePath || s.kicker,
            }));

    const colW = (boxW - 110) / 2;
    entries.slice(0, 14).forEach((entry, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const ex = boxX + 40 + col * (colW + 30);
      const ey = boxY + 132 + row * 88;

      ctx.fillStyle = accent;
      ctx.font = '600 22px "JetBrains Mono", monospace';
      ctx.fillText(String(entry.pageNumber).padStart(2, '0'), ex, ey);

      ctx.fillStyle = '#141413';
      ctx.font = '600 21px "Plus Jakarta Sans", sans-serif';
      const lbl = wrapTextLines(ctx, entry.label, colW - 55, 1)[0] || entry.label;
      ctx.fillText(lbl, ex + 48, ey);

      if (entry.routePath) {
        ctx.fillStyle = '#71717A';
        ctx.font = '400 17px "JetBrains Mono", monospace';
        const rp = wrapTextLines(ctx, entry.routePath, colW - 55, 1)[0] || entry.routePath;
        ctx.fillText(rp, ex + 48, ey + 28);
      }
    });
  } else if (
    slide.layout === 'directory' ||
    slide.layout === 'overview' ||
    slide.layout === 'gallery' ||
    slide.layout === 'custom'
  ) {
    const isGallery = slide.layout === 'gallery';
    const textX = isGallery ? 1050 : padX;
    const textW = 770;
    const imgX = isGallery ? padX : 960;
    const imgW = isGallery ? 860 : SLIDE_W - padX - 960;
    const imgY = 165;
    const imgH = 740;

    const dirAddr = slide.routePath
      ? `${album.domain}${slide.routePath.startsWith('/') ? slide.routePath : ` · ${slide.routePath}`}`
      : album.domain;
    const dirCaptureTag = getCanvasCaptureLabel(slide.captureType);

    if (loadedImg) {
      drawFramedScreenshot(ctx, loadedImg, imgX, imgY, imgW, imgH, dirAddr, false);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, `${dirCaptureTag} · ${slide.imageCaption}`, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 34, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    const topLabel = slide.routePath ? `${slide.kicker}  ·  ${slide.routePath}` : slide.kicker;
    ctx.fillText(topLabel.slice(0, 62), textX, 195);

    ctx.fillStyle = '#141413';
    ctx.font = '600 50px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, textW, 3);
    let cursorY = drawLines(ctx, titleLines, textX, 265, 62);

    ctx.fillStyle = '#3F3F46';
    ctx.font = '500 25px "Plus Jakarta Sans", sans-serif';
    const subLines = wrapTextLines(ctx, slide.subtitle, textW, 2);
    cursorY = drawLines(ctx, subLines, textX, cursorY + 14, 36);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 23px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(
      ctx,
      slide.body,
      textW,
      slide.layout === 'custom' ? 9 : 6
    );
    cursorY = drawLines(ctx, bodyLines, textX, cursorY + 20, 35);

    if (slide.layout === 'custom' && slide.customLink) {
      const boxY = Math.max(cursorY + 34, 825);
      ctx.fillStyle = '#FFFFFF';
      drawRoundedRect(ctx, textX, boxY, textW, 76, 16);
      ctx.fill();
      ctx.strokeStyle = '#D4D4D8';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#141413';
      ctx.font = '500 22px "JetBrains Mono", monospace';
      const linkLine = wrapTextLines(ctx, slide.customLink, textW - 56, 1)[0] || slide.customLink;
      ctx.fillText(linkLine, textX + 28, boxY + 46);
    } else {
      let bY = Math.max(cursorY + 30, 665);
      for (const bullet of slide.bullets.slice(0, 4)) {
        if (bY > 920) break;
        ctx.fillStyle = accent;
        ctx.fillRect(textX, bY - 11, 16, 3);
        ctx.fillStyle = '#18181B';
        ctx.font = '500 22px "Plus Jakarta Sans", sans-serif';
        const lines = wrapTextLines(ctx, bullet, textW - 32, 2);
        bY = drawLines(ctx, lines, textX + 30, bY, 30) + 16;
      }
    }
  } else if (slide.layout === 'highlights') {
    const imgX = padX;
    const imgY = 165;
    const imgW = 700;
    const imgH = 735;
    const rightX = 870;
    const rightW = SLIDE_W - padX - rightX;

    const hiAddr = slide.routePath
      ? `${album.domain}${slide.routePath.startsWith('/') ? slide.routePath : ` · ${slide.routePath}`}`
      : album.domain;
    const hiTag = getCanvasCaptureLabel(slide.captureType);

    if (loadedImg) {
      drawFramedScreenshot(ctx, loadedImg, imgX, imgY, imgW, imgH, hiAddr, false);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, `${hiTag} · ${slide.imageCaption}`, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 34, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, rightX, 185);

    ctx.fillStyle = '#141413';
    ctx.font = '600 46px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, rightW, 2);
    const nextY = drawLines(ctx, titleLines, rightX, 246, 56);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 22px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body || slide.subtitle, rightW, 3);
    drawLines(ctx, bodyLines, rightX, nextY + 12, 32);

    const items =
      slide.highlights && slide.highlights.length > 0
        ? slide.highlights.slice(0, 3)
        : slide.bullets.slice(0, 3).map((b, i) => ({
            title: `Diferencial ${i + 1}`,
            description: b,
          }));

    const cardH = 148;
    const gap = 22;
    const startY = 455;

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
      ctx.font = '600 26px "Plus Jakarta Sans", sans-serif';
      const hTitle = wrapTextLines(ctx, item.title, rightW - 120, 1)[0] || item.title;
      ctx.fillText(hTitle, rightX + 94, cy + 52);

      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const descLines = wrapTextLines(ctx, item.description, rightW - 120, 2);
      drawLines(ctx, descLines, rightX + 94, cy + 90, 28);
    });
  } else {
    // metrics layout
    const leftW = 940;
    const imgX = 1110;
    const imgY = 165;
    const imgW = SLIDE_W - padX - imgX;
    const imgH = 735;

    const metAddr = slide.routePath
      ? `${album.domain}${slide.routePath.startsWith('/') ? slide.routePath : ` · ${slide.routePath}`}`
      : album.domain;
    const metTag = getCanvasCaptureLabel(slide.captureType);

    if (loadedImg) {
      drawFramedScreenshot(ctx, loadedImg, imgX, imgY, imgW, imgH, metAddr, false);
    } else {
      drawAbstractVisualPlaceholder(ctx, imgX, imgY, imgW, imgH, accent, slide.imageCaption || album.siteName);
    }

    if (slide.imageCaption) {
      ctx.fillStyle = '#52525B';
      ctx.font = '400 20px "Plus Jakarta Sans", sans-serif';
      const cap = wrapTextLines(ctx, `${metTag} · ${slide.imageCaption}`, imgW, 2);
      drawLines(ctx, cap, imgX, imgY + imgH + 34, 28);
    }

    ctx.fillStyle = accent;
    ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(slide.kicker, padX, 185);

    ctx.fillStyle = '#141413';
    ctx.font = '600 48px "Fraunces", Georgia, serif';
    const titleLines = wrapTextLines(ctx, slide.title, leftW, 2);
    const nextY = drawLines(ctx, titleLines, padX, 248, 58);

    ctx.fillStyle = '#52525B';
    ctx.font = '400 23px "Plus Jakarta Sans", sans-serif';
    const bodyLines = wrapTextLines(ctx, slide.body || slide.subtitle, leftW, 3);
    drawLines(ctx, bodyLines, padX, nextY + 14, 34);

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
    const cardY = 505;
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
      ctx.font = '600 44px "Fraunces", Georgia, serif';
      const valLine = wrapTextLines(ctx, m.value, cardW - 52, 1)[0] || m.value;
      ctx.fillText(valLine, cx + 26, cardY + 84);

      ctx.fillStyle = '#141413';
      ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
      const lblLines = wrapTextLines(ctx, m.label, cardW - 52, 2);
      const afterLabel = drawLines(ctx, lblLines, cx + 26, cardY + 146, 30);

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
    const slide = album.slides[i];
    const canvas = await renderSlideToCanvas(album, slide, total);
    const imgData = canvas.toDataURL('image/jpeg', 0.93);
    if (i > 0) {
      pdf.addPage([SLIDE_W, SLIDE_H], 'landscape');
    }
    pdf.addImage(imgData, 'JPEG', 0, 0, SLIDE_W, SLIDE_H);

    // Clickable URL annotations on cover, custom text pages, and CTA
    const linkTarget = slide.customLink || album.sourceUrl;
    if (slide.layout === 'cover') {
      pdf.link(110, 885, 860, 76, { url: linkTarget });
    } else if (slide.layout === 'cta') {
      pdf.link(900, 810, SLIDE_W - 110 - 900, 76, { url: linkTarget });
    } else if (slide.layout === 'custom' && slide.customLink) {
      pdf.link(110, 825, 770, 76, { url: slide.customLink });
    }
  }

  const slug = slugify(album.siteName);
  pdf.save(`${slug}-ebook-apresentacao.pdf`);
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
  triggerBlobDownload(content, `${slugify(album.siteName)}-ebook-paginas-png.zip`);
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
    renderedDataUrls.push(canvas.toDataURL('image/jpeg', 0.91));
  }

  const safeTitle = escapeHtml(album.siteName);
  const safeUrl = escapeHtml(album.sourceUrl);
  const slidesJson = JSON.stringify(
    album.slides.map((s, idx) => ({
      pageNumber: s.pageNumber,
      kicker: s.kicker,
      routePath: s.routePath || '',
      title: s.title,
      link: s.customLink || album.sourceUrl,
      image: renderedDataUrls[idx],
    }))
  );

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle} — eBook de Apresentação</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: system-ui, -apple-system, sans-serif; background: #141413; color: #fafafa; min-height: 100vh; display: flex; flex-direction: column; }
    header { display: flex; justify-content: space-between; align-items: center; padding: 14px 24px; border-bottom: 1px solid rgba(255,255,255,0.12); gap: 16px; flex-wrap: wrap; }
    .brand { font-weight: 600; font-size: 16px; }
    .meta { font-size: 13px; color: #a1a1aa; }
    .workspace { flex: 1; display: grid; grid-template-columns: 280px 1fr; min-height: 0; }
    aside { border-right: 1px solid rgba(255,255,255,0.1); padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; }
    .aside-title { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; color: #a1a1aa; margin-bottom: 6px; }
    .chapter-btn { width: 100%; text-align: left; background: transparent; border: 1px solid transparent; padding: 10px 12px; border-radius: 8px; cursor: pointer; color: #e4e4e7; }
    .chapter-btn:hover { background: rgba(255,255,255,0.06); }
    .chapter-btn.active { background: rgba(37,99,235,0.18); border-color: #2563eb; color: #fff; }
    .ch-num { font-size: 11px; color: #93c5fd; font-family: monospace; display: block; }
    .ch-title { font-size: 13px; font-weight: 500; margin-top: 2px; display: block; }
    main { display: flex; align-items: center; justify-content: center; padding: 24px; }
    .stage { width: 100%; max-width: 1160px; aspect-ratio: 16 / 9; background: #000; border-radius: 12px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,0.45); }
    .stage img { width: 100%; height: 100%; object-fit: contain; display: block; }
    footer { display: flex; justify-content: space-between; align-items: center; gap: 16px; padding: 14px 24px; border-top: 1px solid rgba(255,255,255,0.12); flex-wrap: wrap; }
    .nav-btns { display: flex; align-items: center; gap: 12px; }
    .nav-btn { background: #27272a; color: #fff; border: 1px solid rgba(255,255,255,0.14); padding: 9px 16px; border-radius: 8px; cursor: pointer; font-size: 13px; font-weight: 500; }
    .nav-btn:hover { background: #3f3f46; }
    .nav-btn:disabled { opacity: 0.4; cursor: not-allowed; }
    .counter { font-variant-numeric: tabular-nums; font-size: 13px; color: #d4d4d8; min-width: 72px; text-align: center; }
    @media (max-width: 900px) { .workspace { grid-template-columns: 1fr; } aside { display: none; } }
  </style>
</head>
<body>
  <header>
    <div>
      <span class="brand">${safeTitle}</span>
      <span class="meta"> · eBook de Apresentação · ${safeUrl}</span>
    </div>
    <a id="active-link" href="${safeUrl}" target="_blank" rel="noopener noreferrer" style="color:#93c5fd;font-size:13px;text-decoration:none;border:1px solid rgba(147,197,253,0.35);padding:7px 14px;border-radius:8px;">Acessar link do capítulo</a>
  </header>
  <div class="workspace">
    <aside id="toc-list">
      <div class="aside-title">Sumário (${total} páginas)</div>
    </aside>
    <main>
      <div class="stage">
        <img id="slide-img" alt="Página do eBook" />
      </div>
    </main>
  </div>
  <footer>
    <div id="chapter-label" class="meta"></div>
    <div class="nav-btns">
      <button class="nav-btn" id="prev-btn">Anterior</button>
      <span class="counter" id="counter">01 / ${String(total).padStart(2, '0')}</span>
      <button class="nav-btn" id="next-btn">Próxima</button>
    </div>
  </footer>
  <script>
    const slides = ${slidesJson};
    let index = 0;
    const imgEl = document.getElementById('slide-img');
    const counterEl = document.getElementById('counter');
    const prevBtn = document.getElementById('prev-btn');
    const nextBtn = document.getElementById('next-btn');
    const tocList = document.getElementById('toc-list');
    const chapterLabel = document.getElementById('chapter-label');
    const activeLink = document.getElementById('active-link');
    const btnRefs = [];

    slides.forEach((s, i) => {
      const btn = document.createElement('button');
      btn.className = 'chapter-btn';
      btn.type = 'button';
      const num = document.createElement('span');
      num.className = 'ch-num';
      num.textContent = String(s.pageNumber).padStart(2, '0') + ' · ' + (s.routePath || s.kicker);
      const ttl = document.createElement('span');
      ttl.className = 'ch-title';
      ttl.textContent = s.title;
      btn.appendChild(num);
      btn.appendChild(ttl);
      btn.onclick = () => { index = i; render(); };
      tocList.appendChild(btn);
      btnRefs.push(btn);
    });

    function render() {
      const s = slides[index];
      imgEl.src = s.image;
      imgEl.alt = s.title;
      counterEl.textContent = String(index + 1).padStart(2, '0') + ' / ' + String(slides.length).padStart(2, '0');
      chapterLabel.textContent = s.kicker + (s.routePath ? ' · ' + s.routePath : '');
      activeLink.href = s.link;
      prevBtn.disabled = index === 0;
      nextBtn.disabled = index === slides.length - 1;
      btnRefs.forEach((b, i) => b.classList.toggle('active', i === index));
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
  triggerBlobDownload(blob, `${slugify(album.siteName)}-ebook-interativo.html`);
}
