export type MediaType = 'image' | 'video';

export type NextcloudBackupStatus = 'backed_up' | 'pending' | 'failed' | 'unconfigured';

export interface MediaItem {
  id: string;
  type: MediaType;
  url: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  nextcloudStatus: NextcloudBackupStatus;
  nextcloudPath?: string;
  nextcloudError?: string;
  backedUpAt?: string;
  source?: 'upload' | 'starter';
}

export interface PlaceItem {
  id: string;
  cityId: string;
  name: string;
  notes: string;
  rating: number | null; // 1..5 or null (can be set/cleared anytime)
  visitedDate?: string | null; // YYYY-MM-DD or null
  addedBy: string;
  createdAt: string;
  updatedAt: string;
  media: MediaItem[];
}

export interface CityColumn {
  id: string;
  name: string;
  slug: string;
  createdAt: string;
  createdBy: string;
}

export interface TravelDatabase {
  cities: CityColumn[];
  places: PlaceItem[];
  updatedAt: string;
}

export interface NextcloudStatusInfo {
  configured: boolean;
  urlHost: string | null;
  usernameMasked: string | null;
  backupPath: string;
  totalMedia: number;
  backedUpCount: number;
  pendingCount: number;
  failedCount: number;
  unconfiguredCount: number;
}
