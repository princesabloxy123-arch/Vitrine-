import 'dotenv/config';
import express from 'express';
import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

function getGeminiApiKey(): string | undefined {
  return process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
}

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: getGeminiApiKey(),
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4) return true;
    const [a, b] = parts;
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('::ffff:')) {
      const v4 = lower.replace('::ffff:', '');
      if (net.isIPv4(v4)) return isPrivateIp(v4);
    }
    return false;
  }
  return true;
}

async function validatePublicUrl(rawUrl: string): Promise<URL> {
  let normalized = rawUrl.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }
  const parsed = new URL(normalized);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas links HTTP ou HTTPS são permitidos.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === 'localhost' ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === '0.0.0.0'
  ) {
    throw new Error('Endereço de rede local não permitido.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Endereço IP privado não permitido.');
    }
    return parsed;
  }
  try {
    const lookup = await dns.lookup(hostname, { all: true });
    if (!lookup.length || lookup.some((entry) => isPrivateIp(entry.address))) {
      throw new Error('O domínio aponta para uma rede interna não permitida.');
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('não permitida')) {
      throw err;
    }
    throw new Error(`Não foi possível resolver o domínio "${hostname}". Verifique se o link está correto.`);
  }
  return parsed;
}

function resolveAbsoluteUrl(candidate: string | undefined, baseUrl: string): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:') || trimmed.startsWith('javascript:')) {
    return null;
  }
  try {
    const resolved = new URL(trimmed, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') {
      return null;
    }
    return resolved.toString();
  } catch {
    return null;
  }
}

function isLikelyUsefulImage(urlStr: string): boolean {
  const lower = urlStr.toLowerCase();
  if (
    lower.includes('doubleclick') ||
    lower.includes('google-analytics') ||
    lower.includes('facebook.com/tr') ||
    lower.includes('pixel') ||
    lower.includes('1x1') ||
    lower.includes('spacer') ||
    lower.endsWith('.svg')
  ) {
    return false;
  }
  return true;
}

function toProxiedImageUrl(rawImageUrl: string | undefined): string | undefined {
  if (!rawImageUrl) return undefined;
  return `/api/image-proxy?url=${encodeURIComponent(rawImageUrl)}`;
}

interface ExtractedImageMeta {
  url: string;
  alt: string;
  context: string;
}

interface ScrapedSiteData {
  finalUrl: string;
  domain: string;
  title: string;
  siteName: string;
  description: string;
  themeColor: string;
  faviconUrl?: string;
  ogImage?: string;
  images: ExtractedImageMeta[];
  headings: string[];
  paragraphs: string[];
  listItems: string[];
  rawTextLength: number;
}

