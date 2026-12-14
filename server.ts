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

const DEFAULT_PROMPT_TEMPLATE = `Você é um diretor de criação editorial especializado em criar álbuns de apresentação de alto nível a partir de websites e projetos reais.
Crie um álbum de apresentação completo em PORTUGUÊS (Brasil) para o site/projeto abaixo.

Objetivo principal:
Cada uma das {{SLIDE_COUNT}} páginas do álbum deve unir UMA FOTO / CAPTURA REAL DE TELA DO PROJETO com uma escrita clara e envolvente que:
1) Descreva o que aquela foto/tela do projeto mostra (usando o contexto visível e a legenda da captura); e
2) Destaque o que a plataforma/projeto tem de melhor (seus principais diferenciais, recursos, experiência visual e benefícios para o usuário).

{{STYLE_GUIDE}}

URL do site: {{SITE_URL}}
Domínio: {{DOMAIN}}
Nome detectado: {{SITE_NAME}}
Título da página: {{PAGE_TITLE}}
Descrição meta: {{DESCRIPTION}}
Cor tema detectada: {{THEME_COLOR}}

{{CONTENT}}

{{URL_CONTEXT}}

Catálogo de fotos e capturas reais tiradas do projeto (use capturas diferentes em cada página sempre que houver):
{{IMAGE_CATALOG}}

Regras obrigatórias:
1. Gere EXATAMENTE {{SLIDE_COUNT}} páginas no array "slides", seguindo rigorosamente esta ordem de layouts:
   - Página 1: layout "cover" (Capa do álbum — captura principal do topo do projeto + visão geral do que a plataforma faz de melhor)
   - Página 2: layout "overview" (Foto da seção seguinte + descrição detalhada da proposta e da experiência oferecida)
   - Página 3: layout "highlights" (Foto de seção/recurso + descrição da tela + "highlights" com 3 grandes diferenciais do que a plataforma tem de melhor)
   - Página 4: layout "gallery" (Foto em destaque do projeto + legenda detalhada + análise do produto/serviço exibido)
   - Página 5: layout "metrics" (Foto de tela/seção + descrição da imagem + "metrics" com 3 fatos, números ou especificações reais visíveis no projeto)
   - Página 6: layout "cta" (Foto final do projeto + síntese do que a plataforma tem de melhor e convite para acessar o link)
2. Em TODAS as páginas, escolha o "imageIndex" correspondente do catálogo (evite repetir a mesma foto quando houver várias capturas diferentes) e preencha "imageCaption" descrevendo diretamente o que aparece nessa foto do projeto.
3. No campo "body" e "subtitle" de cada página, conecte a captura exibida ao que o projeto/plataforma oferece de melhor, sem inventar dados falsos.
4. Nunca use emojis, prefixos técnicos (como "// 01") ou texto todo em maiúsculas nos títulos.`;

