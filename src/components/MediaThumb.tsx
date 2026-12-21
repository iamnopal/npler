import { Image as ImageIcon, Play } from 'lucide-react';
import { useState } from 'react';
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
  const [broken, setBroken] = useState(false);

  if (broken) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-slate-100 text-slate-400 p-2 text-center ${className}`}
      >
        <ImageIcon className="h-4 w-4 shrink-0" />
        <span className="line-clamp-1 text-[10px] text-slate-500">{item.originalName}</span>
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
      src={item.url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      className={`object-cover ${className}`}
    />
  );
}