async function scrapeWebsite(targetUrl: URL): Promise<ScrapedSiteData | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);

  try {
    const response = await fetch(targetUrl.toString(), {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      },
    });

    if (!response.ok) {
      return null;
    }

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
      return null;
    }

    const finalUrl = response.url || targetUrl.toString();
    const finalParsed = new URL(finalUrl);
    const html = (await response.text()).slice(0, 1_500_000);
    const $ = cheerio.load(html);

    $('script:not([type="application/ld+json"]), style, noscript, iframe, svg').remove();

    const title =
      $('meta[property="og:title"]').attr('content')?.trim() ||
      $('meta[name="twitter:title"]').attr('content')?.trim() ||
      $('title').first().text().trim() ||
      finalParsed.hostname.replace(/^www\./, '');

    const siteName =
      $('meta[property="og:site_name"]').attr('content')?.trim() ||
      finalParsed.hostname.replace(/^www\./, '');

    const description =
      $('meta[property="og:description"]').attr('content')?.trim() ||
      $('meta[name="description"]').attr('content')?.trim() ||
      $('meta[name="twitter:description"]').attr('content')?.trim() ||
      '';

    const themeColorRaw = $('meta[name="theme-color"]').attr('content')?.trim() || '';
    const themeColor = /^#[0-9a-fA-F]{6}$/.test(themeColorRaw) ? themeColorRaw : '#2563EB';

    const faviconHref =
      $('link[rel="apple-touch-icon"]').attr('href') ||
      $('link[rel="icon"]').attr('href') ||
      $('link[rel="shortcut icon"]').attr('href') ||
      '/favicon.ico';
    const faviconUrl = resolveAbsoluteUrl(faviconHref, finalUrl) || undefined;

    const ogImage =
      resolveAbsoluteUrl($('meta[property="og:image"]').attr('content'), finalUrl) ||
      resolveAbsoluteUrl($('meta[name="twitter:image"]').attr('content'), finalUrl) ||
      resolveAbsoluteUrl($('link[rel="image_src"]').attr('href'), finalUrl) ||
      undefined;

    const imageMap = new Map<string, ExtractedImageMeta>();
    if (ogImage && isLikelyUsefulImage(ogImage)) {
      imageMap.set(ogImage, {
        url: ogImage,
        alt: title,
        context: description || `Imagem principal de apresentação de ${siteName}`,
      });
    }

    $('img').each((_, el) => {
      if (imageMap.size >= 14) return;
      const src =
        $(el).attr('src') ||
        $(el).attr('data-src') ||
        $(el).attr('data-lazy-src') ||
        $(el).attr('srcset')?.split(',')[0]?.trim().split(' ')[0];
      const abs = resolveAbsoluteUrl(src, finalUrl);
      if (!abs || !isLikelyUsefulImage(abs) || imageMap.has(abs)) return;
      const widthAttr = Number($(el).attr('width') || '0');
      const heightAttr = Number($(el).attr('height') || '0');
      if ((widthAttr > 0 && widthAttr < 80) || (heightAttr > 0 && heightAttr < 80)) {
        return;
      }

      const alt = ($(el).attr('alt') || $(el).attr('title') || '').replace(/\s+/g, ' ').trim();
      const figureCaption = $(el).closest('figure').find('figcaption').text().replace(/\s+/g, ' ').trim();
      const nearestSection = $(el)
        .closest('section, article, div')
        .find('h1, h2, h3, p')
        .slice(0, 2)
        .map((__, node) => $(node).text().replace(/\s+/g, ' ').trim())
        .get()
        .join(' — ');
      const context = (figureCaption || nearestSection || alt || siteName).slice(0, 200);

      imageMap.set(abs, {
        url: abs,
        alt: alt || `Imagem de ${siteName}`,
        context,
      });
    });

    $('script[type="application/ld+json"]').each((_, el) => {
      if (imageMap.size >= 14) return;
      const raw = $(el).text();
      const matches = raw.match(/https?:\/\/[^"'\s]+\.(?:jpg|jpeg|png|webp)(?:\?[^"'\s]*)?/gi) || [];
      for (const match of matches.slice(0, 4)) {
        if (!imageMap.has(match) && isLikelyUsefulImage(match)) {
          imageMap.set(match, {
            url: match,
            alt: `Visual de ${siteName}`,
            context: description || siteName,
          });
        }
      }
    });

    $('script').remove();

    const headingSet = new Set<string>();
    $('h1, h2, h3').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length >= 4 && text.length <= 180) {
        headingSet.add(text);
      }
    });

    const paragraphSet = new Set<string>();
    $('p, article p, main p, section p').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length >= 28 && text.length <= 500) {
        paragraphSet.add(text);
      }
    });

    const listSet = new Set<string>();
    $('main li, section li, ul li').each((_, el) => {
      const text = $(el).text().replace(/\s+/g, ' ').trim();
      if (text.length >= 12 && text.length <= 220) {
        listSet.add(text);
      }
    });

    const headings = Array.from(headingSet).slice(0, 24);
    const paragraphs = Array.from(paragraphSet).slice(0, 24);
    const listItems = Array.from(listSet).slice(0, 24);

    const rawTextLength =
      title.length +
      description.length +
      headings.join(' ').length +
      paragraphs.join(' ').length;

    return {
      finalUrl,
      domain: finalParsed.hostname.replace(/^www\./, ''),
      title,
      siteName,
      description,
      themeColor,
      faviconUrl,
      ogImage,
      images: Array.from(imageMap.values()),
      headings,
      paragraphs,
      listItems,
      rawTextLength,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

const albumResponseSchema = {
  type: Type.OBJECT,
  properties: {
    siteName: { type: Type.STRING, description: 'Nome curto da marca ou site.' },
    tagline: { type: Type.STRING, description: 'Frase curta de posicionamento (máx 14 palavras).' },
    accentColor: { type: Type.STRING, description: 'Cor hexadecimal de destaque da marca (ex: #2563EB).' },
    slides: {
      type: Type.ARRAY,
      description: 'Exatamente 6 páginas de álbum de apresentação em português, todas com foto + descrição do que a foto mostra e do que a plataforma tem de melhor.',
      items: {
        type: Type.OBJECT,
        properties: {
          layout: {
            type: Type.STRING,
            description: 'Um de: cover, overview, highlights, gallery, metrics, cta',
          },
          kicker: { type: Type.STRING, description: 'Subtítulo curto de seção (2 a 4 palavras).' },
          title: { type: Type.STRING, description: 'Título editorial claro e direto (4 a 10 palavras).' },
          subtitle: { type: Type.STRING, description: 'Subtítulo explicativo conectando a foto ao melhor da plataforma.' },
          body: { type: Type.STRING, description: 'Texto descrevendo o que a foto apresenta e o que a plataforma/site tem de melhor nesse ponto (2 a 4 frases).' },
          bullets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Lista de 3 pontos objetivos destacando os benefícios visíveis nessa foto/seção.',
          },
          highlights: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                description: { type: Type.STRING },
              },
              required: ['title', 'description'],
            },
            description: 'Para layout highlights: 3 diferenciais que a plataforma oferece de melhor.',
          },
          metrics: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                value: { type: Type.STRING },
                label: { type: Type.STRING },
                detail: { type: Type.STRING },
              },
              required: ['value', 'label', 'detail'],
            },
            description: 'Para layout metrics: 3 fatos, números ou especificações reais do site.',
          },
          imageIndex: {
            type: Type.INTEGER,
            description: 'Índice da imagem extraída (0-based) escolhida para esta página.',
          },
          imageCaption: {
            type: Type.STRING,
            description: 'Legenda curta descrevendo exatamente o que aparece nesta foto.',
          },
        },
        required: ['layout', 'kicker', 'title', 'subtitle', 'body', 'bullets', 'imageCaption'],
      },
    },
  },
  required: ['siteName', 'tagline', 'accentColor', 'slides'],
};

