import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Activity,
  Check,
  Copy,
  Database,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Terminal,
  Trash2,
} from 'lucide-react';
import { db, logOut, signInWithGoogle } from '../firebase';
import type {
  ApiConnectionLog,
  ApiKeyRecord,
  GeminiArchitectureConfig,
} from '../types/admin';
import type { AlbumStyle } from '../types/album';
import { handleFirestoreError, OperationType } from '../utils/firestoreErrors';

const ADMIN_EMAIL = 'hismiler35@gmail.com';
const ARCH_DOC_ID = 'active';

type AdminTab = 'architecture' | 'keys' | 'connections' | 'install';
type LogFilter = 'all' | 'api-externa' | 'plataforma-interna' | 'errors';

interface AdminPanelProps {
  user: User | null;
  authReady: boolean;
  refreshSignal?: number;
}

interface EnvStatus {
  hasGeminiKey: boolean;
  hasFolioMasterKey: boolean;
  hasFolioSigningSecret: boolean;
}

function generateLocalSecretHex(): string {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function formatLogTime(log: ApiConnectionLog): string {
  if (log.timestampIso) {
    return new Date(log.timestampIso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  const ts = log.createdAt as { toDate?: () => Date } | undefined;
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
  return 'Agora';
}

export default function AdminPanel({ user, authReady, refreshSignal = 0 }: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('architecture');
  const [isLoadingData, setIsLoadingData] = useState(false);
  const [isSyncingRuntime, setIsSyncingRuntime] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  const [architecture, setArchitecture] = useState<GeminiArchitectureConfig | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>([]);
  const [logs, setLogs] = useState<ApiConnectionLog[]>([]);
  const [envStatus, setEnvStatus] = useState<EnvStatus>({
    hasGeminiKey: false,
    hasFolioMasterKey: false,
    hasFolioSigningSecret: false,
  });

  // Key creation state
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyScope, setNewKeyScope] = useState<'full' | 'read-only'>('full');
  const [isCreatingKey, setIsCreatingKey] = useState(false);
  const [revealedKey, setRevealedKey] = useState<string | null>(null);

  // Connection tester & filter state
  const [logFilter, setLogFilter] = useState<LogFilter>('all');
  const [testApiKeyInput, setTestApiKeyInput] = useState('');
  const [testTargetUrl, setTestTargetUrl] = useState('https://stripe.com');
  const [isTestingApi, setIsTestingApi] = useState(false);
  const [testApiResult, setTestApiResult] = useState<string | null>(null);

  // Clipboard & secret generator helpers
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatedSecretPreview, setGeneratedSecretPreview] = useState<string>(() =>
    typeof window !== 'undefined' ? generateLocalSecretHex() : ''
  );

  const isVerifiedAdmin =
    Boolean(user) &&
    Boolean(user?.emailVerified) &&
    user?.email?.toLowerCase() === ADMIN_EMAIL.toLowerCase();

  const originUrl =
    typeof window !== 'undefined' ? window.location.origin : 'https://seu-app.onrender.com';

  const copyValue = async (id: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setErrorBanner('Não foi possível copiar automaticamente. Selecione e copie manualmente.');
    }
  };

  const syncWithServerRuntime = useCallback(
    async (
      currentUser: User,
      arch: GeminiArchitectureConfig | null,
      keys: ApiKeyRecord[]
    ) => {
      setIsSyncingRuntime(true);
      try {
        const token = await currentUser.getIdToken();
        const resp = await fetch('/api/admin/sync-runtime', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            architecture: arch,
            apiKeys: keys.map((k) => ({
              id: k.id,
              name: k.name,
              keyPrefix: k.keyPrefix,
              keyHash: k.keyHash,
              active: k.active,
              scope: k.scope,
            })),
          }),
        });
        if (!resp.ok) {
          const data = await resp.json().catch(() => ({}));
          throw new Error(data.error || 'Falha ao sincronizar arquitetura com o servidor.');
        }
      } finally {
        setIsSyncingRuntime(false);
      }
    },
    []
  );

  const flushPendingLogsToFirestore = useCallback(
    async (currentUser: User): Promise<ApiConnectionLog[]> => {
      const token = await currentUser.getIdToken();
      const resp = await fetch('/api/admin/pending-logs', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!resp.ok) {
        return [];
      }
      const data = (await resp.json()) as {
        pendingLogs?: ApiConnectionLog[];
        liveLogs?: ApiConnectionLog[];
        envConfigured?: EnvStatus;
      };
      if (data.envConfigured) {
        setEnvStatus(data.envConfigured);
      }

      const pending = Array.isArray(data.pendingLogs) ? data.pendingLogs : [];
      for (const item of pending) {
        const logId = item.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
        const logPath = `api_logs/${logId}`;
        try {
          await setDoc(doc(db, 'api_logs', logId), {
            id: logId,
            endpoint: String(item.endpoint || '/api/v1/generate-album').slice(0, 120),
            method: item.method === 'GET' ? 'GET' : 'POST',
            source:
              item.source === 'plataforma-interna' ? 'plataforma-interna' : 'api-externa',
            keyName: String(item.keyName || '').slice(0, 80),
            keyPrefix: String(item.keyPrefix || '').slice(0, 40),
            targetUrl: String(item.targetUrl || '').slice(0, 500),
            style: String(item.style || 'editorial').slice(0, 40),
            modelUsed: String(item.modelUsed || '').slice(0, 80),
            status:
              item.status === 'success' || item.status === 'unauthorized'
                ? item.status
                : 'error',
            httpStatus: Number(item.httpStatus) || 200,
            durationMs: Math.max(0, Math.round(Number(item.durationMs) || 0)),
            clientOrigin: String(item.clientOrigin || '').slice(0, 200),
            errorMessage: String(item.errorMessage || '').slice(0, 300),
            ownerId: currentUser.uid,
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, logPath);
        }
      }

      return Array.isArray(data.liveLogs) ? data.liveLogs : [];
    },
    []
  );

  const loadAdminWorkspace = useCallback(async () => {
    if (!user || !isVerifiedAdmin) return;
    setIsLoadingData(true);
    setErrorBanner(null);

    try {
      // 1. Ensure admin doc exists in /admins/{uid}
      const adminPath = `admins/${user.uid}`;
      try {
        const adminSnap = await getDoc(doc(db, 'admins', user.uid));
        if (!adminSnap.exists()) {
          await setDoc(doc(db, 'admins', user.uid), {
            uid: user.uid,
            email: user.email || ADMIN_EMAIL,
            displayName: (user.displayName || 'Administrador Fólio').slice(0, 120),
            role: 'admin',
            createdAt: serverTimestamp(),
          });
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, adminPath);
      }

      // 2. Load or seed Gemini architecture from /gemini_architecture/active
      let loadedArch: GeminiArchitectureConfig | null = null;
      const archPath = `gemini_architecture/${ARCH_DOC_ID}`;
      try {
        const archSnap = await getDoc(doc(db, 'gemini_architecture', ARCH_DOC_ID));
        if (archSnap.exists()) {
          loadedArch = archSnap.data() as GeminiArchitectureConfig;
        } else {
          const token = await user.getIdToken();
          const defResp = await fetch('/api/admin/default-architecture', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (defResp.ok) {
            const defJson = (await defResp.json()) as {
              architecture: GeminiArchitectureConfig;
            };
            const seeded: GeminiArchitectureConfig = {
              primaryModel: defJson.architecture.primaryModel,
              fallbackModel: defJson.architecture.fallbackModel,
              systemInstruction: defJson.architecture.systemInstruction,
              promptTemplate: defJson.architecture.promptTemplate,
              slideLayouts: defJson.architecture.slideLayouts.slice(0, 6),
              defaultStyle: defJson.architecture.defaultStyle,
              slideCount: defJson.architecture.slideCount,
              enableUrlContextFallback: defJson.architecture.enableUrlContextFallback,
              enableRetryFallback: defJson.architecture.enableRetryFallback,
              apiEndpointPath: defJson.architecture.apiEndpointPath,
            };
            await setDoc(doc(db, 'gemini_architecture', ARCH_DOC_ID), {
              ...seeded,
              updatedBy: user.uid,
              updatedAt: serverTimestamp(),
            });
            loadedArch = seeded;
            setStatusMessage(
              'Arquitetura completa do Gemini copiada automaticamente para o banco online.'
            );
          }
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, archPath);
      }
      if (loadedArch) setArchitecture(loadedArch);

      // 3. Load API Keys
      let loadedKeys: ApiKeyRecord[] = [];
      try {
        const keysSnap = await getDocs(query(collection(db, 'api_keys'), limit(30)));
        loadedKeys = keysSnap.docs.map((d) => d.data() as ApiKeyRecord);
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'api_keys');
      }
      setApiKeys(loadedKeys);

      // 4. Sync online DB -> live Express runtime
      await syncWithServerRuntime(user, loadedArch, loadedKeys);

      // 5. Flush server pending connection logs -> Firestore and load recent logs
      const liveServerLogs = await flushPendingLogsToFirestore(user);
      try {
        const logsSnap = await getDocs(
          query(collection(db, 'api_logs'), orderBy('createdAt', 'desc'), limit(50))
        );
        const firestoreLogs = logsSnap.docs.map((d) => d.data() as ApiConnectionLog);
        if (firestoreLogs.length > 0) {
          setLogs(firestoreLogs);
        } else if (liveServerLogs.length > 0) {
          setLogs(liveServerLogs);
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, 'api_logs');
      }
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Erro ao carregar o painel administrador.'
      );
    } finally {
      setIsLoadingData(false);
    }
  }, [user, isVerifiedAdmin, syncWithServerRuntime, flushPendingLogsToFirestore]);

  useEffect(() => {
    if (authReady && isVerifiedAdmin) {
      loadAdminWorkspace();
    }
  }, [authReady, isVerifiedAdmin, loadAdminWorkspace]);

  useEffect(() => {
    if (authReady && isVerifiedAdmin && refreshSignal > 0) {
      flushPendingLogsToFirestore(user!).then((liveLogs) => {
        if (liveLogs.length > 0) {
          setLogs(liveLogs);
        }
      });
    }
  }, [authReady, isVerifiedAdmin, refreshSignal, user, flushPendingLogsToFirestore]);

  const handleSaveArchitecture = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !architecture) return;
    setErrorBanner(null);
    setStatusMessage(null);
    setIsSyncingRuntime(true);

    const sanitized: GeminiArchitectureConfig = {
      primaryModel: architecture.primaryModel.trim() || 'gemini-3.5-flash-lite',
      fallbackModel: architecture.fallbackModel.trim() || 'gemini-4-hydrogen',
      systemInstruction: architecture.systemInstruction.trim().slice(0, 4000),
      promptTemplate: architecture.promptTemplate.trim().slice(0, 8000),
      slideLayouts: architecture.slideLayouts.slice(0, 12),
      defaultStyle: architecture.defaultStyle,
      slideCount: Math.round(Math.min(16, Math.max(1, Number(architecture.slideCount) || 10))),
      enableUrlContextFallback: Boolean(architecture.enableUrlContextFallback),
      enableRetryFallback: Boolean(architecture.enableRetryFallback),
      apiEndpointPath: architecture.apiEndpointPath.trim() || '/api/v1/generate-album',
    };

    const archPath = `gemini_architecture/${ARCH_DOC_ID}`;
    try {
      await setDoc(doc(db, 'gemini_architecture', ARCH_DOC_ID), {
        ...sanitized,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      setArchitecture(sanitized);
      await syncWithServerRuntime(user, sanitized, apiKeys);
      setStatusMessage(
        'Arquitetura salva no banco online e aplicada imediatamente à API e à plataforma.'
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, archPath);
    } finally {
      setIsSyncingRuntime(false);
    }
  };

  const handleResetArchitecture = async () => {
    if (!user) return;
    setErrorBanner(null);
    setStatusMessage(null);
    setIsSyncingRuntime(true);
    try {
      const token = await user.getIdToken();
      const defResp = await fetch('/api/admin/default-architecture', {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!defResp.ok) throw new Error('Não foi possível obter o padrão do servidor.');
      const defJson = (await defResp.json()) as { architecture: GeminiArchitectureConfig };
      const fresh: GeminiArchitectureConfig = {
        ...defJson.architecture,
        slideLayouts: defJson.architecture.slideLayouts.slice(0, 6),
      };
      await setDoc(doc(db, 'gemini_architecture', ARCH_DOC_ID), {
        ...fresh,
        updatedBy: user.uid,
        updatedAt: serverTimestamp(),
      });
      setArchitecture(fresh);
      await syncWithServerRuntime(user, fresh, apiKeys);
      setStatusMessage('Arquitetura padrão restaurada no banco online.');
    } catch (err) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Erro ao restaurar arquitetura.'
      );
    } finally {
      setIsSyncingRuntime(false);
    }
  };

  const handleCreateApiKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorBanner(null);
    setStatusMessage(null);
    setIsCreatingKey(true);

    try {
      const token = await user.getIdToken();
      const resp = await fetch('/api/admin/keys', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: newKeyName.trim() || 'Integração Externa',
          scope: newKeyScope,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Erro ao gerar chave de API.');
      }

      const keyDoc: ApiKeyRecord = {
        id: data.id,
        name: data.name,
        keyPrefix: data.keyPrefix,
        keyHash: data.keyHash,
        active: true,
        scope: data.scope,
        usageCount: 0,
        ownerId: user.uid,
      };

      const keyPath = `api_keys/${data.id}`;
      try {
        await setDoc(doc(db, 'api_keys', data.id), {
          ...keyDoc,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, keyPath);
      }

      const nextKeys = [keyDoc, ...apiKeys];
      setApiKeys(nextKeys);
      setRevealedKey(data.fullKey);
      setTestApiKeyInput(data.fullKey);
      setNewKeyName('');
      await syncWithServerRuntime(user, architecture, nextKeys);
      setStatusMessage(
        'Nova chave criada e salva no banco online. Copie o valor completo abaixo.'
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Erro ao criar chave.');
    } finally {
      setIsCreatingKey(false);
    }
  };

  const handleToggleKeyActive = async (keyRec: ApiKeyRecord) => {
    if (!user) return;
    const keyPath = `api_keys/${keyRec.id}`;
    const nextActive = !keyRec.active;
    try {
      await updateDoc(doc(db, 'api_keys', keyRec.id), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
      const nextKeys = apiKeys.map((item) =>
        item.id === keyRec.id ? { ...item, active: nextActive } : item
      );
      setApiKeys(nextKeys);
      await syncWithServerRuntime(user, architecture, nextKeys);
      setStatusMessage(
        nextActive
          ? `Chave "${keyRec.name}" reativada.`
          : `Chave "${keyRec.name}" pausada.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, keyPath);
    }
  };

  const handleDeleteKey = async (keyRec: ApiKeyRecord) => {
    if (!user) return;
    const keyPath = `api_keys/${keyRec.id}`;
    try {
      await deleteDoc(doc(db, 'api_keys', keyRec.id));
      const nextKeys = apiKeys.filter((item) => item.id !== keyRec.id);
      setApiKeys(nextKeys);
      await syncWithServerRuntime(user, architecture, nextKeys);
      setStatusMessage(`Chave "${keyRec.name}" removida permanentemente.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, keyPath);
    }
  };

  const handleRefreshConnections = async () => {
    if (!user) return;
    setIsLoadingData(true);
    try {
      const liveLogs = await flushPendingLogsToFirestore(user);
      const logsSnap = await getDocs(
        query(collection(db, 'api_logs'), orderBy('createdAt', 'desc'), limit(50))
      );
      const firestoreLogs = logsSnap.docs.map((d) => d.data() as ApiConnectionLog);
      setLogs(firestoreLogs.length > 0 ? firestoreLogs : liveLogs);
      setStatusMessage('Conexões atualizadas a partir do servidor e do banco online.');
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'api_logs');
    } finally {
      setIsLoadingData(false);
    }
  };

  const handleTestExternalApi = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setIsTestingApi(true);
    setTestApiResult(null);
    setErrorBanner(null);

    try {
      const keyToUse = testApiKeyInput.trim() || revealedKey || '';
      const resp = await fetch('/api/v1/generate-album', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(keyToUse ? { 'x-api-key': keyToUse } : {}),
        },
        body: JSON.stringify({
          url: testTargetUrl.trim() || 'https://stripe.com',
          style: architecture?.defaultStyle || 'editorial',
        }),
      });
      const json = await resp.json();
      setTestApiResult(
        JSON.stringify(
          {
            httpStatus: resp.status,
            siteName: json.siteName || null,
            slidesGerados: Array.isArray(json.slides) ? json.slides.length : 0,
            apiMeta: json.apiMeta || null,
            error: json.error || null,
          },
          null,
          2
        )
      );
      await handleRefreshConnections();
    } catch (err) {
      setTestApiResult(err instanceof Error ? err.message : 'Falha na chamada de teste.');
    } finally {
      setIsTestingApi(false);
    }
  };

  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      if (logFilter === 'api-externa') return item.source === 'api-externa';
      if (logFilter === 'plataforma-interna') return item.source === 'plataforma-interna';
      if (logFilter === 'errors') return item.status !== 'success';
      return true;
    });
  }, [logs, logFilter]);

  const metrics = useMemo(() => {
    const total = logs.length;
    const success = logs.filter((l) => l.status === 'success').length;
    const errors = logs.filter((l) => l.status !== 'success').length;
    const avgMs =
      total > 0
        ? Math.round(logs.reduce((sum, l) => sum + (l.durationMs || 0), 0) / total)
        : 0;
    return { total, success, errors, avgMs };
  }, [logs]);

  const effectiveSampleKey =
    revealedKey || 'flio_live_sua_chave_gerada_na_aba_chaves';

  return (
    <section id="admin" className="py-12 border-t border-[#E4E4E7] bg-[#F8F8F6]">
      <div className="max-w-[1200px] mx-auto px-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#52525B]">
              Banco online · Arquitetura Gemini · Gestão de conexões
            </p>
            <h2
              className="text-2xl sm:text-3xl font-semibold text-[#141413] mt-1"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Painel Administrador e API Online
            </h2>
          </div>

          {user && isVerifiedAdmin && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-[#52525B] font-mono">
                {user.email} · {isSyncingRuntime ? 'Sincronizando...' : 'Banco sincronizado'}
              </span>
              <button
                type="button"
                onClick={handleRefreshConnections}
                disabled={isLoadingData}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingData ? 'animate-spin' : ''}`} />
                Atualizar
              </button>
              <button
                type="button"
                onClick={() => logOut()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#52525B] bg-white border border-[#E4E4E7] hover:text-[#141413] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          )}
        </div>

        {/* Auth Gate */}
        {!authReady ? (
          <div className="bg-white border border-[#E4E4E7] rounded-2xl p-8 flex items-center gap-3 text-sm text-[#52525B]">
            <Loader2 className="w-4 h-4 animate-spin" />
            Verificando sessão administrativa...
          </div>
        ) : !user ? (
          <div className="bg-white border border-[#E4E4E7] rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-2 max-w-xl">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#2563EB]">
                <ShieldCheck className="w-4 h-4" />
                Acesso restrito ao administrador
              </div>
              <h3 className="text-lg font-semibold text-[#141413]">
                Entre com sua conta Google para gerenciar a arquitetura Gemini e a API
              </h3>
              <p className="text-sm text-[#52525B] leading-relaxed">
                Ao entrar com <span className="font-mono text-[#141413]">{ADMIN_EMAIL}</span>,
                toda a arquitetura do Gemini é salva no banco online, liberando chaves de API,
                monitoramento em tempo real de conexões e guia de variáveis de ambiente.
              </p>
            </div>
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium text-white bg-[#141413] hover:bg-[#27272A] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              Entrar como Administrador
            </button>
          </div>
        ) : !isVerifiedAdmin ? (
          <div className="bg-white border border-[#FECACA] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[#B91C1C]">
                Conta sem permissão administrativa ({user.email})
              </p>
              <p className="text-xs text-[#52525B]">
                O gerenciamento da arquitetura Gemini, chaves e logs é exclusivo para{' '}
                <span className="font-mono">{ADMIN_EMAIL}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => logOut()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#141413] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Trocar conta
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {/* Environment Diagnostic Strip */}
            <div className="bg-white border border-[#E4E4E7] rounded-xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-[#52525B]">
                <span>
                  <strong className="text-[#141413] font-medium">GEMINI_API_KEY:</strong>{' '}
                  {envStatus.hasGeminiKey ? 'Configurada no servidor' : 'Ausente no servidor'}
                </span>
                <span>
                  <strong className="text-[#141413] font-medium">FOLIO_API_KEY:</strong>{' '}
                  {envStatus.hasFolioMasterKey
                    ? 'Mestra ativa'
                    : 'Usando chaves do banco online'}
                </span>
                <span>
                  <strong className="text-[#141413] font-medium">FOLIO_API_SECRET:</strong>{' '}
                  {envStatus.hasFolioSigningSecret
                    ? 'Persistente'
                    : 'Recomendado configurar para produção'}
                </span>
              </div>
              <span className="font-mono text-[#2563EB] truncate">
                POST {originUrl}/api/v1/generate-album
              </span>
            </div>

            {statusMessage && (
              <div className="px-4 py-3 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] text-xs text-[#065F46]">
                {statusMessage}
              </div>
            )}

            {errorBanner && (
              <div
                role="alert"
                className="px-4 py-3 rounded-xl bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#B91C1C]"
              >
                {errorBanner}
              </div>
            )}

            {/* Internal Tab Bar */}
            <div
              role="tablist"
              aria-label="Seções do painel administrador"
              className="flex flex-wrap items-center gap-2 border-b border-[#E4E4E7] pb-3"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'architecture'}
                onClick={() => setActiveTab('architecture')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'architecture'
                    ? 'bg-[#141413] text-white'
                    : 'bg-white text-[#52525B] border border-[#E4E4E7] hover:text-[#141413]'
                }`}
              >
                <Database className="w-3.5 h-3.5" />
                Arquitetura Gemini
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'keys'}
                onClick={() => setActiveTab('keys')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'keys'
                    ? 'bg-[#141413] text-white'
                    : 'bg-white text-[#52525B] border border-[#E4E4E7] hover:text-[#141413]'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                Chaves da API ({apiKeys.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'connections'}
                onClick={() => setActiveTab('connections')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'connections'
                    ? 'bg-[#141413] text-white'
                    : 'bg-white text-[#52525B] border border-[#E4E4E7] hover:text-[#141413]'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                Conexões & Logs ({logs.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'install'}
                onClick={() => setActiveTab('install')}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  activeTab === 'install'
                    ? 'bg-[#141413] text-white'
                    : 'bg-white text-[#52525B] border border-[#E4E4E7] hover:text-[#141413]'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" />
                Instalação nas Variáveis
              </button>
            </div>

            {/* Tab 1: Gemini Architecture in Online DB */}
            {activeTab === 'architecture' && (
              <div className="bg-white border border-[#E4E4E7] rounded-2xl p-6">
                {!architecture ? (
                  <div className="flex items-center gap-2 text-sm text-[#52525B]">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Carregando arquitetura Gemini do banco online...
                  </div>
                ) : (
                  <form onSubmit={handleSaveArchitecture} className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#F4F4F5] pb-4">
                      <div>
                        <h3 className="text-base font-semibold text-[#141413]">
                          Arquitetura Completa no Banco Online (Firestore)
                        </h3>
                        <p className="text-xs text-[#52525B] mt-0.5">
                          Alterações salvas aqui atualizam imediatamente o motor da plataforma interna e a API externa{' '}
                          <span className="font-mono text-[#141413]">
                            {architecture.apiEndpointPath}
                          </span>
                          .
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleResetArchitecture}
                        disabled={isSyncingRuntime}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#52525B] bg-[#F8F8F6] border border-[#E4E4E7] hover:text-[#141413] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Restaurar Padrão Gemini
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                      <div className="space-y-1.5">
                        <label
                          htmlFor="arch-primary-model"
                          className="block text-xs font-medium text-[#52525B]"
                        >
                          Modelo Principal
                        </label>
                        <select
                          id="arch-primary-model"
                          value={architecture.primaryModel}
                          onChange={(e) =>
                            setArchitecture({ ...architecture, primaryModel: e.target.value })
                          }
                          className="w-full h-10 px-3 text-xs font-mono bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                        >
                          <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                          <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                          <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="arch-fallback-model"
                          className="block text-xs font-medium text-[#52525B]"
                        >
                          Modelo de Contingência
                        </label>
                        <select
                          id="arch-fallback-model"
                          value={architecture.fallbackModel}
                          onChange={(e) =>
                            setArchitecture({ ...architecture, fallbackModel: e.target.value })
                          }
                          className="w-full h-10 px-3 text-xs font-mono bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                        >
                          <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                          <option value="gemini-4-hydrogen">gemini-4-hydrogen</option>
                          <option value="gemini-2.5-flash">gemini-2.5-flash</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="arch-default-style"
                          className="block text-xs font-medium text-[#52525B]"
                        >
                          Estilo Padrão da API
                        </label>
                        <select
                          id="arch-default-style"
                          value={architecture.defaultStyle}
                          onChange={(e) =>
                            setArchitecture({
                              ...architecture,
                              defaultStyle: e.target.value as AlbumStyle,
                            })
                          }
                          className="w-full h-10 px-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                        >
                          <option value="editorial">Editorial</option>
                          <option value="executivo">Executivo</option>
                          <option value="visual">Visual</option>
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="arch-slide-count"
                          className="block text-xs font-medium text-[#52525B]"
                        >
                          Lâminas por Álbum
                        </label>
                        <input
                          id="arch-slide-count"
                          type="number"
                          min={1}
                          max={16}
                          value={architecture.slideCount}
                          onChange={(e) =>
                            setArchitecture({
                              ...architecture,
                              slideCount: Math.min(16, Math.max(1, Number(e.target.value) || 10)),
                            })
                          }
                          className="w-full h-10 px-3 text-xs font-mono tabular-nums bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-6 text-xs text-[#141413]">
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={architecture.enableUrlContextFallback}
                          onChange={(e) =>
                            setArchitecture({
                              ...architecture,
                              enableUrlContextFallback: e.target.checked,
                            })
                          }
                          className="rounded border-[#D4D4D8]"
                        />
                        <span>Usar ferramenta urlContext quando o site bloquear scraping</span>
                      </label>
                      <label className="inline-flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={architecture.enableRetryFallback}
                          onChange={(e) =>
                            setArchitecture({
                              ...architecture,
                              enableRetryFallback: e.target.checked,
                            })
                          }
                          className="rounded border-[#D4D4D8]"
                        />
                        <span>Trocar automaticamente para modelo de contingência em erro 503</span>
                      </label>
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="arch-system-instruction"
                        className="block text-xs font-medium text-[#52525B]"
                      >
                        Instrução de Sistema (System Instruction)
                      </label>
                      <textarea
                        id="arch-system-instruction"
                        rows={2}
                        value={architecture.systemInstruction}
                        onChange={(e) =>
                          setArchitecture({
                            ...architecture,
                            systemInstruction: e.target.value,
                          })
                        }
                        className="w-full p-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] leading-relaxed"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label
                          htmlFor="arch-prompt-template"
                          className="block text-xs font-medium text-[#52525B]"
                        >
                          Template Completo do Prompt Gemini
                        </label>
                        <span className="text-[11px] font-mono text-[#71717A]">
                          Placeholders: {'{{SLIDE_COUNT}} {{SITE_URL}} {{IMAGE_CATALOG}} {{CONTENT}}'}
                        </span>
                      </div>
                      <textarea
                        id="arch-prompt-template"
                        rows={11}
                        value={architecture.promptTemplate}
                        onChange={(e) =>
                          setArchitecture({
                            ...architecture,
                            promptTemplate: e.target.value,
                          })
                        }
                        className="w-full p-3 text-xs font-mono bg-[#FAF9F6] border border-[#E4E4E7] rounded-xl text-[#141413] leading-relaxed"
                      />
                    </div>

                    <div className="space-y-2">
                      <p className="text-xs font-medium text-[#52525B]">
                        Estrutura de Lâminas Registrada no Esquema JSON
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {architecture.slideLayouts.map((layoutDesc, idx) => (
                          <div
                            key={idx}
                            className="p-3 rounded-xl bg-[#FAF9F6] border border-[#E4E4E7] text-xs text-[#141413]"
                          >
                            <span className="font-mono text-[#71717A] tabular-nums mr-1.5">
                              {idx + 1}.
                            </span>
                            {layoutDesc}
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="flex justify-end pt-2 border-t border-[#F4F4F5]">
                      <button
                        type="submit"
                        disabled={isSyncingRuntime}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                      >
                        <Save className="w-3.5 h-3.5" />
                        Salvar Arquitetura no Banco Online
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {/* Tab 2: API Keys */}
            {activeTab === 'keys' && (
              <div className="space-y-5">
                <form
                  onSubmit={handleCreateApiKey}
                  className="bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4"
                >
                  <div>
                    <h3 className="text-base font-semibold text-[#141413]">
                      Gerar Nova Chave da API Fólio
                    </h3>
                    <p className="text-xs text-[#52525B] mt-0.5">
                      Use chaves individuais para cada plataforma externa (n8n, site próprio, CRM ou backend) e controle quem acessa sua arquitetura Gemini.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                    <div className="md:col-span-6 space-y-1.5">
                      <label
                        htmlFor="new-key-name"
                        className="block text-xs font-medium text-[#52525B]"
                      >
                        Nome da integração ou plataforma
                      </label>
                      <input
                        id="new-key-name"
                        type="text"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        placeholder="Ex.: Plataforma Vendas, Automação n8n, App Parceiro"
                        className="w-full h-10 px-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                      />
                    </div>
                    <div className="md:col-span-3 space-y-1.5">
                      <label
                        htmlFor="new-key-scope"
                        className="block text-xs font-medium text-[#52525B]"
                      >
                        Permissão
                      </label>
                      <select
                        id="new-key-scope"
                        value={newKeyScope}
                        onChange={(e) =>
                          setNewKeyScope(
                            e.target.value === 'read-only' ? 'read-only' : 'full'
                          )
                        }
                        className="w-full h-10 px-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                      >
                        <option value="full">Completa (Gerar álbuns + Ler arquitetura)</option>
                        <option value="read-only">Somente leitura (Ler arquitetura)</option>
                      </select>
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="submit"
                        disabled={isCreatingKey}
                        className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-xs font-medium text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                      >
                        {isCreatingKey ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                        Gerar Chave API
                      </button>
                    </div>
                  </div>

                  {revealedKey && (
                    <div className="p-4 rounded-xl bg-[#FAF9F6] border border-[#2563EB] space-y-2">
                      <p className="text-xs font-semibold text-[#141413]">
                        Copie sua nova chave agora — por segurança ela só é exibida completa neste momento:
                      </p>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <code className="text-xs font-mono text-[#141413] break-all select-all">
                          {revealedKey}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyValue('revealed-key', revealedKey)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-[#141413] hover:bg-[#27272A] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedId === 'revealed-key' ? (
                            <Check className="w-3.5 h-3.5" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === 'revealed-key' ? 'Copiada' : 'Copiar chave'}
                        </button>
                      </div>
                    </div>
                  )}
                </form>

                <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#E4E4E7] flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-[#141413]">
                      Chaves Salvas no Banco Online
                    </h3>
                    <span className="text-xs font-mono tabular-nums text-[#71717A]">
                      {apiKeys.length} registradas
                    </span>
                  </div>

                  {apiKeys.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#52525B]">
                      Nenhuma chave criada ainda. Gere a primeira chave acima para conectar outras plataformas à sua API.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#FAF9F6] text-[#52525B] border-b border-[#E4E4E7]">
                          <tr>
                            <th className="px-6 py-3 font-medium">Integração</th>
                            <th className="px-4 py-3 font-medium">Prefixo</th>
                            <th className="px-4 py-3 font-medium">Permissão</th>
                            <th className="px-4 py-3 font-medium">Status</th>
                            <th className="px-6 py-3 font-medium text-right">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F4F4F5]">
                          {apiKeys.map((item) => (
                            <tr key={item.id} className="hover:bg-[#FAF9F6]">
                              <td className="px-6 py-3.5 font-medium text-[#141413]">
                                {item.name}
                              </td>
                              <td className="px-4 py-3.5 font-mono text-[#52525B] tabular-nums">
                                {item.keyPrefix}
                              </td>
                              <td className="px-4 py-3.5 text-[#52525B]">
                                {item.scope === 'full' ? 'Completa' : 'Somente leitura'}
                              </td>
                              <td className="px-4 py-3.5">
                                <span
                                  className={
                                    item.active ? 'text-[#059669] font-medium' : 'text-[#DC2626]'
                                  }
                                >
                                  {item.active ? 'Ativa' : 'Pausada'}
                                </span>
                              </td>
                              <td className="px-6 py-3.5 text-right">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleToggleKeyActive(item)}
                                    className="px-2.5 py-1 text-xs font-medium text-[#141413] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    {item.active ? 'Pausar' : 'Reativar'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteKey(item)}
                                    aria-label={`Excluir chave ${item.name}`}
                                    className="p-1.5 text-[#71717A] hover:text-[#DC2626] rounded-md hover:bg-[#FEF2F2] cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 3: Connections & Monitoring */}
            {activeTab === 'connections' && (
              <div className="space-y-5">
                {/* KPI Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                    <p className="text-xs text-[#52525B]">Total de conexões</p>
                    <p className="text-2xl font-semibold text-[#141413] tabular-nums mt-1">
                      {metrics.total}
                    </p>
                  </div>
                  <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                    <p className="text-xs text-[#52525B]">Chamadas com sucesso</p>
                    <p className="text-2xl font-semibold text-[#059669] tabular-nums mt-1">
                      {metrics.success}
                    </p>
                  </div>
                  <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                    <p className="text-xs text-[#52525B]">Erros ou bloqueios</p>
                    <p className="text-2xl font-semibold text-[#DC2626] tabular-nums mt-1">
                      {metrics.errors}
                    </p>
                  </div>
                  <div className="bg-white border border-[#E4E4E7] rounded-xl p-4">
                    <p className="text-xs text-[#52525B]">Latência média</p>
                    <p className="text-2xl font-semibold text-[#141413] tabular-nums mt-1">
                      {metrics.avgMs} ms
                    </p>
                  </div>
                </div>

                {/* Live Endpoint Tester */}
                <form
                  onSubmit={handleTestExternalApi}
                  className="bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-[#141413]">
                        Testar Conexão Externa na API Agora
                      </h3>
                      <p className="text-xs text-[#52525B]">
                        Dispara uma chamada real para <span className="font-mono">/api/v1/generate-album</span> e grava o registro detalhado no histórico abaixo.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                    <div className="md:col-span-5">
                      <input
                        type="text"
                        value={testApiKeyInput}
                        onChange={(e) => setTestApiKeyInput(e.target.value)}
                        placeholder="Cole sua chave flio_live_... ou FOLIO_API_KEY"
                        className="w-full h-10 px-3 text-xs font-mono bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                      />
                    </div>
                    <div className="md:col-span-4">
                      <input
                        type="text"
                        value={testTargetUrl}
                        onChange={(e) => setTestTargetUrl(e.target.value)}
                        placeholder="https://stripe.com"
                        className="w-full h-10 px-3 text-xs bg-[#FAF9F6] border border-[#E4E4E7] rounded-lg text-[#141413]"
                      />
                    </div>
                    <div className="md:col-span-3">
                      <button
                        type="submit"
                        disabled={isTestingApi}
                        className="w-full h-10 inline-flex items-center justify-center gap-2 px-4 text-xs font-medium text-white bg-[#141413] hover:bg-[#27272A] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 cursor-pointer"
                      >
                        {isTestingApi ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                        Testar Chamada API
                      </button>
                    </div>
                  </div>

                  {testApiResult && (
                    <pre className="p-3 rounded-xl bg-[#FAF9F6] border border-[#E4E4E7] text-[11px] font-mono text-[#141413] overflow-x-auto">
                      {testApiResult}
                    </pre>
                  )}
                </form>

                {/* Detailed Connections Table */}
                <div className="bg-white border border-[#E4E4E7] rounded-2xl overflow-hidden">
                  <div className="px-6 py-4 border-b border-[#E4E4E7] flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[#141413]">
                      Registro Detalhado de Conexões
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'all', label: 'Todas' },
                          { id: 'api-externa', label: 'API Externa' },
                          { id: 'plataforma-interna', label: 'Plataforma Interna' },
                          { id: 'errors', label: 'Erros / Bloqueios' },
                        ] as const
                      ).map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setLogFilter(f.id)}
                          className={`px-3 py-1 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                            logFilter === f.id
                              ? 'bg-[#141413] text-white'
                              : 'bg-[#F4F4F5] text-[#52525B] hover:text-[#141413]'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredLogs.length === 0 ? (
                    <div className="p-8 text-center text-xs text-[#52525B]">
                      Nenhuma conexão registrada para este filtro ainda. Gere um álbum na plataforma ou dispare uma chamada para <span className="font-mono">/api/v1/generate-album</span>.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-[#FAF9F6] text-[#52525B] border-b border-[#E4E4E7]">
                          <tr>
                            <th className="px-5 py-3 font-medium">Data / Hora</th>
                            <th className="px-4 py-3 font-medium">Origem & Endpoint</th>
                            <th className="px-4 py-3 font-medium">Chave</th>
                            <th className="px-4 py-3 font-medium">Site Alvo</th>
                            <th className="px-4 py-3 font-medium">Modelo</th>
                            <th className="px-4 py-3 font-medium">Status</th>
                            <th className="px-5 py-3 font-medium text-right">Duração</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F4F4F5]">
                          {filteredLogs.map((entry) => (
                            <tr key={entry.id} className="hover:bg-[#FAF9F6] align-top">
                              <td className="px-5 py-3 font-mono text-[#52525B] tabular-nums whitespace-nowrap">
                                {formatLogTime(entry)}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-medium text-[#141413]">
                                  {entry.source === 'api-externa'
                                    ? 'API Externa'
                                    : 'Plataforma Interna'}
                                </div>
                                <div className="font-mono text-[11px] text-[#71717A]">
                                  {entry.method} {entry.endpoint}
                                </div>
                                {entry.clientOrigin && (
                                  <div className="text-[11px] text-[#71717A] truncate max-w-[180px]">
                                    Origem: {entry.clientOrigin}
                                  </div>
                                )}
                              </td>
                              <td className="px-4 py-3">
                                <div className="text-[#141413] font-medium">
                                  {entry.keyName || '-'}
                                </div>
                                <div className="font-mono text-[11px] text-[#71717A]">
                                  {entry.keyPrefix}
                                </div>
                              </td>
                              <td className="px-4 py-3 max-w-[220px]">
                                <div className="font-mono text-[#141413] truncate">
                                  {entry.targetUrl || '-'}
                                </div>
                                <div className="text-[11px] text-[#71717A]">
                                  Estilo: {entry.style}
                                </div>
                              </td>
                              <td className="px-4 py-3 font-mono text-[#52525B] whitespace-nowrap">
                                {entry.modelUsed}
                              </td>
                              <td className="px-4 py-3">
                                <div
                                  className={`font-mono font-medium tabular-nums ${
                                    entry.status === 'success'
                                      ? 'text-[#059669]'
                                      : 'text-[#DC2626]'
                                  }`}
                                >
                                  HTTP {entry.httpStatus}
                                </div>
                                {entry.errorMessage && (
                                  <div className="text-[11px] text-[#B91C1C] max-w-[220px] mt-0.5">
                                    {entry.errorMessage}
                                  </div>
                                )}
                              </td>
                              <td className="px-5 py-3 text-right font-mono tabular-nums text-[#52525B] whitespace-nowrap">
                                {entry.durationMs} ms
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Tab 4: Step-by-Step Environment Variables & Integration Guide */}
            {activeTab === 'install' && (
              <div className="space-y-5">
                {/* Step 1: Server variables (this platform on Render / Cloud Run / AI Studio) */}
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-[#141413]">
                        Passo 1 — Variáveis no servidor desta plataforma (Render / Servidor Node)
                      </h3>
                      <p className="text-xs text-[#52525B] mt-0.5">
                        No painel do seu servidor (ex.: Render → Environment → Add Environment Variable), cadastre exatamente o nome da variável (Key) e o valor (Value) abaixo:
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGeneratedSecretPreview(generateLocalSecretHex())}
                      className="px-3 py-1.5 text-xs font-medium text-[#141413] bg-[#F4F4F5] hover:bg-[#E4E4E7] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Gerar novo segredo
                    </button>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        id: 'env-gemini',
                        keyName: 'GEMINI_API_KEY',
                        value: 'AIzaSy... (sua chave secreta gerada no Google AI Studio)',
                        copyText: 'GEMINI_API_KEY',
                        hint: 'Obrigatória. Nunca cole sua chave Gemini no código-fonte ou no frontend.',
                      },
                      {
                        id: 'env-folio-key',
                        keyName: 'FOLIO_API_KEY',
                        value: effectiveSampleKey,
                        copyText: effectiveSampleKey,
                        hint: 'Opcional/Recomendada como chave mestra persistente para chamadas externas mesmo após reinício do servidor.',
                      },
                      {
                        id: 'env-folio-secret',
                        keyName: 'FOLIO_API_SECRET',
                        value: generatedSecretPreview,
                        copyText: generatedSecretPreview,
                        hint: 'Recomendada em produção para validar todas as chaves criadas na aba "Chaves da API" após reinicializações.',
                      },
                    ].map((row) => (
                      <div
                        key={row.id}
                        className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E4E4E7] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-[#2563EB]">
                              Key: {row.keyName}
                            </span>
                            <span className="text-[#71717A]">·</span>
                            <span className="font-mono text-[#141413] break-all">
                              Value: {row.value}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#52525B]">{row.hint}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue(row.id, `${row.keyName}=${row.copyText}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedId === row.id ? (
                            <Check className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === row.id ? 'Copiado' : 'Copiar Key=Value'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Step 2: External Platform variables */}
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#141413]">
                      Passo 2 — Variáveis na outra plataforma (que vai consumir sua API)
                    </h3>
                    <p className="text-xs text-[#52525B] mt-0.5">
                      No arquivo <span className="font-mono">.env</span> ou nas variáveis de ambiente da sua outra plataforma, adicione estes pares:
                    </p>
                  </div>

                  <div className="space-y-3">
                    {[
                      {
                        id: 'ext-url',
                        keyName: 'FOLIO_API_URL',
                        value: `${originUrl}/api/v1/generate-album`,
                        hint: 'Endpoint principal POST que recebe { url, style } e retorna o álbum com fotos e textos.',
                      },
                      {
                        id: 'ext-arch-url',
                        keyName: 'FOLIO_ARCHITECTURE_URL',
                        value: `${originUrl}/api/v1/architecture`,
                        hint: 'Endpoint GET para consultar dinamicamente o modelo, prompts e esquema configurados no banco.',
                      },
                      {
                        id: 'ext-key',
                        keyName: 'FOLIO_API_KEY',
                        value: effectiveSampleKey,
                        hint: 'Envie este valor no header "x-api-key" ou "Authorization: Bearer <valor>".',
                      },
                    ].map((row) => (
                      <div
                        key={row.id}
                        className="p-4 rounded-xl bg-[#FAF9F6] border border-[#E4E4E7] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-semibold text-[#141413]">
                              Key: {row.keyName}
                            </span>
                            <span className="text-[#71717A]">·</span>
                            <span className="font-mono text-[#2563EB] break-all">
                              Value: {row.value}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#52525B]">{row.hint}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => copyValue(row.id, `${row.keyName}=${row.value}`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#141413] bg-white border border-[#E4E4E7] hover:bg-[#F4F4F5] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          {copiedId === row.id ? (
                            <Check className="w-3.5 h-3.5 text-[#059669]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          {copiedId === row.id ? 'Copiado' : 'Copiar linha .env'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Step 3: Integration Code Snippets */}
                <div className="bg-white border border-[#E4E4E7] rounded-2xl p-6 space-y-4">
                  <div>
                    <h3 className="text-base font-semibold text-[#141413]">
                      Passo 3 — Código pronto para conectar qualquer sistema
                    </h3>
                    <p className="text-xs text-[#52525B] mt-0.5">
                      Toda chamada usando esses exemplos passa automaticamente pela arquitetura Gemini salva no banco online e aparece na aba Conexões & Logs.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#141413]">
                          Node.js / TypeScript (fetch)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              'code-node',
                              `const response = await fetch(process.env.FOLIO_API_URL!, {\n  method: 'POST',\n  headers: {\n    'Content-Type': 'application/json',\n    'x-api-key': process.env.FOLIO_API_KEY!,\n  },\n  body: JSON.stringify({\n    url: 'https://seusite.com.br',\n    style: 'editorial',\n  }),\n});\nconst album = await response.json();`
                            )
                          }
                          className="text-xs text-[#2563EB] hover:underline cursor-pointer"
                        >
                          {copiedId === 'code-node' ? 'Copiado' : 'Copiar código'}
                        </button>
                      </div>
                      <pre className="p-4 rounded-xl bg-[#141413] text-[#F8F8F6] text-[11px] font-mono overflow-x-auto leading-relaxed">
{`const response = await fetch(process.env.FOLIO_API_URL!, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': process.env.FOLIO_API_KEY!,
  },
  body: JSON.stringify({
    url: 'https://seusite.com.br',
    style: 'editorial',
  }),
});
const album = await response.json();`}
                      </pre>
                    </div>

                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-[#141413]">
                          cURL (Terminal / n8n / Webhook)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            copyValue(
                              'code-curl',
                              `curl -X POST "${originUrl}/api/v1/generate-album" \\\n  -H "Content-Type: application/json" \\\n  -H "x-api-key: ${effectiveSampleKey}" \\\n  -d '{"url":"https://stripe.com","style":"editorial"}'`
                            )
                          }
                          className="text-xs text-[#2563EB] hover:underline cursor-pointer"
                        >
                          {copiedId === 'code-curl' ? 'Copiado' : 'Copiar comando'}
                        </button>
                      </div>
                      <pre className="p-4 rounded-xl bg-[#141413] text-[#F8F8F6] text-[11px] font-mono overflow-x-auto leading-relaxed">
{`curl -X POST "${originUrl}/api/v1/generate-album" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: ${effectiveSampleKey}" \\
  -d '{"url":"https://stripe.com","style":"editorial"}'`}
                      </pre>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
