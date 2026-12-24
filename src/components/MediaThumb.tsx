import { Film, Image as ImageIcon, Loader2, Play } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  decodeHeicUrlToObjectUrl,
  getCachedDecodedHeicUrl,
  isLikelyNativeHeicBrowser,
} from '../lib/heicConverter';
import { getMediaFormatLabel, isHeicMedia, isRawMedia } from '../lib/nextcloudClient';
import type { MediaItem } from '../types';

interface MediaThumbProps {
  item: MediaItem;
  alt: string;
  className?: string;
  showVideoBadge?: boolean;
}

export function MediaThumb({
  item,
  alt,
  className = 'h-full w-full',
  showVideoBadge = true,
}: MediaThumbProps) {
  const heicFile = isHeicMedia(item.originalName || item.filename, item.mimeType);
  const cachedHeic = heicFile ? getCachedDecodedHeicUrl(item.url) : null;
  const shouldEagerDecodeHeic = heicFile && !cachedHeic && !isLikelyNativeHeicBrowser();

  const [resolvedUrl, setResolvedUrl] = useState<string>(() => cachedHeic || item.url);
  const [decodingHeic, setDecodingHeic] = useState<boolean>(shouldEagerDecodeHeic);
  const [broken, setBroken] = useState(false);
  const attemptedHeicDecode = useRef(false);
  const currentUrlRef = useRef(item.url);

  useEffect(() => {
    currentUrlRef.current = item.url;
    setBroken(false);

    if (!heicFile) {
      attemptedHeicDecode.current = false;
      setDecodingHeic(false);
      setResolvedUrl(item.url);
      return () => {
        currentUrlRef.current = '';
      };
    }

    const cached = getCachedDecodedHeicUrl(item.url);
    if (cached) {
      attemptedHeicDecode.current = true;
      setDecodingHeic(false);
      setResolvedUrl(cached);
      return () => {
        currentUrlRef.current = '';
      };
    }

    if (!isLikelyNativeHeicBrowser()) {
      const targetUrl = item.url;
      attemptedHeicDecode.current = true;
      setDecodingHeic(true);
      void decodeHeicUrlToObjectUrl(targetUrl)
        .then((objUrl) => {
          if (currentUrlRef.current !== targetUrl) return;
          setResolvedUrl(objUrl);
          setDecodingHeic(false);
        })
        .catch(() => {
          if (currentUrlRef.current !== targetUrl) return;
          setDecodingHeic(false);
          setBroken(true);
        });
    } else {
      attemptedHeicDecode.current = false;
      setDecodingHeic(false);
      setResolvedUrl(item.url);
    }

    return () => {
      currentUrlRef.current = '';
    };
  }, [item.id, item.url, heicFile]);

  const formatLabel = getMediaFormatLabel(item.originalName || item.filename, item.mimeType);
  const rawImage = isRawMedia(item.originalName || item.filename, item.mimeType);

  const handleImageError = () => {
    if (heicFile && !attemptedHeicDecode.current) {
      const targetUrl = item.url;
      attemptedHeicDecode.current = true;
      setDecodingHeic(true);
      void decodeHeicUrlToObjectUrl(targetUrl)
        .then((objUrl) => {
          if (currentUrlRef.current !== targetUrl) return;
          setResolvedUrl(objUrl);
          setDecodingHeic(false);
        })
        .catch(() => {
          if (currentUrlRef.current !== targetUrl) return;
          setDecodingHeic(false);
          setBroken(true);
        });
      return;
    }
    setBroken(true);
  };

  if (decodingHeic) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-500 p-1.5 text-center ${className}`}
      >
        <Loader2 className="h-4 w-4 animate-spin text-[#0F4C5C]" />
        <span className="font-mono text-[9px] font-semibold tracking-wider text-slate-600">
          {formatLabel}
        </span>
      </div>
    );
  }

  if (broken || rawImage) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-500 p-1.5 text-center ${className}`}
      >
        {item.type === 'video' ? (
          <Film className="h-4 w-4 shrink-0 text-slate-400" />
        ) : (
          <ImageIcon className="h-4 w-4 shrink-0 text-slate-400" />
        )}
        <span className="font-mono text-[9px] font-semibold tracking-wider text-slate-700">
          {formatLabel}
        </span>
      </div>
    );
  }

  if (item.type === 'video') {
    return (
      <div className={`relative overflow-hidden bg-slate-900 ${className}`}>
        <video
          src={item.url}
          preload="metadata"
          muted
          playsInline
          onError={() => setBroken(true)}
          className="h-full w-full object-cover"
        />
        {showVideoBadge && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-slate-900 shadow-sm">
              <Play className="h-3.5 w-3.5 fill-slate-900 translate-x-[1px]" />
            </span>
          </div>
        )}
      </div>
    );
  }

  return (
    <img
      src={resolvedUrl}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={`object-cover ${className}`}
    />
  );
}
