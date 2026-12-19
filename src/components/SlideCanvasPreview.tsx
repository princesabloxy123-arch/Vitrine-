import { useEffect, useState } from 'react';
import { ExternalLink, FolderOpen, Globe, Maximize2, X } from 'lucide-react';
import type { AlbumSlide, PresentationAlbum } from '../types/album';

interface SlideCanvasPreviewProps {
  album: PresentationAlbum;
  slide: AlbumSlide;
  totalSlides: number;
  isEditing: boolean;
  onUpdateSlide: (patch: Partial<AlbumSlide>) => void;
}

function getCaptureLabel(captureType?: AlbumSlide['captureType']): string {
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

function SlideImageBox({
  imageUrl,
  caption,
  accentColor,
  domain,
  routePath,
  sourceRouteUrl,
  captureType,
  isDark,
  isEditing,
  onUpdateCaption,
}: {
  imageUrl?: string;
  caption?: string;
  accentColor: string;
  domain: string;
  routePath?: string;
  sourceRouteUrl?: string;
  captureType?: AlbumSlide['captureType'];
  isDark: boolean;
  isEditing?: boolean;
  onUpdateCaption?: (val: string) => void;
}) {
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoomed(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoomed]);

  const addressText = routePath
    ? `${domain}${routePath.startsWith('/') ? routePath : ` · ${routePath}`}`
    : domain;
  const captureLabel = getCaptureLabel(captureType);

  return (
    <div className="w-full h-full flex flex-col justify-center min-h-0">
      {!imageUrl || failed ? (
        <div
          className={`relative flex-1 min-h-0 rounded-xl overflow-hidden flex flex-col justify-between p-5 border ${
            isDark
              ? 'bg-[#1E1E1C] border-white/10 text-white/70'
              : 'bg-[#F1F1EE] border-[#E4E4E7] text-[#52525B]'
          }`}
        >
          <div
            className="absolute -right-12 -bottom-12 w-56 h-56 rounded-full opacity-15 pointer-events-none"
            style={{ backgroundColor: accentColor }}
          />
          <div className="flex items-center gap-2 text-xs font-mono">
            <Globe className="w-4 h-4 shrink-0" />
            <span className="truncate">{addressText}</span>
          </div>
          <div className="space-y-1 relative z-10">
            <p className="text-xs opacity-70">{captureLabel}</p>
            <p className="text-sm font-medium line-clamp-2">{caption || domain}</p>
          </div>
        </div>
      ) : (
        <div
          className={`flex flex-col w-full max-h-full rounded-xl overflow-hidden border ${
            isDark
              ? 'border-white/15 bg-[#1B1B19] shadow-[0_18px_40px_rgba(0,0,0,0.45)]'
              : 'border-[#E4E4E7] bg-white shadow-[0_14px_34px_rgba(20,20,19,0.08)]'
          }`}
        >
          {/* Minimal Studio Browser Frame Bar */}
          <div
            className={`flex items-center justify-between gap-2 px-3 py-1.5 border-b text-[10px] font-mono shrink-0 ${
              isDark
                ? 'border-white/10 bg-[#232320] text-white/65'
                : 'border-[#F1F1EE] bg-[#FAF9F6] text-[#52525B]'
            }`}
          >
            <div className="flex items-center gap-1.5 shrink-0" aria-hidden="true">
              <span className={`w-2 h-2 rounded-full ${isDark ? 'bg-white/25' : 'bg-[#D4D4D8]'}`} />
              <span className={`w-2 h-2 rounded-full ${isDark ? 'bg-white/20' : 'bg-[#E4E4E7]'}`} />
              <span className={`w-2 h-2 rounded-full ${isDark ? 'bg-white/15' : 'bg-[#E4E4E7]'}`} />
            </div>

            {sourceRouteUrl ? (
              <a
                href={sourceRouteUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className={`truncate max-w-[75%] hover:underline ${
                  isDark ? 'text-white/75' : 'text-[#3F3F46]'
                }`}
                title={sourceRouteUrl}
              >
                {addressText}
              </a>
            ) : (
              <span className="truncate max-w-[75%]">{addressText}</span>
            )}

            <button
              type="button"
              onClick={() => setZoomed(true)}
              aria-label="Ampliar foto da plataforma"
              className={`inline-flex items-center justify-center p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                isDark ? 'hover:bg-white/10 text-white/75' : 'hover:bg-[#E4E4E7] text-[#3F3F46]'
              }`}
              title="Ampliar foto em tela cheia"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>

          {/* Crisp Uncropped 16:9 Platform Screenshot */}
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className={`relative w-full aspect-video min-h-0 overflow-hidden cursor-zoom-in block ${
              isDark ? 'bg-[#121210]' : 'bg-[#F4F4F1]'
            }`}
            title="Clique para ver a foto em alta definição"
          >
            <img
              src={imageUrl}
              alt={caption || addressText}
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="w-full h-full object-contain object-top"
            />
          </button>
        </div>
      )}

      {isEditing && onUpdateCaption ? (
        <input
          type="text"
          value={caption || ''}
          onChange={(e) => onUpdateCaption(e.target.value)}
          placeholder="Legenda da captura..."
          className={`mt-2 w-full rounded-lg px-2.5 py-1 text-xs border focus:outline-none ${
            isDark
              ? 'bg-white/10 border-white/20 text-white focus:border-white'
              : 'bg-white border-[#D4D4D8] text-[#141413] focus:border-[#2563EB]'
          }`}
        />
      ) : (
        caption && (
          <p
            className={`mt-2 text-[11px] leading-snug line-clamp-2 ${
              isDark ? 'text-white/65' : 'text-[#52525B]'
            }`}
          >
            <span className="font-mono opacity-80">{captureLabel} · </span>
            {caption}
          </p>
        )
      )}

      {/* HD Screenshot Lightbox */}
      {zoomed && imageUrl && !failed && (
        <div
          className="fixed inset-0 z-[70] bg-[#141413]/92 flex flex-col items-center justify-center p-4 sm:p-8"
          onClick={() => setZoomed(false)}
          role="dialog"
          aria-modal="true"
          aria-label={caption || addressText}
        >
          <div
            className="w-full max-w-6xl space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-4 text-white text-xs">
              <div className="flex items-center gap-2 min-w-0 font-mono">
                <span className="opacity-70">{captureLabel}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{addressText}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {sourceRouteUrl && (
                  <a
                    href={sourceRouteUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 transition-colors"
                  >
                    <span>Abrir rota</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => setZoomed(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white text-[#141413] font-medium hover:bg-[#F1F1EE] transition-colors cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Fechar</span>
                </button>
              </div>
            </div>
            <div className="rounded-xl overflow-hidden border border-white/15 bg-[#121210]">
              <img
                src={imageUrl}
                alt={caption || addressText}
                referrerPolicy="no-referrer"
                className="w-full max-h-[78vh] object-contain mx-auto"
              />
            </div>
            {caption && (
              <p className="text-sm text-white/80 text-center max-w-3xl mx-auto">
                {caption}
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function SlideCanvasPreview({
  album,
  slide,
  totalSlides,
  isEditing,
  onUpdateSlide,
}: SlideCanvasPreviewProps) {
  const accent = album.accentColor || '#2563EB';
  const isDark = slide.layout === 'cover' || slide.layout === 'cta';
  const pageText = `${String(slide.pageNumber).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`;

  return (
    <div
      className={`relative w-full min-h-[480px] md:min-h-0 md:aspect-video rounded-xl overflow-hidden border transition-colors ${
        isDark
          ? 'bg-[#141413] text-white border-[#27272A]'
          : 'bg-[#FAF9F6] text-[#141413] border-[#E4E4E7]'
      }`}
    >
      {/* Top 4px accent line */}
      <div className="h-1 w-full shrink-0" style={{ backgroundColor: accent }} />

      <div className="h-[calc(100%-4px)] flex flex-col justify-between px-6 py-4 sm:px-10 sm:py-6 lg:px-12 lg:py-8">
        {/* Slide Header */}
        <div
          className={`flex items-center justify-between gap-4 pb-2.5 border-b text-xs ${
            isDark ? 'border-white/10 text-white/60' : 'border-[#E4E4E7] text-[#52525B]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium truncate">{album.siteName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono">{album.domain}</span>
            {slide.routePath && (
              <>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <span className="hidden sm:inline-flex items-center gap-1 font-mono truncate max-w-[220px] opacity-80">
                  <FolderOpen className="w-3 h-3 shrink-0" />
                  <span className="truncate">{slide.routePath}</span>
                </span>
              </>
            )}
          </div>
          <span className="font-mono tabular-nums shrink-0">{pageText}</span>
        </div>

        {/* Slide Body */}
        <div className="flex-1 min-h-0 py-4 sm:py-5 flex items-stretch">
          {(slide.layout === 'cover' || slide.layout === 'cta') && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-9 w-full items-stretch">
              <div
                className={`md:col-span-7 flex flex-col justify-between min-w-0 ${
                  slide.layout === 'cta' ? 'md:order-2' : 'md:order-1'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold tracking-wide" style={{ color: accent }}>
                      {slide.kicker}
                    </p>
                    {slide.layout === 'cover' && (
                      <span className="text-[11px] font-mono text-white/55 tabular-nums">
                        · {totalSlides} páginas detalhadas
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => onUpdateSlide({ title: e.target.value })}
                      className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-2 text-2xl lg:text-3xl font-semibold text-white focus:outline-none focus:border-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    />
                  ) : (
                    <h3
                      className="text-2xl sm:text-3xl lg:text-[34px] font-semibold leading-tight text-white"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {slide.title}
                    </h3>
                  )}
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.subtitle}
                      onChange={(e) => onUpdateSlide({ subtitle: e.target.value })}
                      className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-sm text-white/90 focus:outline-none focus:border-white"
                    />
                  ) : (
                    <p className="text-sm sm:text-base text-white/85 leading-relaxed line-clamp-2">
                      {slide.subtitle}
                    </p>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={3}
                      className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white/80 focus:outline-none focus:border-white"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm text-white/70 leading-relaxed hidden sm:block line-clamp-5">
                      {slide.body}
                    </p>
                  )}
                </div>

                <div className="space-y-2.5 pt-3 hidden sm:block">
                  {slide.layout === 'cover' && slide.bullets.length > 0 && (
                    <ul className="space-y-1">
                      {slide.bullets.slice(0, 3).map((b, i) => (
                        <li key={i} className="flex items-start gap-2.5 text-xs text-white/80">
                          <span
                            className="w-1.5 h-1.5 rounded-full mt-1.5 shrink-0"
                            style={{ backgroundColor: accent }}
                          />
                          <span className="line-clamp-1">{b}</span>
                        </li>
                      ))}
                    </ul>
                  )}

                  <a
                    href={slide.customLink || album.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-mono text-white max-w-full transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5 shrink-0 text-white/70" />
                    <span className="truncate">{slide.customLink || album.sourceUrl}</span>
                    <ExternalLink className="w-3 h-3 shrink-0 text-white/60" />
                  </a>
                </div>
              </div>

              <div
                className={`md:col-span-5 h-52 sm:h-60 md:h-auto min-h-0 ${
                  slide.layout === 'cta' ? 'md:order-1' : 'md:order-2'
                }`}
              >
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  routePath={slide.routePath}
                  sourceRouteUrl={slide.sourceRouteUrl || slide.customLink || album.sourceUrl}
                  captureType={slide.captureType}
                  isDark={true}
                  isEditing={isEditing}
                  onUpdateCaption={(val) => onUpdateSlide({ imageCaption: val })}
                />
              </div>
            </div>
          )}

          {slide.layout === 'toc' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-8 w-full items-stretch">
              <div className="md:col-span-5 flex flex-col justify-between gap-3 min-w-0">
                <div className="space-y-2">
                  <p className="text-xs font-semibold" style={{ color: accent }}>
                    {slide.kicker}
                  </p>
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => onUpdateSlide({ title: e.target.value })}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xl font-semibold text-[#141413] focus:outline-none focus:border-[#2563EB]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    />
                  ) : (
                    <h3
                      className="text-xl sm:text-2xl font-semibold leading-tight text-[#141413]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {slide.title}
                    </h3>
                  )}
                  <p className="text-xs text-[#52525B] leading-relaxed line-clamp-3">
                    {slide.body || slide.subtitle}
                  </p>
                </div>

                <div className="h-44 sm:h-48 md:flex-1 min-h-0">
                  <SlideImageBox
                    imageUrl={slide.imageUrl}
                    caption={slide.imageCaption}
                    accentColor={accent}
                    domain={album.domain}
                    routePath={slide.routePath}
                    sourceRouteUrl={slide.sourceRouteUrl || album.sourceUrl}
                    captureType={slide.captureType}
                    isDark={false}
                    isEditing={isEditing}
                    onUpdateCaption={(val) => onUpdateSlide({ imageCaption: val })}
                  />
                </div>
              </div>

              <div className="md:col-span-7 bg-white border border-[#E4E4E7] rounded-xl p-4 sm:p-5 flex flex-col justify-between min-w-0">
                <div className="flex items-center justify-between pb-2.5 mb-2 border-b border-[#F4F4F5]">
                  <span className="text-xs font-semibold text-[#141413]">
                    Índice de Capítulos e Menus Capturados
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[#71717A]">
                    {totalSlides} páginas
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 flex-1 content-start overflow-hidden">
                  {(slide.tocEntries && slide.tocEntries.length > 0
                    ? slide.tocEntries
                    : album.slides
                        .filter((s) => s.pageNumber !== slide.pageNumber)
                        .map((s) => ({
                          pageNumber: s.pageNumber,
                          label: s.title,
                          routePath: s.routePath || s.kicker,
                        }))
                  )
                    .slice(0, 12)
                    .map((entry) => (
                      <div
                        key={entry.pageNumber}
                        className="flex items-start gap-2.5 py-1.5 border-b border-[#F4F4F5] last:border-b-0 min-w-0"
                      >
                        <span
                          className="text-xs font-mono tabular-nums font-semibold shrink-0 mt-0.5"
                          style={{ color: accent }}
                        >
                          {String(entry.pageNumber).padStart(2, '0')}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-[#141413] line-clamp-1">
                            {entry.label}
                          </p>
                          {entry.routePath && (
                            <p className="text-[10px] font-mono text-[#71717A] truncate">
                              {entry.routePath}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {(slide.layout === 'directory' ||
            slide.layout === 'overview' ||
            slide.layout === 'gallery' ||
            slide.layout === 'custom') && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-9 w-full items-stretch">
              <div
                className={`md:col-span-6 flex flex-col justify-between min-w-0 ${
                  slide.layout === 'gallery' ? 'md:order-2' : 'md:order-1'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-xs font-semibold" style={{ color: accent }}>
                      {slide.kicker}
                    </p>
                    {slide.routePath && (
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white border border-[#E4E4E7] text-[#52525B] truncate max-w-[240px]">
                        {slide.routePath}
                      </span>
                    )}
                  </div>
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => onUpdateSlide({ title: e.target.value })}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xl lg:text-2xl font-semibold text-[#141413] focus:outline-none focus:border-[#2563EB]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    />
                  ) : (
                    <h3
                      className="text-xl sm:text-2xl lg:text-[26px] font-semibold leading-tight text-[#141413]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {slide.title}
                    </h3>
                  )}
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.subtitle}
                      onChange={(e) => onUpdateSlide({ subtitle: e.target.value })}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-sm text-[#3F3F46] focus:outline-none focus:border-[#2563EB]"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm font-medium text-[#3F3F46] line-clamp-2">
                      {slide.subtitle}
                    </p>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={4}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xs text-[#52525B] focus:outline-none focus:border-[#2563EB]"
                    />
                  ) : (
                    <p
                      className={`text-xs sm:text-[13px] text-[#52525B] leading-relaxed ${
                        slide.layout === 'custom'
                          ? 'whitespace-pre-line line-clamp-7'
                          : 'line-clamp-5'
                      }`}
                    >
                      {slide.body}
                    </p>
                  )}

                  {isEditing && slide.layout === 'custom' && (
                    <input
                      type="text"
                      value={slide.customLink || ''}
                      onChange={(e) => onUpdateSlide({ customLink: e.target.value })}
                      placeholder="Link de referência (https://...)"
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1 text-xs font-mono text-[#141413] focus:outline-none focus:border-[#2563EB]"
                    />
                  )}
                </div>

                {slide.layout === 'custom' && slide.customLink ? (
                  <div className="pt-2.5 hidden sm:block">
                    <a
                      href={slide.customLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-white border border-[#E4E4E7] hover:border-[#2563EB] text-xs font-mono text-[#141413] max-w-full transition-colors"
                    >
                      <Globe className="w-3.5 h-3.5 shrink-0" style={{ color: accent }} />
                      <span className="truncate">{slide.customLink}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 text-[#71717A]" />
                    </a>
                  </div>
                ) : (
                  <ul className="space-y-1.5 pt-2.5 hidden sm:block">
                    {slide.bullets.slice(0, 4).map((b, i) => (
                      <li key={i} className="flex items-start gap-2.5 text-xs text-[#18181B]">
                        <span
                          className="w-3 h-0.5 mt-2 shrink-0"
                          style={{ backgroundColor: accent }}
                        />
                        <span className="line-clamp-2">{b}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div
                className={`md:col-span-6 h-52 sm:h-60 md:h-auto min-h-0 ${
                  slide.layout === 'gallery' ? 'md:order-1' : 'md:order-2'
                }`}
              >
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  routePath={slide.routePath}
                  sourceRouteUrl={slide.sourceRouteUrl || slide.customLink || album.sourceUrl}
                  captureType={slide.captureType}
                  isDark={false}
                  isEditing={isEditing}
                  onUpdateCaption={(val) => onUpdateSlide({ imageCaption: val })}
                />
              </div>
            </div>
          )}

          {slide.layout === 'highlights' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-9 w-full items-stretch">
              <div className="md:col-span-5 h-52 sm:h-60 md:h-auto min-h-0">
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  routePath={slide.routePath}
                  sourceRouteUrl={slide.sourceRouteUrl || album.sourceUrl}
                  captureType={slide.captureType}
                  isDark={false}
                  isEditing={isEditing}
                  onUpdateCaption={(val) => onUpdateSlide({ imageCaption: val })}
                />
              </div>
              <div className="md:col-span-7 flex flex-col justify-between gap-2.5 min-w-0">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold" style={{ color: accent }}>
                    {slide.kicker}
                  </p>
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => onUpdateSlide({ title: e.target.value })}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xl lg:text-2xl font-semibold text-[#141413] focus:outline-none focus:border-[#2563EB]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    />
                  ) : (
                    <h3
                      className="text-xl sm:text-2xl lg:text-[26px] font-semibold leading-tight text-[#141413]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {slide.title}
                    </h3>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={2}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1 text-xs text-[#52525B] focus:outline-none focus:border-[#2563EB]"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm text-[#52525B] leading-relaxed line-clamp-3">
                      {slide.body || slide.subtitle}
                    </p>
                  )}
                </div>

                <div className="space-y-2 flex-1 flex flex-col justify-end">
                  {(slide.highlights && slide.highlights.length > 0
                    ? slide.highlights.slice(0, 3)
                    : slide.bullets.slice(0, 3).map((b, i) => ({
                        title: `Diferencial ${i + 1}`,
                        description: b,
                      }))
                  ).map((item, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-[#E4E4E7] rounded-xl px-4 py-2.5 flex items-start gap-3"
                    >
                      <span
                        className="text-xs font-mono tabular-nums mt-0.5 shrink-0"
                        style={{ color: accent }}
                      >
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <div className="min-w-0">
                        <h4 className="text-xs lg:text-sm font-semibold text-[#141413] line-clamp-1">
                          {item.title}
                        </h4>
                        <p className="text-xs text-[#52525B] mt-0.5 leading-snug line-clamp-2">
                          {item.description}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {slide.layout === 'metrics' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-9 w-full items-stretch">
              <div className="md:col-span-7 flex flex-col justify-between gap-3 min-w-0">
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold" style={{ color: accent }}>
                    {slide.kicker}
                  </p>
                  {isEditing ? (
                    <input
                      type="text"
                      value={slide.title}
                      onChange={(e) => onUpdateSlide({ title: e.target.value })}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xl lg:text-2xl font-semibold text-[#141413] focus:outline-none focus:border-[#2563EB]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    />
                  ) : (
                    <h3
                      className="text-xl sm:text-2xl lg:text-[26px] font-semibold leading-tight text-[#141413]"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {slide.title}
                    </h3>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={2}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1 text-xs text-[#52525B] focus:outline-none focus:border-[#2563EB]"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm text-[#52525B] leading-relaxed line-clamp-3">
                      {slide.body || slide.subtitle}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1 items-stretch pt-1">
                  {(slide.metrics && slide.metrics.length > 0
                    ? slide.metrics.slice(0, 3)
                    : slide.bullets.slice(0, 3).map((b, i) => ({
                        value: `0${i + 1}`,
                        label: 'Destaque',
                        detail: b,
                      }))
                  ).map((m, idx) => (
                    <div
                      key={idx}
                      className="bg-white border border-[#E4E4E7] rounded-xl p-3.5 flex flex-col justify-between"
                    >
                      <div>
                        <p
                          className="text-lg lg:text-2xl font-semibold tabular-nums leading-none"
                          style={{ fontFamily: 'var(--font-display)', color: accent }}
                        >
                          {m.value}
                        </p>
                        <h4 className="text-xs font-semibold text-[#141413] mt-2 line-clamp-2">
                          {m.label}
                        </h4>
                      </div>
                      <p className="text-[11px] text-[#52525B] mt-1.5 leading-snug line-clamp-3">
                        {m.detail}
                      </p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="md:col-span-5 h-52 sm:h-60 md:h-auto min-h-0">
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  routePath={slide.routePath}
                  sourceRouteUrl={slide.sourceRouteUrl || album.sourceUrl}
                  captureType={slide.captureType}
                  isDark={false}
                  isEditing={isEditing}
                  onUpdateCaption={(val) => onUpdateSlide({ imageCaption: val })}
                />
              </div>
            </div>
          )}
        </div>

        {/* Slide Footer */}
        <div
          className={`flex items-center justify-between text-[11px] pt-2 ${
            isDark ? 'text-white/45' : 'text-[#71717A]'
          }`}
        >
          <span className="truncate max-w-md">{album.sourceUrl}</span>
          <span className="hidden sm:inline">eBook gerado com Fólio</span>
        </div>
      </div>
    </div>
  );
}
