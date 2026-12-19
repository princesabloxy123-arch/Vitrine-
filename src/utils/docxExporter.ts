import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import type { PresentationAlbum } from '../types/album';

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
  setTimeout(() => URL.revokeObjectURL(url), 1800);
}

function normalizeHex(hex: string | undefined): string {
  const cleaned = (hex || '#2563EB').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(cleaned) ? cleaned.toUpperCase() : '2563EB';
}

async function fetchImageAsJpegBytes(
  src: string
): Promise<{ data: Uint8Array; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 7000);

    img.onload = () => {
      clearTimeout(timer);
      try {
        const natW = Math.max(1, img.naturalWidth);
        const natH = Math.max(1, img.naturalHeight);
        const targetW = Math.min(1280, natW);
        const targetH = Math.max(1, Math.round((targetW * natH) / natW));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        canvas.toBlob(
          async (blob) => {
            if (!blob) {
              resolve(null);
              return;
            }
            const buf = await blob.arrayBuffer();
            const docW = 540;
            const docH = Math.max(140, Math.min(340, Math.round((docW * natH) / natW)));
            resolve({
              data: new Uint8Array(buf),
              width: docW,
              height: docH,
            });
          },
          'image/jpeg',
          0.9
        );
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };

    img.src = src;
  });
}

function makeHairlineBorder() {
  const border = { style: BorderStyle.SINGLE, size: 4, color: 'E4E4E7' };
  return {
    top: border,
    bottom: border,
    left: border,
    right: border,
  };
}

