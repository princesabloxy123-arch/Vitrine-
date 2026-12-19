import { FormEvent, useEffect, useState } from 'react';
import {
  BookText,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Pencil,
  Video,
  X,
} from 'lucide-react';
import type { AlbumSlide, PresentationAlbum } from '../types/album';
import {
  downloadAlbumAsHtml,
  downloadAlbumAsImagesZip,
  downloadAlbumAsPdf,
  downloadSingleSlidePng,
} from '../utils/albumExporter';
import { downloadAlbumAsDocx } from '../utils/docxExporter';
import {
  generateFlashPresentationVideo,
  triggerVideoBlobDownload,
  type FlashVideoResult,
} from '../utils/flashVideoExporter';
import SlideCanvasPreview from './SlideCanvasPreview';

interface AlbumViewerProps {
  album: PresentationAlbum;
  isSample: boolean;
  onUpdateSlide: (slideIndex: number, patch: Partial<AlbumSlide>) => void;
  onInsertCustomSlide?: (input: {
    title: string;
    body: string;
    link?: string;
    imageUrl?: string;
  }) => number;
}

export default function AlbumViewer({
  album,
  isSample,
  onUpdateSlide,
  onInsertCustomSlide,
}: AlbumViewerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [isAddingText, setIsAddingText] = useState(false);
  const [customTitle, setCustomTitle] = useState('');
  const [customBody, setCustomBody] = useState('');
  const [customLink, setCustomLink] = useState('');
  const [selectedImageUrl, setSelectedImageUrl] = useState<string>('');

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [videoPaceSeconds, setVideoPaceSeconds] = useState<2 | 3 | 4.5>(2);
  const [flashVideoResult, setFlashVideoResult] = useState<FlashVideoResult | null>(null);

  useEffect(() => {
    setActiveIndex(0);
    setIsEditing(false);
    setIsAddingText(false);
    setSelectedImageUrl(album.coverImage || album.extractedImages[0] || '');
    setFlashVideoResult(null);
  }, [album.id, album.coverImage, album.extractedImages]);

  useEffect(() => {
    const currentUrl = flashVideoResult?.objectUrl;
    return () => {
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
      }
    };
  }, [flashVideoResult]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        return;
      }
      if (e.key === 'ArrowRight') {
        setActiveIndex((prev) => Math.min(album.slides.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [album.slides.length, isFullscreen]);

  const activeSlide = album.slides[activeIndex] || album.slides[0];

  const handleInsertSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!onInsertCustomSlide) return;
    if (!customTitle.trim() && !customBody.trim()) return;

    const insertedIdx = onInsertCustomSlide({
      title: customTitle.trim() || 'Apresentação Complementar',
      body: customBody.trim() || customTitle.trim(),
      link: customLink.trim() || album.sourceUrl,
      imageUrl: selectedImageUrl || album.coverImage || album.extractedImages[0],
    });
    setCustomTitle('');
    setCustomBody('');
    setCustomLink('');
    setIsAddingText(false);
    setActiveIndex(insertedIdx);
  };

  const handleExport = async (kind: 'pdf' | 'docx' | 'video' | 'zip' | 'html' | 'png') => {
    if (isExporting) return;
    setExportError(null);
    setIsExporting(true);
    try {
      if (kind === 'png') {
        setExportStatus('Gerando imagem PNG...');
        await downloadSingleSlidePng(album, activeIndex);
      } else if (kind === 'pdf') {
        setExportStatus('Preparando eBook PDF...');
        await downloadAlbumAsPdf(album, (curr, total) => {
          setExportStatus(`Montando eBook PDF (${curr}/${total})...`);
        });
      } else if (kind === 'docx') {
        setExportStatus('Preparando livro Word (.docx)...');
        await downloadAlbumAsDocx(album, (curr, total) => {
          setExportStatus(`Montando livro Word (${curr}/${total})...`);
        });
      } else if (kind === 'video') {
        setExportStatus('Iniciando vídeo flash de apresentação...');
        const result = await generateFlashPresentationVideo(
          album,
          { secondsPerSlide: videoPaceSeconds },
          (msg) => setExportStatus(msg)
        );
        setFlashVideoResult(result);
      } else if (kind === 'zip') {
        setExportStatus('Empacotando páginas PNG...');
        await downloadAlbumAsImagesZip(album, (curr, total) => {
          setExportStatus(`Renderizando PNG (${curr}/${total})...`);
        });
      } else {
        setExportStatus('Gerando eBook HTML interativo...');
        await downloadAlbumAsHtml(album, (curr, total) => {
          setExportStatus(`Preparando capítulos (${curr}/${total})...`);
        });
      }
      setExportStatus('Download concluído');
      setTimeout(() => setExportStatus(null), 2800);
    } catch (err) {
      setExportStatus(null);
      setExportError(
        err instanceof Error ? err.message : 'Erro ao exportar o material. Tente novamente.'
      );
    } finally {
      setIsExporting(false);
    }
  };

  const availableImages = Array.from(
    new Set(
      [
        album.coverImage,
        ...album.extractedImages,
        ...album.slides.map((s) => s.imageUrl),
      ].filter((u): u is string => Boolean(u))
    )
  ).slice(0, 12);

  return (
    <section id="album" className="py-10 lg:py-14 border-t border-[#E4E4E7]">
      <div className="max-w-[1200px] mx-auto px-6">
        {/* Album Metadata & Controls Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-6">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B]">
              <span>{isSample ? 'Prévia de demonstração' : 'eBook de apresentação'}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{album.style}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{album.slides.length} páginas</span>
              {typeof album.screenshotsCaptured === 'number' && album.screenshotsCaptured > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {album.screenshotsCaptured} capturas reais
                  </span>
                </>
              )}
              {typeof album.deepPagesCaptured === 'number' && album.deepPagesCaptured > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {album.deepPagesCaptured} telas internas
                  </span>
                </>
              )}
              {album.capturedRoutes &&
                album.capturedRoutes.length > 0 &&
                !album.deepPagesCaptured && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {album.capturedRoutes.length} menus/rotas capturadas
                    </span>
                  </>
                )}
              <span aria-hidden="true">·</span>
              <a
                href={album.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[#141413] underline underline-offset-4"
              >
                <span>{album.domain}</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
            <h2
              className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#141413] truncate"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {album.siteName}
            </h2>
            <p className="text-sm text-[#52525B] max-w-2xl">{album.tagline}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onInsertCustomSlide && (
              <button
                type="button"
                onClick={() => {
                  setIsAddingText((v) => !v);
                  setIsEditing(false);
                }}
                className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isAddingText
                    ? 'bg-[#141413] text-white border-[#141413]'
                    : 'bg-white text-[#141413] border-[#E4E4E7] hover:bg-[#F1F1EE]'
                }`}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Inserir Texto no eBook</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsEditing((v) => !v);
                setIsAddingText(false);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isEditing
                  ? 'bg-[#141413] text-white border-[#141413]'
                  : 'bg-white text-[#141413] border-[#E4E4E7] hover:bg-[#F1F1EE]'
              }`}
            >
              {isEditing ? <Check className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
              <span>{isEditing ? 'Concluir edição' : 'Editar texto'}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsFullscreen(true)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span>Tela cheia</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('docx')}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              <BookText className="w-3.5 h-3.5" />
              <span>Baixar Word</span>
            </button>

            <button
              type="button"
              onClick={() => handleExport('pdf')}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar eBook PDF</span>
            </button>
          </div>
        </div>

        {/* Inline Tab/Drawer to Insert Extra Presentation Text directly into current eBook */}
        {isAddingText && onInsertCustomSlide && (
          <form
            onSubmit={handleInsertSubmit}
            className="mb-6 bg-white border border-[#E4E4E7] rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-[#141413]">
                  Inserir nova página de texto de apresentação no eBook
                </h3>
                <p className="text-xs text-[#52525B] mt-0.5">
                  O novo capítulo entra diretamente no eBook junto com o link informado e atualiza o sumário e os downloads.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddingText(false)}
                aria-label="Fechar painel de inserção"
                className="p-1.5 text-[#71717A] hover:text-[#141413] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <input
                  type="text"
                  required
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="Título do capítulo (ex: Condições Especiais ou Próximos Passos)"
                  className="w-full h-10 px-3.5 text-xs font-medium bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
                <textarea
                  rows={4}
                  required
                  value={customBody}
                  onChange={(e) => setCustomBody(e.target.value)}
                  placeholder="Digite o texto completo que você quer apresentar nesta página do eBook..."
                  className="w-full p-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] focus:outline-none focus:border-[#2563EB] focus:bg-white leading-relaxed"
                />
                <input
                  type="text"
                  value={customLink}
                  onChange={(e) => setCustomLink(e.target.value)}
                  placeholder={`Link para exibir junto ao texto (padrão: ${album.sourceUrl})`}
                  className="w-full h-10 px-3.5 text-xs font-mono bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] focus:outline-none focus:border-[#2563EB] focus:bg-white"
                />
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#52525B]">
                  Escolha uma captura do projeto para ilustrar esta página
                </p>
                {availableImages.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2 max-h-[190px] overflow-y-auto pr-1">
                    {availableImages.map((imgUrl, idx) => (
                      <button
                        key={`${imgUrl.slice(0, 40)}-${idx}`}
                        type="button"
                        onClick={() => setSelectedImageUrl(imgUrl)}
                        className={`aspect-video rounded-lg overflow-hidden border transition-all cursor-pointer ${
                          selectedImageUrl === imgUrl
                            ? 'border-[#2563EB] ring-2 ring-[#2563EB]'
                            : 'border-[#E4E4E7] opacity-80 hover:opacity-100'
                        }`}
                      >
                        <img
                          src={imgUrl}
                          alt={`Captura ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#71717A] py-6">
                    Será usado o layout editorial com o link do projeto.
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setIsAddingText(false)}
                className="px-4 py-2 text-xs font-medium text-[#52525B] hover:text-[#141413] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-5 py-2 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors cursor-pointer"
              >
                Adicionar página ao eBook
              </button>
            </div>
          </form>
        )}

        {/* Main Slide Stage */}
        <div
          className={
            isFullscreen
              ? 'fixed inset-0 z-50 bg-[#141413]/95 flex flex-col justify-center items-center p-4 sm:p-10'
              : 'relative'
          }
        >
          {isFullscreen && (
            <div className="w-full max-w-6xl flex items-center justify-between text-white mb-4">
              <div className="text-sm font-medium truncate">
                {album.siteName} · {activeSlide.kicker}
              </div>
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Minimize2 className="w-3.5 h-3.5" />
                <span>Fechar (ESC)</span>
              </button>
            </div>
          )}

          <div className={isFullscreen ? 'w-full max-w-6xl' : 'w-full'}>
            <SlideCanvasPreview
              album={album}
              slide={activeSlide}
              totalSlides={album.slides.length}
              isEditing={isEditing && !isFullscreen}
              onUpdateSlide={(patch) => onUpdateSlide(activeIndex, patch)}
            />
          </div>

          {/* Pagination & Slide Bar */}
          <div
            className={`mt-4 flex flex-wrap items-center justify-between gap-4 ${
              isFullscreen ? 'w-full max-w-6xl text-white' : 'text-[#141413]'
            }`}
          >
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                disabled={activeIndex === 0}
                aria-label="Página anterior"
                className={`inline-flex items-center justify-center w-10 h-10 rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isFullscreen
                    ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                    : 'border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE]'
                }`}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <span className="px-3 text-xs font-mono tabular-nums">
                {String(activeIndex + 1).padStart(2, '0')} /{' '}
                {String(album.slides.length).padStart(2, '0')}
              </span>

              <button
                type="button"
                onClick={() =>
                  setActiveIndex((i) => Math.min(album.slides.length - 1, i + 1))
                }
                disabled={activeIndex === album.slides.length - 1}
                aria-label="Próxima página"
                className={`inline-flex items-center justify-center w-10 h-10 rounded-lg border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  isFullscreen
                    ? 'border-white/20 bg-white/10 text-white hover:bg-white/20'
                    : 'border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE]'
                }`}
              >
                <ChevronRight className="w-4 h-4" />
              </button>

              <span
                className={`ml-2 text-xs hidden sm:inline ${
                  isFullscreen ? 'text-white/70' : 'text-[#52525B]'
                }`}
              >
                {activeSlide.kicker}
                {activeSlide.routePath ? ` · ${activeSlide.routePath}` : ''}
              </span>
            </div>

            {!isFullscreen && (
              <div className="flex items-center gap-3">
                {exportStatus && (
                  <span className="text-xs font-medium text-[#2563EB] tabular-nums">
                    {exportStatus}
                  </span>
                )}
                {exportError && (
                  <span className="text-xs font-medium text-[#DC2626]">{exportError}</span>
                )}
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExport('png')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Baixar esta página (PNG)</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Thumbnail Strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
          {album.slides.map((s, idx) => {
            const isSelected = idx === activeIndex;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => setActiveIndex(idx)}
                className={`text-left p-2.5 rounded-xl border transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-white border-[#2563EB] ring-1 ring-[#2563EB]'
                    : 'bg-white/70 border-[#E4E4E7] hover:bg-white hover:border-[#D4D4D8]'
                }`}
              >
                {s.imageUrl && (
                  <div className="w-full aspect-video rounded-lg overflow-hidden bg-[#F1F1EE] border border-[#E4E4E7] mb-2">
                    <img
                      src={s.imageUrl}
                      alt={s.imageCaption || s.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                )}
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#71717A] mb-1">
                  <span>{String(s.pageNumber).padStart(2, '0')}</span>
                  <span className="truncate max-w-[100px]">{s.routePath || s.kicker}</span>
                </div>
                <p className="text-xs font-semibold text-[#141413] line-clamp-2 leading-snug">
                  {s.title}
                </p>
              </button>
            );
          })}
        </div>

        {/* Dedicated Download Formats Section */}
        <div id="exportar" className="mt-12 pt-10 border-t border-[#E4E4E7]">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-6">
            <div>
              <h3
                className="text-xl sm:text-2xl font-semibold text-[#141413]"
                style={{ fontFamily: 'var(--font-display)' }}
              >
                Downloads do Livro, eBook e Vídeo Flash
              </h3>
              <p className="text-sm text-[#52525B] mt-1">
                Exporte as {album.slides.length} páginas em PDF, livro Word editável (.docx), vídeo flash animado, PNG ou HTML.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              {exportStatus && (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#2563EB] tabular-nums">
                  {isExporting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{exportStatus}</span>
                </span>
              )}
              {exportError && (
                <span className="text-xs font-medium text-[#DC2626]">{exportError}</span>
              )}
            </div>
          </div>

          {/* Primary Formats: PDF Book, Word (.docx) Book, and Flash Presentation Video */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FileText className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">1920 × 1080 · PDF</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Livro / eBook em PDF
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Documento widescreen 16:9 com capa, sumário, fotos de cada diretório e links clicáveis para enviar a clientes.
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport('pdf')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#141413] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar eBook PDF</span>
              </button>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <BookText className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">Editável · DOCX</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Livro / eBook em Word
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Documento completo para Microsoft Word com capa, sumário em tabela, imagens do projeto, textos e hiperlinks.
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport('docx')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#141413] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar Word (.docx)</span>
              </button>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Video className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A] tabular-nums">
                    HD 720p · ~{Math.round(album.slides.length * videoPaceSeconds)}s
                  </span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Vídeo Flash de Apresentação
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Vídeo rápido em sequência automática com transições suaves por todas as páginas e capturas para baixar e divulgar.
                </p>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-[#52525B]">
                    Ritmo por cena
                  </span>
                  <div
                    role="group"
                    aria-label="Duração por cena do vídeo flash"
                    className="inline-flex items-center gap-1 p-1 bg-[#F1F1EE] rounded-lg"
                  >
                    {([2, 3, 4.5] as const).map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        disabled={isExporting}
                        onClick={() => setVideoPaceSeconds(sec)}
                        className={`px-2.5 py-1 text-[11px] font-medium tabular-nums rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          videoPaceSeconds === sec
                            ? 'bg-white text-[#141413] shadow-sm'
                            : 'text-[#52525B] hover:text-[#141413]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <button
                  type="button"
                  disabled={isExporting}
                  onClick={() => handleExport('video')}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                >
                  {isExporting && exportStatus?.toLowerCase().includes('vídeo') ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Video className="w-3.5 h-3.5" />
                  )}
                  <span>Gerar e Baixar Vídeo Flash</span>
                </button>
              </div>
            </div>
          </div>

          {/* Instant Flash Video Preview Player once generated */}
          {flashVideoResult && (
            <div className="mt-4 bg-white border border-[#E4E4E7] rounded-xl p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <h4 className="text-sm font-semibold text-[#141413]">
                    Prévia do Vídeo Flash de Apresentação
                  </h4>
                  <p className="text-xs font-mono text-[#71717A] truncate tabular-nums">
                    {flashVideoResult.filename} · {flashVideoResult.durationSeconds}s · HD 720p
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    triggerVideoBlobDownload(flashVideoResult.blob, flashVideoResult.filename)
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#141413] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Baixar vídeo novamente</span>
                </button>
              </div>
              <video
                src={flashVideoResult.objectUrl}
                controls
                playsInline
                className="w-full max-h-[420px] rounded-lg bg-[#141413] border border-[#E4E4E7]"
              />
            </div>
          )}

          {/* Secondary Formats: PNG Pack and Interactive HTML Reader */}
          <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FolderArchive className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">PNG · ZIP</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Pacote de páginas PNG
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Arquivo compactado com todas as páginas numeradas individualmente em alta definição para redes ou slides.
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport('zip')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-[#FAF9F6] text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar ZIP de Imagens</span>
              </button>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Globe className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">Leitor Offline · HTML</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  eBook HTML interativo
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Leitor de eBook em arquivo único com sumário lateral de capítulos, atalhos de teclado e links externos diretos.
                </p>
              </div>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport('html')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-[#FAF9F6] text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar eBook HTML</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
