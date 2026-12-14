import type { AlbumStyle } from './album';

export interface GeminiArchitectureConfig {
  primaryModel: string;
  fallbackModel: string;
  systemInstruction: string;
  promptTemplate: string;
  slideLayouts: string[];
  defaultStyle: AlbumStyle;
  slideCount: number;
  enableUrlContextFallback: boolean;
  enableRetryFallback: boolean;
  apiEndpointPath: string;
  updatedBy?: string;
  updatedAt?: unknown;
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  active: boolean;
  scope: 'full' | 'read-only';
  usageCount: number;
  ownerId: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ApiConnectionLog {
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
  ownerId: string;
  createdAt?: unknown;
  timestampIso?: string;
}