const DEFAULT_GEMINI_ARCHITECTURE: RuntimeGeminiArchitecture = {
  primaryModel: 'gemini-4-hydrogen',
  fallbackModel: 'gemini-3.5-flash-lite',
  systemInstruction:
    'Você cria álbuns de apresentação editoriais em português do Brasil em formato JSON estruturado, descrevendo cada foto do site e destacando o que a plataforma tem de melhor.',
  promptTemplate: DEFAULT_PROMPT_TEMPLATE,
  slideLayouts: [
    'cover: Capa + foto principal e proposta de valor',
    'overview: Visão geral + descrição da foto e experiência',
    'highlights: 3 diferenciais que a plataforma tem de melhor + foto',
    'gallery: Vitrine visual + análise da imagem',
    'metrics: 3 especificações ou dados reais + foto',
    'cta: Encerramento + foto e link oficial',
  ],
  defaultStyle: 'editorial',
  slideCount: 6,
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
    msg.includes('429')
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
  const plan: Array<{ model: string; retries: number }> = arch.enableRetryFallback
    ? [
        { model: arch.primaryModel || 'gemini-4-hydrogen', retries: 1 },
        { model: arch.fallbackModel || 'gemini-3.5-flash-lite', retries: 2 },
      ]
    : [{ model: arch.primaryModel || 'gemini-4-hydrogen', retries: 1 }];
  let lastError: unknown;

  for (const step of plan) {
    for (let attempt = 0; attempt < step.retries; attempt++) {
      try {
        const response = await ai.models.generateContent({
          model: step.model,
          contents,
          config,
        });
        return { response, modelUsed: step.model };
      } catch (err) {
        lastError = err;
        if (!isTransientAiError(err)) {
          throw err;
        }
        await sleep(350 * (attempt + 1));
      }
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
  if (buffer.byteLength <= 220 * 1024) {
    return `data:image/jpeg;base64,${buffer.toString('base64')}`;
  }
  const id = `cap_${crypto.randomBytes(8).toString('hex')}`;
  screenshotStore.set(id, { buffer, createdAt: Date.now() });
  if (screenshotStore.size > 150) {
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
  rawTextLength: number;
}

async function captureProjectWithBrowser(
  targetUrl: URL,
  desiredCount = 6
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
      rawTextLength: 0,
      captureError: 'Chromium executable not found',
    };
  }

  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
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
      viewport: { width: 1280, height: 720 },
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
    await page
      .evaluate(async () => {
        if (document.fonts && document.fonts.ready) {
          await Promise.race([
            document.fonts.ready,
            new Promise((r) => setTimeout(r, 1200)),
          ]);
        }
      })
      .catch(() => {});
    await sleep(550);

    const currentUrl = page.url();
    await validatePublicUrl(currentUrl);

    // Hide intrusive cookie consent overlays if present without hiding real UI
    await page
      .evaluate(() => {
        const selectors = [
          '#onetrust-banner-sdk',
          '#CybotCookiebotDialog',
          '[id*="cookie-banner"]',
          '[class*="cookie-banner"]',
          '[aria-label*="cookie" i]',
        ];
        for (const sel of selectors) {
          document.querySelectorAll(sel).forEach((el) => {
            (el as HTMLElement).style.setProperty('display', 'none', 'important');
          });
        }
      })
      .catch(() => {});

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
        if (t.length >= 24 && t.length <= 450) paragraphSet.add(t);
      });

      const listSet = new Set<string>();
      document.querySelectorAll('main li, section li, ul li').forEach((el) => {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (t.length >= 12 && t.length <= 200) listSet.add(t);
      });

      const origin = window.location.origin;
      const navSet = new Set<string>();
      document.querySelectorAll('header a[href], nav a[href], main a[href]').forEach((el) => {
        const href = el.getAttribute('href') || '';
        if (!href || href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) return;
        try {
          const u = new URL(href, origin);
          if (
            u.origin === origin &&
            u.pathname !== window.location.pathname &&
            !/login|signin|signup|auth|logout|privacy|terms|cookies/i.test(u.pathname)
          ) {
            navSet.add(u.toString());
          }
        } catch {
          // Ignore malformed href
        }
      });

      // Detect if an inner container scrolls (common in SaaS/React dashboard shells)
      let innerScrollHeight = 0;
      const allContainers = document.querySelectorAll('main, [role="main"], div');
      for (const el of Array.from(allContainers)) {
        const style = window.getComputedStyle(el);
        if (
          (style.overflowY === 'auto' || style.overflowY === 'scroll') &&
          el.scrollHeight > el.clientHeight + 220 &&
          el.clientHeight >= 300
        ) {
          if (el.scrollHeight > innerScrollHeight) {
            innerScrollHeight = el.scrollHeight;
          }
        }
      }

      return {
        title,
        siteName,
        description,
        themeColor,
        headings: Array.from(headingSet).slice(0, 20),
        paragraphs: Array.from(paragraphSet).slice(0, 20),
        listItems: Array.from(listSet).slice(0, 20),
        scrollHeight: Math.max(
          document.documentElement.scrollHeight || document.body.scrollHeight || 720,
          innerScrollHeight
        ),
        useInnerScroll: (document.documentElement.scrollHeight - window.innerHeight < 220) && innerScrollHeight > 0,
        navLinks: Array.from(navSet).slice(0, 5),
      };
    });

    if (/just a moment|attention required|access denied|checking your browser/i.test(domMeta.title)) {
      throw new Error('Blocked by bot challenge');
    }

    const screenshots: ExtractedImageMeta[] = [];
    const seenHashes = new Set<string>();
    const targetCount = Math.min(8, Math.max(2, desiredCount));

    const maxScroll = Math.max(0, domMeta.scrollHeight - 720);
    const scrollStops =
      maxScroll < 220
        ? [0]
        : Array.from({ length: targetCount }, (_, idx) =>
            Math.round((maxScroll * idx) / Math.max(1, targetCount - 1))
          );

    const uniqueStops = Array.from(new Set(scrollStops));

    for (let i = 0; i < uniqueStops.length && screenshots.length < targetCount; i++) {
      const y = uniqueStops[i];
      await page.evaluate(
        ({ scrollY, innerMode }) => {
          if (innerMode) {
            const all = document.querySelectorAll('main, [role="main"], div');
            let target: Element | null = null;
            let bestH = 0;
            for (const el of Array.from(all)) {
              const st = window.getComputedStyle(el);
              if (
                (st.overflowY === 'auto' || st.overflowY === 'scroll') &&
                el.scrollHeight > el.clientHeight + 220 &&
                el.clientHeight >= 300 &&
                el.scrollHeight > bestH
              ) {
                bestH = el.scrollHeight;
                target = el;
              }
            }
            if (target) {
              target.scrollTop = scrollY;
              return;
            }
          }
          window.scrollTo({ top: scrollY, behavior: 'instant' as ScrollBehavior });
        },
        { scrollY: y, innerMode: domMeta.useInnerScroll }
      );
      await sleep(320);

      const viewportInfo = await page.evaluate(() => {
        const visibleHeadings: string[] = [];
        document.querySelectorAll('h1, h2, h3').forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.bottom > 40 && rect.top < 660 && rect.height > 0) {
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t.length >= 3) visibleHeadings.push(t);
          }
        });
        const visibleTexts: string[] = [];
        document.querySelectorAll('p, li').forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.bottom > 40 && rect.top < 680 && rect.height > 0) {
            const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
            if (t.length >= 18) visibleTexts.push(t);
          }
        });
        return {
          heading: visibleHeadings[0] || '',
          snippet: visibleTexts.slice(0, 2).join(' — ').slice(0, 240),
        };
      });

      const buffer = await page.screenshot({
        type: 'jpeg',
        quality: 74,
        animations: 'disabled',
        timeout: 6000,
      });
      const hash = sha256Hex(buffer.toString('base64'));
      if (seenHashes.has(hash)) continue;
      seenHashes.add(hash);

      const shotUrl = saveScreenshotBuffer(buffer);
      const sectionName =
        i === 0
          ? 'Topo / Tela inicial do projeto'
          : i === uniqueStops.length - 1
            ? 'Rodapé / Chamada final do projeto'
            : `Seção ${i + 1} do projeto`;

      screenshots.push({
        url: shotUrl,
        alt: viewportInfo.heading
          ? `Captura real do projeto (${sectionName}): ${viewportInfo.heading}`
          : `Captura real do projeto — ${sectionName}`,
        context:
          [viewportInfo.heading, viewportInfo.snippet].filter(Boolean).join(' · ') ||
          `${sectionName} de ${domMeta.siteName}`,
      });
    }

    // If main page had few scroll stops, capture internal pages or clickable tabs of the project
    if (screenshots.length < targetCount && domMeta.navLinks.length > 0) {
      for (const subUrl of domMeta.navLinks) {
        if (screenshots.length >= targetCount) break;
        try {
          await validatePublicUrl(subUrl);
          await page.goto(subUrl, { waitUntil: 'domcontentloaded', timeout: 7500 });
          await page.waitForLoadState('networkidle', { timeout: 1500 }).catch(() => {});
          await sleep(350);

          const subInfo = await page.evaluate(() => {
            const heading =
              (document.querySelector('h1, h2')?.textContent || '').replace(/\s+/g, ' ').trim() ||
              (document.title || '').replace(/\s+/g, ' ').trim();
            const snippet = (document.querySelector('main p, section p, p')?.textContent || '')
              .replace(/\s+/g, ' ')
              .trim()
              .slice(0, 220);
            return { heading, snippet, path: window.location.pathname };
          });

          const buffer = await page.screenshot({
            type: 'jpeg',
            quality: 74,
            animations: 'disabled',
            timeout: 6000,
          });
          const hash = sha256Hex(buffer.toString('base64'));
          if (seenHashes.has(hash)) continue;
          seenHashes.add(hash);

          const shotUrl = saveScreenshotBuffer(buffer);
          screenshots.push({
            url: shotUrl,
            alt: `Captura real da página ${subInfo.path}: ${subInfo.heading}`,
            context: [subInfo.heading, subInfo.snippet].filter(Boolean).join(' · '),
          });
        } catch {
          // Skip failing subpage
        }
      }
    }

    // Interactive tab fallback if a single-screen SPA still has < targetCount screenshots
    if (screenshots.length < targetCount) {
      try {
        await page.goto(currentUrl, { waitUntil: 'domcontentloaded', timeout: 8000 });
        await sleep(350);
        const tabLocators = page.locator('[role="tab"], nav button, aside button');
        const tabCount = Math.min(6, await tabLocators.count());
        for (let t = 0; t < tabCount && screenshots.length < targetCount; t++) {
          const btn = tabLocators.nth(t);
          if (!(await btn.isVisible().catch(() => false))) continue;
          const label = ((await btn.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
          if (!label || label.length > 40) continue;
          await btn.click({ timeout: 2000 }).catch(() => {});
          await sleep(350);
          const buffer = await page.screenshot({
            type: 'jpeg',
            quality: 74,
            animations: 'disabled',
            timeout: 6000,
          });
          const hash = sha256Hex(buffer.toString('base64'));
          if (seenHashes.has(hash)) continue;
          seenHashes.add(hash);
          screenshots.push({
            url: saveScreenshotBuffer(buffer),
            alt: `Captura real da aba/visão "${label}" do projeto`,
            context: `Tela "${label}" de ${domMeta.siteName}`,
          });
        }
      } catch {
        // Ignore interactive tab errors
      }
    }

    const rawTextLength =
      domMeta.title.length +
      domMeta.description.length +
      domMeta.headings.join(' ').length +
      domMeta.paragraphs.join(' ').length;

    return {
      screenshots,
      finalUrl: currentUrl,
      title: domMeta.title,
      siteName: domMeta.siteName,
      description: domMeta.description,
      themeColor: /^#[0-9a-fA-F]{6}$/.test(domMeta.themeColor) ? domMeta.themeColor : '#2563EB',
      headings: domMeta.headings,
      paragraphs: domMeta.paragraphs,
      listItems: domMeta.listItems,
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
      rawTextLength: 0,
      captureError: msg.slice(0, 220),
    };
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }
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

    let usedModel = arch.primaryModel;

    try {
      const [scrapedHtml, browserCapture] = await Promise.all([
        scrapeWebsite(validUrl),
        captureProjectWithBrowser(validUrl, arch.slideCount || 6),
      ]);

      const finalUrl = browserCapture?.finalUrl || scrapedHtml?.finalUrl || validUrl.toString();
      const domain = scrapedHtml?.domain || validUrl.hostname.replace(/^www\./, '');
      const styleGuide = getStyleInstruction(style);

      const mergedHeadings = Array.from(
        new Set([...(browserCapture?.headings || []), ...(scrapedHtml?.headings || [])])
      ).slice(0, 26);
      const mergedParagraphs = Array.from(
        new Set([...(browserCapture?.paragraphs || []), ...(scrapedHtml?.paragraphs || [])])
      ).slice(0, 26);
      const mergedListItems = Array.from(
        new Set([...(browserCapture?.listItems || []), ...(scrapedHtml?.listItems || [])])
      ).slice(0, 24);
      const mergedTextLen = Math.max(
        scrapedHtml?.rawTextLength || 0,
        browserCapture?.rawTextLength || 0
      );

      let urlContextSummary = '';
      if (arch.enableUrlContextFallback && mergedTextLen < 180) {
        try {
          const contextResp = await generateWithFallback(
            ai,
            `Acesse e analise o site ${validUrl.toString()}. Extraia informações reais e detalhadas sobre: nome da marca/projeto, proposta principal, produtos/serviços oferecidos, diferenciais, público-alvo, dados ou especificações visíveis e chamada para ação. Responda em português de forma factual e estruturada.`,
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

      // Prioritize real captured screenshots of the project, then append extracted site images (or external screenshot fallback if Chromium unavailable)
      const combinedRawImages: ExtractedImageMeta[] = [
        ...(browserCapture?.screenshots || []),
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
              });
            }
          }
        } catch {
          // Fall back to proxied URL if direct download failed
        }
        if (combinedRawImages.length === 0) {
          combinedRawImages.push({
            url: `https://image.thum.io/get/width/1280/crop/720/noanimate/${finalUrl}`,
            alt: `Captura externa do projeto ${domain}`,
            context: `Visualização da página inicial de ${domain}`,
          });
        }
      }

      const imageCatalog = combinedRawImages
        .slice(0, 14)
        .map(
          (img, idx) =>
            `[${idx}] Origem: ${img.url.startsWith('data:') || img.url.startsWith('/api/screenshot/') ? 'Captura real tirada da tela do projeto' : 'Imagem extraída da página'} | Descrição: ${img.alt} | Contexto visível: ${img.context}`
        )
        .join('\n');

      const contentSections = [
        mergedHeadings.length > 0
          ? `Títulos e seções encontradas no projeto:\n- ${mergedHeadings.join('\n- ')}`
          : '',
        mergedParagraphs.length > 0
          ? `Trechos de conteúdo extraídos do projeto:\n- ${mergedParagraphs.join('\n- ')}`
          : '',
        mergedListItems.length > 0
          ? `Itens e recursos listados no projeto:\n- ${mergedListItems.join('\n- ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      const siteNameDetected = browserCapture?.siteName || scrapedHtml?.siteName || domain;
      const pageTitleDetected = browserCapture?.title || scrapedHtml?.title || domain;
      const descriptionDetected = browserCapture?.description || scrapedHtml?.description || 'Não informada';
      const themeColorDetected = browserCapture?.themeColor || scrapedHtml?.themeColor || '#2563EB';

      const template = arch.promptTemplate || DEFAULT_PROMPT_TEMPLATE;
      const prompt = template
        .replace(/\{\{SLIDE_COUNT\}\}/g, String(arch.slideCount || 6))
        .replace(/\{\{STYLE_GUIDE\}\}/g, styleGuide)
        .replace(/\{\{SITE_URL\}\}/g, finalUrl)
        .replace(/\{\{DOMAIN\}\}/g, domain)
        .replace(/\{\{SITE_NAME\}\}/g, siteNameDetected)
        .replace(/\{\{PAGE_TITLE\}\}/g, pageTitleDetected)
        .replace(/\{\{DESCRIPTION\}\}/g, descriptionDetected)
        .replace(/\{\{THEME_COLOR\}\}/g, themeColorDetected)
        .replace(/\{\{CONTENT\}\}/g, contentSections)
        .replace(/\{\{URL_CONTEXT\}\}/g, urlContextSummary ? `Resumo obtido diretamente da URL:\n${urlContextSummary}` : '')
        .replace(/\{\{IMAGE_CATALOG\}\}/g, imageCatalog || 'Nenhuma imagem extraída diretamente.');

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
        res.status(502).json({ error: 'O modelo não retornou conteúdo para o álbum.' });
        return;
      }

      const parsedAlbum = parseModelJson<{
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
      }>(rawJson);

      const proxiedImages = combinedRawImages
        .slice(0, 14)
        .map((img) => toProxiedImageUrl(img.url))
        .filter((u): u is string => Boolean(u));

      const coverRaw = browserCapture?.screenshots[0]?.url || scrapedHtml?.ogImage || combinedRawImages[0]?.url;
      const coverProxied = toProxiedImageUrl(coverRaw);
      const faviconProxied = toProxiedImageUrl(scrapedHtml?.faviconUrl);
      const accentColor = sanitizeHexColor(parsedAlbum.accentColor || themeColorDetected);

      const expectedLayouts = ['cover', 'overview', 'highlights', 'gallery', 'metrics', 'cta'] as const;
      const usedIndices = new Set<number>();
      const capturedCount = browserCapture?.screenshots.length || 0;

      const slides = parsedAlbum.slides.slice(0, arch.slideCount || 6).map((slide, idx) => {
        const layout = expectedLayouts[idx % expectedLayouts.length] || 'overview';
        let chosenIndex: number | null = null;

        if (
          typeof slide.imageIndex === 'number' &&
          slide.imageIndex >= 0 &&
          proxiedImages[slide.imageIndex] &&
          (!usedIndices.has(slide.imageIndex) || usedIndices.size >= capturedCount)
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
        tagline: parsedAlbum.tagline || descriptionDetected || `Apresentação de ${domain}`,
        style,
        accentColor,
        coverImage: coverProxied,
        faviconUrl: faviconProxied,
        extractedImages: proxiedImages,
        createdAt: new Date().toISOString(),
        slides,
        apiMeta: {
          modelUsed: usedModel,
          durationMs: logEntry.durationMs,
          endpoint: meta.endpoint,
          logId: logEntry.id,
          screenshotsCaptured: browserCapture?.screenshots.length || 0,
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
          ? bodyArch.slideLayouts.slice(0, 6).map(String)
          : DEFAULT_GEMINI_ARCHITECTURE.slideLayouts,
        defaultStyle: ['editorial', 'executivo', 'visual'].includes(bodyArch.defaultStyle)
          ? bodyArch.defaultStyle
          : 'editorial',
        slideCount: Math.min(8, Math.max(1, Number(bodyArch.slideCount) || 6)),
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
