import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  FolderArchive,
  Globe,
  Image as ImageIcon,
  Maximize2,
  Minimize2,
  Pencil,
  Check,
} from 'lucide-react';
import type { AlbumSlide, PresentationAlbum } from '../types/album';
import {
  downloadAlbumAsHtml,
  downloadAlbumAsImagesZip,
  downloadAlbumAsPdf,
  downloadSingleSlidePng,
} from '../utils/albumExporter';
import SlideCanvasPreview from './SlideCanvasPreview';

interface AlbumViewerProps {
  album: PresentationAlbum;
  isSample: boolean;
  onUpdateSlide: (slideIndex: number, patch: Partial<AlbumSlide>) => void;
}

export default function AlbumViewer({
  album,
  isSample,
  onUpdateSlide,
}: AlbumViewerProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [isEditing, setIsEditing] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  useEffect(() => {
    setActiveIndex(0);
    setIsEditing(false);
  }, [album.id]);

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

  const handleExport = async (
    kind: 'pdf' | 'zip' | 'html' | 'png'
  ) => {
    setExportError(null);
    try {
      if (kind === 'png') {
        setExportStatus('Gerando imagem PNG...');
        await downloadSingleSlidePng(album, activeIndex);
      } else if (kind === 'pdf') {
        setExportStatus('Preparando PDF...');
        await downloadAlbumAsPdf(album, (curr, total) => {
          setExportStatus(`Montando PDF (${curr}/${total})...`);
        });
      } else if (kind === 'zip') {
        setExportStatus('Empacotando imagens...');
        await downloadAlbumAsImagesZip(album, (curr, total) => {
          setExportStatus(`Renderizando PNG (${curr}/${total})...`);
        });
      } else {
        setExportStatus('Gerando apresentação HTML...');
        await downloadAlbumAsHtml(album, (curr, total) => {
          setExportStatus(`Preparando páginas (${curr}/${total})...`);
        });
      }
      setExportStatus('Download concluído');
      setTimeout(() => setExportStatus(null), 2600);
    } catch (err) {
      setExportStatus(null);
      setExportError(
        err instanceof Error ? err.message : 'Erro ao exportar o álbum. Tente novamente.'
      );
    }
  };

  return (
    <section id="album" className="py-10 lg:py-14 border-t border-[#E4E4E7]">
      <div className="max-w-[1200px] mx-auto px-6">
        {/* Album Metadata & Controls Header */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-6">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#52525B]">
              <span>{isSample ? 'Prévia de demonstração' : 'Álbum gerado'}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{album.style}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{album.slides.length} páginas</span>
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
            <button
              type="button"
              onClick={() => setIsEditing((v) => !v)}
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
              onClick={() => handleExport('pdf')}
              disabled={Boolean(exportStatus && !exportStatus.includes('concluído'))}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#2563EB] text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar Álbum PDF</span>
            </button>
          </div>
        </div>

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
                  onClick={() => handleExport('png')}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-white text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Baixar esta página (PNG)</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Thumbnail Strip */}
        <div className="mt-6 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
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
                  <span className="truncate max-w-[90px]">{s.kicker}</span>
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
                Downloads do álbum
              </h3>
              <p className="text-sm text-[#52525B] mt-1">
                Exporte todas as {album.slides.length} páginas em alta resolução para enviar, imprimir ou apresentar offline.
              </p>
            </div>
            {exportStatus && (
              <span className="text-xs font-medium text-[#2563EB] tabular-nums">
                {exportStatus}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FileText className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">1920 × 1080 · PDF</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Álbum completo em PDF
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Documento widescreen 16:9 pronto para compartilhar por WhatsApp, e-mail ou abrir em reuniões.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleExport('pdf')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg bg-[#141413] text-white hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar PDF</span>
              </button>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <FolderArchive className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">PNG · ZIP</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Pacote de imagens PNG
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Arquivo compactado com todas as páginas numeradas individualmente em alta definição para redes ou slides.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleExport('zip')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-[#FAF9F6] text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar ZIP de Imagens</span>
              </button>
            </div>

            <div className="bg-white border border-[#E4E4E7] rounded-xl p-6 flex flex-col justify-between gap-5">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Globe className="w-5 h-5 text-[#2563EB]" />
                  <span className="text-xs font-mono text-[#71717A]">Offline · HTML</span>
                </div>
                <h4 className="text-base font-semibold text-[#141413]">
                  Apresentação HTML interativa
                </h4>
                <p className="text-xs text-[#52525B] leading-relaxed">
                  Arquivo único independente com navegação por teclado e botões para abrir em qualquer navegador sem internet.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleExport('html')}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium rounded-lg border border-[#E4E4E7] bg-[#FAF9F6] text-[#141413] hover:bg-[#F1F1EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Baixar HTML</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