export async function downloadAlbumAsDocx(
  album: PresentationAlbum,
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  const accentHex = normalizeHex(album.accentColor);
  const total = album.slides.length;
  const children: Array<Paragraph | Table> = [];

  const coverSlide = album.slides[0];
  const tocSlide = album.slides.find((s) => s.layout === 'toc');

  // --- PAGE 1: BOOK COVER ---
  onProgress?.(1, total);
  children.push(
    new Paragraph({
      spacing: { before: 120, after: 140 },
      children: [
        new TextRun({
          text: `${(coverSlide?.kicker || 'EBOOK DE APRESENTAÇÃO').toUpperCase()}  ·  ${total} PÁGINAS`,
          bold: true,
          size: 20,
          color: accentHex,
          font: 'Calibri',
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      heading: HeadingLevel.TITLE,
      spacing: { after: 180 },
      children: [
        new TextRun({
          text: coverSlide?.title || album.siteName,
          bold: true,
          size: 52,
          color: '141413',
          font: 'Georgia',
        }),
      ],
    })
  );

  children.push(
    new Paragraph({
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: coverSlide?.subtitle || album.tagline,
          size: 26,
          color: '3F3F46',
          font: 'Calibri',
        }),
      ],
    })
  );

  if (album.ebookAuthor) {
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({
            text: album.ebookAuthor,
            bold: true,
            size: 22,
            color: '52525B',
            font: 'Calibri',
          }),
        ],
      })
    );
  }

  children.push(
    new Paragraph({
      spacing: { after: 280 },
      children: [
        new TextRun({
          text: 'Link oficial do projeto: ',
          size: 21,
          color: '52525B',
          font: 'Calibri',
        }),
        new ExternalHyperlink({
          link: album.sourceUrl,
          children: [
            new TextRun({
              text: album.sourceUrl,
              style: 'Hyperlink',
              color: accentHex,
              underline: {},
              size: 21,
              font: 'Consolas',
            }),
          ],
        }),
      ],
    })
  );

  const coverImgSrc = coverSlide?.imageUrl || album.coverImage;
  if (coverImgSrc) {
    const imgData = await fetchImageAsJpegBytes(coverImgSrc);
    if (imgData) {
      children.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { before: 80, after: 100 },
          children: [
            new ImageRun({
              type: 'jpg',
              data: imgData.data,
              transformation: {
                width: imgData.width,
                height: imgData.height,
              },
            }),
          ],
        })
      );
      if (coverSlide?.imageCaption) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 220 },
            children: [
              new TextRun({
                text: `Fig. 01 — ${coverSlide.imageCaption}`,
                italics: true,
                size: 19,
                color: '71717A',
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }
  }

  if (coverSlide?.body) {
    children.push(
      new Paragraph({
        spacing: { before: 120, after: 160, line: 340 },
        children: [
          new TextRun({
            text: coverSlide.body,
            size: 23,
            color: '27272A',
            font: 'Calibri',
          }),
        ],
      })
    );
  }

  if (coverSlide?.bullets && coverSlide.bullets.length > 0) {
    for (const b of coverSlide.bullets) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: b,
              size: 22,
              color: '18181B',
              font: 'Calibri',
            }),
          ],
        })
      );
    }
  }

  // --- REMAINING CHAPTERS ---
  for (let i = 1; i < album.slides.length; i++) {
    const slide = album.slides[i];
    onProgress?.(i + 1, total);

    children.push(new Paragraph({ children: [new PageBreak()] }));

    const headerLabel = slide.routePath
      ? `PÁGINA ${String(slide.pageNumber).padStart(2, '0')}  ·  ${slide.kicker.toUpperCase()}  ·  ${slide.routePath}`
      : `PÁGINA ${String(slide.pageNumber).padStart(2, '0')}  ·  ${slide.kicker.toUpperCase()}`;

    children.push(
      new Paragraph({
        spacing: { before: 60, after: 100 },
        children: [
          new TextRun({
            text: headerLabel,
            bold: true,
            size: 19,
            color: accentHex,
            font: 'Calibri',
          }),
        ],
      })
    );

    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        spacing: { after: 140 },
        children: [
          new TextRun({
            text: slide.title,
            bold: true,
            size: 38,
            color: '141413',
            font: 'Georgia',
          }),
        ],
      })
    );

    if (slide.subtitle) {
      children.push(
        new Paragraph({
          spacing: { after: 180 },
          children: [
            new TextRun({
              text: slide.subtitle,
              size: 24,
              color: '52525B',
              font: 'Calibri',
            }),
          ],
        })
      );
    }

    // Table of contents layout
    if (slide.layout === 'toc') {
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

      const tocRows = entries.map(
        (entry) =>
          new TableRow({
            children: [
              new TableCell({
                width: { size: 12, type: WidthType.PERCENTAGE },
                borders: makeHairlineBorder(),
                shading: { type: ShadingType.CLEAR, fill: 'FAF9F6' },
                children: [
                  new Paragraph({
                    spacing: { before: 80, after: 80 },
                    children: [
                      new TextRun({
                        text: String(entry.pageNumber).padStart(2, '0'),
                        bold: true,
                        size: 21,
                        color: accentHex,
                        font: 'Consolas',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 54, type: WidthType.PERCENTAGE },
                borders: makeHairlineBorder(),
                children: [
                  new Paragraph({
                    spacing: { before: 80, after: 80 },
                    children: [
                      new TextRun({
                        text: entry.label,
                        bold: true,
                        size: 21,
                        color: '141413',
                        font: 'Calibri',
                      }),
                    ],
                  }),
                ],
              }),
              new TableCell({
                width: { size: 34, type: WidthType.PERCENTAGE },
                borders: makeHairlineBorder(),
                children: [
                  new Paragraph({
                    spacing: { before: 80, after: 80 },
                    children: [
                      new TextRun({
                        text: entry.routePath || '-',
                        size: 19,
                        color: '71717A',
                        font: 'Consolas',
                      }),
                    ],
                  }),
                ],
              }),
            ],
          })
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: tocRows,
        })
      );
      children.push(new Paragraph({ spacing: { after: 180 }, children: [] }));
    }

    // Embedded Chapter Screenshot
    if (slide.imageUrl && slide.id !== tocSlide?.id) {
      const imgData = await fetchImageAsJpegBytes(slide.imageUrl);
      if (imgData) {
        children.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { before: 80, after: 80 },
            children: [
              new ImageRun({
                type: 'jpg',
                data: imgData.data,
                transformation: {
                  width: imgData.width,
                  height: imgData.height,
                },
              }),
            ],
          })
        );
        if (slide.imageCaption) {
          const capType =
            slide.captureType === 'projeto-interno'
              ? 'Projeto Interno · '
              : slide.captureType === 'aba'
                ? 'Aba Interativa · '
                : slide.captureType === 'diretorio'
                  ? 'Menu / Diretório · '
                  : '';
          children.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { after: 200 },
              children: [
                new TextRun({
                  text: `Fig. ${String(slide.pageNumber).padStart(2, '0')} — ${capType}${slide.imageCaption}`,
                  italics: true,
                  size: 19,
                  color: '71717A',
                  font: 'Calibri',
                }),
              ],
            })
          );
        }
      }
    }

    // Body paragraphs
    if (slide.body) {
      const bodyParas = slide.body.split(/\n+/).filter((p) => p.trim().length > 0);
      for (const paraText of bodyParas) {
        children.push(
          new Paragraph({
            spacing: { after: 150, line: 340 },
            children: [
              new TextRun({
                text: paraText.trim(),
                size: 23,
                color: '27272A',
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }

    // Highlights
    if (slide.highlights && slide.highlights.length > 0) {
      for (let hIdx = 0; hIdx < slide.highlights.length; hIdx++) {
        const item = slide.highlights[hIdx];
        children.push(
          new Paragraph({
            spacing: { before: 80, after: 90 },
            children: [
              new TextRun({
                text: `${String(hIdx + 1).padStart(2, '0')}. ${item.title}: `,
                bold: true,
                size: 22,
                color: '141413',
                font: 'Calibri',
              }),
              new TextRun({
                text: item.description,
                size: 22,
                color: '3F3F46',
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }

    // Metrics table
    if (slide.metrics && slide.metrics.length > 0) {
      const metricCells = slide.metrics.slice(0, 3).map(
        (m) =>
          new TableCell({
            width: { size: 33, type: WidthType.PERCENTAGE },
            borders: makeHairlineBorder(),
            shading: { type: ShadingType.CLEAR, fill: 'FAF9F6' },
            children: [
              new Paragraph({
                spacing: { before: 100, after: 40 },
                children: [
                  new TextRun({
                    text: m.value,
                    bold: true,
                    size: 32,
                    color: accentHex,
                    font: 'Georgia',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 40 },
                children: [
                  new TextRun({
                    text: m.label,
                    bold: true,
                    size: 21,
                    color: '141413',
                    font: 'Calibri',
                  }),
                ],
              }),
              new Paragraph({
                spacing: { after: 100 },
                children: [
                  new TextRun({
                    text: m.detail,
                    size: 19,
                    color: '52525B',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          })
      );

      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [new TableRow({ children: metricCells })],
        })
      );
      children.push(new Paragraph({ spacing: { after: 140 }, children: [] }));
    }

    // Bullets
    if (slide.bullets && slide.bullets.length > 0 && slide.layout !== 'custom') {
      for (const b of slide.bullets) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 80 },
            children: [
              new TextRun({
                text: b,
                size: 22,
                color: '18181B',
                font: 'Calibri',
              }),
            ],
          })
        );
      }
    }

    // Custom link, captured route URL, or CTA link
    const linkHref =
      slide.customLink || slide.sourceRouteUrl || (slide.layout === 'cta' ? album.sourceUrl : '');
    if (linkHref) {
      children.push(
        new Paragraph({
          spacing: { before: 160, after: 120 },
          children: [
            new TextRun({
              text: 'Acessar link: ',
              bold: true,
              size: 22,
              color: '141413',
              font: 'Calibri',
            }),
            new ExternalHyperlink({
              link: linkHref,
              children: [
                new TextRun({
                  text: linkHref,
                  style: 'Hyperlink',
                  color: accentHex,
                  underline: {},
                  size: 22,
                  font: 'Consolas',
                }),
              ],
            }),
          ],
        })
      );
    }
  }

  const doc = new Document({
    creator: album.ebookAuthor || 'Fólio',
    title: `${album.siteName} — Livro de Apresentação`,
    description: album.tagline,
    sections: [
      {
        properties: {
          page: {
            margin: {
              top: 900,
              right: 900,
              bottom: 900,
              left: 900,
            },
          },
        },
        headers: {
          default: new Header({
            children: [
              new Paragraph({
                alignment: AlignmentType.RIGHT,
                children: [
                  new TextRun({
                    text: `${album.siteName}  ·  ${album.domain}`,
                    size: 17,
                    color: '71717A',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({
                    text: `${album.sourceUrl}  ·  Página `,
                    size: 17,
                    color: '71717A',
                    font: 'Calibri',
                  }),
                  new TextRun({
                    children: [PageNumber.CURRENT],
                    size: 17,
                    color: '71717A',
                    font: 'Calibri',
                  }),
                ],
              }),
            ],
          }),
        },
        children,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  triggerBlobDownload(blob, `${slugify(album.siteName)}-livro-apresentacao.docx`);
}
