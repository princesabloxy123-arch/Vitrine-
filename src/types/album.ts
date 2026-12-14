export type AlbumStyle = 'editorial' | 'executivo' | 'visual';

export type SlideLayout =
  | 'cover'
  | 'overview'
  | 'highlights'
  | 'gallery'
  | 'metrics'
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

export interface AlbumSlide {
  id: string;
  pageNumber: number;
  layout: SlideLayout;
  kicker: string;
  title: string;
  subtitle: string;
  body: string;
  bullets: string[];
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
  coverImage?: string;
  faviconUrl?: string;
  extractedImages: string[];
  createdAt: string;
  slides: AlbumSlide[];
}

export interface GenerateAlbumRequest {
  url: string;
  style: AlbumStyle;
}
