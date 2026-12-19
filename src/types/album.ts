export type AlbumStyle = 'editorial' | 'executivo' | 'visual';

export type SlideLayout =
  | 'cover'
  | 'toc'
  | 'overview'
  | 'directory'
  | 'highlights'
  | 'gallery'
  | 'metrics'
  | 'custom'
  | 'cta';

export interface SlideHighlightItem {
  title: string;
  description: string;
}

export interface SlideMetricItem {
  value: string;
  label: string;
  detail: string;
}

export interface SlideTocEntry {
  pageNumber: number;
  label: string;
  routePath?: string;
}

export interface CustomPresentationText {
  id: string;
  title: string;
  body: string;
  link?: string;
}

export type CaptureType =
  | 'home'
  | 'scroll'
  | 'aba'
  | 'diretorio'
  | 'projeto-interno'
  | 'custom';

export type CaptureDepth = 'completa' | 'profunda';

export interface AlbumSlide {
  id: string;
  pageNumber: number;
  layout: SlideLayout;
  kicker: string;
  title: string;
  subtitle: string;
  body: string;
  bullets: string[];
  routePath?: string;
  sourceRouteUrl?: string;
  captureType?: CaptureType;
  depth?: number;
  customLink?: string;
  tocEntries?: SlideTocEntry[];
  highlights?: SlideHighlightItem[];
  metrics?: SlideMetricItem[];
  imageUrl?: string;
  imageCaption?: string;
}

export interface PresentationAlbum {
  id: string;
  siteName: string;
  domain: string;
  sourceUrl: string;
  tagline: string;
  style: AlbumStyle;
  accentColor: string;
  ebookAuthor?: string;
  capturedRoutes?: string[];
  screenshotsCaptured?: number;
  deepPagesCaptured?: number;
  captureDepth?: CaptureDepth;
  customTextsCount?: number;
  coverImage?: string;
  faviconUrl?: string;
  extractedImages: string[];
  createdAt: string;
  slides: AlbumSlide[];
}

export interface GenerateAlbumRequest {
  url: string;
  style: AlbumStyle;
  ebookAuthor?: string;
  captureDepth?: CaptureDepth;
  customTexts?: CustomPresentationText[];
}
