import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as cheerio from 'cheerio';
import { GoogleGenAI, Type } from '@google/genai';
import { chromium } from 'playwright-core';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const BOOTSTRAP_ADMIN_EMAIL = 'hismiler35@gmail.com';
const FALLBACK_SIGNING_SECRET = crypto.randomBytes(32).toString('hex');

interface RuntimeGeminiArchitecture {
  primaryModel: string;
  fallbackModel: string;
  systemInstruction: string;
  promptTemplate: string;
  slideLayouts: string[];
  defaultStyle: 'editorial' | 'executivo' | 'visual';
  slideCount: number;
  enableUrlContextFallback: boolean;
  enableRetryFallback: boolean;
  apiEndpointPath: string;
}

interface RuntimeApiKey {
  id: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  active: boolean;
  scope: 'full' | 'read-only';
}

interface ServerConnectionLog {
  id: string;
  endpoint: string;
  method: 'GET' | 'POST';
  source: 'plataforma-interna' | 'api-externa';
  keyName: string;
  keyPrefix: string;
  targetUrl: string;
  style: string;
  modelUsed: string;
  status: 'success' | 'error' | 'unauthorized';
  httpStatus: number;
  durationMs: number;
  clientOrigin: string;
  errorMessage: string;
  timestampIso: string;
}

const DEFAULT_PROMPT_TEMPLATE = `Você é um diretor editorial e arquiteto de produto especialista em criar eBooks de apresentação de altíssimo nível a partir de plataformas, sistemas e projetos reais.
Crie um eBook de apresentação rico, visual e convincente em PORTUGUÊS (Brasil) para o projeto abaixo.

Objetivo principal:
Transformar TUDO que foi capturado DE DENTRO da plataforma — tela inicial, seções internas, abas interativas, menus laterais, diretórios e páginas internas de projetos/detalhes (nível 2) — em uma apresentação editorial marcante.
Cada página deve unir UMA FOTO REAL ESPECÍFICA DE DENTRO DO PROJETO com uma apresentação de alto impacto que:
1) Descreva com precisão e elegância o que aparece naquela tela, aba, menu ou projeto interno;
2) Destaque os diferenciais reais, fluxos, funcionalidades e benefícios que a plataforma entrega de melhor;
3) Traga detalhes autênticos extraídos dos diretórios e projetos visitados, sem inventar métricas falsas.

{{STYLE_GUIDE}}

URL oficial do projeto: {{SITE_URL}}
Domínio: {{DOMAIN}}
Nome detectado: {{SITE_NAME}}
Título da página: {{PAGE_TITLE}}
Descrição meta: {{DESCRIPTION}}
Cor tema detectada: {{THEME_COLOR}}
Autor / Subtítulo institucional informado: {{EBOOK_AUTHOR}}

Conteúdo geral, diretórios, abas e projetos internos explorados:
{{CONTENT}}

{{URL_CONTEXT}}

Catálogo de fotos e capturas reais tiradas DE DENTRO da plataforma (use índices DISTINTOS para cada página, priorizando capturas de Nível 1 e Nível 2 / Projetos Internos):
{{IMAGE_CATALOG}}

{{CUSTOM_TEXTS_HINT}}

Regras obrigatórias:
1. Gere EXATAMENTE {{SLIDE_COUNT}} páginas no array "slides" seguindo esta estrutura:
   - Página 1: layout "cover" (Capa completa do eBook com título forte, subtítulo institucional, captura principal e visão geral do projeto)
   - Página 2: layout "toc" (Sumário Executivo mapeando os menus, diretórios e projetos internos apresentados)
   - Páginas intermediárias (Páginas 3 até {{SLIDE_COUNT_MINUS_ONE}}): alterne entre "directory", "overview", "highlights", "gallery" e "metrics", dedicando CADA página a uma tela/aba/diretório ou projeto interno distinto do catálogo. Preencha "routePath" exatamente com o caminho/aba/projeto correspondente (ex: "/projetos/meu-app" ou "Aba Recursos")!
   - Última página ({{SLIDE_COUNT}}): layout "cta" (Conclusão editorial, síntese do valor da plataforma e convite direto ao link oficial)
2. Em TODAS as páginas, informe "imageIndex" (0-based, SEM repetir índices enquanto houver capturas diferentes!) e "imageCaption" (1 frase clara e apresentável explicando exatamente o que está visível naquela tela).
3. Escreva textos fluidos e profissionais em "body" (3 a 5 frases ricas) e liste de 3 a 4 pontos objetivos em "bullets". Para layouts "highlights", preencha 3 objetos em "highlights". Para layouts "metrics", preencha 3 objetos em "metrics" com fatos reais encontrados no projeto.
4. Nunca use emojis, prefixos técnicos (como "// 01") ou texto todo em maiúsculas nos títulos.`;

const DEFAULT_GEMINI_ARCHITECTURE: RuntimeGeminiArchitecture = {
  primaryModel: 'gemini-3.5-flash-lite',
  fallbackModel: 'gemini-4-hydrogen',
  systemInstruction:
    'Você cria eBooks de apresentação detalhados em português do Brasil em JSON estruturado, analisando todos os diretórios, abas e menus capturados do projeto. Use SEMPRE acentuação ortográfica correta em português (ex: Apresentação, Sumário, Soluções, Preços, Próximos).',
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  slideLayouts: [
    'cover: Capa completa do eBook com foto principal e link',
    'toc: Sumário executivo e mapa dos capítulos do projeto',
    'directory: Capítulo dedicado a um diretório ou menu específico',
    'overview: Análise detalhada da experiência e proposta central',
    'highlights: 3 a 4 diferenciais que a plataforma tem de melhor',
    'gallery: Vitrine visual de aba ou módulo do sistema',
    'metrics: Especificações, planos ou fatos reais do projeto',
    'custom: Capítulo com texto personalizado e link inserido',
    'cta: Encerramento do eBook com links oficiais',
  ],
  defaultStyle: 'editorial',
  slideCount: 10,
  enableUrlContextFallback: true,
  enableRetryFallback: true,
  apiEndpointPath: '/api/v1/generate-album',
};

let runtimeArchitecture: RuntimeGeminiArchitecture = { ...DEFAULT_GEMINI_ARCHITECTURE };
const runtimeApiKeys = new Map<string, RuntimeApiKey>();
const pendingLogs: ServerConnectionLog[] = [];
const liveLogsHistory: ServerConnectionLog[] = [];

