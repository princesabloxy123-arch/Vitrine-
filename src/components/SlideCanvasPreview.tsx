import { useEffect, useState } from 'react';
import { Globe } from 'lucide-react';
import type { AlbumSlide, PresentationAlbum } from '../types/album';

interface SlideCanvasPreviewProps {
  album: PresentationAlbum;
  slide: AlbumSlide;
  totalSlides: number;
  isEditing: boolean;
  onUpdateSlide: (patch: Partial<AlbumSlide>) => void;
}

function SlideImageBox({
  imageUrl,
  caption,
  accentColor,
  domain,
  isDark,
}: {
  imageUrl?: string;
  caption?: string;
  accentColor: string;
  domain: string;
  isDark: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  if (!imageUrl || failed) {
    return (
      <div
        className={`relative w-full h-full rounded-xl overflow-hidden flex flex-col justify-between p-6 border ${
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
          <span className="truncate">{domain}</span>
        </div>
        <div className="space-y-1 relative z-10">
          <p className="text-xs opacity-70">Visual editorial</p>
          <p className="text-sm font-medium">{caption || domain}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full h-full flex flex-col">
      <div
        className={`relative flex-1 min-h-0 rounded-xl overflow-hidden border ${
          isDark ? 'border-white/10 bg-[#1E1E1C]' : 'border-[#E4E4E7] bg-[#F1F1EE]'
        }`}
      >
        <img
          src={imageUrl}
          alt={caption || domain}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
      {caption && !isDark && (
        <p className="mt-2.5 text-xs text-[#52525B] truncate">{caption}</p>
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
      className={`relative w-full aspect-video rounded-xl overflow-hidden border transition-colors ${
        isDark
          ? 'bg-[#141413] text-white border-[#27272A]'
          : 'bg-[#FAF9F6] text-[#141413] border-[#E4E4E7]'
      }`}
    >
      {/* Top 4px accent line */}
      <div className="h-1 w-full shrink-0" style={{ backgroundColor: accent }} />

      <div className="h-[calc(100%-4px)] flex flex-col justify-between px-6 py-5 sm:px-10 sm:py-7 lg:px-14 lg:py-9">
        {/* Slide Header */}
        <div
          className={`flex items-center justify-between gap-4 pb-3 border-b text-xs ${
            isDark ? 'border-white/10 text-white/60' : 'border-[#E4E4E7] text-[#52525B]'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-medium truncate">{album.siteName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate font-mono">{album.domain}</span>
          </div>
          <span className="font-mono tabular-nums shrink-0">{pageText}</span>
        </div>

        {/* Slide Body */}
        <div className="flex-1 min-h-0 py-4 sm:py-6 flex items-stretch">
          {slide.layout === 'cover' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 w-full items-stretch">
              <div className="md:col-span-7 flex flex-col justify-between min-w-0">
                <div className="space-y-3">
                  <p className="text-xs font-semibold tracking-wide" style={{ color: accent }}>
                    {slide.kicker}
                  </p>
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
                      className="text-2xl sm:text-3xl lg:text-4xl font-semibold leading-tight text-white"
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
                    <p className="text-sm sm:text-base text-white/80 leading-relaxed">
                      {slide.subtitle}
                    </p>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={2}
                      className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-xs text-white/80 focus:outline-none focus:border-white"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm text-white/60 leading-relaxed hidden sm:block">
                      {slide.body}
                    </p>
                  )}
                </div>
                <ul className="space-y-1.5 pt-3 hidden sm:block">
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
              </div>
              <div className="md:col-span-5 hidden md:block min-h-0">
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  isDark={true}
                />
              </div>
            </div>
          )}

          {(slide.layout === 'overview' || slide.layout === 'gallery') && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 lg:gap-10 w-full items-stretch">
              <div
                className={`md:col-span-6 flex flex-col justify-between min-w-0 ${
                  slide.layout === 'gallery' ? 'md:order-2' : 'md:order-1'
                }`}
              >
                <div className="space-y-2.5">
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
                      className="text-xl sm:text-2xl lg:text-3xl font-semibold leading-tight text-[#141413]"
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
                    <p className="text-xs sm:text-sm font-medium text-[#3F3F46]">
                      {slide.subtitle}
                    </p>
                  )}
                  {isEditing ? (
                    <textarea
                      value={slide.body}
                      onChange={(e) => onUpdateSlide({ body: e.target.value })}
                      rows={3}
                      className="w-full bg-white border border-[#D4D4D8] rounded-lg px-3 py-1.5 text-xs text-[#52525B] focus:outline-none focus:border-[#2563EB]"
                    />
                  ) : (
                    <p className="text-xs sm:text-sm text-[#52525B] leading-relaxed line-clamp-4">
                      {slide.body}
                    </p>
                  )}
                </div>
                <ul className="space-y-1.5 pt-3 hidden sm:block">
                  {slide.bullets.slice(0, 3).map((b, i) => (
                    <li key={i} className="flex items-start gap-2.5 text-xs text-[#18181B]">
                      <span
                        className="w-3 h-0.5 mt-2 shrink-0"
                        style={{ backgroundColor: accent }}
                      />
                      <span className="line-clamp-2">{b}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div
                className={`md:col-span-6 hidden md:block min-h-0 ${
                  slide.layout === 'gallery' ? 'md:order-1' : 'md:order-2'
                }`}
              >
                <SlideImageBox
                  imageUrl={slide.imageUrl}
                  caption={slide.imageCaption}
                  accentColor={accent}
                  domain={album.domain}
                  isDark={false}
                />
              </div>
            </div>
          )}

          {slide.layout === 'highlights' && (
            <div className="flex flex-col justify-between w-full gap-4">
              <div className="space-y-1.5 max-w-3xl">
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
                    className="text-xl sm:text-2xl lg:text-3xl font-semibold leading-tight text-[#141413]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {slide.title}
                  </h3>
                )}
                <p className="text-xs sm:text-sm text-[#52525B] line-clamp-1">{slide.subtitle}</p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 lg:gap-4 flex-1 min-h-0">
                {(slide.highlights && slide.highlights.length > 0
                  ? slide.highlights.slice(0, 4)
                  : slide.bullets.slice(0, 4).map((b, i) => ({
                      title: `Diferencial ${i + 1}`,
                      description: b,
                    }))
                ).map((item, idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-[#E4E4E7] rounded-xl p-4 lg:p-5 flex flex-col justify-center"
                  >
                    <span
                      className="text-xs font-mono tabular-nums mb-1"
                      style={{ color: accent }}
                    >
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <h4 className="text-sm lg:text-base font-semibold text-[#141413] line-clamp-1">
                      {item.title}
                    </h4>
                    <p className="text-xs text-[#52525B] mt-1 leading-relaxed line-clamp-2">
                      {item.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {slide.layout === 'metrics' && (
            <div className="flex flex-col justify-between w-full gap-4">
              <div className="space-y-1.5 max-w-3xl">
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
                    className="text-xl sm:text-2xl lg:text-3xl font-semibold leading-tight text-[#141413]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {slide.title}
                  </h3>
                )}
                <p className="text-xs sm:text-sm text-[#52525B] line-clamp-2">
                  {slide.body || slide.subtitle}
                </p>
              </div>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 lg:gap-4 flex-1 min-h-0">
                {(slide.metrics && slide.metrics.length > 0
                  ? slide.metrics.slice(0, 4)
                  : slide.bullets.slice(0, 4).map((b, i) => ({
                      value: `0${i + 1}`,
                      label: 'Item',
                      detail: b,
                    }))
                ).map((m, idx) => (
                  <div
                    key={idx}
                    className="bg-white border border-[#E4E4E7] rounded-xl p-4 lg:p-5 flex flex-col justify-between"
                  >
                    <div>
                      <p
                        className="text-xl lg:text-3xl font-semibold tabular-nums leading-none"
                        style={{ fontFamily: 'var(--font-display)', color: accent }}
                      >
                        {m.value}
                      </p>
                      <h4 className="text-xs lg:text-sm font-semibold text-[#141413] mt-3 line-clamp-2">
                        {m.label}
                      </h4>
                    </div>
                    <p className="text-xs text-[#52525B] mt-2 leading-relaxed line-clamp-3">
                      {m.detail}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {slide.layout === 'cta' && (
            <div className="flex flex-col justify-center w-full max-w-3xl space-y-4">
              <p className="text-xs font-semibold" style={{ color: accent }}>
                {slide.kicker}
              </p>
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
                  className="text-2xl sm:text-3xl lg:text-4xl font-semibold leading-tight text-white"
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
                  className="w-full bg-white/10 border border-white/20 rounded-lg px-3 py-1.5 text-sm text-white/80 focus:outline-none focus:border-white"
                />
              ) : (
                <>
                  <p className="text-sm sm:text-base text-white/80 leading-relaxed">
                    {slide.subtitle}
                  </p>
                  <p className="text-xs sm:text-sm text-white/60 leading-relaxed hidden sm:block">
                    {slide.body}
                  </p>
                </>
              )}
              <div className="pt-2">
                <div className="inline-flex items-center gap-3 px-4 py-2.5 rounded-lg bg-white/10 border border-white/15 text-xs sm:text-sm font-mono text-white max-w-full">
                  <Globe className="w-4 h-4 shrink-0 text-white/70" />
                  <span className="truncate">{album.sourceUrl}</span>
                </div>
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
          <span className="hidden sm:inline">Álbum gerado com Fólio</span>
        </div>
      </div>
    </div>
  );
}
