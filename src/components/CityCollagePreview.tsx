import { Images } from 'lucide-react';
import type { MediaItem } from '../types';
import { MediaThumb } from './MediaThumb';

interface CityCollageEntry {
  media: MediaItem;
  placeName: string;
}

interface CityCollagePreviewProps {
  cityName: string;
  entries: CityCollageEntry[];
  onOpenCollage: () => void;
}

export function CityCollagePreview({
  cityName,
  entries,
  onOpenCollage,
}: CityCollagePreviewProps) {
  const count = entries.length;

  if (count === 0) {
    return (
      <button
        type="button"
        onClick={onOpenCollage}
        className="group flex h-28 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-200 bg-slate-50/80 px-4 text-center transition-colors hover:border-[#0F4C5C]/40 hover:bg-slate-100/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
      >
        <Images className="h-4 w-4 text-slate-400 transition-colors group-hover:text-[#0F4C5C]" />
        <span className="text-xs font-medium text-slate-600">Kolase {cityName} masih kosong</span>
        <span className="text-[11px] text-slate-400">
          Unggah foto atau video pada tempat di bawah
        </span>
      </button>
    );
  }

  const visible = entries.slice(0, 4);
  const extraCount = count - visible.length;

  return (
    <button
      type="button"
      onClick={onOpenCollage}
      aria-label={`Buka kolase ${cityName} (${count} media)`}
      className="group relative block h-36 w-full overflow-hidden rounded-xl bg-slate-100 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] cursor-pointer"
    >
      {count === 1 && (
        <MediaThumb
          item={visible[0].media}
          alt={`${cityName} — ${visible[0].placeName}`}
          className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
        />
      )}

      {count === 2 && (
        <div className="grid h-full w-full grid-cols-2 gap-0.5">
          {visible.map((entry) => (
            <MediaThumb
              key={entry.media.id}
              item={entry.media}
              alt={`${cityName} — ${entry.placeName}`}
              className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
            />
          ))}
        </div>
      )}

      {count === 3 && (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-0.5">
          <div className="row-span-2 h-full overflow-hidden">
            <MediaThumb
              item={visible[0].media}
              alt={`${cityName} — ${visible[0].placeName}`}
              className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
            />
          </div>
          {visible.slice(1).map((entry) => (
            <div key={entry.media.id} className="h-full overflow-hidden">
              <MediaThumb
                item={entry.media}
                alt={`${cityName} — ${entry.placeName}`}
                className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </div>
          ))}
        </div>
      )}

      {count >= 4 && (
        <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-0.5">
          {visible.map((entry) => (
            <div key={entry.media.id} className="h-full overflow-hidden">
              <MediaThumb
                item={entry.media}
                alt={`${cityName} — ${entry.placeName}`}
                className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </div>
          ))}
        </div>
      )}

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between bg-gradient-to-t from-black/75 via-black/35 to-transparent px-3 pb-2.5 pt-6 text-white">
        <span className="text-[11px] font-medium tracking-wide">
          Lihat Kolase{extraCount > 0 ? ` (+${extraCount})` : ''}
        </span>
        <span className="font-mono text-[11px] tabular-nums text-white/90">{count} media</span>
      </div>
    </button>
  );
}
