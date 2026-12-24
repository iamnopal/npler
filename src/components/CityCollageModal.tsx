import { Cloud, CloudOff, Clock, Images, Upload, X } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { MEDIA_FILE_ACCEPT } from '../lib/nextcloudClient';
import type { CityColumn, MediaType, PlaceItem } from '../types';
import type { LightboxEntry } from './LightboxModal';
import { MediaThumb } from './MediaThumb';

interface CityCollageModalProps {
  isOpen: boolean;
  city: CityColumn | null; // null = show combined gallery across all cities
  cities: CityColumn[];
  places: PlaceItem[];
  onClose: () => void;
  onOpenLightbox: (entries: LightboxEntry[], index: number) => void;
  onUploadMedia: (placeId: string, files: FileList) => Promise<void>;
}

function TinyBackupIndicator({ status }: { status: LightboxEntry['media']['nextcloudStatus'] }) {
  if (status === 'backed_up') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-200">
        <Cloud className="h-3 w-3" />
        Nextcloud
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-amber-200">
        <Clock className="h-3 w-3" />
        Proses
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-rose-200">
        <CloudOff className="h-3 w-3" />
        Gagal
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-slate-300">
      <CloudOff className="h-3 w-3" />
      Lokal
    </span>
  );
}

export function CityCollageModal({
  isOpen,
  city,
  cities,
  places,
  onClose,
  onOpenLightbox,
  onUploadMedia,
}: CityCollageModalProps) {
  const [filterType, setFilterType] = useState<'all' | MediaType>('all');
  const [uploadPlaceId, setUploadPlaceId] = useState<string>('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const cityMap = useMemo(() => {
    const m = new Map<string, CityColumn>();
    for (const c of cities) m.set(c.id, c);
    return m;
  }, [cities]);

  const scopedPlaces = useMemo(
    () => (city ? places.filter((p) => p.cityId === city.id) : places),
    [city, places]
  );

  const allEntries = useMemo<LightboxEntry[]>(() => {
    const out: LightboxEntry[] = [];
    for (const place of scopedPlaces) {
      const c = cityMap.get(place.cityId);
      for (const media of place.media) {
        out.push({
          media,
          placeId: place.id,
          placeName: place.name,
          cityName: c ? c.name : 'Umum',
        });
      }
    }
    return out;
  }, [scopedPlaces, cityMap]);

  const filteredEntries = useMemo(
    () => (filterType === 'all' ? allEntries : allEntries.filter((e) => e.media.type === filterType)),
    [allEntries, filterType]
  );

  const photoCount = useMemo(
    () => allEntries.filter((e) => e.media.type === 'image').length,
    [allEntries]
  );
  const videoCount = useMemo(
    () => allEntries.filter((e) => e.media.type === 'video').length,
    [allEntries]
  );

  if (!isOpen) return null;

  const targetPlaceId =
    uploadPlaceId && scopedPlaces.some((p) => p.id === uploadPlaceId)
      ? uploadPlaceId
      : scopedPlaces[0]?.id || '';

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !targetPlaceId) return;
    setUploading(true);
    try {
      await onUploadMedia(targetPlaceId, files);
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={city ? `Kolase Foto & Video ${city.name}` : 'Galeri Kolase Semua Kota'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 px-6 py-5">
          <div>
            <p className="text-xs font-medium text-slate-500">
              {city ? 'Kolase Kota' : 'Galeri Perjalanan'}
            </p>
            <h2 className="mt-0.5 text-2xl font-semibold tracking-tight text-slate-900">
              {city ? city.name : 'Semua Kota'}
            </h2>
            <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
              {scopedPlaces.length} tempat · {photoCount} foto · {videoCount} video
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup kolase"
            className="inline-flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Toolbar: filter segmented tabs + quick upload */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-6 py-3">
          <div className="inline-flex items-center gap-1 rounded-lg bg-slate-200/70 p-1">
            {(
              [
                { id: 'all', label: `Semua (${allEntries.length})` },
                { id: 'image', label: `Foto (${photoCount})` },
                { id: 'video', label: `Video (${videoCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterType(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filterType === tab.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {scopedPlaces.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={targetPlaceId}
                onChange={(e) => setUploadPlaceId(e.target.value)}
                aria-label="Pilih tempat tujuan unggahan"
                className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 focus:border-[#0F4C5C] focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20"
              >
                {scopedPlaces.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <input
                ref={fileInputRef}
                type="file"
                accept={MEDIA_FILE_ACCEPT}
                multiple
                className="hidden"
                onChange={handleFilePick}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0F4C5C] px-3.5 text-xs font-medium text-white transition-colors hover:bg-[#0B3B47] disabled:opacity-60 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                {uploading ? 'Mengunggah...' : 'Tambah Foto / Video'}
              </button>
            </div>
          )}
        </div>

        {/* Collage Grid */}
        <div className="flex-1 overflow-y-auto p-6">
          {filteredEntries.length === 0 ? (
            <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 px-6 py-12 text-center">
              <Images className="h-8 w-8 text-slate-300" />
              <p className="mt-3 text-sm font-medium text-slate-800">
                Belum ada media di tampilan ini
              </p>
              <p className="mt-1 max-w-sm text-xs text-slate-500">
                Unggah foto atau video dari tempat di {city ? city.name : 'kota pilihan'} untuk
                membuat kolase bersama dan mencadangkannya ke Nextcloud.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 auto-rows-[160px]">
              {filteredEntries.map((entry, idx) => {
                // Editorial bento rhythm: feature the first item on wider viewports
                const isFeatured = idx === 0 && filteredEntries.length >= 3;
                return (
                  <button
                    key={entry.media.id}
                    type="button"
                    onClick={() => onOpenLightbox(filteredEntries, idx)}
                    className={`group relative overflow-hidden rounded-xl bg-slate-100 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer ${
                      isFeatured ? 'col-span-2 row-span-2' : 'col-span-1 row-span-1'
                    }`}
                  >
                    <MediaThumb
                      item={entry.media}
                      alt={`${entry.cityName} — ${entry.placeName}`}
                      className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent px-3 pb-2.5 pt-8 text-white">
                      <p className="truncate text-xs font-medium">{entry.placeName}</p>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-white/80">
                        <span className="truncate">
                          {!city ? `${entry.cityName} · ` : ''}
                          {entry.media.uploadedBy}
                        </span>
                        <TinyBackupIndicator status={entry.media.nextcloudStatus} />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
