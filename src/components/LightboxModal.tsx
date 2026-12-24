import {
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudOff,
  Clock,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  decodeHeicUrlToObjectUrl,
  formatHeicDecodeError,
  getCachedDecodedHeicUrl,
  isLikelyNativeHeicBrowser,
} from '../lib/heicConverter';
import { getMediaFormatLabel, isHeicMedia, isRawMedia } from '../lib/nextcloudClient';
import type { MediaItem } from '../types';

export interface LightboxEntry {
  media: MediaItem;
  placeId: string;
  placeName: string;
  cityName: string;
}

interface LightboxModalProps {
  entries: LightboxEntry[];
  activeIndex: number | null;
  onClose: () => void;
  onNavigate: (nextIndex: number) => void;
  onDeleteMedia?: (placeId: string, mediaId: string) => Promise<void>;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return 'Media bawaan';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function BackupStatusLabel({ status }: { status: MediaItem['nextcloudStatus'] }) {
  if (status === 'backed_up') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-emerald-300">
        <Cloud className="h-3.5 w-3.5" />
        Tersimpan di Nextcloud
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-amber-300">
        <Clock className="h-3.5 w-3.5" />
        Sedang proses backup
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-rose-300">
        <CloudOff className="h-3.5 w-3.5" />
        Backup gagal (coba sinkronkan ulang)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-300">
      <CloudOff className="h-3.5 w-3.5" />
      Tersimpan lokal (Nextcloud belum aktif)
    </span>
  );
}