function recordServerLog(entry: Omit<ServerConnectionLog, 'id' | 'timestampIso'>): ServerConnectionLog {
  const full: ServerConnectionLog = {
    ...entry,
    id: `log_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
    timestampIso: new Date().toISOString(),
  };
  pendingLogs.push(full);
  if (pendingLogs.length > 150) pendingLogs.shift();
  liveLogsHistory.unshift(full);
  if (liveLogsHistory.length > 80) liveLogsHistory.pop();
  return full;
}

function getFirebaseWebApiKey(): string | null {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
      return parsed.apiKey || null;
    }
  } catch {
    // Ignore missing config
  }
  return null;
}

function getSigningSecret(): string {
  return process.env.FOLIO_API_SECRET || process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || FALLBACK_SIGNING_SECRET;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function signApiKeyId(keyId: string): string {
  return crypto.createHmac('sha256', getSigningSecret()).update(keyId).digest('hex').slice(0, 28);
}

function extractBearerOrApiKey(req: express.Request): string | null {
  const headerKey = req.header('x-api-key')?.trim();
  if (headerKey) return headerKey;
  const auth = req.header('authorization')?.trim();
  if (auth && /^Bearer\s+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  return null;
}

async function verifyFirebaseAdmin(req: express.Request): Promise<{ uid: string; email: string } | null> {
  const authHeader = req.header('authorization')?.trim();
  if (!authHeader || !/^Bearer\s+/i.test(authHeader)) return null;
  const idToken = authHeader.replace(/^Bearer\s+/i, '').trim();
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey || !idToken) return null;

  try {
    const resp = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.email || !user.emailVerified) return null;
    if (user.email.toLowerCase() !== BOOTSTRAP_ADMIN_EMAIL.toLowerCase()) return null;
    return { uid: user.localId, email: user.email };
  } catch {
    return null;
  }
}

function validatePublicApiKey(token: string | null): {
  valid: boolean;
  keyName: string;
  keyPrefix: string;
  scope: 'full' | 'read-only';
  keyId?: string;
} {
  if (!token) {
    return { valid: false, keyName: 'Sem chave', keyPrefix: '-', scope: 'read-only' };
  }

  const envMaster = process.env.FOLIO_API_KEY?.trim();
  if (envMaster) {
    const a = Buffer.from(token);
    const b = Buffer.from(envMaster);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return {
        valid: true,
        keyName: 'FOLIO_API_KEY (Variável de Ambiente)',
        keyPrefix: `${token.slice(0, 12)}...`,
        scope: 'full',
      };
    }
  }

  const tokenHash = sha256Hex(token);
  for (const record of runtimeApiKeys.values()) {
    if (record.keyHash === tokenHash) {
      if (!record.active) {
        return {
          valid: false,
          keyName: record.name,
          keyPrefix: record.keyPrefix,
          scope: record.scope,
          keyId: record.id,
        };
      }
      return {
        valid: true,
        keyName: record.name,
        keyPrefix: record.keyPrefix,
        scope: record.scope,
        keyId: record.id,
      };
    }
  }

  const match = token.match(/^flio_live_(key_[a-f0-9]+)_([a-f0-9]{28})$/);
  if (match) {
    const [, keyId, providedSig] = match;
    const expectedSig = signApiKeyId(keyId);
    if (
      providedSig.length === expectedSig.length &&
      crypto.timingSafeEqual(Buffer.from(providedSig), Buffer.from(expectedSig))
    ) {
      const existing = runtimeApiKeys.get(keyId);
      if (existing && !existing.active) {
        return {
          valid: false,
          keyName: existing.name,
          keyPrefix: existing.keyPrefix,
          scope: existing.scope,
          keyId,
        };
      }
      return {
        valid: true,
        keyName: existing?.name || 'Chave Fólio Assinada',
        keyPrefix: `${token.slice(0, 18)}...`,
        scope: existing?.scope || 'full',
        keyId,
      };
    }
  }

  return {
    valid: false,
    keyName: 'Chave inválida',
    keyPrefix: token.slice(0, 14),
    scope: 'read-only',
  };
}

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

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('high demand') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('429') ||
    msg.includes('AI_CALL_TIMEOUT') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateWithFallback(
  ai: GoogleGenAI,
  contents: string,
  config: Record<string, unknown>,
  arch: RuntimeGeminiArchitecture
): Promise<{ response: Awaited<ReturnType<GoogleGenAI['models']['generateContent']>>; modelUsed: string }> {
  const primary = arch.primaryModel || 'gemini-3.5-flash-lite';
  const secondary = arch.fallbackModel || 'gemini-3.1-flash-lite';
  const orderedModels = arch.enableRetryFallback
    ? Array.from(new Set([primary, secondary, 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite']))
    : [primary];
  let lastError: unknown;

  for (const model of orderedModels) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('AI_CALL_TIMEOUT: 503 UNAVAILABLE')), 26000);
      });
      const response = await Promise.race([
        ai.models.generateContent({
          model,
          contents,
          config,
        }),
        timeoutPromise,
      ]);
      return { response, modelUsed: model };
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : String(err);
      console.warn(`[AI fallback] ${model} failed:`, errMsg.slice(0, 180));
      if (!isTransientAiError(err)) {
        throw err;
      }
      await sleep(250);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  throw lastError;
}

function parseModelJson<T>(raw: string): T {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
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
  if (rawImageUrl.startsWith('data:') || rawImageUrl.startsWith('/api/screenshot/')) {
    return rawImageUrl;
  }
  return `/api/image-proxy?url=${encodeURIComponent(rawImageUrl)}`;
}

const screenshotStore = new Map<string, { buffer: Buffer; createdAt: number }>();

function saveScreenshotBuffer(buffer: Buffer): string {
  // Embed compressed JPEG directly as a data URL so screenshots never 404 across restarts or multi-instance Cloud Run
  if (buffer.byteLength <= 260 * 1024) {
    return `data:image/jpeg;base64,${buffer.toString('base64')}`;
  }
  const id = `cap_${crypto.randomBytes(8).toString('hex')}`;
  screenshotStore.set(id, { buffer, createdAt: Date.now() });
  if (screenshotStore.size > 180) {
    const oldestKey = screenshotStore.keys().next().value;
    if (oldestKey) screenshotStore.delete(oldestKey);
  }
  return `/api/screenshot/${id}`;
}

function findChromiumExecutable(): string | null {
  const candidates: string[] = [];
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    candidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
  }
  candidates.push(
    '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser'
  );

  const roots = ['/ms-playwright', '/root/.cache/ms-playwright'];
  for (const root of roots) {
    try {
      if (!fs.existsSync(root)) continue;
      for (const entry of fs.readdirSync(root)) {
        candidates.push(path.join(root, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell'));
        candidates.push(path.join(root, entry, 'chrome-linux', 'chrome'));
      }
    } catch {
      // Ignore unreadable directory
    }
  }

  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // Ignore check error
    }
  }
  return null;
}

function isBlockedBrowserHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  if (
    h === 'localhost' ||
    h === '0.0.0.0' ||
    h.endsWith('.local') ||
    h.endsWith('.internal')
  ) {
    return true;
  }
  if (net.isIP(h)) {
    return isPrivateIp(h);
  }
  return false;
}

interface ExtractedImageMeta {
  url: string;
  alt: string;
  context: string;
  routePath?: string;
  sourceRouteUrl?: string;
  menuLabel?: string;
  captureType?: 'home' | 'scroll' | 'aba' | 'diretorio' | 'projeto-interno';
  depth?: number;
}

interface DiscoveredNavDirectory {
  url: string;
  label: string;
  path: string;
  score?: number;
  depth?: number;
}

interface DirectoryTextCatalogEntry {
  path: string;
  menuLabel: string;
  title: string;
  depth?: number;
  headings: string[];
  paragraphs: string[];
  listItems: string[];
}

interface BrowserCaptureResult {
  screenshots: ExtractedImageMeta[];
  finalUrl: string;
  title: string;
  siteName: string;
  description: string;
  themeColor: string;
  headings: string[];
  paragraphs: string[];
  listItems: string[];
  directoryCatalog: DirectoryTextCatalogEntry[];
  discoveredDirectories: DiscoveredNavDirectory[];
  capturedRoutes: string[];
  deepPagesCaptured: number;
  rawTextLength: number;
}

function scoreInternalRoute(routePath: string, label: string, fromArticleCard = false): number {
  const hay = `${routePath} ${label}`.toLowerCase();
  let score = fromArticleCard ? 16 : 0;
  if (/dashboard|painel|app|workspace|console|studio|platform|plataforma/.test(hay)) score += 28;
  if (/projeto|project|portfolio|portfólio|case|estudo|showcase|vitrine|demo|tour/.test(hay)) score += 26;
  if (/produto|product|solucao|soluções|solution|recurso|feature|modulo|módulo|funcionalidade|servico|serviço|service/.test(hay)) score += 22;
  if (/template|galeria|gallery|catalogo|catálogo|exemplo|example|loja|store|marketplace/.test(hay)) score += 20;
  if (/sobre|about|empresa|equipe|team|preco|preço|pricing|plano|plan|docs|documentacao|guia|api/.test(hay)) score += 12;
  if (/blog|noticia|news|artigo|article|contato|contact|suporte|support|faq|ajuda|help|carreira|career/.test(hay)) score += 4;
  if (/\/[^/]+\/[^/]+/.test(routePath)) score += 10; // deeper path inside a section/project
  if (/logout|login|signin|signup|register|auth|privacy|privacidade|terms|termos|cookies|legal|gdpr|politica|política|reset|forgot|cart|checkout/.test(hay)) {
    score -= 100;
  }
  return score;
}

async function dismissOverlays(page: import('playwright-core').Page): Promise<void> {
  await page
    .evaluate(() => {
      const selectors = [
        '#onetrust-banner-sdk',
        '#CybotCookiebotDialog',
        '[id*="cookie-banner" i]',
        '[class*="cookie-banner" i]',
        '[id*="cookie-consent" i]',
        '[class*="cookie-consent" i]',
        '[aria-label*="cookie" i]',
        '[class*="gdpr" i]',
      ];
      for (const sel of selectors) {
        document.querySelectorAll(sel).forEach((el) => {
          (el as HTMLElement).style.setProperty('display', 'none', 'important');
        });
      }
    })
    .catch(() => {});
}

async function waitForPageImagesAndFonts(page: import('playwright-core').Page): Promise<void> {
  await page
    .evaluate(async () => {
      if (document.fonts && document.fonts.ready) {
        await Promise.race([
          document.fonts.ready,
          new Promise((r) => setTimeout(r, 900)),
        ]);
      }
      const imgs = Array.from(document.querySelectorAll('img')).slice(0, 16);
      await Promise.race([
        Promise.all(
          imgs.map((img) => {
            if (img.complete && img.naturalWidth > 0) return Promise.resolve();
            return new Promise<void>((resolve) => {
              const done = () => resolve();
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
              setTimeout(done, 1100);
            });
          })
        ),
        new Promise((r) => setTimeout(r, 1500)),
      ]);
    })
    .catch(() => {});
}

async function scrollPlatformContainer(
  page: import('playwright-core').Page,
  scrollY: number,
  preferInner: boolean
): Promise<void> {
  await page
    .evaluate(
      ({ targetY, innerMode }) => {
        if (innerMode) {
          const all = document.querySelectorAll('main, [role="main"], [data-scroll-container], div');
          let target: Element | null = null;
          let bestArea = 0;
          for (const el of Array.from(all)) {
            const st = window.getComputedStyle(el);
            if (
              (st.overflowY === 'auto' || st.overflowY === 'scroll') &&
              el.scrollHeight > el.clientHeight + 200 &&
              el.clientHeight >= 280
            ) {
              const rect = el.getBoundingClientRect();
              const area = rect.width * rect.height;
              if (area > bestArea) {
                bestArea = area;
                target = el;
              }
            }
          }
          if (target) {
            target.scrollTop = targetY;
            return;
          }
        }
        window.scrollTo({ top: targetY, behavior: 'instant' as ScrollBehavior });
      },
      { targetY: scrollY, innerMode: preferInner }
    )
    .catch(() => {});
}

async function getScrollGeometry(page: import('playwright-core').Page): Promise<{
  scrollHeight: number;
  viewportHeight: number;
  useInnerScroll: boolean;
}> {
  return page
    .evaluate(() => {
      const docHeight = Math.max(
        document.documentElement.scrollHeight || 0,
        document.body?.scrollHeight || 0,
        window.innerHeight || 810
      );
      let innerScrollHeight = 0;
      let innerClientHeight = 0;
      const all = document.querySelectorAll('main, [role="main"], [data-scroll-container], div');
      for (const el of Array.from(all)) {
        const st = window.getComputedStyle(el);
        if (
          (st.overflowY === 'auto' || st.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 220 &&
          el.clientHeight >= 280
        ) {
          if (el.scrollHeight > innerScrollHeight) {
            innerScrollHeight = el.scrollHeight;
            innerClientHeight = el.clientHeight;
          }
        }
      }
      const useInnerScroll = docHeight - window.innerHeight < 220 && innerScrollHeight > 0;
      return {
        scrollHeight: useInnerScroll ? innerScrollHeight : docHeight,
        viewportHeight: useInnerScroll ? innerClientHeight : window.innerHeight || 810,
        useInnerScroll,
      };
    })
    .catch(() => ({ scrollHeight: 810, viewportHeight: 810, useInnerScroll: false }));
}

async function captureProjectWithBrowser(
  targetUrl: URL,
  desiredCount = 14,
  captureDepth: 'completa' | 'profunda' = 'profunda'
): Promise<BrowserCaptureResult & { captureError?: string }> {
  const executablePath = findChromiumExecutable();
  if (!executablePath) {
    return {
      screenshots: [],
      finalUrl: targetUrl.toString(),
      title: '',
      siteName: '',
      description: '',
      themeColor: '#2563EB',
      headings: [],
      paragraphs: [],
      listItems: [],
      directoryCatalog: [],
      discoveredDirectories: [],
      capturedRoutes: [],
      deepPagesCaptured: 0,
      rawTextLength: 0,
      captureError: 'Chromium executable not found',
    };
  }

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
  const isDeep = captureDepth === 'profunda';
  const crawlDeadline = Date.now() + (isDeep ? 44000 : 28000);
  const maxTotalShots = isDeep
    ? Math.min(16, Math.max(12, desiredCount + 2))
    : Math.min(12, Math.max(8, desiredCount));

  try {
    browser = await chromium.launch({
      executablePath,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-gpu',
      ],
    });

    const context = await browser.newContext({
      viewport: { width: 1440, height: 810 },
      deviceScaleFactor: 1,
      locale: 'pt-BR',
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    });

    const page = await context.newPage();
    await page.addInitScript('window.__name = window.__name || function(t) { return t; };');

    await page.route('**/*', (route) => {
      const req = route.request();
      const reqUrl = req.url();
      const resourceType = req.resourceType();
      if (resourceType === 'media') {
        route.abort().catch(() => {});
        return;
      }
      if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:')) {
        route.continue().catch(() => {});
        return;
      }
      try {
        const parsed = new URL(reqUrl);
        if (
          (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
          isBlockedBrowserHost(parsed.hostname)
        ) {
          route.abort().catch(() => {});
          return;
        }
      } catch {
        route.abort().catch(() => {});
        return;
      }
      route.continue().catch(() => {});
    });

    await page.goto(targetUrl.toString(), {
      waitUntil: 'domcontentloaded',
      timeout: 16000,
    });

    await page.waitForLoadState('networkidle', { timeout: 3500 }).catch(() => {});
    await page
      .waitForFunction(
        () => (document.body?.innerText || '').trim().length > 30 || document.images.length > 0,
        { timeout: 3500 }
      )
      .catch(() => {});
    await waitForPageImagesAndFonts(page);
    await sleep(500);

    const currentUrl = page.url();
    await validatePublicUrl(currentUrl);
    await dismissOverlays(page);

    const rootHost = new URL(currentUrl).hostname.replace(/^www\./, '').toLowerCase();

    const extractLinksFromPage = async (currentDepth: number) => {
      return page.evaluate(
        ({ host, depthLevel }) => {
          const origin = window.location.origin;
          const currentPath = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
          const found: Array<{ url: string; label: string; path: string; fromCard: boolean; depth: number }> = [];
          const seen = new Set<string>();

          const queryGroups: Array<{ selector: string; fromCard: boolean }> = [
            {
              selector:
                'header a[href], nav a[href], aside a[href], [role="navigation"] a[href], [role="menubar"] a[href]',
              fromCard: false,
            },
            {
              selector:
                'article a[href], [class*="card" i] a[href], [class*="project" i] a[href], [class*="produto" i] a[href], [class*="case" i] a[href], [class*="portfolio" i] a[href], main a[href]',
              fromCard: true,
            },
            {
              selector: 'footer a[href]',
              fromCard: false,
            },
          ];

          for (const group of queryGroups) {
            document.querySelectorAll(group.selector).forEach((el) => {
              if (found.length >= 28) return;
              const href = el.getAttribute('href') || '';
              if (!href || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) {
                return;
              }
              try {
                // Support hash-routed SPAs (e.g. #/projetos, #/dashboard)
                if (href.startsWith('#/')) {
                  const hashPath = href.replace(/\/+$/, '') || '#/';
                  if (!seen.has(hashPath)) {
                    seen.add(hashPath);
                    const rawLbl = (el.textContent || el.getAttribute('aria-label') || '')
                      .replace(/\s+/g, ' ')
                      .trim();
                    found.push({
                      url: `${origin}${window.location.pathname}${href}`,
                      label: (rawLbl || hashPath.replace('#/', '')).slice(0, 60),
                      path: hashPath,
                      fromCard: group.fromCard,
                      depth: depthLevel,
                    });
                  }
                  return;
                }
                if (href.startsWith('#')) return;

                const u = new URL(href, origin);
                const uHost = u.hostname.replace(/^www\./, '').toLowerCase();
                const uPath = (u.pathname || '/').replace(/\/+$/, '') || '/';
                const routeKey = u.hash && u.hash.startsWith('#/') ? `${uPath}${u.hash}` : uPath;
                if (
                  uHost === host &&
                  routeKey !== currentPath &&
                  !/\.(pdf|zip|png|jpe?g|webp|svg|gif|mp4|xml|json|css|js)$/i.test(uPath) &&
                  !seen.has(routeKey)
                ) {
                  seen.add(routeKey);
                  const rawLabel = (
                    el.textContent ||
                    el.getAttribute('aria-label') ||
                    el.getAttribute('title') ||
                    ''
                  )
                    .replace(/\s+/g, ' ')
                    .trim();
                  const fallbackLabel = uPath.split('/').filter(Boolean).pop() || uPath;
                  found.push({
                    url: u.toString(),
                    label: (rawLabel || fallbackLabel).slice(0, 60),
                    path: routeKey,
                    fromCard: group.fromCard,
                    depth: depthLevel,
                  });
                }
              } catch {
                // Ignore malformed href
              }
            });
          }
          return found;
        },
        { host: rootHost, depthLevel: currentDepth }
      );
    };

    const domMeta = await page.evaluate(() => {
      const title =
        (document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim() ||
        (document.title || '').replace(/\s+/g, ' ').trim() ||
        window.location.hostname.replace(/^www\./, '');
      const siteName =
        (document.querySelector('meta[property="og:site_name"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim() ||
        window.location.hostname.replace(/^www\./, '');
      const description =
        (document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim() ||
        (document.querySelector('meta[name="description"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim() ||
        '';
      const themeColor =
        (document.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '').replace(/\s+/g, ' ').trim() ||
        '#2563EB';

      const headingSet = new Set<string>();
      document.querySelectorAll('h1, h2, h3').forEach((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length >= 4 && t.length <= 180) headingSet.add(t);
      });

      const paragraphSet = new Set<string>();
      document.querySelectorAll('p').forEach((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length >= 20 && t.length <= 500) paragraphSet.add(t);
      });

      const listSet = new Set<string>();
      document.querySelectorAll('main li, section li, ul li').forEach((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length >= 10 && t.length <= 240) listSet.add(t);
      });

      return {
        title,
        siteName,
        description,
        themeColor,
        headings: Array.from(headingSet).slice(0, 28),
        paragraphs: Array.from(paragraphSet).slice(0, 28),
        listItems: Array.from(listSet).slice(0, 28),
        homePath: (window.location.pathname || '/').replace(/\/+$/, '') || '/',
      };
    });

    if (/just a moment|attention required|access denied|checking your browser/i.test(domMeta.title)) {
      throw new Error('Blocked by bot challenge');
    }

    const screenshots: ExtractedImageMeta[] = [];
    const seenHashes = new Set<string>();
    const visitedRouteKeys = new Set<string>([domMeta.homePath || '/']);
    const directoryCatalog: DirectoryTextCatalogEntry[] = [
      {
        path: domMeta.homePath || '/',
        menuLabel: 'Página Inicial',
        title: domMeta.title,
        depth: 0,
        headings: domMeta.headings.slice(0, 12),
        paragraphs: domMeta.paragraphs.slice(0, 12),
        listItems: domMeta.listItems.slice(0, 12),
      },
    ];
    const capturedRoutes: string[] = [domMeta.homePath || '/'];
    let deepPagesCaptured = 0;

    const extractVisibleSnapshotContext = async () => {
      return page
        .evaluate(() => {
          const visibleHeadings: string[] = [];
          document.querySelectorAll('h1, h2, h3').forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.bottom > 20 && rect.top < 780 && rect.height > 0) {
              const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
              if (t.length >= 3) visibleHeadings.push(t);
            }
          });
          const visibleTexts: string[] = [];
          document.querySelectorAll('p, li').forEach((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.bottom > 20 && rect.top < 780 && rect.height > 0) {
              const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
              if (t.length >= 18) visibleTexts.push(t);
            }
          });
          return {
            heading: visibleHeadings[0] || '',
            snippet: visibleTexts.slice(0, 2).join(' — ').slice(0, 280),
          };
        })
        .catch(() => ({ heading: '', snippet: '' }));
    };

    const snapUniqueScreenshot = async (meta: Omit<ExtractedImageMeta, 'url'>): Promise<boolean> => {
      if (screenshots.length >= maxTotalShots) return false;
      try {
        const buffer = await page.screenshot({
          type: 'jpeg',
          quality: 74,
          animations: 'disabled',
          timeout: 6000,
        });
        const hash = sha256Hex(buffer.toString('base64'));
        if (seenHashes.has(hash)) return false;
        seenHashes.add(hash);
        screenshots.push({
          ...meta,
          url: saveScreenshotBuffer(buffer),
        });
        return true;
      } catch {
        return false;
      }
    };

    // Helper: click interactive tabs/menus inside the currently loaded page
    const captureInteractiveTabsOnCurrentPage = async (
      pageRoutePath: string,
      pageUrl: string,
      depthLevel: number,
      maxTabs: number
    ) => {
      if (Date.now() > crawlDeadline || screenshots.length >= maxTotalShots) return;
      try {
        const tabLocators = page.locator(
          '[role="tab"], [data-tab], [aria-controls], [role="tablist"] button, aside button, nav button, .tabs button'
        );
        const tabCount = Math.min(10, await tabLocators.count());
        let captured = 0;

        for (let t = 0; t < tabCount && captured < maxTabs && screenshots.length < maxTotalShots; t++) {
          if (Date.now() > crawlDeadline) break;
          const btn = tabLocators.nth(t);
          if (!(await btn.isVisible().catch(() => false))) continue;
          const label = (
            (await btn.innerText().catch(() => '')) ||
            (await btn.getAttribute('aria-label').catch(() => '')) ||
            ''
          )
            .replace(/\s+/g, ' ')
            .trim();
          if (
            !label ||
            label.length > 44 ||
            /menu|fechar|close|cookie|login|entrar|sair|logout|excluir|delete|remover|comprar|pagar|checkout|submit|enviar|aceitar|recusar/i.test(
              label
            )
          ) {
            continue;
          }

          await btn.click({ timeout: 1800 }).catch(() => {});
          await sleep(380);
          await waitForPageImagesAndFonts(page);

          const tabCtx = await extractVisibleSnapshotContext();
          const saved = await snapUniqueScreenshot({
            alt: `Aba "${label}" (${pageRoutePath}): ${tabCtx.heading || domMeta.siteName}`,
            context: [label, tabCtx.heading, tabCtx.snippet].filter(Boolean).join(' · ').slice(0, 280),
            routePath: `${pageRoutePath === '/' ? '' : `${pageRoutePath} · `}Aba "${label}"`,
            sourceRouteUrl: pageUrl,
            menuLabel: label,
            captureType: 'aba',
            depth: depthLevel,
          });
          if (saved) {
            captured++;
            const routeLabel = `Aba "${label}"`;
            capturedRoutes.push(routeLabel);
            directoryCatalog.push({
              path: pageRoutePath === '/' ? routeLabel : `${pageRoutePath} (${routeLabel})`,
              menuLabel: label,
              title: tabCtx.heading || label,
              depth: depthLevel,
              headings: tabCtx.heading ? [tabCtx.heading] : [],
              paragraphs: tabCtx.snippet ? [tabCtx.snippet] : [],
              listItems: [],
            });
          }
        }
      } catch {
        // Ignore tab interaction errors on dynamic apps
      }
    };

    // Discover Level-1 links from the Home page
    const rawHomeLinks = await extractLinksFromPage(1);
    const rankedLevel1: DiscoveredNavDirectory[] = rawHomeLinks
      .map((lnk) => ({
        url: lnk.url,
        label: lnk.label,
        path: lnk.path,
        depth: 1,
        score: scoreInternalRoute(lnk.path, lnk.label, lnk.fromCard),
      }))
      .filter((lnk) => (lnk.score || 0) >= 0)
      .sort((a, b) => (b.score || 0) - (a.score || 0));

    // Phase A — Capture Home Hero + Mid + Lower sections (scrolls window OR inner dashboard container!)
    const homeGeom = await getScrollGeometry(page);
    const homeMaxScroll = Math.max(0, homeGeom.scrollHeight - homeGeom.viewportHeight);
    const homeScrollStops =
      homeMaxScroll < 260
        ? [0]
        : homeMaxScroll < 1400
          ? [0, Math.round(homeMaxScroll * 0.56)]
          : [0, Math.round(homeMaxScroll * 0.34), Math.round(homeMaxScroll * 0.7)];

    for (let i = 0; i < homeScrollStops.length && screenshots.length < maxTotalShots; i++) {
      if (Date.now() > crawlDeadline) break;
      await scrollPlatformContainer(page, homeScrollStops[i], homeGeom.useInnerScroll);
      await sleep(300);
      await waitForPageImagesAndFonts(page);
      const viewportInfo = await extractVisibleSnapshotContext();
      const sectionLabel =
        i === 0 ? 'Tela Inicial' : i === 1 ? 'Interior da Plataforma' : 'Módulos & Vitrine';
      await snapUniqueScreenshot({
        alt: viewportInfo.heading
          ? `${sectionLabel}: ${viewportInfo.heading}`
          : `Captura da plataforma — ${sectionLabel}`,
        context:
          [viewportInfo.heading, viewportInfo.snippet].filter(Boolean).join(' · ') ||
          `${sectionLabel} de ${domMeta.siteName}`,
        routePath: domMeta.homePath || '/',
        sourceRouteUrl: currentUrl,
        menuLabel: sectionLabel,
        captureType: i === 0 ? 'home' : 'scroll',
        depth: 0,
      });
    }

    // Phase B — Interactive tabs & sidebar buttons on the Home page
    await scrollPlatformContainer(page, 0, homeGeom.useInnerScroll);
    await sleep(220);
    await captureInteractiveTabsOnCurrentPage(
      domMeta.homePath || '/',
      currentUrl,
      0,
      isDeep ? 4 : 2
    );

    // Phase C — Crawl Level-1 Internal Directories & Menus (prioritizing app/projects/products!)
    const extraHeadings = [...domMeta.headings];
    const extraParagraphs = [...domMeta.paragraphs];
    const extraListItems = [...domMeta.listItems];
    const level2Queue: DiscoveredNavDirectory[] = [];

    const maxLevel1 = isDeep ? 7 : 4;
    for (const dir of rankedLevel1) {
      if (visitedRouteKeys.size >= maxLevel1 + 1) break;
      if (Date.now() > crawlDeadline || screenshots.length >= maxTotalShots) break;
      if (visitedRouteKeys.has(dir.path)) continue;
      visitedRouteKeys.add(dir.path);

      try {
        await validatePublicUrl(dir.url);
        if (dir.path.startsWith('#/')) {
          await page.evaluate((hashTarget) => {
            window.location.hash = hashTarget;
          }, dir.path);
          await sleep(550);
        } else {
          await page.goto(dir.url, { waitUntil: 'domcontentloaded', timeout: 8500 });
          await page.waitForLoadState('networkidle', { timeout: 1800 }).catch(() => {});
        }
        await dismissOverlays(page);
        await waitForPageImagesAndFonts(page);
        await sleep(340);

        const subInfo = await page.evaluate(() => {
          const title = (document.title || '').replace(/\s+/g, ' ').trim();
          const hSet = new Set<string>();
          document.querySelectorAll('h1, h2, h3').forEach((el) => {
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t.length >= 4 && t.length <= 180) hSet.add(t);
          });
          const pSet = new Set<string>();
          document.querySelectorAll('main p, section p, article p, p').forEach((el) => {
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t.length >= 22 && t.length <= 450) pSet.add(t);
          });
          const lSet = new Set<string>();
          document.querySelectorAll('main li, section li, ul li').forEach((el) => {
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t.length >= 10 && t.length <= 220) lSet.add(t);
          });
          const activePath =
            window.location.hash && window.location.hash.startsWith('#/')
              ? `${window.location.pathname || '/'}${window.location.hash}`
              : window.location.pathname || '/';
          return {
            title,
            path: activePath,
            headings: Array.from(hSet).slice(0, 10),
            paragraphs: Array.from(pSet).slice(0, 10),
            listItems: Array.from(lSet).slice(0, 10),
          };
        });

        extraHeadings.push(...subInfo.headings);
        extraParagraphs.push(...subInfo.paragraphs);
        extraListItems.push(...subInfo.listItems);

        const dirLabel = dir.label || subInfo.headings[0] || subInfo.path;
        const savedTop = await snapUniqueScreenshot({
          alt: `Dentro de "${dirLabel}" (${subInfo.path}): ${subInfo.headings[0] || subInfo.title || domMeta.siteName}`,
          context: [dirLabel, subInfo.headings[0], subInfo.paragraphs[0]].filter(Boolean).join(' · ').slice(0, 280),
          routePath: subInfo.path,
          sourceRouteUrl: page.url(),
          menuLabel: dirLabel,
          captureType: 'diretorio',
          depth: 1,
        });
        if (savedTop) {
          deepPagesCaptured++;
          capturedRoutes.push(`${dirLabel} (${subInfo.path})`);
          directoryCatalog.push({
            path: subInfo.path,
            menuLabel: dirLabel,
            title: subInfo.title || subInfo.headings[0] || dirLabel,
            depth: 1,
            headings: subInfo.headings,
            paragraphs: subInfo.paragraphs,
            listItems: subInfo.listItems,
          });
        }

        // Collect Level-2 deep project / detail links found INSIDE this directory!
        if (isDeep && Date.now() + 8000 < crawlDeadline) {
          const innerLinks = await extractLinksFromPage(2);
          for (const inner of innerLinks) {
            if (visitedRouteKeys.has(inner.path)) continue;
            if (level2Queue.some((q) => q.path === inner.path)) continue;
            const sc = scoreInternalRoute(inner.path, inner.label, inner.fromCard);
            const looksLikeChild =
              inner.fromCard ||
              inner.path.startsWith(`${subInfo.path.replace(/\/+$/, '')}/`) ||
              /\/(project|projeto|case|produto|product|portfolio|template|demo|app|detalhe|detail|modulo|servico)\//i.test(
                inner.path
              );
            if (sc >= 10 && looksLikeChild) {
              level2Queue.push({
                url: inner.url,
                label: inner.label,
                path: inner.path,
                depth: 2,
                score: sc + (inner.fromCard ? 10 : 0),
              });
            }
          }
        }

        // Deep scroll inside tall Level-1 directory/dashboard page
        if (screenshots.length < maxTotalShots - 1 && Date.now() + 6000 < crawlDeadline) {
          const subGeom = await getScrollGeometry(page);
          if (subGeom.scrollHeight > subGeom.viewportHeight + 500) {
            const targetScroll = Math.round((subGeom.scrollHeight - subGeom.viewportHeight) * 0.5);
            await scrollPlatformContainer(page, targetScroll, subGeom.useInnerScroll);
            await sleep(280);
            await waitForPageImagesAndFonts(page);
            const midCtx = await extractVisibleSnapshotContext();
            await snapUniqueScreenshot({
              alt: `Seção interna de "${dirLabel}" (${subInfo.path}): ${midCtx.heading || subInfo.title}`,
              context: [dirLabel, midCtx.heading, midCtx.snippet].filter(Boolean).join(' · ').slice(0, 280),
              routePath: subInfo.path,
              sourceRouteUrl: page.url(),
              menuLabel: `${dirLabel} (Interior)`,
              captureType: 'scroll',
              depth: 1,
            });
          }
        }

        // Click up to 2 interactive tabs INSIDE this subpage (e.g. inside /recursos or /dashboard)
        if (isDeep && screenshots.length < maxTotalShots - 1 && Date.now() + 5000 < crawlDeadline) {
          await scrollPlatformContainer(page, 0, false);
          await captureInteractiveTabsOnCurrentPage(subInfo.path, page.url(), 1, 1);
        }
      } catch {
        // Skip failing directory route
      }
    }

    // Phase D — Level-2 Deep Dive INSIDE Specific Projects, Cases, Products & Detail Pages!
    if (isDeep && screenshots.length < maxTotalShots && Date.now() + 5000 < crawlDeadline) {
      level2Queue.sort((a, b) => (b.score || 0) - (a.score || 0));
      for (const item of level2Queue.slice(0, 5)) {
        if (Date.now() > crawlDeadline || screenshots.length >= maxTotalShots) break;
        if (visitedRouteKeys.has(item.path)) continue;
        visitedRouteKeys.add(item.path);

        try {
          await validatePublicUrl(item.url);
          if (item.path.startsWith('#/')) {
            await page.evaluate((hashTarget) => {
              window.location.hash = hashTarget;
            }, item.path);
            await sleep(550);
          } else {
            await page.goto(item.url, { waitUntil: 'domcontentloaded', timeout: 8500 });
            await page.waitForLoadState('networkidle', { timeout: 1800 }).catch(() => {});
          }
          await dismissOverlays(page);
          await waitForPageImagesAndFonts(page);
          await sleep(320);

          const projInfo = await page.evaluate(() => {
            const title = (document.title || '').replace(/\s+/g, ' ').trim();
            const hSet = new Set<string>();
            document.querySelectorAll('h1, h2, h3').forEach((el) => {
              const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
              if (t.length >= 4 && t.length <= 180) hSet.add(t);
            });
            const pSet = new Set<string>();
            document.querySelectorAll('main p, article p, section p, p').forEach((el) => {
              const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
              if (t.length >= 22 && t.length <= 450) pSet.add(t);
            });
            const lSet = new Set<string>();
            document.querySelectorAll('main li, section li, ul li').forEach((el) => {
              const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
              if (t.length >= 10 && t.length <= 220) lSet.add(t);
            });
            return {
              title,
              path: window.location.pathname || '/',
              headings: Array.from(hSet).slice(0, 8),
              paragraphs: Array.from(pSet).slice(0, 8),
              listItems: Array.from(lSet).slice(0, 8),
            };
          });

          extraHeadings.push(...projInfo.headings);
          extraParagraphs.push(...projInfo.paragraphs);
          extraListItems.push(...projInfo.listItems);

          const projLabel = item.label || projInfo.headings[0] || projInfo.path;
          const savedProj = await snapUniqueScreenshot({
            alt: `Projeto interno "${projLabel}" (${projInfo.path}): ${projInfo.headings[0] || projInfo.title}`,
            context: [projLabel, projInfo.headings[0], projInfo.paragraphs[0]].filter(Boolean).join(' · ').slice(0, 280),
            routePath: projInfo.path,
            sourceRouteUrl: page.url(),
            menuLabel: projLabel,
            captureType: 'projeto-interno',
            depth: 2,
          });
          if (savedProj) {
            deepPagesCaptured++;
            capturedRoutes.push(`Projeto: ${projLabel} (${projInfo.path})`);
            directoryCatalog.push({
              path: projInfo.path,
              menuLabel: `Projeto: ${projLabel}`,
              title: projInfo.title || projInfo.headings[0] || projLabel,
              depth: 2,
              headings: projInfo.headings,
              paragraphs: projInfo.paragraphs,
              listItems: projInfo.listItems,
            });
          }
        } catch {
          // Skip failing project detail route
        }
      }
    }

    const dedupHeadings = Array.from(new Set(extraHeadings)).slice(0, 60);
    const dedupParagraphs = Array.from(new Set(extraParagraphs)).slice(0, 60);
    const dedupListItems = Array.from(new Set(extraListItems)).slice(0, 50);

    const rawTextLength =
      domMeta.title.length +
      domMeta.description.length +
      dedupHeadings.join(' ').length +
      dedupParagraphs.join(' ').length;

    return {
      screenshots,
      finalUrl: currentUrl,
      title: domMeta.title,
      siteName: domMeta.siteName,
      description: domMeta.description,
      themeColor: /^#[0-9a-fA-F]{6}$/.test(domMeta.themeColor) ? domMeta.themeColor : '#2563EB',
      headings: dedupHeadings,
      paragraphs: dedupParagraphs,
      listItems: dedupListItems,
      directoryCatalog,
      discoveredDirectories: rankedLevel1.slice(0, 12),
      capturedRoutes: Array.from(new Set(capturedRoutes)),
      deepPagesCaptured,
      rawTextLength,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('Browser capture warning:', msg);
    return {
      screenshots: [],
      finalUrl: targetUrl.toString(),
      title: '',
      siteName: '',
      description: '',
      themeColor: '#2563EB',
      headings: [],
      paragraphs: [],
      listItems: [],
      directoryCatalog: [],
      discoveredDirectories: [],
      capturedRoutes: [],
      deepPagesCaptured: 0,
      rawTextLength: 0,
      captureError: msg.slice(0, 220),
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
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
  navLinks: DiscoveredNavDirectory[];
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

    const navLinkMap = new Map<string, DiscoveredNavDirectory>();
    const rootHost = finalParsed.hostname.replace(/^www\./, '').toLowerCase();
    const basePath = (finalParsed.pathname || '/').replace(/\/+$/, '') || '/';
    $('header a[href], nav a[href], aside a[href], main a[href], footer a[href]').each((_, el) => {
      if (navLinkMap.size >= 10) return;
      const href = $(el).attr('href') || '';
      if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:') || href.startsWith('javascript:')) return;
      const abs = resolveAbsoluteUrl(href, finalUrl);
      if (!abs) return;
      try {
        const u = new URL(abs);
        const uHost = u.hostname.replace(/^www\./, '').toLowerCase();
        const uPath = (u.pathname || '/').replace(/\/+$/, '') || '/';
        if (
          uHost === rootHost &&
          uPath !== basePath &&
          !/\.(pdf|zip|png|jpe?g|webp|svg|gif|mp4|xml|json)$/i.test(uPath) &&
          !/login|signin|signup|register|auth|logout|privacy|privacidade|terms|termos|cookies|legal|gdpr/i.test(uPath)
        ) {
          if (!navLinkMap.has(uPath)) {
            const label = $(el).text().replace(/\s+/g, ' ').trim().slice(0, 60);
            const fallbackLabel = uPath.split('/').filter(Boolean).pop() || uPath;
            navLinkMap.set(uPath, { url: u.toString(), label: label || fallbackLabel, path: uPath });
          }
        }
      } catch {
        // Ignore malformed href
      }
    });

    const headings = Array.from(headingSet).slice(0, 28);
    const paragraphs = Array.from(paragraphSet).slice(0, 28);
    const listItems = Array.from(listSet).slice(0, 28);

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
      navLinks: Array.from(navLinkMap.values()).slice(0, 6),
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
    tagline: { type: Type.STRING, description: 'Frase curta de posicionamento do projeto (máx 16 palavras).' },
    accentColor: { type: Type.STRING, description: 'Cor hexadecimal de destaque da marca (ex: #2563EB).' },
    slides: {
      type: Type.ARRAY,
      description: 'Páginas do eBook de apresentação em português, unindo capturas reais de cada tela/aba/diretório com explicações detalhadas.',
      items: {
        type: Type.OBJECT,
        properties: {
          layout: {
            type: Type.STRING,
            description: 'Um de: cover, toc, directory, overview, highlights, gallery, metrics, custom, cta',
          },
          kicker: { type: Type.STRING, description: 'Subtítulo curto de capítulo (2 a 5 palavras).' },
          routePath: { type: Type.STRING, description: 'Caminho do diretório ou nome da aba/menu capturado (ex: "/produtos" ou "Aba Recursos").' },
          title: { type: Type.STRING, description: 'Título editorial claro e direto (4 a 11 palavras).' },
          subtitle: { type: Type.STRING, description: 'Subtítulo explicativo conectando a foto da tela/menu ao melhor da plataforma.' },
          body: { type: Type.STRING, description: 'Texto detalhado de eBook (3 a 5 frases) explicando o conteúdo da tela, diretório ou recurso e os diferenciais reais.' },
          bullets: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: 'Lista de 3 a 4 pontos objetivos detalhando o que está visível nessa página ou diretório.',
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
            description: 'Para layout metrics: 3 fatos, especificações ou planos reais do projeto.',
          },
          imageIndex: {
            type: Type.INTEGER,
            description: 'Índice da captura/imagem do catálogo (0-based) correspondente a esta aba ou diretório.',
          },
          imageCaption: {
            type: Type.STRING,
            description: 'Legenda detalhada descrevendo exatamente o que aparece nesta foto do projeto.',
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
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/screenshot/:id', (req, res) => {
    const id = String(req.params.id || '');
    if (!/^cap_[a-f0-9]{16}$/.test(id)) {
      res.status(400).end();
      return;
    }
    const entry = screenshotStore.get(id);
    if (!entry) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(entry.buffer);
  });

  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    if (!rawUrl) {
      res.status(400).json({ error: 'URL de imagem ausente.' });
      return;
    }

    try {
      const validUrl = await validatePublicUrl(rawUrl);
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 14000);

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

  async function handleGenerateAlbum(
    req: express.Request,
    res: express.Response,
    meta: {
      source: 'plataforma-interna' | 'api-externa';
      endpoint: string;
      keyName: string;
      keyPrefix: string;
    }
  ) {
    const startedAt = Date.now();
    const clientOrigin = String(req.header('origin') || req.header('referer') || req.ip || 'direto').slice(0, 180);

    if (!getGeminiApiKey()) {
      const errMessage =
        'Chave GEMINI_API_KEY não configurada no servidor. Adicione GEMINI_API_KEY nas variáveis de ambiente (Environment) do seu servidor ou em Settings > Secrets.';
      recordServerLog({
        endpoint: meta.endpoint,
        method: 'POST',
        source: meta.source,
        keyName: meta.keyName,
        keyPrefix: meta.keyPrefix,
        targetUrl: String(req.body?.url || '').slice(0, 480),
        style: String(req.body?.style || runtimeArchitecture.defaultStyle),
        modelUsed: runtimeArchitecture.primaryModel,
        status: 'error',
        httpStatus: 500,
        durationMs: Date.now() - startedAt,
        clientOrigin,
        errorMessage: errMessage.slice(0, 280),
      });
      res.status(500).json({ error: errMessage });
      return;
    }

    const ai = getAiClient();
    const arch = runtimeArchitecture;

    const rawUrl = typeof req.body?.url === 'string' ? req.body.url : '';
    const style = ['editorial', 'executivo', 'visual'].includes(req.body?.style)
      ? (String(req.body.style) as 'editorial' | 'executivo' | 'visual')
      : arch.defaultStyle;

    if (!rawUrl.trim()) {
      res.status(400).json({ error: 'Cole o link de um site válido para gerar o álbum.' });
      return;
    }

    let validUrl: URL;
    try {
      validUrl = await validatePublicUrl(rawUrl);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Link inválido.';
      recordServerLog({
        endpoint: meta.endpoint,
        method: 'POST',
        source: meta.source,
        keyName: meta.keyName,
        keyPrefix: meta.keyPrefix,
        targetUrl: rawUrl.slice(0, 480),
        style,
        modelUsed: arch.primaryModel,
        status: 'error',
        httpStatus: 400,
        durationMs: Date.now() - startedAt,
        clientOrigin,
        errorMessage: errMsg.slice(0, 280),
      });
      res.status(400).json({ error: errMsg });
      return;
    }

    const rawEbookAuthor = typeof req.body?.ebookAuthor === 'string' ? req.body.ebookAuthor.trim().slice(0, 140) : '';
    const rawCustomTextsInput = Array.isArray(req.body?.customTexts) ? req.body.customTexts : [];
    const customTexts: Array<{ id: string; title: string; body: string; link?: string }> = [];
    for (let i = 0; i < Math.min(6, rawCustomTextsInput.length); i++) {
      const item = rawCustomTextsInput[i];
      if (!item || typeof item !== 'object') continue;
      const tTitle = typeof item.title === 'string' ? item.title.trim().slice(0, 120) : '';
      const tBody = typeof item.body === 'string' ? item.body.trim().slice(0, 2200) : '';
      let tLink = typeof item.link === 'string' ? item.link.trim().slice(0, 400) : '';
      if (tLink && !/^https?:\/\//i.test(tLink)) {
        tLink = `https://${tLink}`;
      }
      if (tTitle || tBody) {
        customTexts.push({
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 60) : `custom-${i + 1}`,
          title: tTitle || `Apresentação Complementar ${customTexts.length + 1}`,
          body: tBody || tTitle,
          ...(tLink ? { link: tLink } : {}),
        });
      }
    }

    const captureDepth: 'completa' | 'profunda' =
      req.body?.captureDepth === 'completa' ? 'completa' : 'profunda';

    let usedModel = arch.primaryModel;

    try {
      const targetBrowserShots =
        captureDepth === 'profunda'
          ? Math.min(16, Math.max(12, arch.slideCount || 14))
          : Math.min(12, Math.max(8, arch.slideCount || 10));
      const [scrapedHtml, browserCapture] = await Promise.all([
        scrapeWebsite(validUrl),
        captureProjectWithBrowser(validUrl, targetBrowserShots, captureDepth),
      ]);

      const finalUrl = browserCapture?.finalUrl || scrapedHtml?.finalUrl || validUrl.toString();
      const domain = scrapedHtml?.domain || validUrl.hostname.replace(/^www\./, '');
      const styleGuide = getStyleInstruction(style);

      // Pull extra HTML content from discovered internal directories not yet covered by browser crawl
      const directoryCatalog: DirectoryTextCatalogEntry[] = [...(browserCapture?.directoryCatalog || [])];
      const visitedPaths = new Set(directoryCatalog.map((d) => d.path.replace(/\/+$/, '') || '/'));
      const candidateSubLinks = (scrapedHtml?.navLinks || []).filter(
        (lnk) => !visitedPaths.has(lnk.path.replace(/\/+$/, '') || '/')
      );

      const extraSubScrapes =
        candidateSubLinks.length > 0
          ? await Promise.all(
              candidateSubLinks.slice(0, 4).map(async (lnk) => {
                try {
                  const subUrl = await validatePublicUrl(lnk.url);
                  const subData = await scrapeWebsite(subUrl);
                  return subData ? { lnk, subData } : null;
                } catch {
                  return null;
                }
              })
            )
          : [];

      const extraSubHeadings: string[] = [];
      const extraSubParagraphs: string[] = [];
      const extraSubLists: string[] = [];
      const extraSubImages: ExtractedImageMeta[] = [];

      for (const entry of extraSubScrapes) {
        if (!entry) continue;
        const { lnk, subData } = entry;
        extraSubHeadings.push(...subData.headings);
        extraSubParagraphs.push(...subData.paragraphs);
        extraSubLists.push(...subData.listItems);
        directoryCatalog.push({
          path: lnk.path,
          menuLabel: lnk.label,
          title: subData.title,
          headings: subData.headings.slice(0, 8),
          paragraphs: subData.paragraphs.slice(0, 8),
          listItems: subData.listItems.slice(0, 8),
        });
        if (subData.ogImage) {
          extraSubImages.push({
            url: subData.ogImage,
            alt: `Menu "${lnk.label}" (${lnk.path}): ${subData.title}`,
            context: `${lnk.label} · ${subData.description || subData.paragraphs[0] || subData.title}`,
            routePath: `${lnk.label} · ${lnk.path}`,
            menuLabel: lnk.label,
          });
        }
      }

      const mergedHeadings = Array.from(
        new Set([...(browserCapture?.headings || []), ...(scrapedHtml?.headings || []), ...extraSubHeadings])
      ).slice(0, 50);
      const mergedParagraphs = Array.from(
        new Set([...(browserCapture?.paragraphs || []), ...(scrapedHtml?.paragraphs || []), ...extraSubParagraphs])
      ).slice(0, 50);
      const mergedListItems = Array.from(
        new Set([...(browserCapture?.listItems || []), ...(scrapedHtml?.listItems || []), ...extraSubLists])
      ).slice(0, 40);
      const mergedTextLen = Math.max(
        scrapedHtml?.rawTextLength || 0,
        browserCapture?.rawTextLength || 0,
        mergedHeadings.join(' ').length + mergedParagraphs.join(' ').length
      );

      let urlContextSummary = '';
      if (arch.enableUrlContextFallback && mergedTextLen < 220) {
        try {
          const contextResp = await generateWithFallback(
            ai,
            `Acesse e analise profundamente o site ${validUrl.toString()} e suas páginas principais. Extraia informações reais e detalhadas sobre: nome da marca/projeto, proposta principal, produtos/serviços oferecidos, páginas do menu, diferenciais, público-alvo, dados ou especificações visíveis e chamada para ação. Responda em português de forma factual e estruturada.`,
            {
              tools: [{ urlContext: {} }],
            },
            arch
          );
          urlContextSummary = contextResp.response.text || '';
          usedModel = contextResp.modelUsed;
        } catch (ctxErr) {
          console.warn('urlContext fallback warning:', ctxErr);
        }
      }

      if (mergedTextLen < 80 && !urlContextSummary.trim() && (!browserCapture || browserCapture.screenshots.length === 0)) {
        const errMsg =
          'Não foi possível acessar o conteúdo desse site (bloqueio de servidor ou página indisponível). Tente outro link público.';
        recordServerLog({
          endpoint: meta.endpoint,
          method: 'POST',
          source: meta.source,
          keyName: meta.keyName,
          keyPrefix: meta.keyPrefix,
          targetUrl: validUrl.toString().slice(0, 480),
          style,
          modelUsed: usedModel,
          status: 'error',
          httpStatus: 422,
          durationMs: Date.now() - startedAt,
          clientOrigin,
          errorMessage: errMsg.slice(0, 280),
        });
        res.status(422).json({ error: errMsg });
        return;
      }

      // Prioritize real captured screenshots of tabs, menus & directories, then extracted site images
      const combinedRawImages: ExtractedImageMeta[] = [
        ...(browserCapture?.screenshots || []),
        ...extraSubImages,
        ...(scrapedHtml?.images || []),
      ];

      if (combinedRawImages.length === 0) {
        try {
          const fallbackCtrl = new AbortController();
          const t = setTimeout(() => fallbackCtrl.abort(), 14000);
          const thumUrl = `https://image.thum.io/get/width/1280/crop/720/wait/3/noanimate/${finalUrl}`;
          const thumResp = await fetch(thumUrl, { signal: fallbackCtrl.signal });
          clearTimeout(t);
          if (thumResp.ok) {
            const cType = (thumResp.headers.get('content-type') || 'image/png').split(';')[0];
            const buf = Buffer.from(await thumResp.arrayBuffer());
            if (buf.byteLength > 2000 && buf.byteLength <= 1_800_000) {
              combinedRawImages.push({
                url: `data:${cType};base64,${buf.toString('base64')}`,
                alt: `Captura de tela do projeto ${domain}`,
                context: `Visualização da página inicial de ${domain}`,
                routePath: '/',
                menuLabel: 'Página Inicial',
              });
            }
          }
        } catch {
          // Fall back to external screenshot URL if fetch fails
        }
        if (combinedRawImages.length === 0) {
          combinedRawImages.push({
            url: `https://image.thum.io/get/width/1280/crop/720/noanimate/${finalUrl}`,
            alt: `Captura externa do projeto ${domain}`,
            context: `Visualização da página inicial de ${domain}`,
            routePath: '/',
            menuLabel: 'Página Inicial',
          });
        }
      }

      const imageCatalog = combinedRawImages
        .slice(0, 20)
        .map(
          (img, idx) =>
            `[${idx}] ${img.depth === 2 ? 'NÍVEL 2 (PROJETO INTERNO) | ' : img.depth === 1 ? 'NÍVEL 1 (DIRETÓRIO) | ' : ''}${img.routePath ? `Rota/Aba: ${img.routePath} | ` : ''}${img.menuLabel ? `Menu: ${img.menuLabel} | ` : ''}Origem: ${img.url.startsWith('data:') || img.url.startsWith('/api/screenshot/') ? 'Captura real da tela' : 'Imagem da página'} | Descrição: ${img.alt} | Contexto: ${img.context}`
        )
        .join('\n');

      const directorySectionText = directoryCatalog
        .slice(0, 12)
        .map((dir) => {
          const h = dir.headings.slice(0, 4).join(' | ').slice(0, 240);
          const p = dir.paragraphs.slice(0, 3).join(' ').slice(0, 360);
          const l = dir.listItems.slice(0, 4).join('; ').slice(0, 220);
          const depthTag = dir.depth === 2 ? ' [PROJETO INTERNO]' : dir.depth === 1 ? ' [DIRETÓRIO]' : '';
          return `Diretório/Aba "${dir.menuLabel}"${depthTag} (${dir.path}) — Título: ${dir.title}\n  Tópicos: ${h || '-'}\n  Conteúdo: ${p || '-'}\n  Itens: ${l || '-'}`;
        })
        .join('\n\n');

      const contentSections = [
        directorySectionText ? `Páginas, abas, diretórios e projetos internos explorados:\n${directorySectionText}` : '',
        mergedHeadings.length > 0 ? `Principais títulos encontrados:\n- ${mergedHeadings.slice(0, 18).join('\n- ')}` : '',
        mergedParagraphs.length > 0 ? `Trechos detalhados do projeto:\n- ${mergedParagraphs.slice(0, 14).map((t) => t.slice(0, 240)).join('\n- ')}` : '',
        mergedListItems.length > 0 ? `Recursos e itens listados:\n- ${mergedListItems.slice(0, 16).join('\n- ')}` : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const customTextsHint =
        customTexts.length > 0
          ? `Textos personalizados adicionais fornecidos pelo autor para compor o eBook (considere-os na capa/sumário/conclusão):\n${customTexts
              .map((ct, idx) => `(${idx + 1}) ${ct.title}: ${ct.body.slice(0, 300)}${ct.link ? ` [Link: ${ct.link}]` : ''}`)
              .join('\n')}`
          : '';

      const siteNameDetected = browserCapture?.siteName || scrapedHtml?.siteName || domain;
      const pageTitleDetected = browserCapture?.title || scrapedHtml?.title || domain;
      const descriptionDetected = browserCapture?.description || scrapedHtml?.description || 'Não informada';
      const themeColorDetected = browserCapture?.themeColor || scrapedHtml?.themeColor || '#2563EB';

      const capturedCount = browserCapture?.screenshots.length || 0;
      const desiredAiCap = captureDepth === 'profunda' ? 16 : 12;
      const maxAiChapters = Math.max(
        6,
        Math.min(desiredAiCap, Math.max(arch.slideCount || 10, capturedCount + 2))
      );
      const aiSlideTarget = Math.min(maxAiChapters, Math.max(6, 18 - customTexts.length));

      const template = arch.promptTemplate || DEFAULT_PROMPT_TEMPLATE;
      const prompt = template
        .replace(/\{\{SLIDE_COUNT\}\}/g, String(aiSlideTarget))
        .replace(/\{\{SLIDE_COUNT_MINUS_ONE\}\}/g, String(Math.max(2, aiSlideTarget - 1)))
        .replace(/\{\{STYLE_GUIDE\}\}/g, styleGuide)
        .replace(/\{\{SITE_URL\}\}/g, finalUrl)
        .replace(/\{\{DOMAIN\}\}/g, domain)
        .replace(/\{\{SITE_NAME\}\}/g, siteNameDetected)
        .replace(/\{\{PAGE_TITLE\}\}/g, pageTitleDetected)
        .replace(/\{\{DESCRIPTION\}\}/g, descriptionDetected)
        .replace(/\{\{THEME_COLOR\}\}/g, themeColorDetected)
        .replace(/\{\{EBOOK_AUTHOR\}\}/g, rawEbookAuthor || 'Não especificado')
        .replace(/\{\{CONTENT\}\}/g, contentSections)
        .replace(/\{\{URL_CONTEXT\}\}/g, urlContextSummary ? `Resumo obtido diretamente da URL:\n${urlContextSummary}` : '')
        .replace(/\{\{IMAGE_CATALOG\}\}/g, imageCatalog || 'Nenhuma imagem extraída diretamente.')
        .replace(/\{\{CUSTOM_TEXTS_HINT\}\}/g, customTextsHint);

      const aiCall = await generateWithFallback(
        ai,
        prompt,
        {
          responseMimeType: 'application/json',
          responseSchema: albumResponseSchema,
          systemInstruction: arch.systemInstruction,
        },
        arch
      );
      usedModel = aiCall.modelUsed;

      const rawJson = (aiCall.response.text || '').trim();
      if (!rawJson) {
        res.status(502).json({ error: 'O modelo não retornou conteúdo para o eBook.' });
        return;
      }

      const parsedAlbum = parseModelJson<{
        siteName: string;
        tagline: string;
        accentColor: string;
        slides: Array<{
          layout: string;
          kicker: string;
          routePath?: string;
          title: string;
          subtitle: string;
          body: string;
          bullets: string[];
          highlights?: Array<{ title: string; description: string }>;
          metrics?: Array<{ value: string; label: string; detail: string }>;
          imageIndex?: number;
          imageCaption?: string;
        }>;
      }>(rawJson);

      const proxiedImages = combinedRawImages
        .slice(0, 20)
        .map((img) => toProxiedImageUrl(img.url))
        .filter((u): u is string => Boolean(u));

      const coverRaw = browserCapture?.screenshots[0]?.url || scrapedHtml?.ogImage || combinedRawImages[0]?.url;
      const coverProxied = toProxiedImageUrl(coverRaw);
      const faviconProxied = toProxiedImageUrl(scrapedHtml?.faviconUrl);
      const accentColor = sanitizeHexColor(parsedAlbum.accentColor || themeColorDetected);

      const validLayouts = new Set(['cover', 'toc', 'directory', 'overview', 'highlights', 'gallery', 'metrics', 'custom', 'cta']);
      const cycleMiddleLayouts = ['directory', 'overview', 'highlights', 'gallery', 'metrics'] as const;
      const usedIndices = new Set<number>();

      const aiSlidesRaw = Array.isArray(parsedAlbum.slides) ? parsedAlbum.slides.slice(0, aiSlideTarget) : [];
      const mappedAiSlides: Array<{
        layout: string;
        kicker: string;
        routePath?: string;
        sourceRouteUrl?: string;
        captureType?: 'home' | 'scroll' | 'aba' | 'diretorio' | 'projeto-interno' | 'custom';
        depth?: number;
        customLink?: string;
        title: string;
        subtitle: string;
        body: string;
        bullets: string[];
        highlights?: Array<{ title: string; description: string }>;
        metrics?: Array<{ value: string; label: string; detail: string }>;
        imageUrl?: string;
        imageCaption?: string;
      }> = aiSlidesRaw.map((slide, idx) => {
        let layout = validLayouts.has(slide.layout) ? slide.layout : cycleMiddleLayouts[idx % cycleMiddleLayouts.length];
        if (idx === 0) layout = 'cover';
        else if (idx === 1 && aiSlidesRaw.length >= 4) layout = 'toc';
        else if (idx === aiSlidesRaw.length - 1) layout = 'cta';
        else if (layout === 'cover' || layout === 'cta' || layout === 'toc') {
          layout = cycleMiddleLayouts[idx % cycleMiddleLayouts.length];
        }

        let chosenIndex: number | null = null;
        if (
          typeof slide.imageIndex === 'number' &&
          slide.imageIndex >= 0 &&
          proxiedImages[slide.imageIndex] &&
          (!usedIndices.has(slide.imageIndex) || usedIndices.size >= proxiedImages.length)
        ) {
          chosenIndex = slide.imageIndex;
        } else if (proxiedImages.length > 0) {
          const nextUnused = proxiedImages.findIndex((_, i) => !usedIndices.has(i));
          chosenIndex = nextUnused >= 0 ? nextUnused : idx % proxiedImages.length;
        }

        if (chosenIndex !== null) {
          usedIndices.add(chosenIndex);
        }
        const assignedImage = chosenIndex !== null ? proxiedImages[chosenIndex] : undefined;
        const sourceImgMeta = chosenIndex !== null ? combinedRawImages[chosenIndex] : undefined;

        return {
          layout,
          kicker: slide.kicker || (layout === 'cover' ? 'Capa do eBook' : layout === 'toc' ? 'Sumário Executivo' : `Capítulo ${idx + 1}`),
          routePath: sourceImgMeta?.routePath || slide.routePath || (layout === 'cover' ? '/' : undefined),
          sourceRouteUrl: sourceImgMeta?.sourceRouteUrl || finalUrl,
          captureType: sourceImgMeta?.captureType || (layout === 'cover' ? 'home' : 'diretorio'),
          depth: sourceImgMeta?.depth ?? (layout === 'cover' ? 0 : 1),
          customLink: layout === 'cta' || layout === 'cover' ? finalUrl : sourceImgMeta?.sourceRouteUrl,
          title: slide.title,
          subtitle: idx === 0 && rawEbookAuthor ? `${slide.subtitle} · ${rawEbookAuthor}` : slide.subtitle,
          body: slide.body,
          bullets: Array.isArray(slide.bullets) ? slide.bullets.slice(0, 4) : [],
          highlights: Array.isArray(slide.highlights) ? slide.highlights.slice(0, 4) : undefined,
          metrics: Array.isArray(slide.metrics) ? slide.metrics.slice(0, 3) : undefined,
          imageUrl: assignedImage,
          imageCaption: slide.imageCaption || sourceImgMeta?.alt || parsedAlbum.siteName,
        };
      });

      // Deterministically inject user's custom presentation texts right before the final CTA slide so 100% of them appear cleanly in the eBook
      const customSlides = customTexts.map((ct, idx) => {
        const nextUnused = proxiedImages.findIndex((_, i) => !usedIndices.has(i));
        const imgIdx = nextUnused >= 0 ? nextUnused : (idx + 1) % Math.max(1, proxiedImages.length);
        if (proxiedImages[imgIdx]) usedIndices.add(imgIdx);
        const bodyLines = ct.body
          .split(/\n+/)
          .map((l) => l.trim())
          .filter(Boolean);
        return {
          layout: 'custom',
          kicker: 'Apresentação Personalizada',
          routePath: ct.link ? ct.link.replace(/^https?:\/\//i, '').slice(0, 48) : 'Texto do Autor',
          sourceRouteUrl: ct.link || finalUrl,
          captureType: 'custom' as const,
          depth: 0,
          customLink: ct.link || finalUrl,
          title: ct.title,
          subtitle: rawEbookAuthor || `Material complementar integrado ao eBook de ${parsedAlbum.siteName || siteNameDetected}`,
          body: ct.body,
          bullets:
            bodyLines.length > 1
              ? bodyLines.slice(0, 4)
              : [
                  ct.link ? `Acesse o link indicado: ${ct.link}` : `Integrado à apresentação oficial de ${domain}`,
                  `Conteúdo incluído diretamente no eBook`,
                ],
          imageUrl: proxiedImages[imgIdx] || coverProxied,
          imageCaption: `Tela do projeto acompanhando "${ct.title}"`,
        };
      });

      const ctaIndex = mappedAiSlides.findIndex((s) => s.layout === 'cta');
      const combinedSlidesBeforeNumbering =
        ctaIndex >= 0
          ? [
              ...mappedAiSlides.slice(0, ctaIndex),
              ...customSlides,
              ...mappedAiSlides.slice(ctaIndex),
            ]
          : [...mappedAiSlides, ...customSlides];

      const finalSlides = combinedSlidesBeforeNumbering.slice(0, 18).map((s, idx) => ({
        ...s,
        id: `slide-${idx + 1}`,
        pageNumber: idx + 1,
      }));

      // Populate live Table of Contents entries on the TOC slide
      const tocSlide = finalSlides.find((s) => s.layout === 'toc');
      if (tocSlide) {
        (tocSlide as Record<string, unknown>).tocEntries = finalSlides
          .filter((s) => s.pageNumber !== tocSlide.pageNumber)
          .slice(0, 16)
          .map((s) => ({
            pageNumber: s.pageNumber,
            label: s.title,
            routePath: s.routePath || s.kicker,
          }));
      }

      const capturedRoutes = Array.from(
        new Set([
          ...(browserCapture?.capturedRoutes || []),
          ...directoryCatalog.map((d) => `${d.menuLabel} (${d.path})`),
        ])
      ).slice(0, 18);

      const logEntry = recordServerLog({
        endpoint: meta.endpoint,
        method: 'POST',
        source: meta.source,
        keyName: meta.keyName,
        keyPrefix: meta.keyPrefix,
        targetUrl: finalUrl.slice(0, 480),
        style,
        modelUsed: usedModel,
        status: 'success',
        httpStatus: 200,
        durationMs: Date.now() - startedAt,
        clientOrigin,
        errorMessage: '',
      });

      res.json({
        id: `album-${Date.now()}`,
        siteName: parsedAlbum.siteName || siteNameDetected,
        domain,
        sourceUrl: finalUrl,
        tagline: parsedAlbum.tagline || descriptionDetected || `eBook de apresentação de ${domain}`,
        style,
        accentColor,
        ...(rawEbookAuthor ? { ebookAuthor: rawEbookAuthor } : {}),
        capturedRoutes,
        screenshotsCaptured: browserCapture?.screenshots.length || 0,
        deepPagesCaptured: browserCapture?.deepPagesCaptured || 0,
        captureDepth,
        customTextsCount: customTexts.length,
        coverImage: coverProxied,
        faviconUrl: faviconProxied,
        extractedImages: proxiedImages,
        createdAt: new Date().toISOString(),
        slides: finalSlides,
        apiMeta: {
          modelUsed: usedModel,
          durationMs: logEntry.durationMs,
          endpoint: meta.endpoint,
          logId: logEntry.id,
          screenshotsCaptured: browserCapture?.screenshots.length || 0,
          deepPagesCaptured: browserCapture?.deepPagesCaptured || 0,
          directoriesExplored: directoryCatalog.length,
          captureDepth,
        },
      });
    } catch (err) {
      console.error('Error generating album:', err);
      const message = err instanceof Error ? err.message : 'Erro interno ao gerar o álbum.';
      let status = 500;
      let userError = 'Não foi possível gerar o álbum para este link agora. Tente novamente em instantes.';

      if (message.includes('API_KEY_INVALID') || message.includes('PERMISSION_DENIED')) {
        status = 403;
        userError = 'Chave da API Gemini inválida ou sem permissão. Verifique em Settings > Secrets ou nas variáveis do servidor.';
      } else if (message.includes('RESOURCE_EXHAUSTED') || message.includes('429')) {
        status = 429;
        userError = 'Limite de requisições atingido no momento. Aguarde alguns segundos e tente novamente.';
      } else if (message.includes('503') || message.includes('UNAVAILABLE') || message.includes('high demand')) {
        status = 503;
        userError = 'Os servidores de IA estão com alta demanda temporária agora. Aguarde alguns segundos e tente novamente.';
      }

      recordServerLog({
        endpoint: meta.endpoint,
        method: 'POST',
        source: meta.source,
        keyName: meta.keyName,
        keyPrefix: meta.keyPrefix,
        targetUrl: validUrl.toString().slice(0, 480),
        style,
        modelUsed: usedModel,
        status: 'error',
        httpStatus: status,
        durationMs: Date.now() - startedAt,
        clientOrigin,
        errorMessage: userError.slice(0, 280),
      });

      res.status(status).json({ error: userError });
    }
  }

  // Internal platform endpoint
  app.post('/api/generate-album', async (req, res) => {
    await handleGenerateAlbum(req, res, {
      source: 'plataforma-interna',
      endpoint: '/api/generate-album',
      keyName: 'Plataforma Fólio',
      keyPrefix: 'interno',
    });
  });

  // Public & External API endpoint powered by the database-backed Gemini architecture
  app.post('/api/v1/generate-album', async (req, res) => {
    const token = extractBearerOrApiKey(req);
    const authCheck = validatePublicApiKey(token);
    const clientOrigin = String(req.header('origin') || req.header('referer') || req.ip || 'direto').slice(0, 180);

    if (!authCheck.valid) {
      recordServerLog({
        endpoint: '/api/v1/generate-album',
        method: 'POST',
        source: 'api-externa',
        keyName: authCheck.keyName,
        keyPrefix: authCheck.keyPrefix,
        targetUrl: String(req.body?.url || '').slice(0, 480),
        style: String(req.body?.style || runtimeArchitecture.defaultStyle),
        modelUsed: runtimeArchitecture.primaryModel,
        status: 'unauthorized',
        httpStatus: 401,
        durationMs: 0,
        clientOrigin,
        errorMessage: 'Chave da API Fólio ausente, inválida ou desativada.',
      });
      res.status(401).json({
        error: 'Não autorizado. Envie sua chave válida no header "x-api-key" ou "Authorization: Bearer <CHAVE>".',
      });
      return;
    }

    if (authCheck.scope === 'read-only') {
      res.status(403).json({
        error: 'Esta chave possui permissão somente leitura (read-only) e não pode gerar álbuns.',
      });
      return;
    }

    await handleGenerateAlbum(req, res, {
      source: 'api-externa',
      endpoint: '/api/v1/generate-album',
      keyName: authCheck.keyName,
      keyPrefix: authCheck.keyPrefix,
    });
  });

  app.get('/api/v1/architecture', (req, res) => {
    const token = extractBearerOrApiKey(req);
    const authCheck = validatePublicApiKey(token);
    const clientOrigin = String(req.header('origin') || req.header('referer') || req.ip || 'direto').slice(0, 180);

    if (!authCheck.valid) {
      recordServerLog({
        endpoint: '/api/v1/architecture',
        method: 'GET',
        source: 'api-externa',
        keyName: authCheck.keyName,
        keyPrefix: authCheck.keyPrefix,
        targetUrl: '-',
        style: '-',
        modelUsed: runtimeArchitecture.primaryModel,
        status: 'unauthorized',
        httpStatus: 401,
        durationMs: 0,
        clientOrigin,
        errorMessage: 'Chave da API inválida.',
      });
      res.status(401).json({ error: 'Chave da API inválida ou ausente.' });
      return;
    }

    recordServerLog({
      endpoint: '/api/v1/architecture',
      method: 'GET',
      source: 'api-externa',
      keyName: authCheck.keyName,
      keyPrefix: authCheck.keyPrefix,
      targetUrl: '-',
      style: runtimeArchitecture.defaultStyle,
      modelUsed: runtimeArchitecture.primaryModel,
      status: 'success',
      httpStatus: 200,
      durationMs: 1,
      clientOrigin,
      errorMessage: '',
    });

    res.json({
      architecture: runtimeArchitecture,
      responseSchema: albumResponseSchema,
    });
  });

  // Admin management routes (verified via Firebase ID token)
  app.get('/api/admin/default-architecture', async (req, res) => {
    const admin = await verifyFirebaseAdmin(req);
    if (!admin) {
      res.status(401).json({ error: 'Acesso restrito ao administrador autenticado.' });
      return;
    }
    res.json({ architecture: DEFAULT_GEMINI_ARCHITECTURE });
  });

  app.post('/api/admin/sync-runtime', async (req, res) => {
    const admin = await verifyFirebaseAdmin(req);
    if (!admin) {
      res.status(401).json({ error: 'Acesso restrito ao administrador autenticado.' });
      return;
    }

    const bodyArch = req.body?.architecture;
    if (bodyArch && typeof bodyArch === 'object') {
      runtimeArchitecture = {
        primaryModel: String(bodyArch.primaryModel || DEFAULT_GEMINI_ARCHITECTURE.primaryModel),
        fallbackModel: String(bodyArch.fallbackModel || DEFAULT_GEMINI_ARCHITECTURE.fallbackModel),
        systemInstruction: String(bodyArch.systemInstruction || DEFAULT_GEMINI_ARCHITECTURE.systemInstruction),
        promptTemplate: String(bodyArch.promptTemplate || DEFAULT_GEMINI_ARCHITECTURE.promptTemplate),
        slideLayouts: Array.isArray(bodyArch.slideLayouts)
          ? bodyArch.slideLayouts.slice(0, 12).map(String)
          : DEFAULT_GEMINI_ARCHITECTURE.slideLayouts,
        defaultStyle: ['editorial', 'executivo', 'visual'].includes(bodyArch.defaultStyle)
          ? bodyArch.defaultStyle
          : 'editorial',
        slideCount: Math.min(16, Math.max(1, Number(bodyArch.slideCount) || 10)),
        enableUrlContextFallback: Boolean(bodyArch.enableUrlContextFallback ?? true),
        enableRetryFallback: Boolean(bodyArch.enableRetryFallback ?? true),
        apiEndpointPath: String(bodyArch.apiEndpointPath || '/api/v1/generate-album'),
      };
    }

    const keys = req.body?.apiKeys;
    if (Array.isArray(keys)) {
      runtimeApiKeys.clear();
      for (const k of keys) {
        if (k && typeof k.id === 'string' && typeof k.keyHash === 'string') {
          runtimeApiKeys.set(k.id, {
            id: k.id,
            name: String(k.name || 'Chave API'),
            keyPrefix: String(k.keyPrefix || ''),
            keyHash: k.keyHash,
            active: Boolean(k.active),
            scope: k.scope === 'read-only' ? 'read-only' : 'full',
          });
        }
      }
    }

    res.json({ ok: true, syncedArchitecture: runtimeArchitecture.primaryModel, keyCount: runtimeApiKeys.size });
  });

  app.post('/api/admin/keys', async (req, res) => {
    const admin = await verifyFirebaseAdmin(req);
    if (!admin) {
      res.status(401).json({ error: 'Acesso restrito ao administrador autenticado.' });
      return;
    }

    const name = String(req.body?.name || 'Integração Externa').trim().slice(0, 80);
    const scope = req.body?.scope === 'read-only' ? 'read-only' : 'full';
    const keyId = `key_${crypto.randomBytes(6).toString('hex')}`;
    const sig = signApiKeyId(keyId);
    const fullKey = `flio_live_${keyId}_${sig}`;
    const keyHash = sha256Hex(fullKey);
    const keyPrefix = `${fullKey.slice(0, 18)}...`;

    runtimeApiKeys.set(keyId, {
      id: keyId,
      name,
      keyPrefix,
      keyHash,
      active: true,
      scope,
    });

    res.json({
      id: keyId,
      name,
      fullKey,
      keyPrefix,
      keyHash,
      scope,
      active: true,
    });
  });

  app.get('/api/admin/pending-logs', async (req, res) => {
    const admin = await verifyFirebaseAdmin(req);
    if (!admin) {
      res.status(401).json({ error: 'Acesso restrito ao administrador autenticado.' });
      return;
    }

    const batch = pendingLogs.splice(0, pendingLogs.length);
    res.json({
      pendingLogs: batch,
      liveLogs: liveLogsHistory.slice(0, 40),
      envConfigured: {
        hasGeminiKey: Boolean(getGeminiApiKey()),
        hasFolioMasterKey: Boolean(process.env.FOLIO_API_KEY),
        hasFolioSigningSecret: Boolean(process.env.FOLIO_API_SECRET),
      },
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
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
