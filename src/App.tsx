import { FormEvent, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { ArrowRight, Link2, Loader2, Trash2 } from 'lucide-react';
import AdminPanel from './components/AdminPanel';
import AlbumViewer from './components/AlbumViewer';
import {
  HERO_PREVIEW_IMAGE,
  QUICK_EXAMPLE_URLS,
  SAMPLE_ALBUM,
} from './data/sampleAlbums';
import { auth, db } from './firebase';
import type { AlbumSlide, AlbumStyle, PresentationAlbum } from './types/album';
import { handleFirestoreError, OperationType } from './utils/firestoreErrors';

const STORAGE_KEY = 'folio_recent_albums_v1';

const STYLE_OPTIONS: Array<{ id: AlbumStyle; label: string }> = [
  { id: 'editorial', label: 'Editorial' },
  { id: 'executivo', label: 'Executivo' },
  { id: 'visual', label: 'Visual' },
];

function sanitizeAlbumForFirestore(album: PresentationAlbum, ownerId: string) {
  const safeId = album.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  let safeSlides = JSON.parse(JSON.stringify(album.slides.slice(0, 8)));
  if (JSON.stringify(safeSlides).length > 750_000) {
    safeSlides = safeSlides.map((s: Record<string, unknown>) => {
      if (typeof s.imageUrl === 'string' && s.imageUrl.startsWith('data:')) {
        const rest = { ...s };
        delete rest.imageUrl;
        return rest;
      }
      return s;
    });
  }
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerId,
    siteName: (album.siteName || album.domain || 'Site').slice(0, 120),
    domain: (album.domain || 'site').slice(0, 180),
    sourceUrl: (album.sourceUrl || 'https://').slice(0, 500),
    tagline: (album.tagline || '').slice(0, 300),
    style: ['editorial', 'executivo', 'visual'].includes(album.style)
      ? album.style
      : 'editorial',
    accentColor:
      album.accentColor && album.accentColor.length >= 4
        ? album.accentColor.slice(0, 16)
        : '#2563EB',
    slides: safeSlides,
    createdAt: serverTimestamp(),
  };

  if (
    typeof album.coverImage === 'string' &&
    album.coverImage.length > 0 &&
    album.coverImage.length <= 1000
  ) {
    payload.coverImage = album.coverImage;
  }

  return { safeId, payload };
}