export function LightboxModal({
  entries,
  activeIndex,
  onClose,
  onNavigate,
  onDeleteMedia,
}: LightboxModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [mediaErrorDetail, setMediaErrorDetail] = useState('');
  const [decodingHeic, setDecodingHeic] = useState(false);
  const [resolvedUrl, setResolvedUrl] = useState<string>('');
  const [retryCount, setRetryCount] = useState(0);
  const attemptedHeicRef = useRef(false);
  const activeUrlRef = useRef('');

  const activeEntry = activeIndex !== null ? entries[activeIndex] ?? null : null;
  const activeMediaId = activeEntry?.media.id ?? '';
  const activeMediaUrl = activeEntry?.media.url ?? '';
  const activeMediaIsHeic = activeEntry
    ? isHeicMedia(
        activeEntry.media.originalName || activeEntry.media.filename,
        activeEntry.media.mimeType
      )
    : false;

  useEffect(() => {
    setRetryCount(0);
  }, [activeIndex, activeMediaId]);

  useEffect(() => {
    activeUrlRef.current = activeMediaUrl;
    setConfirmDelete(false);
    setMediaError(false);
    setMediaErrorDetail('');
    if (!activeMediaUrl) {
      attemptedHeicRef.current = false;
      setDecodingHeic(false);
      setResolvedUrl('');
      return;
    }

    if (!activeMediaIsHeic) {
      attemptedHeicRef.current = false;
      setDecodingHeic(false);
      setResolvedUrl(activeMediaUrl);
      return () => {
        activeUrlRef.current = '';
      };
    }

    const cached = getCachedDecodedHeicUrl(activeMediaUrl);
    if (cached) {
      attemptedHeicRef.current = true;
      setDecodingHeic(false);
      setResolvedUrl(cached);
      return () => {
        activeUrlRef.current = '';
      };
    }

    if (!isLikelyNativeHeicBrowser() || retryCount > 0) {
      const targetUrl = activeMediaUrl;
      attemptedHeicRef.current = true;
      setDecodingHeic(true);
      void decodeHeicUrlToObjectUrl(targetUrl)
        .then((objUrl) => {
          if (activeUrlRef.current !== targetUrl) return;
          setResolvedUrl(objUrl);
          setDecodingHeic(false);
        })
        .catch((err) => {
          if (activeUrlRef.current !== targetUrl) return;
          setDecodingHeic(false);
          setMediaErrorDetail(formatHeicDecodeError(err));
          setMediaError(true);
        });
    } else {
      attemptedHeicRef.current = false;
      setDecodingHeic(false);
      setResolvedUrl(activeMediaUrl);
    }

    return () => {
      activeUrlRef.current = '';
    };
  }, [activeIndex, activeMediaId, activeMediaUrl, activeMediaIsHeic, retryCount]);

  useEffect(() => {
    if (activeIndex === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && entries.length > 1) {
        onNavigate((activeIndex + 1) % entries.length);
      }
      if (e.key === 'ArrowLeft' && entries.length > 1) {
        onNavigate((activeIndex - 1 + entries.length) % entries.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, entries.length, onClose, onNavigate]);

  if (activeIndex === null || !entries[activeIndex]) return null;
  const current = entries[activeIndex];

  const handleConfirmDelete = async () => {
    if (!onDeleteMedia) return;
    setDeleting(true);
    try {
      await onDeleteMedia(current.placeId, current.media.id);
      if (entries.length <= 1) {
        onClose();
      } else {
        onNavigate(activeIndex % (entries.length - 1));
      }
    } finally {
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#05080D]/95 text-white backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Pratinjau media ${current.placeName}`}
    >
      <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span>{current.cityName}</span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{current.placeName}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeIndex + 1}/{entries.length}
            </span>
          </div>
          <p className="truncate text-sm font-medium text-white mt-0.5">
            {current.media.originalName}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Tutup pratinjau"
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white transition-colors hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <div className="relative flex flex-1 items-center justify-center overflow-hidden p-4 md:p-8">
        {entries.length > 1 && (
          <button
            type="button"
            onClick={() => onNavigate((activeIndex - 1 + entries.length) % entries.length)}
            aria-label="Media sebelumnya"
            className="absolute left-3 md:left-6 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
          >
            <ChevronLeft className="h-6 w-6" />
          </button>
        )}

        {(() => {
          const fmt = getMediaFormatLabel(
            current.media.originalName || current.media.filename,
            current.media.mimeType
          );
          const rawImage = isRawMedia(
            current.media.originalName || current.media.filename,
            current.media.mimeType
          );
          const heicImage = isHeicMedia(
            current.media.originalName || current.media.filename,
            current.media.mimeType
          );

          const handleLightboxImageError = () => {
            if (heicImage && !attemptedHeicRef.current) {
              const targetUrl = current.media.url;
              attemptedHeicRef.current = true;
              setDecodingHeic(true);
              void decodeHeicUrlToObjectUrl(targetUrl)
                .then((objUrl) => {
                  if (activeUrlRef.current !== targetUrl) return;
                  setResolvedUrl(objUrl);
                  setDecodingHeic(false);
                })
                .catch((err) => {
                  if (activeUrlRef.current !== targetUrl) return;
                  setDecodingHeic(false);
                  setMediaErrorDetail(formatHeicDecodeError(err));
                  setMediaError(true);
                });
              return;
            }
            setMediaError(true);
          };

          if (decodingHeic) {
            return (
              <div className="flex flex-col items-center justify-center gap-3 text-slate-200">
                <Loader2 className="h-8 w-8 animate-spin text-teal-300" />
                <p className="text-xs text-slate-300">
                  Memuat pratinjau {fmt}...
                </p>
              </div>
            );
          }

          if (mediaError || rawImage) {
            return (
              <div className="flex max-w-md flex-col items-center justify-center rounded-2xl border border-white/15 bg-white/5 px-8 py-10 text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-full bg-white/10 text-slate-200">
                  {current.media.type === 'video' ? (
                    <Film className="h-7 w-7" />
                  ) : (
                    <ImageIcon className="h-7 w-7" />
                  )}
                </div>
                <p className="mt-4 font-mono text-xs font-semibold tracking-wider text-amber-300">
                  FORMAT {fmt}
                </p>
                <p className="mt-2 text-sm font-medium text-white break-all">
                  {current.media.originalName}
                </p>
                <p className="mt-2 text-xs leading-relaxed text-slate-300">
                  Browser ini belum dapat memutar atau menampilkan pratinjau {fmt} secara langsung.
                  File asli tetap tersimpan aman — unduh untuk melihatnya.
                </p>
                {mediaErrorDetail && (
                  <p className="mt-2 rounded-lg border border-rose-400/20 bg-rose-500/10 px-3 py-1.5 font-mono text-[11px] leading-snug text-rose-200 break-words">
                    {mediaErrorDetail}
                  </p>
                )}
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  {heicImage && (
                    <button
                      type="button"
                      onClick={() => setRetryCount((c) => c + 1)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-white/20 cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Coba Lagi
                    </button>
                  )}
                  <a
                    href={current.media.url}
                    download={current.media.originalName}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F4C5C] px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-[#146478]"
                  >
                    <Download className="h-4 w-4" />
                    Unduh File Asli ({formatBytes(current.media.size)})
                  </a>
                </div>
              </div>
            );
          }

          if (current.media.type === 'video') {
            return (
              <video
                key={current.media.id}
                src={current.media.url}
                controls
                autoPlay
                playsInline
                onError={() => setMediaError(true)}
                className="max-h-full max-w-full rounded-lg bg-black shadow-2xl"
              />
            );
          }

          return (
            <img
              key={current.media.id}
              src={resolvedUrl || current.media.url}
              alt={`${current.cityName} — ${current.placeName}`}
              referrerPolicy="no-referrer"
              onError={handleLightboxImageError}
              className="max-h-full max-w-full rounded-lg object-contain shadow-2xl"
            />
          );
        })()}

        {entries.length > 1 && (
          <button
            type="button"
            onClick={() => onNavigate((activeIndex + 1) % entries.length)}
            aria-label="Media berikutnya"
            className="absolute right-3 md:right-6 z-10 inline-flex h-11 w-11 items-center justify-center rounded-full bg-black/50 text-white transition-colors hover:bg-black/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer"
          >
            <ChevronRight className="h-6 w-6" />
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-white/10 px-5 py-3.5 text-xs text-slate-300">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <BackupStatusLabel status={current.media.nextcloudStatus} />
          <span className="text-slate-400">
            Oleh {current.media.uploadedBy} · {formatBytes(current.media.size)}
          </span>
          {current.media.nextcloudPath && (
            <span className="font-mono text-[11px] text-slate-400 truncate max-w-[260px]">
              {current.media.nextcloudPath}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <a
            href={current.media.url}
            download={current.media.originalName}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-white"
          >
            <Download className="h-3.5 w-3.5" />
            Unduh
          </a>
          {onDeleteMedia && (
            confirmDelete ? (
              <>
                <span className="text-rose-300">Hapus media ini?</span>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="rounded-md bg-rose-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  {deleting ? 'Menghapus...' : 'Ya, hapus'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-md bg-white/10 px-3 py-1.5 text-xs font-medium text-white hover:bg-white/20 cursor-pointer"
                >
                  Batal
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 hover:text-rose-300 cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hapus Media
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