function getStyleInstruction(style: string): string {
  if (style === 'executivo') {
    return 'Tom executivo e corporativo: foco em proposta de valor, modelo de negócio, diferenciais competitivos e clareza para tomada de decisão.';
  }
  if (style === 'visual') {
    return 'Tom visual e de portfólio: frases curtas de alto impacto, foco em experiência, estética, produto e narrativa envolvente.';
  }
  return 'Tom editorial elegante: narrativa clara, bem estruturada, jornalística e convidativa como um catálogo ou monografia moderna.';
}

function sanitizeHexColor(color: string | undefined, fallback = '#2563EB'): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    const r = parseInt(trimmed.slice(1, 3), 16);
    const g = parseInt(trimmed.slice(3, 5), 16);
    const b = parseInt(trimmed.slice(5, 7), 16);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    if (luminance > 0.85) return fallback;
    return trimmed;
  }
  return fallback;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'URL de imagem ausente.' });
      return;
    }

    try {
      const validUrl = await validatePublicUrl(rawUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 7000);

      try {
        const imgRes = await fetch(validUrl.toString(), {
          redirect: 'follow',
          signal: controller.signal,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
          },
        });

        if (!imgRes.ok) {
          res.status(404).end();
          return;
        }

        const contentType = (imgRes.headers.get('content-type') || '').toLowerCase();
        if (
          !contentType.startsWith('image/') ||
          contentType.includes('svg')
        ) {
          res.status(415).end();
          return;
        }

        const arrayBuf = await imgRes.arrayBuffer();
        if (arrayBuf.byteLength > 6 * 1024 * 1024) {
          res.status(413).end();
          return;
        }

        res.setHeader('Content-Type', contentType.split(';')[0]);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(Buffer.from(arrayBuf));
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      res.status(400).end();
    }
  });

  app.post('/api/generate-album', async (req, res) => {
    if (!getGeminiApiKey()) {
      res.status(500).json({
        error:
          'Chave GEMINI_API_KEY não configurada no servidor. Adicione GEMINI_API_KEY nas variáveis de ambiente (Environment) do seu servidor ou em Settings > Secrets.',
      });
      return;
    }

    const ai = getAiClient();

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const style = ['editorial', 'executivo', 'visual'].includes(req.body?.style)
      ? String(req.body.style)
      : 'editorial';

    if (!rawUrl.trim()) {
      res.status(400).json({ error: 'Cole o link de um site válido para gerar o álbum.' });
      return;
    }

    let validUrl: URL;
    try {
      validUrl = await validatePublicUrl(rawUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Link inválido.',
      });
      return;
    }

    try {
      const scraped = await scrapeWebsite(validUrl);
      const domain = scraped?.domain || validUrl.hostname.replace(/^www\./, '');
      const styleGuide = getStyleInstruction(style);

      let urlContextSummary = '';
      if (!scraped || scraped.rawTextLength < 180) {
        try {
          const contextResp = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: `Acesse e analise o site ${validUrl.toString()}. Extraia informações reais e detalhadas sobre: nome da marca/projeto, proposta principal, produtos/serviços oferecidos, diferenciais, público-alvo, dados ou especificações visíveis e chamada para ação. Responda em português de forma factual e estruturada.`,
            config: {
              tools: [{ urlContext: {} }],
            },
          });
          urlContextSummary = contextResp.text || '';
        } catch (ctxErr) {
          console.warn('urlContext fallback warning:', ctxErr);
        }
      }

      if ((!scraped || scraped.rawTextLength < 80) && !urlContextSummary.trim()) {
        res.status(422).json({
          error:
            'Não foi possível acessar o conteúdo desse site (bloqueio de servidor ou página indisponível). Tente outro link público.',
        });
        return;
      }

      const imageCatalog = (scraped?.images || [])
        .map(
          (img, idx) =>
            `[${idx}] URL: ${img.url} | Descrição alt: ${img.alt} | Contexto na página: ${img.context}`
        )
        .join('\n');

      const prompt = `Você é um diretor de criação editorial especializado em criar álbuns de apresentação de alto nível a partir de websites.
Crie um álbum de apresentação completo em PORTUGUÊS (Brasil) para o site abaixo.

Objetivo principal:
Cada uma das 6 páginas do álbum deve unir UMA FOTO extraída do site com uma escrita clara e envolvente que:
1) Descreva o que aquela foto mostra (usando o contexto e texto alternativo da imagem); e
2) Destaque o que a plataforma/site tem de melhor (seus principais diferenciais, recursos, qualidade e benefícios para o cliente).

${styleGuide}

URL do site: ${scraped?.finalUrl || validUrl.toString()}
Domínio: ${domain}
Nome detectado: ${scraped?.siteName || domain}
Título da página: ${scraped?.title || domain}
Descrição meta: ${scraped?.description || 'Não informada'}
Cor tema detectada: ${scraped?.themeColor || '#2563EB'}

${scraped && scraped.headings.length > 0 ? `Títulos e seções encontradas no site:\n- ${scraped.headings.join('\n- ')}` : ''}

${scraped && scraped.paragraphs.length > 0 ? `Trechos de conteúdo extraídos do site:\n- ${scraped.paragraphs.join('\n- ')}` : ''}

${scraped && scraped.listItems.length > 0 ? `Itens e recursos listados no site:\n- ${scraped.listItems.join('\n- ')}` : ''}

${urlContextSummary ? `Resumo obtido diretamente da URL:\n${urlContextSummary}` : ''}

Catálogo de fotos disponíveis do site (distribua imagens diferentes entre as 6 páginas sempre que houver):
${imageCatalog || 'Nenhuma imagem extraída diretamente.'}

Regras obrigatórias:
1. Gere EXATAMENTE 6 páginas no array "slides", seguindo rigorosamente esta ordem de layouts:
   - Página 1: layout "cover" (Capa do álbum — foto principal + visão geral do que a plataforma faz de melhor)
   - Página 2: layout "overview" (Foto + descrição detalhada da proposta e da experiência oferecida)
   - Página 3: layout "highlights" (Foto + descrição da imagem + "highlights" com 3 grandes diferenciais do que a plataforma tem de melhor)
   - Página 4: layout "gallery" (Foto em destaque + legenda detalhada + análise do produto/serviço exibido)
   - Página 5: layout "metrics" (Foto + descrição da imagem + "metrics" com 3 fatos, números ou especificações reais que comprovam o valor da plataforma)
   - Página 6: layout "cta" (Foto final + síntese do que a plataforma tem de melhor e convite para conhecer o site)
2. Em TODAS as 6 páginas, escolha o "imageIndex" correspondente do catálogo (evite repetir a mesma foto se houver várias disponíveis) e preencha "imageCaption" descrevendo diretamente a foto escolhida.
3. No campo "body" e "subtitle" de cada página, conecte a foto apresentada ao que a plataforma oferece de melhor, sem inventar dados falsos.
4. Nunca use emojis, prefixos técnicos (como "// 01") ou texto todo em maiúsculas nos títulos.`;

      const aiResponse = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: albumResponseSchema,
          systemInstruction:
            'Você cria álbuns de apresentação editoriais em português do Brasil em formato JSON estruturado, descrevendo cada foto do site e destacando o que a plataforma tem de melhor.',
        },
      });

      const rawJson = (aiResponse.text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'O modelo não retornou conteúdo para o álbum.' });
        return;
      }

      const parsedAlbum = JSON.parse(rawJson) as {
        siteName: string;
        tagline: string;
        accentColor: string;
        slides: Array<{
          layout: string;
          kicker: string;
          title: string;
          subtitle: string;
          body: string;
          bullets: string[];
          highlights?: Array<{ title: string; description: string }>;
          metrics?: Array<{ value: string; label: string; detail: string }>;
          imageIndex?: number;
          imageCaption?: string;
        }>;
      };

      const rawImages = scraped?.images || [];
      const proxiedImages = rawImages
        .map((img) => toProxiedImageUrl(img.url))
        .filter((u): u is string => Boolean(u));

      const coverRaw = scraped?.ogImage || rawImages[0]?.url;
      const coverProxied = toProxiedImageUrl(coverRaw);
      const faviconProxied = toProxiedImageUrl(scraped?.faviconUrl);
      const accentColor = sanitizeHexColor(parsedAlbum.accentColor || scraped?.themeColor);

      const expectedLayouts = ['cover', 'overview', 'highlights', 'gallery', 'metrics', 'cta'] as const;

      const slides = parsedAlbum.slides.slice(0, 6).map((slide, idx) => {
        const layout = expectedLayouts[idx] || 'overview';
        let assignedImage: string | undefined;
        if (typeof slide.imageIndex === 'number' && slide.imageIndex >= 0 && proxiedImages[slide.imageIndex]) {
          assignedImage = proxiedImages[slide.imageIndex];
        } else if (proxiedImages.length > 0) {
          assignedImage = proxiedImages[idx % proxiedImages.length];
        }

        return {
          id: `slide-${idx + 1}`,
          pageNumber: idx + 1,
          layout,
          kicker: slide.kicker || `Página 0${idx + 1}`,
          title: slide.title,
          subtitle: slide.subtitle,
          body: slide.body,
          bullets: Array.isArray(slide.bullets) ? slide.bullets.slice(0, 3) : [],
          highlights: Array.isArray(slide.highlights) ? slide.highlights.slice(0, 3) : undefined,
          metrics: Array.isArray(slide.metrics) ? slide.metrics.slice(0, 3) : undefined,
          imageUrl: assignedImage,
          imageCaption: slide.imageCaption || parsedAlbum.siteName,
        };
      });

      res.json({
        id: `album-${Date.now()}`,
        siteName: parsedAlbum.siteName || scraped?.siteName || domain,
        domain,
        sourceUrl: scraped?.finalUrl || validUrl.toString(),
        tagline: parsedAlbum.tagline || scraped?.description || `Apresentação de ${domain}`,
        style,
        accentColor,
        coverImage: coverProxied,
        faviconUrl: faviconProxied,
        extractedImages: proxiedImages,
        createdAt: new Date().toISOString(),
        slides,
      });
    } catch (err) {
      console.error('Error generating album:', err);
      const message = err instanceof Error ? err.message : 'Erro interno ao gerar o álbum.';
      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        res.status(403).json({
          error: 'Chave da API Gemini inválida ou sem permissão. Verifique em Settings > Secrets.',
        });
        return;
      }
      if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        res.status(429).json({
          error: 'Limite de requisições atingido no momento. Aguarde alguns segundos e tente novamente.',
        });
        return;
      }
      res.status(500).json({
        error: 'Não foi possível gerar o álbum para este link agora. Tente novamente em instantes.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
  });
}

startServer();