export default function App() {
  const [urlInput, setUrlInput] = useState('');
  const [selectedStyle, setSelectedStyle] = useState<AlbumStyle>('editorial');
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [albumSignal, setAlbumSignal] = useState(0);
  const [cloudAlbumIds, setCloudAlbumIds] = useState<Set<string>>(() => new Set());

  const [recentAlbums, setRecentAlbums] = useState<PresentationAlbum[]>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Ignore storage read failure
    }
    return [];
  });

  const [activeAlbum, setActiveAlbum] = useState<PresentationAlbum>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed[0];
        }
      }
    } catch {
      // Ignore storage read failure
    }
    return SAMPLE_ALBUM;
  });

  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    let active = true;
    (async () => {
      try {
        const q = query(
          collection(db, 'albums'),
          where('ownerId', '==', user.uid),
          limit(12)
        );
        const snap = await getDocs(q);
        if (!active) return;
        const ids = new Set<string>();
        const cloudItems: PresentationAlbum[] = snap.docs.map((d) => {
          const data = d.data() as Omit<PresentationAlbum, 'createdAt'> & {
            createdAt?: { toDate?: () => Date } | string;
          };
          ids.add(data.id);
          const createdIso =
            typeof data.createdAt === 'string'
              ? data.createdAt
              : data.createdAt && typeof data.createdAt.toDate === 'function'
                ? data.createdAt.toDate().toISOString()
                : new Date().toISOString();
          return {
            ...data,
            createdAt: createdIso,
          };
        });
        setCloudAlbumIds(ids);
        if (cloudItems.length > 0) {
          setRecentAlbums((prev) => {
            const merged = [...cloudItems];
            for (const localItem of prev) {
              if (!merged.some((m) => m.id === localItem.id)) {
                merged.push(localItem);
              }
            }
            return merged
              .sort(
                (a, b) =>
                  new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
              )
              .slice(0, 8);
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'albums');
      }
    })();
    return () => {
      active = false;
    };
  }, [authReady, user]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(recentAlbums.slice(0, 4)));
    } catch {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(recentAlbums.slice(0, 1)));
      } catch {
        // Ignore storage write failure
      }
    }
  }, [recentAlbums]);

  const isSampleAlbum = activeAlbum.id === SAMPLE_ALBUM.id;

  const generateAlbumForUrl = async (targetUrl: string, style: AlbumStyle) => {
    const trimmed = targetUrl.trim();
    if (!trimmed) {
      setErrorMsg('Cole o link de um site para gerar o álbum.');
      urlInputRef.current?.focus();
      return;
    }

    setErrorMsg(null);
    setIsGenerating(true);

    try {
      const response = await fetch('/api/generate-album', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed, style }),
      });

      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Não foi possível gerar o álbum para este link.');
      }

      const newAlbum = data as PresentationAlbum;
      setActiveAlbum(newAlbum);
      setRecentAlbums((prev) => [
        newAlbum,
        ...prev.filter((item) => item.id !== newAlbum.id),
      ].slice(0, 8));
      setAlbumSignal((n) => n + 1);

      if (user && user.emailVerified) {
        const { safeId, payload } = sanitizeAlbumForFirestore(newAlbum, user.uid);
        try {
          await setDoc(doc(db, 'albums', safeId), payload);
          setCloudAlbumIds((prev) => new Set(prev).add(safeId));
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `albums/${safeId}`);
        }
      }

      setTimeout(() => {
        document.getElementById('album')?.scrollIntoView({ behavior: 'smooth' });
      }, 80);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro de conexão ao processar o link. Tente novamente.'
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    generateAlbumForUrl(urlInput, selectedStyle);
  };

  const handleQuickExample = (exampleUrl: string) => {
    setUrlInput(exampleUrl);
    generateAlbumForUrl(exampleUrl, selectedStyle);
  };

  const handleUpdateSlide = (slideIndex: number, patch: Partial<AlbumSlide>) => {
    setActiveAlbum((prev) => {
      const updatedSlides = prev.slides.map((s, idx) =>
        idx === slideIndex ? { ...s, ...patch } : s
      );
      const updated = { ...prev, slides: updatedSlides };
      setRecentAlbums((list) =>
        list.map((item) => (item.id === updated.id ? updated : item))
      );

      if (user && user.emailVerified && cloudAlbumIds.has(updated.id)) {
        updateDoc(doc(db, 'albums', updated.id), {
          slides: JSON.parse(JSON.stringify(updatedSlides.slice(0, 8))),
        }).catch((err) => {
          handleFirestoreError(err, OperationType.UPDATE, `albums/${updated.id}`);
        });
      }

      return updated;
    });
  };

  const handleDeleteRecent = (id: string) => {
    setRecentAlbums((prev) => {
      const next = prev.filter((item) => item.id !== id);
      if (activeAlbum.id === id) {
        setActiveAlbum(next[0] || SAMPLE_ALBUM);
      }
      return next;
    });

    if (user && user.emailVerified && cloudAlbumIds.has(id)) {
      deleteDoc(doc(db, 'albums', id))
        .then(() => {
          setCloudAlbumIds((prev) => {
            const copy = new Set(prev);
            copy.delete(id);
            return copy;
          });
        })
        .catch((err) => {
          handleFirestoreError(err, OperationType.DELETE, `albums/${id}`);
        });
    }
  };

  const focusGenerator = () => {
    document.getElementById('gerador')?.scrollIntoView({ behavior: 'smooth' });
    setTimeout(() => urlInputRef.current?.focus(), 200);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F8F8F6] text-[#141413]">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-[#F8F8F6]/90 backdrop-blur-md border-b border-[#E4E4E7]">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#gerador"
            className="text-xl font-semibold tracking-tight text-[#141413] whitespace-nowrap shrink-0"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Fólio
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#52525B]">
            <a
              href="#gerador"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Gerador
            </a>
            <a
              href="#album"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Álbum
            </a>
            <a
              href="#exportar"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Exportar
            </a>
            <a
              href="#admin"
              className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
            >
              Painel Admin
            </a>
          </nav>

          <button
            type="button"
            onClick={focusGenerator}
            className="px-4 py-2 text-xs font-medium text-white bg-[#141413] rounded-lg hover:bg-[#27272A] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Novo Álbum
          </button>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero & URL Input Stage */}
        <section id="gerador" className="py-10 lg:py-16">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              {/* Left Column: Headline & Link Input Form */}
              <div className="lg:col-span-7 flex flex-col justify-between space-y-8">
                <div className="space-y-4">
                  <p className="text-xs font-medium text-[#52525B]">
                    Álbum instantâneo a partir de links · PDF, PNG e HTML
                  </p>
                  <h1
                    className="text-3xl sm:text-4xl lg:text-5xl font-semibold tracking-tight leading-[1.12] text-[#141413]"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    Coloque o link do site e baixe seu álbum de apresentação
                  </h1>
                  <p className="text-base text-[#52525B] leading-relaxed max-w-xl">
                    Acessamos o link informado, tiramos várias fotos reais das telas e seções do seu projeto e montamos um álbum de 6 lâminas descrevendo cada imagem e o que sua plataforma tem de melhor, pronto para baixar.
                  </p>
                </div>

                {/* Form Container */}
                <form
                  onSubmit={handleSubmit}
                  className="bg-white border border-[#E4E4E7] rounded-2xl p-5 sm:p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <label
                      htmlFor="site-url-input"
                      className="text-xs font-medium text-[#52525B]"
                    >
                      Endereço do site ou projeto
                    </label>
                    <div
                      role="group"
                      aria-label="Estilo do álbum"
                      className="inline-flex items-center gap-1 p-1 bg-[#F1F1EE] rounded-lg self-start sm:self-auto"
                    >
                      {STYLE_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setSelectedStyle(opt.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            selectedStyle === opt.id
                              ? 'bg-white text-[#141413] shadow-sm'
                              : 'text-[#52525B] hover:text-[#141413]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Link2 className="w-4 h-4 text-[#71717A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={urlInputRef}
                        id="site-url-input"
                        type="text"
                        inputMode="url"
                        value={urlInput}
                        onChange={(e) => {
                          setUrlInput(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="https://seudominio.com.br"
                        disabled={isGenerating}
                        className="w-full h-12 pl-10 pr-4 text-sm bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] placeholder:text-[#A1A1AA] focus:outline-none focus:border-[#2563EB] focus:bg-white transition-colors disabled:opacity-60"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={isGenerating}
                      className="h-12 px-6 inline-flex items-center justify-center gap-2 text-sm font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-70 cursor-pointer"
                    >
                      {isGenerating ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Tirando fotos do projeto...</span>
                        </>
                      ) : (
                        <>
                          <span>Gerar Álbum</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-1 text-xs text-[#71717A]">
                    <span>Exemplos rápidos:</span>
                    {QUICK_EXAMPLE_URLS.map((ex) => (
                      <button
                        key={ex.url}
                        type="button"
                        disabled={isGenerating}
                        onClick={() => handleQuickExample(ex.url)}
                        className="text-[#141413] hover:text-[#2563EB] underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                </form>
              </div>

              {/* Right Column: Editorial Preview Photography */}
              <div className="lg:col-span-5 flex flex-col">
                <div className="relative flex-1 min-h-[260px] rounded-2xl overflow-hidden border border-[#E4E4E7] bg-[#E5E5E0]">
                  {!heroImageFailed ? (
                    <img
                      src={HERO_PREVIEW_IMAGE}
                      alt="Álbum impresso e versão digital em tablet sobre mesa de estúdio"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroImageFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-end p-6 bg-[#F1F1EE] text-sm text-[#52525B]">
                      Álbum editorial widescreen 16:9
                    </div>
                  )}
                </div>
                <p className="mt-2.5 text-xs text-[#71717A]">
                  Formato panorâmico 16:9 · Edição direta de texto antes de exportar
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Interactive Album Stage & Downloads */}
        <AlbumViewer
          album={activeAlbum}
          isSample={isSampleAlbum}
          onUpdateSlide={handleUpdateSlide}
        />

        {/* Recent Albums Section */}
        <section id="recentes" className="py-12 border-t border-[#E4E4E7]">
          <div className="max-w-[1200px] mx-auto px-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-6">
              <div>
                <h2
                  className="text-xl sm:text-2xl font-semibold text-[#141413]"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Álbuns recentes
                </h2>
                <p className="text-sm text-[#52525B] mt-1">
                  Seus últimos álbuns gerados ficam salvos neste navegador para reabrir e baixar quando quiser.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#71717A]">
                {recentAlbums.length} {recentAlbums.length === 1 ? 'álbum' : 'álbuns'}
              </span>
            </div>

            {recentAlbums.length === 0 ? (
              <div className="bg-white border border-[#E4E4E7] rounded-xl p-8 text-center space-y-3">
                <p className="text-sm font-medium text-[#141413]">
                  Nenhum álbum próprio salvo ainda
                </p>
                <p className="text-xs text-[#52525B] max-w-md mx-auto">
                  Cole qualquer endereço acima para criar o primeiro álbum real. Você também pode testar os downloads usando a prévia de demonstração acima.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {recentAlbums.map((item) => {
                  const isCurrent = item.id === activeAlbum.id;
                  const formattedDate = new Date(item.createdAt).toLocaleDateString('pt-BR', {
                    day: '2-digit',
                    month: 'short',
                  });
                  return (
                    <div
                      key={item.id}
                      className={`bg-white border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                        isCurrent ? 'border-[#2563EB]' : 'border-[#E4E4E7]'
                      }`}
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-xs text-[#71717A]">
                          <span className="font-mono truncate">{item.domain}</span>
                          <span className="tabular-nums shrink-0">{formattedDate}</span>
                        </div>
                        <h3 className="text-base font-semibold text-[#141413] truncate">
                          {item.siteName}
                        </h3>
                        <p className="text-xs text-[#52525B] line-clamp-2 leading-relaxed">
                          {item.tagline}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-[#F4F4F5]">
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAlbum(item);
                            document
                              .getElementById('album')
                              ?.scrollIntoView({ behavior: 'smooth' });
                          }}
                          className="text-xs font-medium text-[#2563EB] hover:text-[#1D4ED8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {isCurrent ? 'Aberto no visor' : 'Abrir álbum'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteRecent(item.id)}
                          aria-label={`Remover álbum ${item.siteName}`}
                          className="p-2 text-[#71717A] hover:text-[#DC2626] rounded-lg hover:bg-[#FEF2F2] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
        {/* Admin Panel: Gemini DB Architecture, API Keys, Connections & Env Guide */}
        <AdminPanel user={user} authReady={authReady} refreshSignal={albumSignal} />
      </main>

      <footer className="border-t border-[#E4E4E7] py-6 bg-[#F8F8F6]">
        <div className="max-w-[1200px] mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#71717A]">
          <span>Fólio · Álbuns de apresentação a partir de websites</span>
          <a
            href="#gerador"
            className="hover:text-[#141413] transition-colors whitespace-nowrap shrink-0"
          >
            Voltar ao topo
          </a>
        </div>
      </footer>
    </div>
  );
}
